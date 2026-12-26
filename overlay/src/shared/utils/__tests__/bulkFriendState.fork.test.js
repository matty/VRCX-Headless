import { expect, test } from 'vitest';
import { reactive } from 'vue';

import { setBulkFriendStates } from '../bulkFriendState';

test('gives each friend the state the account lists them under', () => {
    const friends = [{ id: 'a' }, { id: 'b' }, { id: 'c', state: 'online' }, { id: 'd' }];
    // On both lists: active wins, as upstream had it.
    setBulkFriendStates(friends, reactive({ activeFriends: ['a', 'd'], onlineFriends: ['b', 'd'] }));
    expect(friends.map((friend) => friend.state)).toEqual(['active', 'online', 'offline', 'active']);
});
