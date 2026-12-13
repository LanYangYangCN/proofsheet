// fill-readme.mjs — 把 README 里 `<!-- cmd: X -->` 后面那个 ```console 块换成 X 的真实输出。
//
// 为什么要这个脚本：README 里的示例输出会随代码演进漂移。人不会记得回去改，
// 而读者会把过期的输出当成当前行为。所以输出不手写，只注入。
//
// 纪律：
//   - 只认「标记 + 紧邻的 ```console 块」这一种形状，找不到就报错退出，不猜。
//   - 标记本身不参与替换，替换的只有代码块内容。
//   - 注入前先 trimEnd，注入后再补一个换行，保证多次运行幂等。

import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const README = new URL('../README.md', import.meta.url);

const MARK_RE = /^<!-- cmd: (.+?) -->$/;

const text = readFileSync(README, 'utf8');
const lines = text.split('\n');

let filled = 0;
const problems = [];

for (let i = 0; i < lines.length; i += 1) {
  const m = MARK_RE.exec(lines[i].trim());
  if (!m) continue;

  const cmd = m[1];

  if (lines[i + 1] !== '```console') {
    problems.push(`第 ${i + 1} 行：标记后面不是 \`\`\`console（实际是 ${JSON.stringify(lines[i + 1])}）`);
    continue;
  }

  let end = i + 2;
  while (end < lines.length && lines[end] !== '```') end += 1;
  if (end >= lines.length) {
    problems.push(`第 ${i + 1} 行：\`\`\`console 块没有闭合`);
    continue;
  }

  let out;
  try {
    out = execFileSync(process.execPath, cmd.replace(/^node\s+/, '').split(/\s+/), {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 300000,
      maxBuffer: 32 * 1024 * 1024,
      env: (() => {
        const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
        delete env.NODE_TEST_CONTEXT;
        return env;
      })(),
    });
  } catch (e) {
    // 命令本身可以以非零结束（这不是错误）。只有 spawn 失败或未捕获异常才是问题。
    if (typeof e.status === 'number') {
      out = String(e.stdout || '');
    } else {
      problems.push(`第 ${i + 1} 行：\`${cmd}\` 无法执行：${String(e.message).split('\n')[0]}`);
      continue;
    }
  }

  const body = out.replace(/\s+$/, '');
  if (body === '') {
    problems.push(`第 ${i + 1} 行：\`${cmd}\` 输出为空，拒绝注入空块（空块看起来像「没有输出」）`);
    continue;
  }

  const replacement = body.split('\n');
  if (lines.slice(i + 2, end).join('\n') === body) continue; // 已是最新

  lines.splice(i + 2, end - (i + 2), ...replacement);
  filled += 1;
  i += 1 + replacement.length; // 跳过刚注入的内容，避免把它当成新的标记
}

if (problems.length > 0) {
  console.error('fill-readme 失败：');
  for (const p of problems) console.error(`  · ${p}`);
  process.exitCode = 1;
} else if (filled === 0) {
  console.log('README 已是最新，无需注入。');
} else {
  writeFileSync(README, lines.join('\n'));
  console.log(`已注入 ${filled} 处命令输出。`);
}
