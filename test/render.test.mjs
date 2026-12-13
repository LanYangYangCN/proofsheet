import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSheet } from '../src/sheet.mjs';
import { renderConsole, renderMarkdown } from '../src/render.mjs';

const gate = (kind, value, verdict = 'verified', evidence = '') => ({
  kind,
  cmd: kind === 'exports' ? null : `run ${kind}`,
  module: kind === 'exports' ? 'src/index.mjs' : null,
  verdict,
  rule: null,
  reason: '',
  value,
  evidence,
});

const SHEET = buildSheet({
  root: '/x',
  results: [
    {
      name: 'alpha',
      path: 'alpha',
      verdict: 'proven',
      gates: [
        gate('tap', { tests: 136, pass: 136, fail: 0 }, 'verified', '# tests 136 | # pass 136 | # fail 0'),
        gate('ratio', { numerator: 9, denominator: 9 }, 'verified', '9/9 项一致'),
        gate('exit', { code: 0 }, 'verified', 'exit code 0'),
        gate('exports', { count: 55, keysHash: 'x', sample: ['a'] }, 'verified', '55 个导出'),
      ],
    },
    {
      name: 'beta',
      path: 'beta',
      verdict: 'failing',
      gates: [
        gate('tap', null, 'unparsed'),
        gate('ratio', null, 'absent'),
        gate('exit', { code: 1 }, 'failed', 'exit code 1'),
        gate('exports', null, 'error', 'SyntaxError'),
      ],
    },
  ],
});

test('console：包含仓库名与真实数字', () => {
  const text = renderConsole(SHEET);
  assert.match(text, /alpha/);
  assert.match(text, /136/);
  assert.match(text, /9\/9/);
});

test('console：absent 显示「缺」，unparsed 显示「?」，error 显示「!」', () => {
  const text = renderConsole(SHEET);
  assert.match(text, /缺/);
  assert.match(text, /\?/);
  assert.match(text, /!/);
});

test('console：打印链头与汇总', () => {
  const text = renderConsole(SHEET);
  assert.match(text, new RegExp(SHEET.chain.head));
  assert.match(text, /汇总：proven 1 \/ failing 1/);
});

test('markdown：有汇总表与明细表', () => {
  const md = renderMarkdown(SHEET);
  assert.match(md, /## 汇总/);
  assert.match(md, /## 明细/);
  assert.match(md, /\| 仓库 \| 结论 \| 门禁 \| 用例 \| 导出 \|/);
});

test('markdown：证据里的竖线被转义（否则表格错列）', () => {
  const md = renderMarkdown(SHEET);
  assert.match(md, /# tests 136 \\\| # pass 136/);
});

test('markdown：包含链头', () => {
  assert.match(renderMarkdown(SHEET), new RegExp(SHEET.chain.head));
});

test('markdown：两次渲染逐字节一致（没有时间戳等易变字段）', () => {
  assert.equal(renderMarkdown(SHEET), renderMarkdown(SHEET));
});

test('markdown：只有显式传 stamp 才写生成时间', () => {
  assert.equal(/生成时间/.test(renderMarkdown(SHEET)), false);
  assert.match(renderMarkdown(SHEET, { stamp: '2026-12-13T00:00:00.000Z' }), /生成时间：2026-12-13/);
});

test('console：两次渲染逐字节一致', () => {
  assert.equal(renderConsole(SHEET), renderConsole(SHEET));
});

test('空仓时也能渲染（不崩）', () => {
  const empty = buildSheet({ root: '/x', results: [] });
  assert.match(renderConsole(empty), /0 个仓/);
  assert.match(renderMarkdown(empty), /- 仓库：0/);
});
