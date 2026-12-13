import { createHash } from 'node:crypto';

// 规范化 JSON：键排序、无空白、undefined 视为不存在。
// 哈希链必须建立在「同一份证据 ⇒ 同一串字节」之上，否则跨机器核验永远失败。
export function canonicalJson(value) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('canonicalJson: 数字必须是有限值');
    return JSON.stringify(value);
  }
  if (t === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(',')}]`;
  }
  if (t === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  throw new TypeError(`canonicalJson: 不支持的类型 ${t}`);
}

export function sha256(text) {
  return createHash('sha256').update(String(text), 'utf8').digest('hex');
}

export function shortHash(hash) {
  return String(hash).slice(0, 12);
}

// 证据行里可能有换行与竖线，表格里必须压平，否则 markdown 表格会错列。
export function flattenLine(text, max = 160) {
  const s = String(text).replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
