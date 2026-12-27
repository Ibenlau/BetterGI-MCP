using System.Collections.Generic;

namespace BetterGiMcp.Installer;

/// <summary>反馈窗口的文字，语言顺序同 Lang.cs</summary>
internal static partial class Lang
{
    private static readonly Dictionary<string, string[]> FeedbackTexts = new()
    {
        ["fbTitle"] = new[] { "反馈问题 - BetterGI-MCP", "Report a problem - BetterGI-MCP" },
        ["fbAsk"] = new[] { "遇到了什么问题？写一句就行，比如“点了启动没反应”。", "What went wrong? One sentence is enough, e.g. “Nothing happens when I click Start”." },
        ["fbNote"] = new[]
        {
            "会附上诊断报告：版本、系统、体检结果、AI 工具的使用次数和最近的日志。用户名、路径、UID 会先去掉，不含你的配置、存过的账号和截图。只有开发者看得到。点“下一步”先给你看全文，你确认后才会发送。",
            "A diagnostic report is attached: versions, system info, check results, AI tool usage counts and recent logs. User names, paths and UIDs are removed first. Your settings, saved accounts and screenshots are never included. Only the developers can see it. Click Next to read all of it; nothing is sent until you confirm.",
        },
        ["fbModel"] = new[] { "当前使用的模型（选填），比如 DeepSeek V3、Claude Sonnet", "Model you are using (optional), e.g. DeepSeek V3 or Claude Sonnet" },
        ["fbNext"] = new[] { "下一步", "Next" },
        ["fbPreparing"] = new[] { "正在整理诊断报告，最多半分钟…", "Preparing the report. This can take up to half a minute…" },
        ["fbReview"] = new[] { "确认要发送的内容", "Review before sending" },
        ["fbReviewNote"] = new[] { "下面就是会发送的全部内容，还没有发出去。看过没问题，再点“确认提交”。", "This is everything that will be sent. Nothing has been sent yet. If it looks fine, click Confirm and send." },
        ["fbConfirm"] = new[] { "确认提交", "Confirm and send" },
        ["fbEdit"] = new[] { "返回修改", "Go back" },
        ["fbFolder"] = new[] { "打开文件位置", "Open file location" },
        ["fbSending"] = new[] { "正在提交…", "Sending…" },
        ["fbDone"] = new[] { "已收到，谢谢！反馈编号：{0}\n想在群里问进展时，报这个编号就行。", "Received, thank you! Your report number is {0}.\nMention it if you ask about this later." },
        ["fbNetwork"] = new[] { "没发出去：连不上服务器。检查网络后点“重试”。", "Not sent: can't reach the server. Check your connection, then click Retry." },
        ["fbServer"] = new[] { "没发出去：服务器出了问题。过几分钟再点“重试”。", "Not sent: something went wrong on the server. Try again in a few minutes." },
        ["fbLimit"] = new[] { "没发出去：今天收到的反馈太多了，请明天再试。", "Not sent: too many reports today. Please try again tomorrow." },
        ["fbBusy"] = new[] { "发得太快了，请等一分钟再点“重试”。", "Too many attempts. Wait a minute, then click Retry." },
        ["fbPaused"] = new[] { "没发出去：现在暂停接收反馈，请过几天再试。", "Not sent: reports are paused for now. Please try again in a few days." },
        ["fbSaved"] = new[] { "已在本机存了一份，也可以直接把这个文件发给我们：\n{0}", "A copy was saved on this PC. You can also send us this file directly:\n{0}" },
        ["fbButton"] = new[] { "反馈问题", "Report a problem" },
    };
}
