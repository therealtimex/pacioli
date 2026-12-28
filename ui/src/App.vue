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
import { leave } from './lib/leave';
import { session, t } from './lib/session';
import { api } from './lib/useApi';
import { build } from './lib/build';
import { focusHeading } from './lib/focusHeading';
import { loadCompany } from './lib/companyLoad';
import { isHousehold } from './lib/household';
import { isUs } from './lib/donors';
import { loadTypeHistory, type TypesInForce } from './lib/typeHistory';
import { PAGE_CENTRED, PAGE_WIDTHS, routeTitleKey } from './lib/nav';
import {
  setSidebarHidden,
  sidebar,
  storedSidebarHidden,
} from './lib/sidebar';
import { waiting, waitingShown } from './lib/waiting';
import { pageRound } from './lib/oldFigures';
import { APP_TITLE, setTitleBase } from './lib/usePageTitle';
import type { CompanyView } from './lib/views';
import AppShell from './components/AppShell.vue';
import PasswordAgain from './components/PasswordAgain.vue';

const router = useRouter();
const route = useRoute();

// S4-1 (ui r91 U1): the tab names the page and the company, "Page ·
// Company · Pacioli"; a page showing one document names it over this.
watchEffect(() => {
  if (typeof document === 'undefined') return;
  const key = routeTitleKey(String(route.name ?? ''));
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

// ui r149 (112b follow-up 8): a household business's earlier types, so
// the menu keeps Statutory forms while one of them had DNN forms
// (lib/typeHistory). Read once per company; other types don't need it.
// issue 105 (105-7; PRODUCTUX-2 §1): a US company's too, so Foundation stays
// in the menu while the company was a private foundation in any year.
watch(
  () => [session.token, session.company?.id, session.companyView] as const,
  ([tk, id, cv]) => {
    // Issue 360: no menu on a person's own device.
    if (session.device) return;
    if (!tk || !id || !(isHousehold(cv) || isUs(cv?.country))) return;
    void loadTypeHistory(id, () =>
      api.view<{ organizationTypes: TypesInForce }>(tk, 'organization-types')
    );
  },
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

// Issue 376: whether this file is a copy. The sign-in page has it from
// /api/health (one company open); signed in, the session says it when the
// company loads, and it is asked again on a later page, at most once a
// minute: the owner may have marked the file elsewhere meanwhile. Not for a
// viewer, whose every read is recorded.
let copyAskedAt = 0;
async function readCopy() {
  const tk = session.token;
  if (tk && (!session.company || session.role === 'viewer')) return;
  if (tk && Date.now() - copyAskedAt < 60_000) return;
  copyAskedAt = Date.now();
  try {
    const { companyCopy } = tk
      ? (await api.session(tk)).company
      : await api.health();
    if (session.token === tk) session.companyCopy = companyCopy ?? null;
  } catch {
    /* what is shown stays */
  }
}
watch(
  () => [session.token, route.path] as const,
  () => void readCopy(),
  { immediate: true }
);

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
  leave();
  void router.push({ name: 'signin' });
}

// #71 (ui r94): the left sidebar from 1024 px, the bar and the Menu's panel
// below it. A cashier has no menu (the till only; the account in the bar).
const hasNav = computed(
  // Issue 360: nor has a person's own device: its page leads to the rest.
  () => Boolean(session.token) && session.role !== 'cashier' && !session.device
);
// Issue 247: shared with Settings' This device (lib/sidebar), so its
// choice applies here at once.
sidebar.hidden = storedSidebarHidden();
const sidebarHidden = computed(() => sidebar.hidden);
/** r95: this page's content width (lib/nav PAGE_WIDTHS); 72 rem if unset. */
const pageWidth = computed(() => PAGE_WIDTHS[String(route.name ?? '')] ?? '72');
const pageCentred = computed(() => PAGE_CENTRED.has(String(route.name ?? '')));
const drawerOpen = ref(false);
/** The shell (AppShell's exposed focusMenu). */
const shell = ref<{ focusMenu: () => void } | null>(null);
const wide = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(min-width: 1024px)').matches);

/** Hide: the page gets the full width (remembered); focus to Menu. */
function hideSidebar() {
  setSidebarHidden(true);
  void nextTick(() => {
    shell.value?.focusMenu();
  });
}
/**
 * Menu: from 1024 px with the sidebar hidden, it brings the sidebar back
 * (focus to its current item); below 1024 px, it opens the panel.
 */
function onMenu() {
  if (wide() && sidebarHidden.value) {
    setSidebarHidden(false);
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
  if (back)
    void nextTick(() => {
      shell.value?.focusMenu();
    });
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
    if (sidebarHidden.value) shell.value?.focusMenu();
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
  <AppShell
    ref="shell"
    :has-nav="hasNav"
    :sidebar-hidden="sidebarHidden"
    :drawer-open="drawerOpen"
    :menu-count="menuCount"
    :page-width="pageWidth"
    :page-centred="pageCentred"
    :newer="build.newer"
    @hide="hideSidebar"
    @menu="onMenu"
    @close-drawer="closeDrawer"
    @sign-out="out"
    @reload="reload"
  >
    <router-view :key="pageRound" />
  </AppShell>
  <PasswordAgain />
</template>
