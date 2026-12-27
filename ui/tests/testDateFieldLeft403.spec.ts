/**
 * Issue 403: leaving a date that isn't whole shows its format below the field.
 * Shown between press and release, it moved the page under the pointer and the
 * click missed its button. It waits for the click; by the keyboard it doesn't.
 * Synthetic (shared rule 9).
 */
import path from 'path';
import test from 'tape';
import { allNodes, forgetCompiled, mountPage, settle } from './sfc';
import type { TestNode } from './sfc';

const field = path.resolve(__dirname, '../src/components/ui/DateField.vue');
type Listener = () => void;

test('403: the format waits for the click that leaves the date', async (t) => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const listeners = new Map<string, Set<Listener>>();
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: (type: string, f: Listener) =>
        listeners.set(type, (listeners.get(type) ?? new Set()).add(f)),
      removeEventListener: (type: string, f: Listener) =>
        listeners.get(type)?.delete(f),
    },
  });
  const fire = (type: string) =>
    [...(listeners.get(type) ?? [])].forEach((f) => f());
  const wait = async (ms: number) => {
    await new Promise((r) => setTimeout(r, ms));
    await settle(2);
  };
  const m = await mountPage(field, {
    props: { id: 'left', modelValue: '' },
  });
  const input = (x: typeof m) =>
    allNodes(x.root).find(
      (n) => n.tag === 'input' && n.props.type === 'text'
    ) as TestNode;
  const on = (name: 'onFocus' | 'onBlur') =>
    (input(m).props[name] as Listener)();
  const shown = () => m.byTest('field-error').length;
  try {
    on('onFocus');
    // A click inside the field first: it goes on listening.
    ['pointerdown', 'pointerup', 'click'].forEach(fire);
    await wait(5);
    fire('pointerdown');
    on('onBlur');
    await settle(2);
    t.equal(shown(), 0, 'pressed: nothing moves');
    fire('pointerup');
    await wait(20);
    t.equal(shown(), 0, 'nor before the click has arrived');
    fire('click');
    t.equal(shown(), 0, 'nor while it does');
    await wait(5);
    t.equal(shown(), 1, 'after it, the format');
    t.equal(
      [...listeners.values()].reduce((n, x) => n + x.size, 0),
      0,
      'and nothing listens any more'
    );
  } finally {
    m.unmount();
  }
  // A touch screen: the finger is up before the field is left.
  const f = await mountPage(field, { props: { id: 'tap', modelValue: '' } });
  try {
    (input(f).props.onFocus as Listener)();
    ['pointerdown', 'pointerup'].forEach(fire);
    (input(f).props.onBlur as Listener)();
    await settle(2);
    t.equal(f.byTest('field-error').length, 0, 'tapped: nothing moves');
    // A scroll, say: no click ever comes.
    await wait(450);
    t.equal(f.byTest('field-error').length, 1, 'without a click, soon after');
  } finally {
    f.unmount();
  }
  const k = await mountPage(field, { props: { id: 'tab', modelValue: '' } });
  try {
    (input(k).props.onFocus as Listener)();
    (input(k).props.onBlur as Listener)();
    await settle(2);
    t.equal(k.byTest('field-error').length, 1, 'by the keyboard, at once');
  } finally {
    k.unmount();
    if (had) Object.defineProperty(globalThis, 'window', had);
    else delete (globalThis as { window?: unknown }).window;
    forgetCompiled();
  }
  t.end();
});
