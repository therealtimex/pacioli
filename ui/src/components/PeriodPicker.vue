<script setup lang="ts">
/**
 * From/to dates in the route query (?from=&to=). #72 R1: each is a date
 * field (YYYY-MM-DD, typed or picked), and a whole date applies at once,
 * so there is no Show button. A To before From is said on To and not
 * applied.
 *
 * Task gp2 (issue 155, Product/UX vp1 S4-1): a new period starts a paged
 * list at page 1, in the same navigation (`page` dropped here, not by each
 * page's period watcher), so Back keeps the page of the address it goes
 * back to (a page watcher dropped it there too).
 */
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isIsoDate } from '../lib/format';
import { withoutPage } from '../lib/listPage';
import { t } from '../lib/session';
import DateField from './ui/DateField.vue';
import Label from './ui/Label.vue';

const props = withDefaults(
  defineProps<{ from: string; to: string; idBase?: string }>(),
  { idBase: 'period' }
);
const route = useRoute();
const router = useRouter();
const from = ref(props.from);
const to = ref(props.to);
watch(
  () => [props.from, props.to],
  ([f, tt]) => {
    from.value = f;
    to.value = tt;
  }
);
// Task ga6 (Product/UX ga6 S4-2): only two whole dates compare; a date
// that isn't one is said at its own field.
const backwards = computed(
  () => isIsoDate(from.value) && isIsoDate(to.value) && to.value < from.value
);

function set(which: 'from' | 'to', v: string) {
  if (which === 'from') from.value = v;
  else to.value = v;
  if (backwards.value) return;
  if (from.value === props.from && to.value === props.to) return;
  void router.replace({
    query: withoutPage({ ...route.query, from: from.value, to: to.value }),
  });
}
</script>

<template>
  <div class="flex flex-wrap items-start gap-2" data-test="period">
    <div class="space-y-1">
      <Label :for="`${idBase}-from`">{{ t('period.from') }}</Label>
      <DateField
        :id="`${idBase}-from`"
        :model-value="from"
        size="sm"
        data-test="from"
        @update:model-value="(v) => set('from', v)"
      />
    </div>
    <div class="space-y-1">
      <Label :for="`${idBase}-to`">{{ t('period.to') }}</Label>
      <DateField
        :id="`${idBase}-to`"
        :model-value="to"
        size="sm"
        :error="backwards ? t('period.toBeforeFrom') : null"
        data-test="to"
        @update:model-value="(v) => set('to', v)"
      />
    </div>
  </div>
</template>
