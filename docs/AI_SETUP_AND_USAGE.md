# BetterGI-MCP：给 AI 看的接入和使用说明

这份文件写给能运行命令的 AI 助手（桌面版或命令行都行）。English version below.

**用户只要把下面这句话发给你的 AI**，把路径换成这个文件夹的位置：

```text
读 <BetterGI-MCP 文件夹>\AI_SETUP_AND_USAGE.md，照着把 bettergi 接进你自己，然后告诉我还要我做什么。
```

## 1. 接入

下面的 `<包>` 是这份文件所在的文件夹，里面有 `BetterGI.exe`。命令都在这个文件夹里运行，不用装 Node，包里自带。

1. 认出你自己是哪个客户端：

   | 客户端 | `--client` | 改的文件 |
   |---|---|---|
   | DeepSeek Harness（DSH） | `dsh` | `~/.dsh/cordis.patch.yml` |
   | OpenAI Codex | `codex` | `~/.codex/config.toml` |
   | Claude Code | `claude-code` | `~/.claude.json` |
   | TRAE | `trae` | `%APPDATA%` 下 `Trae`、`Trae CN`、`Trae SOLO CN` 里的 `User\mcp.json`，装了哪个写哪个（位置未核实） |
   | Claude Desktop、Cursor、Antigravity、Kilo Code、5ire | `claude`、`cursor`、`antigravity`、`kilo`、`5ire` | 见 `BGI_MCP\setup\README.md` |

2. 先看会改什么，再真的写：

   ```text
   BGI_MCP\node\node.exe BGI_MCP\setup\setup.mjs install --client <客户端> --dry-run
   BGI_MCP\node\node.exe BGI_MCP\setup\setup.mjs install --client <客户端>
   ```

   它只加 `bettergi` 这一项，改之前自动备份，别的内容不动。撤销用 `uninstall --client <客户端>`。

   TRAE 接完看不到 bettergi：运行 `BGI_MCP\node\node.exe BGI_MCP\setup\setup.mjs print --client trae`，请用户在 TRAE 的“Settings → MCP → Raw Config”里粘贴打印出来的 JSON。

3. 不在表里的客户端：运行 `BGI_MCP\node\node.exe BGI_MCP\setup\setup.mjs print`，把打印出来的那段加进它的 MCP 配置。
4. 运行 `BGI_MCP\node\node.exe BGI_MCP\setup\setup.mjs check --client <客户端>` 核对，把“有问题”的几项和修法告诉用户。
5. 请用户重启客户端，或新开一个会话。你自己这一次会话里多半还看不到新工具，这是正常的。

## 2. 选参数

加在 `install` 后面。不确定就都不写：每个客户端已有合适的默认值，DSH 是 `--image-mode small`，TRAE 是 `--profile compact`，其他的是全部工具加原图。

| 情况 | 加什么 |
|---|---|
| 客户端限制工具数量（TRAE 最多 40 个，接入时已自动加上） | `--profile compact` |
| 模型比较小，常常选错工具、填错参数 | `--profile mini`，只留 16 个工具 |
| 会话长了报 413、请求太大，或图片太费额度 | `--image-mode small`，图缩小到约三分之一 |
| 模型看不了图、但客户端另有读图工具；或 `small` 还是太大 | `--image-mode file`，图存在 `%TEMP%\bgi-mcp-frames`，结果里只给路径 |
| 完全看不了图 | `--image-mode off`，只适合跑现成脚本 |

DSH 平时把图片上传后只引用编号，图太多时自己收起旧的；上传不成会改为整张附在请求里，所以默认给小图。看不清字再换 `--image-mode inline`，还报 413 就换 `file`。

## 3. 怎么用

- 接好后第一次先调 `bgi_status`：看 BetterGI 和游戏开着没有。没开就请用户打开，不要自己找别的办法启动。
- **只用 bettergi 这几个 MCP 工具操作。** 停脚本用 `bgi_cancel_task`，暂停用 `pause_script`。不要用 `taskkill`、`Stop-Process` 结束 BetterGI 再打开：会抢走游戏的焦点、打断脚本、弹出权限确认，正在写的东西也可能丢。也不要改 `User\config.json`，不要另写脚本模拟鼠标键盘。
- 有现成脚本就用脚本：`find_scripts` 查，`run_script` 或 `gather` 跑，`script_status`（`waitSeconds` 填 50）等结果。
- 脚本在等人时，结果里有 `waitingForUser`：`pause_script` 接手（会附上当前画面），做完那一步，回到游戏主界面，再 `resume_script` 交回。`waitingForUser.key` 有值就填进 `key`。
- 换了会话接着做：先调 `script_status`，按第 4 节做，不要从头跑。
- 结果最前面出现【原地打转】，说明一直没起作用，马上换办法。
- 拿不准能不能问用户，看 `attended`。充值、抽卡、换号、急停后重开，都只能用户自己来。
- 报“环境问题 E01”这类编号：把编号和修法告诉用户。解决不了，请用户双击“反馈问题.cmd”。

## 4. 换了会话，接手停住的脚本

上一个会话断了，脚本不会跟着停：它还在 BetterGI 里跑着，或者停在原地等人。**第一步永远是 `script_status`，不是 `run_script`。** 看结果分三种：

**A. `state` 是 `running`**（脚本还活着，已经接过来了）：

1. 没有 `waitingForUser`，也没有 `paused`：正常在跑，继续用 `script_status`（`waitSeconds` 填 50）等。
2. 有 `waitingForUser` 或 `paused`：调 `pause_script`。上一个会话已经暂停过也照样调，不会出错；它会附上当前画面。
3. 对照画面和 `waitingForUser.messages`，用动作工具把卡住的那一步做完。用 `observe` 确认任务真的往前走了；做不了就不要交回，按 `attended` 问用户。
4. 用 `back` 回到游戏主界面，调 `resume_script`；`waitingForUser.key` 有值就填进 `key`。
5. 再调 `script_status`，确认它往下跑了。返回里还有 `waitingForUser`，说明没交回去，回到第 2 步。

全程不调 `run_script`、`bgi_cancel_task`：前者会被拒绝，后者会把还能接着跑的脚本停掉。

**B. `state` 是 `none`，带 `lastSession`**（脚本已经不在跑了）：

1. 看 `lastSession` 的 `state`、`reason`、`next`。`done` 是已经做完，不用再跑。
2. 先 `observe`，核对任务栏：用户可能自己往前玩过，也可能换了账号。换过账号就不要接着跑。
3. `lastSession.waitingForUser` 有内容，说明它是等人时断的，那一步没做就先做完。
4. 照 `resume` 里的 `tool` 和 `args` 原样调用。剧情脚本会打开自己的断点，从上次那一段接着做；采集只采还差的数量；单条路线没有断点，只能从头走。

**C. `state` 是 `none`，也没有可接的 `lastSession`**：再看一眼 `bgi_status` 的 `task`。`running` 是 true，说明有配置组或用户自己开的脚本在跑，它停着等人时同样用 `pause_script`、`resume_script` 接手和交回；不是 true 就没有可以接的，照平常的来。

---

# BetterGI-MCP: setup and usage for AI agents

This file is for AI assistants that can run commands. **Users: send your AI this line**, with the real folder path:

```text
Read <BetterGI-MCP folder>\AI_SETUP_AND_USAGE.md, connect bettergi to yourself as it says, then tell me what I still need to do.
```

## 1. Connect

Run everything from the folder that holds this file and `BetterGI.exe`. Node is included.

1. Find your client: DeepSeek Harness `dsh`, OpenAI Codex `codex`, Claude Code `claude-code`, TRAE `trae`, Claude Desktop `claude`, Cursor `cursor`, Antigravity `antigravity`, Kilo Code `kilo`, 5ire `5ire`.
2. Preview, then write:

   ```text
   BGI_MCP\node\node.exe BGI_MCP\setup\setup.mjs install --client <client> --dry-run --lang en
   BGI_MCP\node\node.exe BGI_MCP\setup\setup.mjs install --client <client> --lang en
   ```

   It only adds the `bettergi` entry and makes a backup first. Undo with `uninstall --client <client>`.

   For TRAE, files are written only for the editions that are installed (`Trae`, `Trae CN`, `Trae SOLO CN` under `%APPDATA%`; this location is not officially documented). If bettergi doesn't show up, run `setup.mjs print --client trae --lang en` and ask the user to paste the JSON under Settings → MCP → Raw Config.
3. Any other client: run `setup.mjs print` the same way and add the printed block to its MCP config.
4. Run `setup.mjs check --client <client> --lang en` and tell the user about anything marked as a problem.
5. Ask the user to restart the client or open a new session. You probably won't see the new tools in this session.

## 2. Options for `install`

Leave these out unless you need them. Each client already has a suitable default: `--image-mode small` for DSH, `--profile compact` for TRAE, all tools and full-size images for the rest.

| Situation | Add |
|---|---|
| The client limits the number of tools (added automatically for TRAE) | `--profile compact` |
| A small model that picks wrong tools or arguments | `--profile mini` (16 tools) |
| Long sessions fail with 413, or images cost too much | `--image-mode small` (about a third of the size) |
| The model can't take images but the client has an image-reading tool, or `small` is still too big | `--image-mode file` (saved in `%TEMP%\bgi-mcp-frames`, only the path is returned) |
| No way to see images | `--image-mode off` (only good for running existing scripts) |

DSH normally uploads images and only refers to them, and folds away old ones. If an upload fails it puts whole images in the request, so small images are the default. If text is hard to read, use `--image-mode inline`; if you still get 413, use `file`.

## 3. Use

- Call `bgi_status` first. If BetterGI or the game isn't running, ask the user to open it.
- **Only act through the bettergi MCP tools.** Stop with `bgi_cancel_task`, pause with `pause_script`. Never use `taskkill` or `Stop-Process` to restart BetterGI: it steals focus from the game, interrupts scripts and triggers a permission prompt. Don't edit `User\config.json` or simulate input yourself.
- Prefer existing scripts: `find_scripts`, then `run_script` or `gather`, then `script_status` with `waitSeconds` 50. Search with the Simplified Chinese in-game names.
- `waitingForUser` means a script wants something done: `pause_script`, do that step, go back to the main game screen, `resume_script` (pass `waitingForUser.key` as `key` if present).
- Continuing in a new session: call `script_status` first and follow section 4. Don't start over.
- A result that starts with 【原地打转】 means your last steps had no effect. Change your approach.
- Check `attended` before asking the user. Top-ups, wishes, switching accounts and re-enabling after an emergency stop are for the user only.
- For codes like E01 (环境问题 E01), give the user the code and the fix. If that doesn't help, ask them to double-click `Report-Problem.cmd`.

## 4. New session: take over a stopped script

When a session ends, its script does not. It keeps running in BetterGI, or stays where it stopped. **Always start with `script_status`, not `run_script`.**

**A. `state` is `running`** (the script is alive and you now have it):

1. No `waitingForUser` and no `paused`: it is running normally. Keep calling `script_status` with `waitSeconds` 50.
2. `waitingForUser` or `paused` is present: call `pause_script`. This is safe even if the last session already paused it, and it attaches the current screen.
3. Compare the screen with `waitingForUser.messages` and do that step with the action tools. Use `observe` to confirm the quest moved on. If you can't do it, don't hand back; follow `attended`.
4. Use `back` to return to the main game screen, then `resume_script`, passing `waitingForUser.key` as `key` if present.
5. Call `script_status` again to confirm it moved on. If `waitingForUser` is still there, go back to step 2.

Don't call `run_script` or `bgi_cancel_task` here: the first is refused, the second stops a script that could have continued.

**B. `state` is `none` with `lastSession`** (the script is no longer running):

1. Read `state`, `reason` and `next` in `lastSession`. `done` means there is nothing left to do.
2. `observe` and check the quest text. The user may have played on or switched accounts. Don't continue on a different account.
3. If `lastSession.waitingForUser` is present, it stopped while waiting for that step. Do it first if it isn't done.
4. Call `resume.tool` with `resume.args` as given. Story scripts turn on their own breakpoint and continue from the last part; gathering only collects what is left; a single route has no breakpoint and starts over.

**C. `state` is `none` and there is nothing to continue in `lastSession`**: check `task` in `bgi_status`. If `running` is true, a config group or a script the user started is running; if it is waiting, take over and hand back with `pause_script` and `resume_script` the same way. Otherwise work as usual.
