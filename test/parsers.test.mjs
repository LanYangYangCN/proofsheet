import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTap, parseRatio, parseExit, parseByKind } from '../src/parsers.mjs';

const TAP_ONE = `TAP version 13
ok 1 - a
1..1
# tests 1
# suites 0
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12
`;

const TAP_TWO_FILES = `TAP version 13
# Subtest: test/a.test.mjs
ok 1 - a
1..1
# tests 1
# pass 1
# fail 0
# Subtest: test/b.test.mjs
ok 2 - b
ok 3 - c
1..2
# tests 2
# pass 2
# fail 0
# tests 3
# pass 3
# fail 0
# skipped 0
# cancelled 0
# todo 0
`;

test('parseTap：单文件计数', () => {
  const r = parseTap(TAP_ONE);
  assert.equal(r.value.tests, 1);
  assert.equal(r.value.pass, 1);
  assert.equal(r.value.fail, 0);
});

test('parseTap：多文件时取最大块（总量），不取最后一块', () => {
  const r = parseTap(TAP_TWO_FILES);
  assert.equal(r.value.tests, 3);
  assert.equal(r.value.pass, 3);
});

test('parseTap：没有 # tests 时返回 null', () => {
  assert.equal(parseTap('all good\n1/2 done'), null);
});

test('parseTap：空输出返回 null', () => {
  assert.equal(parseTap(''), null);
  assert.equal(parseTap(undefined), null);
});

test('parseTap：缺少 # fail 时 fail 为 null（不是 0）', () => {
  const r = parseTap('# tests 2\n# pass 2\n');
  assert.equal(r.value.tests, 2);
  assert.equal(r.value.fail, null);
});

test('parseTap：重复字段会开新块，不会把两个文件的计数混在一起', () => {
  const r = parseTap('# tests 1\n# pass 1\n# fail 0\n# tests 2\n# pass 2\n# fail 0\n');
  assert.equal(r.value.tests, 2);
  assert.equal(r.value.pass, 2);
});

test('parseTap：evidence 保留命中的原始行', () => {
  const r = parseTap(TAP_ONE);
  assert.match(r.evidence, /# tests 1/);
  assert.match(r.evidence, /# fail 0/);
});

test('parseTap：skipped 与 todo 一并解析', () => {
  const r = parseTap('# tests 4\n# pass 2\n# fail 0\n# skipped 1\n# todo 1\n');
  assert.equal(r.value.skipped, 1);
  assert.equal(r.value.todo, 1);
});

test('parseTap：# tests 0 是合法计数，不是「取不到」', () => {
  const r = parseTap('# tests 0\n# pass 0\n# fail 0\n');
  assert.equal(r.value.tests, 0);
  assert.equal(r.value.fail, 0);
});

test('parseRatio：取 9/9', () => {
  const r = parseRatio('sync: 9/9 项一致\n');
  assert.deepEqual(r.value, { numerator: 9, denominator: 9 });
});

test('parseRatio：多个比例取最后一个', () => {
  const r = parseRatio('3/3 项\n8/9 项\n9/9 项一致\n');
  assert.deepEqual(r.value, { numerator: 9, denominator: 9 });
});

test('parseRatio：日期不会被当成比例', () => {
  const r = parseRatio('2026/12/13 12:00 开始\n2/2 项一致\n');
  assert.deepEqual(r.value, { numerator: 2, denominator: 2 });
});

test('parseRatio：n > m 的片段被跳过', () => {
  const r = parseRatio('12/3 不是比例\n');
  assert.equal(r, null);
});

test('parseRatio：没有比例时返回 null', () => {
  assert.equal(parseRatio('全部通过\n'), null);
  assert.equal(parseRatio(''), null);
});

test('parseRatio：分母为 0 被跳过', () => {
  assert.equal(parseRatio('0/0 项\n'), null);
});

test('parseRatio：evidence 是命中那一行', () => {
  const r = parseRatio('前一行\n7/8 项一致\n');
  assert.equal(r.evidence, '7/8 项一致');
});

test('parseExit：0 与非零都是合法证据', () => {
  assert.deepEqual(parseExit(0).value, { code: 0 });
  assert.deepEqual(parseExit(1).value, { code: 1 });
});

test('parseExit：没有退出码（被信号终止）返回 null', () => {
  assert.equal(parseExit(null), null);
  assert.equal(parseExit(undefined), null);
});

test('parseByKind：按类型分派', () => {
  assert.equal(parseByKind('tap', { stdout: TAP_ONE, code: 0 }).value.tests, 1);
  assert.equal(parseByKind('ratio', { stdout: '1/1', code: 0 }).value.denominator, 1);
  assert.equal(parseByKind('exit', { stdout: '', code: 0 }).value.code, 0);
});

test('parseByKind：未知类型返回 null', () => {
  assert.equal(parseByKind('nope', { stdout: '', code: 0 }), null);
});
