<script setup lang="ts">
/**
 * #12 sales quotes (GET /api/view/quotes): newest first, each with the
 * invoices made from it and (#75) the order it became, linked ("Ordered:
 * SO-1001", and "and N more" for other live orders: the view's
 * `orderedAs` and `orderedMore`; task 75 v2: "Order drafted: SO-1001"
 * while that order is a draft, `orderedAsStatus`); "None yet" when nothing
 * was made from it (or only cancelled orders or invoices), which the Open
 * tab lists. Read-only: a quote never posts, and the approver surface has
 * no "convert" (an agent converts with convert_quote_to_invoice).
 */
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  QUOTE_FILTERS,
  quoteFilterParam,
  quoteOrderedParam,
  type QuoteFilter,
  type QuoteSummary,
  type QuotesView,
} from '../lib/catalog';
import { t, tn } from '../lib/session';
import { amt, day } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Alert from '../components/ui/Alert.vue';
import Skeleton from '../components/ui/Skeleton.vue';
import Tabs from '../components/ui/Tabs.vue';

const route = useRoute();
const router = useRouter();
const filter = computed<QuoteFilter>(() =>
  QUOTE_FILTERS.includes(route.query.show as QuoteFilter)
    ? (route.query.show as QuoteFilter)
    : 'all'
);
const quotes = useLoad(
  async () =>
    (
      await api.view<{ quotes: QuotesView }>(token(), 'quotes', {
        invoiced: quoteFilterParam(filter.value),
        ordered: quoteOrderedParam(filter.value),
        limit: '500',
      })
    ).quotes
);
/**
 * Task 75 v3 (verdict-v2 note 1): the row lists only invoices that still
 * stand. A cancelled invoice doesn't count as invoiced (the Open and Not
 * invoiced tabs list the quote), so a quote whose only invoices are
 * cancelled reads "None yet", as one whose only order is cancelled does.
 * The quote's own page still lists every invoice, cancelled ones included.
 */
const liveInvoices = (q: QuoteSummary) =>
  q.invoices.filter((inv) => inv.status !== 'Cancelled');
function setFilter(f: QuoteFilter) {
  void router.replace({ query: f === 'all' ? {} : { show: f } });
}
onMounted(quotes.load);
watch(filter, () => void quotes.load());
</script>

<template>
  <main class="mx-auto max-w-6xl p-3 sm:p-6 space-y-4" data-test="quotes">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('quotes.title') }}</h1>
      <p class="text-text-muted">{{ t('quotes.intro') }}</p>
    </div>
    <Tabs
      :model-value="filter"
      :items="
        QUOTE_FILTERS.map((f) => ({
          value: f,
          label: t(`quotes.filter.${f}`),
          attrs: { 'data-filter': f },
        }))
      "
      :label="t('quotes.title')"
      id-base="quotes-filter"
      controls="quotes-panel"
      @update:model-value="(f) => setFilter(f as QuoteFilter)"
    />
    <Alert v-if="quotes.error.value" tone="error">{{
      quotes.error.value
    }}</Alert>
    <Skeleton
      v-if="quotes.loading.value && !quotes.data.value"
      :label="t('app.loading')"
      :lines="4"
    />
    <div
      v-if="quotes.data.value"
      id="quotes-panel"
      role="tabpanel"
      :aria-labelledby="`quotes-filter-${filter}`"
      class="space-y-2"
    >
      <p v-if="!quotes.data.value.quotes.length" class="text-text-muted">
        {{ t('quotes.empty') }}
      </p>
      <table
        v-else
        class="tbl tbl-cards tbl-cards-wide"
        role="table"
        data-test="quotes-table"
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader">{{ t('quotes.col.quote') }}</th>
            <th role="columnheader">{{ t('ledger.col.date') }}</th>
            <th role="columnheader">{{ t('quotes.col.customer') }}</th>
            <th class="num" role="columnheader">{{ t('quotes.col.total') }}</th>
            <th role="columnheader">{{ t('quotes.col.invoices') }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr
            v-for="q in quotes.data.value.quotes"
            :key="q.name"
            role="row"
            :data-quote="q.name"
          >
            <td class="whitespace-nowrap" role="cell">
              <router-link
                :to="{ name: 'quote', params: { name: q.name } }"
                class="link id"
                >{{ q.name }}</router-link
              >
            </td>
            <td
              class="whitespace-nowrap"
              role="cell"
              :data-label="t('ledger.col.date')"
            >
              {{ day(q.date) }}
            </td>
            <td
              class="break-words"
              role="cell"
              :data-label="t('quotes.col.customer')"
            >
              {{ q.party }}
            </td>
            <td class="num" role="cell" :data-label="t('quotes.col.total')">
              {{ amt(q.grandTotal) }}
            </td>
            <td
              role="cell"
              :data-label="t('quotes.col.invoices')"
              data-test="quote-outcome"
            >
              <span
                v-if="!liveInvoices(q).length && !q.orderedAs"
                class="text-text-muted"
                >{{ t('quotes.nothingYet') }}</span
              >
              <p v-if="q.orderedAs" data-test="quote-ordered">
                {{
                  t(
                    q.orderedAsStatus === 'draft'
                      ? 'quotes.orderDrafted'
                      : 'quotes.ordered'
                  )
                }}{{ ' '
                }}<router-link
                  :to="{ name: 'order', params: { name: q.orderedAs } }"
                  class="link id"
                  >{{ q.orderedAs }}</router-link
                ><template v-if="q.orderedMore"
                  >{{ ' '
                  }}{{ tn('quotes.orderedMore', q.orderedMore) }}</template
                >
              </p>
              <ul v-if="liveInvoices(q).length" class="flex flex-wrap gap-x-3">
                <li v-for="inv in liveInvoices(q)" :key="inv.name">
                  <router-link
                    :to="{
                      name: 'document',
                      params: { schemaName: 'SalesInvoice', name: inv.name },
                    }"
                    class="link id"
                    >{{ inv.name }}</router-link
                  >
                </li>
              </ul>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="quotes.data.value.truncated" class="text-sm text-text-muted">
        {{ t('quotes.truncated', { count: quotes.data.value.quotes.length }) }}
      </p>
    </div>
  </main>
</template>
