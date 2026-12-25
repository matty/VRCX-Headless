namespace VRCX
{
    /// <summary>
    /// Fork-only. VRChat's settings on Linux: upstream's methods in `RegistryPlayerPrefs.cs` dispatch here first, as
    /// they do to `WindowsNative.cs` on Windows. The logic is in `WineRegistry.cs`, which the tests build on its own.
    /// </summary>
    public partial class AppApiElectron
    {
        private readonly WineRegistryStore _wineRegistry =
            new WineRegistryStore(GetVRChatWinePath, () => _vrcPrefixPath);
    }
}
