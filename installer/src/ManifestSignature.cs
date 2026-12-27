using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace BetterGiMcp.Installer;

/// <summary>
/// online.json 的签名。只用维护者的私钥签过的清单；私钥不在下载站和 GitHub 上，所以换掉那里的文件没有用。
/// 签名是清单的最后一项：<c>…,"signature":"Base64"}</c>，签的是去掉这一项以后的原始字节，由 release/sign.mjs 写进去。
/// 放在同一个文件里，下载站换清单时就不会有一会儿对不上
/// </summary>
internal static class ManifestSignature
{
    private static readonly byte[] Start = Encoding.ASCII.GetBytes(",\"signature\":\"");
    private static readonly byte[] End = Encoding.ASCII.GetBytes("\"}");

    /// <summary>编译时嵌进来的公钥（installer/update-keys.json）。可以有几把，对得上一把就行，这样一把私钥丢了还能换用备用的</summary>
    private static readonly List<RSAParameters> Keys = ReadKeys();

    /// <summary>核对签名，返回签过的那部分内容。没有签名、签名不对都抛 InvalidDataException</summary>
    internal static string Open(byte[] file)
    {
        var at = LastIndexOf(file, Start);
        if (at > 0 && LastIndexOf(file, End) == file.Length - End.Length)
        {
            var text = Encoding.ASCII.GetString(file, at + Start.Length, Math.Max(0, file.Length - End.Length - at - Start.Length));
            var signed = new byte[at + 1];
            Buffer.BlockCopy(file, 0, signed, 0, at);
            signed[at] = (byte)'}';
            if (Decode(text) is { } signature && Keys.Any(key => Verify(key, signed, signature)))
            {
                return new UTF8Encoding(false, true).GetString(signed);
            }
        }

        throw new InvalidDataException(Lang.T("badSignature"));
    }

    private static bool Verify(RSAParameters key, byte[] signed, byte[] signature)
    {
        using var rsa = new RSACng();
        rsa.ImportParameters(key);
        return rsa.VerifyData(signed, signature, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
    }

    private static byte[]? Decode(string text)
    {
        try
        {
            return Convert.FromBase64String(text);
        }
        catch (FormatException)
        {
            return null;
        }
    }

    private static int LastIndexOf(byte[] data, byte[] part)
    {
        for (var i = data.Length - part.Length; i >= 0; i--)
        {
            var same = 0;
            while (same < part.Length && data[i + same] == part[same])
            {
                same++;
            }

            if (same == part.Length)
            {
                return i;
            }
        }

        return -1;
    }

    private static List<RSAParameters> ReadKeys()
    {
        using var reader = new StreamReader(typeof(ManifestSignature).Assembly.GetManifestResourceStream("update-keys.json")!);
        return new JavaScriptSerializer().Deserialize<KeyFile>(reader.ReadToEnd()).keys
            .Select(k => new RSAParameters { Modulus = Convert.FromBase64String(k.n), Exponent = Convert.FromBase64String(k.e) }).ToList();
    }

    internal sealed class KeyFile
    {
        public List<Key> keys { get; set; } = new();
    }

    internal sealed class Key
    {
        public string n { get; set; } = "";
        public string e { get; set; } = "";
    }
}
