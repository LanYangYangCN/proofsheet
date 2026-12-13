import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  splitCommand,
  resolveBin,
  scriptNameOf,
  hasScript,
  readPkg,
  runCommand,
  countExports,
  childEnv,
} from '../src/run.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIX = join(ROOT, 'fixtures');

test('splitCommand：多个空格也能切', () => {
  assert.deepEqual(splitCommand('npm   run  sync '), ['npm', 'run', 'sync']);
});

test('splitCommand：空命令得到空数组', () => {
  assert.deepEqual(splitCommand(''), []);
  assert.deepEqual(splitCommand(undefined), []);
});

test('resolveBin：node 指向当前运行时（保证 CI 与本地同一个 node）', () => {
  assert.equal(resolveBin('node'), process.execPath);
});

test('scriptNameOf：识别 npm test / npm start / npm run x', () => {
  assert.equal(scriptNameOf('npm test'), 'test');
  assert.equal(scriptNameOf('npm start'), 'start');
  assert.equal(scriptNameOf('npm run sync'), 'sync');
  assert.equal(scriptNameOf('npm run sync -- --json'), 'sync');
});

test('scriptNameOf：非 npm 命令返回 null', () => {
  assert.equal(scriptNameOf('node --test'), null);
  assert.equal(scriptNameOf('npm'), null);
  assert.equal(scriptNameOf('npx foo'), null);
});

test('hasScript：存在与不存在', () => {
  assert.equal(hasScript(join(FIX, 'good'), 'sync'), true);
  assert.equal(hasScript(join(FIX, 'good'), 'nope'), false);
});

test('hasScript：没有 package.json 时返回 false', () => {
  assert.equal(hasScript(join(FIX, 'missing'), 'test'), false);
});

test('readPkg：读不到返回 null', () => {
  assert.equal(readPkg(join(FIX, 'missing')), null);
});

test('runCommand：成功命令', () => {
  const r = runCommand('node --version', { cwd: ROOT });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /^v\d+\./);
  assert.equal(r.spawnError, null);
});

test('runCommand：非零退出码是合法证据，不是执行失败', () => {
  const r = runCommand('node -e process.exit(3)', { cwd: ROOT });
  assert.equal(r.code, 3);
  assert.equal(r.spawnError, null);
});

test('runCommand：二进制不存在 → spawnError', () => {
  const r = runCommand('definitely-not-a-real-binary-xyz --help', { cwd: ROOT });
  assert.equal(r.code, null);
  assert.equal(r.spawnError, 'ENOENT');
});

test('runCommand：空命令 → EMPTY_COMMAND', () => {
  const r = runCommand('   ', { cwd: ROOT });
  assert.equal(r.spawnError, 'EMPTY_COMMAND');
});

test('countExports：数出真实导出数', () => {
  const r = countExports(join(FIX, 'good'), 'src/index.mjs');
  assert.equal(r.ok, true);
  assert.equal(r.count, 3);
  assert.deepEqual(r.sample, ['alpha', 'beta', 'gamma']);
  assert.match(r.keysHash, /^[0-9a-f]{64}$/);
});

test('countExports：导入抛错 → ok:false，不返回 0', () => {
  const r = countExports(FIX, 'throws.mjs');
  assert.equal(r.ok, false);
  assert.match(r.error, /boom/);
});

test('countExports：文件不存在 → ok:false', () => {
  const r = countExports(FIX, 'nope.mjs');
  assert.equal(r.ok, false);
});

test('childEnv：剥掉 NODE_TEST_CONTEXT 与 NODE_V8_COVERAGE', () => {
  const savedCtx = process.env.NODE_TEST_CONTEXT;
  const savedCov = process.env.NODE_V8_COVERAGE;
  process.env.NODE_TEST_CONTEXT = 'child-v8';
  process.env.NODE_V8_COVERAGE = '/tmp/cov';
  try {
    const env = childEnv();
    assert.equal('NODE_TEST_CONTEXT' in env, false);
    assert.equal('NODE_V8_COVERAGE' in env, false);
    assert.equal(env.CI, '1');
  } finally {
    if (savedCtx === undefined) delete process.env.NODE_TEST_CONTEXT;
    else process.env.NODE_TEST_CONTEXT = savedCtx;
    if (savedCov === undefined) delete process.env.NODE_V8_COVERAGE;
    else process.env.NODE_V8_COVERAGE = savedCov;
  }
});

// 回归：这条用例本身就跑在 node --test 里。
// 不剥 NODE_TEST_CONTEXT 时，子进程的 node --test 会用 v8 序列化协议输出，
// stdout 里一行 `# tests` 都没有 —— 计数取不到，门禁静默降级成 unparsed。
test('runCommand：在测试运行器内部也能拿到 TAP 计数', () => {
  const r = runCommand('node --test case.mjs', { cwd: join(FIX, 'good') });
  assert.match(r.stdout, /# tests 3/);
  assert.match(r.stdout, /# fail 0/);
});
