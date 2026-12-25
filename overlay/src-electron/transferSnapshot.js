/**
 * Fork-only. Where the copy of the database that `headlessTransfer.js` sends
 * to a server lives while it is sent. The copy holds the VRChat session and
 * may hold the password, so it goes into a folder of its own that only this
 * user can open, under VRCX's data folder.
 *
 * Kept free of Electron imports so it can be unit-tested.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DIR_PREFIX = 'transfer-';
/** Older versions wrote the copy straight into the temporary folder. */
const OLD_FILE = /^vrcx-transfer-\d+-\d+\.sqlite3(-journal)?$/;

/**
 * @param {string} vrcxPath VRCX's data folder
 * @returns {{ file: string; remove: () => void }}
 */
function createSnapshotPlace(vrcxPath) {
    // mkdtemp makes the folder with mode 0700
    const dir = fs.mkdtempSync(path.join(vrcxPath, DIR_PREFIX));
    return {
        file: path.join(dir, 'VRCX.sqlite3'),
        remove: () => fs.rmSync(dir, { recursive: true, force: true })
    };
}

/**
 * Removes the copies left by an app that was killed while it sent one. Only for
 * the instance that holds the single-instance lock: another may be sending one.
 *
 * @param {string} vrcxPath
 * @param {string} [tmpDir]
 */
function removeLeftoverSnapshots(vrcxPath, tmpDir = os.tmpdir()) {
    /** @type {[string, (entry: fs.Dirent) => boolean][]} */
    const places = [
        [vrcxPath, (entry) => entry.isDirectory() && /^transfer-[A-Za-z0-9]{6}$/.test(entry.name)],
        [tmpDir, (entry) => entry.isFile() && OLD_FILE.test(entry.name)]
    ];
    for (const [dir, isLeftover] of places) {
        try {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true }).filter(isLeftover)) {
                const leftover = path.join(dir, entry.name);
                if (process.getuid && fs.lstatSync(leftover).uid !== process.getuid()) {
                    continue;
                }
                fs.rmSync(leftover, { recursive: true, force: true });
                console.log('Removed a database copy left by an interrupted transfer:', leftover);
            }
        } catch (err) {
            console.error('Failed to remove a database copy left by an interrupted transfer:', err);
        }
    }
}

module.exports = { createSnapshotPlace, removeLeftoverSnapshots };
