// 解析器层：只从**执行输出**里取数，不接受任何输入参数里的数字。
//
// 三个解析器的共同纪律：
//   1. 取不到就是 null，绝不返回 0 —— 「记录缺失」不等于「数量为零」；
//   2. 必须同时返回 evidence（命中的原始行），让读者能拿它去复跑；
//   3. 不做跨行推测，不把 stderr 里的数字当结论。

const TAP_LINE = /^#\s*(tests|pass|fail|skipped|cancelled|todo)\s+(\d+)$/;

// node --test 的 TAP 输出里，每个测试文件各有一份小计，最后才是总量。
// 取「tests 最大的那一块」而不是「最后一块」：不依赖输出顺序，也不会被
// 某个文件的 stderr 混进 stdout 打乱。
export function parseTap(stdout) {
  const blocks = [];
  let cur = null;
  for (const raw of String(stdout ?? '').split('\n')) {
    const line = raw.trim();
    const m = TAP_LINE.exec(line);
    if (!m) continue;
    const field = m[1];
    if (cur === null || Object.prototype.hasOwnProperty.call(cur.values, field)) {
      cur = { values: {}, lines: [] };
      blocks.push(cur);
    }
    cur.values[field] = Number(m[2]);
    cur.lines.push(line);
  }

  let best = null;
  for (const b of blocks) {
    if (b.values.tests === undefined) continue;
    if (best === null || b.values.tests > best.values.tests) best = b;
  }
  if (best === null) return null;

  const v = best.values;
  return {
    value: {
      tests: v.tests,
      pass: v.pass ?? null,
      fail: v.fail ?? null,
      skipped: v.skipped ?? null,
      cancelled: v.cancelled ?? null,
      todo: v.todo ?? null,
    },
    evidence: best.lines.join(' | '),
  };
}

// 取输出里**最后一个** n/m（n ≤ m）作为汇总比例。
// 日期（2026/12/13）会因为 n > m 被跳过；`1/2` 这种散落在正文里的片段
// 只有在它后面没有更晚的汇总行时才会被选中，且 evidence 会原样打出来。
export function parseRatio(stdout) {
  let found = null;
  for (const raw of String(stdout ?? '').split('\n')) {
    const line = raw.trim();
    for (const m of line.matchAll(/(\d+)\s*\/\s*(\d+)/g)) {
      const numerator = Number(m[1]);
      const denominator = Number(m[2]);
      if (denominator > 0 && numerator <= denominator) {
        found = { value: { numerator, denominator }, evidence: line };
      }
    }
  }
  return found;
}

// exit 门禁的语义是「这条命令必须成功」，因此只认 0。
// 非零退出码本身是合法证据（它证明命令跑到了），所以不返回 null。
export function parseExit(code) {
  if (code === null || code === undefined) return null;
  return { value: { code }, evidence: `exit code ${code}` };
}

export function parseByKind(kind, run) {
  if (kind === 'tap') return parseTap(run.stdout);
  if (kind === 'ratio') return parseRatio(run.stdout);
  if (kind === 'exit') return parseExit(run.code);
  return null;
}
