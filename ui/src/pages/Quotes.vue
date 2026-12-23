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
 *
 * Task ga2 (G3 area 2, issue 144): the List template. PageHeader (title,
 * intro, Refresh), the tabs, then the table in StateBlock, 25 a page with
 * Pager (the page in the address; a new tab starts at page 1); "Showing
 * the newest" is a note under it.
 *
 * Task ls1 (issue 148): the List template's search box, the tab's own row
 * under the tabs, never folded (the page's only filter): part of the
 * number or the customer, read by the server (capitals and accents
 * ignored), kept in the address (`?search=`, lib/listSearch) and by a
 * new tab. A new search starts at page 1 and keeps the rows shown,
 * dimmed, until its answer.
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
import { focusFirstFilter, useListPage } from '../lib/listPage';
import {
  keepSearch,
  searchEcho,
  searchSaid,
  useListSearch,
} from '../lib/listSearch';
import { errorWords } from '../lib/pageState';
import Button from '../components/ui/Button.vue';
import ListSearchBox from '../components/ListSearchBox.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Tabs from '../components/ui/Tabs.vue';

const route = useRoute();
const router = useRouter();
const filter = computed<QuoteFilter>(() =>
  QUOTE_FILTERS.includes(route.query.show as QuoteFilter)
    ? (route.query.show as QuoteFilter)
    : 'all'
);
const { search, box, commit, typed } = useListSearch();
const quotes = useLoad(
  async () =>
    (
      await api.view<{ quotes: QuotesView }>(token(), 'quotes', {
        invoiced: quoteFilterParam(filter.value),
        ordered: quoteOrderedParam(filter.value),
        ...(search.value ? { search: search.value } : {}),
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
  // A new tab starts at page 1 (no `page`); it keeps the search.
  void router.replace({
    query: keepSearch(route.query, f === 'all' ? {} : { show: f }),
  });
}
onMounted(quotes.load);
watch(filter, () => void quotes.load());
/**
 * Task ls1 (Product/UX ls1 S2-1): a new search keeps what is shown, dimmed
 * and aria-busy, until its answer; never the skeleton on each pause.
 */
watch(search, () => void quotes.load({ keep: true }));
const searching = computed(
  () => quotes.loading.value && !!quotes.data.value
);
/** Clear search: the search goes; focus back in the box. */
function clearSearch() {
  box.value = '';
  commit();
  focusFirstFilter('quotes-search');
}

/** Task ga2: 25 a page; a new page moves focus to the list. */
const { page, shown, total } = useListPage(
  () => quotes.data.value?.quotes ?? [],
  '#quotes-panel'
);
/** Issue 332: the view counts them all and gives at most 500. */
const all = computed(() => quotes.data.value?.count ?? total.value);
/** StateBlock's state: a failure, still loading, nothing here, or rows. */
const block = computed(() => {
  if (quotes.error.value) return 'error';
  if (!quotes.data.value) return 'loading';
  return quotes.data.value.quotes.length ? 'ready' : 'empty';
});
/** Product/UX ls1 S2-1: the search status line's words (searchSaid). */
const said = computed(() =>
  searchSaid(
    search.value,
    block.value === 'empty' && !quotes.loading.value,
    (text) => t('search.empty', { text })
  )
);
/** Refresh: read again, keeping the rows shown until the answer. */
const refresh = () =>
  quotes.loading.value ? undefined : quotes.load({ keep: true });
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="quotes">
    <PageHeader :title="t('quotes.title')" :intro="t('quotes.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="quotes.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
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
    <div
      id="quotes-panel"
      role="tabpanel"
      :aria-labelledby="`quotes-filter-${filter}`"
      class="space-y-3"
    >
      <!-- Task ls1 (Product/UX ls1 Q1, S3-1): the search is the tab's own
           row, under the tabs, never folded behind Filters: the page's
           only filter. Clear beside it while it's set (as Contacts). -->
      <div class="flex flex-wrap items-end gap-x-2 gap-y-1">
        <ListSearchBox
          id="quotes-search"
          :label="t('search.quotes.label')"
          :model-value="box"
          @update:model-value="
            (v) => {
              box = v;
              typed();
            }
          "
          @submit="commit"
        />
        <Button
          v-if="search"
          variant="link"
          size="sm"
          type="button"
          data-test="search-clear-row"
          @click="clearSearch"
          >{{ t('search.clear') }}</Button
        >
      </div>
      <!-- Product/UX ls1 S2-1: says "nothing matches" to a screen reader;
           always here, outside the busy wrapper below. -->
      <p class="sr-only" role="status" data-test="search-said">{{ said }}</p>
      <!-- Task ls1 (Product/UX ls1 S2-1): dimmed and busy while a search
           reads, the rows kept. -->
      <div
        class="transition-opacity"
        :class="searching ? 'opacity-60' : ''"
        :aria-busy="searching ? 'true' : undefined"
        data-test="search-reading"
      >
        <StateBlock
          :state="block"
          :rows="4"
          :error="errorWords(quotes.error.value)"
          retry-focus="block"
          @retry="quotes.load"
        >
          <template #empty>{{
            search
              ? t('search.empty', { text: searchEcho(search) })
              : t('quotes.empty')
          }}</template>
          <template v-if="search" #empty-description>{{
            t('search.emptyHelp')
          }}</template>
          <template v-if="search" #empty-action>
            <Button
              variant="outline"
              size="sm"
              data-test="search-clear"
              @click="clearSearch"
              >{{ t('search.clear') }}</Button
            >
          </template>
          <table
            class="tbl tbl-cards tbl-cards-wide"
            role="table"
            data-test="quotes-table"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('quotes.col.quote') }}</th>
                <th role="columnheader">{{ t('ledger.col.date') }}</th>
                <th role="columnheader">{{ t('quotes.col.customer') }}</th>
                <th class="num" role="columnheader">
                  {{ t('quotes.col.total') }}
                </th>
                <th role="columnheader">{{ t('quotes.col.invoices') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="q in shown"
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
                  <ul
                    v-if="liveInvoices(q).length"
                    class="flex flex-wrap gap-x-3"
                  >
                    <li v-for="inv in liveInvoices(q)" :key="inv.name">
                      <router-link
                        :to="{
                          name: 'document',
                          params: {
                            schemaName: 'SalesInvoice',
                            name: inv.name,
                          },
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
          <Pager :total="total" :page="page" class="mt-4">
            <template #count>{{ tn('quotes.count', all) }}</template>
          </Pager>
          <Notice
            v-if="quotes.data.value?.truncated"
            level="note"
            class="mt-2"
            data-test="quotes-truncated"
            >{{ t('quotes.truncated', { count: total }) }}</Notice
          >
        </StateBlock>
      </div>
    </div>
  </main>
</template>
