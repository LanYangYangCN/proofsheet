import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gateVerdict,
  repoVerdict,
  exitCodeFor,
  RULES,
  GATE_RULES,
  GATE_VERDICTS,
  REPO_VERDICTS,
} from '../src/verdict.mjs';

const tap = (over = {}) => ({
  value: { tests: 3, pass: 3, fail: 0, skipped: 0, cancelled: 0, todo: 0, ...over },
  evidence: '',
});

test('tap：全部通过 → verified', () => {
  const v = gateVerdict({ kind: 'tap', parsed: tap(), run: { code: 0 } });
  assert.equal(v.verdict, GATE_VERDICTS.VERIFIED);
  assert.equal(v.rule, null);
});

test('tap：有失败 → failed / PF011', () => {
  const v = gateVerdict({ kind: 'tap', parsed: tap({ pass: 2, fail: 1 }), run: { code: 1 } });
  assert.equal(v.verdict, GATE_VERDICTS.FAILED);
  assert.equal(v.rule, 'PF011');
});

test('tap：缺 # fail → unparsed / PF010', () => {
  const v = gateVerdict({ kind: 'tap', parsed: tap({ fail: null }), run: { code: 0 } });
  assert.equal(v.verdict, GATE_VERDICTS.UNPARSED);
  assert.equal(v.rule, 'PF010');
});

test('tap：缺 # pass → unparsed / PF010', () => {
  const v = gateVerdict({ kind: 'tap', parsed: tap({ pass: null }), run: { code: 0 } });
  assert.equal(v.verdict, GATE_VERDICTS.UNPARSED);
  assert.equal(v.rule, 'PF010');
});

test('tap：计数口径不一致 → unparsed / PF012（不是 failed）', () => {
  const v = gateVerdict({ kind: 'tap', parsed: tap({ tests: 5, pass: 3, fail: 0 }), run: { code: 0 } });
  assert.equal(v.verdict, GATE_VERDICTS.UNPARSED);
  assert.equal(v.rule, 'PF012');
});

test('ratio：全一致 → verified', () => {
  const v = gateVerdict({ kind: 'ratio', parsed: { value: { numerator: 9, denominator: 9 }, evidence: '' }, run: { code: 0 } });
  assert.equal(v.verdict, GATE_VERDICTS.VERIFIED);
});

test('ratio：未全一致 → failed / PF021', () => {
  const v = gateVerdict({ kind: 'ratio', parsed: { value: { numerator: 8, denominator: 9 }, evidence: '' }, run: { code: 0 } });
  assert.equal(v.verdict, GATE_VERDICTS.FAILED);
  assert.equal(v.rule, 'PF021');
});

test('ratio：取不到比例 → unparsed / PF020', () => {
  const v = gateVerdict({ kind: 'ratio', parsed: null, run: { code: 0 } });
  assert.equal(v.verdict, GATE_VERDICTS.UNPARSED);
  assert.equal(v.rule, 'PF020');
});

test('exit：0 → verified', () => {
  const v = gateVerdict({ kind: 'exit', parsed: { value: { code: 0 }, evidence: '' }, run: { code: 0 } });
  assert.equal(v.verdict, GATE_VERDICTS.VERIFIED);
});

test('exit：非零 → failed / PF023', () => {
  const v = gateVerdict({ kind: 'exit', parsed: { value: { code: 2 }, evidence: '' }, run: { code: 2 } });
  assert.equal(v.verdict, GATE_VERDICTS.FAILED);
  assert.equal(v.rule, 'PF023');
});

test('exports：有导出 → verified', () => {
  const v = gateVerdict({ kind: 'exports', parsed: { value: { count: 44 }, evidence: '' } });
  assert.equal(v.verdict, GATE_VERDICTS.VERIFIED);
});

test('exports：0 个导出 → failed / PF031', () => {
  const v = gateVerdict({ kind: 'exports', parsed: { value: { count: 0 }, evidence: '' } });
  assert.equal(v.verdict, GATE_VERDICTS.FAILED);
  assert.equal(v.rule, 'PF031');
});

test('exports：导入失败 → error / PF030', () => {
  const v = gateVerdict({ kind: 'exports', parsed: { importError: true, evidence: 'SyntaxError' } });
  assert.equal(v.verdict, GATE_VERDICTS.ERROR);
  assert.equal(v.rule, 'PF030');
});

test('执行失败（ENOENT）→ error / PF002', () => {
  const v = gateVerdict({ kind: 'tap', parsed: null, run: { spawnError: 'ENOENT' } });
  assert.equal(v.verdict, GATE_VERDICTS.ERROR);
  assert.equal(v.rule, 'PF002');
});

test('超时 → error / PF002', () => {
  const v = gateVerdict({ kind: 'exit', parsed: null, run: { timedOut: true } });
  assert.equal(v.verdict, GATE_VERDICTS.ERROR);
  assert.equal(v.rule, 'PF002');
});

test('被信号终止 → error / PF002', () => {
  const v = gateVerdict({ kind: 'exit', parsed: null, run: { signal: 'SIGKILL' } });
  assert.equal(v.verdict, GATE_VERDICTS.ERROR);
  assert.equal(v.rule, 'PF002');
});

test('被 --only 过滤 → skipped', () => {
  const v = gateVerdict({ kind: 'tap', parsed: null, skipped: true });
  assert.equal(v.verdict, GATE_VERDICTS.SKIPPED);
});

test('未知类型且没有计数 → unparsed，rule 为 null（不能编一条规则出来）', () => {
  const v = gateVerdict({ kind: 'nope', parsed: null, run: { code: 0 } });
  assert.equal(v.verdict, GATE_VERDICTS.UNPARSED);
  assert.equal(v.rule, null);
});

test('repoVerdict：空门禁 → empty', () => {
  assert.equal(repoVerdict([]), REPO_VERDICTS.EMPTY);
});

test('repoVerdict：全部 verified → proven', () => {
  assert.equal(repoVerdict([{ verdict: 'verified' }, { verdict: 'verified' }]), REPO_VERDICTS.PROVEN);
});

test('repoVerdict：任一 failed → failing', () => {
  assert.equal(repoVerdict([{ verdict: 'verified' }, { verdict: 'failed' }]), REPO_VERDICTS.FAILING);
});

test('repoVerdict：任一 error → failing', () => {
  assert.equal(repoVerdict([{ verdict: 'error' }]), REPO_VERDICTS.FAILING);
});

test('repoVerdict：只有 unparsed/absent → partial（不是 failing）', () => {
  assert.equal(repoVerdict([{ verdict: 'verified' }, { verdict: 'unparsed' }]), REPO_VERDICTS.PARTIAL);
  assert.equal(repoVerdict([{ verdict: 'absent' }]), REPO_VERDICTS.PARTIAL);
});

test('exitCodeFor：全 proven → 0', () => {
  assert.equal(exitCodeFor([{ verdict: 'proven' }]), 0);
});

test('exitCodeFor：有 failing → 1（优先于 partial）', () => {
  assert.equal(exitCodeFor([{ verdict: 'partial' }, { verdict: 'failing' }]), 1);
});

test('exitCodeFor：有 partial → 3', () => {
  assert.equal(exitCodeFor([{ verdict: 'proven' }, { verdict: 'partial' }]), 3);
});

test('exitCodeFor：空仓 → 3（不是 0）', () => {
  assert.equal(exitCodeFor([]), 3);
  assert.equal(exitCodeFor([{ verdict: 'empty' }]), 3);
});

test('exitCodeFor：--only 过滤后固定 3', () => {
  assert.equal(exitCodeFor([{ verdict: 'proven' }], { filtered: true }), 3);
});

test('规则码唯一且格式为 PF + 三位数字', () => {
  const codes = RULES.map((r) => r.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const c of codes) assert.match(c, /^PF\d{3}$/);
});

test('每条规则都有 title / why / fix（用户拿到发现要知道怎么办）', () => {
  for (const r of RULES) {
    for (const field of ['title', 'why', 'fix']) {
      assert.equal(typeof r[field], 'string', `${r.code} 缺少 ${field}`);
      assert.ok(r[field].trim().length > 0, `${r.code} 的 ${field} 为空`);
    }
  }
});

test('GATE_RULES 引用的每个码都必须在 RULES 里（否则结论无法解释）', () => {
  const codes = new Set(RULES.map((r) => r.code));
  for (const [kind, map] of Object.entries(GATE_RULES)) {
    for (const [slot, code] of Object.entries(map)) {
      assert.ok(codes.has(code), `${kind}.${slot} 指向不存在的规则 ${code}`);
    }
  }
});

test('每种门禁类型都有对应的规则映射', () => {
  for (const kind of ['tap', 'ratio', 'exit', 'exports']) {
    assert.ok(GATE_RULES[kind], `${kind} 缺少规则映射`);
  }
});
