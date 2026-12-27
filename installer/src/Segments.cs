using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace BetterGiMcp.Installer;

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
