// mutate.mjs — 变异测试：把源码改坏，看测试能不能抓住。
//
// 两条纪律（都是踩出来的）：
//   1. **先断言基线全绿**。基线本身就有失败用例时，每个变异都会「失败」，
//      于是每个变异都被算成「抓住」—— 一份只产绿灯的报告。
//   2. **存活时补断言，不要删变异**。变异存活说明测试的形状没覆盖公式的形状，
//      删掉它等于把「我的测试看不见这里」这件事藏起来。
//
// `find` 必须精确命中一次。命中 0 次说明变异写错了（改的是不存在的代码），
// 命中多次说明定位不唯一 —— 两种情况都不算「抓住」，算「无效」。

import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// 每个变异都对准一条「会让结论变假」的推理，而不是打字错误。
const MUTATIONS = [
  {
    file: 'src/util.mjs',
    find: '.filter((k) => value[k] !== undefined).sort();',
    replace: '.filter((k) => value[k] !== undefined);',
    why: 'canonicalJson 不排序键 → 同一份证据换键序就换哈希，链永远对不上',
  },
  {
    file: 'src/parsers.mjs',
    find: 'if (best === null || b.values.tests > best.values.tests) best = b;',
    replace: 'if (best === null) best = b;',
    why: 'parseTap 取第一块而不是 tests 最大的那块 → 只统计到第一个测试文件',
  },
  {
    file: 'src/parsers.mjs',
    find: 'if (denominator > 0 && numerator <= denominator) {',
    replace: 'if (denominator > 0) {',
    why: 'parseRatio 不排除 n > m → 日期 2026/12/13 被当成「2026 项里通过 12 项」',
  },
  {
    file: 'src/verdict.mjs',
    find: 'if (fail > 0) {',
    replace: 'if (fail > 1) {',
    why: '单个用例失败被判成通过',
  },
  {
    file: 'src/verdict.mjs',
    find: 'if (accounted !== tests) {',
    replace: 'if (accounted > tests) {',
    why: '计数口径少算时不报 PF012 → 自相矛盾的数字被采信',
  },
  {
    file: 'src/verdict.mjs',
    find: 'if (v.some((x) => x !== GATE_VERDICTS.VERIFIED)) return REPO_VERDICTS.PARTIAL;',
    replace: 'if (false) return REPO_VERDICTS.PARTIAL;',
    why: 'unparsed / absent / skipped 被算进 proven → 「不知道」被说成「没问题」',
  },
  {
    file: 'src/verdict.mjs',
    find: 'if (v.some((x) => x === GATE_VERDICTS.FAILED || x === GATE_VERDICTS.ERROR)) {',
    replace: 'if (v.some((x) => x === GATE_VERDICTS.FAILED)) {',
    why: 'error 不再算 failing → 跑不起来的仓被降级成 partial，退出码从 1 变 3',
  },
  {
    file: 'src/verdict.mjs',
    find: 'if (filtered) return 3;',
    replace: 'if (filtered && false) return 3;',
    why: '--only 的局部证据不再固定退出 3 → 半张表被当成完整证据',
  },
  {
    file: 'src/verdict.mjs',
    find: 'if (!(parsed.value.count > 0)) {',
    replace: 'if (!(parsed.value.count >= 0)) {',
    why: '零导出被判成 verified → 空入口也算「有 API」',
  },
  {
    file: 'src/manifest.mjs',
    find: 'if (stored.hash !== expected) {',
    replace: 'if (false) {',
    why: '链不再校验条目哈希 → 手改证据表也能通过 chain',
  },
  {
    file: 'src/drift.mjs',
    find: 'if (canonicalJson(x.value) !== canonicalJson(y.value)) {',
    replace: 'if (false) {',
    why: '漂移只比结论不比数值 → 用例数从 143 掉到 3 也报「未漂移」',
  },
  {
    file: 'src/config.mjs',
    find: "if (typeof v === 'number') {",
    replace: 'if (false) {',
    why: 'PF040 不再拒绝数字 → 配置可以自报期望值，整张表退化成手写数据',
  },
  {
    file: 'src/render.mjs',
    find: "if (gates.some((g) => g.verdict === 'unparsed')) return '?';",
    replace: "if (gates.some((g) => g.verdict === 'unparsed')) return '0';",
    why: '取不到数在表里显示成 0 → 「没有证据」被读成「证据是零」',
  },
  {
    file: 'src/run.mjs',
    find: '  delete env.NODE_TEST_CONTEXT;',
    replace: '  void env.NODE_TEST_CONTEXT;',
    why: '不剥 NODE_TEST_CONTEXT → 测试里 spawn 的 node --test 不输出 TAP，全部静默降级',
  },
  {
    file: 'src/sheet.mjs',
    find: "if (gate.verdict === 'verified' && gate.kind === 'tap' && gate.value) {",
    replace: "if (gate.kind === 'tap' && gate.value) {",
    why: '用例合计把 unparsed 的 tap 也加进去 → 汇总数字包含不可采信的计数',
  },
];

const only = (() => {
  const i = process.argv.indexOf('--only');
  if (i === -1) return null;
  const n = Number(process.argv[i + 1]);
  return Number.isFinite(n) ? n : null;
})();

const tmp = mkdtempSync(join(tmpdir(), 'proofsheet-mutate-'));

function copyProject(dest) {
  cpSync(ROOT, dest, {
    recursive: true,
    filter: (src) => {
      const rel = src.slice(ROOT.length);
      if (rel.startsWith('.git')) return false;
      if (rel.includes('node_modules')) return false;
      return true;
    },
  });
}

function runTests(cwd) {
  const r = spawnSync(process.execPath, ['--test'], {
    cwd,
    encoding: 'utf8',
    timeout: 300000,
    maxBuffer: 64 * 1024 * 1024,
    env: (() => {
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      return env;
    })(),
  });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  const failLine = /^# fail (\d+)$/m.exec(out);
  const testsLine = /^# tests (\d+)$/m.exec(out);
  return {
    code: r.status,
    tests: testsLine ? Number(testsLine[1]) : null,
    fail: failLine ? Number(failLine[1]) : null,
  };
}

function applyMutation(root, m) {
  const path = join(root, m.file);
  const text = readFileSync(path, 'utf8');
  const hits = text.split(m.find).length - 1;
  if (hits !== 1) return { ok: false, hits };
  writeFileSync(path, text.replace(m.find, m.replace));
  return { ok: true, hits };
}

// ── 基线 ────────────────────────────────────────────────────

const template = join(tmp, 'template');
copyProject(template);

const base = runTests(template);
if (base.code !== 0 || base.fail !== 0 || base.tests === null) {
  console.error('基线不是全绿，变异测试没有意义 —— 先修基线。');
  console.error(`  退出码 ${base.code} / tests ${base.tests} / fail ${base.fail}`);
  rmSync(tmp, { recursive: true, force: true });
  process.exit(1);
}

console.log(`基线：${base.tests} 个用例全绿（先确认这个，再谈能不能抓住变异）`);

// ── 逐个变异 ────────────────────────────────────────────────

const caught = [];
const survived = [];
const invalid = [];

MUTATIONS.forEach((m, i) => {
  if (only !== null && i !== only) return;
  const label = `#${i} ${m.file} — ${m.why}`;

  const work = join(tmp, `m${i}`);
  copyProject(work);

  const applied = applyMutation(work, m);
  if (!applied.ok) {
    invalid.push({ label, hits: applied.hits });
    console.log(`  无效  ${label}（find 命中 ${applied.hits} 次，必须精确命中 1 次）`);
    rmSync(work, { recursive: true, force: true });
    return;
  }

  const r = runTests(work);
  rmSync(work, { recursive: true, force: true });

  if (r.code !== 0) {
    caught.push(label);
    console.log(`  抓住  ${label}  (fail ${r.fail})`);
  } else {
    survived.push(label);
    console.log(`  存活  ${label}  —— 测试看不见这里，需要补断言`);
  }
});

rmSync(tmp, { recursive: true, force: true });

const total = caught.length + survived.length + invalid.length;
console.log('');
console.log(`变异测试：${total} 个变异 / 抓住 ${caught.length} / 存活 ${survived.length} / 无效 ${invalid.length}`);

if (survived.length > 0) {
  console.log('\n存活的变异（不要删它们，补断言）：');
  for (const s of survived) console.log(`  · ${s}`);
}
if (invalid.length > 0) {
  console.log('\n无效的变异（find 没精确命中，说明变异写错了或代码已变）：');
  for (const v of invalid) console.log(`  · ${v.label}（命中 ${v.hits} 次）`);
}

if (survived.length > 0 || invalid.length > 0) process.exitCode = 1;
