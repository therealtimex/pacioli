import { defineComponent, h, onMounted, ref } from 'vue';
import Button from '../../../src/components/ui/Button.vue';
import StateBlock from '../../../src/components/ui/StateBlock.vue';
import { as, SIGNED_IN } from '../../as';
import { PARTIES } from '../../demo';
import { defineEntry } from '../../types';

/** What a page shows once its rows are there. */
const rows = () =>
  h(
    'ul',
    { class: 'space-y-2' },
    ['SINV-1037 · 1,240.00', 'SINV-1038 · 86.50', 'SINV-1039 · 412.00'].map(
      (r) => h('li', { class: 'tnum' }, `${PARTIES.customer} · ${r}`)
    )
  );

const empty = (state: 'empty', words: [string, string, string]) =>
  h(
    StateBlock,
    { state },
    {
      empty: () => words[0],
      'empty-description': () => words[1],
      'empty-action': () =>
        h(Button, { to: '/new/sales-invoice' }, () => words[2]),
    }
  );

/** Loading, then ready a moment later: the polite "Loaded", once. */
const Announce = defineComponent({
  setup() {
    const state = ref<'loading' | 'ready'>('loading');
    onMounted(() => setTimeout(() => (state.value = 'ready'), 300));
    return () => h(StateBlock, { state: state.value, rows: 3 }, rows);
  },
});

export default defineEntry({
  id: 'state-block',
  title: 'StateBlock',
  group: 'Base components',
  source: 'ui/StateBlock.vue',
  about:
    'A part of a page that loads, one way everywhere: Skeleton while loading (aria-busy), EmptyState with an action, a danger Alert with Try again, or the content. When loading ends it says so, politely, once.',
  states: [
    {
      id: 'ready',
      kind: 'default',
      label: 'Ready: the content',
      render: () => h(StateBlock, { state: 'ready' }, rows),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading: blocks for the rows to come',
      render: () => h(StateBlock, { state: 'loading', rows: 4 }, rows),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Empty: what is empty, what to do, an action',
      render: () =>
        empty('empty', [
          'No sales invoices yet',
          'Your agent drafts them from your orders, or you can start one.',
          'New sales invoice',
        ]),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Failed: what went wrong, and Try again',
      render: () =>
        h(StateBlock, {
          state: 'error',
          error:
            'The sales invoices didn’t load: Pacioli isn’t answering. Your data is safe.',
        }),
    },
    {
      id: 'error-plain',
      kind: 'error',
      label: 'Failed, and the page gave no words: the plain line',
      render: () => h(StateBlock, { state: 'error' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Try again',
      focus: '[data-test=state-retry]',
      render: () =>
        h(StateBlock, {
          state: 'error',
          error: 'The sales invoices didn’t load: Pacioli isn’t answering.',
        }),
    },
    {
      id: 'announce',
      kind: 'other',
      label: 'Loading, then ready: “Loaded” is said once',
      render: () => h(Announce),
    },
    {
      id: 'vi-long',
      kind: 'long',
      label: 'In Vietnamese: a long failure and a long empty line',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'vi' }, () =>
          h('div', { class: 'space-y-6' }, [
            h(StateBlock, {
              state: 'error',
              error:
                'Không tải được danh sách hóa đơn bán hàng của Công ty TNHH Thương mại và Dịch vụ Mẫu Thuế (sample): máy chủ Pacioli không trả lời. Dữ liệu của bạn vẫn an toàn.',
            }),
            empty('empty', [
              'Chưa có hóa đơn bán hàng nào trong kỳ từ 2026-01-01 đến 2026-12-12',
              'Trợ lý kế toán sẽ lập nháp từ các đơn hàng của bạn, hoặc bạn có thể tự lập một hóa đơn mới.',
              'Lập hóa đơn bán hàng',
            ]),
          ])
        ),
    },
  ],
  notApplicable: {
    disabled:
      'not a control; its Try again is never disabled (a retry while loading is just loading)',
  },
});
