<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  watchEffect,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { session, signOut, t } from './lib/session';
import { api } from './lib/useApi';
import { build } from './lib/build';
import { focusHeading } from './lib/focusHeading';
import { loadCompany } from './lib/companyLoad';
import { PAGE_CENTRED, PAGE_WIDTHS, ROUTE_TITLES } from './lib/nav';
import { storedSidebarHidden, storeSidebarHidden } from './lib/sidebar';
import { waiting, waitingShown } from './lib/waiting';
import { APP_TITLE, setTitleBase } from './lib/usePageTitle';
import type { CompanyView } from './lib/views';
import AccountMenu from './components/AccountMenu.vue';
import MenuDrawer from './components/MenuDrawer.vue';
import ShellNav from './components/ShellNav.vue';
import Button from './components/ui/Button.vue';
import Skeleton from './components/ui/Skeleton.vue';
import Badge from './components/ui/Badge.vue';
import Alert from './components/ui/Alert.vue';

const router = useRouter();
const route = useRoute();

// S4-1 (ui r91 U1): the tab names the page and the company, "Page ·
// Company · Pacioli"; a page showing one document names it over this.
watchEffect(() => {
  if (typeof document === 'undefined') return;
  const key = ROUTE_TITLES[String(route.name ?? '')];
  setTitleBase(
    document,
    APP_TITLE,
    key ? t(key) : null,
    session.token ? session.company?.name || null : null
  );
});

// ui r91 U1: after moving to another page (not a filter in the address),
// its heading takes focus (lib/focusHeading), once it's rendered.
watch(
  () => route.path,
  () => {
    if (typeof document !== 'undefined') void focusHeading(document);
  },
  { flush: 'post' }
);

// #46: the company this token is for (GET /api/session, not /api/health,
// which can't tell companies apart), whether it is the owner's, and the
// company's own settings: loaded once signed in, so the sign-in screen shows
// nothing about any company. A later answer for an earlier token is dropped.
// ui r135: its zone too, tried again if the server is briefly away; pages
// wait for it (lib/companyLoad).
watch(
  () => session.token,
  (token) =>
    token &&
    loadCompany(token, {
      session: (tk) => api.session(tk),
      companies: (tk) => api.companies(tk),
      companyView: async (tk) =>
        (await api.view<{ company: CompanyView }>(tk, 'company')).company,
    }),
  { immediate: true }
);

// #71 (task 71): how many requests wait, for Approvals and Menu: read at
// sign-in and after each page change (a decision made, then moving on).
// Signed out, for a cashier and after a failed read: not known (nothing
// shown). A later answer to an earlier ask is dropped.
let waitingAsk = 0;
async function readWaiting() {
  const ask = ++waitingAsk;
  const tk = session.token;
  if (!tk || session.role === 'cashier') {
    waiting.count = null;
    return;
  }
  try {
    const n = await api.waitingCount(tk);
    if (ask === waitingAsk) waiting.count = n;
  } catch {
    if (ask === waitingAsk) waiting.count = null;
  }
}
watch(
  () => [session.token, session.role, route.path] as const,
  () => void readWaiting(),
  { immediate: true }
);
// #71 v2 (S4 1): and at once after a decision, a request, a post or a
// till's closing made here (the API client says so), not on the next page.
const stopWaitingWatch = api.onApprovalsChanged?.(() => void readWaiting());
onBeforeUnmount(() => stopWaitingWatch?.());
const menuCount = computed(() => waitingShown(waiting.count));

watch(
  () => session.lang,
  (lang) => {
    document.documentElement.lang = lang;
  },
  { immediate: true }
);

function reload() {
  window.location.reload();
}

function out() {
  drawerOpen.value = false;
  signOut();
  void router.push({ name: 'signin' });
}

// #71 (ui r94): the left sidebar from 1024 px, the bar and the Menu's panel
// below it. A cashier has no menu (the till only; the account in the bar).
const hasNav = computed(
  () => Boolean(session.token) && session.role !== 'cashier'
);
const sidebarHidden = ref(storedSidebarHidden());
/** r95: this page's content width (lib/nav PAGE_WIDTHS); 72 rem if unset. */
const pageWidth = computed(() => PAGE_WIDTHS[String(route.name ?? '')] ?? '72');
const pageCentred = computed(() => PAGE_CENTRED.has(String(route.name ?? '')));
const drawerOpen = ref(false);
const menuButton = ref<HTMLButtonElement | null>(null);
const wide = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(min-width: 1024px)').matches);

/** Hide: the page gets the full width (remembered); focus to Menu. */
function hideSidebar() {
  sidebarHidden.value = true;
  storeSidebarHidden(true);
  void nextTick(() => menuButton.value?.focus());
}
/**
 * Menu: from 1024 px with the sidebar hidden, it brings the sidebar back
 * (focus to its current item); below 1024 px, it opens the panel.
 */
function onMenu() {
  if (wide() && sidebarHidden.value) {
    sidebarHidden.value = false;
    storeSidebarHidden(false);
    void nextTick(focusSidebarCurrent);
    return;
  }
  drawerOpen.value = true;
}
/** Focus the sidebar's current page (its first link if none is current). */
function focusSidebarCurrent() {
  const bar = document.querySelector('[data-test=sidebar]');
  (
    bar?.querySelector<HTMLElement>('[aria-current="page"]') ??
    bar?.querySelector<HTMLElement>('a')
  )?.focus();
}
function closeDrawer(back: boolean) {
  drawerOpen.value = false;
  if (back) void nextTick(() => menuButton.value?.focus());
}

// verifier-2 r77 note, lead r102: the panel is for below 1024 px. Widened
// past it (a tablet turned to landscape) with the panel open, the panel
// closes and focus goes where the wide shell has it: the sidebar's current
// page, or Menu when the sidebar is hidden (Menu shows then).
type WideQuery = {
  matches: boolean;
  addEventListener?: (
    type: 'change',
    fn: (e: { matches: boolean }) => void
  ) => void;
  removeEventListener?: (
    type: 'change',
    fn: (e: { matches: boolean }) => void
  ) => void;
};
let wideQuery: WideQuery | null = null;
function onWideChange(e: { matches: boolean }) {
  if (!e.matches || !drawerOpen.value) return;
  drawerOpen.value = false;
  void nextTick(() => {
    if (sidebarHidden.value) menuButton.value?.focus();
    else focusSidebarCurrent();
  });
}
onMounted(() => {
  wideQuery =
    (typeof window !== 'undefined' &&
      (window.matchMedia?.('(min-width: 1024px)') as WideQuery | undefined)) ||
    null;
  wideQuery?.addEventListener?.('change', onWideChange);
});
onBeforeUnmount(() => {
  wideQuery?.removeEventListener?.('change', onWideChange);
  wideQuery = null;
});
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
      class="sidebar bg-chrome border-r border-border"
      data-test="sidebar"
    >
      <ShellNav mode="side" @hide="hideSidebar" @sign-out="out" />
    </aside>
    <div class="shell-main">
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
            @click="onMenu"
          >
            {{ t('app.menu')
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
          <span class="font-bold text-lg shrink-0">{{ t('app.title') }}</span>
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
          <AccountMenu v-if="!hasNav" class="bar-account" @sign-out="out" />
        </div>
      </header>
      <div
        v-if="build.newer"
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
          <Button size="sm" data-test="new-build-reload" @click="reload">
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
             zone, so its times never show in the browser's zone first. -->
        <div
          v-if="session.token && session.zoneLoading"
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
          <div v-if="session.blocked" class="px-3 sm:px-6 pt-3 sm:pt-4">
            <Alert tone="info" data-test="route-blocked">{{
              t(session.blocked)
            }}</Alert>
          </div>
          <router-view />
        </template>
      </div>
    </div>
    <MenuDrawer
      v-if="hasNav"
      :open="drawerOpen"
      @close="closeDrawer"
      @sign-out="out"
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
.menu-button:hover {
  background: var(--color-chrome-hover);
}
.menu-button:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-focus);
}
</style>
