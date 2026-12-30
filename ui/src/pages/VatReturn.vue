<script setup lang="ts">
/**
 * issue 109 part 1 (ui r141): Vietnam's VAT return 01/GTGT (deduction method,
 * the Circular 89/2026 form, periods from 2026-07), a read-only preview
 * from `GET /api/view/vat-return` (agent-tools get_vat_return). The form's
 * indicators in its own order, by its numbers and printed labels; lines
 * from a secondary source marked; what the books don't tell listed; the
 * tie to 33311 and 1331, each difference named with its entry. The
 * preview sentence is always on top: Pacioli never files or submits a
 * return. Print is the browser's (a print sheet keeps only the form); the
 * CSV is plain, in the form's order.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): the Report template
 * (docs/design.md, Page templates). PageHeader (back to Reports; CSV and
 * Print once there's a return), the filing period as the page's own bar
 * (on change, open at every width: StatementBar has no month or quarter),
 * the preview an attention right under it, above every figure (lead's OK,
 * Q2), the form's own refusals a note in the return's place, and the
 * return in StateBlock.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { session, t, isOwnerSignIn } from '../lib/session';
import { amt, day, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useAnswerPurchase } from '../lib/answerPurchase';
import { useLoad } from '../lib/useLoad';
import {
  declaresOf,
  lastPeriod,
  periodFrom,
  periodParts,
  switchDeclares,
  VAT_RETURN_FIRST_YEAR,
  vatPeriodOf,
  vatReturnCsv,
  vatReturnFileName,
  vatNotTheirsKey,
  isNotByDeduction,
  vatPeriodTo,
  vatReturnRefusalKey,
  vatPeriodWords,
  type Declares,
  type TheirInvoices,
  type VatReturn,
} from '../lib/vatReturn';
import { hiddenChartType } from '../lib/organizationType';
import { fileNotices } from '../lib/vatReturnNotices';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import VatMethodNote from '../components/VatMethodNote.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import WholeText from '../components/WholeText.vue';
import LinkedText from '../components/LinkedText.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import CsvButton from '../components/CsvButton.vue';
import MissingVndRates from '../components/MissingVndRates.vue';
import VatReturnSheet from '../components/VatReturnSheet.vue';
import CarLimitSection from '../components/CarLimitSection.vue';
import VatFiledSection from '../components/VatFiledSection.vue';
import VatStatedSection from '../components/VatStatedSection.vue';
import { filledFrom, statedIn } from '../lib/vatStated';
import VatNumbersSection from '../components/VatNumbersSection.vue';
import FctContractorsSection from '../components/FctContractorsSection.vue';
import type { CarLimitPage } from '../lib/carLimit';
import type { VatFiledPage } from '../lib/vatFiled';
import { focusTarget, vatFctShown } from '../lib/fctChoices';
import TaxFilingCard from '../components/TaxFilingCard.vue';
import {
  lastEndedPeriod,
  vatPeriodKey,
  type TaxFiling,
} from '../lib/taxFiling';

const route = useRoute();
const router = useRouter();

/**
 * issue 235 round 4 (task vn12): how often VAT is filed, as the owner
 * saved it (the card under the return). Read before the return, so the
 * page opens on the saved frequency's last ended period (Product/UX r4
 * S3-1).
 */
const filing = useLoad<TaxFiling>(async () => {
  const out = await api.view<{ taxFiling: TaxFiling }>(
    token(),
    'tax-filing',
    {}
  );
  return out.taxFiling;
});
const savedPeriod = computed(() => {
  const f = filing.data.value;
  const p = f ? lastEndedPeriod(f.stretches, today()) : null;
  return p ? vatPeriodKey(p) : null;
});
/** The address's period, else the saved frequency's, else the month just ended. */
const period = computed(
  () =>
    vatPeriodOf(route.query.period) ??
    savedPeriod.value ??
    lastPeriod(today(), 'monthly')
);
const declares = computed<Declares>(() => declaresOf(period.value));
const parts = computed(() => periodParts(period.value));

const years = computed(() => {
  const last = Math.max(Number(today().slice(0, 4)), Number(parts.value.year));
  const out: string[] = [];
  for (let y = last; y >= VAT_RETURN_FIRST_YEAR; y--) out.push(String(y));
  return out;
});
const MONTHS = Array.from({ length: 12 }, (_, i) =>
  String(i + 1).padStart(2, '0')
);
const QUARTERS = ['1', '2', '3', '4'];

function go(p: string | null) {
  if (!p || p === period.value) return;
  void router.replace({ query: { ...route.query, period: p } });
}
const setDeclares = (d: string) =>
  go(switchDeclares(period.value, d === 'quarterly' ? 'quarterly' : 'monthly'));
const setYear = (y: string) =>
  go(periodFrom(declares.value, y, parts.value.part));
const setPart = (p: string) =>
  go(periodFrom(declares.value, parts.value.year, p));

type Answer = { ret: VatReturn; cars?: CarLimitPage; filed?: VatFiledPage; numbers?: boolean } | { refused: string; numbers?: boolean; group?: number; day?: string; documents: { referenceType?: string; referenceName: string }[]; count: number };
const view = useLoad<Answer>(async () => {
  try {
    const out = await api.view<{ vatReturn: VatReturn; carLimitPage?: CarLimitPage; vatFiledPage?: VatFiledPage; vatNumbersGiven?: boolean }>(
      token(),
      'vat-return',
      { period: period.value }
    );
    return { ret: out.vatReturn, cars: out.carLimitPage, filed: out.vatFiledPage, numbers: out.vatNumbersGiven };
  } catch (err) {
    // The form's own refusals are said in words, not as an error.
    const refused = vatReturnRefusalKey(err);
    if (refused) {
      const details = (err as { details?: { numbersMissing?: boolean; group?: number; day?: string; documents?: { referenceType?: string; referenceName: string }[]; count?: number } }).details;
      return { refused, numbers: details?.numbersMissing, group: details?.group, day: details?.day, documents: details?.documents ?? [], count: details?.count ?? 0 };
    }
    throw err;
  }
});
const ret = computed(() =>
  view.data.value && 'ret' in view.data.value ? view.data.value.ret : null
);
/** Issue 381: the owner's question about a car, only with such a bill. */
const cars = computed(() =>
  view.data.value && 'ret' in view.data.value
    ? view.data.value.cars ?? null
    : null
);
/** Issue 403: whether this return is recorded as filed, once it can be. */
const filed = computed(() => {
  const a = view.data.value;
  const p = a && 'ret' in a ? a.filed : null;
  return p && (p.record || !p.notAPeriod) ? p : null;
});
/** Issue 427: a notice sent the owner here, to one question of this return. */
const asked = computed(() => {
  const x = route.query.ask;
  return filed.value?.period === period.value && (x === '22' || x === 'Sales')
    ? x
    : undefined;
});
/** Once only: not again on another period, or after an answer. */
function askedNow() {
  const query = { ...route.query };
  delete query.ask;
  void router.replace({ query });
}
/** Issue 455: a link can fill in [37] and [38]; it saves nothing. */
const filledLines = computed(() => {
  const x = filledFrom(route.query);
  return Object.keys(x).length ? x : undefined;
});
function linkUsed() {
  const query = { ...route.query };
  delete query.line37;
  delete query.line38;
  delete query.to;
  void router.replace({ query });
}
/** Issue 419: accounts for VAT without their numbers, or that got them here. */
const numbers = computed(() => !!view.data.value?.numbers);
const refused = computed(() =>
  view.data.value && 'refused' in view.data.value
    ? view.data.value.refused
    : null
);

const block = computed(() =>
  reportState({ data: view.data.value, error: view.error.value })
);
/** The form's own refusal, in words (not books in another currency: a list). */
const refusedWords = computed(() =>
  refused.value && refused.value !== 'vatReturn.refused.missingRates'
    ? t(refused.value, {
        currency:
          session.companyView?.currency ?? session.company?.currency ?? '',
        group: String(
          (view.data.value && 'refused' in view.data.value
            ? view.data.value.group
            : null) ?? ''
        ),
        day: day(
          (view.data.value && 'refused' in view.data.value
            ? view.data.value.day
            : null) ?? ''
        ),
        period: vatPeriodWords(period.value, session.lang, (n, year) =>
          t('vatReturn.changes.quarter', { n, year })
        ),
      })
    : ''
);

/**
 * issue 128 (task fc1): the owner's foreign contractors, above the form
 * (Product/UX fc1 A2), shown only when there's something to choose (S3-1).
 */
const fctSection = ref<InstanceType<typeof FctContractorsSection> | null>(
  null
);
const reloadKeeping = () => view.load({ keep: true });
/** After an act that changes all figures: else the rest would count as old. */
const reloadAll = () =>
  Promise.all([view, filing, microGroup].map((x) => x.load({ keep: true })));
useAnswerPurchase(reloadKeeping);

function showChanges() {
  focusTarget(
    document.getElementById('vat-return-changes') ??
      document.getElementById('vat-return-contractor-changes')
  );
}
function csv() {
  return Promise.resolve(
    ret.value
      ? vatReturnCsv(ret.value, fileNotices(ret.value, t, amt))
      : undefined
  );
}
/** The browser's print, of the form only (VatReturnSheet's print sheet). */
const PRINTING = 'vat-return-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);

/**
 * ui r149 (Product/UX's v0.4.9 check S3): a household business or a
 * micro-enterprise paying VAT as a % of revenue doesn't file 01/GTGT: one
 * line says which form is its own. The page still reads 01/GTGT (the
 * deduction method's) for whoever asks. A micro's group is the one in
 * force on the period's last day (the books list's `micro`, by asOf).
 * Task vn12: in group 1 or 2 all period, the server gives no return and its
 * refusal says this, so it isn't said twice.
 */
const hidden = computed(() => hiddenChartType(session.companyView));
const microGroup = useLoad<
  | {
      group: number | null;
      next: { group: number; effectiveFrom: string } | null;
    }
  | undefined
>(async () => {
  if (hidden.value !== 'micro') return undefined;
  // The period's last day, future ones too: a held change of group (it
  // takes effect on a later day) is in force then.
  const asOf = vatPeriodTo(period.value) || today();
  const out = await api.view<{
    accountingBooks?: {
      micro?: {
        group: number | null;
        next?: { group: number; effectiveFrom: string } | null;
      } | null;
    };
  }>(token(), 'accounting-books', { asOf });
  const micro = out.accountingBooks?.micro;
  return { group: micro?.group ?? null, next: micro?.next ?? null };
});
/**
 * issue 116 (task vn12): the period's days in tax group 1 or 2, when other
 * days are by deduction: said instead of the last day's group, which alone
 * would say the return isn't the company's, or say nothing.
 */
const percentDays = computed(() => ret.value?.percentOfRevenueDays ?? []);
/** Issue 287: the same for the period's days on the direct method. */
const directDays = computed(() => ret.value?.directMethodDays ?? []);
/** Days, and purchases, that a household or a landlord declares itself. */
const ownDays = computed(() => ret.value?.ownDeclaration?.days ?? []);
const ownNamed = 5;
const ownOpen = ref<Record<string, boolean>>({});
const ownInvoices = computed(() => {
  const o = ret.value?.ownDeclaration;
  const line = (
    key: string,
    schemaName: string,
    of: Omit<TheirInvoices, 'net'> | undefined,
    amount = ''
  ) => {
    if (!of) return [];
    const names = of.invoices.slice(0, ownNamed).join(', ');
    const more = Math.max(0, of.invoices.length - ownNamed);
    return [
      {
        key,
        words: t(`vatReturn.${key}`, {
          documents: more
            ? t('booksCheck.does.more', { names, count: String(more) })
            : names,
          amount: amt(amount),
        }),
        documents: of.invoices.map((name) => ({ schemaName, name })),
      },
    ];
  };
  return [
    ...line('ownPurchases', 'PurchaseInvoice', o?.purchases, o?.purchases?.net),
    ...line(
      'ownPurchasesIn22',
      'PurchaseInvoice',
      o?.purchasesIn22,
      o?.purchasesIn22?.vat
    ),
    ...line(
      'ownPurchasesBack',
      'PurchaseInvoice',
      o?.purchasesBack,
      // The sentence says that it lowers them.
      o?.purchasesBack?.vat.replace('-', '')
    ),
    ...line(
      'ownPurchasesWithVat',
      'PurchaseInvoice',
      o?.purchasesWithVat,
      o?.purchasesWithVat?.vat
    ),
    ...line('ownSales', 'SalesInvoice', o?.sales, o?.sales?.net),
    ...line(
      'ownSalesWithVat',
      'SalesInvoice',
      o?.salesWithVat,
      o?.salesWithVat?.vat
    ),
  ];
});
const notByDeduction = computed(() => isNotByDeduction(refused.value));
const notTheirs = computed(() =>
  vatNotTheirsKey(
    hidden.value,
    microGroup.data.value?.group,
    microGroup.data.value?.next
  )
);
/** The quarter of the period's last day, for the link to the tax on revenue. */
const revenueQuarter = computed(() => {
  const to = vatPeriodTo(period.value) || today();
  return `${to.slice(0, 4)}-Q${Math.ceil(Number(to.slice(5, 7)) / 3)}`;
});
onMounted(async () => {
  // The saved frequency first, when the address names no period: it says
  // which period to open on. A failed read opens on the month just ended.
  const before = period.value;
  if (!vatPeriodOf(route.query.period)) await filing.load().catch(() => undefined);
  else void filing.load();
  // A saved frequency that moved the period: the period's watch loads it.
  if (period.value === before) void view.load();
  if (hidden.value === 'micro') void microGroup.load();
});
watch(period, () => {
  void view.load();
  if (hidden.value === 'micro') void microGroup.load();
});
</script>

<template>
  <main class="vat-return p-3 sm:p-6 space-y-4" data-test="vat-return">
    <PageHeader :title="t('vatReturn.title')" :back="reportsBack()">
      <template v-if="ret" #actions>
        <!-- Product/UX, issue 289: whoever exports sees that the figures moved. -->
        <a
          v-if="ret.changes || ret.contractorChanges"
          href="#vat-return-changes"
          class="link text-sm"
          data-test="vat-return-changed-cue"
          @click.prevent="showChanges"
          >{{ t('vatReturn.changes.link') }}</a
        >
        <CsvButton :fetch-csv="csv" :file-name="vatReturnFileName(ret)" />
        <Button
          variant="outline"
          size="sm"
          data-test="vat-return-print"
          @click="print"
          >{{ t('vatReturn.print') }}</Button
        >
      </template>
      <!-- issue 287: read before Download and Print. -->
      <template v-if="ret?.vatMethodNotSaved" #notice>
        <VatMethodNote about="vat" :before="ret.vatMethodNotSaved.before" />
      </template>
    </PageHeader>
    <!-- Issue 361: changed outside Pacioli, dated by then. -->
    <BooksChangedNotice v-if="ret" :up-to="ret.toDate" />

    <div
      class="vat-return-controls flex flex-wrap items-start gap-x-4 gap-y-3"
      data-test="vat-return-period"
    >
      <div class="space-y-1">
        <Label for="vat-return-declares">{{ t('vatReturn.declares') }}</Label>
        <Select
          id="vat-return-declares"
          :model-value="declares"
          data-test="vat-return-declares"
          @update:model-value="setDeclares"
        >
          <option value="monthly">{{ t('vatReturn.monthly') }}</option>
          <option value="quarterly">{{ t('vatReturn.quarterly') }}</option>
        </Select>
      </div>
      <div class="space-y-1">
        <Label for="vat-return-year">{{ t('vatReturn.year') }}</Label>
        <Select
          id="vat-return-year"
          :model-value="parts.year"
          data-test="vat-return-year"
          @update:model-value="setYear"
        >
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
      <div class="space-y-1">
        <Label for="vat-return-part">{{
          declares === 'monthly' ? t('vatReturn.month') : t('vatReturn.quarter')
        }}</Label>
        <Select
          id="vat-return-part"
          :model-value="parts.part"
          data-test="vat-return-part"
          @update:model-value="setPart"
        >
          <template v-if="declares === 'monthly'">
            <option v-for="m in MONTHS" :key="m" :value="m">{{ m }}</option>
          </template>
          <template v-else>
            <option v-for="q in QUARTERS" :key="q" :value="q">
              {{ t('vatReturn.quarterN', { n: q }) }}
            </option>
          </template>
        </Select>
      </div>
    </div>
    <Notice
      v-if="!notByDeduction"
      level="attention"
      data-test="vat-return-preview"
      >{{ t('vatReturn.preview') }}</Notice
    >
    <Notice
      v-if="percentDays.length || directDays.length || ret?.ownDeclaration"
      level="attention"
      data-test="vat-return-percent-days"
    >
      <p v-for="d in percentDays" :key="d.fromDate">
        <WholeText
          :text="
            t('vatReturn.percentDays', {
              from: day(d.fromDate),
              to: day(d.toDate),
              group: String(d.group),
            })
          "
        />
      </p>
      <p
        v-for="d in directDays"
        :key="d.fromDate"
        data-test="vat-return-direct-days"
      >
        <WholeText
          :text="
            t('vatReturn.directDays', {
              from: day(d.fromDate),
              to: day(d.toDate),
            })
          "
        />
      </p>
      <p v-for="d in ownDays" :key="d.fromDate" data-test="vat-return-own-days">
        <WholeText
          :text="
            t(`vatReturn.ownDays.${d.organizationType}`, {
              from: day(d.fromDate),
              to: day(d.toDate),
            })
          "
        />
      </p>
      <div
        v-for="x in ownInvoices"
        :key="x.key"
        class="mt-1"
        data-test="vat-return-own-invoices"
      >
        <p :id="`vat-return-${x.key}`">
          <LinkedText
            :text="x.words"
            :documents="x.documents.slice(0, ownNamed)"
          />
        </p>
        <template v-if="x.documents.length > ownNamed">
          <button
            type="button"
            class="link mt-1 block"
            :aria-expanded="!!ownOpen[x.key]"
            :aria-describedby="`vat-return-${x.key}`"
            :data-test="`vat-return-${x.key}-toggle`"
            @click="ownOpen[x.key] = !ownOpen[x.key]"
          >
            {{
              t(
                ownOpen[x.key] ? 'vatReturn.acrossHide' : 'vatReturn.acrossShow',
                { count: String(x.documents.length) }
              )
            }}
          </button>
          <ul
            v-if="ownOpen[x.key]"
            class="mt-1 list-disc space-y-1 pl-5"
            :data-test="`vat-return-${x.key}-list`"
          >
            <li v-for="d in x.documents" :key="d.name">
              <LinkedText :text="d.name" :documents="[d]" />
            </li>
          </ul>
        </template>
      </div>
      <p class="mt-1">{{ t('vatReturn.percentDaysAsk') }}</p>
    </Notice>
    <Notice
      v-else-if="notTheirs && !notByDeduction"
      level="note"
      data-test="vat-return-not-theirs"
      >{{
        t(notTheirs, {
          group: String(
            microGroup.data.value?.group ??
              microGroup.data.value?.next?.group ??
              ''
          ),
          date: microGroup.data.value?.next?.effectiveFrom ?? '',
        })
      }}</Notice
    >

    <!-- issue 287: purchases dated when the company couldn't deduct. -->
    <Notice v-if="ret?.vatInCost" level="note" data-test="vat-return-in-cost">{{
      t('vatReturn.vatInCost', { amount: amt(ret.vatInCost.vat) })
    }}</Notice>

    <!-- issue 116 (task vn12): where the VAT on revenue is worked out. -->
    <p
      v-if="
        hidden === 'micro' &&
        !notByDeduction &&
        (percentDays.length || notTheirs)
      "
    >
      <router-link
        :to="{ name: 'revenue-tax', query: { quarter: revenueQuarter } }"
        class="link"
        data-test="vat-return-revenue-tax"
        >{{ t('revenueTax.fromVat') }}</router-link
      >
    </p>

    <VatFiledSection
      v-if="filed"
      :page="filed"
      :owner="isOwnerSignIn()"
      :reload="reloadKeeping"
      :ask="asked"
      :stated="ret ? statedIn(ret) : undefined"
      @asked="askedNow"
    />
    <VatStatedSection
      v-if="ret && filed && !filed.overlaps && !filed.notAPeriod"
      :ret="ret"
      :page="filed"
      :owner="isOwnerSignIn()"
      :reload="reloadKeeping"
      :filled="filledLines"
      :to-lines="route.query.to === 'lines'"
      @filled="linkUsed"
    />
    <VatNumbersSection
      v-if="numbers"
      :owner="isOwnerSignIn()"
      :reload="reloadAll"
    />
    <FctContractorsSection
      v-if="ret && vatFctShown(ret)"
      ref="fctSection"
      :ret="ret"
      :year="parts.year"
      :period="period"
      :owner="isOwnerSignIn()"
      :reload="reloadKeeping"
    />
    <CarLimitSection
      v-if="cars"
      :page="cars"
      :period="period"
      :owner="isOwnerSignIn()"
      :reload="reloadKeeping"
    />

    <!-- Product/UX ga4 ask 1 S3-2: a period that lands on a refusal says
         so to a screen reader (the note isn't announced; StateBlock says
         only "Loaded"). Always there, empty with a return. -->
    <p role="status" class="sr-only" data-test="vat-return-said">
      {{ refusedWords }}
    </p>
    <StateBlock
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <MissingVndRates
        v-if="
          view.data.value &&
          'refused' in view.data.value &&
          refused === 'vatReturn.refused.missingRates'
        "
        :documents="view.data.value.documents"
        :count="view.data.value.count"
        :owner="isOwnerSignIn()"
        kind="vat-return"
        :period="period"
      />
      <Notice v-else-if="refused" level="note" data-test="vat-return-refused">{{
        refusedWords
      }}</Notice>
      <!-- After the sentence it goes with (Product/UX vn12-9 S4-1). -->
      <p v-if="hidden === 'micro' && notByDeduction" class="mt-2">
        <router-link
          :to="{ name: 'revenue-tax', query: { quarter: revenueQuarter } }"
          class="link"
          data-test="vat-return-revenue-tax"
          >{{ t('revenueTax.fromVat') }}</router-link
        >
      </p>
      <VatReturnSheet
        v-if="ret"
        :ret="ret"
        :to-pay="route.query.bills === 'pay'"
        @choose-contractor="(party) => fctSection?.focusParty(party)"
      />
    </StateBlock>

    <!-- issue 235 round 4: how often VAT is filed, under the return
         (Product/UX r4 A). -->
    <TaxFilingCard
      v-if="filing.data.value?.choice === 'vatFrequency'"
      :value="filing.data.value"
      :owner="isOwnerSignIn()"
      @saved="filing.load({ keep: true })"
    />
  </main>
</template>
