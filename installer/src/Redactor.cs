using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace BetterGiMcp.Installer;

/// <summary>
/// 脱敏：诊断报告离开这台电脑之前，把能认出人和账号的内容换掉。宁可多删，但不能误伤排查要用的东西：
/// 坐标的小数部分也有 9 位以上数字，不是 UID；堆栈里的 CancellationToken 不是凭据
/// </summary>
internal sealed class Redactor
{
    private const RegexOptions Fast = RegexOptions.Compiled | RegexOptions.CultureInvariant;
    private const RegexOptions NoCase = Fast | RegexOptions.IgnoreCase;

    /// <summary>一段文件夹或文件名。里面可以有空格，但碰到下一个盘符就停</summary>
    private const string Segment = @"(?:(?![A-Za-z]:[\\/])[^\\/:*?""<>|\r\n])+";

    /// <summary>盘符、网络共享，还有 /c/Users/…（Git Bash）、/Users/…、没写盘符的 Users\… 开头的路径</summary>
    private const string PathStart = @"(?:(?<![A-Za-z])[A-Za-z]:[\\/]+|(?<!\\)\\\\(?=[^\\\s])|(?i:(?:/mnt|/cygdrive)?/[a-z]/+(?=Users/))|/(?=Users/)|(?<![A-Za-z0-9])(?=(?i:Users)\\))";

    private static readonly Regex AbsolutePath = new($@"{PathStart}(?:{Segment}[\\/]+)*(?<last>{Segment})?", Fast);
    private static readonly Regex UsersFolder = new(@"(?<![A-Za-z0-9])(?:Users|Documents and Settings)[\\/]+\z", NoCase);

    /// <summary>只有常见的扩展名才算文件名：wang.wu 这样的用户名里也有点</summary>
    private static readonly Regex FileName = new(@"^[^\s，。；]*?\.(?:txt|log|json[cl]?|xml|ya?ml|toml|ini|cfg|conf|config|md|csv|[cm]?js|ts|cs|csproj|py|ps1|bat|cmd|vbs|reg"
        + @"|exe|dll|msi|sys|pdb|dmp|lnk|url|zip|7z|rar|gz|tar|bak|tmp|part|db|sqlite|dat|bin|onnx|png|jpe?g|webp|bmp|gif|ico|svg|mp3|wav|ogg|mp4|mkv|avi|mov"
        + @"|html?|css|xaml|resx|pdf|docx?|xlsx?|pptx?|ttf|otf|woff2?)(?![A-Za-z0-9_]|\.\w)", NoCase);

    private static readonly Regex FirstWord = new(@"^[^\s，。；）)」”\]]*", Fast);

    /// <summary>用户名：第一个词，加上后面连着的首字母大写的词（Wang Wu）</summary>
    private static readonly Regex Person = new(@"^[^\s，。；]*(?: +[A-Z][\w.-]*)*", Fast);
    private static readonly Regex Url = new(@"\b(?<scheme>https?|wss?)://(?:[^\s/""'<>@]*@)?(?<host>[^\s/""'<>?#:]+)(?<port>:\d+)?(?<path>[^\s""'<>?#]*)(?<rest>[^\s""'<>]*)", NoCase);

    /// <summary>公开的地址，路径对排查有用，留着</summary>
    private static readonly string[] OpenHosts = { "github.com", "githubusercontent.com", "cnb.cool", "gitee.com", "gitcode.com", "bettergi.com", "monodock.org", "microsoft.com", "127.0.0.1", "localhost" };

    /// <summary>键名和值之间：可以隔着引号，JSON 套 JSON 时引号前还有反斜杠</summary>
    private const string Is = @"((?:\\*[""'”])?\s*[=:：]>?\s*)";

    /// <summary>值：有引号就到配对的引号，里面可以有空格；引号没配上（日志太长被截断）就到行尾；没有引号就到空格或标点</summary>
    private const string Value = @"(?:(?<q>\\*[""'])(?:\\.|[^\\\r\n])+?(?:\k<q>|(?=[\r\n]|\z))|“[^”\r\n]+”?|[^\s""',;&，。；、）]{4,})";

    /// <summary>键名和服务端的第二道（report-server/src/scrub.mjs）保持一样</summary>
    private static readonly (Regex Pattern, string Replacement)[] Secrets =
    {
        (new(@"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|\z)", Fast), "<密钥>"),
        (new(@"\b((?:set-)?cookie|authorization)([""']?\s*[=:：]\s*).+", NoCase), "$1$2<密钥>"),
        (new(@"\b(Bearer[^\S\r\n]+)[^\s""',;，]+", NoCase), "$1<密钥>"),
        (new($@"((?:token|passwd|password|pwd|secret(?:[_-]?key)?|(?:access|api|auth|private)[_-]?key(?:[_-]?id)?|ticket|(?:lt|st)uid|session[_-]?id)(?:_v2)?|密码|口令|令牌|授权码){Is}{Value}", NoCase), "$1$2<密钥>"),
        // 太短，前面连着字母的是别的词（paid=、pyramid:）；ltmid、account_mid、x-rpc-device_fp 是
        (new($@"(?<![A-Za-z0-9])((?:lt)?mid(?:_v2)?|(?:account[_-]?id|aid)(?:_v2)?|device[_-]?(?:id|fp)){Is}{Value}", NoCase), "$1$2<密钥>"),
        (new(@"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|eyJ[\w-]{10,}(?:\.[\w-]+)*)", Fast), "<密钥>"),
        // 又长又有大小写和数字的一串，多半是令牌。带点的类型名会在点那里断开，到不了这个长度
        (new(@"(?<![\w/+])(?=[\w/+-]*\d)(?=[\w/+-]*[a-z])(?=[\w/+-]*[A-Z])[\w/+-]{40,}={0,2}", Fast), "<密钥>"),
    };

    private static readonly (Regex Pattern, string Replacement)[] Personal =
    {
        (new(@"(兑换码\s*[:：]?\s*)[A-Za-z0-9]{6,20}", Fast), "$1<兑换码>"),
        (new(@"(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+", Fast), "<邮箱>"),
        // 前面是“数字加点”的才是小数部分；“账号.100000001”“100000001.1”都是号码
        (new(@"(?<!\d|\d\.)1[3-9]\d{9}(?!\d)", Fast), "<手机号>"),
        (new(@"(qq\D{0,3})\d{5,11}", NoCase), "$1<号码>"),
        (new(@"(uid\D{0,3})\d{6,}", NoCase), "$1<UID>"),
        (new(@"(?<!\d|\d\.)\d{9,10}(?!\d)", Fast), "<UID>"),
        (new(@"\bS-1-5-21-[\d-]+", Fast), "<SID>"),
        (new(@"\b(?:[0-9A-F]{2}[:-]){5}[0-9A-F]{2}\b", NoCase), "<网卡地址>"),
        (new(@"(?<![:\w])(?:[0-9a-f]{1,4}:){4,7}:?[0-9a-f]{0,4}(?![:\w])", NoCase), "<IP>"),
        // Version=8.0.0.0、v1.2.3.4 是版本号；0 和 127 开头的不是别人的地址
        (new(@"(?<![\d.]|[vV]|Version=)(?!0\.|127\.)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.]*\d)", Fast), "<IP>"),
    };

    /// <summary>人人都一样的名字，换掉反而看不懂</summary>
    private static readonly HashSet<string> CommonNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "admin", "administrator", "user", "users", "system", "public", "default", "guest", "owner", "windows", "bettergi", "workgroup",
    };

    private readonly List<(Regex Pattern, string Replacement)> _local = new();
    private readonly Regex? _groups;
    private readonly List<string> _groupNames = new();

    internal Redactor(string root)
        : this(root, new[] { Environment.UserName, Path.GetFileName(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)) }, new[] { Environment.MachineName, Environment.UserDomainName })
    {
    }

    internal Redactor(string root, IEnumerable<string> users, IEnumerable<string> machines)
    {
        // 安装目录要先换，后面的路径规则才不会把它下面的相对路径也删掉
        var escaped = Regex.Escape(root.TrimEnd('\\')).Replace(@"\\", @"[\\/]+");
        _local.Add((new Regex(escaped + @"(?=[\\/]|[^\w.\- ]|\s|$)", NoCase), "<安装目录>"));
        _local.AddRange(users.Where(IsTelling).Select(n => (Word(n), "<用户名>")));
        _local.AddRange(machines.Where(IsTelling).Select(n => (Word(n), "<电脑名>")));

        // 配置组是用户自己起的名字，常写着账号。只读文件名，不读内容；同一个名字换成同一个编号
        foreach (var dir in new[] { @"User\ScriptGroup", @"User\OneDragon" }.Select(d => Path.Combine(root, d)).Where(Directory.Exists))
        {
            _groupNames.AddRange(Directory.EnumerateFiles(dir, "*.json").Select(Path.GetFileNameWithoutExtension).Where(n => n.Length >= 2 && n != "默认配置"));
        }

        if (_groupNames.Count > 0)
        {
            _groups = new Regex(string.Join("|", _groupNames.OrderByDescending(n => n.Length).Select(Regex.Escape)), RegexOptions.CultureInvariant);
        }
    }

    private static bool IsTelling(string? name) => name is not null && !CommonNames.Contains(name) && (name.Length >= 3 || name.Length == 2 && name[0] > 127);

    private static Regex Word(string name) => new($@"(?<![A-Za-z0-9]){Regex.Escape(name)}(?![A-Za-z0-9])", NoCase);

    /// <summary>日志和诊断信息：全部规则</summary>
    internal string Report(string text)
    {
        text = Common(text);
        if (_groups is not null)
        {
            text = _groups.Replace(text, m => $"<配置组{_groupNames.IndexOf(m.Value) + 1}>");
        }

        return Personal.Aggregate(text, (s, rule) => rule.Pattern.Replace(s, rule.Replacement));
    }

    /// <summary>用户自己写的话：只去掉密钥、用户名和路径。QQ、邮箱可能是特意留的，不动</summary>
    internal string Text(string text) => Common(text);

    private string Common(string text)
    {
        foreach (var (pattern, replacement) in Secrets.Concat(_local.Take(1)))
        {
            text = pattern.Replace(text, replacement);
        }

        text = Url.Replace(text, m =>
        {
            var host = m.Groups["host"].Value;
            var open = OpenHosts.Any(h => host.Equals(h, StringComparison.OrdinalIgnoreCase) || host.EndsWith("." + h, StringComparison.OrdinalIgnoreCase));
            return open ? $"{m.Groups["scheme"].Value}://{host}{m.Groups["port"].Value}{m.Groups["path"].Value}" : "<网址>";
        });
        text = AbsolutePath.Replace(text, ReplacePath);
        return _local.Skip(1).Aggregate(text, (s, rule) => rule.Pattern.Replace(s, rule.Replacement));
    }

    /// <summary>只留文件名。最后一段可能连着后面的话（路径里允许有空格），话要留下</summary>
    private static string ReplacePath(Match m)
    {
        var last = m.Groups["last"].Value;
        if (UsersFolder.IsMatch(m.Value.Substring(0, m.Length - last.Length)))
        {
            // Users 下面第一段就是人名，长得像文件名也不留
            return "<路径>" + last.Substring(Person.Match(last).Length);
        }

        return FileName.IsMatch(last) ? @"<路径>\" + last : "<路径>" + last.Substring(FirstWord.Match(last).Length);
    }
}
