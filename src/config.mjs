import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// 配置层的第一职责不是「读 JSON」，而是**拒绝数字**。
// 只要配置里能写 `expect: 204`，这张表就变成了自报数据 —— 和 README 里手写
// 一个数字没有区别，只是换了个文件。所以这里是硬拒绝，不是警告。

export const GATE_KINDS = Object.freeze(['tap', 'ratio', 'exit', 'exports']);

const TOP_KEYS = new Set(['root', 'repos']);
const REPO_KEYS = new Set(['name', 'gates']);
const GATE_KEYS = new Set(['kind', 'cmd', 'module']);
const NUMERIC_KEY = /^(expect|expected|declared|declare|count|min|max|total|value|values|tests|exports|threshold|tolerance|budget|limit|target)$/i;

function err(message, code = null) {
  return { code, message };
}

function walkNumbers(node, path, out) {
  if (Array.isArray(node)) {
    node.forEach((v, i) => walkNumbers(v, `${path}[${i}]`, out));
    return;
  }
  if (!node || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    const p = `${path}.${k}`;
    if (typeof v === 'number') {
      out.push(err(`${p} 是数字 ${v}：配置里不允许自报数字，所有数字必须来自一次执行`, 'PF040'));
    }
    if (NUMERIC_KEY.test(k)) {
      out.push(err(`${p} 用了被禁止的键 \`${k}\`：这等于让配置自报数字`, 'PF040'));
    }
    walkNumbers(v, p, out);
  }
}

export function validateConfig(raw, { baseDir = process.cwd() } = {}) {
  const errors = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { config: null, errors: [err('配置必须是一个 JSON 对象')] };
  }

  walkNumbers(raw, 'config', errors);

  for (const k of Object.keys(raw)) {
    if (!TOP_KEYS.has(k)) errors.push(err(`未知的顶层键 \`${k}\`（只允许 root / repos）`));
  }

  const rootRaw = raw.root === undefined ? '.' : raw.root;
  if (typeof rootRaw !== 'string' || rootRaw.trim() === '') {
    errors.push(err('root 必须是非空字符串'));
  }
  const root = resolve(baseDir, typeof rootRaw === 'string' && rootRaw.trim() ? rootRaw.trim() : '.');

  if (!Array.isArray(raw.repos) || raw.repos.length === 0) {
    errors.push(err('repos 必须是非空数组'));
    return { config: null, errors };
  }

  const seen = new Set();
  const repos = [];

  raw.repos.forEach((repo, i) => {
    const at = `repos[${i}]`;
    if (!repo || typeof repo !== 'object' || Array.isArray(repo)) {
      errors.push(err(`${at} 必须是对象`));
      return;
    }
    for (const k of Object.keys(repo)) {
      if (!REPO_KEYS.has(k)) errors.push(err(`${at} 有未知键 \`${k}\`（只允许 name / gates）`));
    }
    const name = repo.name;
    if (typeof name !== 'string' || !/^[A-Za-z0-9._-]+$/.test(name)) {
      errors.push(err(`${at}.name 必须是字母/数字/._- 组成的仓库目录名`));
      return;
    }
    if (seen.has(name)) {
      errors.push(err(`仓库名重复：${name}（重复会让哈希链无法定位到唯一对象）`));
      return;
    }
    seen.add(name);

    if (!Array.isArray(repo.gates)) {
      errors.push(err(`${at}.gates 必须是数组（可以是空数组，表示这个仓没有证据）`));
      return;
    }

    const gates = [];
    repo.gates.forEach((gate, j) => {
      const gat = `${at}.gates[${j}]`;
      if (!gate || typeof gate !== 'object' || Array.isArray(gate)) {
        errors.push(err(`${gat} 必须是对象`));
        return;
      }
      for (const k of Object.keys(gate)) {
        if (!GATE_KEYS.has(k)) errors.push(err(`${gat} 有未知键 \`${k}\`（只允许 kind / cmd / module）`));
      }
      if (!GATE_KINDS.includes(gate.kind)) {
        errors.push(err(`${gat}.kind 必须是 ${GATE_KINDS.join(' / ')} 之一`));
        return;
      }
      if (gate.kind === 'exports') {
        if (typeof gate.module !== 'string' || gate.module.trim() === '') {
          errors.push(err(`${gat}.module 必须是非空字符串（exports 门禁要知道导入哪个文件）`));
          return;
        }
        if (gate.cmd !== undefined) errors.push(err(`${gat} 是 exports 门禁，不接受 cmd`));
      } else {
        if (typeof gate.cmd !== 'string' || gate.cmd.trim() === '') {
          errors.push(err(`${gat}.cmd 必须是非空字符串`));
          return;
        }
        if (gate.module !== undefined) errors.push(err(`${gat} 是 ${gate.kind} 门禁，不接受 module`));
      }
      gates.push({
        kind: gate.kind,
        cmd: gate.kind === 'exports' ? null : gate.cmd.trim(),
        module: gate.kind === 'exports' ? gate.module.trim() : null,
      });
    });

    repos.push({ name, path: resolve(root, name), gates });
  });

  if (errors.length > 0) return { config: null, errors };
  return { config: { root, repos }, errors: [] };
}

export function loadConfig(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    return { config: null, errors: [err(`读不到配置文件 ${file}：${e.code || e.message}`)] };
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { config: null, errors: [err(`配置文件不是合法 JSON：${e.message}`)] };
  }
  return validateConfig(raw, { baseDir: dirname(resolve(file)) });
}
