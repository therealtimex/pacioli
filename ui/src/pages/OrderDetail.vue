<script setup lang="ts">
/**
 * #47 one sales or purchase order (GET /api/view/order/:name, agent-dev's
 * get_order): its party, dates and terms, its lines with how far each has
 * come (ordered, delivered or received, billed, returned, in drafts, what
 * is left), its totals, and the invoices and transfers made from it. The
 * progress is the server's, computed from what has posted; nothing is
 * summed here. An order never posts: no approval and no posting step on
 * this page. Print gives the order confirmation or the purchase order as
 * tools-dev's PDF (r56).
 */
import { computed, onMounted, watch } from 'vue';
import {
  closedLeft,
  closedLeftKey,
  orderStateKey,
  orderStatusKey,
  deliveryTracked,
  returnedOf,
  saidOf,
  sideOf,
  type OrderLineProgress,
  type OrderView,
} from '../lib/orders';
import { canPrint } from '../lib/print';
import { usePageSide } from '../lib/nav';
import { documentTypeName } from '../lib/docTypes';
import { taxRowsByRate } from '../lib/view';
import { wordsIn } from '../lib/household';
import { session, t } from '../lib/session';
import { shownRate } from '../lib/bankRate';
import { amt, day, num } from '../lib/format';
import { unitLabel } from '../lib/till';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { documentTone, orderStateTone } from '../lib/statusTone';
import { useBackLink } from '../lib/backLink';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import LinkedText from '../components/LinkedText.vue';
import Notice from '../components/ui/Notice.vue';
import { errorWords, recordState } from '../lib/pageState';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import PrintButton from '../components/PrintButton.vue';
import { printHasResults, printState } from '../lib/printState';
import LineDimensions from '../components/LineDimensions.vue';

const props = defineProps<{ name: string }>();
const order = useLoad(
  async () =>
    (
      await api.view<{ order: OrderView }>(
        token(),
        `order/${encodeURIComponent(props.name)}`
      )
    ).order
);
onMounted(order.load);
watch(
  () => props.name,
  () => void order.load()
);
usePageTitle(() =>
  order.data.value
    ? `${documentTypeName(t, order.data.value.schemaName)} ${
        order.data.value.name
      }`
    : null
);

const o = computed(() => order.data.value);
/**
 * #53: a purchase order's sign-off. A draft above the threshold needs a
 * Human's approval to be confirmed: "Needs sign-off", with its approval's
 * state (none yet: said). A confirmed order names the approval it used.
 */
const signOff = computed(() => o.value?.signOff ?? null);
const needsSignOff = computed(
  () => o.value?.status === 'draft' && signOff.value?.required === true
);
const usedApproval = computed(() =>
  o.value && o.value.status !== 'draft' ? signOff.value?.approval ?? null : null
);
const purchase = computed(() => sideOf(o.value?.schemaName ?? '') === 'purchase');
// #71 (task 71): the navigation opens Purchases for a purchase order.
usePageSide(() => (o.value ? (purchase.value ? 'purchase' : 'sales') : null));
/** Each line's progress, by its order line. */
const progress = computed(
  () =>
    new Map<string, OrderLineProgress>(
      (o.value?.progress.lines ?? []).map((p) => [p.orderItem, p])
    )
);
const statusWords = computed(() => {
  if (!o.value) return '';
  const k = orderStatusKey(o.value.status);
  return k ? t(k) : '';
});
const stateWords = computed(() => {
  if (!o.value || o.value.status !== 'confirmed') return null;
  const k = orderStateKey(o.value.progress.state, sideOf(o.value.schemaName));
  // #75 (lead r111): a state with no words shows no badge, never raw.
  return k ? t(k) : null;
});
/** #76 S4-3: the documents' status colours (lib/statusTone). */
const statusTone = computed(() => documentTone(o.value?.status));
/** A quantity with its unit in words ("Unit" is the core's default name). */
const qty = (q: number, unit: string | null) =>
  unit ? `${num(q)} ${unitLabel(unit)}` : num(q);
/** The returned part of a line in words, or null. */
function returnedWords(p: OrderLineProgress | undefined): string | null {
  const r = p ? returnedOf(p) : null;
  if (!r) return null;
  return 'same' in r
    ? num(r.same)
    : t(
        purchase.value ? 'orders.returned.split.purchase' : 'orders.returned.split.sales',
        { delivery: num(r.delivery), billing: num(r.billing) }
      );
}
/**
 * Task ga1 (G3 area 1, issue 131): the Document template. Back goes where
 * the order was opened from, else to the orders of its side.
 */
const { back } = useBackLink(() => ({
  to: { name: 'orders', query: purchase.value ? { side: 'purchase' } : {} },
  label: t('orders.back'),
}));
const state = computed(() =>
  recordState(Boolean(o.value), order.error.value)
);
const madeStatus = (s: string) =>
  ['draft', 'posted', 'cancelled'].includes(s) ? t(`orders.made.${s}`) : s;
/** Task ga1: Print's buttons and results, shown apart, one state. */
const printing = printState();
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="order">
    <PageHeader :back="back">
      <!-- Task ga1 (lead Q3): the number alone until the order says its
           side; then "Sales order SO-1001". -->
      <template #title
        ><template v-if="o"
          >{{ documentTypeName(t, o.schemaName) }}{{ ' ' }}</template
        ><span class="id whitespace-nowrap">{{ name }}</span></template
      >
      <template v-if="o" #status>
        <Badge
          v-if="statusWords"
          :variant="statusTone"
          data-test="order-status"
          >{{ statusWords }}</Badge
        >{{ ' '
        }}<Badge
          v-if="stateWords"
          :variant="orderStateTone(o.progress.state)"
          data-test="order-progress-state"
          >{{ stateWords }}</Badge
        >{{ ' '
        }}<Badge
          v-if="needsSignOff"
          variant="warning"
          data-test="order-sign-off"
          >{{ t('orders.signOff.needed') }}</Badge
        >
      </template>
      <template v-if="o && canPrint(o.schemaName, null)" #actions>
        <!-- Task ga1 (Product/UX ga1 S3-3): the button here, its results
             under the header. -->
        <PrintButton
          part="buttons"
          :state="printing"
          :schema-name="o.schemaName"
          :name="o.name"
          :draft="o.status === 'draft'"
        />
      </template>
    </PageHeader>
    <PrintButton
      v-if="o && printHasResults(printing)"
      part="results"
      :state="printing"
      :schema-name="o.schemaName"
      :name="o.name"
      :draft="o.status === 'draft'"
    />
    <template v-if="o">
      <Notice v-if="needsSignOff" level="note" data-test="order-sign-off-state">
        <template v-if="signOff?.approval">
          {{
            t('orders.signOff.approval', {
              status: t(`status.${signOff.approval.status}`),
            })
          }}{{ ' '
          }}<router-link
            class="link id"
            :to="{ name: 'detail', params: { id: signOff.approval.id } }"
            >{{ signOff.approval.id }}</router-link
          >
        </template>
        <template v-else>{{ t('orders.signOff.none') }}</template>
      </Notice>
      <Notice v-if="usedApproval" level="note" data-test="order-sign-off-used">
        {{ t('orders.signOff.used') }}{{ ' '
        }}<router-link
          class="link id"
          :to="{ name: 'detail', params: { id: usedApproval.id } }"
          >{{ usedApproval.id }}</router-link
        >
      </Notice>
      <Notice level="note" data-test="order-never-posts">{{
        t('orders.neverPosts')
      }}</Notice>
      <Notice
        v-if="o.status === 'closed' || o.status === 'cancelled'"
        level="note"
        data-test="order-ended"
        >{{
          t(`orders.ended.${o.status}`, {
            reason: o.statusReason ?? t('orders.noReason'),
          })
        }}</Notice
      >
      <Notice
        v-if="o.status === 'closed' && o.deliveredNotInvoiced"
        :level="o.deliveredNotInvoiced.maybeInvoiced ? 'attention' : 'note'"
        data-test="order-to-invoice"
      >
        <!-- With an invoice that may have these goods: what there is, the
             question, and what is left if not, each a paragraph. -->
        <span
          v-for="(part, i) in saidOf(
            wordsIn(o.deliveredNotInvoiced.words, session.lang)
          )"
          :key="i"
          class="block"
          :class="{ 'mt-2': i > 0 }"
          data-test="order-to-invoice-part"
        >
          <LinkedText
            :text="part"
            :documents="
              (o.deliveredNotInvoiced.maybeInvoiced ?? []).map((x) => ({
                schemaName: purchase ? 'PurchaseInvoice' : 'SalesInvoice',
                name: x.name,
              }))
            "
          />
        </span>
      </Notice>
    </template>

    <StateBlock
      :state="state"
      :rows="8"
      :error="errorWords(order.error.value)"
      @retry="order.load"
    >
      <template #empty
        ><span data-test="not-found">{{ t('page.notFound') }}</span></template
      >
      <!-- Task ga1: one column. Beside a side panel the line table (eight
           columns, cards up to 767 px) scrolled at 1280 px even in vi, so
           the documents made from the order come after it. -->
      <div v-if="o" class="space-y-4">
        <Card class="p-4 space-y-3">
          <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
            <div class="flex gap-2 min-w-0">
              <dt class="text-text-muted flex-shrink-0">
                {{
                  purchase
                    ? t('orders.col.supplier')
                    : t('orders.col.customer')
                }}:
              </dt>
              <dd class="break-words min-w-0">
                <router-link
                  :to="{ name: 'contacts', query: { party: o.party } }"
                  class="link"
                  >{{ o.party }}</router-link
                >
              </dd>
            </div>
            <div class="flex gap-2">
              <dt class="text-text-muted">{{ t('ledger.col.date') }}:</dt>
              <dd>{{ day(o.date) }}</dd>
            </div>
            <div v-if="o.expectedDate" class="flex gap-2">
              <dt class="text-text-muted">
                {{
                  purchase
                    ? t('orders.expected.purchase')
                    : t('orders.expected.sales')
                }}:
              </dt>
              <dd data-test="order-expected">{{ day(o.expectedDate) }}</dd>
            </div>
            <div v-if="o.currency" class="flex gap-2">
              <dt class="text-text-muted">{{ t('field.currency') }}:</dt>
              <dd>
                {{ o.currency
                }}<span v-if="o.exchangeRate" class="text-text-muted">
                  ({{
                    t('orders.rateInfo', {
                      rate: shownRate(
                        o.exchangeRate,
                        o.currency,
                        session.company?.currency
                      ),
                    })
                  }})</span
                >
              </dd>
            </div>
            <div v-if="o.paymentTermDays" class="flex gap-2">
              <dt class="text-text-muted">{{ t('orders.paymentTerms') }}:</dt>
              <dd>{{ t('orders.days', { days: o.paymentTermDays }) }}</dd>
            </div>
            <div v-if="o.quote" class="flex gap-2 min-w-0">
              <dt class="text-text-muted flex-shrink-0">
                {{ t('orders.fromQuote') }}:
              </dt>
              <dd>
                <router-link
                  :to="{ name: 'quote', params: { name: o.quote } }"
                  class="link id"
                  data-test="order-quote"
                  >{{ o.quote }}</router-link
                >
              </dd>
            </div>
          </dl>

          <!-- Cards up to 767 px, and it scrolls in its own box above that:
             Polish column names need about 800 px (verifier-2's r66 note 2). -->
          <!-- Task ga1 (Product/UX ga1 S4-2): a box that scrolls is named
               and takes focus (the keyboard scrolls it). -->
          <div
            class="overflow-x-auto"
            role="region"
            tabindex="0"
            :aria-label="t('doc.items')"
            data-test="order-lines-box"
          >
            <table
              class="tbl tbl-cards tbl-cards-md"
              role="table"
              data-test="order-lines"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('doc.col.item') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('orders.col.ordered') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('doc.col.rate2') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('doc.col.amount') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{
                      purchase
                        ? t('orders.col.received')
                        : t('orders.col.delivered')
                    }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('orders.col.billed') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('orders.col.returned') }}
                  </th>
                  <th role="columnheader">{{ t('orders.col.lineLeft') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="l in o.lines"
                  :key="l.orderItem"
                  role="row"
                  :data-order-item="l.orderItem"
                  data-test="order-line"
                >
                  <td class="break-words" role="cell">
                    <span>{{ l.item }}</span>
                    {{ ' ' }}
                    <span v-if="l.description" class="item-description">{{
                      l.description
                    }}</span>
                    <!-- #42 (lead ui r89): the line's centre and project, only
                       what's set, as the invoice page shows them. -->
                    <LineDimensions :row="l" />
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="t('orders.col.ordered')"
                    data-test="line-ordered"
                  >
                    <template v-if="l.inUnit">
                      {{ qty(l.inUnit.quantity, l.inUnit.unit) }}
                      <span class="block text-xs text-text-muted">{{
                        qty(l.quantity, l.unit)
                      }}</span>
                    </template>
                    <template v-else>{{ qty(l.quantity, l.unit) }}</template>
                  </td>
                  <td class="num" role="cell" :data-label="t('doc.col.rate2')">
                    {{ amt(l.rate) }}
                  </td>
                  <td class="num" role="cell" :data-label="t('doc.col.amount')">
                    {{ amt(l.amount) }}
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="
                      purchase
                        ? t('orders.col.received')
                        : t('orders.col.delivered')
                    "
                    data-test="line-delivered"
                    :data-tracked="
                    progress.get(l.orderItem) &&
                    !deliveryTracked(progress.get(l.orderItem)!)
                      ? 'false'
                      : undefined
                  "
                  >
                    <span
                      v-if="
                      progress.get(l.orderItem) &&
                      !deliveryTracked(progress.get(l.orderItem)!)
                    "
                      :title="t('orders.notStock')"
                      :aria-label="t('orders.notStock')"
                      >—</span
                    >
                    <template v-else>
                      {{ num(progress.get(l.orderItem)?.delivered ?? 0) }}
                      <span
                        v-if="progress.get(l.orderItem)?.deliveryDrafts"
                        class="block text-xs text-text-muted"
                        data-test="line-delivery-drafts"
                        >{{
                        t('orders.inDrafts', {
                          quantity: num(progress.get(l.orderItem)!.deliveryDrafts),
                        })
                        }}</span
                      >
                    </template>
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="t('orders.col.billed')"
                    data-test="line-billed"
                  >
                    {{ num(progress.get(l.orderItem)?.billed ?? 0) }}
                    <span
                      v-if="progress.get(l.orderItem)?.billingDrafts"
                      class="block text-xs text-text-muted"
                      data-test="line-billing-drafts"
                      >{{
                      t('orders.inDrafts', {
                        quantity: num(progress.get(l.orderItem)!.billingDrafts),
                      })
                      }}</span
                    >
                  </td>
                  <td
                    class="num"
                    role="cell"
                    :data-label="t('orders.col.returned')"
                    data-test="line-returned"
                  >
                    {{ returnedWords(progress.get(l.orderItem)) ?? '—' }}
                  </td>
                  <td
                    role="cell"
                    :data-label="t('orders.col.lineLeft')"
                    data-test="line-left"
                  >
                    <!-- Closed: only what can still be invoiced from it. -->
                    <span
                      v-if="o.status === 'closed'"
                      :class="{ 'text-text-muted': !closedLeft(o, l.orderItem) }"
                      >{{
                        t(closedLeftKey(o, l.orderItem), {
                          quantity: num(closedLeft(o, l.orderItem)),
                        })
                      }}</span
                    >
                    <template v-else-if="progress.get(l.orderItem)">
                      <span
                        v-if="progress.get(l.orderItem)!.toDeliver"
                        class="block"
                        >{{
                        t(
                          purchase
                            ? 'orders.lineLeft.toReceive'
                            : 'orders.lineLeft.toDeliver',
                          { quantity: num(progress.get(l.orderItem)!.toDeliver) }
                        )
                        }}</span
                      >
                      {{ ' ' }}
                      <span
                        v-if="progress.get(l.orderItem)!.toBill"
                        class="block"
                        >{{
                      t('orders.lineLeft.toBill', {
                        quantity: num(progress.get(l.orderItem)!.toBill),
                      })
                        }}</span
                      >
                      <span
                        v-if="
                        !progress.get(l.orderItem)!.toDeliver &&
                        !progress.get(l.orderItem)!.toBill
                      "
                        class="text-text-muted"
                        >{{ t('orders.left.none') }}</span
                      >
                    </template>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <dl
            class="text-sm space-y-1 sm:ml-auto sm:w-72"
            data-test="order-totals"
          >
            <div class="flex justify-between gap-4">
              <dt class="text-text-muted">{{ t('orders.netTotal') }}</dt>
              <dd class="tnum">{{ amt(o.netTotal) }}</dd>
            </div>
            <div
              v-for="(tx, i) in taxRowsByRate(o.taxes)"
              :key="i"
              class="flex justify-between gap-4"
            >
              <dt class="text-text-muted break-words">
                {{ tx.account }} ({{ num(tx.rate) }}%)
              </dt>
              <dd class="tnum">{{ amt(tx.amount) }}</dd>
            </div>
            <div class="flex justify-between gap-4 font-semibold">
              <dt>{{ t('orders.grandTotal') }}</dt>
              <dd class="tnum" data-test="order-grand-total">
                {{ amt(o.grandTotal) }}
              </dd>
            </div>
          </dl>

          <p v-if="o.terms" class="text-sm whitespace-pre-line break-words">
            <span class="text-text-muted">{{ t('orders.terms') }}:</span>
            {{ ' ' }}{{ o.terms }}
          </p>
        </Card>

        <Card class="p-4 space-y-2" data-test="order-documents">
          <h2 class="font-semibold">{{ t('orders.documents') }}</h2>
          <p v-if="!(o.documents ?? []).length" class="text-text-muted">
            {{ t('orders.noDocuments') }}
          </p>
          <ul v-else class="space-y-1 text-sm">
            <li
              v-for="m in o.documents"
              :key="`${m.schemaName}/${m.name}`"
              class="flex flex-wrap gap-x-3"
              data-test="order-document"
              :data-name="m.name"
            >
              <span>{{
                documentTypeName(t, m.schemaName, { isReturn: m.isReturn })
              }}</span>
              <router-link
                :to="{
                  name: 'document',
                  params: { schemaName: m.schemaName, name: m.name },
                }"
                class="link id"
                >{{ m.name }}</router-link
              >
              <span class="text-text-muted">{{ day(m.date) }}</span>
              <span data-test="order-document-status">{{
                madeStatus(m.status)
              }}</span>
            </li>
          </ul>
        </Card>
      </div>
    </StateBlock>
  </main>
</template>
