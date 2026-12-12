/**
 * G3 S10a: a Screen in the app's real shell (AppShell: the sidebar from
 * 1024 px, the bar with Menu below it, the menu's panel), signed in with a
 * sample sign-in (as.ts) on the Screen's own address, so the menu marks
 * it. Menu opens and closes its panel and Hide hides the sidebar, as in
 * App.vue; the menu as on master. Gallery glue only: the app wires the
 * same through App.vue and the router.
 */
import { defineComponent, h, ref } from 'vue';
import type { VNodeChild } from 'vue';
import AppShell from '../src/components/AppShell.vue';
import { as } from './as';
import type { SampleSession } from './as';

export interface ScreenShell {
  /** Who is signed in (as.ts SIGNED_IN, or a variant of one). */
  who: SampleSession;
  /** The app address the Screen has (the menu marks it). */
  route: string;
  /** This page's width (lib/nav PAGE_WIDTHS). */
  pageWidth?: string;
}

/** `screen` in the real shell, signed in as `o.who`. */
export function inShell(o: ScreenShell, screen: () => VNodeChild): VNodeChild {
  const who: SampleSession = { ...o.who, route: o.route };
  return as(who, () =>
    h(
      defineComponent({
        setup() {
          const drawer = ref(false);
          const hidden = ref(false);
          return () =>
            h(
              AppShell,
              {
                hasNav: true,
                sidebarHidden: hidden.value,
                drawerOpen: drawer.value,
                menuCount: who.waiting && who.waiting > 0 ? who.waiting : null,
                pageWidth: o.pageWidth ?? '72',
                pageCentred: false,
                newer: false,
                onMenu: () => (drawer.value = true),
                onCloseDrawer: () => (drawer.value = false),
                onHide: () => (hidden.value = true),
              },
              () => screen()
            );
        },
      })
    )
  );
}
