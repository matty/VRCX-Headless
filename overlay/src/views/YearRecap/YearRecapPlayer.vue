<template>
    <Teleport to="body">
        <!-- Its classes put it below the desktop's own title bar (src-electron/windowFrame.js). -->
        <div
            ref="root"
            class="year-recap fixed inset-0"
            role="dialog"
            aria-modal="true"
            :aria-label="t('year_recap.title', { year })"
            tabindex="-1"
            :style="{ '--ink': INK }"
            @click="onClick"
            @wheel.passive="onWheel"
            @pointermove="onPointerMove">
            <canvas ref="canvas" aria-hidden="true"></canvas>

            <section data-chapter="portal">
                <h2 class="display rise">{{ t('year_recap.portal', { name, year }) }}</h2>
                <button type="button" class="pill rise" style="--wait: 0.4s">{{ t('year_recap.enter') }}</button>
            </section>

            <section v-if="has.hours" data-chapter="hours">
                <h2 class="display rise">{{ t('year_recap.hours_before') }}</h2>
                <b
                    class="display lit"
                    data-lit
                    :data-count="hours"
                    :style="{ '--fit': 118 / number(hours).length }"
                    v-text="number(hours)"></b>
                <h2 class="display rise" style="--wait: 0.3s">{{ t('year_recap.hours_after', hours) }}</h2>
                <p v-if="wholeDays >= 2" class="rise" style="--wait: 0.6s">
                    {{ t('year_recap.hours_in_days', { days: number(wholeDays) }) }}
                </p>
                <p v-if="isPartlyRecorded" class="rise" style="--wait: 0.8s">
                    {{ t('year_recap.recorded_since', { date: date(recap.firstRecordedAt, { dateStyle: 'long' }) }) }}
                </p>
            </section>

            <section v-if="has.days" data-chapter="days">
                <div class="words">
                    <h2 class="display rise">{{ t('year_recap.month', { month: monthName }) }}</h2>
                    <p class="rise" style="--wait: 0.3s">
                        {{ t('year_recap.month_detail', { time: duration(split.months[split.biggestMonth]) }) }}
                    </p>
                </div>
                <div class="day-ring" data-ring>
                    <div>
                        {{ hoveredDay < 0 ? t('year_recap.longest_day') : date(days[shownDay], { weekday: 'long' }) }}
                        <b class="display">{{ duration(recap.days[shownDay]) }}</b>
                        {{ date(days[shownDay], { day: 'numeric', month: 'long' }) }}
                    </div>
                    <span
                        v-for="month in monthLabels"
                        :key="month.name"
                        aria-hidden="true"
                        :style="{ left: month.left, top: month.top }"
                        >{{ month.name }}</span
                    >
                </div>
            </section>

            <section v-if="has.worlds" data-chapter="worlds">
                <h2 class="display rise">
                    {{ t('year_recap.worlds', { count: number(recap.worldCount) }, recap.worldCount) }}
                </h2>
                <ol>
                    <li
                        v-for="(world, i) in worlds"
                        :key="world.worldId"
                        class="rise"
                        :style="{ '--wait': `${0.15 + i * 0.1}s`, '--size': WORLD_SIZES[i] }">
                        <span ref="worldNames" class="display">{{
                            world.worldName || t('view.recap.unknown_world')
                        }}</span>
                        <span>{{ duration(world.timeMs) }}</span>
                    </li>
                </ol>
            </section>

            <section v-if="has.people" data-chapter="people">
                <h2 class="display rise">{{ t('year_recap.people_before') }}</h2>
                <b class="display dots" data-dots :style="{ '--fit': 125 / number(recap.peopleCount).length }">{{
                    number(recap.peopleCount)
                }}</b>
                <h2 class="display rise" style="--wait: 0.3s">{{ t('year_recap.people_after') }}</h2>
                <p v-if="lights.isOneEach" class="rise" style="--wait: 0.6s">{{ t('year_recap.people_lights') }}</p>
            </section>

            <section v-if="has.closest" data-chapter="closest">
                <div data-clear>
                    <h2 class="display rise">{{ t('year_recap.closest', { name: closest[0].displayName }) }}</h2>
                    <p class="rise" style="--wait: 0.3s">{{ t('year_recap.closest_detail') }}</p>
                </div>
                <div v-for="person in closest" :key="person.userId || person.displayName" class="friend" data-friend>
                    <b class="display">{{ person.displayName }}</b>
                    {{ duration(person.timeMs) }}
                </div>
            </section>

            <section v-if="has.friends" data-chapter="friends">
                <div>
                    <b
                        class="display lit"
                        data-lit
                        :data-count="recap.newFriendCount"
                        :style="{ '--fit': 60 / Math.max(2, number(recap.newFriendCount).length) }"
                        v-text="number(recap.newFriendCount)"></b>
                    <h2 class="display rise">{{ t('year_recap.friends', recap.newFriendCount) }}</h2>
                </div>
                <ul ref="friendNames" class="display">
                    <li
                        v-for="(friend, i) in recap.newFriends"
                        :key="friend.userId"
                        :style="{ '--wait': `${0.35 + i * 0.04}s` }">
                        {{ friend.displayName }}
                    </li>
                    <li v-if="moreFriends > 0" style="--wait: 2.4s">
                        {{ t('view.recap.more', { count: number(moreFriends) }) }}
                    </li>
                </ul>
            </section>

            <section data-chapter="end">
                <h2 class="display rise">{{ t('year_recap.end') }}</h2>
                <b class="display year rise" style="--wait: 0.15s">{{ year }}</b>
                <dl class="rise" style="--wait: 0.35s">
                    <div v-for="total in totals" :key="total.label">
                        <dt>{{ total.label }}</dt>
                        <dd class="display">{{ total.value }}</dd>
                    </div>
                </dl>
                <div class="buttons rise" style="--wait: 0.6s">
                    <button type="button" class="pill" data-close>
                        {{ t('year_recap.finish', { year: year + 1 }) }}
                    </button>
                    <button type="button" class="pill quiet" data-to="0">{{ t('year_recap.again') }}</button>
                </div>
            </section>

            <button type="button" class="corner" data-close :aria-label="t('year_recap.close')"><X /></button>
            <div class="steps" :class="{ 'is-off': shown < 1 }">
                <button
                    v-for="(chapter, i) in chapters"
                    :key="chapter.id"
                    type="button"
                    :data-to="i"
                    :aria-label="t(`year_recap.chapters.${chapter.id}`)"
                    :aria-current="i === shown ? 'step' : undefined">
                    <i></i>
                </button>
            </div>
            <button v-show="shown > 0 && shown < chapters.length - 1" type="button" class="next">
                {{ t('year_recap.next') }}
            </button>
        </div>
    </Teleport>
</template>

<script setup>
    /**
     * A finished year in VRChat, full screen: a portal to step into, then a chapter for each thing the year has
     * something to say about. The movement and the drawing are in stage.js; what is said is decided in yearRecap.js.
     */
    import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { X } from 'lucide-vue-next';

    import { useUserStore } from '../../stores';
    import { createStage, lightsFor } from './stage';
    import { chaptersOf, closestOf, daysIn, daysOf, hoursIn, INK, orbitsOf, topWorldsOf } from './yearRecap';

    import './yearRecap.css';

    const props = defineProps({
        year: { type: Number, required: true },
        /** The year's midnights. */
        days: { type: Array, required: true },
        /** @type {import('vue').PropType<import('../../services/recap.js').Recap>} */
        recap: { type: Object, required: true }
    });
    const emit = defineEmits(['close']);

    const WORLD_SIZES = ['7.6cqw, 13cqh', '5.2cqw, 9cqh', '4.2cqw, 7.2cqh', '3.5cqw, 6cqh', '2.8cqw, 5cqh'];
    const WHEEL_PAUSE_MS = 1100;
    const MIN_CUT_PX = 40;

    const { t, locale } = useI18n();
    const { currentUser } = useUserStore();

    const root = ref(null);
    const canvas = ref(null);
    const friendNames = ref(null);
    const worldNames = ref([]);
    const shown = ref(-1);
    const hoveredDay = ref(-1);

    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const { recap } = props;
    const name = currentUser.displayName;
    const chapters = chaptersOf(recap);
    const has = Object.fromEntries(chapters.map(({ id }) => [id, true]));
    const hours = hoursIn(recap.timeMs);
    const wholeDays = daysIn(recap.timeMs);
    const worlds = topWorldsOf(recap);
    const closest = closestOf(recap);
    const lights = lightsFor(recap.peopleCount);
    const split = daysOf(props.days, recap.days ?? []);
    const moreFriends = recap.newFriendCount - recap.newFriends.length;
    /** The first days of January say nothing about when the records start. */
    const isPartlyRecorded = recap.firstRecordedAt > props.days[7] && recap.firstRecordedAt < recap.to;

    const number = (value) => value.toLocaleString(locale.value);
    const date = (time, options) => new Date(time).toLocaleDateString(locale.value, options);
    /** Whole hours, or minutes for less than one. */
    function duration(ms) {
        const minutes = Math.round(ms / 60000);
        return minutes >= 60
            ? t('year_recap.time_hours', { count: number(hoursIn(ms)) }, hoursIn(ms))
            : t('year_recap.time_minutes', { count: minutes }, minutes);
    }

    const shownDay = computed(() => (hoveredDay.value < 0 ? split.longest : hoveredDay.value));
    const monthName = date(new Date(props.year, split.biggestMonth, 1), { month: 'long' });
    const monthLabels = Array.from({ length: 12 }, (_, month) => {
        const middle = props.days.findIndex((day) => new Date(day).getMonth() === month) + 15;
        const angle = (middle / props.days.length) * Math.PI * 2;
        return {
            name: date(new Date(props.year, month, 1), { month: 'short' }),
            left: `${50 + Math.sin(angle) * 17.5}%`,
            top: `${50 - Math.cos(angle) * 17.5}%`
        };
    });
    const totals = [
        { label: t('year_recap.total_hours', hours), value: number(hours) },
        { label: t('year_recap.total_worlds', recap.worldCount), value: number(recap.worldCount) },
        { label: t('year_recap.total_people', recap.peopleCount), value: number(recap.peopleCount) },
        { label: t('year_recap.friends', recap.newFriendCount), value: number(recap.newFriendCount) }
    ];

    /** Names can be long, and there may be fifty: they get smaller until they fit. */
    function fitNames() {
        for (const element of worldNames.value) {
            element.style.fontSize = '';
            const size = parseFloat(getComputedStyle(element).fontSize);
            if (element.scrollWidth > element.clientWidth + 1) {
                element.style.fontSize = `${Math.max(16, (size * element.clientWidth) / element.scrollWidth - 0.5)}px`;
            }
        }
        // The most visited one is cut out of the picture, unless it is too small for that, or still too long: it cannot
        // end in an ellipsis there.
        const [first] = worldNames.value;
        if (first) {
            const isCut =
                first.scrollWidth <= first.clientWidth + 1 &&
                parseFloat(getComputedStyle(first).fontSize) >= MIN_CUT_PX;
            first.classList.toggle('lit', isCut);
            first.toggleAttribute('data-lit', isCut);
        }
        const list = friendNames.value;
        if (list) {
            list.style.fontSize = '';
            let size = parseFloat(getComputedStyle(list).fontSize);
            while (size > 12 && list.scrollHeight > list.clientHeight + 1) {
                size -= 1;
                list.style.fontSize = `${size}px`;
            }
        }
    }

    /** @type {ReturnType<typeof createStage> | undefined} */
    let stage;
    let isClosing = false;
    let observer;
    /** @type {Element[]} */
    let covered = [];
    /** @type {Element | null} */
    let focusedBefore = null;

    /** A round opening, growing from a point or closing on it. */
    function animateHole(isClosed) {
        const [w, h] = [root.value.clientWidth, root.value.clientHeight];
        const frames = [
            { clipPath: `circle(0px at ${w / 2}px ${h / 2}px)` },
            { clipPath: `circle(${Math.hypot(w, h) / 2}px at ${w / 2}px ${h / 2}px)` }
        ];
        return root.value.animate(isClosed ? frames.reverse() : frames, {
            duration: isCalm ? 0 : isClosed ? 600 : 1100,
            easing: 'cubic-bezier(.7, 0, .2, 1)',
            fill: 'both'
        });
    }

    async function close() {
        if (isClosing) {
            return;
        }
        isClosing = true;
        await animateHole(true).finished.catch(() => {});
        emit('close');
    }

    /** Where in the player a click was; a key press on a button has no place. */
    function placeOf(event) {
        if (!event.detail) {
            return [];
        }
        const box = root.value.getBoundingClientRect();
        return [event.clientX - box.left, event.clientY - box.top];
    }

    function onClick(event) {
        const button = event.target.closest('button');
        if (button && 'close' in button.dataset) {
            void close();
        } else if (button?.dataset.to) {
            void stage?.goTo(Number(button.dataset.to), ...placeOf(event));
        } else {
            void stage?.next(...placeOf(event));
        }
    }

    let wheeledAt = 0;
    function onWheel(event) {
        if (Math.abs(event.deltaY) > 12 && event.timeStamp - wheeledAt > WHEEL_PAUSE_MS) {
            wheeledAt = event.timeStamp;
            void (event.deltaY > 0 ? stage?.next() : stage?.back());
        }
    }

    function onPointerMove(event) {
        const box = root.value.getBoundingClientRect();
        stage?.setPointer(
            ((event.clientX - box.left) / box.width) * 2 - 1,
            ((event.clientY - box.top) / box.height) * 2 - 1
        );
        if (chapters[shown.value]?.id !== 'days') {
            return;
        }
        const ring = root.value.querySelector('[data-ring]').getBoundingClientRect();
        const x = event.clientX - ring.left - ring.width / 2;
        const y = event.clientY - ring.top - ring.height / 2;
        const distance = Math.hypot(x, y) / (ring.width / 2);
        const turn = (Math.atan2(x, -y) / (Math.PI * 2) + 1) % 1;
        const day = distance > 0.4 && distance < 1.05 ? Math.floor(turn * props.days.length) : -1;
        if (day !== hoveredDay.value) {
            hoveredDay.value = day;
            stage?.setHoveredDay(day);
        }
    }

    /** The app underneath has shortcuts of its own, which must not act on what cannot be seen. */
    function onKeyDown(event) {
        event.stopImmediatePropagation();
        const isOnButton = event.target instanceof Element && !!event.target.closest('button');
        if (event.key === 'Escape') {
            void close();
        } else if (event.key === 'ArrowRight' || (event.key === ' ' && !isOnButton)) {
            event.preventDefault();
            void stage?.next();
        } else if (event.key === 'ArrowLeft') {
            void stage?.back();
        }
    }

    onMounted(async () => {
        focusedBefore = document.activeElement;
        // The window's own buttons stay usable.
        covered = [...document.body.children].filter(
            (element) => element !== root.value && !element.matches('[inert], [class^="window-"]')
        );
        covered.forEach((element) => element.toggleAttribute('inert', true));
        window.addEventListener('keydown', onKeyDown, true);
        // Numbers are drawn from the font, so it has to be there first; without it the next one in line does.
        await Promise.race([
            document.fonts?.load('100px "Year Recap Display"').catch(() => {}),
            new Promise((done) => setTimeout(done, 2000))
        ]);
        await nextTick();
        if (!root.value) {
            return;
        }
        fitNames();
        stage = createStage({
            root: root.value,
            canvas: canvas.value,
            chapters,
            days: recap.days ?? [],
            orbits: orbitsOf(closest),
            lights: lights.count,
            isCalm,
            formatCount: (value) => number(Math.round(value)),
            onChapter: (index) => {
                shown.value = index;
                hoveredDay.value = -1;
            }
        });
        observer = new ResizeObserver(fitNames);
        observer.observe(root.value);
        void stage.goTo(0);
        root.value.classList.add('is-open');
        // Not before: what is hidden takes no focus.
        root.value.focus({ preventScroll: true });
        const opening = animateHole(false);
        opening.finished.then(
            () => opening.cancel(),
            () => {}
        );
    });

    onBeforeUnmount(() => {
        window.removeEventListener('keydown', onKeyDown, true);
        observer?.disconnect();
        stage?.destroy();
        covered.forEach((element) => element.toggleAttribute('inert', false));
        if (focusedBefore instanceof HTMLElement) {
            focusedBefore.focus({ preventScroll: true });
        }
    });
</script>
