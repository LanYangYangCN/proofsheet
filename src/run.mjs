import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256 } from './util.mjs';

// 执行层：所有数字的唯一来源。
// 这一层只负责「跑」和「收」，不解释结果 —— 解释在 verdict.mjs。

export const DEFAULT_TIMEOUT_MS = Number(process.env.PROOFSHEET_TIMEOUT_MS || 300000);

export function splitCommand(cmd) {
  return String(cmd ?? '').trim().split(/\s+/).filter(Boolean);
}

// 子进程环境必须剥掉测试运行器的标记变量。
// 实测：在 `node --test` 里调用本工具时，被 spawn 的 `node --test` 会因为继承了
// NODE_TEST_CONTEXT 而改用 v8 序列化协议输出（不是 TAP），于是 `# tests N`
// 一行都没有 —— 所有 tap 门禁静默降级成 unparsed，退出码变成 3。
// 这不是测试环境的小毛病：任何「测试里调用证明工具」的用法都会踩到。
export function childEnv() {
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CI: '1' };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_V8_COVERAGE;
  return env;
}

export function resolveBin(bin) {
  if (bin === 'node') return process.execPath;
  if (bin === 'npm' && process.platform === 'win32') return 'npm.cmd';
  return bin;
}

// 只识别 npm 的三种写法：`npm test` / `npm start` / `npm run <name>`。
// 返回 null 表示这条命令不依赖 package.json 的 scripts（例如 `node --test`）。
export function scriptNameOf(cmd) {
  const parts = splitCommand(cmd);
  if (parts[0] !== 'npm') return null;
  if (parts[1] === 'test' || parts[1] === 'start') return parts[1];
  if (parts[1] === 'run' && parts[2]) return parts[2];
  return null;
}

export function readPkg(cwd) {
  try {
    return JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

export function hasScript(cwd, name) {
  const pkg = readPkg(cwd);
  return Boolean(pkg && pkg.scripts && Object.prototype.hasOwnProperty.call(pkg.scripts, name));
}

export function runCommand(cmd, { cwd, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const parts = splitCommand(cmd);
  if (parts.length === 0) {
    return { code: null, signal: null, stdout: '', stderr: '', timedOut: false, spawnError: 'EMPTY_COMMAND' };
  }
  const r = spawnSync(resolveBin(parts[0]), parts.slice(1), {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    env: childEnv(),
  });
  const timedOut = Boolean(r.error && r.error.code === 'ETIMEDOUT');
  return {
    code: r.status,
    signal: r.signal,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    timedOut,
    spawnError: r.error && !timedOut ? r.error.code || r.error.message : null,
  };
}

// 导出数必须由模块自己证明：在子进程里真的 import 一次，数它暴露了几个键。
// 用子进程而不是当前进程，是因为入口文件可能有副作用，不能污染本工具。
export function countExports(cwd, modulePath) {
  const url = pathToFileURL(join(cwd, modulePath)).href;
  const code = `import(${JSON.stringify(url)}).then((m)=>{const k=Object.keys(m).sort();process.stdout.write(JSON.stringify(k))},(e)=>{process.stderr.write(String((e&&e.stack)||e));process.exit(1)})`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
    env: childEnv(),
  });
  if (r.status !== 0) {
    const line = String(r.stderr || (r.error && r.error.message) || '导入失败').split('\n')[0];
    return { ok: false, error: line || '导入失败' };
  }
  let keys;
  try {
    keys = JSON.parse(r.stdout);
  } catch {
    return { ok: false, error: '子进程输出不是 JSON' };
  }
  if (!Array.isArray(keys)) return { ok: false, error: '子进程输出不是数组' };
  return {
    ok: true,
    count: keys.length,
    keysHash: sha256(keys.join('\n')),
    sample: keys.slice(0, 3),
  };
}
