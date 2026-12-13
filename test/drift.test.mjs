import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet } from '../src/sheet.mjs';
import { compareSheets, renderChanges } from '../src/drift.mjs';

const gate = (kind, value, verdict = 'verified') => ({
  kind,
  cmd: kind === 'exports' ? null : `run ${kind}`,
  module: kind === 'exports' ? 'src/index.mjs' : null,
  verdict,
  rule: null,
  reason: '',
  value,
  evidence: '',
});

const repo = (name, gates) => ({
  name,
  path: name,
  verdict: gates.every((g) => g.verdict === 'verified') ? 'proven' : 'failing',
  gates,
});

const sheet = (repos) => buildSheet({ root: '/x', results: repos });

test('完全一致 → same', () => {
  const a = sheet([repo('a', [gate('tap', { tests: 3, pass: 3, fail: 0 })])]);
  const b = sheet([repo('a', [gate('tap', { tests: 3, pass: 3, fail: 0 })])]);
  assert.equal(compareSheets(a, b).same, true);
});

test('数值变化 → gate-value，并显示前后值', () => {
  const a = sheet([repo('a', [gate('tap', { tests: 3, pass: 3, fail: 0 })])]);
  const b = sheet([repo('a', [gate('tap', { tests: 4, pass: 4, fail: 0 })])]);
  const { same, changes } = compareSheets(a, b);
  assert.equal(same, false);
  assert.equal(changes[0].kind, 'gate-value');
  assert.equal(changes[0].before, '3');
  assert.equal(changes[0].after, '4');
});

test('结论变化 → gate-verdict', () => {
  const a = sheet([repo('a', [gate('exit', { code: 0 })])]);
  const b = sheet([repo('a', [gate('exit', { code: 1 }, 'failed')])]);
  const { changes } = compareSheets(a, b);
  assert.ok(changes.some((c) => c.kind === 'gate-verdict'));
});

test('新增仓库 → repo-added', () => {
  const a = sheet([]);
  const b = sheet([repo('a', [gate('exit', { code: 0 })])]);
  const { changes } = compareSheets(a, b);
  assert.equal(changes[0].kind, 'repo-added');
  assert.equal(changes[0].repo, 'a');
});

test('删除仓库 → repo-removed', () => {
  const a = sheet([repo('a', [gate('exit', { code: 0 })])]);
  const b = sheet([]);
  const { changes } = compareSheets(a, b);
  assert.equal(changes[0].kind, 'repo-removed');
});

test('新增门禁 → gate-added', () => {
  const a = sheet([repo('a', [gate('exit', { code: 0 })])]);
  const b = sheet([repo('a', [gate('exit', { code: 0 }), gate('ratio', { numerator: 1, denominator: 1 })])]);
  const { changes } = compareSheets(a, b);
  assert.ok(changes.some((c) => c.kind === 'gate-added'));
});

test('删除门禁 → gate-removed', () => {
  const a = sheet([repo('a', [gate('exit', { code: 0 }), gate('ratio', { numerator: 1, denominator: 1 })])]);
  const b = sheet([repo('a', [gate('exit', { code: 0 })])]);
  const { changes } = compareSheets(a, b);
  assert.ok(changes.some((c) => c.kind === 'gate-removed'));
});

test('仓库结论变化也单独报一条', () => {
  const a = sheet([repo('a', [gate('exit', { code: 0 })])]);
  const b = sheet([{ ...repo('a', [gate('exit', { code: 0 })]), verdict: 'partial' }]);
  const { changes } = compareSheets(a, b);
  assert.ok(changes.some((c) => c.kind === 'repo-verdict' && c.before === 'proven' && c.after === 'partial'));
});

test('renderChanges 输出可读的前后对照', () => {
  const text = renderChanges([
    { kind: 'gate-value', repo: 'a', gate: 'tap:run tap', field: 'value', before: '3', after: '4' },
    { kind: 'repo-added', repo: 'b', gate: null, field: null, before: null, after: 'proven' },
  ]);
  assert.match(text, /a \/ tap:run tap/);
  assert.match(text, /3 → 4/);
  assert.match(text, /b/);
});
