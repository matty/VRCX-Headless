/**
 * The look of the version-mismatch screen (`version-mismatch-prompt.ts`): plain markup and inline styles, since it can
 * come before the app has mounted and must work when the app cannot. No translations, for the same reason.
 */
export const MISMATCH_PROMPT_ID = 'vrcx-version-mismatch';

const COLOURS = {
    page: '#101012',
    card: '#18181b',
    tile: '#232327',
    line: '#34343a',
    text: '#fafafa',
    quiet: '#a1a1aa',
    behind: '#fbbf24',
    good: '#4ade80',
    bad: '#f87171'
};

export function element(tag: string, style: string, text = '') {
    const node = document.createElement(tag);
    node.style.cssText = style;
    node.textContent = text;
    return node;
}

const BUTTON_STYLES = {
    /** The one thing to do: a row of its own. */
    primary: `flex:1 0 100%;padding:11px 16px;background:${COLOURS.text};color:${COLOURS.card};border:1px solid ${COLOURS.text};font-weight:600`,
    /** An alternative, below it. */
    secondary: `flex:1 1 0;padding:8px 12px;background:transparent;color:${COLOURS.text};border:1px solid ${COLOURS.line}`,
    /** The way out: kept quiet, below the rest. */
    link: `flex:1 0 100%;padding:4px;background:transparent;color:${COLOURS.quiet};border:0;text-decoration:underline`
};

export function button(text: string, style: keyof typeof BUTTON_STYLES, onClick: () => void) {
    const node = element(
        'button',
        `border-radius:8px;font:inherit;cursor:pointer;white-space:nowrap;${BUTTON_STYLES[style]}`,
        text
    ) as HTMLButtonElement;
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
}

/** One of the two versions side by side. `behind` marks the one that has to change. */
function versionTile(label: string, version: string, behind: boolean, note: string) {
    const tile = element(
        'div',
        `flex:1 1 0;min-width:0;padding:12px 14px;border-radius:10px;background:${COLOURS.tile};` +
            `border:1px solid ${behind ? COLOURS.behind : COLOURS.line}`
    );
    tile.append(
        element('div', `font-size:12px;color:${COLOURS.quiet}`, label),
        element('div', 'font-size:16px;font-weight:600;overflow-wrap:anywhere', version || 'Unknown'),
        element('div', `font-size:12px;color:${behind ? COLOURS.behind : COLOURS.quiet}`, note)
    );
    return tile;
}

export type StatusTone = 'plain' | 'busy' | 'good' | 'bad';

export function createMismatchCard() {
    // A modal of the browser's own: above everything, and the rest of the page takes neither clicks nor the keyboard.
    // The app's dialogs do the same to what is outside them, so an open one would otherwise leave this one dead: they
    // switch off `pointer-events` on the body, and hide all but `aria-live` elements from screen readers.
    const overlay = element(
        'dialog',
        `position:fixed;inset:0;z-index:2147483647;display:flex;overflow:auto;padding:24px;background:${COLOURS.page};` +
            `color:${COLOURS.text};font:14px/1.5 system-ui,sans-serif;pointer-events:auto;box-sizing:border-box;` +
            'width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0'
    ) as HTMLDialogElement;
    overlay.setAttribute('aria-live', 'off');
    // Escape does not close it.
    overlay.setAttribute('closedby', 'none');
    overlay.addEventListener('cancel', (event) => event.preventDefault());
    overlay.id = MISMATCH_PROMPT_ID;
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', `${MISMATCH_PROMPT_ID}-title`);
    overlay.setAttribute('aria-describedby', `${MISMATCH_PROMPT_ID}-text`);
    const card = element(
        'div',
        'box-sizing:border-box;width:100%;max-width:460px;margin:auto;padding:28px;display:flex;flex-direction:column;' +
            `gap:18px;border-radius:16px;background:${COLOURS.card};border:1px solid ${COLOURS.line}`
    );
    const title = element('h1', 'margin:0;font-size:20px;line-height:1.3;font-weight:600');
    title.id = `${MISMATCH_PROMPT_ID}-title`;
    const text = element('p', `margin:-10px 0 0;color:${COLOURS.quiet}`);
    text.id = `${MISMATCH_PROMPT_ID}-text`;
    const versions = element('div', 'display:flex;gap:10px');
    const status = element('div', 'display:none;gap:10px;align-items:flex-start');
    const mark = element(
        'span',
        'flex:none;box-sizing:border-box;width:14px;height:14px;margin-top:4px;border-radius:50%'
    );
    mark.setAttribute('aria-hidden', 'true');
    const statusText = element('p', 'margin:0;min-width:0;overflow-wrap:anywhere');
    statusText.setAttribute('role', 'status');
    status.append(mark, statusText);
    const extra = element('div', 'display:none');
    const actions = element('div', 'display:flex;flex-wrap:wrap;gap:8px');
    card.append(title, text, versions, status, extra, actions);
    overlay.append(card);
    let spin: Animation | undefined;

    return {
        overlay,
        show() {
            document.body.append(overlay);
            // Not in jsdom.
            overlay.showModal?.();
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
                versionTile('This app', app, behind === 'app', note('app')),
                versionTile('Your server', server, behind === 'server', note('server'))
            );
        },
        setStatus(value: string, tone: StatusTone = 'plain') {
            status.style.display = value ? 'flex' : 'none';
            // Set only when it changes, so a screen reader is not told the same again.
            if (statusText.textContent !== value) {
                statusText.textContent = value;
            }
            spin?.cancel();
            spin = undefined;
            const busy = tone === 'busy';
            mark.style.display = tone === 'plain' ? 'none' : 'block';
            mark.style.border = busy ? `2px solid ${COLOURS.line}` : '0';
            mark.style.borderTopColor = busy ? COLOURS.text : '';
            mark.style.background = busy ? 'transparent' : tone === 'bad' ? COLOURS.bad : COLOURS.good;
            if (busy && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
                spin = mark.animate?.([{ rotate: '0deg' }, { rotate: '360deg' }], {
                    duration: 900,
                    iterations: Infinity
                });
            }
        },
        /** A command to run on the server's machine, or nothing. */
        setCommand(intro: string, command = '') {
            extra.style.display = command ? 'block' : 'none';
            const code = element(
                'pre',
                `margin:6px 0 0;padding:10px 12px;border-radius:8px;background:${COLOURS.tile};user-select:all;` +
                    'white-space:pre-wrap;font:12px/1.5 ui-monospace,monospace',
                command
            );
            extra.replaceChildren(element('div', `font-size:12px;color:${COLOURS.quiet}`, intro), code);
        },
        /** Shows these buttons instead, with the keyboard on the first. */
        setActions(...buttons: HTMLButtonElement[]) {
            actions.replaceChildren(...buttons);
            buttons[0]?.focus();
        }
    };
}

export type MismatchCard = ReturnType<typeof createMismatchCard>;
