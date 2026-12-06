import { defineComponent, h, ref } from 'vue';
import Tabs from '../../../src/components/ui/Tabs.vue';
import type { TabItem } from '../../../src/components/ui/types';
import { LONG_LABEL } from '../../demo';
import { defineEntry } from '../../types';

function demo(items: TabItem[], base: string) {
  return defineComponent({
    setup() {
      const chosen = ref(items[0].value);
      return () => [
        h(Tabs, {
          modelValue: chosen.value,
          'onUpdate:modelValue': (v: string) => (chosen.value = v),
          items,
          label: 'Status',
          idBase: base,
          controls: `${base}-panel`,
        }),
        h(
          'div',
          {
            id: `${base}-panel`,
            role: 'tabpanel',
            'aria-labelledby': `${base}-${chosen.value}`,
            class: 'mt-3 text-sm text-text-muted',
          },
          `Showing: ${items.find((i) => i.value === chosen.value)?.label ?? ''}`
        ),
      ];
    },
  });
}

const STATUS: TabItem[] = [
  { value: 'waiting', label: 'Waiting' },
  { value: 'decided', label: 'Decided' },
  { value: 'all', label: 'All' },
];
const LONG_ITEMS: TabItem[] = [
  { value: 'a', label: LONG_LABEL },
  { value: 'b', label: 'Częściowo zafakturowane' },
  { value: 'c', label: 'Đã lập hóa đơn một phần' },
  { value: 'd', label: 'Do zafakturowania' },
];
const DEFAULT = demo(STATUS, 'g-tabs-1');
const FOCUS = demo(STATUS, 'g-tabs-2');
const LONG_DEMO = demo(LONG_ITEMS, 'g-tabs-3');

export default defineEntry({
  id: 'tabs',
  title: 'Tabs',
  group: 'Base components',
  source: 'ui/Tabs.vue',
  about:
    'One choice of what a region shows. Only the chosen tab is in the Tab order; arrows, Home and End move and choose.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Default',
      render: () => h(DEFAULT),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus (the chosen tab)',
      focus: '[role=tab][aria-selected=true]',
      render: () => h(FOCUS),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long labels (they wrap to a second row)',
      render: () => h(LONG_DEMO),
    },
  ],
  notApplicable: {
    disabled: 'no disabled tab: a choice with nothing behind it isn’t offered',
    loading: 'the region below loads (Skeleton), not the tabs',
    error: 'the region below shows the error (Alert)',
  },
});
