<script setup lang="ts">
/**
 * Issue 268: Month end, the approvals that a person withdrew for this period's
 * documents, and what became of each (agent-tools/withdrawnAtClose.ts). Those
 * with open money stand first and by themselves, also from earlier periods. The
 * answer is given on the withdrawn request's page. It stops nothing.
 */
import { computed } from 'vue';
import type {
  WithdrawnAtClose,
  WithdrawnRow,
} from '../../../agent-tools/viewTypes';
import { amtNamed, day, when } from '../lib/format';
import { t } from '../lib/session';
import { withDays } from '../lib/withdraw';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  list: WithdrawnAtClose;
  currency: string;
}>();
const open = computed(() => props.list.rows.filter((r) => r.money?.isOpen));
/** Settled, but their day in the books is wrong: never folded away. */
const wrong = computed(() =>
  props.list.rows.filter((r) => !r.money?.isOpen && r.money?.wrongDay)
);
const rest = computed(() =>
  props.list.rows.filter((r) => !r.money?.isOpen && !r.money?.wrongDay)
);
/** Those not shown, as the list is cut. */
const cut = computed(() => props.list.count - props.list.rows.length);

const nameOf = (r: WithdrawnRow) => ({
  name: r.name,
  date: day(r.date),
  who: r.withdrawn.by,
  at: r.withdrawn.at ? when(r.withdrawn.at) : '',
});
const line = (r: WithdrawnRow) =>
  t(
    r.action === 'cancel' ? 'close.withdrawn.rowCancel' : 'close.withdrawn.row',
    nameOf(r)
  );
const isPosted = (r: WithdrawnRow) => r.state === 'posted';
function moneyOf(r: WithdrawnRow): string[] {
  const on = r.money?.on ? day(r.money.on) : '';
  if (r.money?.wrongDay)
    return [
      t('close.withdrawn.money.wrongDay', {
        on,
        payments: withDays(r.money.wrongDay),
      }),
    ];
  if (!r.money?.isOpen) return [];
  const what =
    r.money.said === 'unknown'
      ? isPosted(r)
        ? 'unknownPosted'
        : 'unknown'
      : r.money.otherDay
      ? 'sentOtherDay'
      : r.money.said;
  return [
    t(`close.withdrawn.money.${what}`, {
      on,
      payments: withDays(r.money.otherDay),
    }),
    r.money.noAnswer || !r.approval
      ? t('close.withdrawn.noAnswer')
      : t(
          r.withdrawn.mayAnswer
            ? 'close.withdrawn.answer'
            : 'close.withdrawn.answerOwner',
          { who: r.withdrawn.mayAnswer ?? '', approval: r.approval }
        ),
  ];
}
const amount = (r: WithdrawnRow, v: string | null) =>
  v === null ? '–' : amtNamed(v, r.changed?.currency ?? props.currency);
function changesOf(r: WithdrawnRow): string[] {
  const c = r.changed;
  if (!c) return [];
  const pair = (
    key: string,
    x: { from: string | null; to: string | null } | undefined,
    show = (v: string | null) => v ?? '–'
  ) =>
    x
      ? [
          t(`close.withdrawn.changed.${key}`, {
            was: show(x.from),
            is: show(x.to),
          }),
        ]
      : [];
  const to = c.date?.to;
  return [
    ...pair('date', c.date, (v) => (v ? day(v) : '–')),
    ...(to && to.slice(0, 7) !== r.date.slice(0, 7)
      ? [t('close.withdrawn.moved', { period: r.date.slice(0, 7) })]
      : []),
    ...pair('amount', c.amount, (v) => amount(r, v)),
    ...pair('party', c.party),
    ...pair('account', c.account),
    ...(c.other ? [t('close.withdrawn.changed.more')] : []),
  ];
}
const textsOf = (r: WithdrawnRow): string[] => [
  ...moneyOf(r),
  t(`close.withdrawn.state.${r.state}`, {
    request: r.request ?? '',
    by: r.by ?? '',
  }),
  ...changesOf(r),
  ...(r.instead?.length
    ? [
        t('close.withdrawn.instead', {
          names: r.instead.map((x) => x.name).join(', '),
        }),
      ]
    : []),
];
const links = (r: WithdrawnRow) => [
  // One that isn't there has no page.
  ...(['gone', 'otherDocument'].includes(r.state)
    ? []
    : [{ schemaName: r.schemaName, name: r.name }]),
  ...(r.instead ?? []),
  ...(r.money?.otherDay ?? r.money?.wrongDay ?? []),
  ...[r.approval, r.request].flatMap((name) =>
    name ? [{ schemaName: 'AgentApproval', name }] : []
  ),
];
const groups = computed(() => [
  ...(open.value.length ? [{ id: 'open', rows: open.value }] : []),
  ...(wrong.value.length ? [{ id: 'day', rows: wrong.value }] : []),
  ...(rest.value.length ? [{ id: 'rest', rows: rest.value }] : []),
]);
</script>

<template>
  <component
    :is="list.open ? Notice : 'div'"
    v-bind="
      list.open
        ? {
            level: 'attention',
            title: t('close.withdrawn.titleOpen', { count: String(list.open) }),
          }
        : { class: 'text-sm' }
    "
    data-test="withdrawn-at-close"
  >
    <!-- With no open money there is nothing to do: no box around it. -->
    <p v-if="!list.open">
      {{ t('close.withdrawn.title', { count: String(list.count) }) }}
    </p>
    <component
      :is="g.id === 'rest' ? 'details' : 'div'"
      v-for="g in groups"
      :key="g.id"
      class="mt-2"
      :data-test="`withdrawn-at-close-${g.id}`"
    >
      <summary v-if="g.id === 'rest'" class="cursor-pointer">
        {{
          t(
            open.length || wrong.length
              ? 'close.withdrawn.others'
              : 'close.withdrawn.show',
            {
              count: String(g.rows.length),
            }
          )
        }}
      </summary>
      <ul class="mt-2 list-disc space-y-2 pl-5">
        <li v-for="(r, i) in g.rows" :key="`${r.approval} ${r.name} ${i}`">
          <LinkedText :text="line(r)" :documents="links(r)" />
          <p v-for="text in textsOf(r)" :key="text" class="mt-1">
            <LinkedText :text="text" :documents="links(r)" />
          </p>
        </li>
      </ul>
    </component>
    <p v-if="cut > 0" class="mt-2">
      {{ t('close.withdrawn.cut', { count: String(cut) }) }}
    </p>
  </component>
</template>
