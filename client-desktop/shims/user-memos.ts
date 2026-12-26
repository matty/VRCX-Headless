/**
 * `database.getUserMemo`, for a client that asks for thousands at once.
 *
 * Upstream reads the memo of each user it sees for the first time, so a
 * sign-in asks once per friend: 3,000 calls through the main process for the
 * few that have one. The calls made in one go share one read of all memos.
 */
type UserMemo = { userId?: string; editedAt?: string; memo?: string };

type MemoReader = {
    getUserMemo: (userId: string) => Promise<UserMemo>;
    getAllUserMemos: () => Promise<UserMemo[]>;
};

/** Up to this many are read one by one. */
const FEW = 3;

type Waiting = { userId: string; resolve: (memo: UserMemo | Promise<UserMemo>) => void };

export function createUserMemoReader({ getUserMemo, getAllUserMemos }: MemoReader): MemoReader['getUserMemo'] {
    let waiting: Waiting[] = [];

    function send() {
        const batch = waiting;
        waiting = [];
        if (batch.length <= FEW) {
            for (const { userId, resolve } of batch) {
                resolve(getUserMemo(userId));
            }
            return;
        }
        const all = getAllUserMemos().then((memos) => new Map(memos.map((memo) => [memo.userId, memo])));
        for (const { userId, resolve } of batch) {
            // Upstream's answer for a user without a memo is an empty object.
            resolve(all.then((memos) => memos.get(userId) ?? {}));
        }
    }

    return (userId) =>
        new Promise((resolve) => {
            waiting.push({ userId, resolve });
            if (waiting.length === 1) {
                queueMicrotask(send);
            }
        });
}
