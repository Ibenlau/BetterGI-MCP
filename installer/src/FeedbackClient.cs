using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Web.Script.Serialization;

namespace BetterGiMcp.Installer;

/// <summary>
/// 把反馈发到自己的服务器，由它转存到私有仓库。用户不用有任何账号。服务器代码不随产品公开，只收 Report 里的这几项
/// </summary>
internal static class FeedbackClient
{
    private const string Server = "https://report.monodock.org/";
    private const string Project = "bettergi-mcp";

    /// <summary>答复最多读这么多字。我们的只有几十个字，更长的是上网认证页之类，不能让它一直读下去</summary>
    private const int MaxReply = 1 << 20;

    /// <returns>反馈编号</returns>
    /// <exception cref="IOException">没发出去，Message 是给用户看的话</exception>
    internal static int Send(Report report, string text, string model, string? testSource)
    {
        var body = Encoding.UTF8.GetBytes(report.ToJson(text, model));
        var request = (HttpWebRequest)WebRequest.Create((testSource ?? Server) + Project);
        request.Method = "POST";
        request.ContentType = "application/json";
        request.UserAgent = "BetterGI-MCP-Feedback";
        request.Timeout = request.ReadWriteTimeout = 60_000;
        request.AllowAutoRedirect = false;
        request.ServicePoint.Expect100Continue = false;
        try
        {
            using (var stream = request.GetRequestStream())
            {
                stream.Write(body, 0, body.Length);
            }

            using var response = (HttpWebResponse)request.GetResponse();
            return Read(response).TryGetValue("number", out var number) && number is int n ? n : throw new IOException(Lang.T("fbServer"));
        }
        catch (WebException e)
        {
            using var response = e.Response as HttpWebResponse;
            Log.Write($"反馈没发出去：{(response is null ? e.Status.ToString() : ((int)response.StatusCode).ToString())}");
            if (response is null)
            {
                throw new IOException(Lang.T("fbNetwork"), e);
            }

            Read(response).TryGetValue("error", out var error);
            throw new IOException(Lang.T(error switch
            {
                "limit_ip" or "limit_day" => "fbLimit",
                "busy" => "fbBusy",
                "paused" => "fbPaused",
                _ => "fbServer",
            }), e);
        }
    }

    private static Dictionary<string, object> Read(WebResponse response)
    {
        try
        {
            using var reader = new StreamReader(response.GetResponseStream()!, Encoding.UTF8);
            var text = new char[MaxReply];
            return new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(new string(text, 0, reader.ReadBlock(text, 0, text.Length))) ?? new();
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or IOException or WebException)
        {
            // 不是我们的服务器回的，比如上网认证页、Cloudflare 的错误页
            return new Dictionary<string, object>();
        }
    }

    /// <summary>发不出去时存一份在本机，用户可以直接把文件发给我们</summary>
    internal static string Save(Report report, string text, string model, string root)
    {
        var name = $"feedback-{DateTime.Now:yyyyMMdd}.txt";
        var log = Path.Combine(root, "log");
        var file = Path.Combine(Directory.Exists(log) && Shell.CanWrite(log) ? log : Path.GetTempPath(), name);
        File.WriteAllText(file, report.Preview(text, model), Encoding.UTF8);
        return file;
    }
}
