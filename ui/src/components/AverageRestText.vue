<script setup lang="ts">
/** Issue 404: one of the goods in AverageRestNote, with its name if `named`. */
import { computed } from 'vue';
import { amt, amtEach, num } from '../lib/format';
import { t } from '../lib/session';
import type { AverageRestView } from '../lib/view';

const props = defineProps<{
  rest: AverageRestView;
  currency: string | null;
  named?: boolean;
}>();
const isLess = computed(() => props.rest.diff.startsWith('-'));
</script>

<template>
  <div class="break-words text-sm" data-test="average-rest-row">
    <p v-if="named" class="font-medium">
      {{ t('averageRest.goods', { item: rest.item, location: rest.location }) }}
    </p>
    <p>
      {{
        t(isLess ? 'averageRest.less' : 'averageRest.more', {
          credit: amt(rest.credit, currency),
          books: amt(rest.books, currency),
          diff: amt(rest.diff.replace(/^-/, ''), currency),
          account: rest.account,
        })
      }}
      <template v-if="rest.left && rest.each">{{
        t('averageRest.left', {
          units: num(rest.left),
          price: amtEach(rest.each, currency),
        })
      }}</template>
    </p>
    <p v-if="rest.ask" class="mt-1">
      {{ t('averageRest.ask', { account: rest.account }) }}
    </p>
  </div>
</template>
