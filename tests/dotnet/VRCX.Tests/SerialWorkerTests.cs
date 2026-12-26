using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace VRCX.Tests
{
    public class SerialWorkerTests
    {
        [Fact]
        public async Task RunsInOrderOnOneOtherThread()
        {
            var worker = new SerialWorker("test");
            var order = new List<int>();
            var threads = new HashSet<int>();
            var results = await Task.WhenAll(Enumerable.Range(0, 100).Select(i => worker.Post(() =>
            {
                order.Add(i);
                threads.Add(Environment.CurrentManagedThreadId);
                return i;
            }, true)));

            Assert.Equal(Enumerable.Range(0, 100), order);
            Assert.Equal(order, results);
            Assert.Single(threads);
            Assert.DoesNotContain(Environment.CurrentManagedThreadId, threads);
        }

        [Fact]
        public async Task AFailureReachesItsCallerOnly()
        {
            var worker = new SerialWorker("test");
            var failed = worker.Post<int>(() => throw new InvalidOperationException("database is locked"), true);
            var next = worker.Post(() => 1, true);

            var error = await Assert.ThrowsAsync<InvalidOperationException>(() => failed);
            Assert.Equal("database is locked", error.Message);
            Assert.Equal(1, await next);
        }

        [Fact]
        public void DrainFinishesWritesAndSkipsReads()
        {
            var worker = new SerialWorker("test");
            using var started = new ManualResetEventSlim();
            using var go = new ManualResetEventSlim();
            var wrote = 0;
            worker.Post(() =>
            {
                started.Set();
                go.Wait();
                return 0;
            }, false);
            started.Wait();
            var read = worker.Post(() => 0, false);
            worker.Post(() => ++wrote, true);
            worker.Post(() => ++wrote, true);

            var drained = Task.Run(() => worker.Drain(10000));
            Assert.False(drained.Wait(100));
            go.Set();

            Assert.True(drained.Result);
            Assert.Equal(2, wrote);
            Assert.True(read.IsCanceled || read.IsCompleted);
        }

        [Fact]
        public void DrainGivesUpAfterItsTimeout()
        {
            var worker = new SerialWorker("test");
            using var go = new ManualResetEventSlim();
            worker.Post(() =>
            {
                go.Wait();
                return 0;
            }, true);

            Assert.False(worker.Drain(50));
            go.Set();
            Assert.True(worker.Drain(10000));
        }
    }
}
