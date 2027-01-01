using System;
using System.Collections.Generic;
using Xunit;

namespace VRCX.Tests
{
    public class GameArgumentsTests
    {
        private readonly Dictionary<int, string[]> _processes = new();
        private readonly GameArguments _arguments;

        public GameArgumentsTests()
        {
            _arguments = new GameArguments(id => _processes.TryGetValue(id, out var line) ? line : []);
        }

        [Fact]
        public void Keeps_the_arguments_after_the_game_exits()
        {
            _processes[7] = ["VRChat.exe", "--profile=1", "--no-vr"];
            Assert.Equal("--profile=1 --no-vr", _arguments.Follow(7));
            _processes.Clear();
            Assert.Equal("--profile=1 --no-vr", _arguments.Follow(7));
            Assert.Equal("--profile=1 --no-vr", _arguments.Follow(0));
        }

        [Fact]
        public void Never_answers_one_games_arguments_for_another()
        {
            _processes[7] = ["VRChat.exe", "--profile=1"];
            _arguments.Follow(7);
            Assert.Equal("", _arguments.Follow(8));
            _processes[8] = ["VRChat.exe", "--profile=2"];
            Assert.Equal("--profile=2", _arguments.Follow(8));
        }

        [Fact]
        public void Reads_again_while_wine_is_still_starting_the_game()
        {
            _processes[7] = ["wine64-preloader"];
            Assert.Equal("", _arguments.Follow(7));
            _processes[7] = ["Z:\\VRChat\\VRChat.exe", "--profile=1"];
            Assert.Equal("--profile=1", _arguments.Follow(7));
        }

        [Fact]
        public void Drops_the_old_instance_from_a_windows_command_line()
        {
            _processes[7] = GameArguments.SplitWindows(
                "\"C:\\Program Files (x86)\\Steam\\VRChat\\VRChat.exe\" --profile=1 \"vrchat://launch?id=wrld_1:2\" " +
                "--startup-begin-ts=123 --midi=\"My Keyboard\"");
            Assert.Equal("--profile=1 --midi=\"My Keyboard\"", _arguments.Follow(7));
        }

        [Fact]
        public void Quotes_a_linux_argument_that_has_a_space()
        {
            _processes[7] = GameArguments.SplitLinux(
                "Z:\\home\\me\\My Games\\VRChat.exe\0--profile=1\0vrchat://launch?id=wrld_1:2\0--midi=My Keyboard\0");
            Assert.Equal("--profile=1 \"--midi=My Keyboard\"", _arguments.Follow(7));
        }

        [Fact]
        public void Reads_a_real_process()
        {
            if (!OperatingSystem.IsLinux())
                return;

            // bash's exec -a names the process as Wine does
            using var process = System.Diagnostics.Process.Start("bash",
                ["-c", "exec -a 'Z:\\VRChat\\VRChat.exe' tail -f /dev/null --pid=1"]);
            try
            {
                var arguments = new GameArguments();
                Assert.True(System.Threading.SpinWait.SpinUntil(
                    () => arguments.Follow(process.Id) == "-f /dev/null --pid=1", 5000));
            }
            finally
            {
                process.Kill();
                process.WaitForExit();
            }
        }
    }
}
