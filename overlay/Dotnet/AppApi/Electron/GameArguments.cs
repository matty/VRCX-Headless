using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace VRCX
{
    /// <summary>
    /// Fork-only. The arguments the running VRChat was started with, kept after it exits so that a relaunch after a
    /// crash can use them. The CefSharp build reads them in its own GameHandler.cs, which this build does not have.
    /// </summary>
    public class GameArguments
    {
        private readonly Func<int, string[]> _readCommandLine;
        private int _processId;
        private string _arguments = string.Empty;

        public GameArguments() : this(ReadCommandLine)
        {
        }

        public GameArguments(Func<int, string[]> readCommandLine)
        {
            _readCommandLine = readCommandLine;
        }

        /// <param name="processId">The running VRChat, or 0 when it is not running.</param>
        /// <returns>Its arguments, or those of the last one seen. Empty when they could not be read.</returns>
        public string Follow(int processId)
        {
            if (processId == _processId)
                return _arguments;
            if (processId == 0)
            {
                _processId = 0;
                return _arguments;
            }

            var arguments = Select(_readCommandLine(processId));
            // Not remembered when unreadable, so the next call tries again. Never the previous game's: they may be
            // another account's.
            if (arguments != null)
                _processId = processId;
            _arguments = arguments ?? string.Empty;
            return _arguments;
        }

        /// <returns>Null when the command line does not name VRChat, as while Wine is still starting it.</returns>
        private static string Select(string[] commandLine)
        {
            var exe = Array.FindIndex(commandLine,
                part => part.Trim('"').EndsWith("VRChat.exe", StringComparison.OrdinalIgnoreCase));
            if (exe < 0)
                return null;

            // The old instance's link and start time do not belong to the next launch.
            return string.Join(" ", commandLine.Skip(exe + 1)
                .Where(argument => !argument.Contains("vrchat://", StringComparison.OrdinalIgnoreCase) &&
                                   !argument.StartsWith("--startup-begin-ts=", StringComparison.Ordinal)));
        }

        private static string[] ReadCommandLine(int processId)
        {
            if (OperatingSystem.IsWindows())
                return SplitWindows(WinApi.GetProcessCommandLine(processId) ?? string.Empty);

            try
            {
                return SplitLinux(File.ReadAllText($"/proc/{processId}/cmdline"));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                return [];
            }
        }

        /// <summary>Quotes stay on, as the parts are joined into a command line again.</summary>
        public static string[] SplitWindows(string commandLine)
        {
            return Regex.Matches(commandLine, "(?:\"[^\"]*\"|[^\\s\"])+").Select(match => match.Value).ToArray();
        }

        /// <summary>Linux gives the parts without quotes, so one with a space gets them back.</summary>
        public static string[] SplitLinux(string commandLine)
        {
            return commandLine.Split('\0', StringSplitOptions.RemoveEmptyEntries)
                .Select(part => part.Any(char.IsWhiteSpace) ? $"\"{part.Replace("\"", "\\\"")}\"" : part)
                .ToArray();
        }
    }
}
