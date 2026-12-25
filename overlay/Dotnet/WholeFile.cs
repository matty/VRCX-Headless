using System;
using System.IO;
using System.Threading;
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

        /// <summary>
        /// Opens the file for the new contents, which <see cref="Commit"/> puts in place. Only its owner can open
        /// it from the start: VRCX.json holds the servers' session tokens.
        /// </summary>
        public static FileStream OpenTemp(string path)
        {
            // One left by an app that was killed would keep the permissions it had, so the save fails if it cannot go
            Discard(path);
            var options = new FileStreamOptions
            {
                Mode = FileMode.CreateNew,
                Access = FileAccess.Write,
                Share = FileShare.ReadWrite
            };
            if (!OperatingSystem.IsWindows())
                options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
            return new FileStream(TempPath(path), options);
        }

        /// <summary>Removes the new contents of a save that failed.</summary>
        public static void Discard(string path)
        {
            try
            {
                File.Delete(TempPath(path));
            }
            catch (Exception ex)
            {
                logger.Warn(ex, "Failed to remove the unfinished save of {0}", path);
            }
        }

        private static string TempPath(string path) => Target(path) + ".tmp";

        public static void Commit(string path)
        {
            var target = Target(path);
            var temp = TempPath(path);
            using (var file = File.Open(temp, FileMode.Open, FileAccess.ReadWrite, FileShare.Read))
                file.Flush(true);

            // The permissions the user gave the file. A new one stays its owner's only
            if (!OperatingSystem.IsWindows() && File.Exists(target))
                File.SetUnixFileMode(temp, File.GetUnixFileMode(target));

            for (var attempt = 1; ; attempt++)
            {
                try
                {
                    File.Move(temp, target, true);
                    return;
                }
                // Windows refuses while another program, such as a virus scanner, has the old file open
                catch (Exception ex) when (OperatingSystem.IsWindows() && attempt < 10 &&
                                           (ex is IOException or UnauthorizedAccessException))
                {
                    Thread.Sleep(50);
                }
            }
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
