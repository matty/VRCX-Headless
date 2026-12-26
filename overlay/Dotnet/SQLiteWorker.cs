#nullable enable
using System.Collections.Generic;
using System.Threading.Tasks;

namespace VRCX
{
    /// <summary>
    /// Fork-only. SQLite.cs for Electron, off its main thread: the same calls answered with a Task. Called directly,
    /// a statement holds the main process until it is done, and every window with it. One thread runs them in the
    /// order they came, because a transaction is several calls.
    /// </summary>
    public class SQLiteWorker
    {
        private readonly SerialWorker _worker = new("SQLite");

        public Task<string> ExecuteJson(string sql, IDictionary<string, object>? args = null)
        {
            var values = Copy(args);
            return _worker.Post(() => SQLite.Instance.ExecuteJson(sql, values), false);
        }

        public Task<int> ExecuteNonQuery(string sql, IDictionary<string, object>? args = null)
        {
            var values = Copy(args);
            return _worker.Post(() => SQLite.Instance.ExecuteNonQuery(sql, values), true);
        }

        public Task<long> ExecuteInsert(string sql, IDictionary<string, object>? args = null)
        {
            var values = Copy(args);
            return _worker.Post(() => SQLite.Instance.ExecuteInsert(sql, values), true);
        }

        /// <summary>
        /// Finishes the writes already asked for, at the app's exit.
        /// </summary>
        public bool Drain(int timeoutMs)
        {
            return _worker.Drain(timeoutMs);
        }

        /// <summary>
        /// The arguments are a view of a JavaScript Map, which only the JavaScript thread may read.
        /// </summary>
        private static Dictionary<string, object>? Copy(IDictionary<string, object>? args)
        {
            if (args == null)
                return null;

            var copy = new Dictionary<string, object>(args.Count);
            foreach (var arg in args)
            {
                copy[arg.Key] = arg.Value;
            }

            return copy;
        }
    }
}
