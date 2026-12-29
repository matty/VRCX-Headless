/**
 * The look of the version-mismatch screen (`version-mismatch-prompt.ts`): that of the connection screens
 * (`setup.html`, docs/new-ui.md). Plain markup with a stylesheet of its own, since it can come before the app has
 * mounted and must work when the app cannot. No translations, for the same reason.
 */
export const MISMATCH_PROMPT_ID = 'vrcx-version-mismatch';

/**
 * Every rule hangs on the id, which outranks the app's own. The colours are the New UI's, light then dark:
 * `setupScreen.test.js` holds them to its stylesheet. They follow the theme the app has set, or the system's before
 * it has set one.
 */
const STYLES = `
#${MISMATCH_PROMPT_ID} {
    color-scheme: light dark;
    --background: light-dark(#f3f3f3, #141414);
    --foreground: light-dark(#151515, #f2f2f2);
    --card: light-dark(#ffffff, #1e1e1e);
    --secondary: light-dark(#e2e2e2, #2c2c2c);
    --secondary-hover: light-dark(#d3d3d3, #353535);
    --muted-foreground: light-dark(#535353, #a9a9a9);
    --border: light-dark(#d3d3d3, #353535);
    --primary: light-dark(#151515, #f2f2f2);
    --primary-foreground: light-dark(#ffffff, #151515);
    --sidebar: light-dark(#e0e0e0, #080808);
    --destructive: light-dark(#c10007, #ff6467);
    --status-online: light-dark(#4b8a00, #8fe04a);
    /* The window's title bar takes --sidebar, whatever page style the app has. */
    --window-bar: initial;
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    display: flex;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 24px 16px;
    border: 0;
    overflow: auto;
    background: var(--background);
    color: var(--foreground);
    font: 14px/20px 'Inter Variable', Inter, 'Segoe UI', system-ui, -apple-system, sans-serif;
    pointer-events: auto;
}
:root[data-theme] #${MISMATCH_PROMPT_ID} {
    color-scheme: light;
}
:root.dark #${MISMATCH_PROMPT_ID} {
    color-scheme: dark;
}
/* Below the window's own title bar (src-electron/windowFrame.js). */
:root[data-own-frame] #${MISMATCH_PROMPT_ID} {
    padding-top: 60px;
}
#${MISMATCH_PROMPT_ID} {
    .screen {
        display: flex;
        flex-direction: column;
        gap: 12px;
        width: 100%;
        max-width: 440px;
        margin: auto;
    }
    .heading {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-bottom: 4px;
    }
    .heading img {
        flex: none;
        width: 40px;
        height: 40px;
    }
    h1 {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        line-height: 28px;
        letter-spacing: -0.025em;
    }
    p {
        margin: 0;
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .muted {
        color: var(--muted-foreground);
    }
    .small {
        font-size: 12px;
        line-height: 16px;
    }
    .panel {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 16px;
        border-radius: 6px;
        background: var(--card);
    }
    /* As a group of settings: a name at the left, its value at the right, a line between rows. */
    .versions {
        gap: 0;
        margin: 0;
        padding: 0 16px;
    }
    .versions > div {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 12px 0;
    }
    .versions > div + div {
        border-top: 1px solid var(--border);
    }
    .versions dt {
        font-weight: 500;
    }
    .versions dd {
        margin: 0;
        min-width: 0;
        overflow-wrap: anywhere;
        text-align: right;
    }
    .version {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
    }
    .status {
        display: flex;
        align-items: flex-start;
        gap: 10px;
    }
    .status p {
        flex: 1;
    }
    .status[data-tone='bad'] p {
        color: var(--destructive);
    }
    .percent {
        color: var(--muted-foreground);
        font-variant-numeric: tabular-nums;
    }
    .mark {
        display: none;
        flex: none;
        box-sizing: border-box;
        border-radius: 50%;
    }
    .status[data-tone='good'] .mark {
        display: block;
        width: 8px;
        height: 8px;
        margin-top: 6px;
        background: var(--status-online);
    }
    .status[data-tone='busy'] .mark {
        display: block;
        width: 14px;
        height: 14px;
        margin-top: 3px;
        border: 2px solid var(--border);
        border-top-color: var(--foreground);
        animation: vrcx-version-mismatch-turn 900ms linear infinite;
    }
    progress {
        display: block;
        width: 100%;
        height: 6px;
        border: 0;
        border-radius: 4px;
        overflow: hidden;
        appearance: none;
        background: var(--secondary);
    }
    progress::-webkit-progress-bar {
        background: var(--secondary);
    }
    progress::-webkit-progress-value {
        border-radius: 4px;
        background: var(--primary);
    }
    pre {
        margin: 6px 0 0;
        padding: 10px 12px;
        border-radius: 4px;
        background: var(--secondary);
        font: 12px/18px ui-monospace, Consolas, monospace;
        white-space: pre-wrap;
        user-select: all;
    }
    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }
    .actions:empty {
        display: none;
    }
    .actions button {
        flex: 1 1 auto;
        height: 36px;
        padding: 0 14px;
        border: 0;
        border-radius: 4px;
        background: var(--secondary);
        color: var(--foreground);
        font: inherit;
        font-weight: 500;
        white-space: nowrap;
        cursor: pointer;
    }
    .actions button:hover {
        background: var(--secondary-hover);
    }
    /* The one thing to do: a row of its own. */
    .actions .primary {
        flex-basis: 100%;
        background: var(--primary);
        color: var(--primary-foreground);
    }
    .actions .primary:hover {
        background: color-mix(in srgb, var(--primary) 88%, var(--card));
    }
    .actions button:focus-visible {
        outline: 2px solid var(--primary);
        outline-offset: 2px;
    }
    [hidden] {
        display: none;
    }
}
@keyframes vrcx-version-mismatch-turn {
    to {
        rotate: 360deg;
    }
}
@media (prefers-reduced-motion: reduce) {
    #${MISMATCH_PROMPT_ID} .status .mark {
        animation: none;
    }
}
`;

/** @param className Styled above */
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
}

/** @param style `primary` for the one thing to do, `secondary` for every other way on */
export function button(text: string, style: 'primary' | 'secondary', onClick: () => void) {
    const node = element('button', style, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
}

function versionRow(label: string, version: string, note: string) {
    const row = element('div');
    const value = element('dd');
    value.append(element('div', 'version', version || 'Unknown'));
    if (note) {
        value.append(element('div', 'muted small', note));
    }
    row.append(element('dt', '', label), value);
    return row;
}

/**
 * Keeps the window's own title bar (src-electron/windowFrame.js) on `overlay` while that is up. A modal leaves
 * everything outside it dead, and the window could then be neither moved nor closed.
 *
 * @returns Puts the bar back on the page
 */
function borrowTitleBar(overlay: HTMLElement) {
    const observer = new MutationObserver(take);
    function take() {
        if (!overlay.isConnected) {
            observer.disconnect();
            return;
        }
        overlay.prepend(...document.querySelectorAll('body > .window-title-bar, body > .window-buttons'));
    }
    take();
    // The main process draws it once the page has loaded, which can be after this.
    observer.observe(document.body, { childList: true });
    return () => {
        observer.disconnect();
        document.body.prepend(...overlay.querySelectorAll('.window-title-bar, .window-buttons'));
    };
}

export type StatusTone = 'plain' | 'busy' | 'good' | 'bad';

export function createMismatchCard() {
    // A modal of the browser's own: above everything, and the rest of the page takes neither clicks nor the keyboard.
    // The app's dialogs do the same to what is outside them, so an open one would otherwise leave this one dead: they
    // switch off `pointer-events` on the body, and hide all but `aria-live` elements from screen readers.
    const overlay = element('dialog');
    overlay.setAttribute('aria-live', 'off');
    // Escape does not close it.
    overlay.setAttribute('closedby', 'none');
    overlay.addEventListener('cancel', (event) => event.preventDefault());
    overlay.id = MISMATCH_PROMPT_ID;
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', `${MISMATCH_PROMPT_ID}-title`);
    overlay.setAttribute('aria-describedby', `${MISMATCH_PROMPT_ID}-text`);

    // On the page only while the screen is, and not inside it, where it would count as its text.
    const styles = element('style', '', STYLES);

    const icon = element('img');
    icon.src = new URL('../../vrcx-patched/images/VRCX.png', import.meta.url).href;
    icon.alt = '';
    const title = element('h1');
    title.id = `${MISMATCH_PROMPT_ID}-title`;
    const heading = element('header', 'heading');
    heading.append(icon, title);
    const text = element('p', 'muted');
    text.id = `${MISMATCH_PROMPT_ID}-text`;

    const versions = element('dl', 'panel versions');

    const status = element('div', 'status');
    const mark = element('span', 'mark');
    mark.setAttribute('aria-hidden', 'true');
    const statusText = element('p');
    statusText.setAttribute('role', 'status');
    const percentText = element('span', 'percent');
    percentText.setAttribute('aria-hidden', 'true');
    status.append(mark, statusText, percentText);
    const bar = element('progress');
    bar.max = 100;
    bar.setAttribute('aria-label', 'Download');
    const extra = element('div');
    const actions = element('div', 'actions');
    const panel = element('section', 'panel');
    panel.append(status, bar, extra, actions);

    status.hidden = true;
    bar.hidden = true;
    extra.hidden = true;

    const screen = element('div', 'screen');
    screen.append(heading, text, versions, panel);
    overlay.append(screen);
    let returnTitleBar: (() => void) | null = null;

    return {
        overlay,
        show() {
            document.head.append(styles);
            document.body.append(overlay);
            returnTitleBar = borrowTitleBar(overlay);
            // Not in jsdom.
            overlay.showModal?.();
        },
        close() {
            returnTitleBar?.();
            overlay.remove();
            styles.remove();
        },
        setTitle(value: string) {
            title.textContent = value;
        },
        setText(value: string) {
            text.textContent = value;
        },
        setVersions(app: string, server: string, behind: 'app' | 'server' | null) {
            const note = (side: string) => (behind === null ? '' : behind === side ? 'Needs an update' : 'Newer');
            versions.replaceChildren(
                versionRow('This app', app, note('app')),
                versionRow('Your server', server, note('server'))
            );
        },
        /** @param percent How far a download is, for a bar under the text */
        setStatus(value: string, tone: StatusTone = 'plain', percent: number | null = null) {
            status.hidden = !value;
            status.dataset.tone = tone;
            // Set only when it changes, so a screen reader is not told the same again.
            if (statusText.textContent !== value) {
                statusText.textContent = value;
            }
            percentText.textContent = percent === null ? '' : `${percent}%`;
            bar.hidden = percent === null;
            bar.value = percent ?? 0;
        },
        /** A command to run on the server's machine, or nothing. */
        setCommand(intro: string, command = '') {
            extra.hidden = !command;
            extra.replaceChildren(element('div', 'muted small', intro), element('pre', '', command));
        },
        /** Shows these buttons instead, with the keyboard on the first. */
        setActions(...buttons: HTMLButtonElement[]) {
            actions.replaceChildren(...buttons);
            buttons[0]?.focus();
        }
    };
}

export type MismatchCard = ReturnType<typeof createMismatchCard>;
