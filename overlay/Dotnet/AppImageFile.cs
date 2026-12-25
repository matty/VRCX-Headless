using System;
using System.IO;

namespace VRCX
{
    /// <summary>Fork-only. The AppImage this app was started from, as a file.</summary>
    public static class AppImageFile
    {
        private const UnixFileMode Executable =
            UnixFileMode.UserExecute | UnixFileMode.GroupExecute | UnixFileMode.OtherExecute;

        /// <summary>
        /// Where the AppImage is now. $APPIMAGE keeps the name it was started under, and the first launch renames the
        /// download and may move it, so the path main.js reports afterwards comes first.
        /// </summary>
        public static string CurrentPath(string reportedPath) =>
            string.IsNullOrEmpty(reportedPath) ? Environment.GetEnvironmentVariable("APPIMAGE") : reportedPath;

        /// <summary>
        /// Puts <paramref name="download"/> in the AppImage's place and keeps the replaced one at
        /// <paramref name="oldPath"/>. The download is made ready beside the AppImage first, because moving it there
        /// can be a copy between two drives that fails half-way: until the new file is whole and executable the
        /// installed one is not touched, and if the swap itself fails it is put back.
        /// </summary>
        public static void Replace(string appImagePath, string download, string oldPath)
        {
            var stagedPath = appImagePath + ".new";
            try
            {
                var size = new FileInfo(download).Length;
                File.Move(download, stagedPath, true);
                if (new FileInfo(stagedPath).Length != size)
                    throw new IOException("The update was not copied completely");
                if (!OperatingSystem.IsWindows())
                    File.SetUnixFileMode(stagedPath, File.GetUnixFileMode(stagedPath) | Executable);

                File.Move(appImagePath, oldPath, true);
                try
                {
                    File.Move(stagedPath, appImagePath);
                }
                catch
                {
                    File.Move(oldPath, appImagePath);
                    throw;
                }
            }
            catch
            {
                File.Delete(stagedPath);
                throw;
            }
        }
    }
}
