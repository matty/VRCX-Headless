using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Xunit;

namespace VRCX.Tests
{
    public class VrcRegFileTests
    {
        private static readonly Dictionary<string, object> Values = new()
        {
            { "INT_h1", 7 },
            { "NEGATIVE_h1", -5 },
            { "FLOAT_h1", BitConverter.DoubleToInt64Bits(0.25) },
            { "TEXT_h1", Encoding.UTF8.GetBytes("\u00e9z\u65e5 \"quoted\"") },
            { "EMPTY_h1", Array.Empty<byte>() },
            { "Screenmanager Resolution Width_h182942802", 1920 },
            { "a\"b\\c=$(d)`e`_h1", 5 },
            { "\u30e6\u30cb_h1", 6 }
        };

        [Fact]
        public void Every_value_and_name_round_trips()
        {
            var lines = VrcRegFile.Build(Values).Split("\r\n");
            Assert.Equal(Values, VrcRegFile.Parse(lines, VrcRegFile.ExportHeader));
        }

        /// <summary>As Wine writes it: long hex data wrapped, names escaped to ASCII, other sections around it.</summary>
        [Fact]
        public void Reads_user_reg()
        {
            var lines = new[]
            {
                "[Software\\\\Other] 1798202015", "\"INT_h1\"=dword:00000001", "",
                "[Software\\\\VRChat\\\\VRChat] 1798202015", "#time=1dd946c292d7b8a",
                "\"FLOAT_h1\"=hex(4):00,00,00,00,00,00,d0,3f",
                "\"\\x30e6=ni_h4\"=hex:41,42,\\", "  43,44,\\", "  45",
                "\"text_h5\"=\"ends in a backslash\\\\\"",
                "\"sp ace  two key_h2\"=dword:00000780", "",
                "[Software\\\\Wine] 1798202015", "\"INT_h1\"=dword:00000002"
            };
            Assert.Equal(new Dictionary<string, object>
            {
                { "FLOAT_h1", BitConverter.DoubleToInt64Bits(0.25) },
                { "\u30e6=ni_h4", Encoding.ASCII.GetBytes("ABCDE") },
                { "sp ace  two key_h2", 1920 }
            }, VrcRegFile.Parse(lines, VrcRegFile.UserRegHeader));
        }
    }

    /// <summary>
    /// The store against a stand-in for Wine that keeps the last imported file as the registry and exports it back,
    /// cutting floats to 4 bytes as Wine does. A shell script, so not on Windows.
    /// </summary>
    public sealed class WineRegistryStoreTests : IDisposable
    {
        private const string FakeWine = """
            #!/bin/sh
            drive="$WINEPREFIX/drive_c"
            printf '%s\n' "$@" >> "$WINEPREFIX/calls"
            [ -e "$WINEPREFIX/broken" ] && exit 1
            case "$2" in
            import) cp "$drive/${3#C:?}" "$WINEPREFIX/registry" ;;
            export) [ -e "$WINEPREFIX/registry" ] && cp "$WINEPREFIX/registry" "$drive/${4#C:?}" ;;
            query) [ -e "$WINEPREFIX/registry" ] ;;
            delete) rm "$WINEPREFIX/registry" ;;
            esac
            """;

        private readonly string _prefix = Directory.CreateTempSubdirectory("vrcx-wine prefix-").FullName;
        private readonly WineRegistryStore _store;

        public WineRegistryStoreTests()
        {
            Directory.CreateDirectory(Path.Join(_prefix, "drive_c"));
            var wine = Path.Join(_prefix, "wine");
            File.WriteAllText(wine, FakeWine.Replace("\r\n", "\n") + "\n");
            if (!OperatingSystem.IsWindows())
                File.SetUnixFileMode(wine, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
            _store = new WineRegistryStore(() => wine, () => _prefix);
        }

        public void Dispose() => Directory.Delete(_prefix, true);

        private void MakeExportsCutFloats()
        {
            var registry = Path.Join(_prefix, "registry");
            var values = VrcRegFile.Parse(File.ReadLines(registry, Encoding.Unicode), VrcRegFile.ExportHeader);
            File.WriteAllLines(Path.Join(_prefix, "user.reg"),
                VrcRegFile.Build(values).Replace(VrcRegFile.ExportHeader, VrcRegFile.UserRegHeader).Split("\r\n"));
            foreach (var (name, value) in values.ToList())
                if (value is long bits)
                    values[name] = (int)bits;
            File.WriteAllText(registry, VrcRegFile.Build(values), Encoding.Unicode);
        }

        private static string Backup(params (string Key, object Data, int Type)[] entries) =>
            JsonSerializer.Serialize(entries.ToDictionary(
                entry => entry.Key,
                entry => new Dictionary<string, object> { { "data", entry.Data }, { "type", entry.Type } }));

        [Fact]
        public void A_backup_restores_whole_into_a_prefix_without_the_key()
        {
            if (OperatingSystem.IsWindows())
                return;

            Assert.False(_store.Exists());
            var backup = Backup(
                ("AAA_INT", 7, 4), ("AAB_FLOAT", 0.25, 100), ("Screenmanager Resolution Width", 1920, 4),
                ("BIN", "t", 3), ("Some Text Key", "\u00e9z\u65e5", 3), ("EMPTY", "", 3), ("CCC_INT", -9, 4));
            _store.FromJson(backup);
            Assert.True(_store.Exists());

            MakeExportsCutFloats();
            using var before = JsonDocument.Parse(backup);
            using var after = JsonDocument.Parse(_store.ToJson());
            Assert.Equal(
                before.RootElement.EnumerateObject().Select(Describe),
                after.RootElement.EnumerateObject().Select(Describe));
            Assert.Equal("1920", _store.GetValue("Screenmanager Resolution Width"));
            Assert.Equal("0.25", _store.GetValue("AAB_FLOAT"));
            Assert.Equal("\u00e9z\u65e5", _store.GetValue("Some Text Key"));
            Assert.Null(_store.GetValue("missing"));
            Assert.Empty(Directory.GetFiles(Path.Join(_prefix, "drive_c")));
        }

        private static string Describe(JsonProperty entry) =>
            $"{entry.Name} {entry.Value.GetProperty("type")} {entry.Value.GetProperty("data")}";

        [Fact]
        public void A_name_from_a_backup_is_only_ever_data()
        {
            if (OperatingSystem.IsWindows())
                return;

            var marker = Path.Join(_prefix, "marker");
            var name = $"x$(touch '{marker}')`touch '{marker}'`\";touch '{marker}'";
            _store.FromJson(Backup((name, "a", 3), ("line\r\nbreak", "b", 3)));
            Assert.True(_store.SetValue(name + "2", "1", 4));

            Assert.False(File.Exists(marker));
            Assert.DoesNotContain("touch", File.ReadAllText(Path.Join(_prefix, "calls")));

            _store.FromJson(Backup((name, "a", 3), ("line\r\nbreak", "b", 3)));
            var registry = VrcRegFile.Parse(
                File.ReadLines(Path.Join(_prefix, "registry"), Encoding.Unicode), VrcRegFile.ExportHeader);
            Assert.Equal(VrcRegistryCodec.HashKeyName(name), Assert.Single(registry).Key);
        }

        [Fact]
        public void A_restore_that_fails_says_so()
        {
            if (OperatingSystem.IsWindows())
                return;

            File.WriteAllText(Path.Join(_prefix, "broken"), "");
            Assert.ThrowsAny<Exception>(() => _store.FromJson(Backup(("INT", 1, 4))));
            Assert.False(_store.SetValue("INT", 1, 4));
            Assert.ThrowsAny<Exception>(() => _store.ToJson());
            Assert.Null(_store.GetValue("INT"));
        }

        /// <summary>The callers that only ask take a Wine that cannot run as no Wine, as a missing one.</summary>
        [Fact]
        public void A_wine_that_cannot_be_started_is_a_failure_not_a_crash()
        {
            if (OperatingSystem.IsWindows())
                return;

            File.SetUnixFileMode(Path.Join(_prefix, "wine"), UnixFileMode.UserRead);
            Assert.False(_store.Exists());
            Assert.Null(_store.GetValue("INT"));
            Assert.False(_store.SetValue("INT", 1, 4));
            Assert.ThrowsAny<Exception>(() => _store.FromJson(Backup(("INT", 1, 4))));
        }

        /// <summary>Until Wine saves user.reg a float and a round number look the same, so neither is guessed.</summary>
        [Fact]
        public void A_value_user_reg_does_not_have_yet_is_not_misread()
        {
            if (OperatingSystem.IsWindows())
                return;

            _store.FromJson(Backup(("FLOAT", (double)0.1f, 100), ("INT", 7, 4)));
            MakeExportsCutFloats();
            File.Delete(Path.Join(_prefix, "user.reg"));

            Assert.Null(_store.GetValue("FLOAT"));
            Assert.Equal("7", _store.GetValue("INT"));
        }
    }
}
