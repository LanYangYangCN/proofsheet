# proofsheet

把多个仓库的「证据」收进一张表：**配置里不允许出现任何数字，表里每个数字都来自一次真实执行。**

```console
$ node examples/demo.mjs
证据表：3 个仓 / 8 个门禁
head 792f4743d3a5668574550b0167449c4eab958da6ae3dc69704a37335e2dac8e6

repo   verdict  tap  ratio  exit  exports
alpha  proven   3    6/6    ok    3
beta   failing  1    3/4    -     -
gamma  partial  ?    缺      -     -

汇总：proven 1 / failing 1 / partial 1 / empty 0
用例合计 4（2 个 tap 门禁）
导出合计 3（1 个 exports 门禁）

—— proofsheet verify --against sheet.json
same=true  changes=0

—— 改掉 alpha 的用例数后，proofsheet chain
exit=1  PF060 哈希链断裂：第 1 条（alpha）的哈希与内容不符

全部断言通过。
```

---

## 一、要解决的痛点

一个人维护二十来个仓库时，「它现在是好的」这句话没有证据。常见的三种替代品都不成立：

| 做法 | 为什么不成立 |
| --- | --- |
| README 里手写「171 个用例全绿」 | 手写的数字不会随代码变。改完代码忘了改 README，读者看到的是上一版的事实 |
| CI 徽章 | 徽章只告诉你「最近一次流水线过了」，不告诉你**过了几个用例**、**导出几个 API**、**哪条门禁缺了** |
| 配置文件里写 `expect: 171` | 这是最隐蔽的一种：它看起来是自动化，实际是把 README 的手写数字挪进了 YAML。数字仍然是人写的，改了代码它不会自己变 |

第三种最危险，因为它在评审里长得像工程实践。所以本工具把「配置里出现数字」直接做成一条**硬拒绝规则**（PF040）：`scan` 读到任何数字就退出 2，一条命令都不跑。

**这条不变量是全部设计的起点**：如果配置能声明期望值，那么「验证」就退化成了「比对两份人手写的数字」。只有当配置只能说「跑什么」，数字才只能从执行里长出来。

### 与「测试全绿」的关系

`npm test` 退出 0 是一个**二值信号**。它无法区分这四种情况：

1. 171 个用例真跑过、全过；
2. 171 个用例全被 `skip` 掉了；
3. 测试文件根本没被 runner 匹配到（0 个用例，退出码也是 0）；
4. 脚本打了一行 `all good` 然后 `process.exit(0)`。

proofsheet 对 tap 门禁强制要求 **权威计数**（`# tests N` / `# pass N` / `# fail N`），并校验 `pass + fail + skipped + cancelled + todo === tests`。上面四种情况分别落进 `verified` / `unparsed`(PF012) / `unparsed`(PF010) / `unparsed`(PF010) —— 只有第一种是绿灯。

---

## 二、快速开始

零依赖，只要有 Node ≥ 20。仓库里自带一份四仓夹具（`fixtures/`），下面每条命令都能直接跑：

```console
$ node bin/proofsheet.mjs scan --config fixtures/config.json
证据表：4 个仓 / 12 个门禁
head 1b81d0e87398f337931413b795a55c3c6cd4f5cf07d9afcacec4ca7757082479

repo     verdict  tap  ratio  exit    exports
bad      failing  2    5/6    exit 1  1
good     proven   3    6/6    ok      3
missing  partial  !    -      -       -
partial  partial  ?    缺      -       1

汇总：proven 1 / failing 1 / partial 2 / empty 0
用例合计 3（1 个 tap 门禁）
导出合计 5（3 个 exports 门禁）
```

这四行就是四种结论，「没有证据」和「证据是零」在表里长得不一样：

| 仓库 | 结论 | 为什么 |
| --- | --- | --- |
| `good` | `proven` | 4 条门禁全部 verified |
| `bad` | `failing` | 有 1 个用例失败（`# fail 1`），且 `sync` 报 `5/6` |
| `partial` | `partial` | 测试脚本只打印 `all good`，没有 TAP 计数 → `?`；`sync` script 不存在 → `缺` |
| `missing` | `partial` | 目录不存在 → `!`（PF070）。**不是 `proven`，也不是「跳过」** |

写自己的配置（注意：**没有一个数字**）：

```json
{
  "root": "..",
  "repos": [
    {
      "name": "ctxguard",
      "gates": [
        { "kind": "tap", "cmd": "npm test" },
        { "kind": "exit", "cmd": "npm run sync" },
        { "kind": "exports", "module": "src/index.mjs" }
      ]
    }
  ]
}
```

配置里出现数字会怎样：

```console
$ node bin/proofsheet.mjs scan --config fixtures/config-numeric.json
配置有误，拒绝执行：
  · PF040 config.repos[0].gates[0].expect 是数字 3：配置里不允许自报数字，所有数字必须来自一次执行
  · PF040 config.repos[0].gates[0].expect 用了被禁止的键 `expect`：这等于让配置自报数字
  · repos[0].gates[0] 有未知键 `expect`（只允许 kind / cmd / module）

PF040 是本工具唯一以退出码 2 结束的规则：它拒绝执行，而不是给出结论。
```

---

## 三、四种门禁

| kind | 命令形态 | 权威计数从哪来 | 判定 |
| --- | --- | --- | --- |
| `tap` | `npm test`（`node --test`） | TAP 汇总里的 `# tests N` | `fail > 0` → failed；计数不自洽 → unparsed；否则 verified |
| `ratio` | 任意打印 `N/M` 汇总的脚本 | 输出里最后一个 `n/m`（要求 `n <= m`） | `n < m` → failed；否则 verified |
| `exit` | 任意命令 | 退出码 | 非零 → failed |
| `exports` | 不需要命令 | **子进程里真 import 一次**，数具名导出 | 导入抛错 → error；`count === 0` → failed；否则 verified |

`exports` 门禁没有 `cmd` 字段 —— 导出数必须由模块自己证明。想在配置里写 `"count": 46` 会被 PF040 拒绝。

`ratio` 的解析刻意要求 `n <= m` 且跳过 `0/0`，这样 `2026/12/13` 这种日期不会被误当成比例。

---

## 四、命令

| 命令 | 作用 |
| --- | --- |
| `scan` | 跑门禁并生成证据表（`--config` `--out` `--md` `--only` `--stamp`） |
| `verify` | 重跑门禁，与基线比对漂移（`--config` `--against` `--json`） |
| `render` | 从证据表 JSON 重新渲染，不跑命令（`--sheet` `--md`） |
| `chain` | 只校验哈希链（`--sheet`） |
| `explain` | 打印规则表（`explain PF040` 看单条） |

```console
$ node bin/proofsheet.mjs --help
proofsheet — 多仓证据表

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
```

### 退出码

<!-- exit-codes -->

| 码 | 含义 |
| --- | --- |
| 0 | 全部仓库 proven |
| 1 | 有门禁真实失败，或 `verify` 发现漂移 |
| 2 | 用法/配置错误（含 PF040 拒绝执行） |
| 3 | 证据不完整：unparsed / absent / error / 空仓 / 被 `--only` 过滤 |
| 70 | 内部错误（`EX_SOFTWARE`） |

**3 与 0 的区别是这套设计的关键**：`3` 表示「我没有拿到足够的证据」，不是「一切正常」。把 `unparsed` 混进 `0`，等于把「不知道」说成「没问题」。

`70` 单独一个码，不复用 0–3 —— 否则崩溃会被当成「用法错误」或「发现问题」，两种情况都会误导人。

---

## 五、规则表

<!-- cmd: node bin/proofsheet.mjs explain -->
```console
PF001  [ERR ]  声明的门禁在 package.json 里不存在
PF002  [ERR ]  命令无法执行
PF010  [WARN]  TAP 输出里没有权威计数
PF011  [ERR ]  有用例失败
PF012  [ERR ]  TAP 计数口径不一致
PF020  [WARN]  输出里没有 n/m 形式的汇总
PF021  [ERR ]  比例未全部通过
PF023  [ERR ]  门禁命令退出码非零
PF030  [ERR ]  导出模块导入失败
PF031  [ERR ]  导出数为 0
PF040  [ERR ]  配置里出现数字
PF050  [WARN]  证据漂移
PF060  [ERR ]  哈希链断裂
PF070  [ERR ]  仓库目录或 package.json 缺失

共 14 条规则
```

---

## 六、哈希链与漂移核验

证据表里每条仓库记录进哈希链：

```
h_i = sha256(h_{i-1} + canonicalJson(repo_i))
h_0 = sha256("GENESIS")
```

- 只覆盖 `repos`，**不覆盖 `meta`**。时间戳、Node 版本进链会让换台机器就「漂移」。
- 仓库按名字排序后入链，所以配置里换顺序不影响链头。
- `canonicalJson` 键排序、无空白、`undefined` 视为不存在、非有限数字直接抛错 —— 序列化口径只有这一种。

```console
$ node bin/proofsheet.mjs verify --config fixtures/config.json --against fixtures/sheet.json
未漂移：所有门禁的结论与数值都与基线一致。
基线链头 1b81d0e87398f337931413b795a55c3c6cd4f5cf07d9afcacec4ca7757082479
本次链头 1b81d0e87398f337931413b795a55c3c6cd4f5cf07d9afcacec4ca7757082479
```

注意这条命令**退出码是 1**：没有漂移，但 `bad` 仓里那个失败的用例仍然在失败。`verify` 回答两个问题（「变了没」和「现在好不好」），两个问题各有自己的退出码来源 —— 不能因为「没变化」就报 0。

`verify` 先校验基线链，链断则报 PF060 并退出 3，**不进入漂移比对**。理由：被改动过的基线不能回答「有没有漂移」这个问题，此时给结论就是在编。

```console
$ node bin/proofsheet.mjs chain --sheet fixtures/sheet.json
链完整：4 条证据链完整
链头 1b81d0e87398f337931413b795a55c3c6cd4f5cf07d9afcacec4ca7757082479
```

漂移比对**只比结论与数值，不比 `evidence` 措辞**。措辞变化（比如把「171 个用例全部通过」改成「171 个用例通过」）会让报告每天红一次，那种报告三天后就没人看了。

一处数值变化会在三层各留一次痕，这是设计而非冗余（下面是 `examples/demo.mjs` 里真实发生的一次）：

```text
漂移 3 处：
· alpha / repo：verdict proven → failing
· alpha / gate tap `npm test`：verdict verified → failed
· alpha / gate tap `npm test`：value 2/2 → 1/2
```

断言「漂移 3 处」是脆弱的，断言「三层都留痕」才是契约 —— 将来加一层溯源就会变成 4 处，但「每层都要留痕」这件事必须一直成立。

---

## 七、与近邻工具的差异（如实披露）

写这个工具前检索了 40 组定位词 + 机制词，最近邻是这四个仓库，都读了 README 正文（不只标题）：

| 项目 | 它做什么 | 与本工具的关系 |
| --- | --- | --- |
| `vaish725/claimcheck` | `claims.yaml` 里声明断言，跑命令后按 tolerance 比对，自述「不是 CI dashboard」 | **模型相反**：它允许在配置里写期望值。本工具把「配置能写数字」当成缺陷本身 |
| `thesatellite-ai/driftdoc` | `drift.yaml` 声明期望，grep 文档文本匹配，Tier-1 MVP | 同上；且它比对的是**文档文字**，本工具比对的是**执行结果** |
| `Samielakkad/github-portfolio-audit` | 对仓库打分（README 有没有、License 有没有） | 打分是主观权重；本工具只出「证明 / 失败 / 证据不足」三态，不打分 |
| `MarvinLeRouge/Engineering-Radar` | 把 20+ 分析工具的结果汇总成一个质量平台 | 它汇总**分析器的输出**；本工具汇总**门禁的计数**，且要求计数可对账 |

四者都建立在「配置/文档里声明期望值」这个前提上。本工具唯一的不同是把这个前提去掉：**配置只能描述要跑什么，期望值不存在于任何文件里，只存在于上一次执行的记录里。**

这不是「更严格」，而是换了个问题：不问「现状符不符合声明」，问「这次的证据和上次的证据是不是同一份」。

### 已知的局限（不藏着）

- **只能看见被声明的门禁**。配置里没写的仓库，表里也不会有它 —— 它不会替你发现「你忘了配某个仓」。
- **`exports` 只数具名导出，不看签名**。改了函数参数个数、导出数不变，本工具认为「没变」。
- **`ratio` 依赖脚本自己打印 `N/M`**。脚本不打汇总，门禁就是 `unparsed`（PF020），不是失败。
- **不做跨机器比对**。`meta` 里的 Node 版本/平台不进链也不进漂移比对，所以「在 CI 上跑出来的表」和「在本机跑出来的表」链头可能一致而实际环境不同。这是刻意的取舍：环境差异应该写进 CI 日志，不该让证据表天天红。
- **`--only` 产出的表退出码固定为 3**，且不能作为基线。局部证据不是证据。

---

## 八、架构

```
bin/proofsheet.mjs      入口，只做 try/catch + 退出码
src/cli.mjs             参数解析、五个子命令、退出码
src/config.mjs          配置校验 + PF040（数字即拒绝）
src/run.mjs             跑命令（spawnSync）/ 数导出（子进程 import）
src/parsers.mjs         TAP、n/m、exit 三种解析
src/verdict.mjs         规则表 + gateVerdict + repoVerdict + exitCodeFor（纯叶子）
src/sheet.mjs           证据表构造 + 形状断言
src/manifest.mjs        哈希链生成与校验
src/drift.mjs           两份证据表的差异
src/render.mjs          终端表格 + markdown
src/format.mjs          值的展示口径
src/util.mjs            canonicalJson / sha256
```

分层纪律：

- `verdict.mjs` 是**纯叶子**，不 import 任何内部模块。规则码集中在这里，`explain` 与文档对账都从这张表读，不会出现「文档说的规则代码里没有」。
- `render.mjs` 不打印耗时。耗时会让两次输出不同，读者就无法判断「这次和上次一样」。
- `run.mjs` 里的 `childEnv()` 会删掉 `NODE_TEST_CONTEXT`。不删的话，在 `node --test` 内部 spawn 出来的子进程会改用 v8 序列化协议输出，stdout 里一行 `# tests` 都没有 —— 所有 tap 门禁会静默降级为 `unparsed`。（这个 bug 在本项目自己身上真实发生过，见 ARCHITECTURE.md §5。）

详细设计见 [ARCHITECTURE.md](ARCHITECTURE.md)。

---

## 九、依赖与部署

**零运行时依赖。** `package.json` 里没有 `dependencies`，也没有 `devDependencies`。只用 Node 内置模块：`node:fs`、`node:path`、`node:child_process`、`node:crypto`、`node:url`。

- Node ≥ 20（`exports` 门禁依赖 ESM 动态 import 的稳定行为）
- 无网络依赖，无 API key，无代理要求
- 直接 `node bin/proofsheet.mjs` 即可；`npm i -g .` 后可用 `proofsheet` 命令

CI 里最简用法：

```yaml
- run: node bin/proofsheet.mjs scan --config examples/portfolio.json --out sheet.json --md PROOFSHEET.md
- run: node bin/proofsheet.mjs chain --sheet sheet.json
```

---

## 十、开发

| 命令 | 作用 |
| --- | --- |
| `npm test` | `node --test` |
| `npm run sync` | 文档 ↔ 代码对账（规则表 / 用例数 / 导出数 / 退出码表） |
| `npm run check:readme` | README 里每个 `$ ` 命令都真跑一遍 |
| `npm run mutate` | 变异测试（每个变异都要被测试抓住） |
| `npm run demo` | 端到端演示，自带断言 |

用例：**172**
 是生成「22 个仓 / 3012 个用例 / 1038 个导出」那张表的真实配置。
注意它写的是 `"root": "../.."` —— `root` 是相对**配置文件所在目录**解析的，
这个文件在 `examples/` 下，所以两级 `..` 才回到工作区根。它假设这些仓是兄弟目录。
（它原来在仓库根、写的是 `..`；挪进 `examples/` 之后没改，22 个仓全部 PF070。
现在 `test/config.test.mjs` 有一条守着「`root` 必须解析到本仓父目录」，挪文件会立刻红。）


当前公开导出 **46** 个（由 `src/index.mjs` 数出，`npm run sync` 会核对这个数字）。

### 本项目的质量门（自己也要被证明）

| 脚本 | 检查什么 | 判据 |
| --- | --- | --- |
| `check-rules-sync.mjs` | 规则表 ⇔ `explain` 逐字节一致；每条规则在 `src/` 里都有产生点；用例数问运行器；导出数问模块；退出码表 ⇔ `EXIT_CODES` | 全部一致才 0 |
| `check-readme-commands.mjs` | README 里每个以 `$ ` 开头的命令都真跑一遍 | **未捕获异常**，不是退出码（很多命令正常就以非零结束） |
| `mutate.mjs` | 往副本里注入变异，看测试能不能抓住 | 先断言基线全绿，否则每个变异都会被算「抓住」 |

「用例数问运行器」这条有实际原因：正则数 `test(` 数不到 `for` 循环里生成的用例。前一个项目（shardproof）在这里少算了 4 个，README 写 87、实际 91，而脚本报「一致」。

---

## 十一、License

MIT
