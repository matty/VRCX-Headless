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
 * One argument of an `Exec=` line, quoted when it has to be, as the desktop
 * entry specification asks: a path with a space would otherwise be read as two.
 *
 * @param {string} argument
 * @returns {string}
 */
function quoteExecArgument(argument) {
    const escaped = argument.replaceAll('%', '%%');
    if (!/[\s"'\\><~|&;$*?#()`]/.test(escaped)) {
        return escaped;
    }
    // Quoting takes one backslash and the file's own string escape another.
    return `"${escaped.replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\')}"`;
}

/**
 * What an `Exec=` line starts with when a CA certificate was imported.
 *
 * @param {string} caCertPath
 * @returns {string}
 */
function caCertPrefix(caCertPath) {
    return `env ${quoteExecArgument(`NODE_EXTRA_CA_CERTS=${caCertPath}`)} `;
}

/**
 * @param {string} contents The desktop file
 * @param {string} caCertPath
 * @param {boolean} hasCaCert
 * @returns {string}
 */
function withCaCert(contents, caCertPath, hasCaCert) {
    const prefix = caCertPrefix(caCertPath);
    // How versions before the quoting wrote it.
    const unquoted = `env NODE_EXTRA_CA_CERTS=${caCertPath} `;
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
            const written = [prefix, unquoted].find((p) => command.startsWith(p)) ?? '';
            const bare = command.slice(written.length);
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

module.exports = { caCertPrefix, quoteExecArgument, refreshLauncherCaCert, withCaCert };
