<script setup lang="ts">
/**
 * Issue 432: Frappe Books recorded a payment on a foreign invoice without the
 * foreign amount (agent-tools/foreignPaidBefore.ts). An entry may then pay more
 * than is owed, or year-end rates leave the invoice out. Above the decision on
 * an approval or a batch, and on the draft's own page. It never refuses.
 */
import { computed } from 'vue';
import { leftOutLine, tooMuchLine } from '../lib/foreignPaidBefore';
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
  return [
    {
      kind: 'tooMuch',
      lines: all.flatMap((x) => x.tooMuch.map((one) => tooMuchLine(one, t))),
    },
    {
      kind: 'leftOut',
      lines: all.flatMap((x) =>
        x.leftOut.map((one) => leftOutLine(one, currency, t))
      ),
    },
  ].filter(({ lines }) => lines.length);
});
</script>

<template>
  <Notice
    v-for="{ kind, lines } in groups"
    :key="kind"
    level="attention"
    :title="t(`foreignPaidBefore.${kind}.title`)"
    :data-test="`foreign-paid-before-${kind}`"
  >
    <p v-if="lines.length === 1" class="break-words">
      <LinkedText v-bind="lines[0]" />
    </p>
    <FirstFive v-else :items="lines">
      <template #default="{ item }"><LinkedText v-bind="item" /></template>
    </FirstFive>
    <p class="mt-2">{{ t(`foreignPaidBefore.${kind}.next`) }}</p>
  </Notice>
</template>
