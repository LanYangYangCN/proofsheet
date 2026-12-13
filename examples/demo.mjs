#!/usr/bin/env node
// 演示：三个仓 —— 全绿 / 部分证据 / 有失败。
// 夹具在临时目录里现造，不依赖本仓的 fixtures/（那是给测试用的，
// 名字与用例数会随测试演进而变，不适合当 README 的稳定输出）。
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = join(ROOT, 'bin', 'proofsheet.mjs');
const dir = mkdtempSync(join(tmpdir(), 'proofsheet-demo-'));

function writeRepo(name, files) {
  const base = join(dir, name);
  mkdirSync(join(base, 'src'), { recursive: true });
  for (const [rel, body] of Object.entries(files)) writeFileSync(join(base, rel), body);
}

writeRepo('alpha', {
  'package.json': JSON.stringify({
    name: 'alpha',
    private: true,
    type: 'module',
    scripts: { test: 'node --test case.mjs', sync: 'node sync.mjs', 'check:readme': 'node ok.mjs' },
  }),
  'case.mjs': `import test from 'node:test';
import assert from 'node:assert/strict';
test('a', () => assert.equal(1, 1));
test('b', () => assert.equal('x', 'x'));
test('c', () => assert.deepEqual([1], [1]));
`,
  'sync.mjs': "console.log('sync: 6/6 项一致');\n",
  'ok.mjs': "console.log('readme ok');\n",
  'src/index.mjs': 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n',
});

writeRepo('beta', {
  'package.json': JSON.stringify({
    name: 'beta',
    private: true,
    type: 'module',
    scripts: { test: 'node --test case.mjs', sync: 'node sync.mjs' },
  }),
  'case.mjs': `import test from 'node:test';
import assert from 'node:assert/strict';
test('只有一条', () => assert.equal(1, 1));
`,
  'sync.mjs': "console.log('sync: 3/4 项一致');\n",
  'src/index.mjs': 'export const only = 1;\n',
});

writeRepo('gamma', {
  'package.json': JSON.stringify({
    name: 'gamma',
    private: true,
    type: 'module',
    scripts: { test: 'node quiet.mjs' },
  }),
  'quiet.mjs': "console.log('all good');\n",
  'src/index.mjs': 'export const g = 1;\n',
});

const config = join(dir, 'config.json');
writeFileSync(
  config,
  JSON.stringify({
    root: '.',
    repos: [
      {
        name: 'alpha',
        gates: [
          { kind: 'tap', cmd: 'npm test' },
          { kind: 'ratio', cmd: 'npm run sync' },
          { kind: 'exit', cmd: 'npm run check:readme' },
          { kind: 'exports', module: 'src/index.mjs' },
        ],
      },
      {
        name: 'beta',
        gates: [
          { kind: 'tap', cmd: 'npm test' },
          { kind: 'ratio', cmd: 'npm run sync' },
        ],
      },
      {
        name: 'gamma',
        gates: [
          { kind: 'tap', cmd: 'npm test' },
          { kind: 'ratio', cmd: 'npm run sync' },
        ],
      },
    ],
  }),
);

function cli(args) {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd: ROOT, encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

const sheetPath = join(dir, 'sheet.json');
const scan = cli(['scan', '--config', config, '--out', sheetPath]);
// 「已写出 …」里的临时路径每次不同，不放进演示输出（README 要逐字节稳定）。
console.log(
  scan.stdout
    .split('\n')
    .filter((line) => !line.startsWith('已写出'))
    .join('\n')
    .trimEnd(),
);
assert.equal(scan.code, 1, '混合夹具应退出 1（有真实失败）');
assert.match(scan.stdout, /alpha\s+proven/);
assert.match(scan.stdout, /beta\s+failing/);
assert.match(scan.stdout, /gamma\s+partial/);
assert.match(scan.stdout, /用例合计 4/);

// 不以 `$ ` 开头：这一行是演示自己打印的分节标题，不是读者要执行的命令。
// README 里的 `$ ` 行会被 check:readme 真跑，混进假命令会让那道门禁变成摆设。
console.log('\n—— proofsheet verify --against sheet.json');
const verify = cli(['verify', '--config', config, '--against', sheetPath, '--json']);
const parsed = JSON.parse(verify.stdout);
console.log(`same=${parsed.same}  changes=${parsed.changes.length}`);
assert.equal(parsed.same, true, '同一份配置重跑应无漂移');

// 篡改一条证据，链立刻断在那一仓。
console.log('\n—— 改掉 alpha 的用例数后，proofsheet chain');
const tampered = join(dir, 'tampered.json');
const sheet = JSON.parse(readFileSync(sheetPath, 'utf8'));
sheet.repos[0].gates[0].value.tests += 1;
writeFileSync(tampered, JSON.stringify(sheet));
const chain = cli(['chain', '--sheet', tampered]);
console.log(`exit=${chain.code}  ${chain.stderr.trim()}`);
assert.equal(chain.code, 1, '被改过的证据表必须被拒');

try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  // 临时目录删不掉不影响结论
}
console.log('\n全部断言通过。');
