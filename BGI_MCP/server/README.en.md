# BetterGI MCP server 0.9.0 (BetterGI 0.68.0)

[简体中文](README.md) | [繁體中文](README.zh-Hant.md) | **English** | [日本語](README.ja.md)

> It can run existing scripts to gather materials, manage script groups, look at the game screen and control your character. Character control, gathering and script hand-over have been tested on the China server. For the overall design, see [requirements and architecture](../../docs/需求与架构.md) (Chinese).

stdio transport, Node 18.17 or later, no third-party dependencies, no `npm install` needed.

The Simplified Chinese [README.md](README.md) is the original. If this translation and the original disagree, the original is right.

## Tools

| Tool | What it does | What it changes |
|---|---|---|
| `find_scripts` | Lists installed routes and JS scripts, with the characters they need, their script settings, and how many have not respawned yet | Read-only |
| `gather` | Gathers a set amount of one material: counts the inventory, picks routes that have respawned, runs them, counts again, and stops when there is enough. When a lot is missing it runs up to 5 routes in a row before counting | **Controls the character** for minutes to tens of minutes |
| `run_script` | Runs one route, or one JS script with arguments | **Controls the character** |
| `subscribe_routes` | After the user agrees, subscribes to the Local Specialties, Ores, and Ingredients & Alchemy gathering routes for them; categories that already have routes are left alone | Downloads about 70 MB into BetterGI's `User` folder |
| `script_status` | Progress and results of the three tools above and of inventory counting | Read-only |
| `pause_script`, `resume_script` | When a script stops at a puzzle, a cutscene, or gets stuck, freeze it in place so the model takes over / hand it back when done. Can press the key the script is waiting for | **Controls the character** |
| `count_items` | Opens the inventory and counts an item; returns `null` if it can't recognize it | Operates the game UI |
| `observe` | Takes a look at the game screen: overlays a 0–1000 coordinate grid and adds the scene, facing direction, interaction prompt and active character. `region` zooms into part of the screen | Read-only |
| `observe_sequence` | Takes 2–9 frames in a row and joins them into one image, for moving or timed mechanisms | Read-only |
| `look`, `look_at`, `look_around` | Turns the camera by an angle / turns a point on screen to the center / turns a full circle in place and looks in six directions | **Controls the character**, as do the tools below |
| `move`, `jump` | Moves for up to 5 seconds / jumps | Controls the character |
| `interact` | Presses the interact key; warns if no prompt was recognized | Controls the character |
| `elemental_sight` | Turns on Elemental Sight and takes a screenshot in it | Controls the character |
| `switch_character`, `cast`, `attack`, `aim_shot` | Switches character, uses skills, attacks, aims and shoots | Controls the character |
| `use_special` | Presses the scene's special key (T by default) or uses a gadget (Z by default) | Controls the character |
| `click_ui`, `scroll`, `open`, `back` | Clicks the UI, scrolls a list (in the open world, cycles between interaction prompts), opens one of a fixed set of screens, goes back | Operates the game UI |
| `fight` | Uses BetterGI's auto combat on nearby enemies; stops when they are beaten or time runs out, 30 seconds at most | Controls the character |
| `teleport` | Uses BetterGI to teleport to the nearest Statue of The Seven or Waypoint, or to a named region or Domain | Controls the character |
| `drop` | Lets go while climbing | Controls the character |
| `set_time` | Moves the in-game time forward to a given hour; the character stays where it is | Changes the in-game time |
| `act_sequence` | Does 1–12 actions in a row without looking at the screen in between; stops if any step fails | Controls the character |
| `release_all` | Stops actions and releases every key | Stops actions |
| `bgi_status` | Whether BetterGI and Genshin Impact are running, and the current task | Read-only |
| `bgi_list_groups`, `bgi_get_group` | List of script groups and what is in one (script settings are not returned, since they may hold secrets) | Read-only |
| `bgi_log` | The log, filterable by date, level and keyword | Read-only |
| `bgi_screenshot` | Screenshots only the BetterGI or Genshin Impact window. To look at the game, prefer `observe` | Read-only |
| `bgi_start_group` | Starts a script group and waits until the control channel status or the log confirms it | **Controls the game character**; if BetterGI is not running it starts it first, with one UAC prompt |
| `bgi_cancel_task` | Cancels the current task; BetterGI keeps running | Stops the task |
| `bgi_stop` | Stops the task and closes BetterGI, but not the game | Closes BetterGI |

Cancel, stop, and start-while-running all go through this build's BetterGI control channel, with no UAC prompt. When connected to the official build there is no control channel: `observe` doesn't work, tasks can't be canceled, script groups can't be started while it is running, and stopping needs one UAC prompt.

## Connecting

```json
{
  "mcpServers": {
    "bettergi": {
      "command": "node",
      "args": [
        "C:\\path\\to\\BetterGI-MCP\\BGI_MCP\\server\\server.mjs",
        "--bgi-root",
        "C:\\path\\to\\BetterGI-MCP"
      ]
    }
  }
}
```

If you'd rather not write this by hand, use the [setup and check tool](../setup/README.md) (Chinese). It fills in the paths for you.

For Claude Code, put it in `.mcp.json` at the project root (you can copy `.mcp.example.json`). Other clients take it in their own MCP config.

`--bgi-root` is required. The paths above are examples; replace them with your own.

`--lab` is for development only: it connects to and starts BetterGI in isolated mode (see section 4.2 of [requirements and architecture](../../docs/需求与架构.md), Chinese). It has no effect on the official build.

**Quit any other BetterGI before use.** One Windows user can have only one root instance; otherwise the one started later connects to the one started first. `bgi_start_group` refuses outright if it finds another instance running.

## Control channel

- Named pipe `BetterGI.v2.user-<SID>.control`. Only the current Windows user is allowed, and network access is refused. Before each use the process is checked to make sure it is the copy under `--bgi-root`.
- Only nine operations: `status`, `frame`, `act`, `release`, `task.cancel`, `group.run`, `project.run`, `inventory.count`, `shutdown`. `project.run` only runs routes and scripts already installed in the `User` folder. It can't run commands, read or write files, or press arbitrary keys.
- Frame format: 4-byte little-endian length + 1-byte type (1 for JSON) + payload.

## How the official 0.68.0 actually behaves

- It has no HTTP control endpoint from older versions (neither `control_endpoint.json` nor `X-Bgi-Token` exists).
- Running `BetterGI.exe --startGroups <group>` while it is already running forwards the request to the existing instance, but it **only brings up the window and does not run the group**, and it shows a UAC prompt.
- Without the control channel, task status is inferred from the log, using only `任务启动！` (task started) / `任务结束` (task ended). A canceled group does not write "执行结束" (run finished).
- BetterGI's log is not translated with the UI language. It is in Chinese whatever UI language you pick, so log parsing is not affected.

## Confirming a start

After `bgi_start_group` sends the start, it checks every half second:

- If the control channel reports that this group is running a script, the start counts as successful (`evidence` is `控制口状态`, control channel status). Reporting only the group name with no current script doesn't count: BetterGI reports that as soon as it accepts the request, and it may still be launching the game or waiting for the main screen.
- The group's "加载完成" (loaded) line in the log also counts (`evidence` is `日志`, log). A very short group may finish between two checks, so the control channel no longer shows it; the official build has no control channel, so this is all it can rely on.
- "任务启动失败" (task failed to start) is only written to the log; seeing it is reported as an error.
- When this build starts cold, the control channel takes a while to come up; failing to connect during that time is not a failure.

## When the user speaks another language

Tool descriptions and the text returned to the model are in Simplified Chinese, and the model relays them in the user's language. Routes, scripts, materials, place names and Domain names in BetterGI are all in Simplified Chinese, so the server's overall instructions tell the model to first turn names the user gives into the game's official Simplified Chinese names before searching, and if it still finds nothing, to tell the user which Chinese names it used so they can check. The parameter descriptions of `find_scripts`, `gather`, `count_items` and `teleport` also say to use Simplified Chinese.

## Running existing scripts

- Routes and scripts must be subscribed to before they exist. Gathering materials needs "地方特产" (Local Specialties), "矿物" (Ores) and "食材与炼金" (Ingredients & Alchemy) under "地图追踪" (Map Tracking). When they are missing, the model asks the user first and downloads them with `subscribe_routes` after the user agrees. Other routes and JS scripts must be subscribed by the user in BetterGI's script repository.
- How much was gathered is what the inventory actually shows; the numbers in file names are only used to pick routes.
- Finished routes are recorded in `User/McpRoutes.json`, so routes that have not respawned are not run again. Records are kept per account, storing only an account code name, not the UID. Routes you ran by hand are not recorded.
- Only one task runs at a time. If the client quits, the current batch finishes and the next batch does not start.
- When a script stops and waits for a person, the model can take over. After that the script stays paused. To take it back yourself, press the "pause current script/task" hotkey set in BetterGI, or stop the task in BetterGI.
- The respawn timetable and character table come from the community script "带CD管理和目标设定的自动采集" (Auto Gathering with CD Management and Targets, by Ayaka-Main).

## Looking at the game screen

- This build of BetterGI must be connected to the game (click "启动" / Start on its home page), and the game window must not be minimized.
- Coordinates run 0–1000 across the whole game screen; when zoomed into a region, the coordinates you read are still whole-screen coordinates.
- If a state can't be read it is `null`, never a guess. A solid-color screen, the game not in front, or a resolution other than 1920×1080 adds `warnings`.

## Controlling the character

- The game window must be in front, or the action is refused. After sending your message, click the game window once.
- **To leave the game, press Alt+Tab or the Windows key.** While controlling, Genshin Impact locks the mouse, so you can't click other windows; that is how the game itself behaves. As soon as focus leaves, the current action stops and every key is released.
- **Emergency stop: press F12**, or the cancel hotkey set in BetterGI. After an emergency stop MCP can no longer control the character until "允许 MCP 操控角色" (Allow MCP to control the character) is turned back on on BetterGI's home page.
- When the client quits, a request is canceled, or the game window loses focus, actions stop at once and keys are released.
- Automatic recognition of the scene, interaction prompts and so on can be wrong, so it only warns in the result's `warnings` and never blocks.
- Clicks that involve wishes, top-ups, spending materials or deleting are refused; the user has to click them. This relies on text recognition and is not guaranteed to catch everything.
- Every action comes with a fresh screenshot. `completed` only means the keys were sent; whether they worked is shown on screen.

## Security

- No resident daemon runs as administrator.
- When elevation is needed it runs one inline command with no script file on disk, and checks the target by PID, start time and full path before acting.
- `bgi_stop` checks afterwards that the process is really gone, and reports honestly if the UAC prompt is declined.

## Tests

```powershell
# Run from the repository root
node BGI_MCP/server/test-logic.mjs   # No system dependencies; runs on Linux and Windows
node BGI_MCP/server/test.mjs         # Windows only; runs test-logic.mjs first; quit BetterGI before running
```

- `test-logic.mjs`: log parsing, start confirmation, route picking, respawn times, and gathering scheduling (runs the whole `gather` flow with a temporary folder and a fake `ask`, without the pipe). Uses only Node's built-in modules, takes about ten seconds, and exits non-zero on failure.
- `test.mjs`: runs the full protocol against a fake BetterGI compiled on the fly, never touching the real program or the game. It needs PowerShell and named pipes, so it only runs on Windows.

The BetterGI side is covered by the tests in `ServiceTests/Control/` and `GameTaskTests/ActionTests/` in the branch.

Verified on real hardware: connecting to the real BetterGI control channel with normal permissions, checking status, canceling while idle, quitting, starting a script group; `observe`, `observe_sequence` and every character-control tool on the China server.

Not verified on real hardware: the changes in 0.8.1 and 0.9.0, running JS scripts with `run_script`, the global servers (seeing the screen, changing the time and click blocking had a first try; teleport was only tried in the Japanese UI; the rest was not tried), canceling a running script group, elevated stop of the official build, screenshots of the Genshin Impact window.
