// 日本語の文言（です・ます体）。4 つの lang-*.mjs はキーと {プレースホルダー} がそろっている必要があります。
export default {
  // ---------- 通用 ----------
  "sep.list": "、",
  "sep.clauses": " / ",
  "sep.detail": "：{text}",
  "unknown": "不明",
  "unknownReason": "原因不明",
  "cancelled": "キャンセルしました。",
  "unverified": "（この場所は未確認です）",
  "pkg.broken": "パッケージがそろっていません。もう一度ダウンロードして展開してください。setup フォルダーだけを移動しないでください。",
  "sendDev": "この数行を開発者に送ってください。",
  "how.install": "「Connect-AI-Client.cmd」をダブルクリックして 1 を選ぶか、次を実行してください：node setup.mjs install --client {id}",
  "crash": "エラーが起きました：{msg}",

  // ---------- 命令行 ----------
  "help": `BetterGI MCP 接続とチェック

  node setup.mjs                           メニュー（「Connect-AI-Client.cmd」のダブルクリックと同じ）
  node setup.mjs check                     設定がおかしいところを調べる
  node setup.mjs install                   Claude Desktop、Cursor、Antigravity に接続（入っているものだけ）
  node setup.mjs install --client cursor   1 つだけ接続：claude、cursor、antigravity のどれか
  node setup.mjs uninstall                 接続を解除。bettergi の項目だけを消す
  node setup.mjs restore                   設定ファイルのバックアップを一覧表示。コマンド画面で実行すると選んで戻せる
  node setup.mjs restore --backup <ファイル> 指定したバックアップに戻す
  node setup.mjs print                     ほかのクライアントに手で貼る JSON を表示

オプション：
  --bgi-root <フォルダー>  BetterGI.exe があるフォルダー。省略するとこのツールの場所から上へ探す
  --config <ファイル>      クライアントの設定ファイルを指定（--client 1 つと一緒に使う）
  --dry-run                確認だけ：何が変わるかを表示し、ファイルは変えない
  --lang <言語>            表示言語：zh-Hans、zh-Hant、en、ja。省略するとシステムの言語`,
  "arg.bad": "オプションが正しくありません：{msg}\n\n{help}",
  "arg.noLang": "--lang のあとに言語を書いてください。例：--lang ja",
  "arg.client": "--client に書けるのは {list} か all です。入力されたのは {got} です",
  "arg.configNeedsClient": "--config を使うときは、どのクライアントかも書いてください。例：--client claude",
  "setup.noServer": "MCP サーバーが見つかりません：{file}\n{next}",
  "setup.nodeBad": "{detail}。{next}",
  "setup.root": "BetterGI フォルダー：{root}（{how}）",
  "print.intro": "下の内容をクライアントの MCP 設定に入れてください。すでに \"mcpServers\" があるときは、\"{key}\" の項目だけを追加してください：\n",
  "install.none": "インストール済みの Claude Desktop、Cursor、Antigravity が見つかりません。ほかのクライアントでは node setup.mjs print を実行し、表示された内容をその MCP 設定に貼ってください。",
  "restore.notBackup": "このツールが作ったバックアップではありません：{path}\nまず node setup.mjs restore を実行して、どんなバックアップがあるか確かめてください。--config で指定した場所のバックアップなら、--client と --config も一緒に書いてください。",
  "restore.howTo": "\n戻すときは次を実行してください：node setup.mjs restore --backup \"上に表示されたバックアップのパス\"",
  "restore.pick": "\n戻すバックアップの番号を入力して Enter を押してください（Enter だけでキャンセル）：",
  "restore.noNum": "番号 {a} はありません。キャンセルしました。",
  "restore.confirm": "{name} の今の設定を {when} のバックアップに置き換えますか？今のファイルも先にバックアップします。y を入力すると実行、Enter だけでキャンセルです：",

  // ---------- 菜单 ----------
  "menu.title": "BetterGI MCP 接続ツール\nAI クライアントの設定のうち bettergi の項目だけを変えます。変える前にバックアップし、書いたあとに読み直して確かめます。",
  "menu.items": `
何をしますか？
  1  接続：インストール済みの Claude Desktop、Cursor、Antigravity で BetterGI を使えるようにする
  2  チェック：設定がおかしいところを調べる
  3  接続を解除：これらのクライアントから bettergi の項目を消す
  4  バックアップから戻す：設定ファイルを前のバックアップの状態に戻す
  5  終了
  6  言語を切り替える（Language）
  7  複数アカウント（任意）：アカウント実行役、UAC なしモード`,
  "menu.prompt": "\n番号を入力して Enter を押してください：",
  "menu.bye": "終了しました。",
  "menu.noSuch": "「{a}」という項目はありません。1 から 7 の番号を入力してください。",
  "menu.confirmUninstall": "接続を解除しますか？変える前にバックアップします。y を入力すると実行、Enter だけでキャンセルです：",
  "menu.dragExe": "{error}\nMCP 付きの BetterGI の BetterGI.exe をこの画面にドラッグして、Enter を押してください。",
  "menu.dragPrompt": "（Enter だけでメニューに戻ります）：",
  "menu.langTitle": "言語を選んでください：",
  "menu.langPrompt": "\n番号を入力して Enter を押してください（Enter だけでメニューに戻ります）：",
  "menu.langDone": "日本語に切り替えました。",

  // ---------- 多账号切换 ----------
  "acc.title": "\n複数アカウント（任意）\n  AI によるアカウント切り替え：{ai}\n  アカウント実行役：{runner}\n  UAC なしモード：{uac}\n\n  1  「AI によるアカウント切り替え」をオン・オフ：オンにすると、AI に「○○に切り替えて」と頼めます。AI を使わないなら不要です。「Switch-Account.cmd」をダブルクリックすれば切り替えられます\n  2  アカウント実行役をオン：Claude デスクトップ版など Microsoft Store から入れた AI クライアントでは、これがないとアカウントを切り替えられません（通常権限のタスク、昇格しません）\n  3  アカウント実行役をオフ\n  4  UAC なしモードをオン：ゲームを代わりに閉じる・起動するとき Windows の権限確認が出なくなります\n  5  UAC なしモードを削除\n  6  アカウントを追加：ゲームを起動します。ゲームでログイン（QR コードかパスワード）してゲームに入ると、自動で保存します",
  "acc.aiConfirm": "オンにすると、AI が代わりにアカウントを切り替えたり追加したりできます。ゲームを閉じる前には確認します。\n切り替えると、ゲームが覚えているアカウント一覧が置き換わります。ゲーム内の一覧（それを使うスクリプトも含む）とは、どちらか一方だけを使ってください。\ny でオンにします。Enter だけで取り消し：",
  "acc.askRunner": "AI クライアントを Microsoft Store から入れた場合（Claude デスクトップ版など）は、「アカウント実行役」もオンにしないと切り替えられません。当てはまるなら y で一緒にオンにします。違うなら Enter だけ押してください：",
  "acc.aiOn": "AI がアカウントを切り替えられるようになりました。AI クライアントを完全に終了し、開き直すと有効になります。",
  "acc.aiOff": "オフにしました。AI はアカウントを切り替えられません。保存したアカウントは残っています。AI クライアントを完全に終了し、開き直すと有効になります。",
  "acc.prompt": "\n番号を入力して Enter を押してください（Enter だけでメニューに戻ります）：",
  "acc.on": "オン",
  "acc.off": "オフ",
  "acc.stale": "オンですが、指している場所が違います（フォルダーを移動しましたか？）。もう一度オンにしてください",
  "acc.done": "完了しました。",
  "acc.hk4e_cn": "miHoYo",
  "acc.hk4e_global": "HoYoverse",
  "acc.noGame": "ゲーム本体が見つかりません。一度ゲームを起動してから、もう一度どうぞ。",
  "acc.uacConfirm": "UAC なしモードは、管理者として動くタスクを 2 つタスク スケジューラに追加します。下のゲームを閉じる・起動することしかできず、ほかのプログラムやコマンドは受け付けません。起動前にゲームのデジタル署名も確認します：\n{games}\nゲームの場所が変わったら、もう一度オンにしてください。オンにするとき Windows の権限確認が 1 回出るので「はい」を押してください。y を入力すると実行、Enter だけでキャンセルです：",
  "acc.uacOffConfirm": "UAC なしモードを削除すると、その 2 つのタスクを消し、ゲームを閉じる・起動するときはまた権限確認が出るようになります。削除するときも権限確認が 1 回出ます。y を入力すると実行、Enter だけでキャンセルです：",
  "acc.uacDone": "UAC なしモードをオンにしました：\n{games}",
  "acc.failed": "うまくいきませんでした：{msg}（{code}）",
  "acc.notWindows": "複数アカウントは Windows でのみ使えます。",
  "acc.noSuch": "「{a}」という項目はありません。",
  "acc.askAlias": "新しいアカウントの名前を入力して Enter を押してください（Enter だけで取り消し）：",
  "acc.closeConfirm": "ゲームが起動中のため、先に閉じる必要があります。ストーリーや秘境の途中なら、終わらせてからがおすすめです。y で閉じます。Enter だけで取り消し：",
  "acc.discardConfirm": "{msg}\ny で保存せず続行します。Enter だけで取り消し：",
  "acc.closing": "ゲームを閉じています……",
  "acc.launching": "今のログインを消して、ゲームを起動しています……",
  "acc.waiting": "ゲームが起動しました。ゲームで新しいアカウントにログイン（QR コードかパスワード）して、ゲームに入ってください。入ると自動で保存します。やめるときはゲームを閉じてください。",
  "acc.saving": "ゲームに入りました。保存しています……",
  "acc.added": "追加しました：{alias}{uid}",
  "acc.addCancelled": "取り消しました。追加していません。{restored}",
  "acc.restored": "「{alias}」に戻しました。",
  "acc.timedOut": "{note}",

  // ---------- 体检 ----------
  "status.ok": "正常",
  "status.bad": "問題あり",
  "status.unknown": "確認できません",
  "check.line": "{mark} {item}：{status}。{detail}",
  "check.next": "\n    次にすること：{next}",
  "check.someBad": "対応が必要な項目が {n} 個あります。上の「次にすること」を済ませてから、もう一度実行してください。",
  "check.allGood": "問題は見つかりませんでした。",
  "item.node": "Node のバージョン",
  "item.server": "MCP サーバー",
  "item.config": "{name} の設定",
  "item.routes": "採集ルート",
  "node.ok": "{version}（{path}）",
  "node.old": "{version}。古すぎます",
  "node.oldNext": "{min} 以上が必要です。パッケージに入っている node.exe でこのツールを実行するか、新しい Node をインストールしてください。",
  "bgi.found": "{file}（{how}）",
  "server.missing": "{file} が見つかりません",
  "server.timeout": "{sec} 秒たっても応答がありません",
  "server.timeoutNext": "ウイルス対策ソフトに止められているかもしれません。BetterGI のフォルダーをウイルス対策ソフトの除外リストに入れて、もう一度試してください。",
  "server.spawnFail": "Node を起動できません（{code}）",
  "server.spawnFailNext": "node.exe が残っているか、ウイルス対策ソフトに消されていないか確かめてください。",
  "server.exited": "サーバーが起動してすぐに終了しました（終了コード {code}）",
  "server.handshake": "ハンドシェイクに失敗しました：{msg}",
  "server.ok": "起動でき、ツールが {n} 個あります（サーバーのバージョン {version}）",
  "server.noTools": "起動できますが、ツールが表示されません",
  "cfg.noFile": "まだ接続していません（{file} がありません）{unverified}",
  "cfg.noDir": "{dir} が見つかりません。インストールしていないか、まだ一度も開いていないようです",
  "cfg.noDirNext": "{name} をインストールして一度開いてから接続してください：{how}",
  "cfg.broken": "{file} は{error}",
  "cfg.brokenNext": "{name} もこのファイルを読めません。メモ帳で開いて直すか、「バックアップから戻す」で前の状態に戻してください。",
  "cfg.noKey": "まだ接続していません（{file} に bettergi がありません）{unverified}",
  "cfg.points": "この BetterGI を指しています（{file}）{unverified}",
  "cfg.diff": "この BetterGI ではないものを指しています：{diffs}",
  "cfg.diffNext": "{how}。この BetterGI を指すように直します（先にバックアップします）。",
  "cfg.unknownOs": "このシステムでは設定ファイルの場所がわかりません",
  "cfg.unknownOsNext": "インストールしているなら、--config で設定ファイルを指定してもう一度調べてください。",
  "diff.node": "Node は {old} ですが、今使っているのは {now} です",
  "diff.server": "サーバーは {old} ですが、今のものは {now} です",
  "diff.noRoot": "今の BetterGI が見つからないので、フォルダーを比べられません",
  "diff.root": "BetterGI フォルダーは {old} ですが、今のものは {now} です",
  "diff.notWritten": "（書かれていません）",
  "routes.noRoot": "先に BetterGI フォルダーが見つからないと調べられません",
  "routes.ok": "ルートが {n} 本あります（{dir}）",
  "routes.none": "採集ルートをまだ購読していません",
  "routes.noneNext": "BetterGI を起動した状態で、AI に「採集ルートを購読して」と言ってください。自分でする場合は、BetterGI の「スクリプトリポジトリ」を開き、「地图追踪」（マップ追跡）で「地方特产」（特産品）「矿物」（鉱石）「食材与炼金」（食材と錬金）を購読してください。これらの名前は中国語で表示されます。購読しなくても画面を見る機能やキャラクター操作は使えますが、素材の自動採集はできません。",

  // ---------- 客户端 ----------
  "target.labeled": "{name}（{label}）",
  "label.plain": "通常版",
  "label.store": "Microsoft Store 版",
  "label.oldStore": "以前の Microsoft Store 版",
  "label.oldPlace": "以前の場所",
  "where": "設定ファイル：{file}{unverified}",
  "after.claude": "Claude Desktop を完全に終了してから（右下のタスクトレイのアイコンも終了してください）、もう一度開いてください。",
  "after.cursor": "Cursor を再起動するか、Cursor の MCP 設定で更新してください。",
  "after.antigravity": "Antigravity の「Settings → Customizations」で Refresh を押して MCP サーバーを読み込み直すか、Antigravity を再起動してください。",

  // ---------- 读写配置 ----------
  "json.at": "{line} 行目あたりの書き方が正しくありません",
  "json.atUnknown": "書き方が正しくありません（ファイルが途中で切れているかもしれません）",
  "json.invalid": "正しい JSON ではありません。{where}",
  "json.notObject": "いちばん外側が { } のオブジェクトではありません",
  "json.serversNotObject": "中の mcpServers が { } のオブジェクトではありません",
  "read.fail": "読み込めません（{code}）",
  "backup.fail": "バックアップに失敗しました（{code}）",
  "backup.mismatch": "バックアップに失敗しました（読み直したバックアップが元のファイルと違います）",
  "backup.bad": "このバックアップは{error}",
  "verify.write": "書いたあと読み直した内容が一致しません",
  "verify.restore": "戻したあと読み直した内容が一致しません",
  "bak.unusable": "書き方が正しくないため、戻すのには使えません",
  "bak.has": "bettergi あり",
  "bak.hasNot": "bettergi なし",

  // ---------- 接入、撤销、还原 ----------
  "root.explicit": "指定されたもの",
  "root.foundUp": "このツールの場所から上の階層で見つけました",
  "root.notInDir": "指定されたフォルダーに BetterGI.exe がありません：{dir}",
  "root.notInDirNext": "パスを確かめてください。BetterGI.exe が入っているフォルダーを指定してください。",
  "root.notFound": "このツールの場所から上の階層に BetterGI.exe が見つかりません。",
  "root.notFoundNext": "--bgi-root で MCP 付き BetterGI のフォルダーを指定してください。例：--bgi-root \"D:\\BetterGI\"。公式版につないでしまわないよう、このツールはほかの場所を自分では探しません。",
  "fail.backup": "{message}。安全のため、今回は何も変えていません。\n  {name} を閉じてもう一度試してください。それでもだめなら、フォルダーが読み取り専用になっていないか、ディスクがいっぱいでないか確かめてください。",
  "fail.verifyRestored": "{message}。自動で変更前の状態に戻しました。\n  {name} を閉じてもう一度試してください。",
  "fail.verifyBackup": "{message}。自動で戻すこともできませんでした。\n  バックアップ {backup} をコピーし、名前を {file} に変えて元の設定に戻してください。",
  "fail.verifyNoBackup": "{message}。新しいファイルを自動で消すこともできませんでした。\n  {file} を手で削除してください。",
  "fail.write": "書き込みに失敗しました（{code}）。元のファイルは変わっていません。\n  {name} を閉じてもう一度試してください。それでもだめなら、フォルダーが読み取り専用になっていないか確かめてください。",
  "cfg.skipUnknownOs": "{name}：このシステムでは設定ファイルの場所がわからないので、飛ばします。--config でファイルを指定できます。",
  "cfg.skipMissing": "{name}：設定フォルダー（{dirs}）が見つかりません。インストールしていないか、まだ開いていないようなので、飛ばします。",
  "cfg.wontTouch": "{name}：何も変えていません。{at}\n  このファイルは{error}。壊さないよう、このツールは上書きしません。\n  メモ帳で開いて直すか（または {client} の設定から開き直すか）、「バックアップから戻す」で前の状態に戻してから、もう一度実行してください。",
  "cfg.same": "{name}：すでに接続済みなので、今回は何も変えていません。{at}",
  "cfg.absent": "{name}：もともと接続していないので、変える必要はありません。{at}",
  "cfg.dry": "{name}：確認だけで、書き込みはしません。{plan}。ほかの内容は変わりません。{at}",
  "cfg.willWrite": "  書き込む項目：\n{json}",
  "cfg.done": "{name}：{done}。読み直して確認しました。{at}",
  "cfg.backedUp": "\n  元のファイルのバックアップ：{backup}",
  "cfg.failed": "{name}：{text}\n  {at}",
  "dry.create": "設定ファイルを新しく作って接続します",
  "dry.add": "設定に bettergi を追加します",
  "dry.update": "今ある bettergi の指す先をこの BetterGI に直します",
  "dry.remove": "設定から bettergi を消します",
  "done.create": "設定ファイルを新しく作って接続しました",
  "done.add": "設定に bettergi を追加しました",
  "done.update": "今ある bettergi の指す先をこの BetterGI に直しました",
  "done.remove": "設定から bettergi を消しました",
  "bak.none": "このツールのバックアップは見つかりません。バックアップは、接続・解除・復元で設定を変えたときだけ作られます。",
  "bak.item": "{i}. {name}、{when} のバックアップ、{about}\n   {path}",
  "restore.done": "{name}：{when} のバックアップに戻しました。読み直して確認しました。{at}",
  "restore.before": "\n  戻す前のファイルのバックアップ：{before}",
  "restore.badBackup": "{name}：{message}。このバックアップは使いません。設定ファイルは変わっていません。別のバックアップを選んでください。",
};
