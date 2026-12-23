using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;

namespace BetterGiMcp.Installer;

/// <summary>
/// 反馈窗口：写一句话，点提交。诊断报告在后台先整理好，自动带上
/// </summary>
internal sealed class FeedbackWindow
{
    private readonly Options _options;
    private readonly TextBox _words;
    private readonly TextBlock _note;
    private readonly Button _send, _preview, _folder, _close;
    private readonly Task<Report> _report;
    private string _saved = "";

    internal FeedbackWindow(Options options)
    {
        _options = options;
        _report = Task.Run(() => new Report(options.Dir, options.From));
        Window = Ui.Load("feedback.xaml", Lang.T("fbTitle"));
        (_words, _note) = (Get<TextBox>("Words"), Get<TextBlock>("Note"));
        (_send, _preview, _folder, _close) = (Get<Button>("Send"), Get<Button>("Preview"), Get<Button>("Folder"), Get<Button>("Close"));
        Get<TextBlock>("Ask").Text = Lang.T("fbAsk");
        _note.Text = Lang.T("fbNote");
        _send.Content = Lang.T("fbSend");
        _preview.Content = Lang.T("fbPreview");
        _folder.Content = Lang.T("fbFolder");
        _close.Content = Lang.T("close");

        _words.TextChanged += (_, _) => _send.IsEnabled = _words.Text.Trim().Length > 0;
        _send.Click += (_, _) => Send();
        _preview.Click += (_, _) => Preview();
        _close.Click += (_, _) => Window.Close();
        _folder.Click += (_, _) => OpenFolder();
        Window.ContentRendered += (_, _) => _words.Focus();
    }

    internal Window Window { get; }

    private async void Send()
    {
        _send.IsEnabled = _preview.IsEnabled = _words.IsEnabled = false;
        _folder.Visibility = Visibility.Collapsed;
        _note.Text = Lang.T("fbSending");
        var text = _words.Text.Trim();
        try
        {
            var report = await _report;
            var number = await Task.Run(() => FeedbackClient.Send(report, text, _options.TestSources.FirstOrDefault()));
            _note.Text = Lang.T("fbDone", number);
            _send.Visibility = Visibility.Collapsed;
            _close.Focus();
            return;
        }
        catch (Exception e)
        {
            Log.Write(e.ToString());
            // 认得的失败（IOException）已经是给用户看的话
            _note.Text = e is IOException ? e.Message : Lang.T("fbServer");
        }

        _send.Content = Lang.T("retry");
        _send.IsEnabled = _preview.IsEnabled = _words.IsEnabled = true;
        try
        {
            _saved = FeedbackClient.Save(await _report, text, _options.Dir);
            _note.Text += "\n" + Lang.T("fbSaved", _saved);
            _folder.Visibility = Visibility.Visible;
        }
        catch (Exception e)
        {
            Log.Write($"反馈没存下来：{e.Message}");
        }
    }

    private async void Preview()
    {
        _preview.IsEnabled = false;
        Window.Cursor = Cursors.Wait;
        string content;
        try
        {
            content = (await _report).Preview(_words.Text.Trim());
        }
        catch (Exception e)
        {
            content = e.Message;
        }

        Window.Cursor = null;
        _preview.IsEnabled = true;
        var window = Ui.Load("preview.xaml", Lang.T("fbPreview"));
        window.Owner = Window;
        ((TextBox)window.FindName("Content")).Text = content;
        window.ShowDialog();
    }

    private void OpenFolder()
    {
        try
        {
            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{_saved}\"") { UseShellExecute = true })?.Dispose();
        }
        catch (Win32Exception e)
        {
            Log.Write($"没打开文件夹：{e.Message}");
        }
    }

    private T Get<T>(string name) => (T)Window.FindName(name);
}
