/**
 * G3 S2: StateBlock (ui/src/components/ui/StateBlock.vue) says loading,
 * empty, failed or ready one way: busy while loading, "Loaded" said
 * politely once when loading ends (not for a failure, which its Alert
 * says), and Try again asks the page to retry. Rendered (#58 style).
 */
import path from 'path';
import test from 'tape';
import { defineComponent, h, ref } from 'vue';
import type { DefineComponent } from 'vue';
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
  t.equal(said(), '', 'a failure is not said as loaded');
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
