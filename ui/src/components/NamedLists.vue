<script setup lang="ts">
/**
 * Issues 258 and 462: named lists in a settings row (VatCutRow.vue), ten
 * names each and a button for the rest: every name can be reached here
 * (Product/UX).
 */
import { ref } from 'vue';
import { t } from '../lib/session';
import Button from './ui/Button.vue';

defineProps<{
  lists: { key: string; label: string; names: string[] }[];
  /** Begins every id and data-test: two on one page stay apart. */
  idBase: string;
}>();

/** Names shown per list, then "and n more". */
const SHOWN = 10;

const whole = ref<string[]>([]);
function toggle(key: string) {
  whole.value = whole.value.includes(key)
    ? whole.value.filter((k) => k !== key)
    : [...whole.value, key];
}
</script>

<template>
  <ul class="list-disc pl-5 text-sm" :data-test="`${idBase}-still`">
    <li
      v-for="l in lists"
      :key="l.key"
      class="break-words"
      :data-test="`${idBase}-still-${l.key}`"
    >
      <span :id="`${idBase}-list-${l.key}`">{{ l.label }}</span>
      <div :id="`${idBase}-names-${l.key}`">
        <ol
          v-if="whole.includes(l.key)"
          class="list-decimal pl-6"
          :data-test="`${idBase}-all-${l.key}`"
        >
          <li v-for="name in l.names" :key="name" class="wrap-anywhere">
            {{ name }}
          </li>
        </ol>
        <template v-else>
          <span class="wrap-anywhere">{{
            l.names.slice(0, SHOWN).join(', ')
          }}</span
          ><template v-if="l.names.length > SHOWN">{{
            t('vatCutRow.more', { n: String(l.names.length - SHOWN) })
          }}</template>
        </template>
      </div>
      <Button
        v-if="l.names.length > SHOWN"
        variant="outline"
        size="sm"
        :aria-expanded="whole.includes(l.key)"
        :aria-controls="`${idBase}-names-${l.key}`"
        :aria-describedby="`${idBase}-list-${l.key}`"
        :data-test="`${idBase}-toggle-${l.key}`"
        @click="toggle(l.key)"
        >{{
          whole.includes(l.key)
            ? t('vatCutRow.fewer')
            : t('vatCutRow.showAll', { n: String(l.names.length) })
        }}</Button
      >
    </li>
  </ul>
</template>
