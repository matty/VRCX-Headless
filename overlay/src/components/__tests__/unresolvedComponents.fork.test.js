import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { compileScript, compileTemplate, parse } from 'vue/compiler-sfc';
import { expect, test } from 'vitest';

// A component used without its import fails no build: Vue only warns, and draws an unknown (or a bare HTML) element.

const SRC = resolve(import.meta.dirname, '../..');
const FROM_PLUGINS = ['RouterView', 'RouterLink', 'I18nT'];

const registered = [
    ...readFileSync(join(SRC, 'plugins/components.js'), 'utf8').matchAll(/app\.component\('(\w+)'/g)
].map((match) => match[1]);

function unresolvedComponents(file) {
    const { descriptor } = parse(readFileSync(file, 'utf8'), { filename: file });
    if (!descriptor.template) {
        return [];
    }
    const { bindings = {} } =
        descriptor.scriptSetup || descriptor.script ? compileScript(descriptor, { id: 'test' }) : {};
    const { ast } = compileTemplate({ id: 'test', filename: file, source: descriptor.template.content });
    // The overlay is an app of its own, which registers no components.
    const isVr = relative(SRC, file).startsWith('vr');
    const known = new Set([
        ...Object.keys(bindings),
        ...FROM_PLUGINS,
        ...(isVr ? [] : registered),
        basename(file, '.vue')
    ]);
    return [...ast.components]
        .map((name) => name.replace(/__self$/, ''))
        .filter((name) => {
            const pascal = name.split('.')[0].replace(/(?:^|-)(\w)/g, (_, letter) => letter.toUpperCase());
            return !known.has(name) && !known.has(pascal);
        });
}

test('every component a template uses is imported or registered', () => {
    const files = readdirSync(SRC, { recursive: true }).filter((name) => name.endsWith('.vue'));
    const unresolved = files
        .map((name) => [name, unresolvedComponents(join(SRC, name))])
        .filter(([, names]) => names.length);

    expect(registered).toContain('TooltipWrapper');
    expect(files.length).toBeGreaterThan(100);
    expect(Object.fromEntries(unresolved)).toEqual({});
}, 60_000);
