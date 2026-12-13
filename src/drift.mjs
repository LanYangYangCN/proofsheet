import { canonicalJson } from './util.mjs';
import { formatValue, gateKey } from './format.mjs';

// 漂移比对：同一份配置、两次执行之间的差异。
// 只比「结论」和「值」，不比 evidence 的措辞 —— 措辞变化不是证据变化，
// 把它算进漂移会让报告每天红一次，然后没人再看。

export function compareSheets(before, after) {
  const changes = [];
  const bmap = new Map(before.repos.map((r) => [r.name, r]));
  const amap = new Map(after.repos.map((r) => [r.name, r]));
  const names = [...new Set([...bmap.keys(), ...amap.keys()])].sort();

  for (const name of names) {
    const b = bmap.get(name);
    const a = amap.get(name);
    if (!b) {
      changes.push({ kind: 'repo-added', repo: name, gate: null, field: null, before: null, after: a.verdict });
      continue;
    }
    if (!a) {
      changes.push({ kind: 'repo-removed', repo: name, gate: null, field: null, before: b.verdict, after: null });
      continue;
    }
    if (b.verdict !== a.verdict) {
      changes.push({ kind: 'repo-verdict', repo: name, gate: null, field: 'verdict', before: b.verdict, after: a.verdict });
    }

    const bg = new Map(b.gates.map((g) => [gateKey(g), g]));
    const ag = new Map(a.gates.map((g) => [gateKey(g), g]));
    const keys = [...new Set([...bg.keys(), ...ag.keys()])].sort();

    for (const key of keys) {
      const x = bg.get(key);
      const y = ag.get(key);
      if (!x) {
        changes.push({ kind: 'gate-added', repo: name, gate: key, field: null, before: null, after: y.verdict });
        continue;
      }
      if (!y) {
        changes.push({ kind: 'gate-removed', repo: name, gate: key, field: null, before: x.verdict, after: null });
        continue;
      }
      if (x.verdict !== y.verdict) {
        changes.push({ kind: 'gate-verdict', repo: name, gate: key, field: 'verdict', before: x.verdict, after: y.verdict });
      }
      if (canonicalJson(x.value) !== canonicalJson(y.value)) {
        changes.push({
          kind: 'gate-value',
          repo: name,
          gate: key,
          field: 'value',
          before: formatValue(x),
          after: formatValue(y),
        });
      }
    }
  }

  return { same: changes.length === 0, changes };
}

export function renderChanges(changes) {
  const lines = [];
  for (const c of changes) {
    const where = c.gate ? `${c.repo} / ${c.gate}` : c.repo;
    if (c.field === null) {
      lines.push(`  · ${where}：${c.kind}`);
    } else {
      lines.push(`  · ${where}：${c.field} ${c.before} → ${c.after}`);
    }
  }
  return lines.join('\n');
}
