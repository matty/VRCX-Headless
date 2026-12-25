using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;
using NLog;

namespace VRCX
{
    /// <summary>
    /// Fork-only. Reads and writes the text form of VRChat's registry key: the .reg files Wine's <c>reg import</c> and
    /// <c>reg export</c> use, and the <c>user.reg</c> file Wine keeps the registry in. Values are a byte[] for
    /// REG_BINARY, an int for REG_DWORD and a long for Unity's float, an 8-byte REG_DWORD.
    /// </summary>
    public static class VrcRegFile
    {
        public const string KeyPath = @"HKEY_CURRENT_USER\SOFTWARE\VRChat\VRChat";
        public const string ExportHeader = "[" + KeyPath + "]";
        public const string UserRegHeader = @"[Software\\VRChat\\VRChat]";

        /// <summary>A file for <c>reg import</c>, which creates the key when the prefix has none.</summary>
        public static string Build(IEnumerable<KeyValuePair<string, object>> values)
        {
            var file = new StringBuilder("Windows Registry Editor Version 5.00\r\n\r\n").Append(ExportHeader).Append("\r\n");
            foreach (var (name, value) in values)
            {
                var data = value switch
                {
                    byte[] bytes => "hex:" + Hex(bytes),
                    int number => "dword:" + number.ToString("x8", CultureInfo.InvariantCulture),
                    long bits => "hex(4):" + Hex(BitConverter.GetBytes(bits)),
                    _ => throw new ArgumentException($"Unsupported registry value: {value}")
                };
                file.Append('"').Append(name.Replace("\\", "\\\\").Replace("\"", "\\\"")).Append("\"=").Append(data).Append("\r\n");
            }

            return file.ToString();
        }

        /// <summary>
        /// The values of the section <paramref name="header"/> starts, by their full names. Other kinds of value are
        /// left out, as VRChat stores none.
        /// </summary>
        public static Dictionary<string, object> Parse(IEnumerable<string> lines, string header)
        {
            var values = new Dictionary<string, object>();
            var inSection = false;
            string name = null;
            var data = new StringBuilder();
            foreach (var line in lines)
            {
                if (name == null)
                {
                    if (line.StartsWith('['))
                        inSection = line.StartsWith(header, StringComparison.OrdinalIgnoreCase);
                    if (!inSection || !line.StartsWith('"'))
                        continue;

                    name = ReadName(line, out var end);
                    if (end >= line.Length || line[end] != '=')
                    {
                        name = null;
                        continue;
                    }

                    data.Clear().Append(line.AsSpan(end + 1).Trim());
                }
                else
                {
                    data.Append(line.AsSpan().Trim());
                }

                // Only hex data runs over several lines; a text value may end in a backslash of its own.
                if (data.Length > 0 && data[^1] == '\\' && data[0] == 'h')
                {
                    data.Length--;
                    continue;
                }

                var value = ReadData(data.ToString());
                if (value != null)
                    values[name] = value;
                name = null;
            }

            return values;
        }

        private static string Hex(byte[] bytes) =>
            string.Join(',', bytes.Select(b => b.ToString("x2", CultureInfo.InvariantCulture)));

        private static object ReadData(string data)
        {
            if (data.StartsWith("dword:"))
                return unchecked((int)uint.Parse(data.AsSpan(6), NumberStyles.HexNumber, CultureInfo.InvariantCulture));

            var isDword = data.StartsWith("hex(4):");
            if (!isDword && !data.StartsWith("hex:"))
                return null;

            var bytes = data[(data.IndexOf(':') + 1)..]
                .Split(',', StringSplitOptions.RemoveEmptyEntries)
                .Select(hex => byte.Parse(hex, NumberStyles.HexNumber, CultureInfo.InvariantCulture))
                .ToArray();
            if (!isDword)
                return bytes;

            return bytes.Length switch
            {
                4 => BitConverter.ToInt32(bytes),
                8 => BitConverter.ToInt64(bytes),
                _ => null
            };
        }

        /// <summary>
        /// The quoted name a line starts with. <c>user.reg</c> writes everything outside ASCII as <c>\x</c> and up to
        /// four hex digits.
        /// </summary>
        private static string ReadName(string line, out int end)
        {
            var name = new StringBuilder();
            var i = 1;
            while (i < line.Length && line[i] != '"')
            {
                if (line[i] != '\\' || i + 1 >= line.Length)
                {
                    name.Append(line[i++]);
                    continue;
                }

                var escaped = line[i + 1];
                i += 2;
                if (escaped != 'x')
                {
                    name.Append(escaped);
                    continue;
                }

                var code = 0;
                for (var digits = 0; digits < 4 && i < line.Length && char.IsAsciiHexDigit(line[i]); digits++, i++)
                    code = code * 16 + Convert.ToInt32(line[i].ToString(), 16);
                name.Append((char)code);
            }

            end = i + 1;
            return name.ToString();
        }
    }

    /// <summary>
    /// Fork-only. VRChat's PlayerPrefs key inside its Wine prefix: the Linux counterpart of
    /// <see cref="VrcRegistryStore"/>, with the same backup format. Every value goes through a file, never through a
    /// command line, and Wine writes the registry itself: an edit of <c>user.reg</c> from outside is lost when the
    /// prefix is in use, because Wine keeps the registry in memory and overwrites the file.
    /// </summary>
    public sealed class WineRegistryStore
    {
        private static readonly Logger logger = LogManager.GetCurrentClassLogger();

        private readonly Func<string> _winePath;
        private readonly Func<string> _prefixPath;

        public WineRegistryStore(Func<string> winePath, Func<string> prefixPath)
        {
            _winePath = winePath;
            _prefixPath = prefixPath;
        }

        public bool Exists() => RunReg("query", VrcRegFile.KeyPath);

        public void Delete() => RunReg("delete", VrcRegFile.KeyPath, "/f");

        /// <summary>The value as text, or null when it is not set.</summary>
        public string GetValue(string key)
        {
            var values = Read();
            if (values == null || !values.TryGetValue(VrcRegistryCodec.HashKeyName(key), out var value))
                return null;

            return value switch
            {
                byte[] bytes => Encoding.UTF8.GetString(bytes).TrimEnd('\0'),
                long bits => VrcRegistryCodec.LongBitsToDouble(bits).ToString(CultureInfo.InvariantCulture),
                _ => Convert.ToString(value, CultureInfo.InvariantCulture)
            };
        }

        public bool SetValue(string key, object value, int type)
        {
            var values = new Dictionary<string, object>();
            return Add(values, key, value, type) && Write(values);
        }

        public bool SetBinary(string key, byte[] value) =>
            Write(new Dictionary<string, object> { { VrcRegistryCodec.HashKeyName(key), value } });

        public string ToJson()
        {
            var values = Read() ?? throw new Exception("Failed to get VRC registry data");
            return VrcRegistryCodec.BuildJson(values.Select(item =>
                (item.Key, item.Value is byte[]? RegistryValueKind.Binary : RegistryValueKind.DWord, item.Value)));
        }

        public void FromJson(string json)
        {
            var values = new Dictionary<string, object>();
            foreach (var write in VrcRegistryCodec.ParseJson(json))
            {
                if (write.Type == VrcRegistryCodec.TypeFloat)
                {
                    if (IsValidName(write.Key))
                        values[VrcRegistryCodec.HashKeyName(write.Key)] = BitConverter.DoubleToInt64Bits(write.Data.GetDouble());
                    continue;
                }

                if (write.Data.ValueKind == JsonValueKind.Number && !write.Data.TryGetInt32(out _))
                    throw new Exception("Unknown number type: " + write.Key);

                Add(values, write.Key, write.Data, write.Type);
            }

            if (!Write(values))
                throw new Exception("Failed to write VRC registry data");
        }

        private static bool Add(Dictionary<string, object> values, string key, object value, int type)
        {
            if (!IsValidName(key))
                return false;

            object data;
            switch (type)
            {
                case VrcRegistryCodec.TypeBinary:
                    data = VrcRegistryCodec.ToBinary(value);
                    break;
                case VrcRegistryCodec.TypeDword:
                    data = VrcRegistryCodec.ToDword(value);
                    break;
                default:
                    logger.Error($"Unsupported set registry value type: {type}");
                    return false;
            }

            if (data == null)
            {
                logger.Error($"Invalid value for registry type {type}: {value}");
                return false;
            }

            values[VrcRegistryCodec.HashKeyName(key)] = data;
            return true;
        }

        /// <summary>A line break in a name would end its line in the .reg file, and what follows be read as more of it.</summary>
        private static bool IsValidName(string key)
        {
            if (!key.Any(char.IsControl))
                return true;

            logger.Error("Skipped a registry value with a control character in its name");
            return false;
        }

        private bool Write(Dictionary<string, object> values) =>
            WithPrefixFile((path, winPath) =>
            {
                File.WriteAllText(path, VrcRegFile.Build(values), Encoding.Unicode);
                return RunReg("import", winPath);
            });

        /// <returns>Null when Wine or the key was not found.</returns>
        private Dictionary<string, object> Read()
        {
            Dictionary<string, object> values = null;
            WithPrefixFile((path, winPath) =>
            {
                if (!RunReg("export", VrcRegFile.KeyPath, winPath, "/y"))
                    return false;

                values = VrcRegFile.Parse(File.ReadLines(path, Encoding.Unicode), VrcRegFile.ExportHeader);
                return true;
            });
            if (values == null)
                return null;

            // `reg export` cuts Unity's 8-byte floats to 4 bytes; user.reg has them whole.
            var userReg = Path.Join(_prefixPath(), "user.reg");
            var saved = File.Exists(userReg)
                ? VrcRegFile.Parse(File.ReadLines(userReg), VrcRegFile.UserRegHeader)
                : new Dictionary<string, object>();
            foreach (var (name, value) in values.ToList())
            {
                if (value is not int number)
                    continue;

                if (saved.TryGetValue(name, out var savedValue))
                {
                    if (savedValue is long)
                        values[name] = savedValue;
                }
                else if ((number & 0x1FFFFFFF) == 0)
                {
                    // Not in the file until Wine next saves it, and these bits are zero in the cut half of any float,
                    // so this may be one. Leave it out rather than give a wrong value.
                    logger.Warn($"Can't tell yet whether {name} is a whole number, skipping it");
                    values.Remove(name);
                }
            }

            return values;
        }

        /// <summary>A scratch file on the prefix's C: drive, the one drive every prefix has.</summary>
        private bool WithPrefixFile(Func<string, string, bool> action)
        {
            var prefix = _prefixPath();
            var drive = Path.Join(prefix, "drive_c");
            if (string.IsNullOrEmpty(prefix) || !Directory.Exists(drive))
            {
                logger.Info("VRC Wine prefix was not found");
                return false;
            }

            var name = $"vrcx-{Guid.NewGuid():N}.reg";
            var path = Path.Join(drive, name);
            try
            {
                try
                {
                    return action(path, @"C:\" + name);
                }
                finally
                {
                    File.Delete(path);
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                logger.Error(ex, "Failed to use the VRC Wine prefix");
                return false;
            }
        }

        private bool RunReg(params string[] arguments)
        {
            var winePath = _winePath();
            var prefix = _prefixPath();
            if (string.IsNullOrEmpty(winePath) || string.IsNullOrEmpty(prefix))
            {
                logger.Info("VRC Wine path was not found");
                return false;
            }

            // Started directly, with no shell: nothing in an argument is ever read as a command
            var startInfo = new ProcessStartInfo
            {
                FileName = winePath,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            startInfo.ArgumentList.Add("reg");
            foreach (var argument in arguments)
                startInfo.ArgumentList.Add(argument);
            startInfo.Environment["WINEFSYNC"] = "1";
            startInfo.Environment["WINEPREFIX"] = prefix;

            using var process = Start(startInfo);
            if (process == null)
                return false;

            var output = process.StandardOutput.ReadToEndAsync();
            var error = process.StandardError.ReadToEnd();
            output.Wait();
            process.WaitForExit();
            if (process.ExitCode == 0)
                return true;

            logger.Error($"Wine reg {arguments[0]} failed (exit {process.ExitCode}): {error}");
            return false;
        }

        /// <summary>Null when the file found for Wine cannot be run, which callers take as Wine not being there.</summary>
        private static Process Start(ProcessStartInfo startInfo)
        {
            try
            {
                return Process.Start(startInfo);
            }
            catch (Win32Exception ex)
            {
                logger.Error(ex, "Failed to start Wine");
                return null;
            }
        }
    }
}
