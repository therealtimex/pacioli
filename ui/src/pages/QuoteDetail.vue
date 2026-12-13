<script setup lang="ts">
/**
 * #12 one sales quote (GET /api/view/quotes/:name): its lines, totals and
 * terms, the order it became (#75: "Ordered: SO-1001", linked, and "and N
 * more" for other live orders; task 75 v2: "Order drafted: SO-1001" while
 * that order is a draft), the orders made from it (name, date, state, as
 * the orders list words it) and the invoices made from it. A quote
 * never posts (postsToLedger false): no approval and no posting step here. A line in another unit
 * (#17) reads as entered ("2 Box at 100.00"), with the stock unit it is
 * stored in under it.
 */
import { computed, onMounted, watch } from 'vue';
import type { QuoteView } from '../lib/catalog';
import { t, tn } from '../lib/session';
import { documentStatusKey } from '../lib/views';
import { orderShownKey } from '../lib/orders';
import { amt, day, num } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { useBackLink } from '../lib/backLink';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import { errorWords, recordState, retryThenFocus } from '../lib/pageState';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import ReviewLayout from '../components/ReviewLayout.vue';

const props = defineProps<{ name: string }>();
const quote = useLoad(
  async () =>
    (
      await api.view<{ quote: QuoteView }>(
        token(),
        `quotes/${encodeURIComponent(props.name)}`
      )
    ).quote
);
onMounted(quote.load);
/**
 * Task ga1 (G3 area 1, issue 131): the Document template. The title comes
 * from the address, so it shows while loading; back goes where the quote
 * was opened from, else to the quotes.
 */
const { back, backClick } = useBackLink(() => ({
  to: { name: 'quotes' },
  label: t('quotes.back'),
}));
const state = computed(() =>
  recordState(Boolean(quote.data.value), quote.error.value)
);
watch(
  () => props.name,
  () => void quote.load()
);
/** A document's status in words; one the views don't list, as given. */
const statusWords = (s: string) => {
  const k = documentStatusKey(s);
  return k ? t(k) : s;
};
/** An order's state as the orders list words it (none: no words). */
const orderWords = (o: { status: string; state?: string }) => {
  const k = orderShownKey({
    schemaName: 'SalesOrder',
    status: o.status,
    state: o.state ?? '',
  });
  return k ? t(k) : '';
};
</script>

<template>
  <main
    class="p-3 sm:p-6 space-y-4"
    data-test="quote"
    @click.capture="backClick"
  >
    <PageHeader :back="back">
      <template #title
        >{{ t('quotes.heading') }}{{ ' '
        }}<span class="id whitespace-nowrap">{{ name }}</span></template
      >
      <template v-if="quote.data.value" #status>
        <Badge variant="outline">{{ t('docStatus.Draft') }}</Badge>
      </template>
    </PageHeader>
    <template v-if="quote.data.value">
      <p v-if="quote.data.value.orderedAs" data-test="quote-outcome">
        {{
          t(
            quote.data.value.orderedAsStatus === 'draft'
              ? 'quotes.orderDrafted'
              : 'quotes.ordered'
          )
        }}{{ ' '
        }}<router-link
          :to="{ name: 'order', params: { name: quote.data.value.orderedAs } }"
          class="link id"
          >{{ quote.data.value.orderedAs }}</router-link
        ><template v-if="quote.data.value.orderedMore"
          >{{ ' '
          }}{{
            tn('quotes.orderedMore', quote.data.value.orderedMore)
          }}</template
        >
      </p>
      <Notice level="note" data-test="quote-never-posts">{{
        t('quotes.neverPosts')
      }}</Notice>
    </template>

    <StateBlock
      :state="state"
      :rows="6"
      :error="errorWords(quote.error.value)"
      @retry="retryThenFocus(quote.load, () => Boolean(quote.data.value))"
    >
      <template #empty
        ><span data-test="not-found">{{ t('page.notFound') }}</span></template
      >
      <ReviewLayout v-if="quote.data.value" fit="content">
        <Card class="p-4 space-y-3">
          <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
            <div class="flex gap-2 min-w-0">
              <dt class="text-text-muted flex-shrink-0">
                {{ t('quotes.col.customer') }}:
              </dt>
              <dd class="break-words min-w-0">{{ quote.data.value.party }}</dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-muted">{{ t('ledger.col.date') }}:</dt>
              <dd>{{ day(quote.data.value.date) }}</dd>
            </div>
            <div v-if="quote.data.value.priceList" class="flex gap-2 min-w-0">
              <dt class="text-text-muted flex-shrink-0">
                {{ t('quotes.priceList') }}:
              </dt>
              <dd class="break-words min-w-0">
                <router-link
                  :to="{
                    name: 'price-list',
                    params: { name: quote.data.value.priceList },
                  }"
                  class="link"
                  >{{ quote.data.value.priceList }}</router-link
                >
              </dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-muted">{{ t('field.currency') }}:</dt>
              <dd>{{ quote.data.value.currency }}</dd>
            </div>
          </dl>

          <table
            class="tbl tbl-cards tbl-cards-wide"
            role="table"
            data-test="quote-items"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('doc.col.item') }}</th>
                <th class="num" role="columnheader">
                  {{ t('doc.col.quantity') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('doc.col.rate2') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('doc.col.amount') }}
                </th>
                <th role="columnheader">{{ t('doc.col.tax') }}</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr v-for="(l, i) in quote.data.value.items" :key="i" role="row">
                <td class="break-words" role="cell">
                  <span>{{ l.item }}</span>
                  {{ ' ' }}
                  <span v-if="l.description" class="item-description">{{
                    l.description
                  }}</span>
                </td>
                <td class="num" role="cell" :data-label="t('doc.col.quantity')">
                  <template v-if="l.inUnit">
                    <span data-test="quote-entered-qty"
                      >{{ num(l.inUnit.quantity) }} {{ l.inUnit.unit }}</span
                    >
                    <span class="block text-xs text-text-muted">{{
                      t('unit.stock', {
                        quantity: num(l.quantity),
                        unit: l.stockUnit ?? '',
                      })
                    }}</span>
                  </template>
                  <template v-else
                    >{{ num(l.quantity)
                    }}{{ l.stockUnit ? ` ${l.stockUnit}` : '' }}</template
                  >
                </td>
                <td class="num" role="cell" :data-label="t('doc.col.rate2')">
                  <template v-if="l.inUnit">
                    <span>{{
                      amt(l.inUnit.rate, quote.data.value.currency)
                    }}</span>
                    <span class="block text-xs text-text-muted">{{
                      t('unit.stockRate', {
                        rate: num(l.rate),
                        unit: l.stockUnit ?? '',
                      })
                    }}</span>
                  </template>
                  <template v-else>{{
                    amt(l.rate, quote.data.value.currency)
                  }}</template>
                </td>
                <td class="num" role="cell" :data-label="t('doc.col.amount')">
                  {{ amt(l.amount, quote.data.value.currency) }}
                </td>
                <td
                  class="whitespace-nowrap"
                  :class="{ 'cell-none': !l.tax }"
                  role="cell"
                  :data-label="t('doc.col.tax')"
                >
                  {{ l.tax ?? '' }}
                </td>
              </tr>
            </tbody>
          </table>

          <dl
            class="text-sm space-y-1 sm:ml-auto sm:w-80"
            data-test="quote-totals"
          >
            <div class="flex justify-between gap-4">
              <dt>{{ t('field.netTotal') }}</dt>
              <dd class="tnum">
                {{ amt(quote.data.value.netTotal, quote.data.value.currency) }}
              </dd>
            </div>
            <div
              v-for="(x, i) in quote.data.value.taxes"
              :key="i"
              class="flex justify-between gap-4"
            >
              <dt class="break-words min-w-0">
                {{ x.account }} ({{ x.rate }}%)
              </dt>
              <dd class="tnum">
                {{ amt(x.amount, quote.data.value.currency) }}
              </dd>
            </div>
            <div class="flex justify-between gap-4 font-semibold">
              <dt>{{ t('field.grandTotal') }}</dt>
              <dd class="tnum">
                {{
                  amt(quote.data.value.grandTotal, quote.data.value.currency)
                }}
              </dd>
            </div>
          </dl>
          <p
            v-if="quote.data.value.terms"
            class="text-sm whitespace-pre-wrap break-words"
          >
            <span class="text-text-muted">{{ t('quotes.terms') }}:</span>{{ ' '
            }}{{ quote.data.value.terms }}
          </p>
        </Card>

        <template #aside>
          <Card class="p-4 space-y-2" data-test="quote-orders">
            <h2 class="font-semibold text-lg">{{ t('quotes.ordersTitle') }}</h2>
            <p v-if="!quote.data.value.orders?.length" class="text-text-muted">
              {{ t('quotes.noOrders') }}
            </p>
            <ul v-else class="space-y-1">
              <li
                v-for="o in quote.data.value.orders"
                :key="o.name"
                class="flex flex-wrap gap-x-2"
                data-test="quote-order"
              >
                <router-link
                  :to="{ name: 'order', params: { name: o.name } }"
                  class="link id"
                  >{{ o.name }}</router-link
                >
                <span>{{ o.date ? day(o.date) : '' }}</span>
                <span class="text-text-muted" data-test="quote-order-state">{{
                  orderWords(o)
                }}</span>
              </li>
            </ul>
          </Card>

          <Card class="p-4 space-y-2" data-test="quote-invoices">
            <h2 class="font-semibold text-lg">
              {{ t('quotes.invoicesTitle') }}
            </h2>
            <p v-if="!quote.data.value.invoices.length" class="text-text-muted">
              {{ t('quotes.noInvoices') }}
            </p>
            <ul v-else class="space-y-1">
              <li
                v-for="inv in quote.data.value.invoices"
                :key="inv.name"
                class="flex flex-wrap gap-x-2"
              >
                <router-link
                  :to="{
                    name: 'document',
                    params: { schemaName: 'SalesInvoice', name: inv.name },
                  }"
                  class="link id"
                  >{{ inv.name }}</router-link
                >
                <span>{{ day(inv.date) }}</span>
                <span class="tnum">{{
                  amt(inv.grandTotal, quote.data.value.currency)
                }}</span>
                <span class="text-text-muted">{{
                  statusWords(inv.status)
                }}</span>
              </li>
            </ul>
          </Card>
        </template>
      </ReviewLayout>
    </StateBlock>
  </main>
</template>
