<script setup lang="ts">
/**
 * Issue 414 U3.2b (Product/UX's S2): what a button lapses, by its documents
 * with each request id, linked; a long list folded after the first few.
 */
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { lapseLabel } from '../lib/lapseWords';
import { t } from '../lib/session';
import type { ApprovalDocuments } from '../lib/users';

const props = defineProps<{ ids: string[]; documents?: ApprovalDocuments }>();

const FEW = 3;
const rows = computed(() =>
  props.ids.map((id) => ({ id, words: lapseLabel(id, props.documents) }))
);
</script>

<template>
  <div v-if="ids.length" data-test="lapse-documents">
    <ul v-if="ids.length <= FEW" class="list-disc pl-5 text-sm text-left">
      <li v-for="r in rows" :key="r.id">
        <RouterLink
          :to="{ name: 'detail', params: { id: r.id } }"
          class="underline break-words"
          >{{ r.words }}</RouterLink
        >
      </li>
    </ul>
    <details v-else class="text-sm">
      <summary data-test="lapse-documents-all">
        {{ t('users.lapseList.showAll', { count: ids.length }) }}
      </summary>
      <ul class="list-disc pl-5 pt-1 text-left">
        <li v-for="r in rows" :key="r.id">
          <RouterLink
            :to="{ name: 'detail', params: { id: r.id } }"
            class="underline break-words"
            >{{ r.words }}</RouterLink
          >
        </li>
      </ul>
    </details>
  </div>
</template>
