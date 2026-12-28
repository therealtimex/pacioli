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
// Issue 379: only rounding: the last units take what is left of the value.
const key = computed(() => {
  const isLess = props.rest.diff.startsWith('-');
  if (props.rest.isRounding)
    return isLess ? 'averageRest.roundedLess' : 'averageRest.roundedMore';
  return isLess ? 'averageRest.less' : 'averageRest.more';
});
</script>

<template>
  <div class="break-words text-sm" data-test="average-rest-row">
    <p v-if="named" class="font-medium">
      {{ t('averageRest.goods', { item: rest.item, location: rest.location }) }}
    </p>
    <p>
      {{
        t(key, {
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
