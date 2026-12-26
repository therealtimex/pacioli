<script setup lang="ts">
/**
 * Issue 287, part 2b (GET /api/view/purchase-vat): for the accountant of a
 * Vietnamese company, posted purchases whose VAT isn't where its VAT method
 * puts it on their day: on account 133 though it couldn't be deducted, or in
 * the cost though it can. What to do is said once per kind, above the rows.
 * Nothing is changed from here. What was moved comes off the list by itself.
 * Issue 321: its sales side in a section of its own (SalesVatSection.vue).
 */
import { computed, onMounted } from 'vue';
import { amt, day } from '../lib/format';
import { useListPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import { t, tn } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import type { PurchaseVatView, SalesVatView } from '../lib/views';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import CsvButton from '../components/CsvButton.vue';
import PurchaseVatTable from '../components/PurchaseVatTable.vue';
import SalesVatSection from '../components/SalesVatSection.vue';
import Alert from '../components/ui/Alert.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const read = async (query: Record<string, string>) => {
  const { purchaseVat, salesVat } = await api.view<{
    purchaseVat: PurchaseVatView & { csv?: string };
    salesVat?: SalesVatView;
  }>(token(), 'purchase-vat', query);
  return { ...purchaseVat, sales: salesVat };
};
const view = useLoad(() => read({}));
const csv = async () => (await read({ format: 'csv' })).csv;
onMounted(view.load);

const toCost = computed(() => view.data.value?.toCost ?? null);
const toDeduct = computed(() => view.data.value?.toDeduct ?? null);
const sales = computed(() => view.data.value?.sales ?? null);
const none = computed(
  () =>
    !toCost.value?.rows.length &&
    !toDeduct.value?.rows.length &&
    !sales.value?.rows.length
);
const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);
const { page, shown, total } = useListPage(
  () => toCost.value?.rows ?? [],
  '#purchase-vat-list'
);
const kinds = computed(() =>
  (['cost', 'goods', 'asset', 'prepaid', 'entry'] as const).filter((k) =>
    toCost.value?.rows.some(
      (r) =>
        !r.tooMuch &&
        (r.kinds.includes(k) ||
          // An entry may be for goods: VAT paid at customs.
          (k === 'goods' && r.kinds.includes('entry')))
    )
  )
);
type Rows = PurchaseVatView['toCost']['rows'] | undefined;
/** An entry that moved too much has its own steps. */
const tooMuch = (rows: Rows) => !!rows?.some((r) => r.tooMuch);
const others = (rows: Rows) => !!rows?.some((r) => !r.tooMuch);
/** Some of it was moved or set off by an entry that isn't linked. */
const lower = computed(
  () =>
    Number(view.data.value?.balance133 ?? 0) +
      Number(view.data.value?.movedTooMuch ?? 0) <
    Number(toCost.value?.total ?? 0)
);
/** The day the company stopped deducting, with VAT from before it on 133. */
const earlier = computed(() => view.data.value?.earlierVatBefore);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="purchase-vat">
    <PageHeader
      :title="t('purchaseVat.title')"
      :intro="t('purchaseVat.intro')"
      :back="reportsBack()"
    >
      <template v-if="view.data.value && !none" #actions>
        <CsvButton :fetch-csv="csv" file-name="vat-to-check.csv" />
      </template>
    </PageHeader>
    <BooksChangedNotice />
    <StateBlock
      :state="block"
      :rows="4"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <Alert v-if="none" tone="ok" data-test="purchase-vat-none">{{
        t('purchaseVat.none')
      }}</Alert>
      <div v-else class="space-y-6">
        <section
          v-if="toCost?.rows.length"
          class="space-y-3"
          data-test="purchase-vat-to-cost"
        >
          <h2 class="text-lg font-semibold">{{ t('purchaseVat.toCost') }}</h2>
          <p class="text-sm">
            {{
              tn('purchaseVat.count', toCost.rows.length, {
                amount: amt(toCost.total),
              })
            }}
            {{
              t('purchaseVat.balance', {
                amount: amt(view.data.value?.balance133),
              })
            }}
          </p>
          <Notice
            v-if="lower"
            level="attention"
            data-test="purchase-vat-lower"
            >{{ t('purchaseVat.lower') }}</Notice
          >
          <Notice
            v-else-if="earlier"
            level="attention"
            data-test="purchase-vat-earlier"
            >{{ t('purchaseVat.earlier', { date: day(earlier) }) }}</Notice
          >
          <div class="text-sm space-y-2" data-test="purchase-vat-steps">
            <h3 class="font-semibold">{{ t('purchaseVat.steps') }}</h3>
            <p>{{ t('purchaseVat.askFirst') }}</p>
            <template v-if="others(toCost.rows)">
              <p>{{ t('purchaseVat.again') }}</p>
              <p>{{ t('purchaseVat.entry') }}</p>
            </template>
            <ul v-if="kinds.length" class="list-disc pl-5 space-y-1">
              <li v-for="k in kinds" :key="k" class="break-words">
                <span class="font-medium"
                  >{{ t(`purchaseVat.kind.${k}`) }}:</span
                >
                {{ t(`purchaseVat.step.${k}`) }}
              </li>
            </ul>
            <p v-if="tooMuch(toCost.rows)" data-test="purchase-vat-credit-back">
              {{ t('purchaseVat.creditBack') }}
            </p>
            <p v-if="view.data.value?.earlierYear">
              {{ t('purchaseVat.earlierYear') }}
            </p>
          </div>
          <div id="purchase-vat-list" class="space-y-2">
            <PurchaseVatTable
              :rows="shown"
              :total="toCost.total"
              test="purchase-vat-cost-rows"
            />
            <Pager :total="total" :page="page" />
          </div>
        </section>
        <section
          v-if="toDeduct?.rows.length"
          class="space-y-3"
          data-test="purchase-vat-to-deduct"
        >
          <h2 class="text-lg font-semibold">{{ t('purchaseVat.toDeduct') }}</h2>
          <p v-if="!toCost?.rows.length" class="text-sm">
            {{ t('purchaseVat.askFirst') }}
          </p>
          <p v-if="others(toDeduct.rows)" class="text-sm">
            {{ t('purchaseVat.deductAgain') }}
          </p>
          <p
            v-if="tooMuch(toDeduct.rows)"
            class="text-sm"
            data-test="purchase-vat-debit-back"
          >
            {{ t('purchaseVat.debitBack') }}
          </p>
          <p v-if="view.data.value?.earlierYearToDeduct" class="text-sm">
            {{ t('purchaseVat.earlierYear') }}
          </p>
          <PurchaseVatTable
            :rows="toDeduct.rows"
            :total="toDeduct.total"
            test="purchase-vat-deduct-rows"
          />
        </section>
        <SalesVatSection v-if="sales?.rows.length" :sales="sales" />
      </div>
    </StateBlock>
  </main>
</template>
