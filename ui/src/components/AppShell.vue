<script setup lang="ts">
/**
 * #77 G2 (task 77): the app's shell, pulled out of App.vue unchanged so
 * the design gallery can draw the real one. The sidebar from 1024 px
 * (#71), the one-row bar and Menu below it (or with the sidebar hidden),
 * the new-build notice, the page's width (r95), the wait for the
 * company's zone (ui r135) and a viewer's banner (#95). App.vue keeps the
 * logic (the API, the router, the watchers) and passes the state in; the
 * page is the slot.
 */
import { ref, watch } from 'vue';
import { session, t } from '../lib/session';
import { slowAnswer } from '../lib/slowAnswer';
import AccountMenu from './AccountMenu.vue';
import BusyBand from './BusyBand.vue';
import OldFiguresCue from './OldFiguresCue.vue';
import CopyBand from './CopyBand.vue';
import MenuDrawer from './MenuDrawer.vue';
import ShellNav from './ShellNav.vue';
import Button from './ui/Button.vue';
import Skeleton from './ui/Skeleton.vue';
import Badge from './ui/Badge.vue';
import Alert from './ui/Alert.vue';
import Icon from './ui/Icon.vue';

defineProps<{
  /** Signed in and not a cashier: the sidebar, Menu and its panel. */
  hasNav: boolean;
  /** Hide was pressed (remembered by App.vue). */
  sidebarHidden: boolean;
  /** Below 1024 px: Menu's panel is open. */
  drawerOpen: boolean;
  /** How many requests wait, when shown (lib/waiting); null: nothing. */
  menuCount: number | null;
  /** This page's content width (lib/nav PAGE_WIDTHS). */
  pageWidth: string;
  /** Sign-in and setup: centred at their own width. */
  pageCentred: boolean;
  /** A newer build is out (lib/build): the Reload notice. */
  newer: boolean;
}>();
const emit = defineEmits<{
  (e: 'hide'): void;
  (e: 'menu'): void;
  (e: 'close-drawer', back: boolean): void;
  (e: 'sign-out'): void;
  (e: 'reload'): void;
}>();

const menuButton = ref<HTMLButtonElement | null>(null);
/** Focus Menu (after Hide, or the panel closing back to it). */
function focusMenu() {
  menuButton.value?.focus();
}
defineExpose({ focusMenu });

/** Issue 360: the link that was pressed, for the focus to go back to. */
let pressed: HTMLElement | null = null;
watch(
  () => session.blocked,
  (is) => {
    if (is) pressed = document.activeElement as HTMLElement | null;
  },
  { flush: 'sync' }
);
function closeBlocked() {
  session.blocked = '';
  if (pressed?.isConnected) pressed.focus();
  pressed = null;
}
</script>

<template>
  <div
    class="shell bg-bg text-text"
    :class="{ 'shell-with-side': hasNav && !sidebarHidden }"
  >
    <!-- #71 (ui r94): from 1024 px the sidebar (Pacioli, the company, the
         sections, the account; Hide). -->
    <aside
      v-if="hasNav && !sidebarHidden"
      class="sidebar scroll-reveal bg-chrome border-r border-border"
      data-test="sidebar"
    >
      <ShellNav mode="side" @hide="emit('hide')" @sign-out="emit('sign-out')" />
    </aside>
    <div class="shell-main">
      <!-- Issue 376: a copy says so on every page. -->
      <CopyBand />
      <BusyBand :busy="slowAnswer.busy"><OldFiguresCue /></BusyBand>
      <!-- Below 1024 px, or with the sidebar hidden: one row, Menu ·
           Pacioli · company. Signed out and for a cashier: the account
           menu here instead. -->
      <header class="bar bg-chrome border-b border-border">
        <div class="bar-row" data-test="header-row">
          <button
            v-if="hasNav"
            ref="menuButton"
            type="button"
            class="menu-button"
            :aria-expanded="drawerOpen ? 'true' : 'false'"
            :aria-controls="drawerOpen ? 'app-menu' : undefined"
            data-test="menu-button"
            @click="emit('menu')"
          >
            <Icon name="list" />{{ t('app.menu')
            }}<template v-if="menuCount !== null"
              ><Badge
                variant="info"
                size="compact"
                class="menu-count"
                aria-hidden="true"
                data-test="menu-waiting"
                >{{ menuCount }}</Badge
              ><span class="sr-only" data-test="menu-waiting-words"
                >{{ ' ' }}{{ t('app.menuWaiting', { count: menuCount }) }}</span
              ></template
            >
          </button>
          <span class="font-bold text-lg flex-shrink-0">{{ t('app.title') }}</span>
          <span
            v-if="session.token && session.company"
            class="bar-company text-text-muted truncate min-w-0"
            data-test="company"
          >
            · {{ session.company.name }} ({{ session.company.currency }})
          </span>
          <!-- S3 7: it shrinks (the name truncates) before the bar
               overflows at 390 px; the company gives way first (the U1
               recheck 4): at a shared till the name says who is in. -->
          <AccountMenu
            v-if="!hasNav"
            class="bar-account"
            @sign-out="emit('sign-out')"
          />
        </div>
      </header>
      <div
        v-if="newer"
        class="
          bg-status-info-surface
          border-b border-status-info-border
          text-status-info-fg
        "
        role="status"
        data-test="new-build"
      >
        <div
          class="px-3 sm:px-6 py-2 flex flex-wrap items-center gap-x-3 gap-y-1"
        >
          <span class="font-semibold">{{ t('app.newBuild') }}</span>
          <Button
            size="sm"
            data-test="new-build-reload"
            @click="emit('reload')"
          >
            {{ t('app.reload') }}
          </Button>
        </div>
      </div>
      <!-- Side-by-side layouts follow this width, not the window's
           (container queries on "content"). -->
      <div
        class="shell-content"
        :data-width="pageWidth"
        :data-centred="pageCentred || undefined"
        data-test="content"
      >
        <!-- ui r135 (Product/UX S4 2): the page waits for the company's
             zone, so its times never show in the browser's zone first;
             ui r144: and for its fiscal year, so a report reads its
             default period once. -->
        <div
          v-if="
            session.token && (session.zoneLoading || session.companyLoading)
          "
          class="mx-auto max-w-5xl p-3 sm:p-6"
          data-test="zone-loading"
        >
          <Skeleton :label="t('app.loading')" :lines="3" />
        </div>
        <template v-else>
          <!-- #95: a viewer reads the books and changes nothing: said on
               every page, above it. -->
          <div
            v-if="session.role === 'viewer'"
            class="px-3 sm:px-6 pt-3 sm:pt-4"
          >
            <Alert tone="info" data-test="viewer-banner">{{
              t('viewer.banner', { name: session.name })
            }}</Alert>
          </div>
          <!-- r139 (Product/UX S4 2): why the page asked for isn't shown. -->
          <div
            v-if="session.blocked"
            class="px-3 sm:px-6 pt-3 sm:pt-4"
            :class="{ 'shell-blocked': session.device }"
          >
            <Alert tone="info" data-test="route-blocked"
              ><p>{{ t(session.blocked) }}</p>
              <!-- Issue 360: there it lies over the page, which stays. -->
              <Button
                v-if="session.device"
                class="mt-2"
                size="sm"
                data-test="route-blocked-close"
                @click="closeBlocked"
                >{{ t('sources.close') }}</Button
              ></Alert
            >
          </div>
          <slot />
        </template>
      </div>
    </div>
    <MenuDrawer
      v-if="hasNav"
      :open="drawerOpen"
      @close="(back: boolean) => emit('close-drawer', back)"
      @sign-out="emit('sign-out')"
    />
  </div>
</template>

<style>
.shell {
  display: flex;
  min-height: 100vh;
}
.shell-main {
  flex: 1 1 auto;
  min-width: 0;
  padding-bottom: var(--busy-band);
}
.shell-content {
  container-type: inline-size;
  container-name: content;
}
/* r95: the frame is full width; each page's content keeps its own width,
   left-aligned next to the sidebar (no centred column). Over a page's own
   mx-auto max-w-* (more specific). */
.shell-content main {
  margin-left: 0;
  margin-right: 0;
}
.shell-content[data-width='full'] main {
  max-width: none;
}
.shell-content[data-width='72'] main {
  max-width: 72rem;
}
.shell-content[data-width='56'] main {
  max-width: 56rem;
}
.shell-content[data-width='48'] main {
  max-width: 48rem;
}
/* Product/UX U1 review S2 1 (lead r103): a statement with up to four figure
   columns (no row with a 6th cell) gets a 48 rem page; full width only with
   more (the P&L by month or by cost centre, a cash flow by month). */
.shell-content[data-width='full']
  main:has(.tbl-statement):not(:has(.tbl-statement tr > :nth-child(6))) {
  max-width: 48rem;
}
/* S3 6: sign-in and new-company setup, centred at their own width. */
.shell-content[data-centred] main {
  margin-left: auto;
  margin-right: auto;
}
.sidebar {
  display: none;
}
/* The company shrinks long before the account (U1 recheck 4). The
   account takes no more than its button's 11 rem, so what's left is the
   company's. */
.bar-company {
  flex-shrink: 1000;
}
.bar-account {
  margin-left: auto;
  min-width: 0;
  max-width: 11rem;
}
.shell-blocked {
  position: sticky;
  top: var(--copy-band);
  z-index: 10;
}
.bar-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0.75rem;
}
@media (min-width: 640px) {
  .bar-row {
    padding-left: 1.5rem;
    padding-right: 1.5rem;
  }
}
@media (min-width: 1024px) {
  .sidebar {
    display: block;
    flex: 0 0 16rem;
    width: 16rem;
    position: sticky;
    top: 0;
    height: 100vh;
    overflow-y: auto;
  }
  /* Over the page, not over the sidebar. */
  .shell-with-side .busy-band {
    left: 16rem;
  }
  .shell-with-side .bar {
    display: none;
  }
}
.menu-button {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: 0.25rem 0.625rem;
  font-size: 0.875rem;
  font-weight: 600;
  background: var(--color-surface);
  color: var(--color-text);
  flex-shrink: 0;
}
.menu-count {
  margin-left: 0.375rem;
}
/* Its icon (the menu's three lines) sits before the word (docs/design.md,
   Icons). The account's button shares .menu-button and has no icon. */
.menu-button > .ui-icon {
  margin-right: 0.375rem;
}
.menu-button:hover {
  background: var(--color-chrome-hover);
}
.menu-button:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-focus);
}
</style>
