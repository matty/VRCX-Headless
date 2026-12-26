/**
 * Recording stand-in for `vue-sonner`: `toast(...)` and its levels record the
 * message; `Toaster` renders nothing and the plugin installs nothing.
 */
import { asText, record } from '../recorder.ts';

type ToastOptions = { description?: unknown };

function level(variant: string) {
    return (message: unknown, options?: ToastOptions) => {
        record({ kind: 'toast', variant, title: asText(message), text: asText(options?.description) });
        return variant;
    };
}

export const toast = Object.assign(level('default'), {
    success: level('success'),
    info: level('info'),
    message: level('message'),
    warning: level('warning'),
    error: level('error'),
    loading: level('loading'),
    custom: level('custom'),
    dismiss: () => {},
    /** Nothing is on a screen here, so no message is held back as already showing. */
    getToasts: () => [],
    promise: (promise: unknown) => promise
});

export const Toaster = { name: 'Toaster', render: () => null };

export function useVueSonner() {
    return { activeToasts: [] };
}

export default { install() {} };
