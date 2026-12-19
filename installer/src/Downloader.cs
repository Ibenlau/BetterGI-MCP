using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading;
using System.Threading.Tasks;

namespace BetterGiMcp.Installer;

/// <summary>
/// 下载：先用国内能直连的下载站，不行再换 GitHub。
/// 下载站每个 IP 每 10 秒最多 20 次请求，所以按大段下载、限制并发和频率；收到 429 就全体停下，等够时间再继续
/// </summary>
internal sealed class Downloader
{
    private const string Mirror = "https://dl.monodock.org/bettergi-mcp/online/";
    private const string GitHub = "https://github.com/Ibenlau/BetterGI-MCP/releases/";
    private const string ManifestName = "online.json";
    private const long SegmentSize = 16L << 20;
    /// <summary>两段之间隔得不远就一起下，省一次请求</summary>
    private const long MaxGap = 256 << 10;
    private const int Parallel = 4;
    private const int RequestsPerWindow = 15;
    private static readonly TimeSpan Window = TimeSpan.FromSeconds(10);
    private const int MaxRetries = 6;
    private const int MaxThrottled = 30;

    private readonly string? _testSource;
    private readonly CancellationToken _cancel;
    private readonly Queue<DateTime> _recent = new();
    private readonly object _gate = new();
    private DateTime _pausedUntil;
    private int _source;

    /// <param name="testSource">只给测试用，入口已限定为本机地址</param>
    /// <param name="cancel">用户取消</param>
    internal Downloader(string? testSource, CancellationToken cancel)
    {
        _testSource = testSource;
        _cancel = cancel;
        ServicePointManager.DefaultConnectionLimit = Parallel + 2;
    }

    private int SourceCount => _testSource is null ? 2 : 1;

    private string ManifestUrl(int source) => _testSource is not null ? _testSource + ManifestName
        : source == 0 ? Mirror + ManifestName : GitHub + "latest/download/" + ManifestName;

    private string PackUrl(int source, Manifest.Pack pack) => _testSource is not null ? _testSource + pack.name
        : source == 0 ? Mirror + pack.name : $"{GitHub}download/{Uri.EscapeDataString(pack.tag)}/{pack.name}";

    internal Manifest GetManifest()
    {
        Exception? last = null;
        for (var source = 0; source < SourceCount; source++)
        {
            try
            {
                var text = "";
                Retry(() => Request(ManifestUrl(source), null, null, (stream, _) => text = new StreamReader(stream).ReadToEnd()), 2);
                var manifest = Manifest.Parse(text);
                _source = source;
                return manifest;
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                Log.Write($"来源 {source} 读不到清单：{e.Message}");
                last = e;
            }
        }

        throw new IOException(Lang.T("noNetwork"), last);
    }

    internal string GetText(string url)
    {
        var text = "";
        Retry(() => Request(url, null, null, (stream, _) => text = new StreamReader(stream).ReadToEnd()), MaxRetries);
        return text;
    }

    /// <summary>下载单个文件，中断后能接着下</summary>
    internal void FetchFile(string url, string file, Action<long, long> onProgress)
    {
        long size = 0, done = 0;
        Retry(() =>
        {
            var head = (HttpWebRequest)WebRequest.Create(url);
            head.Method = "HEAD";
            head.Timeout = 30_000;
            using var response = head.GetResponse();
            size = response.ContentLength;
        }, MaxRetries);
        var pack = new Manifest.Pack { name = Path.GetFileName(file), size = size };
        var dir = Path.GetDirectoryName(file)!;
        var segment = new Segment(0, pack, 0, size);
        var part = file + ".part";
        done = File.Exists(part) ? new FileInfo(part).Length : 0;
        Retry(() => FetchRest(segment, part, url, n => onProgress(done += n, size), _cancel), MaxRetries);
        Paths.DeleteFile(file);
        File.Move(part, Path.Combine(dir, pack.name));
    }

    /// <summary>算出要下哪几段。同样的需求每次算出的分段一样，所以中断后重来能接着下</summary>
    internal static List<Segment> Plan(Manifest manifest, IEnumerable<long[]> blobs)
    {
        var ranges = new List<(int Pack, long Start, long End)>();
        foreach (var b in blobs.OrderBy(b => b[0]).ThenBy(b => b[1]))
        {
            var (pack, start, end) = ((int)b[0], b[1], b[1] + b[2]);
            if (ranges.Count > 0 && ranges[ranges.Count - 1] is var r && r.Pack == pack && start - r.End <= MaxGap)
            {
                ranges[ranges.Count - 1] = (pack, r.Start, Math.Max(r.End, end));
            }
            else
            {
                ranges.Add((pack, start, end));
            }
        }

        return ranges.SelectMany(r => Split(r.Start, r.End).Select(s => new Segment(r.Pack, manifest.packs[r.Pack], s.Start, s.End))).ToList();
    }

    private static IEnumerable<(long Start, long End)> Split(long start, long end)
    {
        for (var at = start; at < end; at += SegmentSize)
        {
            yield return (at, Math.Min(at + SegmentSize, end));
        }
    }

    internal void Fetch(IReadOnlyList<Segment> segments, string dir, Action<long> onBytes)
    {
        Directory.CreateDirectory(dir);
        var queue = new Queue<Segment>(segments);
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(_cancel);
        var workers = Enumerable.Range(0, Parallel).Select(_ => Task.Factory.StartNew(() =>
        {
            while (!stop.IsCancellationRequested)
            {
                Segment segment;
                lock (queue)
                {
                    if (queue.Count == 0)
                    {
                        return;
                    }

                    segment = queue.Dequeue();
                }

                try
                {
                    FetchSegment(segment, dir, onBytes, stop.Token);
                }
                catch
                {
                    stop.Cancel();
                    throw;
                }
            }
        }, TaskCreationOptions.LongRunning)).ToArray();
        try
        {
            Task.WaitAll(workers);
        }
        catch (AggregateException e)
        {
            _cancel.ThrowIfCancellationRequested();
            throw e.Flatten().InnerExceptions.FirstOrDefault(x => x is not OperationCanceledException) ?? e;
        }

        _cancel.ThrowIfCancellationRequested();
    }

    private void FetchSegment(Segment segment, string dir, Action<long> onBytes, CancellationToken stop)
    {
        var done = Path.Combine(dir, segment.FileName);
        if (File.Exists(done))
        {
            onBytes(segment.Length);
            return;
        }

        var part = done + ".part";
        if (File.Exists(part))
        {
            onBytes(Math.Min(new FileInfo(part).Length, segment.Length));
        }

        for (var tried = 1; ; tried++)
        {
            var source = _source;
            try
            {
                Retry(() => FetchRest(segment, part, PackUrl(source, segment.Pack), onBytes, stop), MaxRetries);
                break;
            }
            catch (Exception e) when (e is not OperationCanceledException && tried < SourceCount)
            {
                Log.Write($"来源 {source} 下载失败，换下一个：{e.Message}");
                Interlocked.CompareExchange(ref _source, (source + 1) % SourceCount, source);
            }
        }

        File.Move(part, done);
    }

    private void FetchRest(Segment segment, string part, string url, Action<long> onBytes, CancellationToken stop)
    {
        using var file = new FileStream(part, FileMode.OpenOrCreate, FileAccess.Write, FileShare.Read);
        if (file.Length > segment.Length)
        {
            file.SetLength(0);
        }

        file.Seek(0, SeekOrigin.End);
        if (file.Length == segment.Length)
        {
            return;
        }

        var from = segment.Start + file.Length;
        Request(url, from, segment.End - 1, (stream, abort) =>
        {
            using var _ = stop.Register(abort);
            var buffer = new byte[128 << 10];
            int read;
            while ((read = stream.Read(buffer, 0, (int)Math.Min(buffer.Length, segment.Length - file.Length))) > 0)
            {
                stop.ThrowIfCancellationRequested();
                file.Write(buffer, 0, read);
                onBytes(read);
            }
        });
        stop.ThrowIfCancellationRequested();
        if (file.Length != segment.Length)
        {
            throw new IOException("连接提前断开");
        }
    }

    private void Retry(Action action, int retries)
    {
        for (int failed = 0, throttled = 0; ;)
        {
            _cancel.ThrowIfCancellationRequested();
            try
            {
                action();
                return;
            }
            catch (ThrottledException e) when (++throttled <= MaxThrottled)
            {
                Log.Write($"下载站限流，等 {e.Wait.TotalSeconds:F0} 秒");
                lock (_gate)
                {
                    var until = DateTime.UtcNow + e.Wait;
                    _pausedUntil = until > _pausedUntil ? until : _pausedUntil;
                }
            }
            catch (Exception e) when (e is IOException or WebException && ++failed <= retries && !IsMissing(e))
            {
                Log.Write($"第 {failed} 次重试：{e.Message}");
                Sleep(TimeSpan.FromSeconds(Math.Min(1 << failed, 20)));
            }
        }
    }

    private static bool IsMissing(Exception e) => e is WebException { Response: HttpWebResponse { StatusCode: HttpStatusCode.NotFound } };

    private void Request(string url, long? from, long? to, Action<Stream, Action> read)
    {
        WaitForTurn();
        var request = (HttpWebRequest)WebRequest.Create(url);
        request.UserAgent = "BetterGI-MCP-Installer";
        request.Timeout = request.ReadWriteTimeout = 30_000;
        request.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.BypassCache);
        if (from is not null)
        {
            request.AddRange(from.Value, to!.Value);
        }
        else
        {
            request.AutomaticDecompression = DecompressionMethods.GZip;
        }

        using var cancelled = _cancel.Register(request.Abort);
        try
        {
            using var response = (HttpWebResponse)request.GetResponse();
            if (from is not null && (response.StatusCode != HttpStatusCode.PartialContent
                || response.Headers["Content-Range"]?.StartsWith($"bytes {from}-{to}/", StringComparison.Ordinal) != true))
            {
                throw new IOException("服务器没有按范围返回内容");
            }

            using var stream = response.GetResponseStream()!;
            read(stream, request.Abort);
        }
        catch (WebException e) when ((int?)(e.Response as HttpWebResponse)?.StatusCode == 429)
        {
            var header = e.Response!.Headers["Retry-After"];
            var seconds = int.TryParse(header, out var s) ? Math.Max(1, Math.Min(s, 120)) : (int)Window.TotalSeconds + 1;
            e.Response.Dispose();
            throw new ThrottledException(TimeSpan.FromSeconds(seconds));
        }
        catch (WebException) when (_cancel.IsCancellationRequested)
        {
            throw new OperationCanceledException(_cancel);
        }
    }

    /// <summary>10 秒内最多 <see cref="RequestsPerWindow"/> 次，被限流时所有线程一起等</summary>
    private void WaitForTurn()
    {
        while (true)
        {
            TimeSpan wait;
            lock (_gate)
            {
                var now = DateTime.UtcNow;
                while (_recent.Count > 0 && now - _recent.Peek() > Window)
                {
                    _recent.Dequeue();
                }

                wait = _pausedUntil - now;
                if (wait <= TimeSpan.Zero)
                {
                    if (_recent.Count < RequestsPerWindow)
                    {
                        _recent.Enqueue(now);
                        return;
                    }

                    wait = _recent.Peek() + Window - now;
                }
            }

            Sleep(wait > TimeSpan.Zero ? wait + TimeSpan.FromMilliseconds(50) : TimeSpan.FromMilliseconds(50));
        }
    }

    private void Sleep(TimeSpan time)
    {
        _cancel.WaitHandle.WaitOne(time);
        _cancel.ThrowIfCancellationRequested();
    }

    private sealed class ThrottledException(TimeSpan wait) : Exception("429")
    {
        internal TimeSpan Wait { get; } = wait;
    }
}

/// <summary>大包里要下载的一段</summary>
internal sealed class Segment(int packIndex, Manifest.Pack pack, long start, long end)
{
    internal int PackIndex { get; } = packIndex;
    internal Manifest.Pack Pack { get; } = pack;
    internal long Start { get; } = start;
    internal long End { get; } = end;
    internal long Length => End - Start;
    internal string FileName => $"{Pack.name}.{Start}-{End}";
}

/// <summary>把下好的几段拼起来，当成一个流读其中一块内容</summary>
internal sealed class BlobStream(string dir, IEnumerable<Segment> segments, long[] blob) : Stream
{
    private readonly Queue<Segment> _segments = new(segments
        .Where(s => s.PackIndex == blob[0] && s.End > blob[1] && s.Start < blob[1] + blob[2]).OrderBy(s => s.Start));
    private long _at = blob[1];
    private readonly long _end = blob[1] + blob[2];
    private FileStream? _file;
    private long _fileEnd;

    public override int Read(byte[] buffer, int offset, int count)
    {
        if (_at >= _end || count == 0)
        {
            return 0;
        }

        if (_file is null || _at >= _fileEnd)
        {
            _file?.Dispose();
            var segment = _segments.Dequeue();
            _file = new FileStream(Path.Combine(dir, segment.FileName), FileMode.Open, FileAccess.Read, FileShare.Read);
            _file.Seek(_at - segment.Start, SeekOrigin.Begin);
            _fileEnd = segment.End;
        }

        var read = _file.Read(buffer, offset, (int)Math.Min(count, Math.Min(_end, _fileEnd) - _at));
        _at += read;
        return read;
    }

    protected override void Dispose(bool disposing)
    {
        _file?.Dispose();
        base.Dispose(disposing);
    }

    public override bool CanRead => true;
    public override bool CanSeek => false;
    public override bool CanWrite => false;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
    public override void Flush() { }
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
}
