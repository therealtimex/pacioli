<script setup lang="ts">
/**
 * issue 109 F (task vn11): when a Vietnamese return and its tax are due, with
 * what can still move the day. On the VAT, payroll and corporate tax returns,
 * on screen and on paper. The date is the server's (lib/taxDue.ts).
 */
import WholeText from './WholeText.vue';
import { t } from '../lib/session';
import { day } from '../lib/format';
import { taxDueWords, type TaxDeadline } from '../lib/taxDue';

defineProps<{
  deadline: TaxDeadline;
  /** The company's today: whether the day has passed. */
  today: string;
}>();
</script>

<template>
  <div class="text-sm" data-test="tax-due">
    <p class="font-medium">
      <WholeText :text="taxDueWords(deadline, today, t, day)" />
    </p>
    <p v-if="!deadline.onHoliday" class="text-text-muted">
      {{ t('taxDue.note') }}
    </p>
  </div>
</template>
