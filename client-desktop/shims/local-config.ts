/**
 * Upstream's `configRepository` in local mode, reading the settings once.
 *
 * Upstream runs one query per setting, and the stores read hundreds of them
 * one after another while the app starts. Here the first read fetches the
 * whole table and the rest are answered from memory. This window is the only
 * writer of the table, so writes keep the copy current; a write that fails
 * drops it, and the next read fetches what is really stored.
 */
import sqliteService from '../../vrcx-patched/src/services/sqlite.js';

type Upstream = Pick<typeof import('../../vrcx-patched/src/services/config.js'), 'ConfigRepository' | 'transformKey'>;

/** Given upstream's class by `./config-dispatch.ts`: imported here, the alias would answer with that file instead. */
export const localConfigRepository = ({ ConfigRepository, transformKey }: Upstream) =>
    new (class LocalConfigRepository extends ConfigRepository {
        #stored: Promise<Map<string, unknown>> | null = null;
        /**
         * Writes not yet in the table, by key: a read of the table that overtakes one must not bring back the old
         * value.
         */
        #written = new Map<string, unknown>();

        #load(): Promise<Map<string, unknown>> {
            if (this.#stored === null) {
                const values = new Map<string, unknown>();
                const stored = sqliteService
                    .execute((row) => values.set(row[0], row[1]), 'SELECT key, value FROM configs')
                    .then(() => values);
                this.#stored = stored;
                stored.catch(() => this.#forget(stored));
            }
            return this.#stored;
        }

        #forget(stored: Promise<unknown> | null) {
            if (this.#stored === stored) {
                this.#stored = null;
            }
        }

        async #write(key: string, value: unknown, write: () => Promise<void>) {
            const _key = transformKey(key);
            const entry = { value };
            this.#written.set(_key, entry);
            try {
                await write();
                const stored = this.#stored;
                const values = await stored?.catch(() => null);
                if (values && this.#written.get(_key) === entry) {
                    values.set(_key, value);
                }
            } catch (err) {
                this.#stored = null;
                throw err;
            } finally {
                if (this.#written.get(_key) === entry) {
                    this.#written.delete(_key);
                }
            }
        }

        async getString(key, defaultValue = null) {
            const _key = transformKey(key);
            const written = this.#written.get(_key) as { value: unknown } | undefined;
            const value = written ? written.value : (await this.#load()).get(_key);
            if (value === null || value === undefined || value === 'undefined') {
                return defaultValue;
            }
            return value as string;
        }

        async setString(key, value) {
            await this.#write(key, String(value), () => super.setString(key, value));
        }

        async remove(key) {
            await this.#write(key, undefined, () => super.remove(key));
        }
    })();
