<script setup lang="ts">
/** From/to dates in the route query (?from=&to=); Apply replaces the query. */
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';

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
    <div class="space-y-1">
      <Label for="period-from">{{ t('period.from') }}</Label>
      <Input
        id="period-from"
        v-model="from"
        type="date"
        size="sm"
        class="tnum"
        data-test="from"
      />
    </div>
    <div class="space-y-1">
      <Label for="period-to">{{ t('period.to') }}</Label>
      <Input
        id="period-to"
        v-model="to"
        type="date"
        size="sm"
        class="tnum"
        data-test="to"
      />
    </div>
    <Button variant="outline" size="sm" type="submit">
      {{ t('period.apply') }}
    </Button>
  </form>
</template>
