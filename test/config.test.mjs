import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateConfig, loadConfig } from '../src/config.mjs';

const BASE = resolve('/tmp/base');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function ok() {
  return {
    root: '.',
    repos: [{ name: 'r1', gates: [{ kind: 'exit', cmd: 'node -e 0' }] }],
  };
}

test('合法配置：解析出绝对路径', () => {
  const { config, errors } = validateConfig(ok(), { baseDir: BASE });
  assert.deepEqual(errors, []);
  assert.equal(config.repos.length, 1);
  assert.equal(config.repos[0].path, resolve(BASE, 'r1'));
});

test('root 缺省为 "."，相对配置文件目录解析', () => {
  const raw = ok();
  delete raw.root;
  const { config, errors } = validateConfig(raw, { baseDir: BASE });
  assert.deepEqual(errors, []);
  assert.equal(config.root, BASE);
});

test('root 可以指向上级目录', () => {
  const raw = ok();
  raw.root = '../..';
  const { config } = validateConfig(raw, { baseDir: BASE });
  assert.equal(config.root, resolve(BASE, '../..'));
});

test('配置里出现数字 → PF040（核心不变量）', () => {
  const raw = ok();
  raw.repos[0].gates[0].expect = 3;
  const { config, errors } = validateConfig(raw, { baseDir: BASE });
  assert.equal(config, null);
  assert.ok(errors.some((e) => e.code === 'PF040'));
});

// 上面那条不够：`expect` 这个键名本身就在黑名单里，所以就算把「值是数字」
// 这条检查整段删掉，它仍然会绿。变异测试就是这么发现的（#11 存活）。
// 这里断言的是**数字本身**被单独报出来，不依赖键名。
test('数字本身要被单独拒绝，不能只靠键名黑名单', () => {
  const raw = ok();
  raw.repos[0].gates[0].expect = 3;
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(
    errors.some((e) => e.code === 'PF040' && e.message.includes('是数字 3')),
    '数字要独立于键名被报出来，否则换个键名就能自报期望值',
  );
});

test('嵌套的数字也会被抓到', () => {
  const raw = ok();
  raw.repos[0].gates[0].cmd = 'node -e 0';
  raw.repos[0].threshold = 0.95;
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.code === 'PF040' && e.message.includes('threshold')));
});

test('被禁止的键即使值是字符串也报错（防止换皮自报）', () => {
  const raw = ok();
  raw.repos[0].gates[0].count = '3';
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.code === 'PF040'));
});

test('未知顶层键 → 报错（拼错不能被静默忽略）', () => {
  const raw = ok();
  raw.repo = [];
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('未知的顶层键')));
});

test('repos 缺失 → 报错', () => {
  const { config, errors } = validateConfig({ root: '.' }, { baseDir: BASE });
  assert.equal(config, null);
  assert.ok(errors.length > 0);
});

test('repos 为空数组 → 报错', () => {
  const { errors } = validateConfig({ root: '.', repos: [] }, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('非空数组')));
});

test('仓库名含斜杠 → 报错（表格与哈希链都要能唯一定位）', () => {
  const raw = ok();
  raw.repos[0].name = 'a/b';
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('仓库目录名')));
});

test('仓库名重复 → 报错', () => {
  const raw = ok();
  raw.repos.push({ name: 'r1', gates: [] });
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('重复')));
});

test('gates 不是数组 → 报错', () => {
  const raw = ok();
  raw.repos[0].gates = {};
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('gates 必须是数组')));
});

test('gates 允许空数组（表示这个仓没有证据）', () => {
  const raw = ok();
  raw.repos[0].gates = [];
  const { config, errors } = validateConfig(raw, { baseDir: BASE });
  assert.deepEqual(errors, []);
  assert.deepEqual(config.repos[0].gates, []);
});

test('kind 非法 → 报错', () => {
  const raw = ok();
  raw.repos[0].gates[0].kind = 'lint';
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('kind')));
});

test('tap 缺 cmd → 报错', () => {
  const raw = ok();
  raw.repos[0].gates = [{ kind: 'tap' }];
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('cmd')));
});

test('exports 缺 module → 报错', () => {
  const raw = ok();
  raw.repos[0].gates = [{ kind: 'exports' }];
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('module')));
});

test('exports 带 cmd → 报错（两种来源会打架）', () => {
  const raw = ok();
  raw.repos[0].gates = [{ kind: 'exports', module: 'src/index.mjs', cmd: 'node x.mjs' }];
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('不接受 cmd')));
});

test('exit 带 module → 报错', () => {
  const raw = ok();
  raw.repos[0].gates = [{ kind: 'exit', cmd: 'node -e 0', module: 'src/index.mjs' }];
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('不接受 module')));
});

test('门禁上的未知键 → 报错', () => {
  const raw = ok();
  raw.repos[0].gates[0].note = 'hi';
  const { errors } = validateConfig(raw, { baseDir: BASE });
  assert.ok(errors.some((e) => e.message.includes('未知键')));
});

test('配置不是对象 → 报错', () => {
  assert.ok(validateConfig([], { baseDir: BASE }).errors.length > 0);
  assert.ok(validateConfig(null, { baseDir: BASE }).errors.length > 0);
});

test('loadConfig：文件不存在时给出可读错误', () => {
  const { config, errors } = loadConfig('/tmp/definitely-not-here-1234.json');
  assert.equal(config, null);
  assert.match(errors[0].message, /读不到配置文件/);
});

test('loadConfig：非法 JSON 时报错而不是崩溃', () => {
  const dir = mkdtempSync(join(tmpdir(), 'proofsheet-cfg-'));
  const file = join(dir, 'bad.json');
  writeFileSync(file, '{ nope');
  const { errors } = loadConfig(file);
  assert.match(errors[0].message, /不是合法 JSON/);
});

test('loadConfig：root 相对配置文件所在目录解析', () => {
  const dir = mkdtempSync(join(tmpdir(), 'proofsheet-cfg-'));
  const file = join(dir, 'config.json');
  writeFileSync(file, JSON.stringify({ root: '..', repos: [{ name: 'r1', gates: [] }] }));
  const { config } = loadConfig(file);
  assert.equal(config.root, resolve(dir, '..'));
  assert.equal(config.repos[0].path, resolve(dir, '..', 'r1'));
});

// 这条守的是「配置文件被移动」这个动作：`root` 是相对**配置文件所在目录**解析的，
// 把 portfolio.json 从仓库根挪进 examples/ 之后，`..` 就从「工作区根」变成了
// 「proofsheet 自己」—— 于是 22 个仓全部 PF070「目录或 package.json 缺失」。
// 靠的是结构不变量而不是「兄弟仓都存在」：portfolio 的 root 按定义就是本仓的父目录，
// 所以在任何机器上都成立（克隆者没有那 22 个兄弟仓也不会假红）。
test('examples/portfolio.json 的 root 必须指向本仓的父目录（配置被移动后仍成立）', () => {
  const { config, errors } = loadConfig(join(ROOT, 'examples', 'portfolio.json'));
  assert.deepEqual(errors, []);
  assert.equal(config.root, dirname(ROOT), 'root 必须解析到 proofsheet 的父目录');
  for (const repo of config.repos) {
    assert.equal(dirname(repo.path), config.root, `${repo.name} 必须是本仓的兄弟目录`);
  }
  assert.equal(
    config.repos.some((r) => r.name === 'proofsheet'),
    false,
    '不要把 proofsheet 自己写进 portfolio（会自己扫自己）',
  );
});
