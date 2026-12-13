import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { runCommand, scriptNameOf, hasScript, countExports, readPkg } from './run.mjs';
import { parseByKind } from './parsers.mjs';
import { gateVerdict, repoVerdict, exitCodeFor, RULES, GATE_VERDICTS, REPO_VERDICTS } from './verdict.mjs';
import { buildSheet, assertSheetShape, TOOL } from './sheet.mjs';
import { verifyChain } from './manifest.mjs';
import { compareSheets, renderChanges } from './drift.mjs';
import { renderConsole, renderMarkdown } from './render.mjs';

export const EXIT_CODES = Object.freeze({ OK: 0, FINDINGS: 1, USAGE: 2, UNVERIFIED: 3 });

// 内部错误单独一个码：不复用 0–3，否则崩溃会被当成「用法错误」或「发现问题」。
export const INTERNAL_ERROR = 70;

export const COMMANDS = Object.freeze({
  scan: '跑门禁并生成证据表',
  verify: '重跑门禁，与已有证据表比对漂移',
  render: '从证据表 JSON 重新渲染（不跑命令）',
  chain: '只校验哈希链（不跑命令）',
  explain: '打印规则表',
});

const USAGE = `proofsheet — 多仓证据表

用法：
  proofsheet <command> [options]

命令：
  scan     跑门禁并生成证据表
             --config <file>   必填，门禁配置
             --out <file>      写出证据表 JSON
             --md <file>       写出 markdown
             --only a,b        只跑这些仓（产出的表会被标记为不完整）
             --stamp           在 markdown 里写入生成时间
  verify   重跑门禁并与基线比对
             --config <file>   必填
             --against <file>  必填，基线证据表 JSON
             --json            以 JSON 打印漂移明细
  render   从 JSON 重新渲染
             --sheet <file>    必填
             --md <file>       写出 markdown
  chain    只校验哈希链
             --sheet <file>    必填
  explain  打印规则表
             [PF0xx]           可选，只看一条

退出码：
  0 全部 proven
  1 有门禁失败（或 verify 发现漂移）
  2 用法/配置错误
  3 证据不完整（unparsed / absent / error / 空仓 / 被 --only 过滤）

核心不变量：配置里不允许出现数字。所有数字必须来自一次真实执行。
`;

function readVersion() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

const GLOBAL_FLAGS = new Set(['help', 'version', 'json', 'quiet', 'stamp']);
// 布尔开关必须显式列出来。否则 `--json` 会被当成「缺值选项」，
// 报一个跟实际原因无关的错（实测踩过：verify --json 直接退出 2）。
const BOOLEAN_FLAGS = new Set(['json', 'quiet', 'stamp']);
const COMMAND_FLAGS = {
  scan: new Set(['config', 'out', 'md', 'only']),
  verify: new Set(['config', 'against']),
  render: new Set(['sheet', 'md']),
  chain: new Set(['sheet']),
  explain: new Set(),
};

export function parseArgv(argv) {
  const flags = {};
  const positional = [];
  const errors = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      flags.help = true;
      continue;
    }
    if (a === '--version' || a === '-V') {
      flags.version = true;
      continue;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
        continue;
      }
      const key = a.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        errors.push(`选项 --${key} 缺少值`);
        continue;
      }
      flags[key] = next;
      i += 1;
      continue;
    }
    positional.push(a);
  }
  return { command: positional[0] ?? null, rest: positional.slice(1), flags, errors };
}

function checkFlags(command, flags) {
  const allowed = COMMAND_FLAGS[command];
  if (!allowed) return [`未知命令 \`${command}\``];
  const errors = [];
  for (const key of Object.keys(flags)) {
    if (GLOBAL_FLAGS.has(key)) continue;
    if (!allowed.has(key)) errors.push(`命令 ${command} 不认识选项 --${key}`);
  }
  return errors;
}

function scanGate(repoPath, gate) {
  if (gate.kind === 'exports') {
    const r = countExports(repoPath, gate.module);
    if (!r.ok) {
      return {
        ...gate,
        verdict: GATE_VERDICTS.ERROR,
        rule: 'PF030',
        reason: `模块导入失败：${r.error}`,
        value: null,
        evidence: r.error,
      };
    }
    const parsed = {
      value: { count: r.count, keysHash: r.keysHash, sample: r.sample },
      evidence: `${r.count} 个导出（前 3 个：${r.sample.join(', ') || '无'}）`,
    };
    const v = gateVerdict({ kind: 'exports', parsed });
    return { ...gate, ...v, value: parsed.value, evidence: parsed.evidence };
  }

  const script = scriptNameOf(gate.cmd);
  if (script && !hasScript(repoPath, script)) {
    return {
      ...gate,
      verdict: GATE_VERDICTS.ABSENT,
      rule: 'PF001',
      reason: `package.json 里没有 script \`${script}\``,
      value: null,
      evidence: '',
    };
  }

  const run = runCommand(gate.cmd, { cwd: repoPath });
  const parsed = parseByKind(gate.kind, run);
  const v = gateVerdict({ kind: gate.kind, parsed, run });
  const reason =
    v.verdict === GATE_VERDICTS.UNPARSED && typeof run.code === 'number' && run.code !== 0
      ? `${v.reason}（退出码 ${run.code}）`
      : v.reason;
  return {
    ...gate,
    verdict: v.verdict,
    rule: v.rule,
    reason,
    value: parsed ? parsed.value : null,
    evidence: parsed ? parsed.evidence : '',
    code: run.code,
  };
}

function scanRepo(repo) {
  const pkg = existsSync(repo.path) ? readPkg(repo.path) : null;
  if (pkg === null) {
    const gates = repo.gates.map((gate) => ({
      ...gate,
      verdict: GATE_VERDICTS.ERROR,
      rule: 'PF070',
      reason: '仓库目录或 package.json 缺失',
      value: null,
      evidence: '',
    }));
    return {
      name: repo.name,
      path: repo.name,
      verdict: REPO_VERDICTS.PARTIAL,
      gates,
      note: 'PF070 仓库目录或 package.json 缺失',
    };
  }
  const gates = repo.gates.map((gate) => scanGate(repo.path, gate));
  return { name: repo.name, path: repo.name, verdict: repoVerdict(gates), gates };
}

function scanAll(config, only) {
  const results = [];
  for (const repo of config.repos) {
    if (only && !only.includes(repo.name)) continue;
    results.push(scanRepo(repo));
  }
  return results;
}

function printConfigErrors(errors) {
  console.error('配置有误，拒绝执行：');
  for (const e of errors) console.error(`  · ${e.code ? `${e.code} ` : ''}${e.message}`);
  const hasRule = errors.some((e) => e.code === 'PF040');
  if (hasRule) console.error('\nPF040 是本工具唯一以退出码 2 结束的规则：它拒绝执行，而不是给出结论。');
}

async function cmdScan(flags) {
  if (!flags.config) {
    console.error('scan 需要 --config <file>');
    return EXIT_CODES.USAGE;
  }
  const { config, errors } = loadConfig(resolve(flags.config));
  if (errors.length > 0) {
    printConfigErrors(errors);
    return EXIT_CODES.USAGE;
  }
  const only = flags.only
    ? String(flags.only)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : null;
  const results = scanAll(config, only);
  const sheet = buildSheet({
    root: config.root,
    results,
    meta: { node: process.version, platform: process.platform, tool: TOOL },
    filtered: Boolean(only),
  });

  if (!flags.quiet) console.log(renderConsole(sheet));
  if (flags.out) {
    writeFileSync(resolve(flags.out), `${JSON.stringify(sheet, null, 2)}\n`);
    if (!flags.quiet) console.log(`\n已写出证据表：${flags.out}`);
  }
  if (flags.md) {
    writeFileSync(resolve(flags.md), renderMarkdown(sheet, { stamp: flags.stamp ? new Date().toISOString() : null }));
    if (!flags.quiet) console.log(`已写出 markdown：${flags.md}`);
  }
  if (only) console.error('\n注意：--only 产出的表不完整，不能作为证据基线（退出码固定为 3）。');
  return exitCodeFor(sheet.repos, { filtered: Boolean(only) });
}

function readSheet(file) {
  const raw = JSON.parse(readFileSync(resolve(file), 'utf8'));
  return assertSheetShape(raw);
}

async function cmdVerify(flags) {
  if (!flags.config || !flags.against) {
    console.error('verify 需要 --config <file> 与 --against <file>');
    return EXIT_CODES.USAGE;
  }
  const { config, errors } = loadConfig(resolve(flags.config));
  if (errors.length > 0) {
    printConfigErrors(errors);
    return EXIT_CODES.USAGE;
  }
  let before;
  try {
    before = readSheet(flags.against);
  } catch (e) {
    console.error(`读不到基线证据表：${e.message}`);
    return EXIT_CODES.USAGE;
  }

  const chainCheck = verifyChain(before.repos, before.chain);
  if (!chainCheck.ok) {
    console.error(`PF060 哈希链断裂：${chainCheck.reason}`);
    console.error('基线不可信，因此「有没有漂移」这个问题没有结论。');
    return EXIT_CODES.UNVERIFIED;
  }

  const results = scanAll(config, null);
  const after = buildSheet({
    root: config.root,
    results,
    meta: { node: process.version, platform: process.platform, tool: TOOL },
  });
  const { same, changes } = compareSheets(before, after);
  const freshExit = exitCodeFor(after.repos);

  if (flags.json) {
    console.log(JSON.stringify({ same, changes, before: before.chain.head, after: after.chain.head }, null, 2));
    return same ? freshExit : EXIT_CODES.FINDINGS;
  }

  if (same) {
    console.log('未漂移：所有门禁的结论与数值都与基线一致。');
    console.log(`基线链头 ${before.chain.head}`);
    console.log(`本次链头 ${after.chain.head}`);
    return freshExit;
  }

  console.log(`漂移 ${changes.length} 处：`);
  console.log(renderChanges(changes));
  console.log(`\n基线链头 ${before.chain.head}`);
  console.log(`本次链头 ${after.chain.head}`);
  return EXIT_CODES.FINDINGS;
}

async function cmdRender(flags) {
  if (!flags.sheet) {
    console.error('render 需要 --sheet <file>');
    return EXIT_CODES.USAGE;
  }
  const sheet = readSheet(flags.sheet);
  const chainCheck = verifyChain(sheet.repos, sheet.chain);
  if (!chainCheck.ok) {
    console.error(`PF060 哈希链断裂：${chainCheck.reason}`);
    console.error('拒绝渲染被改动过的证据表。');
    return EXIT_CODES.UNVERIFIED;
  }
  if (flags.md) {
    writeFileSync(resolve(flags.md), renderMarkdown(sheet));
    console.log(`已写出 markdown：${flags.md}`);
  } else {
    console.log(renderConsole(sheet));
  }
  return EXIT_CODES.OK;
}

async function cmdChain(flags) {
  if (!flags.sheet) {
    console.error('chain 需要 --sheet <file>');
    return EXIT_CODES.USAGE;
  }
  const sheet = readSheet(flags.sheet);
  const check = verifyChain(sheet.repos, sheet.chain);
  if (!check.ok) {
    console.error(`PF060 哈希链断裂：${check.reason}`);
    return EXIT_CODES.FINDINGS;
  }
  console.log(`链完整：${check.reason}`);
  console.log(`链头 ${sheet.chain.head}`);
  return EXIT_CODES.OK;
}

function severityTag(severity) {
  if (severity === 'error') return '[ERR ]';
  if (severity === 'warning') return '[WARN]';
  return '[INFO]';
}

function cmdExplain(rest) {
  const code = rest[0] ? String(rest[0]).toUpperCase() : null;
  if (code) {
    const rule = RULES.find((r) => r.code === code);
    if (!rule) {
      console.error(`没有规则 ${code}`);
      return EXIT_CODES.USAGE;
    }
    console.log(`${rule.code}  ${severityTag(rule.severity)}  ${rule.title}`);
    console.log('');
    console.log(`为什么是问题：${rule.why}`);
    console.log(`怎么修：${rule.fix}`);
    return EXIT_CODES.OK;
  }
  for (const rule of RULES) {
    console.log(`${rule.code}  ${severityTag(rule.severity)}  ${rule.title}`);
  }
  console.log('');
  console.log(`共 ${RULES.length} 条规则`);
  return EXIT_CODES.OK;
}

export async function main(argv) {
  const { command, rest, flags, errors } = parseArgv(argv);

  if (flags.version) {
    console.log(readVersion());
    return EXIT_CODES.OK;
  }
  if (flags.help || command === null) {
    console.log(USAGE);
    return command === null && !flags.help ? EXIT_CODES.USAGE : EXIT_CODES.OK;
  }

  const flagErrors = [...errors, ...checkFlags(command, flags)];
  if (flagErrors.length > 0) {
    for (const e of flagErrors) console.error(e);
    console.error('\n用 `proofsheet --help` 看用法。');
    return EXIT_CODES.USAGE;
  }

  if (command === 'scan') return cmdScan(flags);
  if (command === 'verify') return cmdVerify(flags);
  if (command === 'render') return cmdRender(flags);
  if (command === 'chain') return cmdChain(flags);
  if (command === 'explain') return cmdExplain(rest);
  console.error(`未知命令 \`${command}\``);
  return EXIT_CODES.USAGE;
}
