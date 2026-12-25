using System;
using System.IO;

namespace VRCX
{
    /// <summary>
    /// Fork-only. Finds the Wine of the Proton build that made VRChat's prefix.
    /// </summary>
    public static class ProtonWine
    {
        private const string FontsFolder = "/share/fonts";

        /// <summary>
        /// Proton records its own folders in <c>config_info</c>, beside the prefix, each time it sets
        /// the prefix up. That names the build for Valve's Protons too, whose folder names Steam's
        /// config does not give, and when no compatibility tool is chosen for VRChat.
        /// </summary>
        /// <returns>Null when there is no prefix, no record, or the recorded build is gone.</returns>
        public static string FindForPrefix(string prefixPath)
        {
            if (string.IsNullOrEmpty(prefixPath))
                return null;

            var infoPath = Path.Join(Path.GetDirectoryName(prefixPath.TrimEnd('/')), "config_info");
            if (!File.Exists(infoPath))
                return null;

            foreach (var line in File.ReadLines(infoPath))
            {
                // e.g. ".../common/Proton 9.0 (Beta)/files/share/fonts/"; older builds have dist/ for files/
                var end = line.IndexOf(FontsFolder, StringComparison.Ordinal);
                if (end <= 0 || line[0] != '/')
                    continue;

                foreach (var bin in new[] { "bin", "bin-wow64" })
                {
                    var winePath = Path.Join(line[..end], bin, "wine");
                    if (File.Exists(winePath))
                        return winePath;
                }
            }

            return null;
        }
    }
}
