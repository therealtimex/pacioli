/**
 * Dialogs open at once (v0.4.94): the page behind stays inert until the last
 * one closes, and a dialog that is on the page but closed counts for nothing
 * (339177b3's S4: mounted closed, it took one off the count, so the page came
 * back to life under an open dialog).
 */
import path from 'path';
import test from 'tape';
import { mountPage } from './sfc';

const FILE = path.join(__dirname, '..', 'src/components/ui/Dialog.vue');

test('dialogs: the page is inert until the last open one closes', async (t) => {
  const g = globalThis as unknown as { document?: unknown };
  const was = g.document;
  let inert = false;
  const app = {
    setAttribute: (n: string) => void (inert = n === 'inert' || inert),
    removeAttribute: (n: string) => void (inert = n !== 'inert' && inert),
  };
  const noop = () => undefined;
  g.document = {
    title: '',
    visibilityState: 'visible',
    documentElement: {
      lang: '',
      getAttribute: () => null,
      setAttribute: noop,
    },
    body: { classList: { add: noop, remove: noop, contains: () => false } },
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: (id: string) => (id === 'app' ? app : null),
    addEventListener: noop,
    removeEventListener: noop,
  };
  try {
    const dialog = (open: boolean) => mountPage(FILE, { props: { open } });
    const first = await dialog(true);
    t.equal(inert, true, 'one open: the page behind is inert');
    const closed = await dialog(false);
    t.equal(inert, true, 'another mounts closed: still inert');
    const second = await dialog(true);
    second.unmount();
    t.equal(inert, true, 'a second over it goes: still inert');
    closed.unmount();
    t.equal(inert, true, 'the closed one goes: still inert');
    first.unmount();
    t.equal(inert, false, 'the last goes: the page is back');
    const again = await dialog(true);
    t.equal(inert, true, 'and the next one counts from zero');
    again.unmount();
    t.equal(inert, false, 'back again');
  } finally {
    g.document = was;
  }
  t.end();
});
