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
/// 下载站每个 IP 每 10 秒最多 40 次请求，所以按大段下载、限制并发和频率；收到 429 就全体停下，等够时间再继续
/// </summary>
internal sealed class Downloader
{
    private const string Mirror = "https://dl.monodock.org/bettergi-mcp/online/";
    private const string GitHub = "https://github.com/Ibenlau/BetterGI-MCP/releases/";
    private const string ManifestName = "online.json";
    /// <summary>
    /// 和 <see cref="RequestsPerWindow"/> 一起决定最快能下多快：10 秒 30 段、每段 32 MB，约 96 MB/s。
    /// 全新安装约 20 段，千兆宽带也不会用完次数停下来等。断了从已经下到的地方接着下，段大一些不会多下
    /// </summary>
    private const long SegmentSize = 32L << 20;
    /// <summary>两段之间隔得不远就一起下，省一次请求</summary>
    private const long MaxGap = 256 << 10;
    private const int Parallel = 4;
    /// <summary>清单这类要整个读进内存的，最多读这么多，见 <see cref="ReadAll"/></summary>
    private const int MaxInMemory = 64 << 20;
    /// <summary>比下载站的上限少留一些：同一个网络里可能还有别人在用</summary>
    private const int RequestsPerWindow = 30;
    private static readonly TimeSpan Window = TimeSpan.FromSeconds(10);
    private const int MaxRetries = 6;
    private const string PartSuffix = ".part";
    private const int MaxThrottled = 30;
    /// <summary>有一边已经读到清单了，最多再等另一边这么久</summary>
    private static readonly TimeSpan Patience = TimeSpan.FromSeconds(10);

    private readonly IReadOnlyList<string> _testSources;
    private readonly CancellationToken _cancel;
    private readonly Queue<DateTime> _recent = new();
    private readonly object _gate = new();
    private DateTime _pausedUntil;
    private int _source;

    /// <summary>有一边太慢、连不上或者清单不对，这次没能两边对照</summary>
    internal bool MissedSource { get; private set; }

    /// <param name="testSources">只给测试用，入口已限定为本机地址。给了就不去真的下载站和 GitHub</param>
    /// <param name="cancel">用户取消</param>
    internal Downloader(IReadOnlyList<string> testSources, CancellationToken cancel)
    {
        _testSources = testSources;
        _cancel = cancel;
        ServicePointManager.DefaultConnectionLimit = Parallel + 2;
    }

    private int SourceCount => _testSources.Count > 0 ? _testSources.Count : 2;

    private string ManifestUrl(int source) => _testSources.Count > 0 ? _testSources[source] + ManifestName
        : source == 0 ? Mirror + ManifestName : GitHub + "latest/download/" + ManifestName;

    private string PackUrl(int source, Manifest.Pack pack) => _testSources.Count > 0 ? _testSources[source] + pack.name
        : source == 0 ? Mirror + pack.name : $"{GitHub}download/{Uri.EscapeDataString(pack.tag)}/{pack.name}";

    /// <summary>
    /// 几个来源同时读，签名对的里面用版本最新的那份，一样新就用排在前面的。
    /// 这样有一边漏传、没更新时，用户照样收得到新版
    /// </summary>
    internal Manifest GetManifest()
    {
        // 不等的那一边还会用到它，所以不释放
        var stop = CancellationTokenSource.CreateLinkedTokenSource(_cancel);
        var reads = Enumerable.Range(0, SourceCount)
            .Select(source => Task.Factory.StartNew(() => ReadManifest(source, stop.Token), TaskCreationOptions.LongRunning)).ToArray();
        DateTime? until = null;
        while (reads.Any(r => !r.IsCompleted) && !(DateTime.UtcNow > until))
        {
            Sleep(TimeSpan.FromMilliseconds(100), _cancel);
            if (until is null && reads.Any(r => r.IsCompleted && r.Result.Manifest is not null))
            {
                until = DateTime.UtcNow + Patience;
            }
        }

        _cancel.ThrowIfCancellationRequested();
        stop.Cancel();
        Manifest? best = null;
        Exception? wrong = null, failed = null;
        for (var source = 0; source < reads.Length; source++)
        {
            if (!reads[source].IsCompleted)
            {
                MissedSource = true;
                Log.Write($"来源 {source} 太慢，这次不等它了");
                continue;
            }

            var (manifest, error) = reads[source].Result;
            wrong ??= error as InvalidDataException;
            failed ??= error;
            MissedSource |= manifest is null;
            if (manifest is not null && (best is null || Versions.IsNewer(manifest.version, best.version)))
            {
                best = manifest;
                _source = source;
            }
        }

        // 读到了却不对，比连不上更该让用户知道
        return best ?? throw (wrong ?? new IOException(Lang.T("noNetwork"), failed));
    }

    private (Manifest? Manifest, Exception? Error) ReadManifest(int source, CancellationToken stop)
    {
        try
        {
            var bytes = Array.Empty<byte>();
            Retry(() => Request(ManifestUrl(source), null, null, (stream, abort) => bytes = ReadAll(stream, abort), stop), 2, stop);
            var manifest = Manifest.Parse(ManifestSignature.Open(bytes));
            Log.Write($"来源 {source} 是 {manifest.version}");
            return (manifest, null);
        }
        catch (Exception e)
        {
            Log.Write($"来源 {source} 读不到清单：{e.Message}");
            return (null, e);
        }
    }

    /// <summary>整个读进内存。读的时候还没验过签名，所以太大就停，不让对方撑爆内存。按解压后的大小算</summary>
    private static byte[] ReadAll(Stream stream, Action abort)
    {
        using var memory = new MemoryStream();
        var buffer = new byte[128 << 10];
        int read;
        while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
        {
            if (memory.Length + read > MaxInMemory)
            {
                // 不断开的话，关闭连接时还会接着收
                abort();
                throw new InvalidDataException(Lang.T("badManifest"));
            }

            memory.Write(buffer, 0, read);
        }

        return memory.ToArray();
    }

    internal string GetText(string url)
    {
        var text = "";
        Retry(() => Request(url, null, null, (stream, abort) => text = new StreamReader(new MemoryStream(ReadAll(stream, abort))).ReadToEnd(), _cancel), MaxRetries, _cancel);
        return text;
    }

    /// <summary>下载单个文件，中断后能接着下</summary>
    internal void FetchFile(string url, string file, Action<long, long> onProgress)
    {
        long size = 0, done = 0;
        Retry(() =>
        {
            Send(url, request => request.Method = "HEAD", (response, _) => size = response.ContentLength, _cancel);
            if (size <= 0)
            {
                throw new IOException("服务器没说文件有多大");
            }
        }, MaxRetries, _cancel);
        var pack = new Manifest.Pack { name = Path.GetFileName(file), size = size };
        var dir = Path.GetDirectoryName(file)!;
        var segment = new Segment(0, pack, 0, size);
        var part = file + PartSuffix;
        done = File.Exists(part) ? new FileInfo(part).Length : 0;
        Retry(() => FetchRest(segment, part, url, n => onProgress(done += n, size), _cancel), MaxRetries, _cancel);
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

    /// <summary>上次下到一半的留着接着下，这次用不着的（比如上次要下的是更早的版本）删掉，不占着地方</summary>
    /// <returns>留下的有多少字节</returns>
    internal static long Tidy(IReadOnlyList<Segment> segments, string dir)
    {
        var wanted = new HashSet<string>(segments.SelectMany(s => new[] { s.FileName, s.FileName + PartSuffix }), StringComparer.OrdinalIgnoreCase);
        var kept = 0L;
        foreach (var file in Directory.CreateDirectory(dir).GetFiles())
        {
            if (wanted.Contains(file.Name))
            {
                kept += file.Length;
            }
            else
            {
                Paths.TryDelete(file.FullName);
            }
        }

        return kept;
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

        var part = done + PartSuffix;
        if (File.Exists(part))
        {
            onBytes(Math.Min(new FileInfo(part).Length, segment.Length));
        }

        for (var tried = 1; ; tried++)
        {
            var source = _source;
            try
            {
                Retry(() => FetchRest(segment, part, PackUrl(source, segment.Pack), onBytes, stop), MaxRetries, stop);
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
        Request(url, from, segment.End - 1, (stream, _) =>
        {
            var buffer = new byte[128 << 10];
            int read;
            while ((read = stream.Read(buffer, 0, (int)Math.Min(buffer.Length, segment.Length - file.Length))) > 0)
            {
                stop.ThrowIfCancellationRequested();
                file.Write(buffer, 0, read);
                onBytes(read);
            }
        }, stop);
        if (file.Length != segment.Length)
        {
            throw new IOException("连接提前断开");
        }
    }

    private void Retry(Action action, int retries, CancellationToken stop)
    {
        for (int failed = 0, throttled = 0; ;)
        {
            stop.ThrowIfCancellationRequested();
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
                Sleep(TimeSpan.FromSeconds(Math.Min(1 << failed, 20)), stop);
            }
        }
    }

    private static bool IsMissing(Exception e) => e is WebException { Response: HttpWebResponse { StatusCode: HttpStatusCode.NotFound } };

    private void Request(string url, long? from, long? to, Action<Stream, Action> read, CancellationToken stop) => Send(url, request =>
    {
        if (from is not null)
        {
            request.AddRange(from.Value, to!.Value);
        }
        else
        {
            request.AutomaticDecompression = DecompressionMethods.GZip;
        }
    }, (response, abort) =>
    {
        if (from is not null && (response.StatusCode != HttpStatusCode.PartialContent
            || response.Headers["Content-Range"]?.StartsWith($"bytes {from}-{to}/", StringComparison.Ordinal) != true))
        {
            throw new IOException("服务器没有按范围返回内容");
        }

        using var stream = response.GetResponseStream()!;
        read(stream, abort);
    }, stop);

    /// <param name="url">地址</param>
    /// <param name="prepare">发出去之前改请求</param>
    /// <param name="use">用答复。第二个参数是马上断开</param>
    /// <param name="stop">取消时马上断开，不等超时</param>
    private void Send(string url, Action<HttpWebRequest> prepare, Action<HttpWebResponse, Action> use, CancellationToken stop)
    {
        WaitForTurn(stop);
        var request = (HttpWebRequest)WebRequest.Create(url);
        request.UserAgent = "BetterGI-MCP-Installer";
        request.Timeout = request.ReadWriteTimeout = 30_000;
        request.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.BypassCache);
        prepare(request);
        using var stopped = stop.Register(request.Abort);
        try
        {
            using var response = (HttpWebResponse)request.GetResponse();
            use(response, request.Abort);
        }
        catch (Exception) when (stop.IsCancellationRequested)
        {
            // 断开时读到一半的地方会报各种错，都是因为取消
            throw new OperationCanceledException(stop);
        }
        catch (WebException e)
        {
            // 用 Close 不用 Dispose：后者之后连状态码都读不了，IsMissing 还要看
            e.Response?.Close();
            if (e.Response is not HttpWebResponse { StatusCode: (HttpStatusCode)429 } busy)
            {
                throw;
            }

            var seconds = int.TryParse(busy.Headers["Retry-After"], out var s) ? Math.Max(1, Math.Min(s, 120)) : (int)Window.TotalSeconds + 1;
            throw new ThrottledException(TimeSpan.FromSeconds(seconds));
        }
    }

    /// <summary>10 秒内最多 <see cref="RequestsPerWindow"/> 次，被限流时所有线程一起等</summary>
    private void WaitForTurn(CancellationToken stop)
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

            Sleep(wait > TimeSpan.Zero ? wait + TimeSpan.FromMilliseconds(50) : TimeSpan.FromMilliseconds(50), stop);
        }
    }

    private static void Sleep(TimeSpan time, CancellationToken stop)
    {
        stop.WaitHandle.WaitOne(time);
        stop.ThrowIfCancellationRequested();
    }

    private sealed class ThrottledException(TimeSpan wait) : Exception("429")
    {
        internal TimeSpan Wait { get; } = wait;
    }
}
