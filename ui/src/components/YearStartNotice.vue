<script setup lang="ts">
/**
 * Issue 349: Month end, Vietnam: last year's result isn't right on 4211. Why
 * the month isn't ready (`blocks`), or what is still to do or to ask though
 * it is. It says what was moved, by which entries, the right amount, and what
 * to ask the agent for; the accountant comes first when the year's statements
 * are filed.
 */
import { computed } from 'vue';
import { amt, day } from '../lib/format';
import { correctedLater, yearStartNotes } from '../lib/periodClose';
import type {
  PeriodCloseCheck,
  YearStartEntry,
  YearStartWrong,
} from '../lib/periodClose';
import { t } from '../lib/session';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  check: PeriodCloseCheck;
  /** The books are closed to this day. */
  lock: string | null;
  /** The page has its own “Close anyway”. */
  mayClose?: boolean;
}>();
const found = computed(() => yearStartNotes(props.check));
const rows = computed(() => [...found.value.blocks, ...found.value.notes]);
const title = computed(() =>
  found.value.blocks.length + found.value.notes.length === 0
    ? 'close.yearStart.askTitle'
    : correctedLater(props.check) && !found.value.notes.length
    ? 'close.yearStart.sinceTitle'
    : 'close.yearStart.title'
);
/** Something is still to draft. */
const toDraft = computed(() =>
  rows.value.filter((r) => !r.since && !found.value.unsure.includes(r.date))
);
const dates = computed(() => toDraft.value.map((r) => day(r.date)).join(', '));
const negative = (v: string) => v.trim().startsWith('-');
const money = (v: string) =>
  amt(v.trim().replace(/^-/, ''), props.check.currency);
/** A loss is moved the other way: "a loss of 600,000". */
const result = (v: string) =>
  negative(v) ? t('close.yearStart.loss', { amount: money(v) }) : money(v);
/**
 * What is left goes on to 4211 when it has the sign of the right amount,
 * else back to 4212; a loss is called one (finance-architect, issue 349).
 */
const toGo = (r: YearStartWrong) => {
  const loss = negative(r.stillToMove ?? '');
  const on = Number(r.right) !== 0 && loss === negative(r.right);
  if (on) return loss ? 'close.yearStart.moreLoss' : 'close.yearStart.more';
  return loss ? 'close.yearStart.back' : 'close.yearStart.backLoss';
};
const names = (list: YearStartEntry[]) => list.map((e) => e.name).join(', ');
const what = (r: YearStartWrong) =>
  r.kind === 'missing' || !r.entries.length
    ? t('close.yearStart.missing', {
        date: day(r.date),
        right: result(r.right),
      })
    : [
        t('close.yearStart.wrong', {
          date: day(r.date),
          entries: names(r.entries),
          moved: result(r.moved),
          right: result(r.right),
        }),
        ...(r.evened
          ? [t('close.yearStart.evened', { amount: money(r.evened) })]
          : []),
        ...(r.byMoved
          ? [
              t('close.yearStart.byMoved', {
                entries: names(r.by ?? []),
                amount: result(r.byMoved),
              }),
            ]
          : []),
        ...(r.stillToMove
          ? [t(toGo(r), { amount: money(r.stillToMove) })]
          : []),
      ].join(' ');
const after = (r: YearStartWrong) =>
  r.since === 'entry'
    ? t('close.yearStart.sinceEntry', { entries: names(r.by ?? []) })
    : r.since
    ? t('close.yearStart.sinceLater')
    : '';
const documents = (list: YearStartEntry[]) =>
  list.map(({ name }) => ({ schemaName: 'JournalEntry', name }));
const locked = computed(() =>
  toDraft.value.some((r) => props.lock !== null && r.date <= props.lock)
);
</script>

<template>
  <Notice
    v-if="rows.length || found.ask.length"
    level="attention"
    data-test="check-year-start"
  >
    <template #title
      ><span id="check-year-start" tabindex="-1">{{ t(title) }}</span></template
    >
    <ul class="list-disc space-y-1 pl-5">
      <li
        v-for="r in rows"
        :key="r.date"
        :data-kind="r.kind ?? 'wrong'"
        :data-since="r.since ?? ''"
      >
        <LinkedText
          :text="[what(r), after(r)].filter(Boolean).join(' ')"
          :documents="documents([...r.entries, ...(r.by ?? [])])"
        />
      </li>
      <li v-for="(a, k) in found.ask" :key="`ask-${k}`" data-kind="ask">
        <LinkedText
          :text="
            t('close.yearStart.ask', {
              entries: names(a.entries),
              date: day(a.date),
            })
          "
          :documents="documents(a.entries)"
        />
      </li>
    </ul>
    <div v-if="toDraft.length" class="mt-2 space-y-2" data-test="year-start-do">
      <p>{{ t('close.yearStart.filed', { dates }) }}</p>
      <p>
        {{ t('close.yearStart.do', { dates }) }}
      </p>
      <p v-if="locked">
        {{ t('close.yearStart.locked', { lock: day(lock ?? '') }) }}
      </p>
    </div>
    <p v-if="mayClose" class="mt-2" data-test="year-start-may-close">
      {{
        t('close.yearStart.mayClose', {
          action: t('close.closeAnyway').replace(/…$/, ''),
        })
      }}
    </p>
  </Notice>
</template>
