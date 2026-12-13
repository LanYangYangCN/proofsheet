import { canonicalJson, sha256 } from './util.mjs';

// 哈希链：每一条仓库证据的哈希 = sha256(上一条哈希 + 该条证据的规范 JSON)。
// 两个刻意的设计：
//   1. 链只覆盖 repos，不覆盖 meta（时间戳、node 版本、平台）。环境字段一旦进链，
//      换台机器就「证据漂移」，CI 每天红一次，最后大家把检查关掉。
//   2. 条目按仓库名排序后入链。顺序由数据决定，不由执行顺序决定。
export function chainRepos(repos) {
  let prev = 'GENESIS';
  const entries = [];
  for (const repo of [...repos].sort((a, b) => a.name.localeCompare(b.name))) {
    const hash = sha256(`${prev}\n${canonicalJson(repo)}`);
    entries.push({ name: repo.name, hash });
    prev = hash;
  }
  return { head: entries.length === 0 ? sha256('GENESIS') : prev, entries };
}

// 返回第一个断点。断点位置比「断了」这个结论有用得多：
// 它告诉你从哪个仓库开始不可信。
export function verifyChain(repos, chain) {
  if (!chain || typeof chain.head !== 'string' || !Array.isArray(chain.entries)) {
    return { ok: false, brokenAt: null, reason: '证据表里没有可用的哈希链' };
  }
  const sorted = [...repos].sort((a, b) => a.name.localeCompare(b.name));
  if (chain.entries.length !== sorted.length) {
    return {
      ok: false,
      brokenAt: null,
      reason: `链条目数 ${chain.entries.length} 与仓库数 ${sorted.length} 不一致（可能被删过条目）`,
    };
  }
  let prev = 'GENESIS';
  for (let i = 0; i < sorted.length; i += 1) {
    const expected = sha256(`${prev}\n${canonicalJson(sorted[i])}`);
    const stored = chain.entries[i];
    if (stored.name !== sorted[i].name) {
      return { ok: false, brokenAt: sorted[i].name, reason: `第 ${i + 1} 条的名字是 ${stored.name}，与仓库 ${sorted[i].name} 不符` };
    }
    if (stored.hash !== expected) {
      return { ok: false, brokenAt: sorted[i].name, reason: `第 ${i + 1} 条（${sorted[i].name}）的哈希与内容不符` };
    }
    prev = expected;
  }
  const head = sorted.length === 0 ? sha256('GENESIS') : prev;
  if (head !== chain.head) {
    return { ok: false, brokenAt: null, reason: '链头与内容重算结果不一致（尾部可能被追加或替换）' };
  }
  return { ok: true, brokenAt: null, reason: `${sorted.length} 条证据链完整` };
}
