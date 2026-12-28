<template>
    <!-- On a desktop the wrapper takes no box (display: contents), so upstream's layout is laid out as before. -->
    <div class="vrcx-mobile-shell" :data-mobile-view="isPhone ? view : undefined">
        <FriendsSwitch
            v-if="isFriendsTab && isNewUi"
            :is-locations="view === 'page'"
            @show-list="view = 'friends'"
            @show-locations="showLocations" />
        <MainLayout />
        <MobileTabBar v-if="isPhone && watchState.isLoggedIn" :view="view" @select="selectTab" />
        <Teleport v-if="isPhone && isNewUi && isMenuOpen" :to="NAV_SHEET_FOOTER_SELECTOR">
            <button type="button" class="phone-menu-server" @click="openServers">
                <Server class="size-5" aria-hidden="true" />
                <span>{{ t('mobile.server') }}</span>
            </button>
        </Teleport>
    </div>
</template>

<script setup>
    /**
     * Fork, web client only: the phone layout around upstream's `MainLayout.vue`, which renders unchanged inside
     * it. `client-web/aliases.ts` points the router's import of `MainLayout.vue` here, and this file's own import
     * of it reaches upstream's (the alias plugin lets a replacement import what it replaces). The Electron build
     * has no such alias, so it never loads this file.
     *
     * At phone width (upstream's own 768 px, where its nav menu turns into an off-canvas sheet) it adds a bottom
     * tab bar, and `mobile.css` shows one panel at a time: the page, or the friends panel full width (the
     * "friends" view). Nothing here saves a setting: the panel sizes and the nav state are shared with the
     * owner's other devices, and a phone must not change their layout.
     *
     * Also at phone width, the back gesture closes the menu sheet, or the entity dialog a level at a time
     * (`backNavigation.js`).
     *
     * With the New UI on, tables are lists (`PhoneTable.vue`), sheets close with a pull down (`sheetSwipe.js`), the
     * Friends tab has Friends Locations too, and `newUiPhone.css` lays the rest out.
     */
    import { computed, onUnmounted, ref, watch } from 'vue';
    import { Server } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';
    import { useMediaQuery } from '@vueuse/core';
    import { isNavigationFailure, NavigationFailureType, useRouter } from 'vue-router';

    import { useUiStore } from '../../stores';
    import { watchState } from '../../services/watchState';
    import { installDialogBackNavigation } from './backNavigation';
    import { closeNavSheet, NAV_SHEET_FOOTER_SELECTOR, navSheetAt, openNavSheet, watchNavSheet } from './navSheet';
    import { installSheetSwipe } from './sheetSwipe';
    import { isNewUi } from '../../newui/newUi';
    import { MOBILE_QUERY } from './constants';

    import MainLayout from '../../views/Layout/MainLayout.vue';
    import FriendsSwitch from './FriendsSwitch.vue';
    import MobileTabBar from './MobileTabBar.vue';

    import './mobile.css';
    import './newUiPhone.css';

    /** The entity dialogs, by the column of facts only they have. */
    const ENTITY_DIALOG_SELECTOR = "[data-slot='dialog-content'].x-dialog:has(.flex-none.w-77)";

    /** The server's name in the status bar; what it stands in opens the switcher (HeadlessServerStatus.vue). */
    const SERVER_STATUS_SELECTOR = '.vrcx-headless-status-label';

    const { t } = useI18n();
    const router = useRouter();
    const isPhone = useMediaQuery(MOBILE_QUERY);

    /** 'page': the routed page fills the screen. 'friends': the friends panel does. */
    const view = ref('page');

    const isMenuOpen = ref(false);

    const isFriendsTab = computed(
        () =>
            isPhone.value &&
            watchState.isLoggedIn &&
            (view.value === 'friends' || router.currentRoute.value.name === 'friends-locations')
    );

    function showLocations() {
        view.value = 'page';
        if (router.currentRoute.value.name !== 'friends-locations') {
            router.push({ name: 'friends-locations' });
        }
    }

    /** @param {{ view: 'page' | 'friends' | 'more'; route?: string }} tab */
    function selectTab(tab) {
        if (tab.view === 'more') {
            openNavSheet();
            return;
        }
        view.value = tab.view;
        if (tab.route && router.currentRoute.value.name !== tab.route) {
            router.push({ name: tab.route });
        }
    }

    /**
     * Calls back after each navigation to another address. The router also runs its hooks when the back gesture
     * pops one of the dialog's history entries, which keeps the address: that is not a navigation here.
     */
    function afterAddressChange(callback) {
        return router.afterEach((to, from, failure) => {
            if (!failure && to.fullPath !== from.fullPath) {
                callback();
            }
        });
    }

    /**
     * Calls back after a navigation to another address, and after one the router refused as a duplicate, which is
     * a tap on the page already showing: it has to show that page too, and close the menu sheet that was used.
     */
    function afterNavigationAttempt(callback) {
        return router.afterEach((to, from, failure) => {
            if (
                failure ? isNavigationFailure(failure, NavigationFailureType.duplicated) : to.fullPath !== from.fullPath
            ) {
                callback();
            }
        });
    }

    // Any navigation (a tab, the menu sheet, a link in a page) shows the page it went to.
    onUnmounted(
        afterNavigationAttempt(() => {
            view.value = 'page';
            closeNavSheet();
            isMenuOpen.value = false;
        })
    );

    const uiStore = useUiStore();

    /**
     * The status bar's server switcher, from the menu: the New UI hides that bar on a phone while all is well. The
     * switcher opens once the menu has let go of the focus.
     */
    function openServers() {
        closeNavSheet();
        setTimeout(() => document.querySelector(SERVER_STATUS_SELECTOR)?.parentElement.click(), 350);
    }

    /** What a back closes before it leaves the page: the menu sheet, over the levels of the open dialog. */
    const openLevels = () => uiStore.dialogCrumbs.length + (isMenuOpen.value ? 1 : 0);

    function stepBack() {
        if (isMenuOpen.value) {
            closeNavSheet();
        } else {
            uiStore.jumpBackDialogCrumb();
        }
    }

    /** The sheet a pull down closes: the menu, or the entity dialog as a whole. Editors keep what was typed. */
    function sheetAt(target) {
        if (!isNewUi.value) {
            return null;
        }
        const menu = navSheetAt(target);
        if (menu) {
            return { element: menu, close: () => closeNavSheet() };
        }
        const dialog = uiStore.dialogCrumbs.length > 0 && target.closest(ENTITY_DIALOG_SELECTOR);
        return dialog ? { element: dialog, close: () => uiStore.closeMainDialog() } : null;
    }

    let removeListeners = null;
    watch(
        isPhone,
        (phone) => {
            removeListeners?.();
            removeListeners = null;
            if (!phone) {
                return;
            }
            const removers = [
                watchNavSheet((open) => (isMenuOpen.value = open)),
                installDialogBackNavigation({
                    depth: openLevels,
                    stepBack,
                    watchDepth: (onChange) => watch(openLevels, onChange),
                    onRouteChange: afterAddressChange
                }),
                installSheetSwipe({ sheetAt })
            ];
            removeListeners = () => removers.forEach((remove) => remove());
        },
        { immediate: true }
    );
    onUnmounted(() => removeListeners?.());
</script>
