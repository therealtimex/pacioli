<script setup lang="ts">
/**
 * Task lp1 (issue 180): money a till paid back by bank, transfer or card for
 * a return that was then discarded. The cash count can't show it and the
 * books don't hold it, so it has to be recorded. Shown on the till session's
 * page, before and after it ends, at the close and to the approver.
 */
import { methodLabel, type OutsideBooks } from '../../lib/till';
import { t } from '../../lib/session';
import { amt } from '../../lib/format';
import Alert from '../ui/Alert.vue';

defineProps<{ rows: OutsideBooks[]; currency: string | null }>();
</script>

<template>
  <Alert v-if="rows.length" tone="warn" data-test="till-outside-books">
    <p v-for="r in rows" :key="`${r.invoice} ${r.method}`" class="tnum">
      {{
        t('till.outsideBooks', {
          amount: amt(r.amount, currency),
          method: methodLabel(r.method),
          sale: r.returnAgainst,
          invoice: r.invoice,
        })
      }}
    </p>
    <p class="font-bold mt-1">{{ t('till.outsideBooks.record') }}</p>
  </Alert>
</template>
