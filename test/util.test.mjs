import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, sha256, shortHash, flattenLine } from '../src/util.mjs';

// 这一组的存在理由：canonicalJson 是哈希链的地基，但它的键序无关性
// 一直没有被直接断言过。变异测试把 `.sort()` 删掉，整个套件仍然全绿 ——
// 说明 143 个用例里没有一个真的依赖「同一份证据 ⇒ 同一串字节」。

test('canonicalJson：键序不影响结果', () => {
  assert.equal(canonicalJson({ b: 1, a: 2 }), canonicalJson({ a: 2, b: 1 }));
  assert.equal(canonicalJson({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test('canonicalJson：嵌套对象的键序同样无关', () => {
  const x = { outer: { z: 1, a: { y: 2, b: 3 } } };
  const y = { outer: { a: { b: 3, y: 2 }, z: 1 } };
  assert.equal(canonicalJson(x), canonicalJson(y));
});

test('canonicalJson：数组顺序是有意义的，不能被排序', () => {
  assert.notEqual(canonicalJson([1, 2]), canonicalJson([2, 1]));
});

test('canonicalJson：undefined 视为键不存在', () => {
  assert.equal(canonicalJson({ a: 1, b: undefined }), '{"a":1}');
  assert.equal(canonicalJson({ b: undefined }), '{}');
});

test('canonicalJson：数组里的 undefined 变成 null（保留位置）', () => {
  assert.equal(canonicalJson([1, undefined, 3]), '[1,null,3]');
});

test('canonicalJson：无空白（空白会让哈希随格式化漂移）', () => {
  assert.equal(canonicalJson({ a: [1, { b: 2 }] }), '{"a":[1,{"b":2}]}');
});

test('canonicalJson：字符串按 JSON 规则转义', () => {
  assert.equal(canonicalJson('a"b'), '"a\\"b"');
  assert.equal(canonicalJson('a\nb'), '"a\\nb"');
  assert.equal(canonicalJson('中文'), '"中文"');
});

test('canonicalJson：非有限数字直接抛错，不静默变成 null', () => {
  assert.throws(() => canonicalJson(NaN), /有限值/);
  assert.throws(() => canonicalJson(Infinity), /有限值/);
  assert.throws(() => canonicalJson({ a: -Infinity }), /有限值/);
});

test('canonicalJson：不支持的类型抛错（而不是悄悄忽略）', () => {
  assert.throws(() => canonicalJson(() => {}), /不支持的类型/);
  assert.throws(() => canonicalJson(Symbol('x')), /不支持的类型/);
});

test('canonicalJson：null 与布尔值', () => {
  assert.equal(canonicalJson(null), 'null');
  assert.equal(canonicalJson(true), 'true');
  assert.equal(canonicalJson(false), 'false');
});

test('sha256：已知向量', () => {
  // 空串的 sha256 是公开常量，用它当基准比拿自己算的值当基准可靠。
  assert.equal(sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('sha256：非字符串输入先转字符串', () => {
  assert.equal(sha256(123), sha256('123'));
  assert.equal(sha256(null), sha256('null'));
});

test('shortHash：取前 12 位', () => {
  assert.equal(shortHash('abcdef0123456789'), 'abcdef012345');
  assert.equal(shortHash('abc').length, 3);
});

test('flattenLine：压平换行与多余空白', () => {
  assert.equal(flattenLine('a\n b\t\tc'), 'a b c');
});

test('flattenLine：超长截断并加省略号', () => {
  const out = flattenLine('x'.repeat(300), 20);
  assert.equal(out.length, 20);
  assert.ok(out.endsWith('…'));
});

test('flattenLine：不超长时原样返回', () => {
  assert.equal(flattenLine('short', 20), 'short');
});
