/**
 * Fork-only. Keeps the launcher entry's `Exec=` line in step with the custom
 * CA certificate: `updateDesktopFile()` (main.js) writes the line once, when
 * the app is installed, so a certificate imported or removed later never
 * reached it. Only the certificate part of the line is changed, which keeps
 * anything the user added to it, such as `--x11`.
 *
 * Kept free of Electron imports so it can be unit-tested.
 */
const fs = require('fs');

/**
 * @param {string} contents The desktop file
 * @param {string} caCertPath
 * @param {boolean} hasCaCert
 * @returns {string}
 */
function withCaCert(contents, caCertPath, hasCaCert) {
    const prefix = `env NODE_EXTRA_CA_CERTS=${caCertPath} `;
    let inMainGroup = false;
    return contents
        .split('\n')
        .map((line) => {
            if (line.startsWith('[')) {
                inMainGroup = line.trim() === '[Desktop Entry]';
            }
            if (!inMainGroup || !line.startsWith('Exec=')) {
                return line;
            }
            const command = line.slice('Exec='.length);
            const bare = command.startsWith(prefix) ? command.slice(prefix.length) : command;
            return `Exec=${hasCaCert ? prefix : ''}${bare}`;
        })
        .join('\n');
}

/**
 * Does nothing when the app has no launcher entry.
 *
 * @param {string} desktopFilePath
 * @param {string} caCertPath
 */
function refreshLauncherCaCert(desktopFilePath, caCertPath) {
    try {
        if (!fs.existsSync(desktopFilePath)) {
            return;
        }
        const contents = fs.readFileSync(desktopFilePath, 'utf8');
        const updated = withCaCert(contents, caCertPath, fs.existsSync(caCertPath));
        if (updated !== contents) {
            fs.writeFileSync(desktopFilePath, updated);
            console.log('Updated the CA certificate in', desktopFilePath);
        }
    } catch (err) {
        console.error('Failed to update the launcher entry:', err);
    }
}

module.exports = { refreshLauncherCaCert, withCaCert };
