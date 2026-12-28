<script setup lang="ts">
/**
 * Issue 432: Frappe Books recorded a payment on a foreign invoice without the
 * foreign amount (agent-tools/foreignPaidBefore.ts). An entry may then pay more
 * than is owed, or leave a rounding on the exchange line; year-end rates have
 * the invoice for the first time, or leave it out. Above the decision on an
 * approval or a batch, and on the draft's own page. It never refuses. What the
 * owner has to do comes first; how several invoices are worked out is folded.
 */
import { computed } from 'vue';
import {
  byHandLines,
  firstBrief,
  firstLine,
  leftOutLine,
  roundingLine,
  tooMuchLine,
} from '../lib/foreignPaidBefore';
import { session, t } from '../lib/session';
import type { ForeignPaidBefore } from '../lib/view';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** `name` in a batch: the entry. */
  entries: { name?: string; foreignPaidBefore: ForeignPaidBefore }[];
}>();
const groups = computed(() => {
  const currency = session.company?.currency ?? '';
  const all = props.entries.map((entry) => entry.foreignPaidBefore);
  const first = all.flatMap((x) => x.first ?? []);
  return [
    {
      kind: 'tooMuch',
      lines: all.flatMap((x) => x.tooMuch.map((one) => tooMuchLine(one, t))),
      next: [{ text: t('foreignPaidBefore.tooMuch.next'), documents: [] }],
    },
    {
      kind: 'rounding',
      lines: all.flatMap((x) =>
        (x.rounding ?? []).map((one) => roundingLine(one, currency, t))
      ),
      next: [],
    },
    {
      kind: 'leftOut',
      lines: all.flatMap((x) =>
        x.leftOut.map((one) => leftOutLine(one, currency, t))
      ),
      next: [{ text: t('foreignPaidBefore.leftOut.next'), documents: [] }],
    },
    {
      kind: 'first',
      lines: first.map((one) => firstLine(one, currency, t)),
      brief: first.length > 1 ? firstBrief(first, t) : undefined,
      next: all.flatMap((x) => (x.byHand ? byHandLines(x.byHand, t) : [])),
    },
  ].filter(({ lines }) => lines.length);
});
</script>

<template>
  <Notice
    v-for="{ kind, lines, brief, next } in groups"
    :key="kind"
    :level="kind === 'rounding' ? 'note' : 'attention'"
    :title="t(`foreignPaidBefore.${kind}.title`)"
    :data-test="`foreign-paid-before-${kind}`"
  >
    <template v-if="brief">
      <p
        v-for="(line, n) in brief"
        :key="n"
        class="break-words"
        :class="{ 'mt-2': n }"
      >
        <LinkedText v-bind="line" />
      </p>
    </template>
    <p v-else-if="lines.length === 1" class="break-words">
      <template v-if="kind === 'first'">
        {{ t('foreignPaidBefore.first.briefOne') }}
        {{ ' ' }}
      </template>
      <LinkedText v-bind="lines[0]" />
    </p>
    <FirstFive v-else :items="lines">
      <template #default="{ item }"><LinkedText v-bind="item" /></template>
    </FirstFive>
    <p v-for="(line, n) in next" :key="n" class="mt-2 break-words">
      <LinkedText v-bind="line" />
    </p>
    <details v-if="brief" class="mt-2" data-test="foreign-paid-before-details">
      <summary class="link cursor-pointer">
        {{ t('close.stockDetails') }}
      </summary>
      <FirstFive :items="lines" class="mt-2">
        <template #default="{ item }"><LinkedText v-bind="item" /></template>
      </FirstFive>
    </details>
  </Notice>
</template>
