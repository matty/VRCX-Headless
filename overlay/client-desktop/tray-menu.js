/* Draws the tray menu on Windows from what src-electron/trayMenu.js sends, and reports what was picked. */
const STATUS_COLOURS = {
    'join me': '--status-joinme',
    active: '--status-online',
    'ask me': '--status-askme',
    busy: '--status-busy'
};
const ROLES = { list: 'menuitem', choices: 'menuitemradio', switches: 'menuitemcheckbox' };

const menu = document.getElementById('menu');
const buttons = () => /** @type {HTMLElement[]} */ ([...menu.querySelectorAll('button')]);

function element(tag, className, content = '') {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    node.textContent = content;
    return node;
}

function drawItem(item, layout) {
    const button = element('button');
    button.dataset.id = item.id;
    button.setAttribute('role', ROLES[layout] ?? ROLES.list);
    if (layout !== 'list') {
        button.setAttribute('aria-checked', String(item.checked === true));
    }
    if (STATUS_COLOURS[item.status]) {
        const dot = element('span', 'dot');
        dot.style.background = `var(${STATUS_COLOURS[item.status]})`;
        button.append(dot);
    }
    button.append(element('span', 'label', item.label));
    if (item.badge) {
        button.append(element('span', 'badge', item.badge));
    }
    if (layout === 'switches') {
        button.append(element('span', 'switch'));
    }
    return button;
}

/** Who is signed in, all of it one button that opens the window. */
function drawHeader({ title, subtitle, open }) {
    const header = element('button', 'header');
    header.dataset.id = open.id;
    header.setAttribute('role', ROLES.list);
    const picture = document.createElement('img');
    picture.src = '../images/VRCX.png';
    picture.alt = '';
    const words = element('span', 'words');
    words.append(element('strong', '', title));
    if (subtitle) {
        words.append(element('small', '', subtitle));
    }
    words.append(element('span', 'open', open.label));
    header.append(picture, words);
    return header;
}

function drawGroup({ label, layout, items }) {
    const section = element('section');
    if (label) {
        section.append(element('h2', '', label));
    }
    const list = element('div', layout);
    let named = null;
    for (const item of items) {
        if (!item.under) {
            list.append(drawItem(item, layout));
            continue;
        }
        if (named?.dataset.name !== item.under) {
            named = element('div', 'named');
            named.dataset.name = item.under;
            named.setAttribute('role', 'group');
            named.setAttribute('aria-label', item.under);
            named.append(element('span', 'label', item.under));
            list.append(named);
        }
        named.append(drawItem(item, layout));
    }
    section.append(list);
    return section;
}

window.vrcxTrayMenu.onShow((content) => {
    for (const [name, value] of Object.entries(content.look)) {
        document.documentElement.style.setProperty(name, value);
    }
    menu.replaceChildren(drawHeader(content), ...content.groups.map(drawGroup));
    menu.scrollTop = 0;
    menu.focus();
    // Its whole height, also when the window is still too low for it: the border is not in scrollHeight.
    window.vrcxTrayMenu.drawn(menu.scrollHeight + 2);
});

// The window has its size: say so once it has been drawn, which is by the second frame from here.
window.vrcxTrayMenu.onPlaced(() =>
    requestAnimationFrame(() => requestAnimationFrame(() => window.vrcxTrayMenu.painted()))
);

menu.addEventListener('click', (event) => {
    const button = /** @type {HTMLElement} */ (event.target).closest('button');
    if (button) {
        window.vrcxTrayMenu.pick(button.dataset.id);
    }
});
// One highlight for the pointer and the keyboard, as in the system's menus.
menu.addEventListener('pointermove', (event) => {
    /** @type {HTMLElement} */ (event.target).closest('button')?.focus();
});
menu.addEventListener('pointerleave', () => menu.focus());
document.addEventListener('keydown', (event) => {
    const all = buttons();
    const at = all.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    const targets = {
        ArrowDown: (at + 1) % all.length,
        ArrowUp: at <= 0 ? all.length - 1 : at - 1,
        Home: 0,
        End: all.length - 1
    };
    if (event.key === 'Escape') {
        window.vrcxTrayMenu.pick('');
    } else if (event.key in targets) {
        event.preventDefault();
        all[targets[event.key]].focus();
    }
});
