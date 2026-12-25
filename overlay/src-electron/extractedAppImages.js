/**
 * Fork-only. A launch through `--appimage-extract-and-run` unpacks the app to
 * `/tmp/appimage_extracted_<hash of the AppImage>` (about 440 MB) and the
 * folder outlives the process, so every update left another one behind. This
 * removes the ones older versions left.
 *
 * Other apps' AppImages unpack to the same names, so a folder is removed only
 * when it holds this app's own desktop file, belongs to this user, is not the
 * one this process runs from, and no process runs from it.
 *
 * Kept free of Electron imports so it can be unit-tested.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR_NAME = /^appimage_extracted_[0-9a-f]+$/;
const OWN_FILE = 'VRCX-Headless.desktop';
/** A folder touched this recently may still be being unpacked by another launch. */
const MIN_AGE_MS = 10 * 60 * 1000;

/**
 * @param {string} procDir
 * @returns {string[]} The executables of the running processes this user can see
 */
function runningExecutables(procDir) {
    const executables = [];
    for (const pid of fs.readdirSync(procDir)) {
        if (!/^\d+$/.test(pid)) {
            continue;
        }
        try {
            executables.push(fs.readlinkSync(path.join(procDir, pid, 'exe')));
        } catch {
            // ended meanwhile, or another user's
        }
    }
    return executables;
}

/**
 * @param {{ execPath?: string; tmpDir?: string; procDir?: string; now?: number }} [options]
 * @returns {Promise<string[]>} The folders removed
 */
async function removeOldExtractions({
    execPath = process.execPath,
    tmpDir = os.tmpdir(),
    procDir = '/proc',
    now = Date.now()
} = {}) {
    const removed = [];
    try {
        const candidates = fs
            .readdirSync(tmpDir)
            .filter((name) => DIR_NAME.test(name))
            .map((name) => path.join(tmpDir, name))
            .filter((dir) => {
                const stat = fs.lstatSync(dir);
                return (
                    stat.isDirectory() &&
                    stat.uid === process.getuid?.() &&
                    now - stat.mtimeMs > MIN_AGE_MS &&
                    fs.existsSync(path.join(dir, OWN_FILE))
                );
            });
        if (candidates.length === 0) {
            return removed;
        }
        const inUse = [execPath, ...runningExecutables(procDir)];
        for (const dir of candidates) {
            if (inUse.some((executable) => executable.startsWith(dir + path.sep))) {
                continue;
            }
            await fs.promises.rm(dir, { recursive: true, force: true });
            removed.push(dir);
        }
    } catch (err) {
        console.error('Failed to remove an older version left in the temporary folder:', err);
    }
    return removed;
}

module.exports = { removeOldExtractions };
