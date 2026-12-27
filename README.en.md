# BetterGI-MCP

[简体中文](README.md) | **English**

Let your AI assistant use [BetterGI](https://github.com/babalae/better-genshin-impact). Overview and download: [bettergi.monodock.org](https://bettergi.monodock.org/en/)

This is an unofficial enhanced edition of BetterGI 0.69.0, updated for Genshin Impact 7.3. It keeps every official feature and adds MCP. With it, MCP clients such as Claude Desktop, Cursor, Antigravity, DeepSeek Harness, Codex, Claude Code and TRAE can:

- **Run scripts**: Tell it which material you want and how many. It picks gathering routes you have subscribed to, runs them, and stops when you have enough.
- **See the screen**: It takes a screenshot of the game to see where you are and what is around you.
- **Play by hand**: When no script fits, it turns the camera, walks, jumps, interacts and clicks menus on its own.
- **AI-written scripts**: For timed races, steering while moving, or a stretch that has to be repeated, the AI saves a series of actions as a script. BetterGI runs it on a timeline, and next time it just runs the script.
- **Auto recording** (in testing): Play through something once as usual, and your route, dialogue choices and fights are saved as a script you can replay. It is off by default; turn it on first, on the “MCP” page in BetterGI.

> Automation breaks the Genshin Impact Terms of Service and may get your account banned. Use it at your own risk. This project does not read or write game memory, does not inject into the game process, and does not bypass anti-cheat.

## How to use

Run [BetterGI-MCP.OnlineInst.exe](https://dl.monodock.org/bettergi-mcp/BetterGI-MCP.OnlineInst.exe) (under 1 MB) and click “Install”. It downloads about 550 MB (about 90 MB if the official BetterGI 0.69.0 is on your PC), and installs .NET 8 from Microsoft first if you don't have it. Then open `guide.en.html` in the install folder and follow the three steps. To connect your AI client, double-click `Connect-AI-Client.cmd` in the same folder, or send your AI the sentence at the top of `AI_SETUP_AND_USAGE.md` and let it connect itself. Open BetterGI, then open the game; BetterGI connects by itself when the AI needs to see the screen or act. You can also read the [guide](docs/guide.en.html) before downloading. See the [changelog](CHANGELOG.md) (Chinese) for what changed in each version.

The program has no paid digital signature, so it may be stopped when you download it or first open it. Check that it came from the link above or this repository's releases, then let it through:

- Edge says it “isn't commonly downloaded” and holds the download: point at it, click “⋯”, then “Keep”, then the small arrow next to “Delete”, and choose “Keep anyway”.
- A blue “Windows protected your PC” screen appears when you open it: click “More info”, then “Run anyway”.

Already installed? Run it too: it only downloads what changed, and keeps your settings and saved accounts. For an offline zip, get `BetterGI-MCP-<version>.zip` from [Releases](https://github.com/Ibenlau/BetterGI-MCP/releases/latest) and unzip it. You'll need to install the [.NET 8 Desktop Runtime](https://aka.ms/dotnet/8.0/windowsdesktop-runtime-win-x64.exe) yourself first.

Requirements: 64-bit Windows; Genshin Impact at 1920×1080, windowed; game language set to one of 简体中文, 繁體中文, English, Français or Italiano; a model that can read images.

In BetterGI, “Settings → Genshin Impact Language” must match the language you chose in the game. Otherwise the AI will misread the screen.

If keys do nothing and the AI mentions “E17”, BetterGI isn't running as administrator. Exit it, open it again and click “Yes” when Windows asks for permission. If Windows doesn't ask, right-click BetterGI and choose “Run as administrator”.

If you're in mainland China and can't use the clients above, you can try Cherry Studio with Alibaba Cloud Model Studio (百炼). It needs v2.2.10 or later and a model that can read images. We haven't fully tested it yet and are waiting for more reports from real PCs. See section 3 of the [guide](docs/guide.en.html).

## AI permissions

Choose a level on the “MCP” page in BetterGI. Only you can change it, and the F12 emergency stop works at every level.

- **Restricted** (default): buttons that wish, top up, buy, spend or salvage are blocked and left for you to click.
- **Partial access**: the AI can spend Original and Condensed Resin, craft, forge, level up talents and ascend. Scarce materials such as Crown of Insight or weapon billets, and anything over 100,000 Mora at once, are still blocked.
- **Full access**: also allows buying, enhancing, refining and so on. Top-ups, wishes, salvaging or otherwise destroying items, and account actions are still blocked. When you reopen BetterGI, it goes back to the previous level.

Blocking only covers clicks and key presses made by the AI itself, including scripts it wrote. It relies on reading text, so it's not guaranteed to catch every time. **Ready-made scripts and config groups run directly at every level, and the clicks inside them are not checked.**

## Supported languages

| Language | Game screen recognition | BetterGI interface | Setup tool and guide |
|---|---|---|---|
| 简体中文 | Tested on the miHoYo version | Yes | Yes |
| 繁體中文 | Adapted, not yet verified | Yes (converted automatically) | Use Simplified Chinese |
| English | Adapted, not yet verified | Yes | Yes |
| 日本語 | No | Yes | Use English |
| Français | Adapted, not yet verified | No | Use English |
| Italiano | Adapted, not yet verified | Yes | Use English |
| Русский | No | Yes | Use English |

“Adapted, not yet verified” means support has been added, but it still needs real testing on the HoYoverse version or by the community. Please report what you find in [Issues](https://github.com/Ibenlau/BetterGI-MCP/issues). With the interface in Japanese, Russian or Italian, text that the official BetterGI has not translated, and text added by this project, is shown in English.

**These official features only support Simplified Chinese.** With the game in any other language, they will most likely get stuck or fail: Auto Ley Line Blossom, Stygian Onslaught, world bosses, crafting materials, switching parties and characters, expeditions, redemption codes, the Training Guide mode of Auto Domain, and getting past the login screen automatically (click to start the game yourself). This limit comes from the official BetterGI.

Community gathering routes and scripts have Chinese names and descriptions. When you tell the AI a material name, just use your own language. The AI will switch to the Chinese name to search.

## Current status

- **So far only the miHoYo version in Simplified Chinese has been fully tested.** On the HoYoverse version we did a first check with the game in Traditional Chinese, English, French, and Italian: seeing the screen and changing the time worked. The rest, including teleporting, is not verified yet.
- Finding scripts, gathering a set amount, seeing the screen, controlling your character, and taking over mid-script then handing back have all been tested on the miHoYo version.
- AI-written scripts are new. Saving, running, blocking and stopping midway were tried on the miHoYo version; they have not been tried in a timed challenge yet.
- Auto recording is still in testing. So far it has only been tried on a few routes and one World Quest, so elsewhere it may not get through on the first try.
- The model solving puzzles on its own has not passed verification. Puzzles with no script will most likely need your help.

## What's in this repository

| Path | Contents |
|---|---|
| `BGI_MCP/server/` | MCP server (Node, no dependencies). See [its README](BGI_MCP/server/README.en.md) for the tool list |
| `BGI_MCP/setup/` | One-click tool to connect AI clients and check the setup |
| `release/` | Scripts that build the release package |
| `installer/` | Online installer, updater and uninstaller |
| `docs/` | The user guide, and the [requirements and architecture](docs/需求与架构.md) doc for developers (Chinese) |

The C# source of the modified BetterGI is in [BetterGI-MCP-source](https://github.com/Ibenlau/BetterGI-MCP-source). Its tags match this repository's releases one to one.

## Tests

```powershell
node BGI_MCP/server/test.mjs   # Windows only; on Linux run test-logic.mjs
node BGI_MCP/setup/test.mjs
node release/test.mjs
```

They all use temporary folders and fake programs. They never touch the real BetterGI or the game.

## License and credits

This repository is licensed under [GPL-3.0](LICENSE). Licenses for other components in the release package are in its `LICENSES` folder.

- [BetterGI](https://github.com/babalae/better-genshin-impact) (GPL-3.0): the base of this project. This project is not the official version. To report a problem, double-click `Report-Problem.cmd` in the folder (no account needed) or open an issue here. Please don't contact the official team.
- Community script "带CD管理和目标设定的自动采集" (Auto Gathering with CD Management and Targets, by Ayaka-Main): the respawn timetable and character table used for gathering come from it.
