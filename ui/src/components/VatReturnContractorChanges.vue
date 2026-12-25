<script setup lang="ts">
/**
 * Issue 298: the foreign contractors on the return, or their terms, changed
 * after its last day to file: who, the lines with that day's contractors and
 * with today's, and what to do (finance-architect's words). Apart from what a
 * new version changed: "before" isn't the same there. On the page only.
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { day } from '../lib/format';
import type { VatReturnContractorChanges } from '../lib/vatReturn';
import Notice from './ui/Notice.vue';
import VatReturnChangedLines from './VatReturnChangedLines.vue';

const props = defineProps<{
  changes: VatReturnContractorChanges;
  currency: string;
}>();
const what = computed(() =>
  (['added', 'takenOff', 'otherTerms'] as const)
    .filter((k) => props.changes[k].length)
    .map((k) =>
      t(`vatReturn.contractorChanges.${k}`, {
        parties: props.changes[k].join(', '),
      })
    )
    .join('; ')
);
</script>

<template>
  <Notice
    level="attention"
    :title="t('vatReturn.contractorChanges.title')"
    id="vat-return-contractor-changes"
    tabindex="-1"
    class="vat-return-no-print"
    data-test="vat-return-contractor-changes"
  >
    <div class="space-y-3 text-sm">
      <p>
        {{
          t('vatReturn.contractorChanges.what', {
            day: day(changes.day),
            changes: what,
          })
        }}
      </p>
      <VatReturnChangedLines
        :lines="changes.lines"
        :currency="currency"
        :before="day(changes.day)"
      />
    </div>
  </Notice>
</template>
