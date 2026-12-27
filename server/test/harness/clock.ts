/**
 * Moves a process's clock on, so a test of a long wait does not sleep it out. `Date.now()` and `new Date()` with no
 * argument read ahead from then on; timers and `performance.now()` keep real time.
 */
const RealDate = Date;

let offset = 0;

class ShiftedDate extends RealDate {
    constructor(...args: any[]) {
        if (args.length === 0) {
            super(RealDate.now() + offset);
        } else {
            super(...(args as [any]));
        }
    }
    static now() {
        return RealDate.now() + offset;
    }
    // A date made before the clock was moved is still a `Date`.
    static [Symbol.hasInstance](value: unknown) {
        return value instanceof RealDate;
    }
}

export function advanceClock(ms: number): void {
    globalThis.Date = ShiftedDate as unknown as DateConstructor;
    offset += ms;
}

/** Back to the real time. */
export function resetClock(): void {
    globalThis.Date = RealDate;
    offset = 0;
}
