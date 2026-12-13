import test from 'node:test';
import assert from 'node:assert/strict';

test('通过的那条', () => {
  assert.equal(1, 1);
});

test('失败的那条', () => {
  assert.equal(1, 2);
});
