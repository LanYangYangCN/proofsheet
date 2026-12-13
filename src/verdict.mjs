// 判定层：纯叶子模块，不 import 任何内部模块。
// 规则码在这里集中定义，`explain` 与文档对账都从这张表读。

export const GATE_VERDICTS = Object.freeze({
  VERIFIED: 'verified',
  FAILED: 'failed',
  UNPARSED: 'unparsed',
  ABSENT: 'absent',
  ERROR: 'error',
  SKIPPED: 'skipped',
});

export const REPO_VERDICTS = Object.freeze({
  PROVEN: 'proven',
  FAILING: 'failing',
  PARTIAL: 'partial',
  EMPTY: 'empty',
});

export const RULES = Object.freeze([
  {
    code: 'PF001',
    severity: 'error',
    title: '声明的门禁在 package.json 里不存在',
    why: '配置说要跑 `npm run sync`，但仓库里没有这个 script。命令会因为「Missing script」而失败，报错信息指向 npm 而不是缺失的门禁。',
    fix: '补上 script，或从配置里删掉这条门禁 —— 不要留着它假装有证据。',
  },
  {
    code: 'PF002',
    severity: 'error',
    title: '命令无法执行',
    why: '二进制不存在、超时、或被信号终止。这三种情况下没有任何输出可以采信。',
    fix: '确认命令本身可跑；超时用环境变量 PROOFSHEET_TIMEOUT_MS 调整。',
  },
  {
    code: 'PF010',
    severity: 'warning',
    title: 'TAP 输出里没有权威计数',
    why: '命令成功了，但输出里没有 `# tests N`。成功退出码不能替代用例数：一个只打印 "all good" 的脚本也会退出 0。',
    fix: '用 `node --test`（或任何输出 TAP 汇总的 runner），不要用自定义的成功提示。',
  },
  {
    code: 'PF011',
    severity: 'error',
    title: '有用例失败',
    why: '`# fail` 大于 0。这是唯一一种「失败但计数完整」的情况，证据有效、结论为负。',
    fix: '先修失败用例，再重新生成证据表。',
  },
  {
    code: 'PF012',
    severity: 'error',
    title: 'TAP 计数口径不一致',
    why: 'pass + fail + skipped + cancelled + todo 不等于 tests。计数自相矛盾时，任何一个数字都不能采信。',
    fix: '检查是否有测试在运行中被动态注册或跳过；必要时固定 runner 版本。',
  },
  {
    code: 'PF020',
    severity: 'warning',
    title: '输出里没有 n/m 形式的汇总',
    why: 'ratio 门禁靠 n/m 判断「几项一致」。输出格式变了（或压根没打汇总），比例就取不到。',
    fix: '让脚本在结尾打印 `N/M` 汇总，或把门禁改成 exit 类型。',
  },
  {
    code: 'PF021',
    severity: 'error',
    title: '比例未全部通过',
    why: 'n < m。这是真实的不一致，不是格式问题。',
    fix: '按脚本自己打印的差异项修复。',
  },
  {
    code: 'PF023',
    severity: 'error',
    title: '门禁命令退出码非零',
    why: 'exit 门禁的语义是「必须成功」。非零意味着这一步没有通过。',
    fix: '看命令自己的输出；本工具不会替它解释原因。',
  },
  {
    code: 'PF030',
    severity: 'error',
    title: '导出模块导入失败',
    why: '模块在导入阶段就抛错（语法错误、缺依赖、副作用崩溃）。此时导出数不可知。',
    fix: '先修导入错误；导出数必须由模块自己证明，不能写死在配置里。',
  },
  {
    code: 'PF031',
    severity: 'error',
    title: '导出数为 0',
    why: '模块能导入但没有任何具名导出。要么入口文件选错了，要么包本身没有对外 API。',
    fix: '确认 `module` 指向真正的入口；空入口不算「零依赖库」。',
  },
  {
    code: 'PF040',
    severity: 'error',
    title: '配置里出现数字',
    why: '这是本工具的核心不变量：配置只允许写「跑什么」，不允许写「应该是多少」。一旦允许写数字，表格就退化成自报数据。',
    fix: '删掉数字与 expect/declared/count 之类的键；让数字从执行里长出来。',
  },
  {
    code: 'PF050',
    severity: 'warning',
    title: '证据漂移',
    why: '同一份配置两次执行得到不同的计数或结论。可能是代码变了，也可能是环境变了。',
    fix: '看漂移明细：数字变化要能对应到一次提交；环境变化要写进 meta 而不是藏起来。',
  },
  {
    code: 'PF060',
    severity: 'error',
    title: '哈希链断裂',
    why: '证据表被改动过，或生成它的版本与当前版本不一致。链断意味着这份表不能再作为基线。',
    fix: '重新执行 `scan` 生成新表，不要手改 JSON。',
  },
  {
    code: 'PF070',
    severity: 'error',
    title: '仓库目录或 package.json 缺失',
    why: '配置里的路径解析不到仓库。此时任何「通过」都是假的。',
    fix: '检查配置里的 root 与仓库名。',
  },
]);

export const RULE_BY_CODE = new Map(RULES.map((r) => [r.code, r]));

// kind → 该类型可能产生的规则码。
// 这张表必须与 gateVerdict 里的分支一一对应：
// 表里有、代码里没有 ⇒ 永远触发不了的规则；代码里有、表里没有 ⇒ 无法解释的结论。
export const GATE_RULES = Object.freeze({
  tap: { unparsed: 'PF010', negative: 'PF011', inconsistent: 'PF012' },
  ratio: { unparsed: 'PF020', negative: 'PF021' },
  exit: { negative: 'PF023' },
  exports: { unparsed: 'PF030', negative: 'PF031' },
});

export function gateVerdict({ kind, parsed, run = {}, skipped = false }) {
  if (skipped) {
    return { verdict: GATE_VERDICTS.SKIPPED, rule: null, reason: '未执行（--only 过滤）' };
  }
  if (run.spawnError) {
    return { verdict: GATE_VERDICTS.ERROR, rule: 'PF002', reason: `命令无法执行：${run.spawnError}` };
  }
  if (run.timedOut) {
    return { verdict: GATE_VERDICTS.ERROR, rule: 'PF002', reason: '命令超时' };
  }
  if (run.signal) {
    return { verdict: GATE_VERDICTS.ERROR, rule: 'PF002', reason: `被信号 ${run.signal} 终止` };
  }
  if (parsed && parsed.importError) {
    return { verdict: GATE_VERDICTS.ERROR, rule: 'PF030', reason: `模块导入失败：${parsed.evidence}` };
  }

  const rules = GATE_RULES[kind];
  if (!parsed) {
    return {
      verdict: GATE_VERDICTS.UNPARSED,
      rule: rules && rules.unparsed ? rules.unparsed : null,
      reason: '输出里没有可采信的计数',
    };
  }

  if (kind === 'tap') {
    const { tests, pass, fail, skipped: sk, cancelled, todo } = parsed.value;
    if (fail === null) {
      return { verdict: GATE_VERDICTS.UNPARSED, rule: 'PF010', reason: '缺少 `# fail` 计数' };
    }
    if (fail > 0) {
      return { verdict: GATE_VERDICTS.FAILED, rule: 'PF011', reason: `${fail} 个用例失败（共 ${tests}）` };
    }
    if (pass === null) {
      return { verdict: GATE_VERDICTS.UNPARSED, rule: 'PF010', reason: '缺少 `# pass` 计数' };
    }
    const accounted = pass + fail + (sk ?? 0) + (cancelled ?? 0) + (todo ?? 0);
    if (accounted !== tests) {
      return {
        verdict: GATE_VERDICTS.UNPARSED,
        rule: 'PF012',
        reason: `pass+fail+skipped+cancelled+todo = ${accounted}，但 tests = ${tests}`,
      };
    }
    return { verdict: GATE_VERDICTS.VERIFIED, rule: null, reason: `${tests} 个用例全部通过` };
  }

  if (kind === 'ratio') {
    const { numerator, denominator } = parsed.value;
    if (numerator !== denominator) {
      return {
        verdict: GATE_VERDICTS.FAILED,
        rule: 'PF021',
        reason: `${numerator}/${denominator} 项一致，未全部通过`,
      };
    }
    return { verdict: GATE_VERDICTS.VERIFIED, rule: null, reason: `${denominator}/${denominator} 项一致` };
  }

  if (kind === 'exit') {
    if (parsed.value.code !== 0) {
      return { verdict: GATE_VERDICTS.FAILED, rule: 'PF023', reason: `退出码 ${parsed.value.code}` };
    }
    return { verdict: GATE_VERDICTS.VERIFIED, rule: null, reason: '退出码 0' };
  }

  if (kind === 'exports') {
    if (!(parsed.value.count > 0)) {
      return { verdict: GATE_VERDICTS.FAILED, rule: 'PF031', reason: '模块没有任何具名导出' };
    }
    return { verdict: GATE_VERDICTS.VERIFIED, rule: null, reason: `${parsed.value.count} 个导出` };
  }

  return { verdict: GATE_VERDICTS.UNPARSED, rule: null, reason: `未知门禁类型 ${kind}` };
}

export function repoVerdict(gates) {
  if (!Array.isArray(gates) || gates.length === 0) return REPO_VERDICTS.EMPTY;
  const v = gates.map((g) => g.verdict);
  if (v.some((x) => x === GATE_VERDICTS.FAILED || x === GATE_VERDICTS.ERROR)) {
    return REPO_VERDICTS.FAILING;
  }
  if (v.some((x) => x !== GATE_VERDICTS.VERIFIED)) return REPO_VERDICTS.PARTIAL;
  return REPO_VERDICTS.PROVEN;
}

// 退出码优先级：有真实失败 → 1；否则只要证据不完整（含空仓、被过滤）→ 3。
// 证据不完整时「全绿」这个结论本身不值得信，不能混进 0。
export function exitCodeFor(repos, { filtered = false } = {}) {
  const verdicts = repos.map((r) => r.verdict);
  if (verdicts.includes(REPO_VERDICTS.FAILING)) return 1;
  if (filtered) return 3;
  if (verdicts.length === 0) return 3;
  if (verdicts.some((v) => v !== REPO_VERDICTS.PROVEN)) return 3;
  return 0;
}
