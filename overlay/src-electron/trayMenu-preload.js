/** Preload for the styled tray menu (trayMenu.js): what to draw comes in, its height and what was picked go out. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vrcxTrayMenu', {
    onShow: (callback) => ipcRenderer.on('tray-menu-show', (_event, menu) => callback(menu)),
    drawn: (height) => ipcRenderer.send('tray-menu-drawn', height),
    onPlaced: (callback) => ipcRenderer.on('tray-menu-placed', () => callback()),
    painted: () => ipcRenderer.send('tray-menu-painted'),
    pick: (id) => ipcRenderer.send('tray-menu-picked', id)
});
