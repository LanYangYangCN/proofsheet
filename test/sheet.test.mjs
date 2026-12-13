import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet, assertSheetShape, TOOL, SHEET_VERSION } from '../src/sheet.mjs';

// 这一组的存在理由：totals 之前没有任何直接断言。
// 变异测试把「只累加 verified 的 tap」改成「所有 tap 都累加」，
// 143 个用例全绿 —— 汇总数字包含不可采信的计数，而没人发现。

const gate = (kind, value, verdict = 'verified') => ({
  kind,
  cmd: kind === 'exports' ? null : `run ${kind}`,
  module: kind === 'exports' ? 'src/index.mjs' : null,
  verdict,
  rule: null,
  reason: '',
  value,
  evidence: '',
});

const repo = (name, verdict, gates) => ({ name, path: name, verdict, gates });

test('totals：用例合计只累加 verified 的 tap 门禁', () => {
  const sheet = buildSheet({
    root: '/x',
    results: [
      repo('a', 'proven', [gate('tap', { tests: 10, pass: 10, fail: 0 })]),
      // 有失败用例：计数完整但结论为负，它的 tests 不能进「用例合计」。
      repo('b', 'failing', [gate('tap', { tests: 5, pass: 4, fail: 1 }, 'failed')]),
      // 取不到数：value 为 null，更不该进合计。
      repo('c', 'partial', [gate('tap', null, 'unparsed')]),
    ],
  });
  assert.equal(sheet.totals.tests.sum, 10);
  assert.equal(sheet.totals.tests.gates, 1);
  assert.equal(sheet.totals.tests.repos, 1);
});

test('totals：导出合计只累加 verified 的 exports 门禁', () => {
  const sheet = buildSheet({
    root: '/x',
    results: [
      repo('a', 'proven', [gate('exports', { count: 7 })]),
      repo('b', 'failing', [gate('exports', { count: 3 }, 'failed')]),
      repo('c', 'partial', [gate('exports', null, 'error')]),
    ],
  });
  assert.equal(sheet.totals.exports.sum, 7);
  assert.equal(sheet.totals.exports.gates, 1);
});

test('totals：同一仓有两条 tap 门禁时都算，但 repos 只算一次', () => {
  const sheet = buildSheet({
    root: '/x',
    results: [
      repo('a', 'proven', [
        gate('tap', { tests: 4, pass: 4, fail: 0 }),
        gate('tap', { tests: 6, pass: 6, fail: 0 }),
      ]),
    ],
  });
  assert.equal(sheet.totals.tests.sum, 10);
  assert.equal(sheet.totals.tests.gates, 2);
  assert.equal(sheet.totals.tests.repos, 1);
});

test('totals：门禁分类计数与总数一致', () => {
  const sheet = buildSheet({
    root: '/x',
    results: [
      repo('a', 'proven', [gate('exit', { code: 0 })]),
      repo('b', 'failing', [gate('exit', { code: 1 }, 'failed')]),
      repo('c', 'partial', [gate('exit', null, 'unparsed')]),
    ],
  });
  const g = sheet.totals.gates;
  assert.equal(g.total, 3);
  assert.equal(g.verified, 1);
  assert.equal(g.failed, 1);
  assert.equal(g.unparsed, 1);
  assert.equal(g.verified + g.failed + g.unparsed + g.absent + g.error + g.skipped, g.total);
});

test('totals：仓库结论分类计数之和等于仓库数', () => {
  const sheet = buildSheet({
    root: '/x',
    results: [
      repo('a', 'proven', [gate('exit', { code: 0 })]),
      repo('b', 'failing', [gate('exit', { code: 1 }, 'failed')]),
      repo('c', 'partial', [gate('exit', null, 'unparsed')]),
      repo('d', 'empty', []),
    ],
  });
  const rv = sheet.totals.repoVerdicts;
  assert.equal(rv.proven + rv.failing + rv.partial + rv.empty, sheet.totals.repos);
  assert.equal(rv.empty, 1);
});

test('buildSheet：仓库按名字排序（哈希链顺序由数据决定）', () => {
  const sheet = buildSheet({
    root: '/x',
    results: [repo('c', 'empty', []), repo('a', 'empty', []), repo('b', 'empty', [])],
  });
  assert.deepEqual(sheet.repos.map((r) => r.name), ['a', 'b', 'c']);
});

test('buildSheet：filtered 标记进 meta', () => {
  const plain = buildSheet({ root: '/x', results: [] });
  assert.equal(plain.meta.filtered, false);
  const filtered = buildSheet({ root: '/x', results: [], filtered: true });
  assert.equal(filtered.meta.filtered, true);
});

test('buildSheet：exports 门禁不产生 cmd 字段', () => {
  const sheet = buildSheet({ root: '/x', results: [repo('a', 'proven', [gate('exports', { count: 1 })])] });
  const g = sheet.repos[0].gates[0];
  assert.equal(Object.prototype.hasOwnProperty.call(g, 'cmd'), false);
  assert.equal(g.module, 'src/index.mjs');
});

test('buildSheet：非数字退出码不写进 code 字段', () => {
  const sheet = buildSheet({ root: '/x', results: [repo('a', 'proven', [gate('exit', { code: 0 })])] });
  const g = sheet.repos[0].gates[0];
  assert.equal(g.code, undefined);
});

test('assertSheetShape：tool / 版本 / repos / chain 缺失都抛错', () => {
  const good = buildSheet({ root: '/x', results: [] });
  assert.equal(assertSheetShape(good), good);

  assert.throws(() => assertSheetShape(null), /不是对象/);
  assert.throws(() => assertSheetShape({ ...good, tool: 'other' }), /不是/);
  assert.throws(() => assertSheetShape({ ...good, sheetVersion: 99 }), /版本/);
  assert.throws(() => assertSheetShape({ ...good, repos: null }), /repos/);
  assert.throws(() => assertSheetShape({ ...good, chain: {} }), /chain/);
});

test('buildSheet：空仓库列表的链头是 GENESIS 的哈希（不是空串）', () => {
  const sheet = buildSheet({ root: '/x', results: [] });
  assert.match(sheet.chain.head, /^[0-9a-f]{64}$/);
  assert.equal(sheet.chain.entries.length, 0);
  assert.equal(sheet.tool, TOOL);
  assert.equal(sheet.sheetVersion, SHEET_VERSION);
});
