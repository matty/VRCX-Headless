/**
 * Fork-only: ends a start of the app while it is already running, before it touches anything the running app uses.
 *
 * Asking for the lock is what tells the running app (`second-instance` in main.js) what this start was for.
 * `app.quit()` is not enough: before `ready` it lets the rest of startup go on, so this copy would open a window and
 * refresh the server session, which revokes the token the running app holds.
 *
 * Call it once `userData` is set, as the lock belongs to that folder.
 *
 * @param {Pick<import('electron').App, 'requestSingleInstanceLock' | 'exit'>} app
 * @param {(code: number) => void} [exitProcess] Stops the script right there, which `app.exit()` does not
 */
function exitIfAlreadyRunning(app, exitProcess = process.exit) {
    if (app.requestSingleInstanceLock()) {
        return;
    }
    console.log('Another instance is already running. Exiting.');
    app.exit(0);
    exitProcess(0);
}

module.exports = { exitIfAlreadyRunning };
