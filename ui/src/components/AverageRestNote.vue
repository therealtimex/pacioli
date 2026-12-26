<script setup lang="ts">
/**
 * Issue 404: goods go back to a supplier, and stock is at average cost. The
 * supplier credits the price of their delivery, and the books have them at
 * another. The difference is a cost of the goods that are gone. The posting
 * shown and signed holds it; this says why. Read live, not part of what is
 * signed.
 */
import { amt } from '../lib/format';
import { t } from '../lib/session';
import type { AverageRestView } from '../lib/view';
import Notice from './ui/Notice.vue';

defineProps<{ rests: AverageRestView[]; currency: string | null }>();
const isLess = (r: AverageRestView) => r.diff.startsWith('-');
</script>

<template>
  <Notice level="note" data-test="average-rest-note">
    <p class="font-medium">{{ t('averageRest.title') }}</p>
    <div
      v-for="(r, i) in rests"
      :key="i"
      class="break-words text-sm"
      :class="i ? 'mt-2' : ''"
      data-test="average-rest-row"
    >
      <p v-if="rests.length > 1" class="font-medium">
        {{ t('averageRest.goods', { item: r.item, location: r.location }) }}
      </p>
      <p>
        {{
          t(isLess(r) ? 'averageRest.less' : 'averageRest.more', {
            credit: amt(r.credit, currency),
            books: amt(r.books, currency),
            diff: amt(r.diff.replace(/^-/, ''), currency),
            account: r.account,
          })
        }}
        <template v-if="r.left && r.each">{{
          t('averageRest.left', {
            units: r.left,
            price: amt(r.each, currency),
          })
        }}</template>
      </p>
      <p v-if="r.ask" class="mt-1">
        {{ t('averageRest.ask', { account: r.account }) }}
      </p>
    </div>
  </Notice>
</template>
