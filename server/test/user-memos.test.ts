/** The desktop client's `database.getUserMemo` (`client-desktop/shims/user-memos.ts`). */
import { expect, it, vi } from 'vitest';

import { createUserMemoReader } from '../../client-desktop/shims/user-memos.ts';

const setup = () => {
    const getUserMemo = vi.fn(async (userId: string) => ({ userId, memo: `one ${userId}` }));
    const getAllUserMemos = vi.fn(async () => [{ userId: 'usr_2', memo: 'two' }]);
    return { getUserMemo, getAllUserMemos, read: createUserMemoReader({ getUserMemo, getAllUserMemos }) };
};

it('reads a memo on its own as upstream does', async () => {
    const { read, getUserMemo, getAllUserMemos } = setup();
    expect(await read('usr_1')).toEqual({ userId: 'usr_1', memo: 'one usr_1' });
    expect(getUserMemo).toHaveBeenCalledExactlyOnceWith('usr_1');
    expect(getAllUserMemos).not.toHaveBeenCalled();
});

it('reads all memos once for many users', async () => {
    const { read, getUserMemo, getAllUserMemos } = setup();
    const memos = await Promise.all(Array.from({ length: 50 }, (_, i) => read(`usr_${i}`)));
    expect(memos[2]).toEqual({ userId: 'usr_2', memo: 'two' });
    expect(memos[3]).toEqual({});
    expect(getAllUserMemos).toHaveBeenCalledOnce();
    expect(getUserMemo).not.toHaveBeenCalled();
});

it('fails each of them when the read fails, and works again after', async () => {
    const { read, getAllUserMemos } = setup();
    getAllUserMemos.mockRejectedValueOnce(new Error('locked'));
    const results = await Promise.allSettled(['1', '2', '3', '4'].map((id) => read(`usr_${id}`)));
    expect(results.every(({ status }) => status === 'rejected')).toBe(true);
    expect((await Promise.all(['1', '2', '3', '4'].map((id) => read(`usr_${id}`))))[1].memo).toBe('two');
});
