/**
 * G3 S2: StateBlock (ui/src/components/ui/StateBlock.vue) says loading,
 * empty, failed or ready one way: busy while loading, "Loaded" said
 * politely once when loading ends (not for a failure, which its Alert
 * says, and the line "Didn't load": task gp2), and Try again asks the page
 * to retry. Rendered (#58 style).
 *
 * G3, ga1 follow-up 3: after Try again, StateBlock puts focus back (the
 * page's title, what loaded, or nowhere; the new Try again if it failed
 * again) through lib/focusHeading's focusAfterIfStill, which this spec
 * also checks on a stand-in document.
 */
import path from 'path';
import test from 'tape';
import { defineComponent, h, ref } from 'vue';
import type { DefineComponent } from 'vue';
import { focusAfterIfStill } from '../src/lib/focusHeading';
import { session } from '../src/lib/session';
import { allNodes, loadSfc, mountSfc, settle, textOf } from './sfc';

const FILE = path.resolve(__dirname, '../src/components/ui/StateBlock.vue');

test('StateBlock G3 S2: busy while loading, "Loaded" said once when it ends, a failure says itself, Try again retries', async (t) => {
  session.lang = 'en';
  const StateBlock = loadSfc(FILE) as DefineComponent;
  const state = ref<'loading' | 'empty' | 'error' | 'ready'>('loading');
  let retries = 0;
  const m = mountSfc(
    defineComponent({
      render: () =>
        h(
          StateBlock,
          {
            state: state.value,
            rows: 2,
            error: 'The list didn’t load: Pacioli isn’t answering.',
            onRetry: () => (retries += 1),
          },
          {
            default: () => h('p', { 'data-test': 'rows' }, 'The rows'),
            empty: () => 'Nothing yet',
          }
        ),
    }),
    {}
  );
  const said = () => textOf(m.byTest('state-announce')!).trim();
  const busy = () => m.byTest('state-block')?.props['aria-busy'];
  await settle();
  t.equal(busy(), 'true', 'loading: the region is busy');
  t.equal(said(), '', 'nothing said yet');
  t.notOk(m.byTest('rows'), 'no content while loading');

  state.value = 'ready';
  await settle();
  t.equal(busy(), undefined, 'ready: not busy');
  t.equal(said(), 'Loaded', 'loading ended: "Loaded", politely');
  t.ok(m.byTest('rows'), 'the content');
  t.equal(
    m.byTest('state-announce')?.props['aria-live'],
    'polite',
    'a polite live region'
  );

  state.value = 'loading';
  await settle();
  t.equal(said(), '', 'loading again: cleared, so the next end is said again');
  state.value = 'error';
  await settle();
  t.equal(
    said(),
    'Didn’t load',
    'a failure is not said as loaded: its own words (task gp2)'
  );
  const alert = allNodes(m.root).find((n) => n.props.role === 'alert');
  t.ok(
    alert && /Pacioli isn’t answering/.test(textOf(alert)),
    'the failure, in words, in an alert'
  );
  m.click('state-retry');
  t.equal(retries, 1, 'Try again asks the page to retry');

  state.value = 'loading';
  await settle();
  state.value = 'empty';
  await settle();
  t.equal(said(), 'Loaded', 'an empty list is loaded too');
  t.ok(/Nothing yet/.test(textOf(m.root)), 'the empty line');
  m.unmount();
  t.end();
});

test('StateBlock G3 S2: a failure with no words from the page still says it didn’t load and nothing changed, in the page’s language', async (t) => {
  const StateBlock = loadSfc(FILE) as DefineComponent;
  for (const [lang, words] of [
    ['en', /This didn’t load\. Nothing was changed\./],
    ['vi', /Không tải được\. Không có gì bị thay đổi\./],
  ] as const) {
    session.lang = lang;
    const m = mountSfc(
      defineComponent({ render: () => h(StateBlock, { state: 'error' }) }),
      {}
    );
    await settle();
    const alert = allNodes(m.root).find((n) => n.props.role === 'alert');
    t.ok(alert && words.test(textOf(alert)), `${lang}: the plain line`);
    t.ok(m.byTest('state-retry'), `${lang}: and Try again`);
    m.unmount();
  }
  session.lang = 'en';
  t.end();
});

test('StateBlock task gp2: a re-read that fails without loading says it didn’t load, never "Loaded"; a Try again that loads without loading says "Loaded"', async (t) => {
  const StateBlock = loadSfc(FILE) as DefineComponent;
  for (const [lang, loaded, notLoaded] of [
    ['en', 'Loaded', 'Didn’t load'],
    ['vi', 'Đã tải xong', 'Không tải được'],
    ['pl', 'Wczytano', 'Nie wczytano'],
  ] as const) {
    session.lang = lang;
    const state = ref<'loading' | 'empty' | 'error' | 'ready'>('loading');
    const m = mountSfc(
      defineComponent({
        render: () =>
          h(
            StateBlock,
            { state: state.value },
            { default: () => h('p', 'The rows') }
          ),
      }),
      {}
    );
    const said = () => textOf(m.byTest('state-announce')!).trim();
    await settle();
    state.value = 'ready';
    await settle();
    t.equal(said(), loaded, `${lang}: loaded`);
    // StatutoryForms keeps its list on a new date: a failed re-read goes
    // from ready to error with no loading in between.
    state.value = 'error';
    await settle();
    t.equal(said(), notLoaded, `${lang}: ready to error: not "Loaded"`);
    state.value = 'ready';
    await settle();
    t.equal(said(), loaded, `${lang}: error to ready: loaded again`);
    state.value = 'empty';
    await settle();
    t.equal(said(), loaded, `${lang}: ready to empty: unchanged`);
    m.unmount();
  }
  session.lang = 'en';
  t.end();
});

type State = 'loading' | 'empty' | 'error' | 'ready';

/**
 * A StateBlock whose focusAfterIfStill is recorded, mounted in `state`; the
 * page's retry is `onRetry`.
 */
async function withFocus(
  props: Record<string, unknown>,
  onRetry: (state: { value: State }) => unknown
) {
  const asked: unknown[][] = [];
  const StateBlock = loadSfc(FILE, {
    '../../lib/focusHeading': {
      focusAfterIfStill: async (...args: unknown[]) => {
        asked.push(args);
        return true;
      },
    },
  }) as DefineComponent;
  const state = ref<State>('error');
  const m = mountSfc(
    defineComponent({
      render: () =>
        h(
          StateBlock,
          { state: state.value, ...props, onRetry: () => onRetry(state) },
          { default: () => h('p', 'The rows') }
        ),
    }),
    {}
  );
  await settle();
  const root = allNodes(m.root).find((n) => n.props.class === 'ui-state')!;
  return { m, state, asked, uid: String(root.props.id) };
}

/** A read that shows loading, then ends in `end`. */
const read = (end: State) => async (state: { value: State }) => {
  state.value = 'loading';
  await settle();
  state.value = end;
};

test('StateBlock ga1 follow-up 3: after Try again loads, focus goes to the title, to what loaded, or stays with the page', async (t) => {
  session.lang = 'en';
  for (const [retryFocus, end, want] of [
    [undefined, 'ready', 'main h1'],
    [undefined, 'empty', 'main h1'],
    ['block', 'ready', '-block'],
    ['none', 'ready', null],
  ] as const) {
    const { m, asked, uid } = await withFocus(
      retryFocus ? { retryFocus } : {},
      read(end)
    );
    t.match(uid, /^ui-state-\d+$/, 'each StateBlock has its own id');
    m.click('state-retry');
    await settle();
    t.deepEqual(
      asked,
      want === null
        ? []
        : [[want === '-block' ? `#${uid}-block` : want, `#${uid}`]],
      `retryFocus ${retryFocus ?? 'title (default)'}, ${end}: ${
        want ?? 'no move'
      }, only while focus is still in the block`
    );
    m.unmount();
  }
  t.end();
});

test('StateBlock ga1 follow-up 3: when Try again fails again, focus goes to the new Try again, with or without loading in between', async (t) => {
  for (const [how, retry] of [
    ['through loading', read('error')],
    ['at once', async () => undefined],
  ] as const) {
    for (const retryFocus of ['title', 'none'] as const) {
      const { m, asked, uid } = await withFocus({ retryFocus }, retry);
      m.click('state-retry');
      await settle();
      t.deepEqual(
        asked,
        [[`#${uid}-retry`, `#${uid}`]],
        `failed again ${how} (${retryFocus}): the new Try again`
      );
      t.equal(
        allNodes(m.root).find((n) => n.props['data-test'] === 'state-retry')
          ?.props.id,
        `${uid}-retry`,
        'which has that id'
      );
      m.unmount();
    }
  }
  t.end();
});

test('StateBlock ga1 follow-up 3: a retry that returns nothing is followed by its state; a load nobody asked for moves no focus', async (t) => {
  let later: { value: State } | null = null;
  const { m, asked, uid } = await withFocus({}, (state) => {
    state.value = 'loading';
    later = state;
  });
  m.click('state-retry');
  await settle();
  t.deepEqual(asked, [], 'still loading: nothing yet');
  later!.value = 'ready';
  await settle();
  t.deepEqual(asked, [['main h1', `#${uid}`]], 'loaded: the title');
  asked.length = 0;
  later!.value = 'loading';
  await settle();
  later!.value = 'ready';
  await settle();
  t.deepEqual(asked, [], 'a later load without Try again: focus stays');
  m.unmount();
  t.end();
});

/** A stand-in document: what has focus, and the elements by selector. */
function standIn(active: string | 'body' | null, inside: string[]) {
  const made: Record<
    string,
    { focused: unknown; attrs: Record<string, string> }
  > = {};
  const el = (sel: string, tagName: string) => {
    made[sel] = { focused: null, attrs: {} };
    return {
      tagName,
      focus: (o?: unknown) => (made[sel].focused = o ?? true),
      hasAttribute: (a: string) => a in made[sel].attrs,
      setAttribute: (a: string, v: string) => (made[sel].attrs[a] = v),
    };
  };
  const els: Record<string, unknown> = {
    'main h1': el('main h1', 'H1'),
    '#s-retry': el('#s-retry', 'BUTTON'),
  };
  const body = {};
  const doc = {
    body,
    activeElement:
      active === 'body'
        ? body
        : active === null
        ? null
        : { closest: (s: string) => (inside.includes(s) ? {} : null) },
    querySelector: (sel: string) => els[sel] ?? null,
  };
  return { doc, made };
}

test('focusAfterIfStill ga1 follow-up 3: focus moves only while it is still where the action left it', async (t) => {
  for (const [active, inside, moved] of [
    ['in', ['#s'], true],
    ['body', [], true],
    [null, [], true],
    ['elsewhere', [], false],
  ] as const) {
    const { doc, made } = standIn(
      active === 'in' || active === 'elsewhere' ? 'x' : active,
      [...inside]
    );
    const done = await focusAfterIfStill('main h1', '#s', {}, doc);
    t.deepEqual(
      [done, Boolean(made['main h1'].focused)],
      [moved, moved],
      `focus ${active ?? 'on nothing'}: ${moved ? 'moves' : 'stays'}`
    );
  }
  const a = standIn('body', []);
  await focusAfterIfStill('main h1', '#s', { preventScroll: true }, a.doc);
  t.deepEqual(
    [a.made['main h1'].focused, a.made['main h1'].attrs.tabindex],
    [{ preventScroll: true }, '-1'],
    'a heading takes tabindex -1; preventScroll keeps the page where it is'
  );
  const b = standIn('body', []);
  await focusAfterIfStill('#s-retry', '#s', {}, b.doc);
  t.deepEqual(
    [b.made['#s-retry'].focused, b.made['#s-retry'].attrs],
    [true, {}],
    'a button takes focus as it is'
  );
  t.equal(
    await focusAfterIfStill('#gone', '#s', {}, standIn('body', []).doc),
    false,
    'nothing to focus: false'
  );
  const g = globalThis as { document?: unknown };
  const had = g.document;
  delete g.document;
  try {
    t.equal(
      await focusAfterIfStill('main h1', '#s'),
      false,
      'no document (Node): false, no error'
    );
  } finally {
    if (had !== undefined) g.document = had;
  }
  t.end();
});
