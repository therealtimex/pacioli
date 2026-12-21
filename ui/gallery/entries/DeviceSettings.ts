import { h } from 'vue';
import DeviceSettings from '../../src/components/DeviceSettings.vue';
import { build } from '../../src/lib/build';
import { as, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { defineEntry } from '../types';

/**
 * Issue 247 (task st247): Settings' This device, every sign-in's: the
 * theme, the language, the sidebar, what this browser remembers, and the
 * app's version. The remembered owner name is the owner's row only.
 */
const device =
  (who: SampleSession, o: { newer?: boolean; noStorage?: boolean } = {}) =>
  () =>
    as(who, () => {
      build.newer = Boolean(o.newer);
      return h(DeviceSettings, {
        owner: who.role === 'approver' && who.credential === 'owner',
        noStorage: Boolean(o.noStorage),
        onReload: () => undefined,
      });
    });

export default defineEntry({
  id: 'device-settings',
  title: 'Settings: This device',
  group: 'Setup',
  source: 'DeviceSettings.vue',
  about:
    'Settings’ This device tab (issue 247): Appearance and language, Saved on this device, App. Each choice applies at once, with no reason and no company record. The owner also sees the remembered owner sign-in name; a cashier, a named approver and a viewer see this alone, without tabs. Show notices again is disabled while none are hidden; Forget while no name is remembered.',
  states: [
    {
      id: 'owner',
      kind: 'default',
      label: 'The owner: up to date',
      render: device(SIGNED_IN.owner),
    },
    {
      id: 'newer',
      kind: 'other',
      label: 'A newer build is ready: Reload to update',
      render: device(SIGNED_IN.owner, { newer: true }),
    },
    {
      id: 'no-storage',
      kind: 'error',
      label: 'This device can’t store: the choices last for this page',
      render: device(SIGNED_IN.owner, { noStorage: true }),
    },
    {
      id: 'cashier',
      kind: 'other',
      label: 'A cashier: no remembered-name row',
      render: device(SIGNED_IN.cashier),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A viewer: no remembered-name row',
      render: device(SIGNED_IN.viewer),
    },
    {
      id: 'polish',
      kind: 'long',
      label: 'Polish, a newer build ready',
      render: device({ ...SIGNED_IN.owner, lang: 'pl' }, { newer: true }),
    },
  ],
  notApplicable: {
    focus:
      'Native selects, a field and buttons, each with the theme’s focus ring.',
    disabled:
      'Forget and Show notices again are disabled in the default state while nothing is remembered or hidden.',
    loading:
      'Nothing is read from the server: the version comes with the app, and the newer-build check is the shell’s.',
  },
});
