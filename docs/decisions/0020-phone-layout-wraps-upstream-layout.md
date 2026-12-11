---
status: accepted
date: 2026-12-11
decision-makers: owner
---

# The phone layout wraps upstream's main layout through an alias, with no patch

## Context and Problem Statement

The browser client has no phone layout: below 768 px upstream's nav menu becomes an off-canvas sheet with nothing to open it, and the friends panel shrinks to a 90 px column beside the page (the phase 0 screenshot walk, `server/test/browser/mobile-walk.browser.ts`). A phone needs a bottom tab bar, one panel at a time, and a way to open the menu. Upstream takes no UI pull requests and moves its layout with most releases, so whatever the fork adds is maintained by the fork at every sync (AGENTS.md §2). How should the phone layout reach upstream's `src/views/Layout/MainLayout.vue`?

## Considered Options

- A wrapper component reached through the web build's alias map, which renders upstream's layout unchanged and adds the tab bar beside it, with a stylesheet over upstream's `data-slot` attributes.
- A hook patch in `MainLayout.vue` (`patches/fork-hooks/mobile-shell.patch`) that mounts a fork component inside the layout.
- A phone layout of its own that replaces `MainLayout.vue` for the web build.

## Decision Outcome

Chosen option: the wrapper, because it needs no patch and the phase 1 spike showed it can do everything the plan asks of the shell.

- `client-web/aliases.ts` points `src/views/Layout/MainLayout.vue` at `overlay/src/components/mobile/MobileLayout.vue`, which imports upstream's layout (the alias plugin lets a replacement import what it replaces). The Electron build has no such alias and never loads it.
- The friends panel is shown full width by CSS over the panel that already holds upstream's `Sidebar.vue`, so it is mounted once, not twice; nothing calls the resizable panels' API, which would save the sizes to a setting the owner's desktop shares.
- The menu sheet opens through upstream's own keyboard shortcut (Ctrl+B), which `SidebarProvider` handles on `window`; its open state is not reachable from outside the layout.
- The files are overlay files rather than `client-web/` ones, so Tailwind's source scan and the `@/` alias reach them.

A hook patch stays the fallback if upstream moves the friends panel out of the resizable group or drops the shortcut. A layout of the fork's own would copy upstream's dialogs, sign-in redirect and panel logic, and fall behind each sync.

### Consequences

- Good, because there is no upstream file to rebase: a sync that changes the layout leaves the fork's files as they are.
- Good, because the desktop build and layout are untouched: the wrapper takes no box at desktop width (`display: contents`).
- Bad, because the layout is reached through attributes, a panel order and a keyboard shortcut that upstream does not promise to keep. `overlay/src/components/mobile/__tests__/mobileSelectors.test.js` checks each of them against upstream's source, so a sync that breaks one fails a named test.
- Bad, because the menu's "Collapse Menu" entry is hidden on a phone by its icon class, the only mark it has; it would otherwise collapse the menu on the owner's other devices.
