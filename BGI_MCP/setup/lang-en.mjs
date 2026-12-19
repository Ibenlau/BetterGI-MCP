// English text. All four lang-*.mjs files must have the same keys and the same {placeholders}.
export default {
  // ---------- 通用 ----------
  "sep.list": ", ",
  "sep.clauses": "; ",
  "sep.detail": ": {text}",
  "unknown": "unknown",
  "unknownReason": "unknown reason",
  "cancelled": "Cancelled.",
  "unverified": " (this location is not verified)",
  "pkg.broken": "The package is incomplete. Please download and extract it again, and don't move the setup folder on its own.",
  "sendDev": "Please send these lines to the developer.",
  "how.install": "Double-click \"Connect-AI-Client.cmd\" and choose 1, or run: node setup.mjs install --client {id}",
  "crash": "Something went wrong: {msg}",

  // ---------- 命令行 ----------
  "help": `BetterGI MCP setup and check-up

  node setup.mjs                           Menu (same as double-clicking "Connect-AI-Client.cmd")
  node setup.mjs check                     Find what isn't set up right
  node setup.mjs install                   Connect Claude Desktop, Cursor, Antigravity (only the ones installed)
  node setup.mjs install --client cursor   Connect just one: claude, cursor or antigravity
  node setup.mjs uninstall                 Disconnect. Only removes the bettergi entry
  node setup.mjs restore                   List config backups. In a terminal window you can pick one to restore
  node setup.mjs restore --backup <file>   Restore from this backup
  node setup.mjs print                     Print a JSON snippet to paste into other clients by hand

Options:
  --bgi-root <folder>   Folder with BetterGI.exe. If left out, it looks upward from this tool's folder
  --config <file>       Use this client config file (only together with one --client)
  --dry-run             Preview only: say what would change, touch no files
  --lang <language>     Language: zh-Hans, zh-Hant, en, ja. If left out, follows the system language`,
  "arg.bad": "Something is wrong with the options: {msg}\n\n{help}",
  "arg.noLang": "Put a language after --lang, for example --lang en",
  "arg.client": "--client can only be {list} or all. You wrote {got}",
  "arg.configNeedsClient": "With --config, also say which client, for example --client claude",
  "setup.noServer": "Can't find the MCP server: {file}\n{next}",
  "setup.nodeBad": "{detail}. {next}",
  "setup.root": "BetterGI folder: {root} ({how})",
  "print.intro": "Put the text below into the client's MCP config. If it already has \"mcpServers\", add only the \"{key}\" entry:\n",
  "install.none": "No installed Claude Desktop, Cursor or Antigravity found. For other clients, run node setup.mjs print and paste the output into its MCP config.",
  "restore.notBackup": "This isn't a backup made by this tool: {path}\nRun node setup.mjs restore first to see the backups. If the backup is next to a --config file, write both --client and --config.",
  "restore.howTo": "\nTo restore one, run: node setup.mjs restore --backup \"backup path listed above\"",
  "restore.pick": "\nType the number to restore, then press Enter (just Enter to cancel): ",
  "restore.noNum": "There's no number {a}. Cancelled.",
  "restore.confirm": "Replace the current config of {name} with the backup from {when}? The current file is backed up first. Type y to go ahead, or just press Enter to cancel: ",

  // ---------- 菜单 ----------
  "menu.title": "BetterGI MCP setup tool\nOnly changes the bettergi entry in your AI client's config. It backs up first and checks the file after writing.",
  "menu.items": `
What would you like to do?
  1  Connect: let the installed Claude Desktop, Cursor, Antigravity use BetterGI
  2  Check-up: find what isn't set up right
  3  Disconnect: remove the bettergi entry from these clients
  4  Restore a backup: put a config file back the way it was
  5  Exit
  6  Language
  7  Multiple accounts (optional): account runner, no-UAC mode`,
  "menu.prompt": "\nType a number, then press Enter: ",
  "menu.bye": "Bye.",
  "menu.noSuch": "There's no option \"{a}\". Please type a number from 1 to 7.",
  "menu.confirmUninstall": "Disconnect for sure? A backup is made first. Type y to go ahead, or just press Enter to cancel: ",
  "menu.dragExe": "{error}\nDrag BetterGI.exe from the BetterGI copy that has MCP into this window, then press Enter.",
  "menu.dragPrompt": "(just Enter to go back to the menu): ",
  "menu.langTitle": "Choose a language:",
  "menu.langPrompt": "\nType a number, then press Enter (just Enter to go back to the menu): ",
  "menu.langDone": "Switched to English.",

  // ---------- 多账号切换 ----------
  "acc.title": "\nMultiple accounts (optional)\n  Let the AI switch accounts: {ai}\n  Account runner: {runner}\n  No-UAC mode: {uac}\n\n  1  Turn \"Let the AI switch accounts\" on or off: when it's on, you can tell the AI to switch to another account. Without the AI you don't need this: double-click \"Switch-Account.cmd\"\n  2  Turn on the account runner: AI clients installed from the Microsoft Store, like Claude Desktop, need it to switch accounts (a scheduled task with normal rights, no elevation)\n  3  Turn off the account runner\n  4  Turn on no-UAC mode: no Windows permission prompt when the game is closed or started for you\n  5  Remove no-UAC mode\n  6  Add an account: starts the game; log in (QR code or password) and enter the game, and it is saved automatically",
  "acc.aiConfirm": "When this is on, the AI can switch and add accounts for you. It asks before closing the game.\nSwitching replaces the account list the game itself remembers, so use either this or the in-game account list (and scripts that rely on it), not both.\nType y to turn it on, or just press Enter to cancel: ",
  "acc.askRunner": "If your AI client came from the Microsoft Store (such as Claude Desktop), it also needs the account runner to switch accounts. If so, type y to turn that on too. Otherwise just press Enter: ",
  "acc.aiOn": "The AI can now switch accounts. Fully quit your AI client and open it again to apply this.",
  "acc.aiOff": "Turned off. The AI can no longer switch accounts, and your saved accounts are still there. Fully quit your AI client and open it again to apply this.",
  "acc.prompt": "\nType a number, then press Enter (just Enter goes back): ",
  "acc.on": "on",
  "acc.off": "off",
  "acc.stale": "on, but pointing to the wrong place (was the folder moved?). Please turn it on again",
  "acc.done": "Done.",
  "acc.hk4e_cn": "miHoYo",
  "acc.hk4e_global": "HoYoverse",
  "acc.noGame": "Couldn't find the game. Start the game once, then come back.",
  "acc.uacConfirm": "No-UAC mode adds two tasks to Task Scheduler that run as administrator. They can only close and start the game below, take no other program or command, and check the game's digital signature before starting it:\n{games}\nIf the game moves, turn this on again. Windows will ask for permission once: click Yes. Type y to go ahead, or just press Enter to cancel: ",
  "acc.uacOffConfirm": "Removing no-UAC mode deletes those two tasks; closing and starting the game will ask for permission again. Windows asks once to remove them too. Type y to go ahead, or just press Enter to cancel: ",
  "acc.uacDone": "No-UAC mode is on:\n{games}",
  "acc.failed": "That didn't work: {msg} ({code})",
  "acc.notWindows": "Multiple accounts only work on Windows.",
  "acc.noSuch": "There's no option \"{a}\".",
  "acc.askAlias": "Name the new account, then press Enter (just Enter cancels): ",
  "acc.closeConfirm": "The game is running and has to be closed first. If you're in the middle of a quest or a domain, finish it first. Type y to close it, or just Enter to cancel: ",
  "acc.discardConfirm": "{msg}\nType y to continue without saving, or just Enter to cancel: ",
  "acc.closing": "Closing the game...",
  "acc.launching": "Clearing the current login and starting the game...",
  "acc.waiting": "The game has started: log in to the new account in the game (QR code or password) and enter the game. It is saved as soon as you are in. To give up, just close the game.",
  "acc.saving": "You are in the game. Saving...",
  "acc.added": "Added: {alias}{uid}",
  "acc.addCancelled": "Cancelled, nothing added. {restored}",
  "acc.restored": "Switched back to \"{alias}\".",
  "acc.timedOut": "{note}",

  // ---------- 体检 ----------
  "status.ok": "OK",
  "status.bad": "Problem",
  "status.unknown": "Can't tell",
  "check.line": "{mark} {item}: {status}. {detail}",
  "check.next": "\n    Next step: {next}",
  "check.someBad": "{n} item(s) need attention. Follow the \"Next step\" lines above, then run this again.",
  "check.allGood": "No problems found.",
  "item.node": "Node version",
  "item.server": "MCP server",
  "item.config": "{name} config",
  "item.routes": "Gathering routes",
  "node.ok": "{version} ({path})",
  "node.old": "{version}, too old",
  "node.oldNext": "Needs {min} or newer. Run this tool with the node.exe that comes in the package, or install a newer Node.",
  "bgi.found": "{file} ({how})",
  "server.missing": "Can't find {file}",
  "server.timeout": "No answer within {sec} seconds",
  "server.timeoutNext": "Your antivirus may be blocking it. Add the BetterGI folder to your antivirus's trusted list and try again.",
  "server.spawnFail": "Can't start Node ({code})",
  "server.spawnFailNext": "Make sure node.exe is still there and wasn't removed by your antivirus.",
  "server.exited": "The server quit right after starting (exit code {code})",
  "server.handshake": "Handshake failed: {msg}",
  "server.ok": "Starts and lists {n} tools (server version {version})",
  "server.noTools": "Starts, but lists no tools",
  "cfg.noFile": "Not connected yet ({file} doesn't exist){unverified}",
  "cfg.noDir": "Can't find {dir}. It may not be installed, or hasn't been opened yet",
  "cfg.noDirNext": "Install {name} and open it once, then connect: {how}",
  "cfg.broken": "{file} {error}",
  "cfg.brokenNext": "{name} won't be able to read it either. Fix it in Notepad, or use \"Restore a backup\" to go back to an earlier version.",
  "cfg.noKey": "Not connected yet (no bettergi in {file}){unverified}",
  "cfg.points": "Points to this copy ({file}){unverified}",
  "cfg.diff": "Points to a different copy: {diffs}",
  "cfg.diffNext": "{how}. That points it to this copy (after a backup).",
  "cfg.unknownOs": "On this system it's unknown where its config file is",
  "cfg.unknownOsNext": "If it's installed, use --config to name the config file and check again.",
  "diff.node": "Node is {old}, but this run uses {now}",
  "diff.server": "server is {old}, but this copy is {now}",
  "diff.noRoot": "can't find this copy of BetterGI, so the folder can't be compared",
  "diff.root": "BetterGI folder is {old}, but this copy is {now}",
  "diff.notWritten": "(not set)",
  "routes.noRoot": "Needs the BetterGI folder first",
  "routes.ok": "{n} routes found ({dir})",
  "routes.none": "No gathering routes subscribed yet",
  "routes.noneNext": "With BetterGI running, ask the AI to \"subscribe to the gathering routes for me\". Or do it yourself: open BetterGI's Script Repo and, under \"地图追踪\" (Map Tracking), subscribe to \"地方特产\" (local specialties), \"矿物\" (ores) and \"食材与炼金\" (ingredients and alchemy). These names are shown in Chinese. Without them you can still use seeing the screen and moving your character, just not auto-gathering.",

  // ---------- 客户端 ----------
  "target.labeled": "{name} ({label})",
  "label.plain": "standard",
  "label.store": "Store",
  "label.oldStore": "older Store version",
  "label.oldPlace": "old location",
  "where": "Config file: {file}{unverified}",
  "after.claude": "Quit Claude Desktop completely (including its tray icon at the bottom right), then open it again.",
  "after.cursor": "Restart Cursor, or refresh in Cursor's MCP settings.",
  "after.antigravity": "In Antigravity, go to \"Settings → Customizations\" and click Refresh to reload MCP servers, or restart Antigravity.",

  // ---------- 读写配置 ----------
  "json.at": "something is wrong near line {line}",
  "json.atUnknown": "the format is wrong (the file may be cut off)",
  "json.invalid": "is not valid JSON: {where}",
  "json.notObject": "has no { } object at the top level",
  "json.serversNotObject": "has an mcpServers that isn't a { } object",
  "read.fail": "can't be read ({code})",
  "backup.fail": "Backup failed ({code})",
  "backup.mismatch": "Backup failed (the backup doesn't match the original)",
  "backup.bad": "This backup {error}",
  "verify.write": "The file didn't match after writing",
  "verify.restore": "The file didn't match after restoring",
  "bak.unusable": "broken, can't be used to restore",
  "bak.has": "has bettergi",
  "bak.hasNot": "no bettergi",

  // ---------- 接入、撤销、还原 ----------
  "root.explicit": "the one you gave",
  "root.foundUp": "found above this tool's folder",
  "root.notInDir": "There's no BetterGI.exe in the folder you gave: {dir}",
  "root.notInDirNext": "Check the path. It must be the folder that BetterGI.exe is in.",
  "root.notFound": "Couldn't find BetterGI.exe in the folders above this tool.",
  "root.notFoundNext": "Use --bgi-root to give the folder of the BetterGI copy that has MCP, for example: --bgi-root \"D:\\BetterGI\". To avoid picking the official version by mistake, this tool won't look anywhere else on its own.",
  "fail.backup": "{message}. To be safe, nothing was changed.\n  Close {name} and try again. If that doesn't help, check whether the folder is read-only or the disk is full.",
  "fail.verifyRestored": "{message}. It was put back the way it was automatically.\n  Close {name} and try again.",
  "fail.verifyBackup": "{message}, and putting it back automatically failed too.\n  Copy the backup {backup} and rename the copy to {file} to get your old config back.",
  "fail.verifyNoBackup": "{message}, and removing the new file automatically failed too.\n  Please delete {file} yourself.",
  "fail.write": "Writing failed ({code}). The original file wasn't changed.\n  Close {name} and try again. If that doesn't help, check whether the folder is read-only.",
  "cfg.skipUnknownOs": "{name}: on this system it's unknown where its config file is. Skipped. You can name the file with --config.",
  "cfg.skipMissing": "{name}: can't find its config folder ({dirs}). It seems not installed or never opened. Skipped.",
  "cfg.wontTouch": "{name}: nothing changed. {at}\n  This file {error}. To avoid breaking it, this tool won't overwrite it.\n  Fix it in Notepad (or open it again from {client}'s settings), or use \"Restore a backup\" to go back to an earlier version, then run this again.",
  "cfg.same": "{name}: already connected, nothing changed. {at}",
  "cfg.absent": "{name}: wasn't connected, nothing to change. {at}",
  "cfg.dry": "{name}: preview only. It {plan}; nothing else changes. {at}",
  "cfg.willWrite": "  Entry that would be written:\n{json}",
  "cfg.done": "{name}: {done}. Checked after writing, all good. {at}",
  "cfg.backedUp": "\n  The original file is backed up to: {backup}",
  "cfg.failed": "{name}: {text}\n  {at}",
  "dry.create": "would create the config file and connect",
  "dry.add": "would add bettergi to the config",
  "dry.update": "would point the existing bettergi to this copy",
  "dry.remove": "would remove bettergi from the config",
  "done.create": "created the config file and connected",
  "done.add": "added bettergi to the config",
  "done.update": "pointed the existing bettergi to this copy",
  "done.remove": "removed bettergi from the config",
  "bak.none": "No backups from this tool found. Backups are only made when connecting, disconnecting or restoring changes a config.",
  "bak.item": "{i}. {name}, backup from {when}, {about}\n   {path}",
  "restore.done": "{name}: restored the backup from {when}. Checked after writing, all good. {at}",
  "restore.before": "\n  The file before restoring is backed up to: {before}",
  "restore.badBackup": "{name}: {message}, so it won't be used. The config file wasn't changed. Please pick another backup.",
};
