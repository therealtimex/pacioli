<script setup lang="ts">
/**
 * Issue 438: a payroll draft whose month has a payroll entry already, or that
 * an older Pacioli drafted by rules that had ended (agent-tools/payroll/
 * olderRules.ts). Above the decision on an approval or a batch, and on the
 * draft's own page. Also one whose people are paid by another payroll in the
 * same month, so that too little tax is withheld, and what the agent gave as
 * paid earlier in the month (issue 445), and a question where a day of payment
 * is missing. It never refuses.
 */
import { computed } from 'vue';
import {
  payrollAlready,
  payrollDayMissing,
  payrollOlder,
  payrollTogether,
  payrollTold,
} from '../lib/payrollMonth';
import { t } from '../lib/session';
import type { PayrollMonth } from '../lib/view';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** `name` in a batch: the draft. */
  entries: { name?: string; payrollMonth: PayrollMonth }[];
}>();
/** What the agent gave is what Pacioli has: nothing to do about it. */
const isToldAsKnown = computed(() =>
  props.entries.every(
    ({ payrollMonth: { told } }) =>
      !told || !(told.differs || told.unknown || told.otherPerson)
  )
);
const groups = computed(() =>
  [
    {
      kind: 'older',
      lines: props.entries.flatMap((e) => payrollOlder(e, t)),
      next: t('payrollMonth.older.next'),
    },
    {
      kind: 'together',
      lines: props.entries.flatMap((e) => payrollTogether(e, t)),
      next: '',
    },
    {
      kind: 'dayMissing',
      lines: props.entries.flatMap((e) => payrollDayMissing(e, t)),
      next: '',
    },
    {
      kind: 'told',
      lines: props.entries.flatMap((e) => payrollTold(e, t)),
      next: '',
    },
    {
      kind: 'already',
      lines: props.entries.flatMap((e) => payrollAlready(e, t)),
      next: '',
    },
  ]
    .filter(({ lines }) => lines.length)
    .map((group) => ({
      ...group,
      level:
        group.kind === 'told' && isToldAsKnown.value
          ? ('note' as const)
          : ('attention' as const),
    }))
);
</script>

<template>
  <Notice
    v-for="{ kind, lines, next, level } in groups"
    :key="kind"
    :level="level"
    :title="t(`payrollMonth.${kind}.title`)"
    :data-test="`payroll-month-${kind}`"
  >
    <p v-if="lines.length === 1" class="break-words">
      <LinkedText v-bind="lines[0]" />
    </p>
    <FirstFive v-else :items="lines">
      <template #default="{ item }"><LinkedText v-bind="item" /></template>
    </FirstFive>
    <p v-if="next" class="mt-2">{{ next }}</p>
  </Notice>
</template>
