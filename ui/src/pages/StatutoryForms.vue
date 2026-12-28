<script setup lang="ts">
/**
 * Statutory forms (#32, #27): the country's own report forms (Vietnam's
 * B01a-DNN and B02-DNN under Circular 133), as the view evaluates them.
 * Choose a form and its date or period; the lines in the form's own codes
 * and labels (local, with English under), each opening its `trace`: per
 * column, the accounts (and parties) and amounts, the formula, or the
 * statement figure it was built from. Then the coverage report. While the
 * mapping is a preview, a banner says it needs local review. Read-only.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): the Report template
 * (docs/design.md, Page templates). PageHeader (back to Reports; the books
 * link as its intro; CSV and Save as PDF), the form chosen as the page's
 * own row (its subject, never in a bar), then the statement's bar: the
 * period, or As at (on change, as the balance sheet's: lead's OK, Q5). The
 * list and the form each in StateBlock; the form's preview an attention
 * said first above it; what explains it notes; its warnings attentions.
 *
 * Task gp2 (issue 155): no CSV or Save as PDF while the list is in error,
 * as with no form chosen: there's no form on screen then (Product/UX vp1
 * S4-2). A form with four figure columns (V05, V10, V11, V13) is cards up
 * to 767 px (`tbl-cards-md`), so it doesn't scroll inside its box at
 * 640 px in Vietnamese (Product/UX vp1 S4-3); its box hugs from 768.
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { RouteLocationRaw } from 'vue-router';
import {
  coverageCount,
  formDates,
  formParams,
  formTieProblems,
  formTypeOf,
  INTERIM_READING_KEYS,
  interimPeriodIn,
  isOtherTypeForm,
  tieLines,
  formChoices,
  hasTrace,
  linesInOrder,
  sectionLine,
  termParts,
  traceFor,
  type FormLine,
  type FormSummary,
  type InterimPeriodChoice,
  type StatutoryForm,
} from '../lib/reports';
import { csvFileName } from '../lib/statements';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import {
  GSTR1_ID,
  gstIssueKeys,
  isGstForm,
  isIndia,
} from '../lib/gst';
import { amt, day, isIsoDate, num, today } from '../lib/format';
import {
  gapOf,
  openingDay,
  preselectYear,
  VND_FORMS,
} from '../lib/vndStatements';
import type { Span, StatementRatesView } from '../lib/vndStatements';
import { earlierTypeIn, typesFor } from '../lib/typeHistory';
import { isVietnam } from '../lib/vatReturn';
import { ApiError } from '../lib/api';
import {
  hiddenChartTypeOf,
  PRIVATE_FOUNDATION,
  typeWords,
} from '../lib/organizationType';
import {
  microBooksLines,
  microNeedsGroup,
  type MicroBooksToday,
} from '../lib/accountingBooks';
import { api, handleError, token } from '../lib/useApi';
import { downloadBytes } from '../lib/download';
import { fontMissing } from '../lib/print';
import { useLoad } from '../lib/useLoad';
import { useLookAgain } from '../lib/lookAgain';
import { usePeriod } from '../lib/period';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import { focusAfterIfStill } from '../lib/focusHeading';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import CooperativeStatementNote from '../components/CooperativeStatementNote.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatementBar from '../components/StatementBar.vue';
import CsvButton from '../components/CsvButton.vue';
import FormTieAlert from '../components/FormTieAlert.vue';
import LoanInterestAccounts from '../components/LoanInterestAccounts.vue';
import Gstr1Tables from '../components/Gstr1Tables.vue';
import WholeText from '../components/WholeText.vue';
import VndStatementRates from '../components/VndStatementRates.vue';

const route = useRoute();
const router = useRouter();
const INDENT = ['pl-0', 'pl-0', 'pl-4', 'pl-8', 'pl-12'];
const period = usePeriod();

/**
 * ui r149 (112b follow-up 8): the forms that apply on the period's last
 * day (asOf), with the organization type in force then: a company that
 * changed type reads each year by the type it had. Read again when the
 * period's end moves.
 */
const listType = ref<string | null | undefined>(undefined);
const listAnswer = ref<object | null>(null);
const list = useLoad(async () => {
  const out = (
    await api.view<{
      statutoryForms: {
        count: number;
        forms: FormSummary[];
        organizationType?: string | null;
      };
    }>(token(), 'statutory-forms', { asOf: period.value.to })
  ).statutoryForms;
  listType.value =
    out.organizationType === undefined ? undefined : out.organizationType;
  listAnswer.value = out;
  return out.forms;
});
/** The type in force on the period's last day, else today's. */
const dayType = computed(() =>
  listType.value !== undefined
    ? listType.value
    : session.companyView?.organizationType ?? null
);
/**
 * ui r181 (issue 105; Product/UX 105-1 S3): on a year the company is a
 * private foundation, the Form 990 lines say they are kept for reference
 * (it files Form 990-PF), with what isn't covered.
 */
const foundationYear = computed(() => dayType.value === PRIVATE_FOUNDATION);
/**
 * r40 (#24): the GST forms only for an India company (hidden elsewhere);
 * for one, GSTR-1 too, which is a view of its own (Gstr1Tables), not a
 * form the engine evaluates.
 */
const india = computed(() => isIndia(session.companyView?.country));
const vietnam = computed(() => isVietnam(session.companyView?.country));
const GSTR1: FormSummary = {
  id: GSTR1_ID,
  country: 'India',
  name: { local: 'GSTR-1', en: 'GSTR-1: details of outward supplies' },
  basis: 'CGST Rules, rule 59',
  kind: 'period',
  columns: [],
  status: 'preview',
  statusNote: null,
  applies: true,
};
/**
 * ui r146 (issue 110-5): another organization type's forms aren't offered:
 * a Circular 133 company never sees Circular 99's B01-DN, B02-DN and
 * B03-DN, and a Circular 99 company never sees Circular 133's.
 */
const forms = computed<FormSummary[]>(() => {
  const country = session.companyView?.country;
  const all = (list.data.value ?? []).filter(
    (f) =>
      (india.value || !isGstForm(f.id)) &&
      !isOtherTypeForm(f, country) &&
      // Task u126 (issue 126): only the company's own country's forms
      // (another country's were all listed, each "not for this company").
      (!country || f.country === country)
  );
  return india.value ? [...all, GSTR1] : all;
});
/**
 * Task u126 (issue 126): no form here applies to this company (a country
 * with no forms, a US company not on the nonprofit pack): a plain empty
 * state, not a list of forms it can't open. A hidden-chart type has its
 * own words (the books), and another type's form its own line.
 */
const noForms = computed(
  () =>
    !!list.data.value &&
    !hidden.value &&
    !otherType.value &&
    !forms.value.some((f) => f.applies)
);
/** The address names another type's form: said in words, not read. */
const otherType = computed<FormSummary | null>(() => {
  const id = String(route.query.form ?? '');
  const f = (list.data.value ?? []).find((x) => x.id === id);
  return f && isOtherTypeForm(f, session.companyView?.country) ? f : null;
});
/**
 * Task 112b (the lead's decisions, 12-09): a type that keeps TT133's chart
 * hidden (a household business, a micro-enterprise) has no Vietnamese
 * form of its own here (Circular 133's are not its; Circular 99's are a
 * tt99 company's), so the page says where its books are instead of
 * offering a form.
 */
const hidden = computed(() => hiddenChartTypeOf(dayType.value));
/**
 * tools r144 (issue 116, Product/UX): a micro-enterprise's books today, from the
 * books list (`micro`), so the notice names them, or says why none is kept,
 * and links to the books only when there are some.
 */
const microToday = useLoad(async () =>
  hidden.value === 'micro'
    ? (
        await api.view<{ accountingBooks?: { micro?: MicroBooksToday } }>(
          token(),
          'accounting-books',
          { asOf: period.value.to }
        )
      ).accountingBooks?.micro ?? null
    : null
);
/**
 * Product/UX r149 S2-2: a Circular 58 statement (B01-DNSN, B02-DNSN) over
 * a period in a fiscal year still on Circular 132 (the books list's regime
 * on the period's last day): shown, never printed, as the books are (the
 * server's TT132_YEAR_NOT_PRINTED; this page doesn't wait for a refusal).
 */
const tt132Form = computed(
  () =>
    !!chosen.value &&
    formTypeOf(chosen.value) === 'micro' &&
    // ui r152 (milestone v0.4.10 S3-1): any day of the period in a Circular
    // 132 year, as the server reads it (the form's `regime`), not only the
    // last day's: a period across 2026-07-01 is refused too.
    ((hidden.value === 'micro' && microToday.data.value?.regime === 'TT132') ||
      !!form.data.value?.regime?.tt132?.length)
);
/**
 * ui r152: a Circular 58 form's CSV and PDF wait for its figures (they say
 * whether a Circular 132 year is in the period); never offered before.
 */
const printWaits = computed(
  () =>
    !!chosen.value && formTypeOf(chosen.value) === 'micro' && !form.data.value
);
/**
 * Product/UX r149 recheck S3 2: a household business that was a type with
 * Circular 133's statements earlier in the period (the type history,
 * lib/typeHistory): one line saying until when, with a link that reads a
 * period ending that day (the forms that applied then).
 */
const earlierType = computed(() => {
  if (hidden.value !== 'household') return null;
  const p = period.value;
  const s = earlierTypeIn(typesFor(session.company?.id), p, 'dnnForms');
  if (!s) return null;
  return {
    to: s.to,
    // The period's own start: only its end moves (a statement's year
    // starts on the fiscal year's first day, not the books' first entry).
    from: p.from,
    type: typeWords(s.organizationType, t),
  };
});
const microLines = computed(() =>
  microToday.data.value ? microBooksLines(microToday.data.value, t, session.lang, today()) : []
);
/** Why a form is another type's, in words; '' for a form of no type. */
function otherTypeText(f: FormSummary): string {
  const type = formTypeOf(f);
  if (!type) return '';
  const own = dayType.value;
  // A hidden-chart type opening Circular 133's form: its own words.
  if (own && own === hidden.value && type === 'tt133')
    return t(`forms.otherType.${own}`, { form: f.name.local });
  // ui r149: a micro-enterprise's DNSN statement, on another type.
  return t(type === 'micro' ? 'forms.otherType.tt58' : `forms.otherType.${type}`, {
    form: f.name.local,
    type: own ? typeWords(own, t) : t('forms.otherType.noType'),
  });
}
/**
 * The server's refusal of the form, its CSV or its PDF, in the reader's
 * words by its code (ui r152, milestone v0.4.10 S3-1: never the server's
 * English): another type's form (a list read before the type changed), a
 * Circular 132 year, a character no font shows; any other business rule
 * or validation refusal says so with its code. null for anything else
 * (sign-in, network): handleError's.
 */
function refusedForType(err: unknown, f: FormSummary): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as { reason?: unknown };
  if (d.reason === 'FORM_NOT_FOR_ORGANIZATION_TYPE')
    return otherTypeText(f) || t('forms.refused', { code: String(d.reason) });
  if (d.reason === 'TT132_YEAR_NOT_PRINTED') return t('forms.tt132NotPrinted');
  const font = fontMissing(err);
  if (font) return t('print.fontMissing', font);
  if (err.code === 'BUSINESS_RULE_VIOLATION' || err.code === 'VALIDATION_ERROR')
    return t('forms.refused', {
      code: typeof d.reason === 'string' ? d.reason : err.code,
    });
  return null;
}
/**
 * ui r149 (issue 116): a DNSN statement's filing, in the page's words:
 * groups 2 and 4 submit it within 90 days of the year's end (Circular 58
 * Art. 10(1)(a)); groups 1 and 3 don't (Art. 10(1)(b)); no group: unknown.
 */
function filingWords(f: NonNullable<StatutoryForm['filing']>): string {
  // Product/UX r149 S2-1: no group set: not known (the server says
  // required false then too, which isn't "the group doesn't submit").
  if (f.group === null || f.group === undefined) return t('forms.filing.unknown');
  if (f.required === true && f.due)
    return t('forms.filing.due', { date: f.due });
  if (f.required === false)
    return t('forms.filing.none', { group: String(f.group ?? '') });
  return t('forms.filing.unknown');
}
const isGstr1 = computed(() => chosen.value?.id === GSTR1_ID);
/** The form's own language for its local name (India's are English). */
const localLang = computed(() =>
  form.data.value?.form.country === 'Vietnam' ? 'vi' : 'en'
);
/** GSTR-3B's warnings (and any form's), in words where known. */
const warningText = (w: {
  code: string;
  message: string;
  fullForm?: string;
  bill?: boolean;
  wasLower?: boolean;
}) => {
  // Task vn10 (issues 108 and 110): B03's entries its cash lines can't place.
  const cash = /^CASH_LINES_(\w+)$/.exec(w.code);
  // A condensed form has none of the lines its notices name.
  if (cash)
    return [
      t(`forms.cashLines.${cash[1]}`),
      ...(w.fullForm
        ? [t('forms.cashLines.fullForm', { form: w.fullForm })]
        : []),
    ].join(' ');
  return (
    gstIssueKeys(w)
      .map((k) => t(k))
      .join(' ') || w.message
  );
};
/** The page of a document a warning names. */
const documentOf = (e: { referenceType: string; referenceName: string }) => ({
  name: 'document',
  params: { schemaName: e.referenceType, name: e.referenceName },
});
const chosen = computed<FormSummary | null>(() => {
  const all = forms.value;
  const id = String(route.query.form ?? '');
  // Task u126: nothing for this company: no form chosen, none read.
  if (otherType.value || noForms.value) return null;
  return all.find((f) => f.id === id) ?? all.find((f) => f.applies) ?? null;
});

/* ---- issue 111 C2 (task vn11; Product/UX 18): statements in VND ---- */

/**
 * Offered to a Vietnamese company on Circular 99 keeping its books in
 * another currency, on B01-DN, B02-DN and B03-DN.
 */
const vndOffered = computed(
  () =>
    vietnam.value &&
    dayType.value === 'tt99' &&
    !!session.company?.currency &&
    session.company.currency !== 'VND'
);
const vndForm = computed(
  () =>
    !!chosen.value &&
    (VND_FORMS as readonly string[]).includes(chosen.value.id)
);
/** Q1: in the address; kept across the three, hidden (not cleared) on others. */
const inVnd = computed(
  () => vndOffered.value && vndForm.value && route.query.currency === 'VND'
);
const yearAsked = computed(() =>
  typeof route.query.year === 'string' && isIsoDate(route.query.year)
    ? route.query.year
    : null
);
const vndRates = useLoad(async () => {
  if (!inVnd.value) return null;
  return (
    await api.view<{ vndStatementRates: StatementRatesView }>(
      token(),
      'vnd-statement-rates',
      { fiscalYear: yearAsked.value ?? period.value.to }
    )
  ).vndStatementRates;
});
/**
 * S2-1: whole fiscal years that have ended: the one asked for, else the
 * one holding the bar's end, else the latest.
 */
const vndYear = computed<Span | null>(() => {
  const v = vndRates.data.value;
  if (!v) return null;
  return (
    v.years.find((y) => y.fromDate === yearAsked.value) ??
    preselectYear(v.years, yearAsked.value ?? period.value.to)
  );
});
/** What was read is the year shown's. */
const vndReady = computed(
  () =>
    !!vndYear.value &&
    vndRates.data.value?.fiscalYear.fromDate === vndYear.value.fromDate
);
const vndComplete = computed(
  () => vndReady.value && !!vndRates.data.value?.complete
);
const vndChanging = ref(false);
const vndAsking = computed(
  () => inVnd.value && vndReady.value && (!vndComplete.value || vndChanging.value)
);
function setCurrency(vnd: boolean) {
  if (vnd === inVnd.value) return;
  const q = { ...route.query };
  if (vnd) q.currency = 'VND';
  else {
    delete q.currency;
    delete q.year;
    // S2-1: back in the books' currency, the bar shows the year's dates.
    const y = vndReady.value ? vndYear.value : null;
    if (y) {
      q.to = y.toDate;
      if (chosen.value && formDates(chosen.value) === 'period')
        q.from = y.fromDate;
    }
  }
  vndChanging.value = false;
  void router.replace({ query: q });
}
function setYear(fromDate: string) {
  vndChanging.value = false;
  return router.replace({ query: { ...route.query, year: fromDate } });
}
/**
 * Sweep 12-19 item 30 (Product/UX 20 S4): the rates' chain-stops line opens
 * the year it names, by the page's own year choice (same form, still in
 * VND), and the year control takes focus.
 */
async function openVndYear(fromDate: string) {
  await setYear(fromDate);
  await nextTick();
  document.getElementById('form-vnd-year')?.focus();
}
// The year shown isn't the one read (none asked, or not ended): ask for it.
watch(
  () => vndRates.data.value,
  (v) => {
    const y = vndYear.value;
    if (v && y && v.fiscalYear.fromDate !== y.fromDate)
      void router.replace({ query: { ...route.query, year: y.fromDate } });
  }
);
watch(
  () => `${inVnd.value ? 1 : 0} ${yearAsked.value ?? ''} ${period.value.to}`,
  () => {
    if (inVnd.value) void vndRates.load({ keep: true });
  }
);

/** S3-4: what is typed, per year, kept while the page is open. */
const vndTyped = reactive<Record<string, Record<string, string>>>({});
function vndType(key: string, text: string) {
  const y = vndYear.value;
  if (y) (vndTyped[y.fromDate] ??= {})[key] = text;
}
const vndUnsaved = computed(
  () => Object.values(vndTyped).flatMap((o) => Object.keys(o)).length
);
const vndNotice = ref('');
const vndSection = ref<{ focusFirst: () => void } | null>(null);
async function vndFocus(id: string) {
  await nextTick();
  if (typeof document !== 'undefined') document.getElementById(id)?.focus();
}
async function vndSaved(actionId: string | null) {
  const y = vndYear.value;
  if (y) delete vndTyped[y.fromDate];
  vndChanging.value = false;
  vndNotice.value = t('forms.vnd.saved', { id: actionId ?? '' });
  const wasComplete = vndComplete.value;
  await vndRates.load({ keep: true });
  // S3-3: the rates line above the form, once it is read again, or what is
  // still asked. Completing the year reads the form (the watch below);
  // a change to a complete year reads it here.
  if (vndComplete.value) {
    vndFocusLine = true;
    if (wasComplete) await form.load({ keep: true });
  } else await vndFocus('vnd-saved-notice');
}
let vndFocusLine = false;
async function vndChange() {
  vndNotice.value = '';
  vndChanging.value = true;
  await nextTick();
  vndSection.value?.focusFirst();
}
async function vndCancel() {
  const y = vndYear.value;
  if (y) delete vndTyped[y.fromDate];
  vndChanging.value = false;
  await vndFocus('vnd-change');
}

/* Leaving with rates typed and not saved: the rates page's guard. */
const vndLeaving = ref<RouteLocationRaw | null>(null);
let vndLeaveAnyway = false;
const stopVndGuard = router.beforeEach((to, from) => {
  if (!session.token) return true;
  if (to.path === from.path || !vndUnsaved.value || vndLeaveAnyway)
    return true;
  vndLeaving.value = to.fullPath;
  return false;
});
function vndLeave() {
  const to = vndLeaving.value;
  vndLeaveAnyway = true;
  vndLeaving.value = null;
  if (to) void router.push(to);
}
function vndBeforeUnload(e: BeforeUnloadEvent) {
  if (vndUnsaved.value) e.preventDefault();
}
// Signed out, or the sign-in expired: nothing typed stays.
watch(
  () => session.token,
  (signedIn) => {
    if (signedIn) return;
    for (const k of Object.keys(vndTyped)) delete vndTyped[k];
    vndLeaving.value = null;
  }
);
onMounted(() => {
  if (typeof window !== 'undefined' && window.addEventListener)
    window.addEventListener('beforeunload', vndBeforeUnload);
});
onBeforeUnmount(() => {
  stopVndGuard();
  if (typeof window !== 'undefined' && window.removeEventListener)
    window.removeEventListener('beforeunload', vndBeforeUnload);
});

interface VndTranslation {
  from: string;
  input: {
    closingRate?: string;
    openingRate?: string;
    averageRate?: string;
    comparativeAverageRate?: string;
    spotRates?: { date: string; rate: string }[];
    equityAtStart?: { account: string; amount: string }[];
  };
  saved?: {
    savedOn: string | null;
    replacedOn: string | null;
    used: {
      key?: string;
      value?: string;
      fromYearBefore?: true;
      fromStatement?: Span;
      workedOut?: string;
    }[];
  };
}
/** Issue 111 C3: equity at the start worked out from a statement, said so. */
const lineFromStatement = (used: { fromStatement?: Span }[]) => {
  const st = used.find((u) => u.fromStatement)?.fromStatement;
  return st
    ? ` ${t('forms.vnd.line.fromStatement', {
        start: day(st.fromDate),
        end: day(st.toDate),
      })}`
    : '';
};
/** S3-6: the header and the rates line in the page's words, from the rates. */
const vndLine = computed(() => {
  const tr = (form.data.value as { translation?: VndTranslation } | null)
    ?.translation;
  const y = vndYear.value;
  if (!inVnd.value || !tr || !y) return null;
  const i = tr.input;
  const lines: string[] = [];
  if (i.closingRate)
    lines.push(
      t('forms.vnd.line.closingRate', {
        rate: num(i.closingRate),
        date: day(y.toDate),
      })
    );
  if (i.averageRate)
    lines.push(t('forms.vnd.line.averageRate', { rate: num(i.averageRate) }));
  if (i.openingRate)
    lines.push(
      t('forms.vnd.line.openingRate', {
        rate: num(i.openingRate),
        date: day(openingDay(y.fromDate)),
      })
    );
  if (i.comparativeAverageRate)
    lines.push(
      t('forms.vnd.line.comparativeAverageRate', {
        rate: num(i.comparativeAverageRate),
      })
    );
  if (i.spotRates?.length)
    lines.push(
      t('forms.vnd.line.spotRates', {
        list: i.spotRates
          .map((x) => `${day(x.date)}: ${num(x.rate)}`)
          .join('; '),
      })
    );
  if (i.equityAtStart?.length)
    lines.push(
      t('forms.vnd.line.equityAtStart', {
        date: day(y.fromDate),
        list: i.equityAtStart
          .map((x) => `${x.account}: ${amt(x.amount, 'VND')}`)
          .join('; '),
      })
    );
  const saved = tr.saved;
  // Issue 111 C3 (LEAD-OK-C3): a saved figure that differs from last
  // year's end, said beside the rates; nothing is refused.
  // Product/UX 20 S3-3: the figure in use, last year's, and the gap.
  for (const u of saved?.used ?? [])
    if (u.workedOut) {
      const g = gapOf(u.value ?? '0', u.workedOut);
      lines.push(
        t(
          g.above
            ? 'forms.vnd.line.workedOutAbove'
            : 'forms.vnd.line.workedOutBelow',
          {
            account: u.key ?? '',
            used: amt(u.value ?? '0', 'VND'),
            worked: amt(u.workedOut, 'VND'),
            gap: amt(g.gap, 'VND'),
          }
        )
      );
    }
  return {
    header: t('forms.vnd.header', { from: tr.from }),
    lines,
    saved: saved?.savedOn
      ? t(
          saved.replacedOn
            ? 'forms.vnd.line.savedReplacing'
            : 'forms.vnd.line.saved',
          { date: day(saved.savedOn), earlier: day(saved.replacedOn) }
        ) +
        (saved.used.some((u) => u.fromYearBefore)
          ? ` ${t('forms.vnd.line.yearBefore')}`
          : '') +
        lineFromStatement(saved.used)
      : '',
  };
});

const SAVED_RATES = JSON.stringify({ saved: true });
/** The dates read: the year shown in VND, else the bar's. */
const readDates = () => {
  const y = inVnd.value && vndReady.value ? vndYear.value : null;
  return y
    ? { from: y.fromDate, to: y.toDate, translation: SAVED_RATES }
    : { from: period.value.from, to: period.value.to };
};
const params = (format?: string) => {
  const f = chosen.value!;
  const d = readDates();
  return {
    form: f.id,
    ...formParams(formDates(f), d.from, d.to),
    format,
    ...(d.translation ? { translation: d.translation } : {}),
  };
};
/**
 * core2 r135 (issue 110): an interim statement and the page's period: one
 * of its quarters or the first half, else null (the form isn't read; the
 * page offers the periods instead).
 */
const interimChoice = computed(() =>
  chosen.value?.interim
    ? interimPeriodIn(chosen.value, period.value.from, period.value.to)
    : null
);
const interimOff = computed(
  () => !!chosen.value?.interim && !interimChoice.value
);
/** A period's name in the page's language (the form's own in Vietnamese). */
const interimName = (p: Pick<InterimPeriodChoice, 'key' | 'name'>) =>
  session.lang === 'vi' ? p.name.local : t(`forms.interim.period.${p.key}`);
/**
 * core2 r136 (Product/UX r135 S3): the period chosen keeps focus on its
 * button once the page has read it (a screen reader keeps its place and
 * hears the pressed state). Kept until the button is there, pressed, and
 * nothing is loading: a list or form read on the way re-renders it.
 */
let interimFocus: InterimPeriodChoice['key'] | null = null;
/**
 * core2 r136 (Product/UX r135 S4): the period mid-sentence ("for the first
 * half", "za II kwartał"), and the form by its code outside Vietnamese.
 */
const interimInSentence = (p: Pick<InterimPeriodChoice, 'key'>) =>
  t(`forms.interim.periodIn.${p.key}`);
const interimFormName = (f: FormSummary) =>
  session.lang === 'vi' ? f.name.local : f.id.replace(/^VN-/, '');
/**
 * core2 r136b (Product/UX r136 S4-2): the full and the condensed set differ
 * only by "(Dạng đầy đủ)" / "(Dạng tóm lược)" in the name: the reader's
 * words too, outside Vietnamese.
 */
const interimSetWords = (f: FormSummary) =>
  f.interimSet && session.lang !== 'vi'
    ? ` (${t(`forms.interim.set.${f.interimSet}`)})`
    : '';
const choices = computed(() => formChoices(forms.value));
/** One form in the list: its name, and whether it is this company's. */
const choiceWords = (f: FormSummary, name: string) =>
  `${name}${interimSetWords(f)}${
    f.applies ? '' : ` (${t('forms.notApplies')})`
  }`;
function chooseInterim(p: InterimPeriodChoice) {
  // The period shown already: nothing is read, focus stays where it is.
  if (interimChoice.value?.key === p.key) return;
  interimFocus = p.key;
  void router.replace({
    query: { ...route.query, from: p.fromDate, to: p.toDate },
  });
}
/**
 * A reading where the circular is unclear, in the page's language: its
 * words from the server in Vietnamese and English, the page's own for the
 * other languages (by the question; the id is never shown).
 */
// core2 r137: the keys live in lib/reports.ts, with every reading's.
const READING_KEYS = INTERIM_READING_KEYS;
const readingText = (r: { question: string; words: { local: string; en: string } }) =>
  session.lang === 'vi'
    ? r.words.local
    : session.lang === 'en' || !READING_KEYS[r.question]
    ? r.words.en
    : t(`forms.interim.reading.${READING_KEYS[r.question]}`);
const form = useLoad(readForm, undefined, { figures: true });
async function readForm() {
  const f = chosen.value;
  if (!f || f.id === GSTR1_ID) return null;
  if (interimOff.value) return null;
  if (inVnd.value && !vndComplete.value) return null;
  try {
    return (
      await api.view<{ statutoryForm: StatutoryForm }>(
        token(),
        'statutory-form',
        params()
      )
    ).statutoryForm;
  } catch (err) {
    const words = refusedForType(err, f);
    if (words) throw new Error(words);
    throw err;
  }
}
// Issue 284: something can be posted while the form is open. The figures only:
// what is typed or ticked on the page is its own, and stays.
useLookAgain(
  () => form.data.value,
  () => Boolean(form.data.value),
  form.again
);
async function csv() {
  const f = chosen.value!;
  try {
    return (
      await api.view<{ statutoryForm: StatutoryForm }>(
        token(),
        'statutory-form',
        params('csv')
      )
    ).statutoryForm.csv;
  } catch (err) {
    const words = refusedForType(err, f);
    if (words) throw new Error(words);
    throw err;
  }
}

/** Issue 269: the open form's answer, else the list's, when it says it. */
const coopNote = computed(() => {
  const a = form.data.value ?? listAnswer.value;
  return a && 'cooperativeNote' in a ? a : null;
});
/**
 * ui r142 (core2 r120, issue 108): the form as a PDF, for an approver (the
 * owner or a named approver; the server refuses a viewer, so a viewer
 * isn't offered it).
 */
const canPdf = computed(() => session.role === 'approver');
const pdfBusy = ref(false);
const pdfError = ref('');
/**
 * tools r144 (the bookkeeper's v0.4.8 check): one name for the form's CSV
 * and PDF, as the server's (exportFileName) and the books page's:
 * "VN-F01-DNN_2026-01-01_2026-12-31.csv" and the same with ".pdf".
 */
function formFileName(ext: 'csv' | 'pdf'): string {
  const f = chosen.value;
  if (!f) return `form.${ext}`;
  const d = readDates();
  // S3-8: VND in the name, so a download in each currency keeps its own.
  return csvFileName(
    f.id,
    formDates(f) === 'period' ? d.from : null,
    d.to
  ).replace(/\.csv$/, `${d.translation ? '_VND' : ''}.${ext}`);
}
/** ui r153 (Product/UX r152 S4-1): one refusal shown, the latest try's. */
const csvButton = ref<{ clearError: () => void } | null>(null);
async function savePdf() {
  if (!chosen.value) return;
  pdfBusy.value = true;
  pdfError.value = '';
  csvButton.value?.clearError();
  try {
    const f = chosen.value;
    const d = readDates();
    const p = await api.formPdf(token(), {
      form: f.id,
      ...formParams(formDates(f), d.from, d.to),
      ...(d.translation ? { translation: d.translation } : {}),
    });
    downloadBytes(p.bytes, formFileName('pdf'));
  } catch (err) {
    pdfError.value =
      (chosen.value && refusedForType(err, chosen.value)) ||
      handleError(err);
  } finally {
    pdfBusy.value = false;
  }
}

function setForm(id: string) {
  void router.replace({ query: { ...route.query, form: id } });
}
/** StatementBar's As at: a whole date, into the address (it reads). */
function setBar(key: string, v: string) {
  if (key === 'date' && v && v !== period.value.to)
    void router.replace({ query: { ...route.query, to: v } });
}
/**
 * The list's block: nothing for this company is its empty state. A re-read
 * keeps the list (a new date), so a failed one is its error, not the old
 * list without a word.
 */
const listBlock = computed(() =>
  reportState(
    {
      data: list.error.value ? null : list.data.value,
      error: list.error.value,
    },
    noForms.value
  )
);
/** The form's block: only for a form read here (not GSTR-1, not a period to choose). */
const formAsked = computed(
  () =>
    !!chosen.value &&
    !isGstr1.value &&
    !interimOff.value &&
    (!inVnd.value || vndComplete.value)
);
const formBlock = computed(() =>
  reportState({ data: form.data.value, error: form.error.value })
);

const open = ref(new Set<string>());
function toggle(code: string) {
  const next = new Set(open.value);
  if (next.has(code)) next.delete(code);
  else next.add(code);
  open.value = next;
}
const columnText = (c: StatutoryForm['columns'][number]) =>
  c.date
    ? day(c.date)
    : c.fromDate && c.toDate
    ? `${day(c.fromDate)} – ${day(c.toDate)}`
    : '';
const termText = (term: Parameters<typeof termParts>[0]) =>
  termParts(term)
    .map((p) => t(p.key, p.params))
    .join(' · ');
/** The form's own check (B01a: 200 = 500), where it fails. */
const ties = computed(() =>
  form.data.value ? formTieProblems(form.data.value) : []
);
const tieText = computed(() =>
  tieLines(ties.value, {
    t,
    amt,
    columnLabel: (k) => columnLabel(k),
    lineLabel: (code) => lineLabel(code),
  })
);
/**
 * ui r143 (Product/UX S3-1): all columns of one period (F01-DNN's six):
 * the period is the page's From and To, so not under every heading (eight
 * lines tall at 1280 in English).
 */
const sharedPeriod = computed(
  () => new Set((form.data.value?.columns ?? []).map(columnText)).size <= 1
);
/**
 * A column in a tie line: its local label, in English too outside
 * Vietnamese (S4-4), and its dates only when the columns' differ.
 */
const columnLabel = (key: string) => {
  const c = form.data.value?.columns.find((x) => x.key === key);
  if (!c) return key;
  const more = [
    session.lang !== 'vi' && c.label.en !== c.label.local ? c.label.en : '',
    sharedPeriod.value ? '' : columnText(c),
  ].filter(Boolean);
  return more.length ? `${c.label.local} (${more.join(', ')})` : c.label.local;
};
/** A line by its code and name: "TC (Total)", "TC (Tổng cộng)". */
const lineLabel = (code: string) => {
  const l = form.data.value?.lines.find((x) => x.code === code);
  const name = l ? (session.lang === 'vi' ? l.label.local : l.label.en) : '';
  return name ? `${code} (${name})` : code;
};
/**
 * Task vn10 (the lead, 12-17): what a note leaves out while no check of its
 * own fails (V.8 has none; none of V.2's reads 121), said before the form.
 */
const missingText = computed(() =>
  /^VN-B09-/.test(form.data.value?.form.id ?? '')
    ? (form.data.value?.leftOut ?? []).map(
        (a) => `${a.account} · ${columnLabel(a.column)}: ${amt(a.balance)}`
      )
    : []
);
/** Scroll to and focus the figures left out (or the coverage report). */
function showLeftOut() {
  const el =
    document.getElementById('form-left-out') ??
    document.getElementById('form-coverage');
  el?.scrollIntoView({ block: 'start' });
  el?.focus();
}
/**
 * A line's cell, as the CSV and PDF print it (agent-tools/forms/cells.ts):
 * ui r149 (bookkeeper's v0.4.9 check, item 2): a line with no source says
 * who fills it in its first column, in words (B09's narrative rows), not
 * 0; a column outside the line's own is blank.
 */
/** The server's fill words the page has its own words for (Polish). */
const FILL_KEYS: Record<string, string> = {
  'The accountant writes this note.': 'forms.fill.writes',
  'The accountant prepares this table; Pacioli does not fill it yet.':
    'forms.fill.prepares',
  'The accountant fills this in; Pacioli keeps no due dates, so the amount is in the short-term part.':
    'forms.fill.term',
  'The accountant fills this in; Pacioli does not tell overdue or doubtful debts here.':
    'forms.fill.overdue',
  'The accountant fills this in; Pacioli does not separate deposits of up to 3 months.':
    'forms.fill.deposits',
  'The accountant fills in the detail; the chart has no account of its own for it, so it is in the total.':
    'forms.fill.noAccount',
  'The accountant fills this in from the loan records; interest is inside account 635.':
    'forms.fill.interest',
  'The accountant fills in the detail; Pacioli gives the total.':
    'forms.fill.detail',
  'The accountant fills this in; the sale of investment property is inside accounts 511 and 632.':
    'forms.fill.property',
  'The accountant fills this in; a tax the State owes shows as a negative in part a).':
    'forms.fill.taxOwed',
  'The accountant fills this in; Pacioli knows only the related parties marked for tax, and does not read them here.':
    'forms.fill.related',
  'The accountant fills this in; Pacioli does not record what is pledged.':
    'forms.fill.pledged',
  'The accountant fills this in; Pacioli does not judge the condition of stock.':
    'forms.fill.stock',
  'The accountant fills this in; Pacioli does not measure a fall in value.':
    'forms.fill.impairment',
  'The accountant fills this in from the asset register.':
    'forms.fill.register',
  'The accountant fills this in; Pacioli does not keep fair or recoverable values.':
    'forms.fill.fairValue',
  'The accountant fills this in; account 2292 covers every investment, and is under c).':
    'forms.fill.investmentProvision',
  'The accountant fills this in; account 2293 covers every kind of receivable.':
    'forms.fill.debtProvision',
  'The accountant fills this in; Pacioli does not separate restricted cash, so it is in V.1.':
    'forms.fill.restrictedCash',
  'Counted as both a decrease and an increase; the accountant reviews it.':
    'forms.fill.movedKind',
  'The accountant fills this in; Pacioli does not set deferred tax off.':
    'forms.fill.taxSetOff',
  'The accountant fills this in; Pacioli does not translate statements kept in another currency.':
    'forms.fill.translation',
};
/**
 * ui r149 (Product/UX r149 S3, S4): a fill line in the reader's words:
 * a pointer ("See VN-B09-DNN-V03.") names the note as the list does
 * ("See note V.3 (receivables)") and opens it; the known lines in en and
 * pl from the page's words; vi as the server writes it.
 */
function fillWords(l: FormLine): { text: string; form?: string } | null {
  if (l.source.kind !== 'none' || !l.fill) return null;
  const see = /^See (\S+?)\.$/.exec(l.fill.en);
  const target = see && (list.data.value ?? []).find((x) => x.id === see[1]);
  if (see && target) {
    // Product/UX r149 recheck S4: the notes' names in Polish too (the list
    // has vi and en); vi as the list writes it.
    const own = `forms.noteName.${target.id}`;
    const name =
      session.lang === 'vi'
        ? target.name.local
        : t(own) !== own
        ? t(own)
        : target.name.en;
    const m = /\)\s*([^:]+):\s*(.+)$/.exec(name);
    if (m)
      return {
        text: t('forms.fill.see', { note: m[1].trim(), what: m[2].trim() }),
        form: target.id,
      };
  }
  if (session.lang === 'vi') return { text: l.fill.local };
  const k = FILL_KEYS[l.fill.en];
  return { text: k ? t(k) : l.fill.en };
}
const shownLines = computed(() => linesInOrder(form.data.value?.lines ?? []));
const firstCheck = computed(() => shownLines.value.find((l) => l.checkOnly));
const firstColumn = (key: string) => key === form.data.value?.columns[0]?.key;
const fillOf = (l: FormLine, key: string) =>
  (firstColumn(key) && fillWords(l)?.text) || '';
/**
 * Task vn10: the words run across the figure columns, as on the PDF, so a
 * line with them has that one cell. One column: no span.
 */
const fillSpan = computed(() => {
  const n = form.data.value?.columns.length ?? 0;
  return n > 1 ? n : undefined;
});
const cellColumns = (l: FormLine) => {
  const columns = form.data.value?.columns ?? [];
  return fillWords(l) ? columns.slice(0, 1) : columns;
};
/**
 * Product/UX r149 recheck S4: after a pointer is followed, focus is on the
 * form's choice, as after choosing a form there.
 */
let pointerFollowed = '';
/** The outline's section to land on, once its note is read (ask 4, S3-1). */
let landOn: { form: string; section: string } | null = null;
/**
 * ui r151 (Product/UX r149 recheck 2 S4): after the earlier type's link,
 * the line goes; focus goes to the form choice once the list is read.
 */
let earlierFollowed = false;
watch(
  () => list.data.value,
  (data) => {
    // ui r151b (verifier-2 r111 S3-1): a read first sets the data to null;
    // keep the flag until the list is there to focus.
    if (!earlierFollowed || !data) return;
    earlierFollowed = false;
    void nextTick(() => document.getElementById('form-choice')?.focus());
  }
);
/**
 * ui r151 (Product/UX S3, from r149): the books page, for this period
 * (a bare link read the fiscal year, so a household's earlier TT133
 * books were lost).
 */
const periodQuery = computed(() => ({
  from: period.value.from,
  to: period.value.to,
}));
watch(
  () => chosen.value?.id,
  (id) => {
    landOn = pointerFollowed && id ? { form: id, section: pointerFollowed } : null;
    if (!pointerFollowed) return;
    pointerFollowed = '';
    void nextTick(() => document.getElementById('form-choice')?.focus());
  }
);
watch(
  () => form.data.value,
  (read) => {
    if (!read || !landOn || read.form.id !== landOn.form) return;
    const code = sectionLine(landOn.form, landOn.section, read.lines);
    landOn = null;
    if (!code) return;
    void nextTick(() => {
      // Only from where the link left it: not from what the reader chose since.
      if (document.activeElement?.id !== 'form-choice') return;
      const row = document.getElementById(`line-${code}`);
      row?.setAttribute('tabindex', '-1');
      row?.scrollIntoView({ block: 'start' });
      row?.focus({ preventScroll: true });
    });
  }
);
/** The form a pointer row opens, in its first column only. */
const fillLink = (l: FormLine, key: string) =>
  (firstColumn(key) && fillWords(l)?.form) || '';
const amountOf = (l: FormLine, key: string) => {
  if (l.source.kind === 'none') return fillOf(l, key);
  if (l.onlyColumns && !l.onlyColumns.includes(key)) return '';
  // v121 (issue 121): a figure that can't be told is a dash, said why below.
  if (l.indeterminate?.includes(key)) return '—';
  const v = l.amounts[key];
  // S3-6: in VND, whole đồng.
  return v === null || v === undefined
    ? ''
    : amt(v, inVnd.value ? 'VND' : undefined);
};

/**
 * ui r143: the list on open; the form when the list has chosen it, and
 * again only when the form or its dates change (by value). Loading it on
 * open as well read it twice (#95's read log).
 */
onMounted(() => {
  void list.load();
  if (hidden.value === 'micro') void microToday.load();
});
// ui r149: the period's end moved: the forms and the type then. Task ga4
// (Product/UX ask 2 S2-1): kept while it reads again, so the form choice
// and the bar, inside the list's block, stay mounted and the date typed
// keeps its focus.
//
// Task vp1 (issue 154, Product/UX ga4 ask 3 S3-1): a failed re-read
// replaces the choice and the bar with the error, taking the date field and
// its focus with them: focus goes to the error's Try again. A Try again that
// reads the list puts focus back in the date field that had it.
const rereadFrom = ref<string | null>(null);
watch(
  () => period.value.to,
  async () => {
    const at =
      typeof document === 'undefined' ? null : document.activeElement?.id;
    rereadFrom.value = null;
    await list.load({ keep: true });
    if (!list.error.value) return;
    rereadFrom.value = at && /^form-(date|period-)/.test(at) ? at : null;
    void focusAfterIfStill(
      '[data-test="forms-list-state"] [data-test="state-retry"]',
      '[data-test="forms-list-state"]'
    );
  }
);
/** Try again on the list: back to the date field, once the list is read. */
async function retryList() {
  await list.load();
  const id = rereadFrom.value;
  if (!id || list.error.value) return;
  await focusAfterIfStill(`#${id}`, '[data-test="forms-list-state"]');
  rereadFrom.value = null;
}
watch(
  () => `${hidden.value ?? ''} ${period.value.to}`,
  () => {
    if (hidden.value === 'micro') void microToday.load();
  }
);
watch(
  () =>
    [
      interimChoice.value?.key,
      list.loading.value,
      form.loading.value,
      form.data.value,
    ] as const,
  ([key, listLoading, formLoading]) => {
    if (!interimFocus || key !== interimFocus || listLoading || formLoading)
      return;
    void nextTick(() => {
      const button = document.getElementById(
        `form-interim-${interimFocus ?? ''}`
      );
      if (!interimFocus || !button) return;
      interimFocus = null;
      button.focus();
    });
  }
);
watch(
  () =>
    `${chosen.value?.id ?? ''} ${period.value.from} ${period.value.to} ${
      interimOff.value ? 1 : 0
    } ${inVnd.value ? `${vndYear.value?.fromDate ?? ''} ${vndComplete.value ? 1 : 0}` : ''}`,
  () => {
    open.value = new Set();
    void form.load();
  }
);
// Issue 111 C2 (S3-3): the year completed, its form read again: the rates
// line takes the focus.
watch(
  () => form.data.value,
  () => {
    if (!vndFocusLine || !vndLine.value) return;
    vndFocusLine = false;
    void vndFocus('vnd-rates-line');
  }
);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="statutory-forms">
    <PageHeader :title="t('forms.title')" :back="reportsBack()">
      <!-- task 108b (issue 108): a Vietnamese company's accounting books;
        core2 r131b: a Circular 99 company's are Circular 99's. -->
      <template v-if="vietnam && !hidden" #intro>
        <router-link
          class="link"
          :to="{ name: 'accounting-books', query: periodQuery }"
          data-test="forms-books-link"
          >{{
            t(dayType === 'tt99' ? 'forms.booksLink.tt99' : 'forms.booksLink')
          }}</router-link
        >
      </template>
      <!-- Issue 269 (Product/UX co1 ask 2, S2): read before the form can be
           exported, so above the actions and from the list's answer. -->
      <template v-if="coopNote" #notice>
        <CooperativeStatementNote :data="coopNote" />
      </template>
      <template
        v-if="
          chosen &&
          !isGstr1 &&
          !tt132Form &&
          !printWaits &&
          !interimOff &&
          (!inVnd || vndComplete) &&
          listBlock !== 'error'
        "
        #actions
      >
        <CsvButton
          ref="csvButton"
          :fetch-csv="csv"
          :file-name="formFileName('csv')"
          @run="pdfError = ''"
        />
        <Button
          v-if="canPdf"
          variant="outline"
          size="sm"
          :loading="pdfBusy"
          data-test="form-pdf"
          @click="savePdf"
          >{{ t('forms.pdf') }}</Button
        >
      </template>
    </PageHeader>
    <!-- Issue 361: changed outside Pacioli, dated by then. -->
    <BooksChangedNotice v-if="form.data.value" :up-to="period.to" />
    <!-- task 112b: a hidden-chart type's books, not these forms. -->
    <Notice v-if="hidden" level="note" data-test="forms-hidden-chart">
      <!-- tools r144b: each sentence after a space (the template's own
        whitespace between tags is dropped), so none after the intro. -->
      <WholeText :text="t(`forms.hiddenChart.${hidden}`)" /><template
        v-for="(line, i) in microLines"
        :key="i"
        >{{ ' '
        }}<span data-test="forms-micro-books"><WholeText :text="line" /></span
      ></template>
      <!-- tools r146: where the owner sets a missing group. -->
      <template v-if="isOwnerSignIn() && microNeedsGroup(microToday.data.value)"
        >{{ ' '
        }}<router-link
          class="link"
          :to="{ name: 'settings', query: { focus: 'tax-group' } }"
          data-test="forms-micro-settings"
          >{{ t('books.micro.setGroup') }}</router-link
        ></template
      >
      {{ ' '
      }}<router-link
        v-if="hidden !== 'micro' || !!microToday.data.value?.books.length"
        class="link"
        :to="
          hidden === 'household'
            ? { name: 'household' }
            : hidden === 'landlord'
            ? { name: 'landlord' }
            : { name: 'accounting-books', query: periodQuery }
        "
        data-test="forms-hidden-chart-link"
        >{{
          t(
            hidden === 'household'
              ? 'forms.householdLink'
              : hidden === 'landlord'
              ? 'forms.landlordLink'
              : 'forms.booksLinkPlain'
          )
        }}</router-link
      >
    </Notice>
    <!-- Product/UX r149 recheck S3 2: the earlier type's forms, by period. -->
    <Notice v-if="earlierType" level="note" data-test="forms-earlier-type">
      {{
        t('forms.earlierTypeLine', {
          to: earlierType.to,
          type: earlierType.type,
        })
      }}{{ ' '
      }}<router-link
        class="link"
        :to="{
          name: 'statutory-forms',
          query: { ...route.query, from: earlierType.from, to: earlierType.to },
        }"
        data-test="forms-earlier-type-link"
        @click="earlierFollowed = true"
        >{{
          t('forms.earlierTypeLink', {
            from: earlierType.from,
            to: earlierType.to,
          })
        }}</router-link
      >
    </Notice>

    <StateBlock
      data-test="forms-list-state"
      :state="listBlock"
      :rows="2"
      :error="errorWords(list.error.value)"
      :retry-focus="rereadFrom ? 'none' : 'title'"
      @retry="retryList"
    >
      <!-- Task u126 (issue 126): nothing for this company: said plainly. -->
      <template #empty
        ><span data-test="forms-none">{{
          t('forms.none.title')
        }}</span></template
      >
      <template #empty-description>{{ t('forms.none.what') }}</template>
      <div class="space-y-4">
        <!-- The form chosen: the page's subject, its own row. -->
        <div
          v-if="hidden ? hidden === 'micro' && forms.length : true"
          class="space-y-1 min-w-0 max-w-full"
        >
          <Label for="form-choice">{{ t('forms.choose') }}</Label>
          <!-- A form's name is long: the select takes the width there is. -->
          <Select
            id="form-choice"
            class="w-full max-w-full"
            :model-value="chosen?.id ?? ''"
            data-test="form-choice"
            @update:model-value="setForm"
          >
            <option
              v-if="!chosen"
              value=""
              disabled
              data-test="form-choose-one"
            >
              {{ t('forms.chooseOne') }}
            </option>
            <!-- Task vn10: a form's notes under one heading, named shortly. -->
            <template v-for="c in choices" :key="c.forms[0].form.id">
              <optgroup
                v-if="c.notes"
                :label="t('forms.notesOf', { form: c.notes })"
                data-test="form-choice-notes"
              >
                <option
                  v-for="x in c.forms"
                  :key="x.form.id"
                  :value="x.form.id"
                  :disabled="!x.form.applies"
                >
                  {{ choiceWords(x.form, x.name) }}
                </option>
              </optgroup>
              <template v-else>
                <option
                  v-for="x in c.forms"
                  :key="x.form.id"
                  :value="x.form.id"
                  :disabled="!x.form.applies"
                >
                  {{ choiceWords(x.form, x.name) }}
                </option>
              </template>
            </template>
          </Select>
        </div>
        <!-- Issue 111 C2 (Product/UX 18 Q1): the currency, its own row, as
             the interim periods' buttons; in the address. -->
        <div
          v-if="vndOffered && vndForm"
          class="flex flex-wrap items-center gap-2"
          role="group"
          :aria-label="t('forms.vnd.currency')"
          data-test="form-currency"
        >
          <span class="text-sm">{{ t('forms.vnd.currency') }}</span>
          <Button
            size="sm"
            :variant="inVnd ? 'outline' : 'primary'"
            :aria-pressed="inVnd ? 'false' : 'true'"
            data-test="form-currency-books"
            @click="setCurrency(false)"
            >{{ session.company?.currency }}</Button
          >
          <Button
            size="sm"
            :variant="inVnd ? 'primary' : 'outline'"
            :aria-pressed="inVnd ? 'true' : 'false'"
            data-test="form-currency-vnd"
            @click="setCurrency(true)"
            >VND</Button
          >
        </div>
        <!-- S2-1: in VND, whole fiscal years that have ended. -->
        <template v-if="inVnd">
          <Alert
            v-if="vndRates.error.value"
            tone="error"
            data-test="form-vnd-error"
            >{{ errorWords(vndRates.error.value) }}</Alert
          >
          <p
            v-else-if="vndRates.data.value && !vndRates.data.value.years.length"
            class="text-sm"
            data-test="form-vnd-no-year"
          >
            {{
              t('forms.vnd.noYear', {
                date: day(vndRates.data.value.firstEnds),
              })
            }}
          </p>
          <div v-else-if="vndYear" class="space-y-1">
            <Label for="form-vnd-year">{{ t('forms.vnd.year') }}</Label>
            <Select
              id="form-vnd-year"
              :model-value="vndYear.fromDate"
              data-test="form-vnd-year"
              @update:model-value="setYear"
            >
              <option
                v-for="y in vndRates.data.value?.years ?? []"
                :key="y.fromDate"
                :value="y.fromDate"
              >
                {{ day(y.fromDate) }} – {{ day(y.toDate) }}
              </option>
            </Select>
          </div>
        </template>
        <StatementBar
          v-if="chosen && !inVnd"
          id-base="form"
          :from="formDates(chosen) === 'period' ? period.from : undefined"
          :to="formDates(chosen) === 'period' ? period.to : undefined"
          :date="formDates(chosen) === 'period' ? undefined : period.to"
          compare="none"
          :compare-options="[]"
          compare-words="pl.compare"
          data-test="form-bar"
          @set="setBar"
        />
        <Alert v-if="pdfError" tone="error" data-test="form-pdf-error">{{
          pdfError
        }}</Alert>

        <!-- core2 r135 (issue 110): an interim statement's periods, in its
             fiscal year: a quarter (the fourth too) or the first half. -->
        <div
          v-if="chosen?.interim && chosen.periods?.length"
          class="flex flex-wrap items-center gap-2"
          role="group"
          :aria-label="t('forms.interim.periods')"
          data-test="form-interim-periods"
        >
          <span class="text-sm">{{ t('forms.interim.periods') }}</span>
          <Button
            v-for="p in chosen.periods"
            :id="`form-interim-${p.key}`"
            :key="p.key"
            type="button"
            size="sm"
            :variant="interimChoice?.key === p.key ? 'primary' : 'outline'"
            :aria-pressed="interimChoice?.key === p.key ? 'true' : 'false'"
            :data-test="`form-interim-${p.key}`"
            :data-period="p.key"
            @click="chooseInterim(p)"
            >{{ interimName(p) }}</Button
          >
        </div>
        <Notice v-if="interimOff" level="note" data-test="form-interim-off">{{
          t('forms.interim.choosePeriod', {
            form: chosen ? interimFormName(chosen) : '',
          })
        }}</Notice>
        <Notice v-if="otherType" level="note" data-test="forms-other-type"
          ><WholeText :text="otherTypeText(otherType)"
        /></Notice>
        <Gstr1Tables v-if="isGstr1" :from="period.from" :to="period.to" />
        <!-- Issue 111 C2 (Product/UX 18 Q2, Q4): the year's rates, asked in
             the form's place; Change opens them above the form. -->
        <p
          v-if="inVnd && vndNotice"
          id="vnd-saved-notice"
          tabindex="-1"
          class="text-sm"
          role="status"
          data-test="vnd-saved-notice"
        >
          {{ vndNotice }}
        </p>
        <VndStatementRates
          v-if="vndAsking && vndRates.data.value && vndYear"
          ref="vndSection"
          :view="vndRates.data.value"
          :typed="vndTyped[vndYear.fromDate] ?? {}"
          :changing="vndChanging"
          @type="vndType"
          @saved="vndSaved"
          @cancel="vndCancel"
          @open-year="openVndYear"
        />
        <StateBlock
          v-if="formAsked"
          :state="formBlock"
          :rows="8"
          :error="errorWords(form.error.value)"
          retry-focus="block"
          @retry="form.load"
        >
          <div v-if="form.data.value" class="space-y-4">
            <!-- Issue 111 C2 (S3-6): in VND, the header and the rates line
                 in the page's words, from the rates used. -->
            <div
              v-if="vndLine"
              id="vnd-rates-line"
              tabindex="-1"
              class="space-y-1 text-sm"
              data-test="vnd-rates-line"
            >
              <p class="font-medium">{{ vndLine.header }}</p>
              <ul class="list-disc pl-6 tnum">
                <li v-for="(l, i) in vndLine.lines" :key="i">
                  <WholeText :text="l" />
                </li>
              </ul>
              <p v-if="vndLine.saved" data-test="vnd-rates-saved-on">
                <WholeText :text="vndLine.saved" />
              </p>
              <Button
                v-if="isOwnerSignIn() && !vndChanging"
                id="vnd-change"
                variant="outline"
                size="sm"
                data-test="vnd-change"
                @click="vndChange"
                >{{ t('forms.vnd.change') }}</Button
              >
            </div>
            <!-- The mapping is not reviewed yet: said first, in both languages. -->
            <Notice
              v-if="form.data.value.form.status === 'preview'"
              level="attention"
              :title="t('forms.preview')"
              data-test="form-preview"
            >
              <!-- ui r153 (verifier-2 r113 S4-2): the server's source note is
             English; it sits under "Notes on the layout", marked as
             English, as the household page's. Task vn10 (Product/UX ask 2,
             S4-1): in English too, so what to check is on a phone's first
             screen. -->
              <details
                v-if="form.data.value.form.statusNote"
                class="mt-1 text-sm"
                data-test="form-preview-note"
              >
                <summary class="cursor-pointer">
                  {{ t('forms.layoutNotes') }}
                </summary>
                <p class="mt-1" lang="en">
                  <WholeText :text="form.data.value.form.statusNote" />
                </p>
              </details>
            </Notice>

            <!-- Issue 198: the company's account numbered for loans made,
           named with where the form has it. -->
            <Notice
              v-for="a in form.data.value.loansMade ?? []"
              :key="a.account"
              level="note"
              data-test="form-loans-made"
              >{{
                t(
                  a.counted
                    ? 'forms.loansMade.counted'
                    : 'forms.loansMade.stays',
                  {
                    account: a.account,
                    line: a.line,
                    receivables: a.receivables,
                  }
                )
              }}</Notice
            >

            <!-- Issue 205: the accounts that hold loan interest, named, and for
           the owner to choose. -->
            <LoanInterestAccounts
              v-if="chosen?.loanInterest"
              :accounts="form.data.value.interest?.accounts ?? []"
              :cap="chosen.loanInterest.cap"
              @saved="void form.load({ keep: true })"
            />

            <!-- ui r181 (issue 105; Product/UX 105-1 S3): a private foundation's
           year: these Form 990 lines are for reference; it files 990-PF. -->
            <Notice
              v-if="
                foundationYear && form.data.value.form.id.startsWith('US-990-')
              "
              level="note"
              data-test="form-foundation-990"
              >{{ t('forms.foundation990Lines') }}{{ ' '
              }}{{ t('orgType.foundationNotCovered') }}</Notice
            >

            <!-- core2 r135 (issue 110): the interim period read, and where the
           circular is unclear, the reading shown, as a question for the
           owner's accountant. -->
            <template v-if="form.data.value.interim">
              <Notice level="note" data-test="form-interim">
                {{
                  t('forms.interim.reads', {
                    period: interimInSentence(form.data.value.interim),
                    from: day(form.data.value.interim.fromDate),
                    to: day(form.data.value.interim.toDate),
                  })
                }}
              </Notice>
              <Notice
                v-for="r in form.data.value.interim.readings"
                :key="r.question"
                level="note"
                data-test="form-interim-reading"
              >
                <WholeText :text="readingText(r)" />
              </Notice>
              <!-- v121 (issue 121): why a column's figures show as a dash. -->
              <Notice
                v-for="u in form.data.value.interim.indeterminate ?? []"
                :key="`indeterminate-${u.column}`"
                level="attention"
                data-test="form-interim-indeterminate"
              >
                <WholeText
                  :text="
                    t('forms.interim.indeterminate', {
                      date: day(u.openingDate),
                      period: interimInSentence(form.data.value.interim),
                      from: day(u.fromDate),
                      // Product/UX v121 S2-1: the opening named.
                      entries: u.openingEntries.join(', '),
                    })
                  "
                />
              </Notice>
            </template>
            <!-- Product/UX r149 S2-2: a DNSN statement over a Circular 132 year:
           the figures on screen, not printed, in the books' words; no
           Circular 58 filing line. -->
            <Notice v-if="tt132Form" level="note" data-test="form-tt132">
              <WholeText :text="t('forms.tt132NotPrinted')" />
            </Notice>
            <!-- ui r149 (issue 116): who submits a DNSN statement, and by when. -->
            <Notice
              v-else-if="form.data.value.filing"
              level="note"
              data-test="form-filing"
            >
              <WholeText :text="filingWords(form.data.value.filing)" />
            </Notice>

            <!-- r40 (#24): what the preparer should check before filing
           (GSTR-3B: journal entries on the GST accounts, not in the return;
           the register's issues), in words; the entries linked. -->
            <Notice
              v-if="form.data.value.warnings?.length"
              level="attention"
              :title="t('forms.warningsTitle')"
              data-test="form-warnings"
            >
              <ul class="list-disc pl-5 space-y-1">
                <li
                  v-for="(w, k) in form.data.value.warnings"
                  :key="k"
                  class="break-words"
                  data-test="form-warning"
                  :data-code="w.code"
                >
                  <template v-if="w.code === 'GST_JOURNAL_ENTRIES'">
                    {{
                      t('gst.issue.GST_JOURNAL_ENTRIES', {
                        count: w.count ?? w.journalEntries?.length ?? 0,
                        debit: amt(w.debit ?? '0'),
                        credit: amt(w.credit ?? '0'),
                      })
                    }}
                    <span class="block">
                      <template
                        v-for="(je, j) in w.journalEntries ?? []"
                        :key="je"
                        ><template v-if="j">{{ ', ' }}</template
                        ><router-link
                          class="link id"
                          :to="{
                            name: 'document',
                            params: { schemaName: 'JournalEntry', name: je },
                          }"
                          data-test="form-warning-entry"
                          >{{ je }}</router-link
                        ></template
                      >
                    </span>
                  </template>
                  <template v-else-if="w.entries">
                    <WholeText
                      :text="`${columnLabel(w.column)}: ${warningText(w)}`"
                    />{{ ' ' }}
                    <ul
                      v-if="w.entries.some((e) => e.bill || e.amount)"
                      class="mt-1.5 space-y-1.5"
                      data-test="form-warning-moves"
                    >
                      <li v-for="(e, j) in w.entries" :key="j">
                        <router-link
                          class="link id whitespace-nowrap"
                          :to="documentOf(e)"
                          data-test="form-warning-entry"
                          >{{ e.referenceName }}</router-link
                        >{{ ' ' }}({{ day(e.date) }}):
                        {{
                          t(
                            e.bill
                              ? 'forms.cashLines.moved'
                              : w.code === 'CASH_LINES_saleReceivedApart'
                              ? 'forms.cashLines.settledApart'
                              : 'forms.cashLines.owedForSale',
                            { amount: amt(e.amount) }
                          )
                        }}{{ ' '
                        }}<router-link
                          v-if="e.bill"
                          class="link id whitespace-nowrap"
                          :to="documentOf(e.bill)"
                          data-test="form-warning-entry"
                          >{{ e.bill.referenceName }}</router-link
                        ><template v-if="e.bill"
                          >{{ ' ' }}({{ day(e.bill.date) }})</template
                        >
                      </li>
                    </ul>
                    <span v-else class="block">
                      <template v-for="(e, j) in w.entries" :key="j"
                        ><template v-if="j">{{ ', ' }}</template
                        ><router-link
                          class="link id whitespace-nowrap"
                          :to="documentOf(e)"
                          data-test="form-warning-entry"
                          >{{ e.referenceName }}</router-link
                        ></template
                      >
                    </span>
                  </template>
                  <template v-else>
                    <router-link
                      v-if="w.invoice"
                      class="link id"
                      :to="{
                        name: 'document',
                        params: { schemaName: 'SalesInvoice', name: w.invoice },
                      }"
                      >{{ w.invoice }}</router-link
                    ><template v-if="w.invoice">{{ ': ' }}</template
                    >{{ warningText(w) }}
                  </template>
                </li>
              </ul>
            </Notice>

            <!-- The form's own check does not tie: said before the form (shown
           only when there is something to say: FormTieAlert). -->
            <!-- issue 419: accounts that this statement can't have. -->
            <Notice
              v-if="form.data.value.withoutNumber"
              level="attention"
              data-test="form-without-number"
              >{{
                tn(
                  'forms.withoutNumber',
                  form.data.value.withoutNumber.length,
                  {
                    accounts: form.data.value.withoutNumber
                      .map((a) => a.label ?? a.account)
                      .join(', '),
                  }
                )
              }}</Notice
            >
            <FormTieAlert
              :title="
                ties.length ? t('forms.tie.title') : t('forms.tie.missing')
              "
              :lines="tieText.length ? tieText : missingText"
              :link-text="
                form.data.value.leftOut.length
                  ? t('forms.tie.seeLeftOut', {
                      count: form.data.value.leftOut.length,
                    })
                  : t('forms.tie.seeCoverage')
              "
              @show="showLeftOut"
            />

            <header class="space-y-1">
              <h2 class="text-xl font-semibold" :lang="localLang">
                <WholeText :text="form.data.value.form.name.local" />
              </h2>
              <p
                v-if="
                  form.data.value.form.name.en !==
                  form.data.value.form.name.local
                "
                class="text-text-muted"
                lang="en"
              >
                <WholeText :text="form.data.value.form.name.en" />
              </p>
              <p class="text-sm text-text-muted">
                <WholeText :text="form.data.value.form.basis" />{{ ' ' }}·
                {{ form.data.value.currency }}
              </p>
            </header>

            <Card
              tabindex="0"
              as="div"
              class="overflow-x-auto box-hug"
              data-test="form-panel"
            >
              <table
                class="tbl tbl-cards tbl-cards-wide form-lines"
                :class="{
                  'tbl-cards-md': form.data.value.columns.length === 4,
                }"
                role="table"
                data-test="form-lines"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" class="cell-account">
                      {{ t('forms.col.line') }}
                    </th>
                    <th role="columnheader">{{ t('forms.col.code') }}</th>
                    <th role="columnheader">{{ t('forms.col.note') }}</th>
                    <th
                      v-for="c in form.data.value.columns"
                      :key="c.key"
                      class="num"
                      role="columnheader"
                    >
                      <!-- Task ga8 follow-up (Product/UX ga8 ask 5, S4-2):
                        a column's date kept whole. -->
                      <span class="th-wrap" :lang="localLang"
                        ><WholeText :text="c.label.local"
                      /></span>
                      <span
                        v-if="c.label.en !== c.label.local"
                        class="th-wrap block text-xs font-normal"
                        lang="en"
                        ><WholeText :text="c.label.en"
                      /></span>
                      <span
                        v-if="!sharedPeriod"
                        class="th-wrap block text-xs font-normal"
                        ><WholeText :text="columnText(c)"
                      /></span>
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <template v-for="l in shownLines" :key="l.code">
                    <!-- As on the PDF: the checks apart from the form. -->
                    <tr
                      v-if="l === firstCheck"
                      role="row"
                      class="bg-surface-subtle"
                      data-test="form-checks-heading"
                    >
                      <td
                        role="cell"
                        :colspan="form.data.value.columns.length + 3"
                        class="text-sm font-semibold"
                      >
                        {{ t('forms.checkLines') }}
                      </td>
                    </tr>
                    <tr
                      :id="`line-${l.code}`"
                      role="row"
                      :class="{
                        'font-semibold': l.level <= 1 || l.top,
                        'bg-surface-subtle': l.top,
                        'text-text-muted': l.memo,
                      }"
                      :data-code="l.code"
                      data-test="form-line"
                    >
                      <td role="cell" class="cell-account">
                        <span
                          class="block"
                          :class="INDENT[Math.min(l.level, INDENT.length - 1)]"
                        >
                          <span :lang="localLang">{{ l.label.local }}</span>
                          <!-- English under, when it says something else (India's
                         forms are English already). -->
                          <span
                            v-if="l.label.en !== l.label.local"
                            class="block text-xs font-normal text-text-muted"
                            lang="en"
                            >{{ l.label.en }}</span
                          >
                          <!-- ui r144 (Product/UX r143): the source link under
                         the line's name, so the amounts get the width. -->
                          <Button
                            v-if="hasTrace(l)"
                            variant="link"
                            size="sm"
                            class="h-auto p-0 text-xs font-normal"
                            :aria-expanded="open.has(l.code)"
                            :aria-controls="`trace-${l.code}`"
                            data-test="trace-toggle"
                            @click="toggle(l.code)"
                          >
                            {{
                              open.has(l.code)
                                ? t('forms.hideTrace')
                                : t('forms.showTrace')
                            }}
                          </Button>
                        </span>
                      </td>
                      <td
                        class="whitespace-nowrap tnum"
                        role="cell"
                        :data-label="t('forms.col.code')"
                      >
                        {{ l.code }}
                      </td>
                      <td
                        :class="{ 'cell-none': !l.note }"
                        role="cell"
                        :data-label="t('forms.col.note')"
                      >
                        {{ l.note ?? '' }}
                      </td>
                      <td
                        v-for="c in cellColumns(l)"
                        :key="c.key"
                        :colspan="fillOf(l, c.key) ? fillSpan : undefined"
                        :class="{
                          num: !fillOf(l, c.key),
                          'cell-none': amountOf(l, c.key) === '',
                          'text-sm font-normal': !!fillOf(l, c.key),
                        }"
                        role="cell"
                        :data-label="
                          fillOf(l, c.key) ? undefined : c.label.local
                        "
                        :data-test="
                          fillOf(l, c.key) ? 'form-line-fill' : undefined
                        "
                      >
                        <router-link
                          v-if="fillLink(l, c.key)"
                          class="link"
                          :to="{
                            name: 'statutory-forms',
                            query: { ...route.query, form: fillLink(l, c.key) },
                          }"
                          data-test="form-line-see"
                          @click="pointerFollowed = l.code"
                          >{{ amountOf(l, c.key) }}</router-link
                        >
                        <template v-else>{{ amountOf(l, c.key) }}</template>
                      </td>
                    </tr>
                    <!-- Where the figure comes from, column by column. -->
                    <tr
                      v-if="open.has(l.code)"
                      :id="`trace-${l.code}`"
                      role="row"
                      class="trace-row"
                      data-test="trace"
                    >
                      <td
                        role="cell"
                        :colspan="form.data.value.columns.length + 3"
                        class="bg-surface-subtle"
                      >
                        <div class="space-y-3 py-1 max-w-3xl">
                          <p class="text-sm font-semibold">
                            {{ t('forms.traceOf', { code: l.code }) }}
                          </p>
                          <div
                            v-for="c in form.data.value.columns"
                            :key="c.key"
                            class="space-y-1"
                            :data-column="c.key"
                          >
                            <p class="text-sm font-semibold">
                              <span lang="vi">{{ c.label.local }}</span>
                              ({{ columnText(c) }}):
                              {{ amountOf(l, c.key) || '—' }}
                            </p>
                            <template v-if="traceFor(l, c.key)">
                              <p
                                v-if="traceFor(l, c.key)!.formula"
                                class="text-sm tnum"
                                data-test="trace-formula"
                              >
                                {{ t('forms.formula', { formula: traceFor(l, c.key)!.formula! }) }}
                              </p>
                              <p
                                v-if="traceFor(l, c.key)!.statement"
                                class="text-sm"
                                data-test="trace-statement"
                              >
                                {{
                            t('forms.fromStatement', {
                              statement: t(`forms.statement.${traceFor(l, c.key)!.statement}`),
                              path: traceFor(l, c.key)!.path ?? '',
                              value: amt(traceFor(l, c.key)!.value ?? ''),
                            })
                                }}
                              </p>
                              <p
                                v-if="traceFor(l, c.key)!.none"
                                class="text-sm"
                                data-test="trace-none"
                              >
                                {{ t('forms.none', { reason: traceFor(l, c.key)!.none! }) }}
                              </p>
                              <div
                                v-for="(x, k) in traceFor(l, c.key)!.terms ?? []"
                                :key="k"
                                class="text-sm"
                                data-test="trace-term"
                              >
                                <p class="text-text-muted">
                                  {{ termText(x.term) }}
                                </p>
                                <p
                                  v-if="!x.accounts.length"
                                  class="text-text-muted"
                                >
                                  {{ t('forms.noAccounts') }}
                                </p>
                                <ul v-else class="space-y-0.5">
                                  <li
                                    v-for="(a, m) in x.accounts"
                                    :key="m"
                                    class="
                                      flex flex-wrap
                                      justify-between
                                      gap-x-4
                                    "
                                    data-test="trace-account"
                                  >
                                    <span class="break-words min-w-0"
                                      >{{ a.account
                                      }}<template v-if="a.party"
                                        >{{ ' · ' }}{{ a.party }}</template
                                      ></span
                                    >
                                    <span class="tnum">{{
                                      amt(a.amount)
                                    }}</span>
                                  </li>
                                </ul>
                              </div>
                            </template>
                          </div>
                        </div>
                      </td>
                    </tr>
                  </template>
                </tbody>
              </table>
            </Card>

            <!-- Issue 263: under the form, never in its figures. -->
            <div
              v-if="form.data.value.oldWriteOffs?.length"
              class="text-sm space-y-1"
              data-test="form-old-write-offs"
            >
              <p v-for="o in form.data.value.oldWriteOffs" :key="o.account">
                {{
                  t('forms.oldWriteOffs', {
                    account: o.account,
                    amount: amt(o.amount),
                  })
                }}
              </p>
            </div>

            <!-- Coverage: accounts no line takes, or takes twice, or on one side. -->
            <Card
              id="form-coverage"
              tabindex="-1"
              class="p-4 space-y-2"
              data-test="form-coverage"
            >
              <h2 class="font-semibold text-lg">
                {{ t('forms.coverage.title') }}
              </h2>
              <p v-if="!coverageCount(form.data.value)" class="text-sm">
                {{ t('forms.coverage.ok') }}
              </p>
              <template
                v-for="kind in (['unmapped', 'overlapping', 'oneSided'] as const)"
                :key="kind"
              >
                <div
                  v-if="form.data.value.coverage[kind].length"
                  :data-coverage="kind"
                >
                  <p class="text-sm font-semibold">
                    {{
                      t(`forms.coverage.${kind}`, {
                        count: form.data.value.coverage[kind].length,
                      })
                    }}
                  </p>
                  <ul class="text-sm list-disc pl-5">
                    <li
                      v-for="a in form.data.value.coverage[kind]"
                      :key="a.account"
                    >
                      {{ a.account }}
                    </li>
                  </ul>
                </div>
              </template>
              <div
                v-if="form.data.value.leftOut.length"
                id="form-left-out"
                tabindex="-1"
                data-coverage="leftOut"
              >
                <p class="text-sm font-semibold">
                  {{
                    t('forms.coverage.leftOut', {
                      count: form.data.value.leftOut.length,
                    })
                  }}
                </p>
                <ul class="text-sm list-disc pl-5">
                  <li
                    v-for="(a, i) in form.data.value.leftOut"
                    :key="i"
                    class="break-words"
                  >
                    {{ a.account }} · {{ columnLabel(a.column) }}:
                    {{ amt(a.balance) }}
                  </li>
                </ul>
              </div>
            </Card>
          </div>
        </StateBlock>
      </div>
    </StateBlock>
    <Dialog
      id="vnd-leave"
      :open="vndLeaving !== null"
      dismissal="explicit"
      role="alertdialog"
      data-test="vnd-leave"
    >
      <template #title>{{ t('rates.leave.title') }}</template>
      <template #description
        ><p>{{ tn('rates.leave.what', vndUnsaved) }}</p></template
      >
      <template #footer>
        <Button variant="outline" data-test="vnd-leave-yes" @click="vndLeave">{{
          t('rates.leave.yes')
        }}</Button>
        <Button
          autofocus
          data-test="vnd-leave-stay"
          @click="vndLeaving = null"
          >{{ t('rates.leave.stay') }}</Button
        >
      </template>
    </Dialog>
  </main>
</template>

<style>
/* Task vp1 (issue 154, Product/UX ga4 ask 1 S4-1): the statements' width
   rule (styles.css, .tbl-statement) for a form: with up to four figure
   columns (line, code and note, then the figures: 7 cells), the table
   stays within 48 rem, so on a very wide window (1920 px) a two-column
   form's figures (B01a, B02) sit near their lines. Its box hugs it from
   640 px (box-hug). A wider form keeps its width. Without :has() support
   the rule doesn't apply and the form keeps today's width: nothing
   breaks. */
.form-lines:not(:has(tr > :nth-child(8))) {
  max-width: 48rem;
}
</style>
