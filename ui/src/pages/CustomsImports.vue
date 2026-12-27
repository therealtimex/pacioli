<script setup lang="ts">
/**
 * Issue 403 (Vietnam): the customs declarations, each once, under the first
 * thing that needs somebody. Read only: the agent enters the papers, a person
 * approves them on Approvals.
 */
import { computed, onMounted } from 'vue';
import type { ImportsView } from '../lib/customsImports';
import { errorWords } from '../lib/pageState';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import CustomsImportList from '../components/CustomsImportList.vue';
import Button from '../components/ui/Button.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const view = useLoad(
  async () =>
    (await api.view<{ customs: ImportsView }>(token(), 'customs', {})).customs
);
onMounted(() => void view.load());
const block = computed(() => {
  if (view.error.value) return 'error';
  return view.data.value ? 'ready' : 'loading';
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="customs-imports">
    <PageHeader :title="t('customs.title')" :intro="t('customs.about')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="view.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="view.load({ keep: true })"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      @retry="view.load"
    >
      <EmptyState
        v-if="!view.data.value?.declarations.length"
        icon="folder-open"
        data-test="customs-none"
        >{{ t('customs.none') }}</EmptyState
      >
      <CustomsImportList v-else :imports="view.data.value!.declarations" />
    </StateBlock>
  </main>
</template>
