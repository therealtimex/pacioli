<script setup lang="ts" generic="T">
/**
 * Issue 293 (Product/UX): a long list's first five, then "Show all". The
 * first five stay, and the focus goes to the first one that is new.
 */
import { computed, nextTick, ref } from 'vue';
import { t } from '../lib/session';

const FIRST = 5;
const props = defineProps<{ items: T[] }>();
const all = ref(false);
const list = ref<HTMLElement | null>(null);
const shown = computed(() =>
  all.value ? props.items : props.items.slice(0, FIRST)
);

async function showAll() {
  all.value = true;
  await nextTick();
  (list.value?.children[FIRST] as HTMLElement | undefined)?.focus();
}
</script>

<template>
  <ul ref="list" class="list-disc space-y-1 pl-5">
    <li v-for="(item, k) in shown" :key="k" tabindex="-1" class="break-words">
      <slot :item="item" />
    </li>
  </ul>
  <button
    v-if="!all && items.length > FIRST"
    type="button"
    class="link"
    data-test="show-all"
    @click="showAll"
  >
    {{ t('notByBank.showAll', { count: String(items.length - FIRST) }) }}
  </button>
</template>
