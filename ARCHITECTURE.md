# 架构说明

这份文档解释 proofsheet 为什么长成这样。README 讲怎么用，这里讲每个设计决定在挡什么。

---

## 1. 不变量：配置里不允许出现数字

整个项目只有一条不可协商的规则，其余设计都是它的推论。

**如果配置能写 `expect: 171`，那么「验证」就等于「比对两份人手写的数字」。**

这个推理值得展开，因为它是反直觉的：直觉上「把期望值写进配置」是工程化，比写进 README 强。但两者的差别只在**文件位置**，不在**数字的来源**：

| | 数字从哪来 | 代码改了会怎样 |
| --- | --- | --- |
| README 手写 | 人 | 不跟着变，读者看到旧事实 |
| 配置声明 | 人 | 不跟着变，**但检查会报错** |
| 执行取值 | 机器 | 跟着变，检查只关心「和上次是不是同一份」 |

第三行才是可自动化的。前两行都需要一个人回去改数字 —— 而人不会记得。所以 PF040 是**硬拒绝**（退出码 2，一条命令都不跑），不是警告：

```
配置有误，拒绝执行：
  · PF040 config.repos[0].gates[0].expect 是数字 3：配置里不允许自报数字，所有数字必须来自一次执行
```

数字检查独立于键名黑名单。只有黑名单的话，换个键名（`expect` → `want` → `x`）就绕过去了；只有数字检查的话，`count: "3"`（字符串）就绕过去了。两个都要。

**代价**：这个工具不能回答「应该是多少」。它只能回答「现在是多少」和「和上次比变了没」。这是刻意的功能削减 —— 能回答前一个问题的工具，一定允许在某个文件里写数字。

---

## 2. 数据流

```
examples/portfolio.json ──┐
                  ├─→ config.mjs  校验（PF040 硬拒绝）
                  ↓
            repos[] + gates[]
                  ↓
            run.mjs   跑命令 / 子进程 import 数导出
                  ↓
            parsers.mjs  从 stdout 取数（取不到 = null）
                  ↓
            verdict.mjs  gate 结论 → repo 结论 → 退出码
                  ↓
            sheet.mjs   证据表（含哈希链 + 汇总）
                  ↓
            render.mjs  终端表格 / markdown
                  ↓
            drift.mjs   （verify）与基线比对
```

单向、无环。`verdict.mjs` 不 import 任何内部模块，所以它可以被任何一层引用而不产生循环。

---

## 3. 数据模型

```jsonc
{
  "tool": "proofsheet",
  "sheetVersion": 1,
  "meta": { "node": "v22.x", "platform": "darwin", "tool": "proofsheet", "filtered": false },
  "root": "/abs/path",
  "repos": [
    {
      "name": "ctxguard",
      "path": "ctxguard",
      "verdict": "proven",
      "gates": [
        {
          "kind": "tap",
          "cmd": "npm test",
          "verdict": "verified",
          "rule": null,
          "reason": "171 个用例全部通过",
          "value": { "tests": 171, "pass": 171, "fail": 0, "skipped": 0, "cancelled": 0, "todo": 0 },
          "evidence": "# tests 171 | # pass 171 | # fail 0 | ..."
        }
      ]
    }
  ],
  "chain": { "head": "…64 hex…", "entries": [{ "name": "ctxguard", "hash": "…" }] },
  "totals": {
    "repos": 1,
    "repoVerdicts": { "proven": 1, "failing": 0, "partial": 0, "empty": 0 },
    "gates": { "total": 1, "verified": 1, "failed": 0, "unparsed": 0, "absent": 0, "error": 0, "skipped": 0 },
    "tests": { "sum": 171, "gates": 1, "repos": 1 },
    "exports": { "sum": 46, "gates": 0 }
  }
}
```

三个字段的分工是刻意的：

- `verdict` 是**结论**（枚举值），可以断言、可以比对、可以进链。
- `value` 是**数值**（结构体），进链、参与漂移比对。
- `evidence` 是**原始行**（字符串），给人看，**不进链、不参与比对**。

`reason` 同理不进比对。措辞是会改的，改了不该让报告变红。

`path` 存的是仓库名而不是绝对路径 —— 证据表要在不同机器之间对得上，绝对路径一进去就永远对不上。

---

## 4. 判定代数

### 4.1 门禁的六种结论

| 结论 | 含义 | 算不算「失败」 |
| --- | --- | --- |
| `verified` | 拿到权威计数，且计数表明通过 | 否 |
| `failed` | 拿到权威计数，计数表明不通过 | **是** |
| `unparsed` | 命令跑了，但输出里没有可采信的计数 | 否（但证据不完整） |
| `absent` | 配置声明的门禁在仓库里根本不存在 | 否（但证据不完整） |
| `error` | 命令跑不起来（缺二进制 / 超时 / 被信号终止 / 模块导入失败） | **是** |
| `skipped` | 被 `--only` 过滤掉了 | 否（但证据不完整） |

`failed` 与 `unparsed` 必须分开。前者是「我查了，结论是不通过」，后者是「我查不了」。把两者混成一个「非 verified」，报告就失去了「这条要不要人去看」的信息。

`error` 算失败而不是「证据不完整」：命令跑不起来是**环境或代码的确定问题**，不是「这次没测到」。区别在于 `error` 需要人去修，`unparsed` 需要人去补格式。

### 4.2 仓库的四种结论

```
gates 为空                    → empty
存在 failed 或 error          → failing
存在任何非 verified           → partial
全部 verified                 → proven
```

判定顺序不能换。先判 `failing` 再判 `partial`：一个仓既有失败又有取不到数时，结论必须是 `failing` —— 「有坏消息」比「消息不全」更需要被看到。

### 4.3 退出码

```
存在 failing                  → 1
被 --only 过滤                → 3
repos 为空                    → 3
存在任何非 proven             → 3
否则                          → 0
```

`1` 优先于 `3`：有真实失败时，即使证据也不完整，退出码仍然是 1（失败更需要被处理）。但 `3` 绝不退化成 `0` —— 「证据不完整」不等于「一切正常」。

`2`（用法/配置错误）与 `70`（内部错误）不参与上面这套推导，它们在更早的阶段就返回了。`70` 单独一个码的理由：崩溃如果复用 `1`，会被读成「发现问题」；复用 `2`，会被读成「你参数写错了」。两种都是把工具 bug 甩给用户。

### 4.4 tap 门禁的三道闸

```
1. fail 缺失        → unparsed (PF010)   「不知道失败几个」
2. fail > 0         → failed   (PF011)   「确实有失败」
3. pass 缺失        → unparsed (PF010)
4. accounted ≠ tests → unparsed (PF012)  「数字自相矛盾」
5. 其余             → verified
```

第 4 步的 `accounted = pass + fail + skipped + cancelled + todo`。这条检查挡的是一种很难发现的假绿灯：runner 输出 `# tests 10` / `# pass 10` 但实际有 2 个被 `skip` 了 —— 计数自相矛盾时，任何一个数字都不能采信。

---

## 5. 三次假绿灯（本项目自己踩的）

这三条不是设计说明，是事故记录。它们解释了为什么某些代码看起来「多此一举」。

### 5.1 `NODE_TEST_CONTEXT` 让所有 tap 门禁静默降级

**现象**：5 个 CLI 测试失败，退出码是 3 而不是预期的 0/1，断言报 `Cannot read properties of null (reading 'tests')`。

**根因**：CLI 测试本身跑在 `node --test` 里面。它 spawn 出来的子进程继承了 `NODE_TEST_CONTEXT`，于是子进程里的 `node --test` 认为「我已经在测试运行器里了」，改用 **v8 序列化协议**输出，stdout 里一行 `# tests` 都没有。

结果：所有 tap 门禁取不到数 → 全部 `unparsed` → 仓库全部 `partial` → 退出码 3。**没有任何一行输出提到这件事**，因为「取不到数」被正确地处理成了「证据不完整」，而不是错误。

**修法**：

```js
export function childEnv() {
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CI: '1' };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_V8_COVERAGE;
  return env;
}
```

**教训**：「测试里调用证明工具」这个用法，一定会踩到运行器的环境变量。凡是 spawn 子进程跑测试的工具，都必须显式剥掉运行器标记。变异 `#13` 就是删掉这一行 —— 一删就有 6 个用例失败，说明现在有测试守着它。

### 5.2 退出码对了，但原因说错了

早期版本 `verify` 在链断时返回 3，但屏幕上打的是「基线不可信」四个字，没说是哪一条断的。读者只能去翻 JSON。

**修法**：`verifyChain` 返回 `{ ok, brokenAt, reason }`，`reason` 里带「第 N 条（仓库名）」，`brokenAt` 是机器可读的仓库名。屏幕上那一行必须能对应到「哪个仓」—— 否则「链断了」这个结论无法行动。

### 5.3 「漂移 1 处」是个脆弱的断言

`examples/demo.mjs` 一开始断言 `changes.length === 1`。改一处数值后实际是 3 处，因为同一次变化在仓库层、门禁结论层、门禁数值层各留一次痕。

**当时的错误修法**是把断言改成 `=== 3`。**正确的修法**是断言「三层都留痕」：

```js
assert.ok(changes.some((c) => c.kind === 'repo-verdict'));
assert.ok(changes.some((c) => c.kind === 'gate-verdict'));
assert.ok(changes.some((c) => c.kind === 'gate-value'));
```

条数不是契约，三层留痕才是。将来加一层溯源，条数会变成 4，但「每层都留痕」这件事必须一直成立。

---

## 6. 哈希链

```
h_0 = sha256("GENESIS")
h_i = sha256(h_{i-1} + "\n" + canonicalJson(repo_i))
head = h_n        （n = 0 时 head = sha256("GENESIS")）
```

### 6.1 为什么只覆盖 `repos`

`meta` 里有 Node 版本、平台、时间戳。任何一项进链，换台机器或隔一天重跑就会「链头不一致」，于是每天红一次，一周后所有人把它关掉。

链要回答的问题是「**这份证据有没有被改过**」，不是「这份证据是不是同一时刻产生的」。后者由 CI 日志回答。

### 6.2 为什么按名字排序

配置里换一下仓库顺序，链头不应该变。链的顺序必须由**数据**决定（名字），不由**执行顺序**或**配置书写顺序**决定。

`buildSheet` 里已经排过序了，`chainRepos` 和 `verifyChain` 里又各排一次。看起来冗余，但这是防御：这两个函数是公开 API，可以被直接调用，不能假设调用方排过序。

### 6.3 为什么要 `canonicalJson`

`JSON.stringify` 的键序由对象创建顺序决定。同一份证据，两次构造可能产生两种字节串，于是哈希不同、链断、报告说「被篡改过」—— 而实际什么都没变。

`canonicalJson` 的规则：键排序、无空白、`undefined` 视为不存在、数组里 `undefined` → `null`、非有限数字直接抛错（`NaN`/`Infinity` 序列化成 `null` 会静默丢掉信息）。

变异 `#0` 就是删掉 `.sort()` —— 补断言前它存活，说明 171 个用例里没有一个依赖「键序无关」这件事。现在 `test/util.test.mjs` 直接断言 `canonicalJson({b:1,a:2}) === canonicalJson({a:2,b:1})`。

### 6.4 链断时为什么不给漂移结论

`verify` 先验链，链断直接退出 3，**不进入比对**。

理由：被改动过的基线不能回答「有没有漂移」。此时输出的任何 `same: false` 都是在说「我不知道，但看起来不一样」—— 而读者会把它读成「确实变了」。

---

## 7. 解析器的保守性

三个解析器共享一条纪律：**取不到就是 `null`，绝不返回 `0`。**

「记录缺失」和「数量为零」是两件完全不同的事。`# tests 0` 是合法计数（一个空测试文件），而「输出里没有 `# tests`」是取不到数。前者应该被采信（并很可能触发 PF031 一类的检查），后者必须 `unparsed`。

### 7.1 parseTap 取「tests 最大的块」

`node --test` 的 TAP 输出里，每个测试文件各有一份小计，最后才是总量。所以：

- 取「最后一块」→ 依赖输出顺序，stderr 混进 stdout 就会错；
- 取「tests 最大的块」→ 不依赖顺序，总量一定不小于任何分块。

字段重复出现时开新块（`if (cur === null || hasOwnProperty(cur.values, field))`）。这个判断挡的是「同一个块里出现两个 `# tests`」—— 那说明输出被拼接了，不能当成一块。

### 7.2 parseRatio 要求 `n <= m` 且 `m > 0`

日期 `2026/12/13` 会被 `/` 切开。`2026 > 12`，所以被跳过。`0/0` 被跳过（分母为 0）。

取**最后一个**匹配：脚本的汇总通常在结尾。如果脚本中途打印了 `1/2` 而结尾没有汇总，那个中途的 `1/2` 会被选中 —— 这时 `evidence` 会原样打出那一行，读者能自己判断。

### 7.3 exports 在子进程里 import

不用当前进程 import，因为入口文件可能有副作用（打印、改全局、起服务），会污染本工具。子进程里 `import()` 一次，输出 `JSON.stringify(Object.keys(m).sort())`。

排序是为了让 `keysHash` 稳定 —— 否则同一个模块两次 import 的键序可能不同，`keysHash` 就变成了噪音。

---

## 8. 测试策略

### 8.1 三层

| 层 | 文件 | 挡什么 |
| --- | --- | --- |
| 纯函数 | `parsers` / `verdict` / `util` / `manifest` / `drift` / `sheet` / `render` | 公式错、边界错 |
| 执行层 | `run.test.mjs` | spawn 参数、环境变量、超时、导入失败 |
| 端到端 | `cli.test.mjs`（spawn `bin/proofsheet.mjs`） | 参数解析、退出码、文件写出 |

第三层不能省。`cli.mjs` 里的参数解析、`BOOLEAN_FLAGS`、退出码映射，库函数测试一行都照不到。实测：`--json` 曾被当成「缺值选项」，`verify --json` 直接退出 2 并报一个与真实原因无关的错 —— 只有端到端测试能抓到。

### 8.2 变异矩阵（15 个，全抓）

| # | 变异 | 挡住它的断言 |
| --- | --- | --- |
| 0 | `canonicalJson` 不排序键 | `util.test.mjs`：键序无关 |
| 1 | `parseTap` 取第一块 | 多文件 TAP 取最大块 |
| 2 | `parseRatio` 不排除 `n > m` | 日期不被当比例 |
| 3 | `fail > 1` | 单个失败必须报 failed |
| 4 | `accounted > tests` | 计数少算要报 PF012 |
| 5 | `partial` 分支删掉 | unparsed 不能算 proven |
| 6 | `error` 不算 failing | error 必须降级为 failing |
| 7 | `filtered` 不返回 3 | `--only` 固定退出 3 |
| 8 | `count >= 0` | 零导出必须 failed |
| 9 | 不校验条目哈希 | 手改证据表必须被拒 |
| 10 | 不比 `value` | 数值变化必须算漂移 |
| 11 | 不检查数字类型 | 数字必须独立于键名被拒 |
| 12 | `unparsed` 显示 `0` | 「没有证据」≠「证据是零」 |
| 13 | 不剥 `NODE_TEST_CONTEXT` | 测试内 spawn 仍能拿到 TAP |
| 14 | totals 累加所有 tap | 只累加 verified |

三个变异（0 / 11 / 14）第一次跑时**存活**。修法都是补断言，不是删变异：

- `#0` → 新增 `test/util.test.mjs`（`canonicalJson` 之前零直接测试）
- `#11` → 原测试只断言「有 PF040」，但键名黑名单也会产生 PF040；改成断言「是数字 3」这句具体文案
- `#14` → 新增 `test/sheet.test.mjs`（`totals` 之前零直接断言）

**「测试全绿」的前提是测试的形状覆盖了公式的形状。** 存活变异就是在告诉你：这里有个公式，但没人测过它。

### 8.3 文档对账（`npm run sync`）

10 项检查，全部是「文档说的」⇔「代码做的」：

1. 规则表段落与 `proofsheet explain` **逐字节**一致；
2. 「共 N 条规则」与 `RULES.length` 一致；
3. 每条规则都在表里，顺序与 `RULES` 一致；
4. README 全文提到的规则码都真实存在；
5. 规则元数据完整（`title` / `why` / `fix` 都不能空）；
6. **每条规则在 `src/` 里都有产生点**（`'PFxxx'` 字面量必须出现）；
7. 用例数问**测试运行器**（`# tests N`），不数 `test(`；
8. README 提到的每个 `npm run X` 都真实存在；
9. 导出数问**模块本身**（`Object.keys(mod).length`）；
10. 退出码表与 `EXIT_CODES` + `INTERNAL_ERROR` 一致。

第 6 项最能抓 bug：规则表里写着、代码里没有任何分支产生它 —— 用户永远看不到这条结论，而文档说它存在。

第 7 项有血泪：正则数 `test(` 数不到 `for` 循环里生成的用例。上一个项目（shardproof）在这里少算了 4 个，README 写 87、实际 91，而脚本报「一致」。

**只有一个问题列表**：硬失败和软问题都打印、都影响退出码。分开打印再只按硬失败算退出码，会让「README 写了不存在的规则码」这类错误查得出但看不见。

### 8.4 README 命令真跑（`npm run check:readme`）

README 里每个以 `$ ` 开头的命令都真跑一遍，判据是**未捕获异常**（栈帧），不是退出码 —— 本工具的命令在正常工作时就会以 1 或 3 结束。

单命令块还会比对输出：块里剩下的内容必须与该命令的真实输出逐字节一致。光跑通不看输出，示例可以永远是三个月前的那份。

自身必须排除（`npm run check:readme` 出现在 README 里就会无限套娃）。

---

## 9. 已知局限

| 局限 | 为什么不做 |
| --- | --- |
| 只能看见被声明的门禁 | 想发现「你忘了配某个仓」，需要遍历文件系统并猜哪些目录是仓 —— 猜错的代价（把无关目录当仓）比漏报大 |
| `exports` 只数导出数，不看签名 | 看签名要做类型分析，会引入依赖。零依赖是更硬的要求 |
| `ratio` 依赖脚本打印 `N/M` | 从任意输出里推断「几项一致」不可能做对。要求脚本自己汇总，是把责任放回它该在的地方 |
| 不做跨机器比对 | 环境差异该进 CI 日志，不该让证据表天天红 |
| `--only` 固定退出 3 | 局部证据不是证据。允许它退 0 就等于允许「只测了一半还报绿」 |
| 门禁串行执行 | 并行会让 `exports` 的临时文件与 `npm test` 的工作目录互相干扰。先要正确 |
| 没有增量缓存 | 缓存会让「这次的结果」变成「上次的结果」，而这正是本工具要防的事 |

---

## 10. 目录

```
bin/proofsheet.mjs          入口：try/catch + 退出码，不含逻辑
src/
  cli.mjs                   参数解析、五个子命令、退出码常量
  config.mjs                配置校验 + PF040
  run.mjs                   spawn 执行、childEnv、countExports
  parsers.mjs               parseTap / parseRatio / parseExit / parseByKind
  verdict.mjs               RULES / GATE_RULES / gateVerdict / repoVerdict / exitCodeFor
  sheet.mjs                 buildSheet / totalsOf / assertSheetShape
  manifest.mjs              chainRepos / verifyChain
  drift.mjs                 compareSheets / renderChanges
  render.mjs                renderConsole / renderMarkdown
  format.mjs                formatValue / gateLabel / gateKey
  util.mjs                  canonicalJson / sha256 / shortHash / flattenLine
  index.mjs                 公开导出（46 个）
test/                       8 个测试文件 + 2 个补断言后新增 = 10 个，171 个用例
fixtures/                   四仓夹具（good / bad / partial / missing）+ 三份配置
examples/demo.mjs           端到端演示，临时目录现造三个仓，自带断言
scripts/
  fill-readme.mjs           把 `<!-- cmd: X -->` 块换成 X 的真实输出
  check-rules-sync.mjs      文档 ⇔ 代码对账（10 项）
  check-readme-commands.mjs README 命令真跑 + 输出比对
  mutate.mjs                变异测试（15 个变异，先验基线）
```

`fixtures/` 必须在 `test/` 之外。放进去会被 `node --test` 的递归匹配（`**/test/**/*.mjs`）当成测试文件执行，然后夹具里那些故意失败的用例会把整个套件搞红。
