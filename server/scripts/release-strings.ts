/**
 * The release planner's view of the fork's English strings (`overlay/src/localization/fork/en.json`). The server reads
 * that file too, for its error texts and logs, but most changes to it only word a page. A commit's change to it needs a
 * redeploy only when code the server may load names one of the changed strings.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const FORK_STRINGS = 'src/localization/fork/en.json';

/** A quoted dotted name, or the fixed start of one a template or `+` completes (it then ends in a dot). */
const NAME_IN_CODE = /['"`]([A-Za-z_][\w-]*(?:\.[\w-]+)*\.?)/g;
const CODE_FILE = /\.(?:[cm]?[jt]s|vue)$/;

function flatten(value: unknown, prefix = '', out: Map<string, string> = new Map()): Map<string, string> {
    if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
            flatten(child, prefix ? `${prefix}.${key}` : key, out);
        }
    } else {
        out.set(prefix, JSON.stringify(value));
    }
    return out;
}

/** The names of the strings that were added, reworded or removed. */
export function changedStrings(before: string, after: string): string[] {
    const old = flatten(JSON.parse(before));
    const now = flatten(JSON.parse(after));
    return [...new Set([...old.keys(), ...now.keys()])].filter((key) => old.get(key) !== now.get(key));
}

/** The names of strings a piece of code may use. A word with no dot in it is not one. */
export function namesInCode(code: string): string[] {
    return [...code.matchAll(NAME_IN_CODE)].map((match) => match[1]).filter((name) => name.includes('.'));
}

/** @param names From `namesInCode`: a string's own name, or the start of names built at run time */
export function usesString(names: Iterable<string>, key: string): boolean {
    for (const name of names) {
        const start = name.endsWith('.') ? name : `${name}.`;
        if (key === name || key.startsWith(start)) {
            return true;
        }
    }
    return false;
}

function listFiles(dir: string): string[] {
    try {
        return readdirSync(dir, { recursive: true, withFileTypes: true })
            .filter((entry) => entry.isFile())
            .map((entry) => path.join(entry.parentPath, entry.name));
    } catch {
        return [];
    }
}

/**
 * The names in all code the server may load: upstream's at the pin, the fork's patches and overlay to it, and the
 * server's own.
 *
 * @param isServerCode Whether a path as it is in the app may be loaded by the server
 * @returns Null when upstream's source is not checked out, so what it uses cannot be told
 */
export function serverStringNames(root: string, isServerCode: (file: string) => boolean): Set<string> | null {
    const names = new Set<string>();
    const add = (code: string) => {
        for (const name of namesInCode(code)) {
            names.add(name);
        }
    };
    const addTree = (base: string, folder: string) => {
        const files = listFiles(path.join(root, base, folder));
        for (const file of files) {
            const inApp = path.relative(path.join(root, base), file).split(path.sep).join('/');
            if (CODE_FILE.test(inApp) && !/(?:^|\/)node_modules\//.test(inApp) && isServerCode(inApp)) {
                add(readFileSync(file, 'utf8'));
            }
        }
        return files.length;
    };

    if (addTree('vrcx', 'src') === 0) {
        return null;
    }
    addTree('overlay', 'src');
    addTree('', 'shared');
    addTree('', 'server/src');
    addTree('', 'client-web/shims');
    for (const patch of listFiles(path.join(root, 'patches')).filter((file) => file.endsWith('.patch'))) {
        for (const part of readFileSync(patch, 'utf8')
            .split(/^diff --git /m)
            .slice(1)) {
            const inApp = /^a\/(\S+) /.exec(part)?.[1] ?? '';
            if (CODE_FILE.test(inApp) && isServerCode(inApp)) {
                add(part.replace(/^[^+].*$/gm, ''));
            }
        }
    }
    return names;
}
