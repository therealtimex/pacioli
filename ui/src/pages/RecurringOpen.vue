<script setup lang="ts">
/**
 * Issue 308: recurring documents that weren't entered (GET
 * /api/view/recurring-open): each template with its periods that nobody
 * billed or booked, and a person's word on them (POST
 * /api/approvals/recurring-period-answer). Reached from Home; not in the
 * menu, since most companies have none.
 */
import { computed, onMounted, ref } from 'vue';
import type { RecurringOpenView } from '../../../agent-tools/viewTypes';
import RecurringOpenCard from '../components/RecurringOpenCard.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import { focusAfter } from '../lib/focusHeading';
import { useListPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import { session, t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';

usePageTitle(() => t('recurringOpen.title'));
const canAnswer = computed(() => session.role === 'approver');
const view = useLoad(
  async () =>
    (
      await api.view<{ recurringOpen: RecurringOpenView }>(
        token(),
        'recurring-open'
      )
    ).recurringOpen
);
onMounted(() => void view.load());
/** Those with something to look at first, then those only answered. */
const rows = computed(() => {
  const all = view.data.value?.templates ?? [];
  const waits = (o: typeof all[number]) => o.open.length || o.stopped;
  return [...all.filter(waits), ...all.filter((o) => !waits(o))];
});
const { page, shown, total } = useListPage(() => rows.value, '#recurring-list');
const isSaved = ref(false);
async function answered() {
  await view.load({ keep: true });
  isSaved.value = true;
  await focusAfter('#recurring-saved');
}
</script>

<template>
  <main class="space-y-4 p-3 sm:p-6" data-test="recurring-open">
    <PageHeader :title="t('recurringOpen.title')">
      <template #intro>{{ t('recurringOpen.intro') }}</template>
    </PageHeader>
    <div v-if="isSaved" id="recurring-saved" tabindex="-1">
      <Notice level="note" data-test="recurring-open-saved">{{
        t('recurringOpen.said')
      }}</Notice>
    </div>
    <StateBlock
      :state="
        view.error.value
          ? 'error'
          : !view.data.value
          ? 'loading'
          : rows.length
          ? 'ready'
          : 'empty'
      "
      :rows="3"
      :error="errorWords(view.error.value)"
      @retry="view.load"
    >
      <template #empty
        ><span data-test="recurring-open-none">{{
          t('recurringOpen.none')
        }}</span></template
      >
      <ul id="recurring-list" class="space-y-3">
        <li v-for="(o, i) in shown" :key="o.template">
          <RecurringOpenCard
            :id="`recurring-${i}`"
            :value="o"
            :can-answer="canAnswer"
            @answered="answered"
          />
        </li>
      </ul>
      <Pager :page="page" :total="total" />
    </StateBlock>
  </main>
</template>
