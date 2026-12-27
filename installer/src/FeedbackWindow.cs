using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;

namespace BetterGiMcp.Installer;

/// <summary>
/// 反馈窗口：写一句话，看过要发送的全文，确认后才提交。诊断报告在后台先整理好
/// </summary>
internal sealed class FeedbackWindow
{
    private readonly Options _options;
    private readonly TextBox _words, _model;
    private readonly TextBlock _note;
    private readonly Button _send, _folder, _close;
    private readonly Task<Report> _report;
    private string _saved = "";

    internal FeedbackWindow(Options options)
    {
        _options = options;
        _report = Task.Run(() => new Report(options.Dir, options.From));
        Window = Ui.Load("feedback.xaml", Lang.T("fbTitle"));
        (_words, _model, _note) = (Get<TextBox>("Words"), Get<TextBox>("Model"), Get<TextBlock>("Note"));
        (_send, _folder, _close) = (Get<Button>("Send"), Get<Button>("Folder"), Get<Button>("Close"));
        Get<TextBlock>("Ask").Text = Lang.T("fbAsk");
        _note.Text = Lang.T("fbNote");
        Get<TextBlock>("ModelAsk").Text = Lang.T("fbModel");
        _send.Content = Lang.T("fbNext");
        _folder.Content = Lang.T("fbFolder");
        _close.Content = Lang.T("close");

        _words.TextChanged += (_, _) => _send.IsEnabled = _words.Text.Trim().Length > 0;
        _send.Click += (_, _) => Send();
        _close.Click += (_, _) => Window.Close();
        _folder.Click += (_, _) => OpenFolder();
        Window.ContentRendered += (_, _) => _words.Focus();
    }

    internal Window Window { get; }

    private async void Send()
    {
        Enable(false);
        _folder.Visibility = Visibility.Collapsed;
        _note.Text = Lang.T("fbPreparing");
        string text = _words.Text.Trim(), model = _model.Text.Trim();
        try
        {
            var report = await _report;
            if (!Confirm(report.Preview(text, model)))
            {
                _note.Text = Lang.T("fbNote");
                Enable(true);
                return;
            }

            _note.Text = Lang.T("fbSending");
            var number = await Task.Run(() => FeedbackClient.Send(report, text, model, _options.TestSources.FirstOrDefault()));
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
        Enable(true);
        try
        {
            _saved = FeedbackClient.Save(await _report, text, model, _options.Dir);
            _note.Text += "\n" + Lang.T("fbSaved", _saved);
            _folder.Visibility = Visibility.Visible;
        }
        catch (Exception e)
        {
            Log.Write($"反馈没存下来：{e.Message}");
        }
    }

    private void Enable(bool isEnabled) => _send.IsEnabled = _words.IsEnabled = _model.IsEnabled = isEnabled;

    /// <summary>把要发送的全文摆出来，等用户自己点确认。关掉窗口、按 Esc 都算没确认</summary>
    private bool Confirm(string content)
    {
        var window = Ui.Load("preview.xaml", Lang.T("fbReview"));
        window.Owner = Window;
        ((TextBlock)window.FindName("ReviewNote")).Text = Lang.T("fbReviewNote");
        ((TextBox)window.FindName("Content")).Text = content;
        ((Button)window.FindName("Edit")).Content = Lang.T("fbEdit");
        var confirm = (Button)window.FindName("Confirm");
        confirm.Content = Lang.T("fbConfirm");
        confirm.Click += (_, _) => window.DialogResult = true;
        return window.ShowDialog() == true;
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
