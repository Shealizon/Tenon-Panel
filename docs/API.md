# Tenon Panel 命令与本机 HTTP API

适用于 `tenon-panel 0.23.1` 与 `tenon-lean 0.23.1`。调用证明工具、托管任务和验收命令可查[核心 CLI](https://github.com/Shealizon/Tenon/blob/main/docs/CLI.md) 与 [Python API](https://github.com/Shealizon/Tenon/blob/main/docs/API.md)。本文介绍如何让智能体打开指定运行、读取证明图和回放、调用面板操作。

[启动](#启动) · [工作区进程](#工作区面板进程) · [读取运行](#读取运行) · [回放](#回放) · [写入与控制](#写入与控制) · [Pilot](#pilot) · [项目报告与导出](#项目报告与导出) · [公理审计](#公理审计与交付说明) · [配置与示例](#首次配置与示例) · [永久删除](#永久删除) · [错误处理](#错误处理)

## 客户端边界

Tenon 负责工作区、所有 Agent（含主页 Pilot 和 Curator）、项目权限与恢复、文献、预设、Lean 库、核验、报告和导出。Panel 提供本机 HTTP、权限开关、浏览器交互、图形布局、显示翻译和系统文件选择。其他客户端可在同一 `TENON_HOME` 使用 [Workspace](https://github.com/Shealizon/Tenon/blob/main/docs/API.md) 或 [CLI](https://github.com/Shealizon/Tenon/blob/main/docs/CLI.md)，无需启动面板。

- `POST /api/projects` 和 Pilot 委托确认将启动意图交给核心。收到项目 ID 后跟踪快照。切换页面或重新连接时不要补发 resume。准备、对话、预设核验和批量入库可跨客户端继续。
- 目标的稳定键用于 API 引用。完整快照中的 `display_id` 用于阅读与搜索，`proof_status` 表示当前证明记录。活动状态、历史回放和图形高亮不授予验收资格。交付仍须检查 `delivery.accepted`、`integrity` 与导出时的源码摘要。

## 启动

[安装面板](Install.zh-CN.md)后，直接运行 `tenon`、`tenon-panel` 或 `python -m tenon_panel` 会打开交互工作区。自动化脚本可用 `tenon desktop --detach --no-browser --json` 获取地址，再用[工作区进程命令](#工作区面板进程)查询和关闭服务。

### 只读查看与指定权限

运行 `tenon monitor` 默认只读。`tenon-panel --detach --json` 与 `tenon monitor --detach --json` 等效。以下参数表适用于 `tenon monitor`。

1. 用 `tenon list --json` 查找运行。优先使用用户指明的运行 ID，或当前任务的 `tenon start --json` 输出中的 `id`。
2. 只需查看进度时，使用只读服务。要调整预算或操作项目，可按需加 `--edit-budget` 或 `--interactive`。
3. 读取启动结果的 `url` 并交给用户。证明调度由核心管理，开关面板不会暂停或恢复证明。

```sh
tenon-panel --help
tenon-panel --detach --json
```

```json
{"url":"http://127.0.0.1:49152/","pid":12345}
```

端口和进程号为示例。指定 `--run` 时，`url` 还包含 `?run=…`。构造接口地址时取 URL 的协议、主机与端口，去掉路径和查询串。

| 参数 | 行为 |
| --- | --- |
| `--home DIR` | 与核心使用同一个运行数据目录，省略时沿用 `TENON_HOME` 或核心默认目录 |
| `--run ID` | 直接打开指定运行。省略后可从项目列表选择 |
| `--port N` | 监听 `127.0.0.1`，默认 `0` 选择空闲端口 |
| `--open` | 用默认浏览器打开返回的地址 |
| `--detach` | 后台运行并让启动命令退出，`pid` 指向面板服务进程 |
| `--json` | 将启动信息写成一行 JSON。前台运行时读取第一行即可，等待整个进程退出会阻塞 |
| `--edit-budget` | 只读功能加预算修改 |
| `--interactive` | 新建项目、Pilot、模型设置、运行控制、报告和导出，包含预算修改 |

## 读取运行

桌面版等待 Core 时，`/api/capabilities`、`/api/runs` 和项目读取接口会返回 503 和 `setup_pending`。保留当前项目及草稿，等待服务恢复。只有项目详情接口的 404 带有 `project_not_found` 时才显示项目不存在。上述接口的 200、304 响应通过 `X-Tenon-Build` 标明界面构建。构建改变时可提示用户刷新，未保存的编辑和本地附件须先处理。

以下 Python 示例使用标准库，在独立目录创建暂停的基础 Lean 示例，启动只读面板，输出可访问的链接和运行状态。需已安装 Lean、Lake、核心与面板。示例保留运行目录和面板供浏览，不请求模型。

```python
import json
import subprocess
import tempfile
from urllib.parse import quote, urlsplit
from urllib.request import urlopen


def command(*args):
    return json.loads(subprocess.check_output([*args, "--json"], text=True))


home = tempfile.mkdtemp(prefix="tenon-demo-")
run_id = command(
    "tenon",
    "start",
    "--home",
    home,
    "--system-env",
    "basic",
    "--paused",
    "--problem",
    "证明任意自然数 n 满足 n + 0 = n。",
)["id"]
panel = command("tenon-panel", "--home", home, "--run", run_id, "--detach")
url = urlsplit(panel["url"])
origin = f"{url.scheme}://{url.netloc}"
run_path = "/api/runs/" + quote(run_id, safe="")


def get(path):
    with urlopen(origin + path, timeout=15) as response:
        return json.load(response)


snapshot = get(run_path)
print(panel["url"], panel["pid"], snapshot["state"], snapshot["event_count"])
```

处理已有运行时跳过 `tenon start`，沿用该运行的 `home` 与 `run_id`。HTTP 读取支持 `GET` 和 `HEAD`。缓存每个 URL 的 `ETag`，下次请求带上 `If-None-Match`，收到 `304` 时复用原响应。

下表中 `{id}` 是运行 ID，`{goal}` 是命题在 `goals` 中的键，`{block}` 是声明索引的 24 位十六进制 ID。路径段分别做 URL 编码。界面显示的 `T01`、`L04` 等编号用于阅读和搜索。

| GET 路径 | 响应及用途 |
| --- | --- |
| `/api/capabilities` | `interactive`、`connections`。交互模式另有 `workspace`、`choices`、`max_agents_limit` |
| `/api/runs` | 按创建时间倒序排列的数组，每项含 `id`、`goal`、`statement`、`state`、`created`、`updated` 等 |
| `/api/runs/{id}` | 运行快照，含题面、范围、目标、角色、任务、事件、预算和交付 |
| `/api/runs/{id}/events/{before}` | 严格早于正整数 `before` 的一页 `events`，以及本页 `declarations` 映射 |
| `/api/runs/{id}/library` | `blocks` 声明索引、`truncated` 截断标志和 `limits` 说明。沿 `refs[].id` 追踪引用 |
| `/api/runs/{id}/library/{block}` | 单个声明详情，含可用源码和状态。读取前先检查是签名、草稿、条件证明、节点核验还是已验收 |
| `/api/runs/{id}/library/goal/{goal}` | 当前登记文件中的 `name`、`file`、`code`，用于定位目标实现 |
| `/api/runs/{id}/definitions/{goal}` | 从目标声明可达的命名定义，返回 `roots` 和 `nodes` |
| `/api/runs/{id}/proof/{goal}` | 已完成且通过整体验收的运行中，与最终核验记录相符的 Lean 文件，返回 `file` 与整份 `code` |
| `/api/runs/{id}/owner` | 交互模式下，本机所有者可查看受委托的 LLM Owner 的 `status`、消息 `ids`、回复预览 `text` 和 `last_reply` |

### 如何解释快照

- **任务范围。** `input` 是题面，`scope.items` 是已确定的交付项。确定范围前 `scope` 可以为空。用 `goals[key].children` 追踪直接依赖，反向建立引用索引。统计时按键去重，多个父节点可能共用同一引理。
- **当前进度。** `state` 是运行状态，`progress.ready` 和 `progress.blocked` 给出可推进与受阻的目标。`agents` 列出角色，`jobs` 记录任务，`decisions` 中 `state == "pending"` 的条目等待决策。`budget.hit` 和 `budget.reason` 可解释用量限制。计量不可用时 `budget` 可以为空。
- **最终验收。** 需要报告「整体验收通过」时，检查 `state == "completed"`、`integrity == null` 和 `delivery.accepted == true`，再按 `delivery.items` 对照目标。`all_answered` 可包含反驳。`integrity` 为 `missing` 或 `changed` 时分别表示记录不完整或工程已变化。运行中 `delivery` 可以为空。

## 回放

快照的 `events` 按 ID 升序返回最近至多 2,000 个事件。每个事件含 `id`、`time`、`kind`、`agent` 和 `data`。当 `events_truncated` 为真时，按窗口首条 ID 向前翻页。以下代码接续上一段，固定在取得快照的时刻。

```python
pages = [snapshot["events"]]
before = pages[0][0]["id"] if pages[0] else 1
while before > 1:
    page = get(f"{run_path}/events/{before}")
    events = page["events"]
    if not events or events[-1]["id"] != before - 1:
        raise RuntimeError("历史记录有缺口，请重新读取快照")
    pages.append(events)
    before = events[0]["id"]

timeline = [event for page in reversed(pages) for event in page]
if len(timeline) != snapshot["event_count"] or any(event["id"] != i for i, event in enumerate(timeline, 1)):
    raise RuntimeError("事件总数或顺序不一致")
print(len(timeline))
```

- 实时跟踪可请求 `/api/runs/{id}?after={last_id}`。服务可能返回与已读记录重叠的 64 条尾部事件，也可能返回常规窗口。按事件 ID 去重，出现缺口时回到分页读取。
- 重建历史视图时，把各页 `declarations` 中最早的登记事件合入相应目标的 `declared_event`。`task_prefix` 用于补齐尾部窗口里的活跃任务，合并完整时间线后无需再追加。
- 直接打开面板的历史视图更简单。使用 `/?run={id}&event={event_id}&scene=tree&panel=node&node={goal}`，事件和命题取自同一运行。`view=map` 展示 DAG，`view=outline` 展示证明树。`focus={goal}&down=1&up=1` 聚焦一层依赖和一层调用方。回放重建当时的状态，源码查询读取当前工程。

## 写入与控制

面板网页通过同源 `POST` 操作本机服务。浏览器从面板自身发起请求，`Origin` 必须与服务地址完全一致。通常提交 UTF-8 JSON 对象，`Content-Type` 为 `application/json`。运行中的证明工具也可通过[核心 API](https://github.com/Shealizon/Tenon/blob/main/docs/API.md) 调用。

启动模式决定接口是否开放，项目权限与当前状态决定具体操作。读取最新快照中的 `manageable`、`actions`、`budget_editable`、`models.editable`。仅在用户要求的范围内执行会调用模型、改变预算或控制运行的操作。

### 从本机程序读取交互报告

接续前面的 Python 示例，读取项目摘要需要交互模式。用户选择打开交互面板后，在前面的启动命令里加入 `--interactive` 并用新服务的 `origin`。调用方使用本机服务实际公布的同源地址。下面只查询运行报告。

```python
from urllib.request import Request


def post_json(path, body):
    request = Request(
        origin + path,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "Origin": origin},
    )
    with urlopen(request, timeout=30) as response:
        return json.load(response)


if get("/api/capabilities")["interactive"] and snapshot.get("manageable"):
    report = post_json("/api/projects/summary", {"id": run_id})
    print(report["state"], report["accepted"], report["can_export"])
```

导出文件时用 `response.read()` 读取二进制数据。若服务返回 HTTP 错误，`urlopen` 抛出 `urllib.error.HTTPError`，可从 `code` 取得状态码，用 `read()` 读取响应体。

### 准备项目

交互模式的 `POST /api/projects` 会创建一个独立的暂停项目，返回 `{"id":"…"}`。下面是一个请求体示例。

```json
{
  "problem": "证明任意自然数 n 满足 n + 0 = n。",
  "system_env": "basic",
  "strategy": "auto",
  "mode": "economy",
  "max_agents": 2,
  "lean_slots": 0,
  "request_id": "demo-lean-add-zero-01"
}
```

每次新提交使用新的 `request_id`，由 16 至 80 个英文字母、数字、下划线或连字符组成。若请求超时，原样重发相同编号和内容会返回已有项目。更改内容后换新编号。补传同一份 PDF 导致本地凭据变化时，Core 核对新旧原件与提取文本，再比对整个请求。

- `system_env` 可选 `basic` 或 `mathlib`。使用现有 Lake 工程 `environment`、预设 `preset` 或复用已有运行 `reuse` 时，省略 `system_env`。
- `strategy` 可选 `auto`、`solo`、`grouped`、`hierarchical`。`mode` 可选 `economy`（合并相关任务）或 `fast`（优先并行与备选路线）。
- 文本附件放在 `files` 数组中，每项如 `{"name":"paper.tex","content":"…"}`。支持 TeX、Lean、Markdown 与纯文本，至多 8 个文件，单个不超过 10 MiB，合计不超过 20 MiB。PDF 原件由 `/api/documents` 或 `/api/references/pdf` 接收，使用 `application/pdf`，上限 32 MiB。解析响应中的 `rawDigest` 为 PDF 原件的 SHA-256，模板响应的 `rawDigests` 按文件名索引可核对的原件。两者仅用于比对版本，不替代上传凭据。

### 选用项目资料

- 自动解析 TeX 时，`upload` 与 `stage` 的 `file.bibfiles` 可携带同批书目的 `name`、`text` 和可选的 `keys`。Core 按原件声明与实际引用键在本地关联。上传结果的 `existing` 和 `newFile` 分别标明是否复用资料、是否新增原件。书目结果单独看 `bibfiles`。联网识别仅在用户主动选择时发起。
- 书目有冲突或需改选时，`bibpreview` 接收资料 `id`、原件 `digest`、`name`、`text` 和可选的 `keys`。按 `changes` 显示差异。补充书目默认只选新增项。仅在当前弹窗内按 `revision` 恢复选择，`linked` 项重新核对匹配。确认后向 `bibfile` 发送同一文件、选择的键与 `revision`。新增和替换分别计入 `added` 和 `updated`。
- `edited` 条目默认保留。只有 `restorable: true` 的人工校正项可恢复，须将用户明确选中的键同时加入 `keys` 和 `restore_keys`。来源不同或标识不唯一时保持保护。详情的 `annotations` 按时间展示校正、替换、恢复来源与补录，空的 `bibliography` 记录表示清空补录。
- 文献详情的 `matchedSources` 提供已匹配资料的题名和文件概要。项目内的 `list` 可带 `match_source` 和 `match_key` 请求同稿另一格式的已确认候选。可选的 `suggestion` 仅供排序，须由用户选择并通过 `match` 确认。
- 支持 `bibliographyReview` 的资料在修改 `fields.bibliography` 时随 `annotate` 提交 `review:true`，空字符串清空补录。若返回 `review`，所有字段均未写入。再次提交时带上 `revision` 和 `corrections` 数组，只列出用户选择校正的可编辑项 `token`，其余新增行保持独立。修改过期需重新核对。
- 附件用量按 UTF-8 文本统计，包含 PDF 提取文本。原件大小单独限制。显示名称保留本次选定的别名及 PDF 后缀，传输和校对仍使用内部名称。
- 新建项目时，向 `/api/references` 请求全局库 `list` 和 `attachment`，均传 `intake: true`。在 `files` 之外可提交 `reference_sources`，以实际附件名为键，值为来源条目的 `id` 和附件响应的 `review`。仅完整且版本一致的来源可保留校对信息，仅重建本次一同选入的匹配。省略该字段时只导入文件。
- 跨项目添加前，`list` 传 `editions: true` 可比较原件版本。复制结果中的 `existing: true` 表示已存在，保留本地标注。
- 编辑文献时，`annotate` 可同时提交 `fields` 和 `expected_fields`。后者只含本次修改的覆盖型字段，值取自编辑前的详情，作者保留数组。追加注释 `note` 和补充正文 `text` 不参与比较。若返回 `conflict: true`，本次修改均未写入，`current` 包含冲突字段的最新值。用户确认后以这些值为基准再提交。
- 在项目内编辑一条书目时，`match` 以 `match_key` 定位提取条目，以 `entry` 定位手填条目。提交 `target` 时用 `expected_target` 携带打开编辑器时的匹配，空串表示无匹配。若返回 `conflict: true`，服务端未覆盖该条目。显示最新的 `current` 并等待用户确认后再提交。

### 调整预算、模型与调度

| POST 路径 | 请求字段 | 约束 |
| --- | --- | --- |
| `/api/runs/{id}/budget` | `version` 取 `budget.version`，`changes` 如 `{"max_responses":20}` | 需要 `budget_editable`，成功返回新预算快照 |
| `/api/runs/{id}/mode` | `version` 取 `mode_version`，`changes` 如 `{"mode":"fast"}` | 交互模式，返回 `mode` 和 `version` |
| `/api/runs/{id}/models` | `version` 取 `models.version`，`changes` 以 `default` 或 `models.roles` 中的角色为键，值取 `models.choices` 或 `null` 恢复继承 | 可另传按相同键设置的 `efforts`，成功返回角色模型配置 |
| `/api/projects/update` | `{"id":"…","changes":{"lean_slots":2}}` | 每次只改一个字段。支持 `max_agents`、`lean_slots`、`verify_timeout`、`title`、`favorite`、`archived` |

`max_agents` 为 1 到项目的 `max_agents_limit`，`lean_slots` 为 0 到 8，0 代表自动。预算中 `max_turns` 限模型请求次数，`max_responses` 限响应轮数，`max_tokens` 限 Token，`max_api_cents` 限自动派工的 API 预估费用（人民币分），`min_remaining_percent` 指订阅保留比例（1 到 100）。预算值为正整数，除 `max_turns` 外可用 `null` 取消对应限制。

### 控制运行

`POST /api/runs/{id}/action` 的 `action` 从最新 `actions` 中选择，带上本次读取的 `expected_state`。例如运行中请求在当前步骤结束后暂停。

```json
{"action":"drain","expected_state":"running"}
```

- `pause` 请求暂停，`drain` 等当前步骤完成后暂停，`resume` 继续，`stop` 终止。仅在 `actions` 含 `recheck` 时可本地重验已有成果、可恢复的候选或修订后的复用要求，全程不调用模型。收到 `{"ok":true}` 后重新读取状态，等待实际转换完成。
- `approve`、`reject` 必须附上待决项的整数 `number`，取 `decisions[].id`，可加 `note`。先把原问题及选项交给用户确认。
- `chat` 用 `message` 向受委托的 LLM Owner 发送消息。`queued:true` 表示已入队，可通过 `/owner` 跟踪。该调用可能消耗模型额度。

## Pilot

`POST /api/pilot` 使用 `action` 区分操作。`run` 指向运行，首页对话使用空字符串。下面的 `search` 请求只查询当前项目。

```json
{"action":"search","run":"<运行 ID>","scope":"project","query":"交换律","offset":0}
```

返回 `results` 和 `total`，每次最多 24 项。其他搜索范围有 `projects`、`presets`、`mathlib`。

对话使用 `list` 获取线程，`send` 发送 `message`，续聊时附上 `thread`。同一消息重试沿用 `request_id`。以返回的 `thread.id` 请求 `read`。若响应有 `stream` 与 `offset`，下一次读取原样回传两者。收到 `delta` 时追加到预览，收到完整视图时替换当前视图。以 `status`、`messages` 和 `error` 判断结果。

`list` 仅返回已有消息的线程，以及当前工作区、账号和项目对应的空白对话 `draft_scope`。面板据此在历史列表中显示本标签页的未发送草稿。切换草稿不会创建线程或调用模型。刷新后可重新加载文献库附件，本地文件和图片需要重选。

发送前可向 `read` 传入 `thread` 和 `scope_only: true`，仅获取目标对话的 `draft_scope`。若与原草稿不符，面板保留原稿并停止发送。服务端在处理 `send` 时再次校验该值。

项目草案、预算调整和调度修改会涉及确认步骤。让用户核对面板中的提案及影响范围，按界面流程确认。以项目快照和操作回执判断结果。模型连接由 `/api/connections` 管理，密钥在本机设置中录入。预设、文献和委托修订分别使用 `/api/presets`、`/api/references`、`/api/revisions`。

## 项目报告与导出

交互式项目列表的 `copy_source` 表示副本的直接来源编号，可在当前工作区按完整编号或尾号查找同源项目。只读列表不提供此字段。同区可直接创建项目副本。跨工作区使用项目包，入口取决于服务端的 `transfer` 能力。

摘要中的 `calls`、`tokens` 和角色用量来自明细，`charged_calls` 与 `cumulative_tokens` 来自累计计量。修订后 `usage_scope=revision` 表示本版明细，`recorded` 表示仅能统计留存记录。`meter_incomplete` 为真时累计 Token 只代表已知下限。`issues` 按本版历史受阻事件计数，当前未证明数见 `pending`。

交互模式下，下列 `POST` 接口按项目所有者权限工作。

| 路径 | 请求体 | 用途 |
| --- | --- | --- |
| `/api/projects/doctor` | `{"id":"…"}` | 返回 `issues` 和 `warnings`，检查记录与工程结构，不启动 Lean |
| `/api/projects/summary` | `{"id":"…"}` | 返回运行指标、`can_export` 与 `export_error` |
| `/api/projects/export` | `{"id":"…","kind":"project"}` | 成功时返回二进制附件，文件名取 `Content-Disposition` |

### 项目包

1. `POST /api/projects/transfer` 传 `{"id":"…"}` 查询可分享的 `parts`。只允许交互式工作区的项目所有者操作。运行中请先暂停。
2. `POST /api/projects/export` 传 `{"id":"…","kind":"copy"}` 导出完整备份，返回 `.tenon` 文件和 `X-Tenon-SHA256`。加入 `"parts":["request","lean"]` 等非空选择可生成 `.share.tenon` 只读包。可选值为 `request` 委托、`lean` 源码、`results` 交付摘要、`references` 参考资料与论文附件、`chat` 对话文本、`log` 事件时间线。无法选择空内容。
3. `POST /api/projects/transfer` 以 `application/octet-stream` 发送文件，提供 `Content-Length`。本机没有该导出回执时，需通过独立可信渠道取得完整摘要，用 `X-Tenon-SHA256` 提交。摘要只核对内容一致性，请核实发送者。
4. 打开 `.share.tenon` 或 `.share.zip` 时传 `X-Tenon-Read-Only: 1`，完整备份会被拒绝。文件类型不明时同时传 `X-Tenon-Inspect: 1`，核对来源、格式和目录。完整备份预检可返回原项目名 `source_title`，缺失时界面使用文件名。两种操作都不会创建项目。
5. 同一地址以 JSON 提交 `{"job":"…"}` 查询进度。`running=false` 时，检查 `error`、`shared`、`confirm` 或新项目 `id`。只读清单的 `entries` 只含校验通过的相对文件名。`versions` 仅为重名资料提供字节数，提取文本含连续页标时附页数，同大小时附展示用短标识。分享包可原样另存为 ZIP，无法恢复运行。
6. 完整备份检查返回 `confirm=true` 后，提交 `{"job":"…","confirm":true,"title":"…","collection":"…"}` 确认导入，名称和项目集可省略。确认时使用原备份重新核对项目名，无需回传 `source_title`。提交 `{"job":"…","confirm":false}` 取消。临时文件在取消、被下一次上传替换或等待 10 分钟后释放。确认后用返回的任务编号查询进度，响应丢失时仍可用原编号查询。重复确认只返回同一次导入的状态。`transcript=true` 表示项目文件夹中含 `project-chat.txt`。

旧客户端直接导入时不传以上两个检查头，可用 `X-Tenon-Title`（百分号编码）和 `X-Tenon-Collection` 指定名称和项目集。

完整备份保留运行日志、计量、证明材料、附件和项目对话文本，可能包含私人信息。导入不会启动模型、复用活动会话或编译 Lean。旧版 v1 项目包仍可导入。每份文件上限 2 GiB，展开后上限 8 GiB，含清单最多 32,768 个文件。

**比较运行。** 分别请求两个项目的摘要，核对 `question_key`、`environment_key` 与 `partial`。`active_s` 是运行时长，`elapsed_s` 为总跨度。`model_s`、`lean_s`、`lean_wait_s` 和 `verify_s` 是累计量，并发任务的时间可重叠。`targets` 统计委托项，`proved` 等统计当前依赖图中的命题，共享节点只计一次。

**选择导出内容。** `report` 提供 Markdown 与 JSON 压缩包，`tex` 和 `pdf` 提供单文件报告。`can_export` 为真时还可选 `project`（Lean 工程）、`bundle`（工程与 Markdown、JSON 报告）或 `full`（工程与排版报告）。`tex`、`pdf`、`full` 均可追加 `-stats` 包含运行统计。

### 公理审计与交付说明

导入副本缺少本地构建目录时，复核会对照已验收快照、Lean 版本和锁文件，匹配本机预设。依赖不匹配时返回 `unavailable=mathlib`，可从面板检查环境。复核在隔离目录中进行，不执行导入工程的 Lake 脚本，不改写验收记录。

当 `GET /api/capabilities` 返回 `deliveryTools: true` 时，交互面板支持以下请求。项目运行状态、Lean 核验和 Owner 的交付说明分别展示。说明生成失败不改变核验结论。

| 路径 | 请求体 | 用途 |
| --- | --- | --- |
| `POST /api/projects/delivery` | `{"id":"运行ID","action":"axioms"}` | 只读核对交付清单与同一版工程的 Lean 验证记录，返回可导出的 JSON 报告 |
| `POST /api/projects/delivery` | `{"id":"运行ID","action":"axioms","goal":"目标键","axiom":"Classical.choice","fingerprint":"交付指纹"}` | 按需读取目标至该公理的一条最短直接引用路径。目标和公理必须来自匹配的审计报告 |
| `POST /api/projects/delivery` | `{"id":"运行ID","action":"axiom-status","goal":"目标键","fingerprint":"交付指纹"}` | 当报告含 `path_progress: true` 时，可查询同一进程内的复核阶段、模块与累计秒数。省略 `goal` 只查询本项目这份交付的手动复核。当前无复核时 `progress` 为 `null` |
| `POST /api/projects/delivery` | `{"id":"运行ID","action":"axiom-cancel","goal":"目标键","fingerprint":"交付指纹","check":"本次复核标识"}` | 仅中止 `progress.check` 对应的手动复核，同目标各公理共用。过期标识无法取消后续复核。关闭窗口不取消 |
| `POST /api/projects/delivery` | `{"id":"运行ID","action":"note","fingerprint":"交付指纹"}` | 单独请求 Owner 生成缺失的交付说明，成功返回 `{"ok":true}` |

**读审计报告。** `method` 为 `Lean.collectAxioms`，来源是上次 Lean 核验收集的传递依赖。核对 `checked` 和 `total`，只有存在匹配记录的条目才计入已检查数。`flagged` 统计含自定义公理或占位证明的条目。逐项读取 `items[].standard`、`custom`、`sorry` 与 `paths`。路径末步可能经过间接引用。反证项读取否定命题的证明。对话助手可以只读查询这份报告。

**路径追踪。** 选择审计报告中的公理后，核心在本机受支持的隔离环境中读取 Lean 内核引用。`path` 中每项包含 `decl`、`module`、`source` 和 `via`。界面导出的 JSON 附带本次已展开的路径。查询失败不改变验收结果。

路径来自本地记录时，`reused` 为真，`traced_at` 是上次路径提取时间，与证明验收时间分开。路径请求返回 `unavailable: "cache"` 时，可用 `cache_reason`、`module_count`、`last_seconds` 分别显示记录失效原因、编译模块数和上次耗时。用户选择「本地复核」后，在原路径请求中加入 `rebuild: true`，仅重编译所选目标的依赖。重复打开会接续同一目标的检查。复核不调用模型，不写入工程。

**重新生成说明。** 仅在用户确认后，对由模型担任 Owner、已完成或受阻且没有说明的项目使用 `note`。从最新 `GET /api/runs/{id}` 的 `delivery.fingerprint` 读取指纹。该调用使用项目模型预算和新的 Owner 上下文，保留原有证明与 Lean 核验记录。

## 错误处理

| HTTP 状态 | 调用方处理 |
| --- | --- |
| `304` | 复用相同 URL 的缓存，无响应体 |
| `400`、`413`、`415` | 读取 `error`，检查字段类型、内容长度和媒体类型 |
| `403` | 核对本机地址、同源请求和项目权限 |
| `404`、`501` | 核对 ID、资源状态和面板模式。只读服务收到 POST 时可返回 `501` 和 HTML |
| `409` | 项目正在处理操作、运行状态或版本已变化。重新读取，比较用户意图和新状态后再决定是否提交 |
| `503`、超时 | 读取可短暂退避后重试。写操作先复查状态和回执，避免重复创建、重复启动或重复发送消息 |

默认只向用户返回所需字段。交互快照可能含对话和题面，项目摘要包含本机目录，导出文件包含数学内容。

实现入口见 [HTTP 路由](../tenon_panel/server.py)、[快照与历史](https://github.com/Shealizon/Tenon/blob/main/tenon_runtime/monitor_data.py)、[操作校验](https://github.com/Shealizon/Tenon/blob/main/tenon_runtime/project_actions.py) 和 [Pilot 对话](https://github.com/Shealizon/Tenon/blob/main/tenon_runtime/pilot.py)。

## 首次配置与示例

运行 `tenon-desktop --no-browser`，从标准输出读取本机 URL。`/?setup=1` 打开配置，`/?examples=1&lang=zh-CN` 打开导入界面或已有的示例项目集。首页根据本地项目列表生成最多四条建议。普通问题通过 `POST /api/pilot` 的 `send` 发送。「帮我形式化这篇论文…」只填入草稿。「最近项目」直接打开工作区。写请求使用当前服务的同源地址，密钥由用户在本机填写。

面板向本机 API 发送 `X-Tenon-Language`，取值为 `en` 或 `zh-CN`。通过 `POST /api/projects` 或 `POST /api/pilot` 的 `confirm_draft` 创建项目时会保存语言。`GET /api/runs` 和 `GET /api/runs/{id}` 的 `language` 字段表示保存的语言。早期项目可能没有此字段。切换界面语言不改写已有项目。

`POST /api/connections` 的 `action=list` 返回当前工作区的 `codex_login`，取值为 `managed`（Tenon 已登录）或 `signed-out`（未登录）。使用 `codex_login`、`codex_status`、`codex_cancel` 完成或取消授权。使用 `codex_logout` 退出登录并保留历史记录。以上操作仅涉及 Tenon 工作区的独立登录。

桌面版首次配置先检查 `GET /api/capabilities` 的 `needsSetup`。完成环境验证、登录和偏好保存后再提交模型任务。未完成配置时，发送消息、启动证明等操作返回 HTTP 409。

| 接口 | 操作 |
| --- | --- |
| `POST /api/setup` | `action=state` 查看环境。`check` 重检，`install` 的 `keys` 为 `core`、`elan`、`lean`、`codex`、`mathlib` 的子集。轮询 `state` 的 `busy`、`current`、`rows`、`verified`。支持 `pause`、`resume`、`stop`、`verify`。 |
| `POST /api/setup` | `action=accounts` 返回可用模型。以当前连接的 `preferred` 作为推荐值，保留用户手选项。`action=save` 需要 `model`、`effort`、`prefs` 和当前的 `version`。保存配置不导入示例。 |
| `POST /api/setup` | 已配置且 `hostResources=true` 的 macOS 交互面板可用 `action=host_resources` 读取本机共享额度。`lean` 和 `model` 是设置值，`lean_limit` 和 `model_limit` 是当前准入上限。`active`、`waiting` 和 `reason` 分别表示运行数、排队数和限流原因。 |
| `POST /api/setup` | `action=save_host_resources` 的 `settings` 只含 `lean`（0 为自动，手动 1–8）、`model`（1 至 `model_max`，此版为 16，旧接口无此字段时为 8）和上次读取的 `revision`。版本冲突后重新读取并核对。该设置独立于各项目的上限。 |
| `POST /api/setup` | 配置完成后，`action=workspace_location` 返回本机路径 `path`。`action=save_preferences` 接收 `prefs`，包含 `preset`、`max_agents`、`lean_slots`、`max_turns`，仅改变新委托的运行偏好。 |
| `POST /api/setup` | 已配置的交互桌面在 `state.maintenance=true` 时支持 `{"action":"components"}`，按需返回各组件的 `source/version/path/bytes` 和可清理缓存的 `count/bytes/token`。用户确认后提交 `{"action":"cleanup","token":"…"}`，只接受服务端刚核对过的清单，不接收文件路径。遇到 `busy` 等待占用结束，遇到 `stale` 刷新后重新确认。 |
| `POST /api/examples` | `list` 返回的 `progress` 在旧版后台导入尚未完成时包含 `status`、`done`、`total` 和 `current`。若为 `failed`，使用 `action=retry` 继续。 |
| `POST /api/examples` | `{"action":"list","lang":"zh-CN"}` 列出可用示例。读取 `group` 和 `items[].key`、`title`、`installed`。 |
| `POST /api/examples` | `{"action":"import","key":"add","lang":"zh-CN"}` 导入一项，返回更新后的列表。批量导入时按顺序逐项提交。 |
| `POST /api/collections` | 支持读取、编辑、移动、撤销。见[项目集接口](Collections.zh-CN.md)。 |

导入时明确传入 `lang`，省略时默认为 `en`。`add`、`prime`、`even`、`sqrt` 和 `route` 使用本机 Lean 构建。导入不请求模型。

示例项目集有效时，重复导入同一示例保留原项目。项目集改名或解散后，在「设置 → 通用 → 示例项目」中重新导入会创建新副本。从 `GET /api/runs` 读取运行 ID，通过 `POST /api/collections` 的 `{"action":"list"}` 查询 `members` 和 `groups`。

### 首页 Pilot 的项目查询

以下为 Pilot 内部只读工具。客户端通过 `POST /api/pilot` 发出提问，在回复的 `card.project_sources` 中读取来源，按 `run`、`kind` 和 `key` 定位项目及记录。主页正文中的 `[[project:RUN_ID:claim:KEY]]` 仅在该消息的 `claim_refs` 包含对应项目与命题时可跳转。旧标记 `[[claim:KEY]]` 须匹配 `legacy=true` 的记录。

- `inspect_project(run,section,key,query,start)` 读取进展、受阻节点、验收、公理、依赖、Lean 声明、活动和文献。读取历史对话需要在当前请求中明确指定项目和对话意图。
- `find_verified(query,run)` 检索有核验依据的候选引理，复用前仍需比对声明和假设。
- `project_trends(weeks)` 按本机自然周汇总最近 1 至 12 周的进展和用量，周一起算。遇到 `partial`、`skipped` 或 `truncated` 时说明数据覆盖范围。

跨项目引理检索和周统计默认排除归档项目与示例。明确提供 `[项目ID]` 可将相应的未归档示例纳入查询。

### 永久删除

向 `POST /api/purge` 发送 `{"action":"preview","kind":"project","id":"运行ID"}`，先展示 `items` 和 `skipped`。归档对话改用 `kind=chat`，并附 `run` 字段，首页取空字符串。清空归档时删除 `id` 字段并设置 `allArchived=true`。用户明确确认后再提交 `{"action":"confirm","token":"预览返回的令牌"}`，取消使用 `action=cancel`。令牌单次使用，有效期五分钟。范围或状态变更时应重新预览。

批量删除所选项目时，使用 `{"action":"preview","kind":"project","ids":["运行ID1","运行ID2"]}`。只提交互不重复的项目 ID。运行中、对话未结束等不符合条件的项目会列在 `skipped` 中。

确认返回的 `projects` 和 `threads` 是已经移出列表的 ID。工程文件与独占附件由后台任务清理。启动时和任务运行期间用 `{"action":"status"}` 查询 `jobs`。每项包含 `id`、`phase`（`checking`、`queued`、`cleaning`、`failed`）、`done`、`total` 和 `unit`（`project`、`chat`、`file`）。`total=0` 表示尚在准备。完成的任务会自动移出列表。失败时用 `{"action":"retry","job":"任务ID"}` 重试已确认的清理操作。应用重启时自动恢复未完成的任务。

## 工作区面板进程

命令 `tenon desktop` 与 `tenon-desktop` 接受相同参数。首次启动建议使用 `--detach --no-browser --json`，读取 `url` 后交给用户打开。若有指定工作区，启动、查询和停止时都传入同一个 `--home`。查询 `--status --json` 不会启动面板。

| 字段 | 含义 |
| --- | --- |
| `running` | 当前工作区有可连接的交互面板 |
| `url`、`pid` | 本机地址和服务进程号，未启动时均为 null |
| `reused` | 请求复用了已有面板 |
| `version` | 正在运行的服务版本，未启动时为本地启动器版本 |

`--stop --json` 请求该工作区的服务退出，不向历史 PID 发送信号。只读与预算面板使用独立服务。`--preview` 使用隔离目录。管理操作只通过当前用户的本机套接字完成，HTTP API 不提供退出接口。
