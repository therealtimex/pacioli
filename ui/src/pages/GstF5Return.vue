<script setup lang="ts">
/**
 * issue 120 SG7: Singapore's GST F5 return, a read-only preview from
 * `GET /api/view/gst-f5` (agent-tools get_gst_f5_return), laid out as
 * Product/UX's sketch (PRODUCTUX-sg7-sketch) and Vietnam's VAT return page
 * (pages/VatReturn.vue): the preview sentence always on top; the period in
 * the address (`?from=&to=`), one read when the page opens and one per
 * change; the return in GstF5Sheet; Print (the browser's, a print sheet
 * keeping only the return) and a plain CSV in IRAS's order.
 *
 * The period (the lead's decision (a)): the financial year's quarters, each
 * labelled by its dates, its months, or other dates (from and to). The
 * quarters follow the company's financial year start (the company view's
 * `fiscalYearStart`); there is no stored GST cycle. With no period in the
 * address, the last quarter that has ended. The page's title carries the
 * period's dates.
 *
 * Without a GST registration number the sheet says so in one sentence, and
 * there is nothing to print or download.
 *
 * Issue 120, InvoiceNow slice 1 (its screen): the view's `invoiceNow`, the
 * readiness for the same period, goes to the sheet with the return.
 *
 * Task ga9 (issue 169; Product/UX ga9 answer 1 §1–§3): on the Report
 * template. PageHeader: the title with the period's dates as its second
 * line (each date whole, a break only between them), Back to Reports, and
 * Print then Download CSV as its actions, only when a registered return is
 * there to give. The year, period and other dates stay one controls row
 * under it, then the preview, an attention Notice. The read in StateBlock:
 * loading, failed in words with Try again, ready with the sheet; the
 * return's two refusals (before 2024, not Singapore) its empty state, in
 * their own words, without Try again (the controls above are the way out
 * of the first). The sheet shows only the period the dates say: an answer
 * for another period is never drawn under them. TaxFilingCard stays out of
 * StateBlock: the saved GST period doesn't hang on the return's read.
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  reactive,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { dateRange, dateRangeDays, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { reportsBack } from '../lib/reportPage';
import { errorWords } from '../lib/pageState';
import { steady } from '../lib/period';
import { usePageTitle } from '../lib/usePageTitle';
import { pack } from '../locales';
import TaxFilingCard from '../components/TaxFilingCard.vue';
import {
  inForceAt,
  lastEndedPeriod,
  periodDays,
  type TaxFiling,
} from '../lib/taxFiling';
import {
  addMonths,
  boxLabel,
  dayBefore,
  financialYearOf,
  financialYears,
  fiscalMonths,
  fiscalQuarters,
  fiscalStartOf,
  GST_F5_KEPT_OPEN,
  gstF5Csv,
  gstF5FileName,
  gstF5Kept,
  gstF5PeriodOf,
  gstF5RefusalKey,
  INVOICENOW_GROUPS,
  lastEndedQuarter,
  monthLabel,
  periodKey,
  type GstF5InvoiceNow,
  type GstF5Period,
  type GstF5Return,
} from '../lib/gstF5';
import Button from '../components/ui/Button.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import CsvButton from '../components/CsvButton.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import GstF5Sheet from '../components/GstF5Sheet.vue';

const route = useRoute();
const router = useRouter();

/** The financial year's first day ("MM-DD"), the company's. */
const monthDay = computed(() =>
  fiscalStartOf(session.companyView?.fiscalYearStart)
);
/**
 * issue 235 round 4 (task vn12): the GST accounting period, as the owner
 * saved it (the card under the return). Read before the return, so the
 * page opens on the saved period's last ended one (Product/UX r4 S3-1).
 */
const filing = useLoad<TaxFiling>(async () => {
  const out = await api.view<{ taxFiling: TaxFiling }>(
    token(),
    'tax-filing',
    {}
  );
  return out.taxFiling;
});
const savedPeriod = computed<GstF5Period | null>(() => {
  const f = filing.data.value;
  const p = f ? lastEndedPeriod(f.stretches, today()) : null;
  return p ? periodDays(p) : null;
});
/** The saved stretch in force now is of six months: its periods offered. */
const savedHalves = computed(() => {
  const f = filing.data.value;
  if (!f) return false;
  const i = inForceAt(f.stretches, today().slice(0, 7));
  return i >= 0 && f.stretches[i].months === 6;
});
/** The address's period, else the saved period's, else the last quarter ended. */
const period = steady<GstF5Period>(
  () =>
    gstF5PeriodOf(route.query) ??
    savedPeriod.value ??
    lastEndedQuarter(today(), monthDay.value)
);
/** The title's second line: the period's one or two days, each kept whole. */
const shownDays = computed(() =>
  dateRangeDays(period.value.from, period.value.to)
);
usePageTitle(() =>
  t('gstF5.tabTitle', { from: period.value.from, to: period.value.to })
);

const year = computed(() => financialYearOf(period.value.from, monthDay.value));
const years = computed(() =>
  financialYears(today(), monthDay.value, period.value)
);
const quarters = computed(() => fiscalQuarters(year.value));
/** The year's two six-month periods, when that is what is saved. */
const halves = computed<GstF5Period[]>(() =>
  savedHalves.value
    ? [0, 1].map((k) => ({
        from: addMonths(year.value.from, 6 * k),
        to: k ? year.value.to : dayBefore(addMonths(year.value.from, 6)),
      }))
    : []
);
const months = computed(() => fiscalMonths(year.value));
const locale = computed(() => pack(session.lang).locale);

const OTHER = 'other';
/** "Other dates" chosen: the from and to fields show (the address waits). */
const otherChosen = ref(false);
const presetKey = computed(() => {
  const key = periodKey(period.value);
  return [...halves.value, ...quarters.value, ...months.value].some(
    (p) => periodKey(p) === key
  )
    ? key
    : null;
});
const choice = computed(() =>
  otherChosen.value || !presetKey.value ? OTHER : presetKey.value
);

function go(p: GstF5Period) {
  if (periodKey(p) === periodKey(period.value)) return;
  void router.replace({ query: { ...route.query, from: p.from, to: p.to } });
}
function setChoice(v: string) {
  if (v === OTHER) {
    otherChosen.value = true;
    return;
  }
  otherChosen.value = false;
  const [from, to] = v.split('..');
  go({ from, to });
}
/** Another financial year: the same quarter (or month) in it. */
function setYear(from: string) {
  const target = years.value.find((y) => y.from === from);
  if (!target) return;
  const key = periodKey(period.value);
  const q = quarters.value.findIndex((p) => periodKey(p) === key);
  const m = months.value.findIndex((p) => periodKey(p) === key);
  otherChosen.value = false;
  if (m >= 0) go(fiscalMonths(target)[m]);
  else go(fiscalQuarters(target)[Math.max(q, 0)]);
}

type Answer = { key: string } & (
  | { ret: GstF5Return; invoiceNow: GstF5InvoiceNow | null }
  | { refused: string }
);
const view = useLoad<Answer>(async () => {
  const key = periodKey(period.value);
  try {
    const out = await api.view<{
      gstF5Return: GstF5Return;
      invoiceNow?: GstF5InvoiceNow;
    }>(token(), 'gst-f5', {
      fromDate: period.value.from,
      toDate: period.value.to,
    });
    return {
      key,
      ret: out.gstF5Return,
      invoiceNow: out.invoiceNow ?? null,
    };
  } catch (err) {
    // The return's own refusals are said in words, not as an error.
    const refused = gstF5RefusalKey(err);
    if (refused) return { key, refused };
    throw err;
  }
});
/** The answer, when it is for the period the title's dates say. */
const answer = computed(() => {
  const a = view.data.value;
  return a && a.key === periodKey(period.value) ? a : null;
});
const ret = computed(() =>
  answer.value && 'ret' in answer.value ? answer.value.ret : null
);
const invoiceNow = computed(() =>
  answer.value && 'ret' in answer.value ? answer.value.invoiceNow : null
);
const refused = computed(() =>
  answer.value && 'refused' in answer.value ? answer.value.refused : null
);
/**
 * StateBlock's state: a refusal is empty (no Try again); a failed read is
 * an error; an answer for another period isn't ready.
 */
const pageState = computed<'loading' | 'empty' | 'error' | 'ready'>(() => {
  if (refused.value) return 'empty';
  if (ret.value) return 'ready';
  return view.error.value ? 'error' : 'loading';
});
/** Print and CSV: a return to give, which a company without a GST number has not. */
const printable = computed(() => !!ret.value && ret.value.registered);

function csv(): Promise<string | undefined> {
  const r = ret.value;
  if (!r) return Promise.resolve(undefined);
  return Promise.resolve(gstF5Csv(r, {
    incomplete: r.uncodedLines.length
      ? tn('gstF5.state.uncoded', r.uncodedLines.length)
      : null,
    box: t('gstF5.col.box'),
    label: t('gstF5.csv.label'),
    toEnter: t('gstF5.col.toEnter'),
    inBooks: t('gstF5.csv.inBooks'),
    notFromBooks: t('gstF5.notFromBooks'),
    labelOf: (b) => boxLabel(b, session.lang, t),
    // Box 8's direction, the sheet's words (Product/UX S4-5 on SG7).
    box8Direction: t(`gstF5.box8.${r.box8Direction}`),
    // Issue 120 SG9a part 2: Box 17's answer in its label (Product/UX S4-2).
    box17Answer: { yes: t('gstF5.box17.yes'), no: t('gstF5.box17.no') },
  }));
}
/** The browser's print, of the return only (GstF5Sheet's print sheet). */
const PRINTING = 'gst-f5-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);

/*
 * Issue 120 sweep-3a2 (Product/UX S4-2): Back from a document to the same
 * period goes back to the place once the view has loaded, with the groups
 * "Show all" opened still open (gstF5Kept), as the approvals list does
 * (window.history.state.forward tells Back from a fresh visit). A fresh
 * visit, or another period, starts at the top with them closed. Focus is
 * the app's: the heading, taken without scrolling (lib/focusHeading), as
 * on the approvals list's Back.
 */
const kept = gstF5Kept;
const open = reactive(kept.open);
provide(GST_F5_KEPT_OPEN, open);
const closeGroups = () => {
  for (const g of INVOICENOW_GROUPS) open[g] = false;
};
/** The period shown, kept while the page is: at unmount the route is the next page's. */
const pagePath = route.path;
let shownKey = periodKey(period.value);
watch(period, (p) => {
  if (route.path !== pagePath) return;
  shownKey = periodKey(p);
  closeGroups();
});
/**
 * The page has gone (the delta verifier's S4-D): a load that ends after it
 * neither scrolls nor listens.
 */
let gone = false;
function onScroll() {
  if (typeof window !== 'undefined') kept.y = window.scrollY ?? 0;
}
onMounted(async () => {
  const back =
    typeof window !== 'undefined' &&
    Boolean(
      (window.history?.state as { forward?: unknown } | null | undefined)
        ?.forward
    );
  const same = back && kept.key === shownKey;
  const y = same ? kept.y : 0;
  if (!same) closeGroups();
  kept.key = shownKey;
  kept.y = 0;
  // The saved period first, when the address names none: it says which
  // period to open on (a failed read opens on the last quarter ended).
  const before = periodKey(period.value);
  if (!gstF5PeriodOf(route.query)) await filing.load().catch(() => undefined);
  else void filing.load();
  if (gone) return;
  // A saved period that moved the period: the period's watch loads it.
  if (periodKey(period.value) === before) await view.load();
  if (gone) return;
  if (y) {
    await nextTick();
    if (typeof window !== 'undefined') window.scrollTo?.(0, y);
    kept.y = y;
  }
  if (typeof window !== 'undefined')
    window.addEventListener?.('scroll', onScroll, { passive: true });
});
onBeforeUnmount(() => {
  // Issue 120 sweep-3a2 (Product/UX S4-1): the place is the scroll
  // listener's last. By now the address is the next page's and the layout
  // may have changed (the browser clamping scrollY), so it isn't re-read.
  gone = true;
  kept.key = shownKey;
  if (typeof window !== 'undefined')
    window.removeEventListener?.('scroll', onScroll);
});
watch(period, () => void view.load());
</script>

<template>
  <main class="gst-f5-return p-3 sm:p-6 space-y-4" data-test="gst-f5-return">
    <PageHeader :back="reportsBack()">
      <template #title>
        <span class="block">{{ t('gstF5.title') }}</span>
        <!-- Product/UX ga9 answer 1 §2: each date whole; on a narrow phone
             the line breaks between them, never inside one. -->
        <span class="block text-base font-normal" data-test="gst-f5-dates"
          ><template v-for="(d, i) in shownDays" :key="i"
            ><template v-if="i">{{ ' ' }}</template
            ><span class="whitespace-nowrap"
              ><template v-if="i">–{{ ' ' }}</template
              >{{ d }}</span
            ></template
          ></span
        >
      </template>
      <!-- Product/UX ga9 answer 1 §1: Print, then Download CSV, only when
           a registered return is there to give. -->
      <template v-if="printable && ret" #actions>
        <Button
          variant="outline"
          size="sm"
          data-test="gst-f5-print"
          @click="print"
          >{{ t('gstF5.print') }}</Button
        >
        <CsvButton :fetch-csv="csv" :file-name="gstF5FileName(ret)" />
      </template>
    </PageHeader>
    <!-- Issue 361: changed outside Pacioli, dated by then. -->
    <BooksChangedNotice v-if="ret" :up-to="period.to" />

    <div class="flex flex-wrap items-end gap-4" data-test="gst-f5-controls">
      <div v-if="choice !== OTHER" class="space-y-1">
        <Label for="gst-f5-year">{{ t('gstF5.year') }}</Label>
        <Select
          id="gst-f5-year"
          :model-value="year.from"
          data-test="gst-f5-year"
          @update:model-value="setYear"
        >
          <option v-for="y in years" :key="y.from" :value="y.from">
            {{ dateRange(y.from, y.to) }}
          </option>
        </Select>
      </div>
      <div class="space-y-1">
        <Label for="gst-f5-period">{{ t('gstF5.period') }}</Label>
        <Select
          id="gst-f5-period"
          :model-value="choice"
          data-test="gst-f5-period"
          @update:model-value="setChoice"
        >
          <optgroup v-if="halves.length" :label="t('gstF5.halves')">
            <option
              v-for="h in halves"
              :key="periodKey(h)"
              :value="periodKey(h)"
            >
              {{ dateRange(h.from, h.to) }}
            </option>
          </optgroup>
          <optgroup :label="t('gstF5.quarters')">
            <option
              v-for="q in quarters"
              :key="periodKey(q)"
              :value="periodKey(q)"
            >
              {{ dateRange(q.from, q.to) }}
            </option>
          </optgroup>
          <optgroup :label="t('gstF5.months')">
            <option
              v-for="m in months"
              :key="periodKey(m)"
              :value="periodKey(m)"
            >
              {{ monthLabel(m.from, locale) }}
            </option>
          </optgroup>
          <option :value="OTHER">{{ t('gstF5.otherDates') }}</option>
        </Select>
      </div>
      <PeriodPicker
        v-if="choice === OTHER"
        :from="period.from"
        :to="period.to"
        id-base="gst-f5"
      />
    </div>
    <Notice level="attention" data-test="gst-f5-preview">{{
      t('gstF5.preview')
    }}</Notice>

    <StateBlock
      :state="pageState"
      :rows="6"
      :error="errorWords(view.error.value)"
      data-test="gst-f5-state"
      @retry="view.load"
    >
      <template #empty
        ><span v-if="refused" data-test="gst-f5-refused">{{
          t(refused)
        }}</span></template
      >
      <GstF5Sheet v-if="ret" :ret="ret" :invoice-now="invoiceNow" />
    </StateBlock>

    <!-- issue 235 round 4: the GST accounting period, under the return
         (Product/UX r4 A); task ga9: outside StateBlock, so a failed or
         refused read of the return never hides it. -->
    <TaxFilingCard
      v-if="filing.data.value?.choice === 'gstPeriod'"
      :value="filing.data.value"
      :owner="isOwnerSignIn()"
      @saved="filing.load({ keep: true })"
    />
  </main>
</template>
