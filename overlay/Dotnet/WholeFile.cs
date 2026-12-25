using System;
using System.IO;
using NLog;

namespace VRCX
{
    /// <summary>
    /// Fork-only. Lets JsonFileSerializer.cs replace a file only once its new contents are on disk, so a save cut
    /// short leaves the previous file instead of half of the new one.
    /// </summary>
    public static class WholeFile
    {
        private static readonly Logger logger = LogManager.GetCurrentClassLogger();

        /// <summary>Where to write the new contents. <see cref="Commit"/> puts them in place.</summary>
        public static string TempPath(string path) => Target(path) + ".tmp";

        public static void Commit(string path)
        {
            var target = Target(path);
            var temp = TempPath(path);
            using (var file = File.Open(temp, FileMode.Open, FileAccess.ReadWrite, FileShare.Read))
                file.Flush(true);

            // Keeps a file only its owner may read that way
            if (!OperatingSystem.IsWindows() && File.Exists(target))
                File.SetUnixFileMode(temp, File.GetUnixFileMode(target));

            File.Move(temp, target, true);
        }

        /// <summary>
        /// Moves a file that could not be read out of the way, as the next save would replace it with the defaults
        /// the app starts with instead.
        /// </summary>
        public static void KeepUnreadable(string path, Exception reason)
        {
            if (!File.Exists(path))
                return;

            if (reason is IOException)
            {
                logger.Error(reason, "Failed to read {0}", path);
                return;
            }

            var kept = path + ".corrupt";
            logger.Error(reason, "{0} is damaged, starting without it. It is kept as {1}", path, kept);
            try
            {
                File.Move(path, kept, true);
            }
            catch (Exception ex)
            {
                logger.Error(ex, "Failed to keep {0}", path);
            }
        }

        /// <summary>The file itself when the path is a link to it, so that a save does not replace the link.</summary>
        private static string Target(string path) =>
            new FileInfo(path).LinkTarget == null ? path : File.ResolveLinkTarget(path, true)?.FullName ?? path;
    }
}
