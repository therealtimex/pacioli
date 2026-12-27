<script setup lang="ts">
/**
 * Issue 403 (Vietnam): one customs declaration: where it stands first, with
 * the one step that needs the owner; then its goods, the entry that booked it,
 * and each payment slip with the VAT return that has it.
 */
import { computed, onMounted, watch } from 'vue';
import type { ImportsView } from '../lib/customsImports';
import { useBackLink } from '../lib/backLink';
import { day } from '../lib/format';
import { errorWords, recordState } from '../lib/pageState';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import CustomsImportView from '../components/CustomsImportView.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const props = defineProps<{ name: string }>();
const view = useLoad(
  async () =>
    (
      await api.view<{ customs: ImportsView }>(token(), 'customs', {
        declaration: props.name,
      })
    ).customs.declarations[0] ?? null
);
onMounted(() => void view.load());
watch(
  () => props.name,
  () => void view.load()
);
const { back } = useBackLink(() => ({
  to: { name: 'customs' },
  label: t('customs.title'),
}));
const d = computed(() => view.data.value);
const state = computed(() => recordState(Boolean(d.value), view.error.value));
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="customs-import">
    <PageHeader
      :title="
        t('customsApproval.titleDeclaration', { no: d?.declarationNo ?? name })
      "
      :intro="
        d
          ? `${d.party} · ${t('customsApproval.registered', {
              date: day(d.date ?? ''),
            })}`
          : ''
      "
      :back="back"
    />
    <StateBlock
      :state="state"
      :rows="4"
      :error="errorWords(view.error.value)"
      @retry="view.load"
    >
      <template #empty
        ><span data-test="not-found">{{ t('page.notFound') }}</span></template
      >
      <CustomsImportView v-if="d" :import-row="d" />
    </StateBlock>
  </main>
</template>
