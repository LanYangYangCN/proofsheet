// 展示层的最小公共函数。纯叶子，供 render 与 drift 共用，
// 避免两处各写一套「值怎么显示」——那种重复会让漂移报告与表格对不上。

export function formatValue(gate) {
  const v = gate && gate.value;
  if (!v) return '—';
  if (gate.kind === 'tap') return String(v.tests);
  if (gate.kind === 'ratio') return `${v.numerator}/${v.denominator}`;
  if (gate.kind === 'exit') return v.code === 0 ? 'ok' : `exit ${v.code}`;
  if (gate.kind === 'exports') return String(v.count);
  return '—';
}

export function gateLabel(gate) {
  if (gate.cmd) return gate.cmd;
  if (gate.module) return gate.module;
  return gate.kind;
}

export function gateKey(gate) {
  return `${gate.kind}:${gate.cmd || gate.module || ''}`;
}
