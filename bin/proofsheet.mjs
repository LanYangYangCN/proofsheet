#!/usr/bin/env node
import { main, INTERNAL_ERROR } from '../src/cli.mjs';

// 内部错误用 70（sysexits 的 EX_SOFTWARE），不复用 0–3：
// 把崩溃伪装成「用法错误」或「发现问题」都会让 CI 得出错误结论。
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  console.error(`内部错误：${e && e.stack ? e.stack : e}`);
  process.exitCode = INTERNAL_ERROR;
}
