import { flattenLine } from './util.mjs';
import { formatValue, gateLabel } from './format.mjs';

const KINDS = ['tap', 'ratio', 'exit', 'exports'];

// 单元格要能一眼看出「没有证据」和「证据是零」的区别：
//   -  没有这条门禁      ?  跑了但取不到数      缺  声明了但没实现
//   !  跑不起来          ·  被过滤掉            数字  真实执行的结果
function cellOf(gates) {
  if (gates.length === 0) return '-';
  if (gates.some((g) => g.verdict === 'error')) return '!';
  if (gates.some((g) => g.verdict === 'absent')) return '缺';
  if (gates.some((g) => g.verdict === 'unparsed')) return '?';
  if (gates.some((g) => g.verdict === 'skipped')) return '·';
  return gates.map(formatValue).join('+');
}

function cellsOf(repo) {
  const cells = {};
  for (const kind of KINDS) {
    cells[kind] = cellOf(repo.gates.filter((g) => g.kind === kind));
  }
  return cells;
}

// 终端表格：列宽由内容决定，行序由仓库名决定。
// 不打印耗时 —— 耗时会让两次输出不同，读者就无法判断「这次和上次一样」。
export function renderConsole(sheet) {
  const rows = sheet.repos.map((r) => ({ name: r.name, verdict: r.verdict, cells: cellsOf(r) }));
  const wName = Math.max(4, ...rows.map((r) => r.name.length));
  const wVerdict = Math.max(7, ...rows.map((r) => r.verdict.length));
  const wKind = {};
  for (const kind of KINDS) {
    wKind[kind] = Math.max(kind.length, ...rows.map((r) => r.cells[kind].length));
  }

  const lines = [];
  lines.push(`证据表：${sheet.totals.repos} 个仓 / ${sheet.totals.gates.total} 个门禁`);
  lines.push(`head ${sheet.chain.head}`);
  lines.push('');
  lines.push(['repo'.padEnd(wName), 'verdict'.padEnd(wVerdict), ...KINDS.map((k) => k.padEnd(wKind[k]))].join('  ').trimEnd());
  for (const r of rows) {
    lines.push(
      [r.name.padEnd(wName), r.verdict.padEnd(wVerdict), ...KINDS.map((k) => r.cells[k].padEnd(wKind[k]))]
        .join('  ')
        .trimEnd(),
    );
  }

  const t = sheet.totals;
  lines.push('');
  lines.push(
    `汇总：proven ${t.repoVerdicts.proven} / failing ${t.repoVerdicts.failing} / partial ${t.repoVerdicts.partial} / empty ${t.repoVerdicts.empty}`,
  );
  lines.push(`用例合计 ${t.tests.sum}（${t.tests.gates} 个 tap 门禁）`);
  lines.push(`导出合计 ${t.exports.sum}（${t.exports.gates} 个 exports 门禁）`);
  return lines.join('\n');
}

function esc(text) {
  return String(text ?? '').replace(/`/g, '').replace(/\|/g, '\\|');
}

function codeCell(text) {
  const s = esc(flattenLine(text));
  return s ? `\`${s}\`` : '—';
}

export function renderMarkdown(sheet, { stamp = null } = {}) {
  const t = sheet.totals;
  const lines = [];
  lines.push('# 证据表');
  lines.push('');
  lines.push('> 由 `proofsheet scan` 生成。表里每个数字都来自一次真实执行；配置里不允许出现数字。');
  if (stamp) lines.push(`> 生成时间：${stamp}`);
  lines.push('');
  lines.push(
    `- 仓库：${t.repos}（proven ${t.repoVerdicts.proven} / failing ${t.repoVerdicts.failing} / partial ${t.repoVerdicts.partial} / empty ${t.repoVerdicts.empty}）`,
  );
  lines.push(
    `- 门禁：${t.gates.total}（verified ${t.gates.verified} / failed ${t.gates.failed} / unparsed ${t.gates.unparsed} / absent ${t.gates.absent} / error ${t.gates.error}）`,
  );
  lines.push(`- 用例合计：${t.tests.sum}（来自 ${t.tests.gates} 个 tap 门禁）`);
  lines.push(`- 导出合计：${t.exports.sum}（来自 ${t.exports.gates} 个 exports 门禁）`);
  lines.push(`- 链头：\`${sheet.chain.head}\``);
  lines.push('');
  lines.push('## 汇总');
  lines.push('');
  lines.push('| 仓库 | 结论 | 门禁 | 用例 | 导出 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const repo of sheet.repos) {
    const verified = repo.gates.filter((g) => g.verdict === 'verified').length;
    const tap = repo.gates.find((g) => g.kind === 'tap' && g.verdict === 'verified');
    const exp = repo.gates.find((g) => g.kind === 'exports' && g.verdict === 'verified');
    lines.push(
      `| ${esc(repo.name)} | ${repo.verdict} | ${verified}/${repo.gates.length} | ${tap ? tap.value.tests : '—'} | ${exp ? exp.value.count : '—'} |`,
    );
  }
  lines.push('');
  lines.push('## 明细');
  lines.push('');
  lines.push('| 仓库 | 门禁 | 结论 | 规则 | 值 | 证据 |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const repo of sheet.repos) {
    for (const gate of repo.gates) {
      lines.push(
        `| ${esc(repo.name)} | ${gate.kind} \`${esc(gateLabel(gate))}\` | ${gate.verdict} | ${gate.rule ?? '—'} | ${formatValue(gate)} | ${codeCell(gate.evidence)} |`,
      );
    }
  }
  lines.push('');
  return lines.join('\n');
}
