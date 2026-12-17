<script setup lang="ts">
/**
 * Task lp1 (issue 180): money a till paid back by bank, transfer or card for
 * a return that was then discarded. The cash count can't show it and the
 * books don't hold it, so it has to be recorded. Shown on the till session's
 * page, before and after it ends, at the close and to the approver.
 * Issue 192: and each discarded return that gave back too much, cash too: it
 * is made again, once, and nothing more is handed over.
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
        t(r.cash ? 'till.outsideBooks.cash' : 'till.outsideBooks', {
          amount: amt(r.amount, currency),
          method: methodLabel(r.method),
          sale: r.returnAgainst,
          invoice: r.invoice,
        })
      }}
      <span v-if="r.tooMuch" class="font-bold">{{
        t(`till.outsideBooks.again${r.cash ? 'Cash' : ''}`, {
          method: methodLabel(r.method),
        })
      }}</span>
      {{ ' ' }}
      <span v-if="r.tooMuch">
        {{
          t(`till.outsideBooks.over${r.cash ? 'Cash' : ''}`, {
            over: amt(r.tooMuch, currency),
          })
        }}</span
      >
    </p>
    <p v-if="rows.some((r) => !r.tooMuch)" class="font-bold mt-1">
      {{ t('till.outsideBooks.record') }}
    </p>
  </Alert>
</template>
