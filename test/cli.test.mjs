import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'proofsheet.mjs');
const FIX = join(ROOT, 'fixtures');

function run(args, opts = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 180000,
    ...opts,
  });
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function tmp() {
  return mkdtempSync(join(tmpdir(), 'proofsheet-cli-'));
}

test('scan：混合夹具 → 退出码 1，三种结论都出现', () => {
  const r = run(['scan', '--config', join(FIX, 'config.json')]);
  assert.equal(r.code, 1);
  assert.match(r.stdout, /proven/);
  assert.match(r.stdout, /failing/);
  assert.match(r.stdout, /partial/);
  assert.match(r.stdout, /4 个仓/);
});

test('scan：--out 写出可解析的证据表，带 64 位链头', () => {
  const dir = tmp();
  const out = join(dir, 'sheet.json');
  const r = run(['scan', '--config', join(FIX, 'config.json'), '--out', out]);
  assert.equal(r.code, 1);
  const sheet = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(sheet.tool, 'proofsheet');
  assert.equal(sheet.repos.length, 4);
  assert.match(sheet.chain.head, /^[0-9a-f]{64}$/);
});

test('scan：--md 写出 markdown', () => {
  const dir = tmp();
  const md = join(dir, 'PROOFSHEET.md');
  run(['scan', '--config', join(FIX, 'config.json'), '--md', md]);
  const text = readFileSync(md, 'utf8');
  assert.match(text, /# 证据表/);
  assert.match(text, /## 明细/);
});

test('scan：全部通过 → 退出码 0', () => {
  const r = run(['scan', '--config', join(FIX, 'config-good.json')]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /proven/);
});

test('scan：配置里有数字 → 退出码 2，并指出 PF040', () => {
  const r = run(['scan', '--config', join(FIX, 'config-numeric.json')]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /PF040/);
  assert.match(r.stderr, /拒绝执行/);
});

test('scan：配置文件不存在 → 退出码 2', () => {
  const r = run(['scan', '--config', join(FIX, 'nope.json')]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /读不到配置文件/);
});

test('scan：缺少 --config → 退出码 2', () => {
  const r = run(['scan']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /--config/);
});

test('scan：未知选项 → 退出码 2', () => {
  const r = run(['scan', '--config', join(FIX, 'config.json'), '--nope', 'x']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /不认识选项 --nope/);
});

test('无参数 → 打印用法并退出 2', () => {
  const r = run([]);
  assert.equal(r.code, 2);
  assert.match(r.stdout, /用法/);
});

test('--help → 退出码 0', () => {
  const r = run(['--help']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /退出码/);
});

test('--version → 打印版本号', () => {
  const r = run(['--version']);
  assert.equal(r.code, 0);
  assert.match(r.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test('explain：打印全部规则并声明条数', () => {
  const r = run(['explain']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /PF001/);
  assert.match(r.stdout, /共 \d+ 条规则/);
});

test('explain PF010：打印原因与修法', () => {
  const r = run(['explain', 'PF010']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /为什么是问题/);
  assert.match(r.stdout, /怎么修/);
});

test('explain：不存在的规则 → 退出码 2', () => {
  const r = run(['explain', 'PF999']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /没有规则 PF999/);
});

test('chain：完整证据表 → 退出码 0', () => {
  const dir = tmp();
  const out = join(dir, 'sheet.json');
  run(['scan', '--config', join(FIX, 'config.json'), '--out', out]);
  const r = run(['chain', '--sheet', out]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /链完整/);
});

test('chain：被改过的证据表 → 退出码 1，并指出断点', () => {
  const dir = tmp();
  const out = join(dir, 'sheet.json');
  run(['scan', '--config', join(FIX, 'config.json'), '--out', out]);
  const sheet = JSON.parse(readFileSync(out, 'utf8'));
  sheet.repos[0].gates[0].value.tests += 1;
  writeFileSync(out, JSON.stringify(sheet));

  const r = run(['chain', '--sheet', out]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /PF060/);
  assert.match(r.stderr, /哈希与内容不符|链头/);
});

test('render：被改过的证据表拒绝渲染（退出码 3）', () => {
  const dir = tmp();
  const out = join(dir, 'sheet.json');
  run(['scan', '--config', join(FIX, 'config.json'), '--out', out]);
  const sheet = JSON.parse(readFileSync(out, 'utf8'));
  sheet.repos[0].verdict = 'proven';
  writeFileSync(out, JSON.stringify(sheet));

  const r = run(['render', '--sheet', out]);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /拒绝渲染/);
});

test('verify：基线链断裂 → 退出码 3（没有结论，不是「漂移」）', () => {
  const dir = tmp();
  const out = join(dir, 'sheet.json');
  run(['scan', '--config', join(FIX, 'config.json'), '--out', out]);
  const sheet = JSON.parse(readFileSync(out, 'utf8'));
  sheet.repos[0].gates[0].value.tests = 999;
  writeFileSync(out, JSON.stringify(sheet));

  const r = run(['verify', '--config', join(FIX, 'config.json'), '--against', out]);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /没有结论/);
});

test('verify：没有变化 → 退出码 0', () => {
  const dir = tmp();
  const out = join(dir, 'sheet.json');
  run(['scan', '--config', join(FIX, 'config-good.json'), '--out', out]);
  const r = run(['verify', '--config', join(FIX, 'config-good.json'), '--against', out]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /未漂移/);
});

test('verify：数值真的变了 → 退出码 1，并给出前后值', () => {
  const dir = tmp();
  const repoDir = join(dir, 'r1');
  mkdirSync(repoDir, { recursive: true });
  writeFileSync(
    join(repoDir, 'package.json'),
    JSON.stringify({ name: 'r1', type: 'module', scripts: { sync: 'node s.mjs' } }),
  );
  writeFileSync(join(repoDir, 's.mjs'), "console.log('2/2 项一致');\n");
  const cfg = join(dir, 'config.json');
  writeFileSync(
    cfg,
    JSON.stringify({ root: '.', repos: [{ name: 'r1', gates: [{ kind: 'ratio', cmd: 'npm run sync' }] }] }),
  );

  const out = join(dir, 'sheet.json');
  const first = run(['scan', '--config', cfg, '--out', out]);
  assert.equal(first.code, 0);

  writeFileSync(join(repoDir, 's.mjs'), "console.log('1/2 项一致');\n");
  const second = run(['verify', '--config', cfg, '--against', out]);
  assert.equal(second.code, 1);
  // 一处变化会在两层各留一条痕：仓库结论 proven→failing、门禁结论 verified→failed、
  // 门禁数值 2/2→1/2。条数不是契约，三层留痕才是。
  assert.match(second.stdout, /漂移 \d+ 处/);
  assert.match(second.stdout, /r1：verdict proven → failing/);
  assert.match(second.stdout, /2\/2 → 1\/2/);
});

test('verify：缺少 --against → 退出码 2', () => {
  const r = run(['verify', '--config', join(FIX, 'config.json')]);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /--against/);
});

test('scan --only：产出的表被标记为不完整，退出码 3', () => {
  const r = run(['scan', '--config', join(FIX, 'config.json'), '--only', 'good']);
  assert.equal(r.code, 3);
  assert.match(r.stderr, /不完整/);
  assert.match(r.stdout, /1 个仓/);
});
