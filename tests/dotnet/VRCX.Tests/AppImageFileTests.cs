using System;
using System.IO;
using Xunit;

namespace VRCX.Tests
{
    public sealed class AppImageFileTests : IDisposable
    {
        private readonly string _root = Directory.CreateTempSubdirectory("vrcx-appimage-").FullName;

        public void Dispose() => Directory.Delete(_root, true);

        private string Write(string name, string contents)
        {
            var path = Path.Join(_root, name);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path, contents);
            return path;
        }

        [Theory]
        [InlineData("VRCX-Headless.AppImage")]
        [InlineData("My Apps/VRCX-Headless_x (1).AppImage")]
        public void The_new_file_is_in_place_executable_and_the_old_one_kept(string name)
        {
            var app = Write(name, "old");
            var download = Write("tempDownload", "new");
            Write(name + ".old", "older");

            AppImageFile.Replace(app, download, app + ".old");

            Assert.Equal("new", File.ReadAllText(app));
            Assert.Equal("old", File.ReadAllText(app + ".old"));
            Assert.False(File.Exists(app + ".new"));
            if (!OperatingSystem.IsWindows())
                Assert.True(File.GetUnixFileMode(app).HasFlag(UnixFileMode.UserExecute));
        }

        [Fact]
        public void A_download_that_cannot_be_moved_leaves_the_app_alone()
        {
            var app = Write("VRCX-Headless.AppImage", "old");

            Assert.ThrowsAny<IOException>(() => AppImageFile.Replace(app, Path.Join(_root, "gone"), app + ".old"));

            Assert.Equal("old", File.ReadAllText(app));
        }

        [Fact]
        public void A_swap_that_fails_leaves_the_app_alone()
        {
            var app = Write("VRCX-Headless.AppImage", "old");
            var download = Write("tempDownload", "new");
            Write("VRCX-Headless.AppImage.old/in-the-way", "");

            Assert.ThrowsAny<Exception>(() => AppImageFile.Replace(app, download, app + ".old"));

            Assert.Equal("old", File.ReadAllText(app));
            Assert.False(File.Exists(app + ".new"));
        }

        /// <summary>The first launch renames the download, and $APPIMAGE keeps the name that is gone.</summary>
        [Fact]
        public void The_reported_path_wins_over_the_name_the_app_was_started_under()
        {
            var before = Environment.GetEnvironmentVariable("APPIMAGE");
            try
            {
                Environment.SetEnvironmentVariable("APPIMAGE", "/a/VRCX-Headless_20261114.23.0_x64.AppImage");
                Assert.Equal("/a/VRCX-Headless.AppImage", AppImageFile.CurrentPath("/a/VRCX-Headless.AppImage"));
                Assert.Equal("/a/VRCX-Headless_20261114.23.0_x64.AppImage", AppImageFile.CurrentPath(""));
            }
            finally
            {
                Environment.SetEnvironmentVariable("APPIMAGE", before);
            }
        }
    }
}
