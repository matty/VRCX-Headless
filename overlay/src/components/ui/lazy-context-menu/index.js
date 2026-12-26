/**
 * Fork-owned: upstream's context menu (`../context-menu`), built the first time it is opened.
 *
 * Reka's menu sets up some twenty components for a menu that is closed. A page that puts one on every card spends
 * most of its opening time on menus nobody has asked for. Same names and markup as `../context-menu`, so a
 * component switches by changing its import path.
 */
export { default as ContextMenu } from './LazyContextMenu.vue';
export { default as ContextMenuContent } from './LazyContextMenuContent.vue';
export { default as ContextMenuTrigger } from './LazyContextMenuTrigger.vue';
export { ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut } from '../context-menu';
