// check-rules-sync.mjs — 文档 ↔ 代码对账。
//
// 纪律（Day 12 教训）：**只有一个问题列表**。硬失败与软问题分开打印、只按硬失败
// 算退出码，会让「README 写了代码里不存在的规则码」这类错误查得出但看不见。
// 这里所有问题都打印，都影响退出码。
//
// 三类问题分开标，因为修法不同：
//   代码错 —— 文档说了、代码没做到
//   文档错 —— 代码做到了、文档说的是别的
//   文档缺 —— 该有的段落整段不见

import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RULES, GATE_RULES, EXIT_CODES, INTERNAL_ERROR, parseTap } from '../src/index.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const problems = [];
const add = (kind, message) => problems.push({ kind, message });

// ── 1. 规则表段落必须存在，且与 explain 的实际输出逐字节一致 ──────────

const MARK = '<!-- cmd: node bin/proofsheet.mjs explain -->';
const markIdx = readme.indexOf(MARK);
let rulesBlock = null;

if (markIdx === -1) {
  add('missing', `README 缺少规则表段落（\`${MARK}\` + console 块）`);
} else {
  const lines = readme.slice(markIdx).split('\n');
  if (lines[1] !== '```console') {
    add('missing', '规则表标记后面没有紧跟 ```console 代码块');
  } else {
    let end = 2;
    while (end < lines.length && lines[end] !== '```') end += 1;
    rulesBlock = lines.slice(2, end).join('\n');
  }
}

if (rulesBlock !== null) {
  let live = '';
  try {
    live = execFileSync(process.execPath, ['bin/proofsheet.mjs', 'explain'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).replace(/\s+$/, '');
  } catch (e) {
    add('code', `无法运行 \`proofsheet explain\`：${String(e.message).split('\n')[0]}`);
  }
  if (live && live !== rulesBlock) {
    add('doc', 'README 规则表与 `proofsheet explain` 的实际输出不一致（可能被手改过；用 `node scripts/fill-readme.mjs` 重填）');
  }
}

// ── 2. 规则条数声明 ────────────────────────────────────────────

if (rulesBlock !== null) {
  const m = /共 (\d+) 条规则/.exec(rulesBlock);
  if (!m) add('missing', '规则表里没有「共 N 条规则」的声明，无法核对总数');
  else if (Number(m[1]) !== RULES.length) add('doc', `README 声明共 ${m[1]} 条规则，代码里实际 ${RULES.length} 条`);
}

// ── 3. 每条规则都必须在表里，且顺序与 RULES 一致 ─────────────────

if (rulesBlock !== null) {
  const listed = [...rulesBlock.matchAll(/^(PF\d{3})\s+\[[A-Z ]+\]/gm)].map((m) => m[1]);
  const codeSet = new Set(RULES.map((r) => r.code));
  for (const r of RULES) {
    if (!listed.includes(r.code)) add('doc', `README 规则表里没有 ${r.code}（代码里有这条规则）`);
  }
  for (const c of listed) {
    if (!codeSet.has(c)) add('code', `README 规则表里有 ${c}，但代码里没有这条规则`);
  }
  const dup = listed.filter((c, i) => listed.indexOf(c) !== i);
  if (dup.length > 0) add('code', `README 规则表里重复出现：${[...new Set(dup)].join(', ')}`);
  const expected = RULES.map((r) => r.code).filter((c) => listed.includes(c));
  const got = listed.filter((c) => codeSet.has(c));
  if (got.join(',') !== expected.join(',')) {
    add('doc', `README 规则表的顺序与 RULES 声明顺序不一致\n    文档：${got.join(' ')}\n    应为：${expected.join(' ')}`);
  }
}

// ── 4. README 全文提到的规则码都必须在代码里存在 ─────────────────

{
  const codeSet = new Set(RULES.map((r) => r.code));
  for (const c of new Set(readme.match(/PF\d{3}/g) || [])) {
    if (!codeSet.has(c)) add('code', `README 提到了 ${c}，但代码里没有这条规则`);
  }
}

// ── 5. 规则元数据完整性 ──────────────────────────────────────

{
  const seen = new Set();
  const sev = new Set(['error', 'warning', 'info']);
  for (const r of RULES) {
    if (seen.has(r.code)) add('code', `规则码重复：${r.code}`);
    seen.add(r.code);
    if (!/^PF\d{3}$/.test(r.code)) add('code', `规则码格式不对：${r.code}（应为 PF + 三位数字）`);
    if (!sev.has(r.severity)) add('code', `${r.code} 的 severity 非法：${r.severity}`);
    for (const field of ['title', 'why', 'fix']) {
      if (!r[field] || String(r[field]).trim() === '') {
        add('code', `${r.code} 缺少 ${field}（用户拿到这条发现会不知道该怎么办）`);
      }
    }
  }
}

// ── 6. 规则表 ⇔ 产生点 ───────────────────────────────────────
//
// 这是最能抓 bug 的一条：声明了规则但代码里没有任何分支产生它，
// 用户永远不会看到这条结论，而文档却写着它存在。

{
  const srcDir = new URL('../src/', import.meta.url);
  const text = readdirSync(srcDir)
    .filter((f) => f.endsWith('.mjs'))
    .map((f) => readFileSync(new URL(f, srcDir), 'utf8'))
    .join('\n');

  for (const r of RULES) {
    const hits = text.split(`'${r.code}'`).length - 1;
    if (hits === 0) add('code', `${r.code} 在规则表里，但 src/ 里没有任何地方产生它（永远不会触发的规则）`);
  }

  const codes = new Set(RULES.map((r) => r.code));
  for (const [kind, map] of Object.entries(GATE_RULES)) {
    for (const [slot, code] of Object.entries(map)) {
      if (!codes.has(code)) add('code', `GATE_RULES.${kind}.${slot} 指向不存在的规则 ${code}`);
    }
  }
}

// ── 7. 用例数：问测试运行器，不要数 test( ─────────────────────

let claimedTests = null;
{
  const m = /用例：\*\*(\d+)\*\*/.exec(readme);
  if (!m) add('missing', 'README 里没有「用例：**N**」的声明，无法核对用例总数');
  else claimedTests = Number(m[1]);
}

if (claimedTests !== null) {
  let real = null;
  try {
    const out = execFileSync(process.execPath, ['--test'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 300000,
      maxBuffer: 64 * 1024 * 1024,
      env: (() => {
        const env = { ...process.env };
        delete env.NODE_TEST_CONTEXT;
        return env;
      })(),
    });
    const parsed = parseTap(out);
    if (parsed) real = parsed.value.tests;
  } catch (e) {
    // node --test 在有失败用例时退出非零，但 TAP 仍然有效
    const parsed = parseTap(String(e.stdout || ''));
    if (parsed) real = parsed.value.tests;
    else add('code', `无法运行测试套件来核对用例数：${String(e.message).split('\n')[0]}`);
  }
  if (real === null) add('code', '读不到测试运行器的用例数（`# tests N`）—— 数不出来不等于没有差异');
  else if (claimedTests !== real) add('doc', `README 写 ${claimedTests} 个用例，实际 ${real} 个`);
}

// ── 8. README 提到的 npm script 必须存在 ──────────────────────

{
  for (const s of new Set([...readme.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]))) {
    if (!pkg.scripts || !pkg.scripts[s]) add('doc', `README 提到 \`npm run ${s}\`，但 package.json 里没有这个 script`);
  }
}

// ── 9. 公开导出数：问模块本身 ────────────────────────────────

{
  const m = /当前公开导出 \*\*(\d+)\*\* 个/.exec(readme);
  if (!m) {
    add('missing', 'README 里没有「当前公开导出 **N** 个」的声明，无法核对导出数');
  } else {
    const mod = await import('../src/index.mjs');
    const real = Object.keys(mod).length;
    if (Number(m[1]) !== real) add('doc', `README 写 ${m[1]} 个导出，实际 ${real} 个`);
  }
}

// ── 10. 退出码表 ⇔ EXIT_CODES ────────────────────────────────

{
  const idx = readme.indexOf('<!-- exit-codes -->');
  if (idx === -1) {
    add('missing', 'README 缺少退出码表（`<!-- exit-codes -->` + 表格）');
  } else {
    const codes = [];
    for (const line of readme.slice(idx).split('\n').slice(1)) {
      if (!line.startsWith('|')) {
        if (codes.length > 0) break;
        continue;
      }
      const m = /^\|\s*(\d+)\s*\|/.exec(line);
      if (m) codes.push(Number(m[1]));
    }
    const expected = [...new Set([...Object.values(EXIT_CODES), INTERNAL_ERROR])].sort((a, b) => a - b);
    const got = [...new Set(codes)].sort((a, b) => a - b);
    if (got.join(',') !== expected.join(',')) {
      add('doc', `退出码表 ${got.join('/')} 与代码 ${expected.join('/')} 不一致`);
    }
  }
}

// ── 报告 ────────────────────────────────────────────────────

console.log(`规则对账：${RULES.length} 条规则 / ${claimedTests === null ? '?' : claimedTests} 个用例`);

if (problems.length === 0) {
  console.log('全部一致。');
} else {
  const order = [
    ['code', '代码错（文档说了，代码没做到）'],
    ['doc', '文档错（代码做到了，文档说的是别的）'],
    ['missing', '文档缺（该有的段落不见了）'],
  ];
  for (const [kind, title] of order) {
    const items = problems.filter((p) => p.kind === kind);
    if (items.length === 0) continue;
    console.log(`\n${title}`);
    for (const p of items) console.log(`  · ${p.message}`);
  }
  console.log(`\n共 ${problems.length} 处不一致。`);
  process.exitCode = 1;
}
