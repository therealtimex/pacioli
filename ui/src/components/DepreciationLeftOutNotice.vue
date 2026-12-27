<script setup lang="ts">
/**
 * Issue 250: assets that need depreciation in the month of a depreciation
 * draft, which leaves them out. Directly above the decision on an approval or
 * a batch, and on the draft's own page. It never refuses: an asset may be
 * left out on purpose, which Pacioli can't tell.
 */
import { computed } from 'vue';
import { depreciationLeftOutParts } from '../lib/depreciationLeftOut';
import { session, t } from '../lib/session';
import type { DepreciationLeftOut } from '../lib/view';
import FirstFive from './FirstFive.vue';
import LinkedText from './LinkedText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{ months: DepreciationLeftOut[] }>();
const parts = computed(() =>
  depreciationLeftOutParts(props.months, session.company?.currency ?? null, t)
);
</script>

<template>
  <Notice
    v-if="parts.length"
    level="attention"
    :title="t('depreciationLeftOut.title')"
    data-test="depreciation-left-out"
  >
    <div v-for="(part, k) in parts" :key="k" :class="{ 'mt-2': k > 0 }">
      <p class="break-words">{{ part.words }}</p>
      <FirstFive :items="part.assets" class="mt-1">
        <template #default="{ item }">
          <LinkedText :text="item.words" :documents="item.documents" />
        </template>
      </FirstFive>
      <p v-if="part.more" class="mt-1">{{ part.more }}</p>
    </div>
  </Notice>
</template>
