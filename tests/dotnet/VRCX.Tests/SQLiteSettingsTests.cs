using System;
using System.Data.SQLite;
using System.Diagnostics;
using System.IO;
using Xunit;

namespace VRCX.Tests
{
    public class SQLiteSettingsTests : IDisposable
    {
        private readonly string _root = Directory.CreateTempSubdirectory("vrcx-sqlite-").FullName;
        private string File => Path.Join(_root, "VRCX.sqlite3");

        public void Dispose() => Directory.Delete(_root, true);

        private SQLiteConnection Open()
        {
            // upstream's connection string (Dotnet/SQLite.cs)
            var connection = new SQLiteConnection($"Data Source=\"{File}\";Version=3;PRAGMA locking_mode=NORMAL;PRAGMA busy_timeout=5000;PRAGMA journal_mode=WAL;PRAGMA optimize=0x10002;", true);
            connection.Open();
            return connection;
        }

        private static object Run(SQLiteConnection connection, string sql)
        {
            using var command = new SQLiteCommand(sql, connection);
            return command.ExecuteScalar();
        }

        [Fact]
        public void Applies_what_the_connection_string_does_not()
        {
            using var connection = Open();
            Assert.Equal("delete", Run(connection, "PRAGMA journal_mode"));

            SQLiteSettings.Apply(connection, File);
            Assert.Equal("wal", Run(connection, "PRAGMA journal_mode"));
            Assert.Equal(5000L, Convert.ToInt64(Run(connection, "PRAGMA busy_timeout")));
        }

        [Fact]
        public void Writes_while_another_program_reads()
        {
            using var connection = Open();
            SQLiteSettings.Apply(connection, File);
            Run(connection, "CREATE TABLE t (a)");
            using var reader = Open();
            Run(reader, "BEGIN");
            Run(reader, "SELECT COUNT(*) FROM t");

            Run(connection, "INSERT INTO t VALUES (1)");
            Assert.Equal(1L, Convert.ToInt64(Run(connection, "SELECT COUNT(*) FROM t")));
        }

        [Fact]
        public void Starts_in_the_old_mode_when_another_program_is_in_the_way()
        {
            using var reader = Open();
            Run(reader, "CREATE TABLE t (a)");
            Run(reader, "BEGIN");
            Run(reader, "SELECT COUNT(*) FROM t");

            using var connection = Open();
            var time = Stopwatch.StartNew();
            SQLiteSettings.Apply(connection, File);
            Assert.True(time.Elapsed < TimeSpan.FromSeconds(10), $"took {time.Elapsed}");
            Assert.Equal("delete", Run(connection, "PRAGMA journal_mode"));
            Assert.Equal(5000L, Convert.ToInt64(Run(connection, "PRAGMA busy_timeout")));
        }
    }
}
