<script setup lang="ts">
/** From/to dates in the route query (?from=&to=); Apply replaces the query. */
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { t } from '../lib/session';

const props = defineProps<{ from: string; to: string }>();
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

function apply() {
  void router.replace({
    query: { ...route.query, from: from.value, to: to.value },
  });
}
</script>

<template>
  <form
    class="flex flex-wrap items-end gap-2"
    data-test="period"
    @submit.prevent="apply"
  >
    <label class="block">
      <span class="block text-sm text-gray-700">{{ t('period.from') }}</span>
      <input
        v-model="from"
        type="date"
        class="field-input py-1"
        data-test="from"
      />
    </label>
    <label class="block">
      <span class="block text-sm text-gray-700">{{ t('period.to') }}</span>
      <input v-model="to" type="date" class="field-input py-1" data-test="to" />
    </label>
    <button class="btn btn-plain py-1" type="submit">
      {{ t('period.apply') }}
    </button>
  </form>
</template>
