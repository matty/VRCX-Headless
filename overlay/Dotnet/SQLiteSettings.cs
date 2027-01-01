using System;
using System.Data.SQLite;
using System.IO;
using NLog;

namespace VRCX
{
    /// <summary>
    /// Fork-only. The settings upstream lists as PRAGMA entries in its connection strings, where System.Data.SQLite
    /// ignores them.
    /// </summary>
    public static class SQLiteSettings
    {
        private static readonly Logger logger = LogManager.GetCurrentClassLogger();

        /// <summary>
        /// Turns on the write-ahead log, so that a program reading the database does not block the app's writes, and
        /// the wait for a lock. Upstream's <c>optimize</c> entry is left out: at start it would hold up the window for
        /// as long as a large database takes, and the app already runs it every day.
        /// </summary>
        public static void Apply(SQLiteConnection connection, string file)
        {
            if (!IsOnNetwork(file))
                UseWriteAheadLog(connection);

            // After the switch, which would otherwise wait for this long as well.
            using var command = new SQLiteCommand("PRAGMA busy_timeout=5000", connection);
            command.ExecuteScalar();
        }

        /// <summary>
        /// The file remembers this mode, so it is a change only once. That needs a moment without another reader;
        /// when there is none, the app starts in the old mode and tries again next time.
        /// </summary>
        private static void UseWriteAheadLog(SQLiteConnection connection)
        {
            try
            {
                using var command = new SQLiteCommand("PRAGMA journal_mode=WAL", connection);
                command.CommandTimeout = 2;
                var mode = command.ExecuteScalar() as string;
                if (!string.Equals(mode, "wal", StringComparison.OrdinalIgnoreCase))
                    logger.Warn($"The database stays in journal mode {mode}");
            }
            catch (SQLiteException e)
            {
                logger.Warn($"Could not switch the database to a write-ahead log: {e.Message}");
            }
        }

        /// <summary>
        /// The path with every link in it followed, to a file or to a folder above it. .NET follows only a link that
        /// is the last part of a path.
        /// </summary>
        internal static string RealPath(string path)
        {
            var folder = Path.GetDirectoryName(path);
            if (folder == null)
                return path;

            // The folder first: a relative link starts from where its folder really is.
            var real = Path.Join(RealPath(folder), Path.GetFileName(path));
            var target = File.ResolveLinkTarget(real, false);
            return target == null ? real : RealPath(target.FullName);
        }

        /// <summary>
        /// A write-ahead log does not work on a network drive, and can damage the database there. So a drive that
        /// can't be told counts as one.
        /// </summary>
        private static bool IsOnNetwork(string file)
        {
            try
            {
                var path = RealPath(Path.GetFullPath(file));
                if (OperatingSystem.IsWindows())
                {
                    if (path.StartsWith(@"\\", StringComparison.Ordinal))
                        return true;
                    path = Path.GetPathRoot(path);
                }
                else
                    path = Path.GetDirectoryName(path);

                return new DriveInfo(path!).DriveType == DriveType.Network;
            }
            catch (Exception e)
            {
                logger.Warn($"Could not tell the database's drive: {e.Message}");
                return true;
            }
        }
    }
}
