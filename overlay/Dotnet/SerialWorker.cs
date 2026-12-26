using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace VRCX
{
    /// <summary>
    /// Fork-only. Runs work on one background thread, in the order it was posted, and answers each caller with a Task.
    /// </summary>
    public sealed class SerialWorker
    {
        private readonly Queue<(Action<bool> Run, bool MustRun)> _queue = new();
        private readonly object _lock = new();
        private bool _draining;
        private bool _busy;

        public SerialWorker(string name)
        {
            new Thread(Loop) { IsBackground = true, Name = name }.Start();
        }

        /// <summary>
        /// Queues work. Once Drain() has been called, work with mustRun false is cancelled instead of run.
        /// </summary>
        public Task<T> Post<T>(Func<T> work, bool mustRun)
        {
            var completion = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
            void Run(bool cancelled)
            {
                if (cancelled)
                {
                    completion.TrySetCanceled();
                    return;
                }

                try
                {
                    completion.TrySetResult(work());
                }
                catch (Exception e)
                {
                    completion.TrySetException(e);
                }
            }

            lock (_lock)
            {
                _queue.Enqueue((Run, mustRun));
                Monitor.PulseAll(_lock);
            }

            return completion.Task;
        }

        /// <summary>
        /// Waits until the work that must run is done, for the app's exit. False when it took longer than the timeout.
        /// </summary>
        public bool Drain(int timeoutMs)
        {
            var deadline = Environment.TickCount64 + timeoutMs;
            lock (_lock)
            {
                _draining = true;
                while (_busy || _queue.Count > 0)
                {
                    var left = deadline - Environment.TickCount64;
                    if (left <= 0 || !Monitor.Wait(_lock, (int)left))
                        return !_busy && _queue.Count == 0;
                }

                return true;
            }
        }

        private void Loop()
        {
            while (true)
            {
                (Action<bool> Run, bool MustRun) item;
                bool cancelled;
                lock (_lock)
                {
                    while (_queue.Count == 0)
                        Monitor.Wait(_lock);
                    item = _queue.Dequeue();
                    cancelled = _draining && !item.MustRun;
                    _busy = true;
                }

                item.Run(cancelled);

                lock (_lock)
                {
                    _busy = false;
                    Monitor.PulseAll(_lock);
                }
            }
        }
    }
}
