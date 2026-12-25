using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Xunit;

namespace VRCX.Tests
{
    /// <summary>VRCX.json: the server list, the session token and the mode of a desktop install.</summary>
    public sealed class JsonFileSerializerTests : IDisposable
    {
        private readonly string _root = Directory.CreateTempSubdirectory("vrcx-json-").FullName;
        private readonly string _path;

        public JsonFileSerializerTests()
        {
            _path = Path.Join(_root, "VRCX.json");
        }

        public void Dispose() => Directory.Delete(_root, true);

        private Dictionary<string, string> Load()
        {
            var values = new Dictionary<string, string>();
            JsonFileSerializer.Deserialize(_path, ref values);
            return values;
        }

        private static Dictionary<string, string> Settings(string value) => new() { { "server", value } };

        [Fact]
        public void Settings_round_trip_and_leave_no_other_file()
        {
            Assert.Empty(Load());
            JsonFileSerializer.Serialize(_path, Settings("one"));
            JsonFileSerializer.Serialize(_path, Settings("two"));
            Assert.Equal(Settings("two"), Load());
            Assert.Equal(new[] { _path }, Directory.GetFiles(_root));
        }

        private sealed class FailsHalfway
        {
            public string First => new('x', 100_000);
            public string Second => throw new InvalidOperationException("cut short");
        }

        [Fact]
        public void A_save_that_stops_halfway_keeps_the_previous_file()
        {
            JsonFileSerializer.Serialize(_path, Settings("kept"));
            JsonFileSerializer.Serialize(_path, new FailsHalfway());
            Assert.Equal(Settings("kept"), Load());
            Assert.Equal(new[] { _path }, Directory.GetFiles(_root));
        }

        /// <summary>Records who may open the unfinished file while it is written.</summary>
        private sealed class ReadsTheMode(string file)
        {
            [JsonIgnore] public UnixFileMode Seen;
            public string Value
            {
                get
                {
                    if (!OperatingSystem.IsWindows())
                        Seen = File.GetUnixFileMode(file);
                    return "x";
                }
            }
        }

        [Fact]
        public void Only_the_owner_can_open_a_save_while_it_is_written()
        {
            if (OperatingSystem.IsWindows())
                return;

            // What an app that was killed left behind
            var temp = _path + ".tmp";
            File.WriteAllText(temp, "old");
            File.SetUnixFileMode(temp, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.OtherRead);

            var settings = new ReadsTheMode(temp);
            JsonFileSerializer.Serialize(_path, settings);

            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, settings.Seen);
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(_path));
        }

        [Theory]
        [InlineData("{\"server\": \"https://exam")]
        [InlineData("")]
        public void A_damaged_file_is_kept_aside(string contents)
        {
            File.WriteAllText(_path, contents);
            Assert.Empty(Load());
            JsonFileSerializer.Serialize(_path, Settings("new"));
            Assert.Equal(contents, File.ReadAllText(_path + ".corrupt"));
            Assert.Equal(Settings("new"), Load());
        }

        [Fact]
        public async Task A_save_waits_for_a_program_that_has_the_file_open()
        {
            JsonFileSerializer.Serialize(_path, Settings("one"));
            var other = File.Open(_path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            var closing = Task.Delay(150).ContinueWith(_ => other.Dispose());
            JsonFileSerializer.Serialize(_path, Settings("two"));
            await closing;
            Assert.Equal(Settings("two"), Load());
        }

        [Fact]
        public void A_save_keeps_the_mode_and_a_link()
        {
            if (OperatingSystem.IsWindows())
                return;

            var real = Path.Join(_root, "real.json");
            File.WriteAllText(real, JsonConvert.SerializeObject(Settings("one")));
            File.SetUnixFileMode(real, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            File.CreateSymbolicLink(_path, real);

            JsonFileSerializer.Serialize(_path, Settings("two"));

            Assert.Equal(real, File.ResolveLinkTarget(_path, true)?.FullName);
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(real));
            Assert.Equal(Settings("two"), Load());
        }
    }
}
