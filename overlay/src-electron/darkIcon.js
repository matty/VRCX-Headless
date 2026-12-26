/**
 * Fork-only: which of the app's two icons this device shows, the light one unless the user picked the dark one in
 * Settings > Interface. The page keeps the choice (src/shared/utils/darkIcon.js) and reports it here, where it is
 * stored too, so that the tray and the window have the right icon from the next start on.
 */

const DARK_ICON_STORAGE_KEY = 'VRCXHeadless_DarkIcon';

/**
 * @param {{ Get(key: string): string }} storage
 * @param {string} [name] The light icon's file name without its extension, `VRCX_notify_blue` say
 */
function iconName(storage, name = 'VRCX') {
    return storage.Get(DARK_ICON_STORAGE_KEY) === 'true' ? name.replace(/^VRCX/, 'VRCX_dark') : name;
}

/**
 * @param {{
 *     ipcMain: Pick<import('electron').IpcMain, 'handle'>;
 *     getVRCXStorage: () => { Get(key: string): string; Set(key: string, value: string): unknown };
 *     onChange: () => void;
 * }} options
 */
function registerDarkIcon({ ipcMain, getVRCXStorage, onChange }) {
    ipcMain.handle('vrcx-dark-icon-set', (_event, dark) => {
        const storage = getVRCXStorage();
        const value = String(dark === true);
        if ((storage.Get(DARK_ICON_STORAGE_KEY) || 'false') !== value) {
            storage.Set(DARK_ICON_STORAGE_KEY, value);
            onChange();
        }
    });
}

module.exports = { DARK_ICON_STORAGE_KEY, iconName, registerDarkIcon };
