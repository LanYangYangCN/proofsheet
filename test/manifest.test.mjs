import test from 'node:test';
import assert from 'node:assert/strict';
import { chainRepos, verifyChain } from '../src/manifest.mjs';
import { sha256 } from '../src/util.mjs';

const r = (name, extra = {}) => ({ name, path: name, verdict: 'proven', gates: [], ...extra });

test('链头长度是 64 位十六进制', () => {
  const { head } = chainRepos([r('a'), r('b')]);
  assert.match(head, /^[0-9a-f]{64}$/);
});

test('同内容两次计算得到同一个链头', () => {
  const a = chainRepos([r('a'), r('b')]);
  const b = chainRepos([r('a'), r('b')]);
  assert.equal(a.head, b.head);
});

test('输入顺序不影响链头（链按仓库名排序）', () => {
  const a = chainRepos([r('a'), r('b'), r('c')]);
  const b = chainRepos([r('c'), r('a'), r('b')]);
  assert.equal(a.head, b.head);
});

test('空仓库列表的链头是 sha256(GENESIS)', () => {
  const { head, entries } = chainRepos([]);
  assert.equal(head, sha256('GENESIS'));
  assert.deepEqual(entries, []);
});

test('verifyChain：完整链通过', () => {
  const repos = [r('a'), r('b')];
  const check = verifyChain(repos, chainRepos(repos));
  assert.equal(check.ok, true);
});

test('verifyChain：改一条证据的数值 → 断在该仓库', () => {
  const repos = [r('a'), r('b', { verdict: 'failing' })];
  const chain = chainRepos(repos);
  repos[1].verdict = 'proven';
  const check = verifyChain(repos, chain);
  assert.equal(check.ok, false);
  assert.equal(check.brokenAt, 'b');
});

test('verifyChain：删掉尾部条目 → 断（长度不一致）', () => {
  const repos = [r('a'), r('b')];
  const chain = chainRepos(repos);
  const check = verifyChain([repos[0]], chain);
  assert.equal(check.ok, false);
  assert.match(check.reason, /条目数/);
});

test('verifyChain：只改链头 → 断', () => {
  const repos = [r('a')];
  const chain = chainRepos(repos);
  chain.head = sha256('别的');
  const check = verifyChain(repos, chain);
  assert.equal(check.ok, false);
});

test('verifyChain：条目名字被换 → 断', () => {
  const repos = [r('a'), r('b')];
  const chain = chainRepos(repos);
  chain.entries[0].name = 'z';
  const check = verifyChain(repos, chain);
  assert.equal(check.ok, false);
});

test('verifyChain：没有链 → 明确报错，不静默通过', () => {
  const check = verifyChain([r('a')], null);
  assert.equal(check.ok, false);
  assert.match(check.reason, /没有可用的哈希链/);
});
