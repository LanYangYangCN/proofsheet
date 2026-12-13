import { chainRepos } from './manifest.mjs';

export const TOOL = 'proofsheet';
export const SHEET_VERSION = 1;

function normalizeGate(g) {
  const out = { kind: g.kind };
  if (g.cmd) out.cmd = g.cmd;
  if (g.module) out.module = g.module;
  out.verdict = g.verdict;
  out.rule = g.rule ?? null;
  out.reason = g.reason ?? '';
  out.value = g.value ?? null;
  out.evidence = g.evidence ?? '';
  if (typeof g.code === 'number') out.code = g.code;
  return out;
}

function totalsOf(repos) {
  const gates = { total: 0, verified: 0, failed: 0, unparsed: 0, absent: 0, error: 0, skipped: 0 };
  const repoVerdicts = { proven: 0, failing: 0, partial: 0, empty: 0 };
  let tests = 0;
  let testGates = 0;
  const testRepos = new Set();
  let exportsSum = 0;
  let exportGates = 0;

  for (const repo of repos) {
    if (Object.prototype.hasOwnProperty.call(repoVerdicts, repo.verdict)) {
      repoVerdicts[repo.verdict] += 1;
    }
    for (const gate of repo.gates) {
      gates.total += 1;
      gates[gate.verdict] = (gates[gate.verdict] || 0) + 1;
      if (gate.verdict === 'verified' && gate.kind === 'tap' && gate.value) {
        tests += gate.value.tests;
        testGates += 1;
        testRepos.add(repo.name);
      }
      if (gate.verdict === 'verified' && gate.kind === 'exports' && gate.value) {
        exportsSum += gate.value.count;
        exportGates += 1;
      }
    }
  }

  return {
    repos: repos.length,
    repoVerdicts,
    gates,
    tests: { sum: tests, gates: testGates, repos: testRepos.size },
    exports: { sum: exportsSum, gates: exportGates },
  };
}

export function buildSheet({ root, results, meta = {}, filtered = false }) {
  const repos = [...results]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((r) => ({
      name: r.name,
      path: r.name,
      verdict: r.verdict,
      gates: (r.gates || []).map(normalizeGate),
    }));
  return {
    tool: TOOL,
    sheetVersion: SHEET_VERSION,
    meta: { ...meta, filtered: Boolean(filtered) },
    root,
    repos,
    chain: chainRepos(repos),
    totals: totalsOf(repos),
  };
}

export function assertSheetShape(sheet) {
  if (!sheet || typeof sheet !== 'object') throw new TypeError('证据表不是对象');
  if (sheet.tool !== TOOL) throw new TypeError(`不是 ${TOOL} 生成的证据表（tool=${sheet.tool}）`);
  if (sheet.sheetVersion !== SHEET_VERSION) {
    throw new TypeError(`证据表版本 ${sheet.sheetVersion} 与当前版本 ${SHEET_VERSION} 不一致`);
  }
  if (!Array.isArray(sheet.repos)) throw new TypeError('证据表缺少 repos 数组');
  if (!sheet.chain || typeof sheet.chain.head !== 'string') throw new TypeError('证据表缺少 chain.head');
  return sheet;
}
