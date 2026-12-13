// check-readme-commands.mjs — README 里写的东西必须真能跑。
//
// 判据是「未捕获异常」，不是退出码。
// 理由：本工具的命令在正常工作时就会以 1 或 3 结束（有失败门禁、证据不完整）。
// 用退出码当判据，要么把所有正常结果都判成失败，要么给每条命令写例外表 ——
// 例外表一长，这道门禁就变成了摆设。
//
// 两类检查：
//   1. 每条 `$ ` 命令都能跑起来，且不抛未捕获异常；
//   2. 只有一个 `$ ` 命令的块，块里剩下的内容必须与该命令的真实输出逐字节一致。
//      第 2 条是「README 示例不会过期」的唯一保证：光跑通不看输出，
//      示例可以永远是三个月前的那份。

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const text = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

// 自身不能被自己调用：`npm run check:readme` 出现在 README 里就会无限套娃。
const SELF = /npm run check:readme/;

const problems = [];
const results = [];

function blocksOf(src) {
  const out = [];
  let info = null;
  let buf = null;
  for (const line of src.split('\n')) {
    if (buf === null) {
      const m = /^```(\w*)\s*$/.exec(line);
      if (m) {
        info = m[1];
        buf = [];
      }
      continue;
    }
    if (line.trim() === '```') {
      out.push({ info, lines: buf });
      buf = null;
      continue;
    }
    buf.push(line);
  }
  return out;
}

// 未捕获异常的指纹：栈帧。Node 的 `Error: x` 本身不够 —— 我们自己打印的错误
// （比如「配置有误，拒绝执行：」）也以冒号结尾，那是结论不是崩溃。
const STACK = /^\s+at .+:\d+:\d+\)?$/m;

function run(cmd) {
  const argv = cmd.split(/\s+/).filter(Boolean);
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 300000,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: (() => {
      const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
      delete env.NODE_TEST_CONTEXT;
      return env;
    })(),
  });
  return {
    cmd,
    code: r.status,
    signal: r.signal,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    spawnError: r.error ? String(r.error.message) : null,
  };
}

function verdictOf(r) {
  if (r.spawnError) return `无法执行：${r.spawnError}`;
  if (r.signal) return `被信号 ${r.signal} 终止`;
  if (STACK.test(r.stderr)) return `未捕获异常：${r.stderr.trim().split('\n')[0]}`;
  return null;
}

for (const block of blocksOf(text)) {
  if (block.info !== 'console') continue;
  const cmds = block.lines.filter((l) => l.startsWith('$ ')).map((l) => l.slice(2).trim());
  if (cmds.length === 0) continue;

  for (const cmd of cmds) {
    if (SELF.test(cmd)) {
      results.push(`跳过 ${cmd}（会递归调用本脚本）`);
      continue;
    }
    const r = run(cmd);
    const bad = verdictOf(r);
    if (bad) problems.push(`\`${cmd}\` ${bad}`);
    else results.push(`ok   ${cmd}  (exit ${r.code})`);

    // 单命令块：块里剩下的内容必须等于真实输出。
    //
    // 比对的是 stdout + stderr 拼起来的结果 —— 读者在终端里看到的就是两道流。
    // 局限：两道流分开采集，无法还原交错顺序。本项目的命令要么只用一道流，
    // 要么先写 stdout 再写 stderr，所以拼接顺序是对的。将来若有命令先写 stderr，
    // 这里会误报；那时应该改成用 shell 合并成一道流（`2>&1`）再比对。
    if (cmds.length === 1 && block.lines[0] === `$ ${cmd}`) {
      const shown = block.lines.slice(1).join('\n').replace(/\s+$/, '');
      const actual = `${r.stdout}${r.stderr}`.replace(/\s+$/, '');
      const shownLines = shown.split('\n');
      const actualLines = actual.split('\n');
      if (shown !== actual) {
        let at = 0;
        while (at < shownLines.length && at < actualLines.length && shownLines[at] === actualLines[at]) at += 1;
        problems.push(
          `\`${cmd}\` 的输出与 README 里写的不一致（第 ${at + 1} 行起）\n` +
            `    文档：${JSON.stringify(shownLines[at] ?? '<结束>')}\n` +
            `    实际：${JSON.stringify(actualLines[at] ?? '<结束>')}\n` +
            '    用 `node scripts/fill-readme.mjs` 无法自动修这种块，需要手工同步',
        );
      } else {
        results.push(`     输出与文档一致（${actualLines.length} 行）`);
      }
    }
  }
}

// `<!-- cmd: X -->` 标记的命令也要能跑（它们的输出由 check-rules-sync 逐字节对账）。
for (const m of text.matchAll(/^<!-- cmd: (.+?) -->$/gm)) {
  const cmd = m[1].trim();
  const r = run(cmd);
  const bad = verdictOf(r);
  if (bad) problems.push(`\`${cmd}\`（标记块）${bad}`);
  else results.push(`ok   ${cmd}  (exit ${r.code}, 标记块)`);
}

console.log(`README 命令检查：${results.filter((r) => r.startsWith('ok')).length} 条命令`);

if (problems.length === 0) {
  for (const r of results) console.log(`  ${r}`);
  console.log('全部通过。');
} else {
  for (const r of results) console.log(`  ${r}`);
  console.log('');
  for (const p of problems) console.log(`  · ${p}`);
  console.log(`\n共 ${problems.length} 处问题。`);
  process.exitCode = 1;
}
