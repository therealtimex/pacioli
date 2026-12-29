<script setup lang="ts">
/**
 * Issue 438: a payroll draft whose month has a payroll entry already, or that
 * an older Pacioli drafted by rules that had ended (agent-tools/payroll/
 * olderRules.ts). Above the decision on an approval or a batch, and on the
 * draft's own page. It never refuses: a bonus or another group of staff is
 * normal.
 */
import { computed } from 'vue';
import { payrollAlready, payrollOlder } from '../lib/payrollMonth';
import { t } from '../lib/session';
import type { PayrollMonth } from '../lib/view';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** `name` in a batch: the draft. */
  entries: { name?: string; payrollMonth: PayrollMonth }[];
}>();
const groups = computed(() =>
  [
    { kind: 'older', lines: props.entries.flatMap((e) => payrollOlder(e, t)) },
    {
      kind: 'already',
      lines: props.entries.flatMap((e) => payrollAlready(e, t)),
    },
  ].filter(({ lines }) => lines.length)
);
</script>

<template>
  <Notice
    v-for="{ kind, lines } in groups"
    :key="kind"
    level="attention"
    :title="t(`payrollMonth.${kind}.title`)"
    :data-test="`payroll-month-${kind}`"
  >
    <p v-if="lines.length === 1" class="break-words">
      <LinkedText v-bind="lines[0]" />
    </p>
    <FirstFive v-else :items="lines">
      <template #default="{ item }"><LinkedText v-bind="item" /></template>
    </FirstFive>
    <p class="mt-2">{{ t(`payrollMonth.${kind}.next`) }}</p>
  </Notice>
</template>
