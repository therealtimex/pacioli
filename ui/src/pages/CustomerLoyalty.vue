<script setup lang="ts">
/**
 * r20: a customer's loyalty points (#16, GET
 * /api/view/customer-loyalty/:party?asOf), reached from the contact page.
 * As at a date (?asOf= in the address, default today on the server): the
 * points redeemable then (what a redemption is checked against) and the
 * points recorded then (the entries to that date, expired points kept),
 * apart, with what is not redeemable and why; then each entry: the invoice
 * (a link), date, points earned or redeemed, tier, expiry and whether it is
 * active, expired, redeemed or after the date. Read-only. A date the view
 * refuses is said at the field.
 *
 * Task ga6 (G3 area 7, issue 163, Product/UX ga6 Q1): the Document
 * template's header on a List body. The title is the customer, from the
 * address, so it shows while loading; the program is its intro (S4-2);
 * back goes where it was opened from, else to Loyalty programs; "Contact
 * details" is its one action. As of is a DateField (the session's date
 * format) in a FilterBar, applied on a whole date; Clear goes back to
 * today. The two figures in the figure size; "not redeemable" an attention
 * under them; the entries cards while the content is narrow, 25 a page
 * with Pager.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  entryState,
  notRedeemable,
  recordedAsOf,
  pointsWorth,
  type CustomerLoyalty,
  type EntryState,
  type ForeignSale,
  type LoyaltyEntry,
  type LoyaltyProgram,
} from '../lib/lists';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { amt, day, decimalsFor, num, today } from '../lib/format';
import { pointsWords } from '../lib/points';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { useBackLink } from '../lib/backLink';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import { focusAfter } from '../lib/focusHeading';
import PointsCorrection from '../components/PointsCorrection.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import DateField from '../components/ui/DateField.vue';
import FieldError from '../components/ui/FieldError.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';

const props = defineProps<{ party: string }>();
const route = useRoute();
const router = useRouter();
/** The date in the address; empty: today on the server. */
const asOf = computed(() =>
  typeof route.query.asOf === 'string' ? route.query.asOf : ''
);
/** A whole date typed or picked: the points as at it, from page 1. */
function setAsOf(v: string) {
  void router.replace({
    query: { ...withoutPage(route.query), asOf: v || undefined },
  });
}
/** Clear: today again (the server's default). */
function clearAsOf() {
  setAsOf('');
  focusFirstFilter('loyalty-as-of');
}
/**
 * The view's refusal of the date, said at the field in the page's language;
 * the server's own text is the field error's title.
 */
const dateError = ref('');

const view = useLoad(async () => {
  dateError.value = '';
  let c: { customerLoyalty: CustomerLoyalty };
  try {
    c = await api.view<{ customerLoyalty: CustomerLoyalty }>(
      token(),
      `customer-loyalty/${encodeURIComponent(props.party)}`,
      { asOf: asOf.value || undefined }
    );
  } catch (err) {
    if (
      err instanceof ApiError &&
      (err.details as { field?: string } | undefined)?.field === 'asOf'
    ) {
      dateError.value = err.message;
      return null;
    }
    throw err;
  }
  const [p] = await Promise.all([
    api.view<{
      loyaltyPrograms: { loyaltyPrograms: LoyaltyProgram[] };
    }>(token(), 'loyalty-programs', { includeDisabled: 'true' }),
  ]);
  const program =
    p.loyaltyPrograms.loyaltyPrograms.find(
      (x) => x.name === c.customerLoyalty.program
    ) ?? null;
  return { c: c.customerLoyalty, program };
});
const STATE: Record<
  EntryState,
  { key: string; variant: 'success' | 'outline' | 'default' | 'info' }
> = {
  active: { key: 'loyalty.state.active', variant: 'success' },
  expired: { key: 'loyalty.state.expired', variant: 'outline' },
  redeemed: { key: 'loyalty.state.redeemed', variant: 'info' },
  later: { key: 'loyalty.state.later', variant: 'default' },
  takenBack: { key: 'loyalty.state.takenBack', variant: 'outline' },
  corrected: { key: 'loyalty.state.corrected', variant: 'outline' },
  notRedeemable: { key: 'loyalty.state.notRedeemable', variant: 'outline' },
};
/** Issue 197: points used that no sale gives any more, and on which sales. */
const uncovered = computed(() => {
  const list = view.data.value?.c.uncovered ?? [];
  return {
    points: list.reduce((a, u) => a + u.points, 0),
    sales: list.map((u) => u.invoice).join(', '),
  };
});
/** Issue 290: sales in another currency with other points than the rule's. */
const FEW = 5;
const MORE = 20;
const foreignUpTo = ref(FEW);
const foreignSales = computed(() => view.data.value?.c.foreignSales ?? []);
/** One that earned none has no entry to say it beside: said in the notice. */
const foreignNone = computed(() =>
  foreignSales.value.filter((f) => f.reason === 'EARNED_NONE')
);
const foreignShown = computed(() =>
  foreignNone.value.slice(0, foreignUpTo.value)
);
/** By the entry its points were earned with, its first above 0. */
const foreignOf = computed(() => {
  const of = new Map<LoyaltyEntry, ForeignSale>();
  for (const f of foreignSales.value) {
    const e = view.data.value?.c.entries.find(
      (x) => x.invoice === f.invoice && x.points > 0 && !x.correction
    );
    if (e) of.set(e, f);
  }
  return of;
});
/** Only those entries (`?only=foreign`), so that each is easy to reach. */
const onlyForeign = computed(
  () => route.query.only === 'foreign' && foreignOf.value.size > 0
);
async function toggleForeign() {
  await router.replace({
    query: {
      ...withoutPage(route.query),
      only: onlyForeign.value ? undefined : 'foreign',
    },
  });
  await focusAfter('#loyalty-entries');
}
const owner = computed(() => isOwnerSignIn());
const correcting = ref('');
/** As the points are now: read again when they had changed. */
const correctingSale = computed(
  () => foreignSales.value.find((f) => f.invoice === correcting.value) ?? null
);
const corrected = ref('');
async function onCorrected(words: string) {
  correcting.value = '';
  await view.load({ keep: true });
  corrected.value = words;
  await focusAfter('#loyalty-corrected');
}
/** Its points had changed: the dialog shows the new number, if there is one. */
async function onChanged() {
  const sale = correcting.value;
  await view.load({ keep: true });
  if (!correctingSale.value?.correction)
    await onCorrected(t('loyalty.correct.nothing', { sale }));
}
/** Some more, never all at once: on to the first sale it added. */
async function showMoreForeign() {
  const from = foreignUpTo.value;
  foreignUpTo.value += MORE;
  await focusAfter(`#loyalty-foreign-${from}`);
}
/** What its points are, and by the rule; or why that isn't known. */
function foreignWords(f: ForeignSale) {
  if (f.byRule === null) return t('loyalty.foreign.unknown');
  const right = num(f.byRule);
  if (f.reason === 'EARNED_NONE') return t('loyalty.foreign.none', { right });
  const words = t(
    f.returned ? 'loyalty.foreign.left' : 'loyalty.foreign.points',
    { points: num(f.points), right }
  );
  // No button beside it: the rest was used, and stays.
  return f.used && !f.correction
    ? `${words} ${t('loyalty.foreign.usedStay')}`
    : words;
}
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
onMounted(view.load);
watch([asOf, () => props.party], () => void view.load());
watch(
  () => props.party,
  () => {
    foreignUpTo.value = FEW;
    corrected.value = '';
  }
);
/**
 * ui r170 (lead's core2 r168 sweep 1): Worth to the company currency's
 * unit, as a redemption takes it off the invoice.
 */
const worthDecimals = computed(() =>
  decimalsFor(session.company?.currency ?? null)
);
const { back } = useBackLink(() => ({
  to: { name: 'loyalty' },
  label: t('loyalty.title'),
}));
/** The date shown in the field: the address's, else the view's, else today. */
const asOfShown = computed(
  () => asOf.value || view.data.value?.c.asOf || today()
);
/** As of is set when it isn't today. */
const asOfActive = computed(() =>
  asOf.value && asOf.value !== today() ? 1 : 0
);
/**
 * StateBlock's state: a failure, loading, not enrolled, or the points. A
 * date the view refused is said at the field, so nothing is shown here.
 */
const block = computed(() => {
  if (view.error.value) return 'error';
  const d = view.data.value;
  if (!d) return 'loading';
  return !d.c.program && !d.c.entries.length ? 'empty' : 'ready';
});
const { page, shown, total } = useListPage(
  () =>
    (view.data.value?.c.entries ?? []).filter(
      (e) => !onlyForeign.value || foreignOf.value.has(e)
    ),
  '#loyalty-entries'
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="customer-loyalty">
    <PageHeader :title="t('loyalty.customerTitle', { party })" :back="back">
      <template v-if="view.data.value && block === 'ready'" #intro
        ><span data-test="loyalty-program-name"
          >{{ t('loyalty.program') }}:
          <span class="font-medium">{{
            view.data.value.c.program ?? t('loyalty.noProgram')
          }}</span></span
        ></template
      >
      <template #actions>
        <Button
          variant="outline"
          :to="{ name: 'contacts', query: { party } }"
          data-test="loyalty-contact"
          >{{ t('loyalty.contact') }}</Button
        >
      </template>
    </PageHeader>
    <FilterBar
      :active="asOfActive"
      id-base="loyalty-filters"
      @clear="clearAsOf"
    >
      <div class="space-y-1" data-field="asOf" data-test="loyalty-form">
        <Label for="loyalty-as-of">{{ t('assets.asOf') }}</Label>
        <DateField
          id="loyalty-as-of"
          size="sm"
          :model-value="asOfShown"
          :aria-invalid="dateError ? 'true' : undefined"
          data-test="loyalty-as-of"
          @update:model-value="setAsOf"
        />
        <FieldError v-if="dateError" field="asOf" :title="dateError">{{
          t('loyalty.badDate')
        }}</FieldError>
      </div>
    </FilterBar>
    <StateBlock
      v-if="!dateError"
      :state="block"
      :rows="3"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <template #empty
        ><span data-test="loyalty-not-enrolled">{{
          t('loyalty.notEnrolled')
        }}</span></template
      >
      <div v-if="view.data.value" class="space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <Card class="p-4 space-y-1" data-test="loyalty-redeemable">
            <p class="text-sm text-text-muted">
              {{
                t('loyalty.redeemable', { date: day(view.data.value.c.asOf) })
              }}
            </p>
            <p class="text-figure font-semibold tnum">
              {{ num(view.data.value.c.redeemable) }}
            </p>
            <p v-if="view.data.value.program" class="text-sm text-text-muted">
              {{
                t('loyalty.worth', {
                  amount: amt(
                    pointsWorth(
                      view.data.value.c.redeemable,
                      view.data.value.program.pointValue,
                      worthDecimals
                    )
                  ),
                })
              }}
            </p>
          </Card>
          <Card class="p-4 space-y-1" data-test="loyalty-recorded">
            <p class="text-sm text-text-muted">
              {{
                t('loyalty.recordedAsOf', { date: day(view.data.value.c.asOf) })
              }}
            </p>
            <p class="text-figure font-semibold tnum">
              {{ num(recordedAsOf(view.data.value.c)) }}
            </p>
            <p class="text-sm text-text-muted">
              {{ t('loyalty.recordedHelp') }}
            </p>
            <p
              v-if="
                recordedAsOf(view.data.value.c) !== view.data.value.c.points
              "
              class="text-sm"
              data-test="loyalty-balance-now"
            >
              {{
                t('loyalty.balanceNow', {
                  points: num(view.data.value.c.points),
                })
              }}
            </p>
          </Card>
        </div>
        <Notice
          v-if="notRedeemable(view.data.value.c) > 0"
          level="attention"
          data-test="loyalty-not-redeemable"
        >
          {{
            t('loyalty.notRedeemable', {
              points: num(notRedeemable(view.data.value.c)),
              date: day(view.data.value.c.asOf),
            })
          }}
        </Notice>
        <!-- Issue 197: a sale was undone after its points were used.
             Plain: nothing can be decided here (Product/UX). -->
        <Notice
          v-if="view.data.value.c.uncovered.length"
          level="note"
          data-test="loyalty-uncovered"
        >
          {{
            t('loyalty.uncovered', {
              points: pointsWords(uncovered.points),
              sales: uncovered.sales,
            })
          }}
        </Notice>

        <!-- Issue 290: points counted on the sale's own amount, before the
             rule. The owner corrects each beside its entry. -->
        <Notice
          v-if="corrected"
          id="loyalty-corrected"
          level="note"
          tabindex="-1"
          data-test="loyalty-corrected"
          >{{ corrected }}</Notice
        >
        <Notice
          v-if="foreignSales.length"
          level="attention"
          :title="t('loyalty.foreign.title')"
          data-test="loyalty-foreign"
        >
          <div class="space-y-2 mt-1">
            <p>
              {{ tn('loyalty.foreign.sales', foreignSales.length) }}
              {{ t('loyalty.foreign.why') }}
            </p>
            <ul v-if="foreignShown.length" class="space-y-2">
              <li
                v-for="(f, i) in foreignShown"
                :key="f.invoice"
                class="break-words"
                data-test="loyalty-foreign-sale"
              >
                <router-link
                  :id="`loyalty-foreign-${i}`"
                  class="link mono whitespace-nowrap"
                  :to="{
                    name: 'document',
                    params: { schemaName: 'SalesInvoice', name: f.invoice },
                  }"
                  >{{ f.invoice }}</router-link
                >{{ ' ' }}
                <span>{{
                  t('loyalty.foreign.amount', {
                    total: `${amt(f.total, f.currency)} ${f.currency}`,
                    books: `${amt(f.booksTotal)} ${
                      session.company?.currency ?? ''
                    }`.trim(),
                  })
                }}</span
                >{{ ' ' }} <span>{{ foreignWords(f) }}</span
                >{{ ' ' }}
                <Button
                  v-if="owner && f.correction"
                  variant="outline"
                  size="sm"
                  :aria-label="t('loyalty.correct.title', { sale: f.invoice })"
                  data-test="loyalty-correct"
                  @click="correcting = f.invoice"
                  >{{ t('loyalty.correct.open') }}</Button
                >
              </li>
            </ul>
            <Button
              v-if="foreignNone.length > foreignShown.length"
              variant="outline"
              size="sm"
              data-test="loyalty-foreign-more"
              @click="showMoreForeign"
              >{{
                t('loyalty.foreign.showMore', {
                  count: num(foreignNone.length - foreignShown.length),
                })
              }}</Button
            >
            <p
              v-if="view.data.value.c.foreignUsed"
              data-test="loyalty-foreign-used"
            >
              {{
                t('loyalty.foreign.used', {
                  count: num(view.data.value.c.foreignUsed),
                })
              }}
            </p>
            <p>{{ t('loyalty.foreign.accountant') }}</p>
          </div>
          <template v-if="foreignOf.size" #action>
            <Button
              variant="outline"
              size="sm"
              :aria-pressed="onlyForeign"
              aria-controls="loyalty-entries"
              data-test="loyalty-foreign-only"
              @click="toggleForeign"
              >{{
                t(
                  onlyForeign
                    ? 'loyalty.foreign.allEntries'
                    : 'loyalty.foreign.only'
                )
              }}</Button
            >
          </template>
        </Notice>

        <Card as="div" class="overflow-x-auto">
          <!-- ga6: cards while the content is under 52 rem (pl at 1024 px
               with the menu scrolled 104 px). -->
          <table
            id="loyalty-entries"
            class="tbl tbl-cards tbl-cards-content"
            role="table"
            data-test="loyalty-entries"
          >
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{{ t('loyalty.invoice') }}</th>
                <th role="columnheader">{{ t('loyalty.date') }}</th>
                <th class="num" role="columnheader">
                  {{ t('loyalty.points') }}
                </th>
                <th role="columnheader">{{ t('loyalty.tierName') }}</th>
                <th role="columnheader">{{ t('loyalty.lastDay') }}</th>
                <th class="num" role="columnheader">
                  {{ t('loyalty.invoiceTotal') }}
                </th>
                <th class="num" role="columnheader">
                  {{ t('loyalty.redeemedValue') }}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr
                v-for="(e, i) in shown"
                :key="i"
                role="row"
                :data-state="entryState(e, view.data.value.c.asOf)"
                data-test="loyalty-entry"
              >
                <td role="cell" class="space-y-1">
                  <router-link
                    class="link mono whitespace-nowrap"
                    :to="{
                      name: 'document',
                      params: { schemaName: 'SalesInvoice', name: e.invoice },
                    }"
                    >{{ e.invoice }}</router-link
                  >
                  <!-- Issue 201: points a return gave back. -->
                  <div
                    v-if="e.returnOf"
                    class="text-sm text-text-muted break-words"
                    data-test="loyalty-entry-return"
                  >
                    {{ t('loyalty.returnOf', { sale: e.returnOf }) }}
                  </div>
                  <div
                    v-if="e.correction && e.correction.total !== e.points"
                    class="text-sm text-text-muted break-words"
                    data-test="loyalty-entry-correction"
                  >
                    {{
                      t('loyalty.correct.part', {
                        document: e.invoice,
                        total: signed(e.correction.total),
                      })
                    }}
                  </div>
                  <div
                    v-if="foreignOf.has(e)"
                    class="text-sm space-y-1 break-words"
                    data-test="loyalty-entry-foreign"
                  >
                    <p>{{ foreignWords(foreignOf.get(e)!) }}</p>
                    <Button
                      v-if="owner && foreignOf.get(e)!.correction"
                      variant="outline"
                      size="sm"
                      :aria-label="
                        t('loyalty.correct.title', { sale: e.invoice })
                      "
                      data-test="loyalty-correct"
                      @click="correcting = e.invoice"
                      >{{ t('loyalty.correct.open') }}</Button
                    >
                    <p
                      v-else-if="foreignOf.get(e)!.correction"
                      class="text-text-muted"
                    >
                      {{ t('loyalty.correct.ownerOnly') }}
                    </p>
                  </div>
                  <div>
                    <Badge
                      :variant="
                        STATE[entryState(e, view.data.value.c.asOf)].variant
                      "
                      size="compact"
                      class="whitespace-nowrap"
                      data-test="loyalty-entry-state"
                      >{{
                        t(STATE[entryState(e, view.data.value.c.asOf)].key)
                      }}</Badge
                    >
                  </div>
                </td>
                <td
                  role="cell"
                  class="tnum whitespace-nowrap"
                  :data-label="t('loyalty.date')"
                >
                  {{ day(e.date) }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('loyalty.points')"
                  data-test="loyalty-entry-points"
                >
                  {{ signed(e.points) }}
                </td>
                <td
                  role="cell"
                  :class="{ 'cell-none': !e.tier }"
                  :data-label="t('loyalty.tierName')"
                >
                  {{ e.tier ?? '' }}
                </td>
                <td
                  role="cell"
                  class="tnum"
                  :class="{ 'cell-none': e.points < 0 }"
                  :data-label="t('loyalty.lastDay')"
                  data-test="loyalty-entry-last-day"
                >
                  {{
                    e.points < 0
                      ? ''
                      : e.lastDay
                      ? day(e.lastDay)
                      : t('loyalty.noExpiry')
                  }}
                </td>
                <td
                  role="cell"
                  class="num"
                  :data-label="t('loyalty.invoiceTotal')"
                >
                  {{ amt(e.invoiceTotal) }}
                  <div
                    v-if="e.invoiceOwnTotal"
                    class="text-sm text-text-muted whitespace-nowrap"
                    data-test="loyalty-entry-own-total"
                  >
                    {{
                      amt(e.invoiceOwnTotal.total, e.invoiceOwnTotal.currency)
                    }}
                    {{ e.invoiceOwnTotal.currency }}
                  </div>
                </td>
                <!-- ui r170 (agent r214; Product/UX words-r214): what a
                     redemption took off its invoice; an earned entry has
                     none (blank, never 0.00). -->
                <td
                  role="cell"
                  class="num"
                  :class="{ 'cell-none': !e.redeemedValue }"
                  :data-label="t('loyalty.redeemedValue')"
                  data-test="loyalty-entry-redeemed-value"
                >
                  {{ e.redeemedValue ? amt(e.redeemedValue) : '' }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Pager :total="total" :page="page">
          <template #count>{{ tn('loyalty.entryCount', total) }}</template>
        </Pager>
      </div>
    </StateBlock>
    <PointsCorrection
      :sale="correctingSale"
      @close="correcting = ''"
      @changed="onChanged"
      @done="onCorrected"
    />
  </main>
</template>
