/**
 * Fork-owned: options that let a virtual list keep its rows while `KeepAlive` holds its page off screen.
 *
 * Off the document every size reads 0. The list takes that for an empty window, drops every row, and has to build
 * them all again when the page is shown.
 */
import { measureElement, observeElementRect } from '@tanstack/vue-virtual';

export const keptAliveVirtualizerOptions = {
    observeElementRect: (instance, onRect) =>
        observeElementRect(instance, (rect) => {
            if (instance.scrollElement?.isConnected) {
                onRect(rect);
            }
        }),
    measureElement: (element, entry, instance) =>
        element.isConnected
            ? measureElement(element, entry, instance)
            : instance.options.estimateSize(instance.indexFromElement(element))
};
