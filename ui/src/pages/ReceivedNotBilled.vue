<script setup lang="ts">
/**
 * r28 (agent-dev r55, GET /api/view/received-not-billed?asOf): goods
 * received and not yet invoiced (Inventory Settings' received-not-billed
 * account; Vietnam 3389), by receipt, as at a date: received, billed, open,
 * and the items an invoice billed at another rate; the entries on the
 * account no receipt explains; and the tie to the account's balance.
 * Whether it ties comes first, plainly (the server's `ties`); the page's
 * own sums are shown beside it, and a difference is never hidden or
 * rounded away (as the stock tie does). The date is in the address; a date
 * the view refuses is said at its field.
 *
 * Task ga7 (G3 area 8, issue 164): the Report template. PageHeader; the
 * page's sums disagreeing with the view's tie is its one stop, first under
 * the header (Product/UX ga7 Q8); As at in StatementBar, on change;
 * StateBlock for loading and failed. Ties: an ok Alert. Doesn't tie: an
 * attention right above the figures. Receipts: Pager 25 with a count; the
 * unattributed entries' help is a note.
 *
 * Issues 459 and 460: goods receipts whose bills belong together are one row;
 * one that an entry has corrected says by which, and stays.
 */
import WholeText from '../components/WholeText.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  rnbSums,
  type ReceivedNotBilledView,
  type RnbReceipt,
} from '../lib/stock';
import { refusalFocus, viewFieldIssues } from '../lib/fieldRefusal';
import { documentTypeName } from '../lib/docTypes';
import { t, tn } from '../lib/session';
import { amt, dateRangeDays, day, isIsoDate, num, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import { useListPage } from '../lib/listPage';
import { reportState } from '../lib/reportPage';
import LinkedText from '../components/LinkedText.vue';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';

usePageTitle(() => t('rnb.title'));
const route = useRoute();
const router = useRouter();
const asOf = computed(() =>
  typeof route.query.asOf === 'string' && route.query.asOf
    ? route.query.asOf
    : today()
);
/** #72 R1: the date applies on change, once it is whole (page 1). */
function setBar(key: string, v: string) {
  if (key !== 'date') return;
  // Task vf1: a refusal of what the owner applied takes focus to its field
  // (the read follows the date: the same date reads nothing new).
  refusedFocus.applied((v || today()) === asOf.value);
  void router.replace({ query: { asOf: v || undefined } });
}
const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus({ asOf: 'rnb-date' }, fieldErrors);
const rnb = useLoad(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  try {
    return (
      await api.view<{ receivedNotBilled: ReceivedNotBilledView }>(
        token(),
        'received-not-billed',
        { asOf: asOf.value }
      )
    ).receivedNotBilled;
  } catch (err) {
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues;
    if (moveFocus) refusedFocus.focus();
    return null;
  }
});
onMounted(rnb.load);
watch(asOf, () => void rnb.load());

const sums = computed(() => (rnb.data.value ? rnbSums(rnb.data.value) : null));
/** The server says it ties but the page's own sums don't (or the reverse). */
const disagree = computed(
  () => !!rnb.data.value && !!sums.value && rnb.data.value.ties !== sums.value.zero
);
const refused = computed(() => Object.keys(fieldErrors.value).length > 0);
const block = computed(() =>
  reportState({ data: rnb.data.value, error: rnb.error.value })
);
const { page, shown, total } = useListPage(
  () => rnb.data.value?.receipts ?? [],
  '#rnb-receipts-box'
);
const isZero = (v: string) => Number(v) === 0;
/** A row can have several goods receipts. */
const receiptCount = computed(() =>
  (rnb.data.value?.receipts ?? []).reduce((a, r) => a + r.receipts.length, 0)
);
const doc = (schemaName: string, name: string) => ({
  name: 'document',
  params: { schemaName, name },
});
/**
 * Issue 221: an old invoice's discount still here, in words, split where
 * its drafted correction goes so that the name is a link (Product/UX S3-1).
 */
const notClearedParts = (
  d: NonNullable<RnbReceipt['discountsNotCleared']>[number]
) =>
  t(
    !d.draft
      ? 'rnb.discountNotCleared'
      : d.stale
      ? 'rnb.discountNotClearedStale'
      : 'rnb.discountNotClearedDraft',
    { invoice: d.invoice, discount: amt(d.discount), draft: '\u0000' }
  ).split('\u0000');
/**
 * Task ga7: a date that isn't a whole date is said by its DateField (the
 * form it wants, Product/UX w1212 S2-1: one message), as soon as it is
 * fully typed; the view's refusal of it is then not said again. Shorter
 * (2026-6-30), DateField says nothing until it is left, so the page does.
 */
const dateSaysIt = (v: string) => v.length >= 10 && !isIsoDate(v);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="rnb">
    <PageHeader :title="t('rnb.title')" :intro="t('rnb.intro')" />
    <!-- Product/UX ga7 Q8: the page's one stop: what it shows can't be
         relied on. -->
    <Notice v-if="disagree" level="stop" data-test="rnb-disagree">{{
      t('rnb.disagree')
    }}</Notice>
    <div class="space-y-1" data-field="asOf">
      <StatementBar
        id-base="rnb"
        :date="asOf"
        compare="none"
        :compare-options="[]"
        compare-words="pl.compare"
        @set="setBar"
      />
      <FieldError v-if="fieldErrors.asOf && !dateSaysIt(asOf)" field="asOf">{{
        fieldErrors.asOf
      }}</FieldError>
    </div>
    <StateBlock
      v-if="!refused"
      :state="block"
      :rows="3"
      :error="errorWords(rnb.error.value)"
      retry-focus="block"
      @retry="rnb.load"
    >
      <div v-if="rnb.data.value && sums" class="space-y-4">
        <!-- Product/UX ga7 ask 2 S4-2: while the stop shows, the tie's own
          verdict is left out; it would contradict the figures. -->
        <Alert
          v-if="!disagree && rnb.data.value.ties"
          tone="ok"
          data-test="rnb-ties"
        >
          <WholeText
            :text="
              t('rnb.ties', {
                date: day(rnb.data.value.asOf),
                account: rnb.data.value.account,
              })
            "
          />
        </Alert>
        <Notice v-else-if="!disagree" level="attention" data-test="rnb-no-tie"
          ><template #title
            ><WholeText
              :text="
                t('rnb.noTie', {
                  date: day(rnb.data.value.asOf),
                  account: rnb.data.value.account,
                  difference: amt(sums.difference),
                })
              " /></template
          >{{ t('rnb.noTieHelp') }}</Notice
        >

        <Card class="p-4">
          <dl class="text-sm space-y-2" data-test="rnb-figures">
            <div class="flex justify-between gap-4">
              <dt class="text-text-muted">{{ t('rnb.openTotal') }}</dt>
              <dd class="tnum font-medium" data-test="rnb-open">
                {{ amt(sums.open) }}
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-text-muted">{{ t('rnb.unattributedTotal') }}</dt>
              <dd class="tnum font-medium" data-test="rnb-unattributed">
                {{ amt(sums.unattributed) }}
              </dd>
            </div>
            <div class="flex justify-between gap-4 border-t border-border pt-2">
              <dt class="text-text-muted">{{ t('rnb.explained') }}</dt>
              <dd class="tnum font-medium" data-test="rnb-explained">
                {{ amt(sums.explained) }}
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-text-muted">
                {{ t('rnb.balance', { account: rnb.data.value.account }) }}
              </dt>
              <dd class="tnum font-medium" data-test="rnb-balance">
                {{ amt(rnb.data.value.balance) }}
              </dd>
            </div>
            <div
              class="flex justify-between gap-4 border-t border-border pt-2"
              :class="{ 'text-status-warn-fg font-semibold': !sums.zero }"
            >
              <dt>{{ t('rnb.difference') }}</dt>
              <dd class="tnum" data-test="rnb-difference">
                {{ amt(sums.difference) }}
              </dd>
            </div>
          </dl>
        </Card>

        <section class="space-y-2">
          <h2 class="text-lg font-semibold">{{ t('rnb.receipts') }}</h2>
          <p
            v-if="!rnb.data.value.receipts.length"
            class="text-text-muted"
            data-test="rnb-receipts-none"
          >
            <WholeText
              :text="t('rnb.receiptsNone', { date: day(rnb.data.value.asOf) })"
            />
          </p>
          <div v-else id="rnb-receipts-box" class="space-y-3" tabindex="-1">
            <Card as="div" class="overflow-x-auto">
              <table
                class="tbl tbl-cards tbl-cards-md"
                role="table"
                data-test="rnb-receipts"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('rnb.col.receipt') }}</th>
                    <th role="columnheader">{{ t('stock.col.date') }}</th>
                    <th role="columnheader">{{ t('rnb.col.party') }}</th>
                    <th role="columnheader">{{ t('rnb.col.invoices') }}</th>
                    <th class="num" role="columnheader">
                      {{ t('rnb.col.received') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('rnb.col.billed') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('rnb.col.open') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <template v-for="r in shown" :key="r.receipt">
                    <tr
                      role="row"
                      :data-receipt="r.receipt"
                      data-test="rnb-receipt"
                    >
                      <td role="cell">
                        <template v-for="(name, i) in r.receipts" :key="name"
                          >{{ i ? ',' : '' }}{{ ' '
                          }}<router-link
                            :to="doc('PurchaseReceipt', name)"
                            class="link id whitespace-nowrap"
                            >{{ name }}</router-link
                          ></template
                        >
                      </td>
                      <td
                        role="cell"
                        class="tnum"
                        :data-label="t('stock.col.date')"
                      >
                        <template
                          v-for="(d, i) in dateRangeDays(r.date, r.lastDate)"
                          :key="d"
                          >{{ i ? ' –' : '' }}{{ ' '
                          }}<span class="whitespace-nowrap">{{
                            d
                          }}</span></template
                        >
                      </td>
                      <td
                        role="cell"
                        class="break-words"
                        :data-label="t('rnb.col.party')"
                      >
                        {{ r.party }}
                      </td>
                      <td role="cell" :data-label="t('rnb.col.invoices')">
                        <span
                          v-if="!r.invoices.length"
                          class="text-text-muted"
                          >{{ t('rnb.noInvoice') }}</span
                        >
                        <template v-for="(inv, i) in r.invoices" :key="inv"
                          >{{ i ? ',' : '' }}{{ ' '
                          }}<router-link
                            :to="doc('PurchaseInvoice', inv)"
                            class="link id whitespace-nowrap"
                            >{{ inv }}</router-link
                          ></template
                        >
                      </td>
                      <td
                        role="cell"
                        class="num"
                        :data-label="t('rnb.col.received')"
                      >
                        {{ amt(r.received) }}
                      </td>
                      <td
                        role="cell"
                        class="num"
                        :data-label="t('rnb.col.billed')"
                      >
                        {{ amt(r.billed) }}
                      </td>
                      <td
                        role="cell"
                        class="num font-medium"
                        :data-label="t('rnb.col.open')"
                        data-test="rnb-receipt-open"
                      >
                        {{ amt(r.open) }}
                      </td>
                    </tr>
                    <tr
                      v-if="r.priceDifferences.length"
                      role="row"
                      class="bg-surface-subtle"
                      data-test="rnb-price-differences"
                    >
                      <td role="cell" colspan="7" class="text-sm">
                        <p class="font-medium">
                          {{ t('rnb.priceDifferences') }}
                        </p>
                        <ul class="space-y-1">
                          <li
                            v-for="(p, i) in r.priceDifferences"
                            :key="i"
                            class="break-words"
                            data-test="rnb-price-difference"
                          >
                            {{
                              t('rnb.priceDifference', {
                                item: p.item,
                                invoice: p.invoice,
                                quantity: num(p.quantity),
                                receiptRate: amt(p.receiptRate),
                                invoiceRate: amt(p.invoiceRate),
                                difference: amt(p.difference),
                              })
                            }}
                          </li>
                        </ul>
                        <p v-if="isZero(r.open)" data-test="rnb-evens-out">
                          {{ t('rnb.evensOut') }}
                        </p>
                      </td>
                    </tr>
                    <tr
                      v-if="r.discountLeft"
                      role="row"
                      class="bg-surface-subtle"
                      data-test="rnb-discount-left"
                    >
                      <td role="cell" colspan="7" class="text-sm">
                        <p>
                          {{
                            t('rnb.discountLeft', {
                              amount: amt(r.discountLeft),
                            })
                          }}
                        </p>
                      </td>
                    </tr>
                    <tr
                      v-if="r.vatLeft"
                      role="row"
                      class="bg-surface-subtle"
                      data-test="rnb-vat-left"
                    >
                      <td role="cell" colspan="7" class="text-sm">
                        <p>
                          {{ t('rnb.vatLeft', { amount: amt(r.vatLeft) }) }}
                        </p>
                        <p v-if="isZero(r.open)" data-test="rnb-vat-evens-out">
                          {{ t('rnb.vatEvensOut') }}
                        </p>
                      </td>
                    </tr>
                    <tr
                      v-if="r.correctedBy.length"
                      role="row"
                      class="bg-surface-subtle"
                      data-test="rnb-corrected"
                    >
                      <td role="cell" colspan="7" class="text-sm">
                        <LinkedText
                          :text="
                            t('rnb.corrected', {
                              documents: r.correctedBy
                                .map((x) => x.referenceName)
                                .join(', '),
                              amount: amt(r.corrected),
                            })
                          "
                          :documents="
                            r.correctedBy.map((x) => ({
                              schemaName: x.referenceType,
                              name: x.referenceName,
                            }))
                          "
                        />
                      </td>
                    </tr>
                    <tr
                      v-if="r.discountsNotCleared?.length"
                      role="row"
                      class="bg-surface-subtle"
                      data-test="rnb-discounts-not-cleared"
                    >
                      <td role="cell" colspan="7" class="text-sm">
                        <p class="font-medium">
                          {{ t('rnb.discountsNotCleared') }}
                        </p>
                        <ul class="space-y-1">
                          <li
                            v-for="d in r.discountsNotCleared"
                            :key="d.invoice"
                            class="break-words"
                            data-test="rnb-discount-not-cleared"
                          >
                            <template
                              v-for="(part, k) in notClearedParts(d)"
                              :key="k"
                              >{{ d.draft && k === 0 ? part.trimEnd() : part
                              }}<template v-if="d.draft && k === 0"
                                >{{ ' '
                                }}<router-link
                                  :to="doc('JournalEntry', d.draft)"
                                  class="text-link underline"
                                  data-test="rnb-correction-link"
                                  >{{ d.draft }}</router-link
                                ></template
                              ></template
                            >
                          </li>
                        </ul>
                      </td>
                    </tr>
                  </template>
                </tbody>
              </table>
            </Card>
            <Pager :total="total" :page="page">
              <template #count>{{
                tn('rnb.receiptCount', receiptCount)
              }}</template>
            </Pager>
          </div>
        </section>

        <section class="space-y-2" data-test="rnb-unattributed-section">
          <h2 class="text-lg font-semibold">{{ t('rnb.unattributed') }}</h2>
          <p
            v-if="!rnb.data.value.unattributed.length"
            class="text-text-muted"
            data-test="rnb-unattributed-none"
          >
            {{ t('rnb.unattributedNone') }}
          </p>
          <template v-else>
            <Notice level="note">{{ t('rnb.unattributedHelp') }}</Notice>
            <Card as="div" class="overflow-x-auto">
              <table class="tbl tbl-cards" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('rnb.col.document') }}</th>
                    <th class="num" role="columnheader">
                      {{ t('rnb.col.amount') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="(u, i) in rnb.data.value.unattributed"
                    :key="i"
                    role="row"
                    data-test="rnb-unattributed-row"
                  >
                    <td role="cell">
                      <router-link
                        :to="doc(u.referenceType, u.referenceName)"
                        class="link"
                        >{{ documentTypeName(t, u.referenceType) }}{{ ' '
                        }}<span class="id">{{
                          u.referenceName
                        }}</span></router-link
                      >
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('rnb.col.amount')"
                    >
                      {{ amt(u.amount) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </Card>
          </template>
        </section>
        <p class="text-sm">
          <router-link
            class="link"
            :to="{ name: 'stock-tie', query: { asOf: rnb.data.value.asOf } }"
            >{{ t('rnb.toStockTie') }}</router-link
          >
        </p>
      </div>
    </StateBlock>
  </main>
</template>
