using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;

namespace BetterGiMcp.Installer;

/// <summary>
/// 进度区：走到第几步、百分比、下载速度。工作线程只管报数，界面定时来取
/// </summary>
internal sealed class ProgressPanel
{
    private readonly Window _window;
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromMilliseconds(200) };
    private readonly List<(Step Step, TextBlock Text)> _steps = new();
    /// <summary>最近几秒的下载量，用来算速度</summary>
    private readonly Queue<(double Time, long Done)> _samples = new();
    private Meter _meter;
    private long _done, _total;

    internal ProgressPanel(Window window)
    {
        _window = window;
        _timer.Tick += (_, _) => Draw();
    }

    internal void Start(IEnumerable<Step> steps)
    {
        var grid = Get<Panel>("Steps");
        grid.Children.Clear();
        _steps.Clear();
        foreach (var step in steps)
        {
            var text = new TextBlock { HorizontalAlignment = HorizontalAlignment.Center, FontSize = 13 };
            grid.Children.Add(new Border { CornerRadius = new CornerRadius(8), Padding = new Thickness(6, 7, 6, 7), Margin = new Thickness(_steps.Count == 0 ? 0 : 8, 0, 0, 0), Child = text });
            _steps.Add((step, text));
        }

        grid.Visibility = _steps.Count == 0 ? Visibility.Collapsed : Visibility.Visible;
        Get<UIElement>("Work").Visibility = Visibility.Visible;
        _timer.Start();
    }

    internal void Stop()
    {
        _timer.Stop();
        Get<UIElement>("Work").Visibility = Visibility.Collapsed;
    }

    internal void Phase(Step step, string text, Meter meter)
    {
        _meter = meter;
        Interlocked.Exchange(ref _done, 0);
        Interlocked.Exchange(ref _total, 0);
        _samples.Clear();
        Get<TextBlock>("Status").Text = text;
        Get<ProgressBar>("Bar").IsIndeterminate = meter == Meter.Unknown;
        var at = _steps.FindIndex(s => s.Step == step);
        for (var i = 0; i < _steps.Count; i++)
        {
            var label = _steps[i].Text;
            label.Text = (i < at ? "✓ " : $"{i + 1}  ") + Lang.T("step" + _steps[i].Step);
            label.FontWeight = i == at ? FontWeights.SemiBold : FontWeights.Normal;
            label.Foreground = Ui.Brush(i < at ? "#0F7B0F" : i == at ? "#FFFFFFFF" : "#9E000000");
            ((Border)label.Parent).Background = Ui.Brush(i < at ? "#DFF6DD" : i == at ? "#0067C0" : "#09000000");
        }

        Draw();
    }

    internal void Report(long done, long total)
    {
        Interlocked.Exchange(ref _total, total);
        Interlocked.Exchange(ref _done, done);
    }

    private void Draw()
    {
        long done = Interlocked.Read(ref _done), total = Interlocked.Read(ref _total);
        var part = total > 0 ? Math.Min(1, (double)done / total) : 0;
        Get<ProgressBar>("Bar").Value = part;
        var amount = _meter == Meter.Unknown || total == 0 ? " " : $"{Math.Floor(part * 100)}%";
        if (_meter == Meter.Download && total > 0)
        {
            amount += $"   {Engine.Size(done)} / {Engine.Size(total)}";
        }

        Get<TextBlock>("Amount").Text = amount;
        Get<TextBlock>("Speed").Text = _meter == Meter.Download ? Speed(done) : "";
    }

    private string Speed(long done)
    {
        if (done == 0)
        {
            // 有了第一笔才开始算：上次已经下好的会一下子全算进来，那不是网速
            return "";
        }

        var now = (double)Stopwatch.GetTimestamp() / Stopwatch.Frequency;
        _samples.Enqueue((now, done));
        while (now - _samples.Peek().Time > 4)
        {
            _samples.Dequeue();
        }

        var first = _samples.Peek();
        return now - first.Time < 0.9 ? "" : Rate((_samples.Last().Done - first.Done) / (now - first.Time));
    }

    private static string Rate(double bytes) => bytes >= 1 << 20 ? $"{bytes / (1 << 20):F1} MB/s" : $"{Math.Max(0, bytes) / 1024:F0} KB/s";

    private T Get<T>(string name) => (T)_window.FindName(name);
}
