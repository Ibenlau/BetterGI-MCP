# BetterGI-MCP

[简体中文](README.md) | **English**

A modified [BetterGI](https://github.com/babalae/better-genshin-impact) with an MCP interface. Tell your AI assistant what you want, and it does the work in Genshin Impact.

[Overview and download](https://bettergi.monodock.org/en/) · [User guide](docs/guide.en.html) · [Changelog](CHANGELOG.md) (Chinese)

> This is an unofficial project. Automation breaks the Genshin Impact Terms of Service. **Your account may get banned. Use it at your own risk.** This project does not read or write game memory, does not inject into the game process, and does not bypass anti-cheat.

## What it adds to the official BetterGI

Every feature of the official BetterGI 0.69.0 is still there and works without AI too. It supports Genshin Impact 7.3.

- **Finds routes and runs scripts**: Tell it which material you want and how many. It picks subscribed routes that have respawned, runs them, and stops when you have enough. It can also fight enemies for their drops, and counts 3 of a lower tier as 1 of the next. The crafting is left to you.
- **Plays by hand when no script fits**: It looks at the screen, then turns the camera, walks, jumps, interacts and clicks menus on its own. It can also follow quest navigation (beta): it presses V, follows the trail of lights, and stops when it gets stuck or health runs low.
- **Saves repeated work as scripts**: For timed races or a stretch that has to be repeated, it saves the actions and runs them directly next time. With auto recording (beta), you play through something once as usual, and your route, dialogue and fights are saved as a script you can replay.
- **Virtual desktop** (beta): The game and the AI run on a separate desktop, so your mouse and keyboard stay yours.
- **You control the permissions**: There are three permission levels and a one-key emergency stop.

While the AI plays, two small lines on the left of the screen show what it is doing, how many screenshots it has taken and how to stop it. They don't block the mouse, and the AI can't see them. Press `N` to hide or show them. They go away after the AI has been idle for 2 minutes. They are on by default, and you can turn them off on the “MCP” page.

Need to switch between accounts? Use the separate tool [genshin-account-switcher](https://github.com/Ibenlau/genshin-account-switcher).

## Get started in 3 minutes

**Requirements**

- 64-bit Windows
- Genshin Impact at 1920×1080, windowed, with the window in front
- Game language set to 简体中文, 繁體中文, English, Français or Italiano. In BetterGI, “Settings → Genshin Impact Language” must match it, or the AI will misread the screen.
- Your own AI client and model. The model must be able to read images.

**Three steps**

1. **Install**: Run [BetterGI-MCP.OnlineInst.exe](https://dl.monodock.org/bettergi-mcp/BetterGI-MCP.OnlineInst.exe) (under 1 MB) and click “Install”.
2. **Connect your AI client**: Open `Connect-AI-Client.cmd` in the install folder and click “Connect” next to the client you use. Then fully quit the client and open it again.
3. **Start talking**: Open BetterGI, then open the game, and tell the AI what you want. BetterGI connects to the game by itself when the AI needs to see the screen or act.

One-click setup covers Claude Desktop, Cursor, Antigravity, DeepSeek Harness, Codex, Claude Code, TRAE, Kilo Code and 5ire. Cherry Studio needs v2.2.10 or later: click “Import”. For other clients, copy the configuration. You can also send your AI the sentence at the top of the English part of `AI_SETUP_AND_USAGE.md` and let it connect itself.

A fresh install downloads about 550 MB, or about 90 MB if the official BetterGI 0.69.0 is on your PC. It takes about 800 MB once installed. If you don't have .NET 8, it is installed from Microsoft automatically. Already installed? Run the installer too. It only downloads what changed, and keeps your settings and saved accounts.

The [user guide](docs/guide.en.html) has the Cherry Studio steps for mainland China and shows how to open the virtual desktop. A copy is in the install folder.

<details>
<summary>Blocked by Edge or Windows?</summary>

The program has no digital signature, so it may be stopped when you download it or first open it. Check that it came from the link above or this repository's releases, then let it through.

- If Edge says it “isn't commonly downloaded”, point at the download, click “⋯”, then “Keep”, then the small arrow next to “Delete”, and choose “Keep anyway”.
- If a blue “Windows protected your PC” screen appears, click “More info”, then “Run anyway”.

</details>

<details>
<summary>Keys do nothing and the AI mentions “E17”?</summary>

BetterGI isn't running as administrator, so key presses can't reach the game. Exit it, open it again and click “Yes” when Windows asks for permission. If Windows doesn't ask, right-click BetterGI and choose “Run as administrator”.

</details>

<details>
<summary>Want the offline zip?</summary>

Get `BetterGI-MCP-<version>.zip` from [Releases](https://github.com/Ibenlau/BetterGI-MCP/releases/latest) and unzip it. Install the [.NET 8 Desktop Runtime](https://aka.ms/dotnet/8.0/windowsdesktop-runtime-win-x64.exe) yourself first.

</details>

## Permissions

Choose a level on the “MCP” page in BetterGI. Only you can change it. The AI can't.

| Level | The AI can | Still blocked |
|---|---|---|
| Restricted (default) | Look at the screen, walk, talk to characters and click ordinary buttons | Buttons that wish, top up, buy, spend or salvage, and account actions |
| Partial access | Also spend Original and Condensed Resin, craft, forge, level up talents and ascend | Scarce materials such as Crown of Insight or weapon billets, more than 100,000 Mora at once, wishing, top-ups, buying, salvaging, enhancing, refining, account actions |
| Full access | Also buy, enhance, refine and so on. It only lasts for the current run: reopen BetterGI and it goes back to the previous level | Top-ups, wishes, salvaging or otherwise destroying items, account actions |

**Top-ups, wishes, salvaging or otherwise destroying items, and account actions are blocked at all three levels.**

Press `F12` for an emergency stop. Once the AI has acted, it works at every level. When the AI plays in the virtual desktop, press `Ctrl+Alt+F12`. `F12` alone doesn't stop the virtual desktop.

### Before you install

**What blocking covers**

- Blocking relies on reading text on the screen, so it's not guaranteed to catch everything. Please keep an eye on it.
- It only covers clicks and key presses made by the AI itself, including scripts it wrote.
- **Ready-made scripts and config groups run directly at every level, and the clicks inside them are not checked.**

**Models and puzzles**

- The project includes no AI and charges nothing.
- Game screenshots are sent to the AI provider you choose.
- The AI usually can't solve puzzles without a script, so those are up to you.

**Enemy drops, quest navigation and recording**

- Subscribe to routes before gathering or farming enemies. For enemies, subscribe to “敌人与魔物” (Enemies). Your party has to be able to win the fights.
- Keep an eye on it while it follows quest navigation.
- Auto recording is off by default. Turn it on on the “MCP” page. It uses at most about 0.5 GB per hour, and clears the oldest images once they reach 5 GB.
- A recorded script may not get through on the first try in a new place. Where it isn't sure, the replay stops for you to take over.

**Domains**

- The map can be opened in regular domains. If the AI teleports while inside one, you leave the domain right away and the unfinished challenge is lost. The AI gets a reminder.
- In places where the map can't be opened, such as story domains and story challenges, the AI stops and tells you when it needs to teleport. It doesn't leave for you.
- If a character goes down while the AI is fighting in a domain, it stops and stays in the domain.
- Ready-made JS scripts and config groups work as in the official BetterGI and may leave the domain.

**Virtual desktop**

- It was built for Windows 11 Pro and may not work on other systems.
- It uses about 2.4 GB more memory.
- Don't lock the screen while it runs.
- When you're done, click “Sign Out”.

## Supported languages

| Language | Game screen recognition | BetterGI interface | Setup tool and guide |
|---|---|---|---|
| 简体中文 | Yes, the most stable | Yes | Yes |
| 繁體中文 | Adapted | Yes (converted automatically) | Use Simplified Chinese |
| English | Adapted | Yes | Yes |
| 日本語 | No | Yes | Use English |
| Français | Adapted | No | Use English |
| Italiano | Adapted | Yes | Use English |
| Русский | No | Yes | Use English |

- The miHoYo version in Simplified Chinese is the most stable. If something is off on the HoYoverse version or in another language, open an [issue](https://github.com/Ibenlau/BetterGI-MCP/issues).
- With the interface in Japanese, Russian or Italian, text that the official BetterGI has not translated, and text added by this project, is shown in English.
- Routes and scripts have Chinese names. Tell the AI a material name in your own language, and it switches to the Chinese name to search.
- The official features below only support Simplified Chinese, and this limit comes from the official BetterGI. With the game in any other language, they will most likely get stuck or fail.
  - Auto Ley Line Blossom, Stygian Onslaught, world bosses, crafting materials, switching parties and characters, expeditions, redemption codes, the Training Guide mode of Auto Domain, and getting past the login screen automatically (click to start the game yourself)

## What's in this repository

| Path | Contents |
|---|---|
| `BGI_MCP/server/` | MCP server (Node, no dependencies). See [its README](BGI_MCP/server/README.en.md) for the tool list |
| `BGI_MCP/setup/` | One-click tool to connect AI clients and check the setup |
| `release/` | Scripts that build the release package |
| `installer/` | Online installer, updater and uninstaller |
| `docs/` | The user guide, and the [architecture notes](docs/架构说明.md) for developers (Chinese) |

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

- [BetterGI](https://github.com/babalae/better-genshin-impact) (GPL-3.0): the base of this project
- Community script "带CD管理和目标设定的自动采集" (Auto Gathering with CD Management and Targets, by Ayaka-Main): the respawn timetable and character table used for gathering
- Community script "背包材料统计" (Inventory Material Statistics, by 吉吉喵): the enemy drop table and respawn times used for farming enemies

## Feedback

To report a problem, double-click `Report-Problem.cmd` in the folder (no account needed) or open an [issue](https://github.com/Ibenlau/BetterGI-MCP/issues) here. This is not the official BetterGI, so please don't contact the official team.
