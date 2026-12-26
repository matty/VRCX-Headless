/**
 * Fork-only: the menu of the app's taskbar button on Windows, its jump list, with the tray menu's shortcuts
 * (trayMenu.js) in it.
 *
 * Windows draws it, and keeps it while the app is closed. Picking an entry starts the app once more with an argument
 * naming it, which the running app takes over (`second-instance` in main.js) or a closed one starts with.
 */
const PICK_ARGUMENT = '--vrcx-pick=';

/** `appId` in electron-builder.config.js, which the installer gives the shortcuts: a pinned one shows the same list. */
const APP_ID = 'app.vrcx';

/** @typedef {import('./trayMenu').Model} Model */

/**
 * @param {string[]} commandLine
 * @returns {string} The entry's id, or nothing
 */
function pickedIn(commandLine) {
    const argument = commandLine.find((arg) => arg.startsWith(PICK_ARGUMENT));
    try {
        return argument ? decodeURIComponent(argument.slice(PICK_ARGUMENT.length)) : '';
    } catch {
        return '';
    }
}

/**
 * For a restart: it must not do again what the app was once started for.
 *
 * @param {string[]} args
 */
const withoutPick = (args) => args.filter((arg) => !arg.startsWith(PICK_ARGUMENT));

/**
 * @param {Model} model
 * @param {string} program
 * @returns {import('electron').JumpListCategory[]}
 */
function jumpList(model, program) {
    const categories = model.groups
        .filter((group) => group.taskbar)
        .map((group) => ({
            name: group.label,
            items: group.items.map((item) => ({
                type: /** @type {const} */ ('task'),
                title: item.under ? `${item.under} ${item.label}` : item.label,
                program,
                args: PICK_ARGUMENT + encodeURIComponent(item.id),
                iconPath: program,
                iconIndex: 0
            })),
            isFolders: group.items.some((item) => item.under)
        }));
    // Windows cuts named categories short when they are long together, but always shows its own "Tasks" whole.
    return [
        ...categories
            .filter((category) => !category.isFolders)
            .map(({ name, items }) => ({ type: /** @type {const} */ ('custom'), name, items })),
        {
            type: /** @type {const} */ ('tasks'),
            items: categories.filter((category) => category.isFolders).flatMap((category) => category.items)
        }
    ];
}

/**
 * Windows leaves out a whole named category when a shortcut the user has just removed from it is put back.
 *
 * @param {import('electron').JumpListCategory[]} categories
 * @param {import('electron').JumpListItem[]} removed
 */
function withoutRemoved(categories, removed) {
    const gone = new Set(removed.map((item) => item.args));
    return categories
        .map((category) =>
            category.type === 'custom'
                ? { ...category, items: category.items.filter((item) => !gone.has(item.args)) }
                : category
        )
        .filter((category) => category.items.length > 0);
}

/**
 * @param {{ app: import('electron').App; platform: string; program?: string }} options
 * @returns {(model: Model | null) => void} Puts the menu's entries on the taskbar button; none takes them off
 */
function createTaskbarMenu({ app, platform, program = process.execPath }) {
    // Run from source, the program is Electron itself, which would not know what to start.
    if (platform !== 'win32' || !app.isPackaged) {
        return () => {};
    }
    app.setAppUserModelId(APP_ID);
    let shown = '';
    return (model) => {
        const all = model ? jumpList(model, program) : null;
        const next = JSON.stringify(all);
        if (next === shown) {
            return;
        }
        shown = next;
        const categories = all && withoutRemoved(all, app.getJumpListSettings().removedItems);
        const result = app.setJumpList(categories);
        if (categories && result === 'customCategoryAccessDeniedError') {
            // Windows' "recently opened items" setting is off, which rules out named categories.
            app.setJumpList([{ type: 'tasks', items: categories.flatMap((category) => category.items ?? []) }]);
        } else if (result !== 'ok') {
            console.error('Failed to fill the taskbar menu:', result);
        }
    };
}

module.exports = { APP_ID, createTaskbarMenu, jumpList, pickedIn, withoutPick };
