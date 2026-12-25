import { describe, expect, it } from 'vitest';

import { withReadableColumns } from '../readableColumns';

describe('withReadableColumns', () => {
    it("stops a column at its heading's width, never above the width it starts with", () => {
        const [name, avatar, icon] = withReadableColumns([
            { id: 'name', size: 200, meta: { label: () => 'Display Name' } },
            { id: 'avatar', size: 200, enableSorting: false, meta: { label: 'Avatar' } },
            { id: 'icon', size: 40, meta: { label: 'Display Name' } }
        ]);
        expect(name.minSize).toBeGreaterThan(avatar.minSize);
        expect(avatar.minSize).toBeGreaterThan(60);
        expect(icon.minSize).toBe(40);
    });

    it('leaves a column with its own minimum, or without a label, as it is', () => {
        const columns = [{ id: 'a', minSize: 0, meta: { label: 'A' } }, { id: '__spacer' }];
        expect(withReadableColumns(columns)).toEqual(columns);
        expect(withReadableColumns(undefined)).toBeUndefined();
    });
});
