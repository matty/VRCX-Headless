using System;
using System.IO;
using Xunit;

namespace VRCX.Tests
{
    public class ProtonWineTests : IDisposable
    {
        private readonly string _root = Directory.CreateTempSubdirectory("vrcx-proton-").FullName;

        public void Dispose() => Directory.Delete(_root, true);

        private string Prefix(string distFolder)
        {
            var compatData = Path.Join(_root, "steamapps/compatdata/438100");
            Directory.CreateDirectory(Path.Join(compatData, "pfx"));
            if (distFolder != null)
                File.WriteAllText(Path.Join(compatData, "config_info"),
                    $"10.0-200\n{distFolder}/share/fonts/\n{distFolder}/lib/\n/home/me/.steam/steam\n1700000000\n");
            return Path.Join(compatData, "pfx");
        }

        private string Wine(string distFolder, string bin = "bin")
        {
            Directory.CreateDirectory(Path.Join(distFolder, bin));
            var wine = Path.Join(distFolder, bin, "wine");
            File.WriteAllText(wine, "");
            return wine;
        }

        [Theory]
        [InlineData("Proton 9.0 (Beta)/files", "bin")]
        [InlineData("Proton 7.0/dist", "bin")]
        [InlineData("Proton 10.0/files", "bin-wow64")]
        public void Finds_the_proton_that_made_the_prefix(string folder, string bin)
        {
            // Proton runs only on Linux, and the paths it records start with '/'.
            if (OperatingSystem.IsWindows())
                return;

            var dist = Path.Join(_root, "steamapps/common", folder);
            var wine = Wine(dist, bin);
            Assert.Equal(wine, ProtonWine.FindForPrefix(Prefix(dist)));
            Assert.Equal(wine, ProtonWine.FindForPrefix(Prefix(dist) + "/"));
        }

        [Fact]
        public void Finds_nothing_without_a_prefix_a_record_or_the_recorded_build()
        {
            Assert.Null(ProtonWine.FindForPrefix(null));
            Assert.Null(ProtonWine.FindForPrefix(Prefix(null)));
            Assert.Null(ProtonWine.FindForPrefix(Prefix(Path.Join(_root, "uninstalled/files"))));
        }
    }
}
