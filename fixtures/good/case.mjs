import test from 'node:test';
import assert from 'node:assert/strict';

test('加法', () => {
  assert.equal(1 + 1, 2);
});

test('字符串', () => {
  assert.equal('a' + 'b', 'ab');
});

test('数组', () => {
  assert.deepEqual([1, 2], [1, 2]);
});
