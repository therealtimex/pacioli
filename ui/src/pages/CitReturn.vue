<script setup lang="ts">
/**
 * issue 109 part 3 (ui r144): Vietnam's annual corporate income tax return,
 * 03/TNDN, a read-only preview from `GET /api/view/cit-return`
 * (agent-tools get_cit_return, agent r184). The owner states what the books
 * don't mark: the expense accounts that aren't deductible ([B4]), a rate
 * other than the general 20%, an earlier year's tax booked in Q1. They
 * live in the address, so a reload reads the same once. A year before
 * 2026, or a fiscal year not from 1 January, is said in words without a
 * read. The preview sentence is always on top; Print and CSV as the VAT
 * return.
 *
 * ui r188 (issue 111 P3, core2 r184): a company with related parties
 * also ticks the accounts that hold loan interest (635) and the interest
 * it earned (515), for the interest cap's block. The lists show once a
 * read says the company has related parties, or the address names some.
 *
 * issue 130 (task set2): the choices are saved. The form fills from the
 * owner's saved choices (`cit-return-choices`: the accounts per company,
 * the rate and the Q1 amount per year), with any the address names laid
 * over them for that view only (a link, the gallery). The owner's "Save and
 * show" saves what differs (one approver action) and puts only the year in
 * the address; a named approver's or a viewer's "Show" puts what differs
 * in the address, as before. Each field's tag says where its value is
 * from: saved, from the link, or changed and not applied yet.
 *
 * Task ga4 (G3 area 3 part 2, issue 150): the Report template, as the VAT
 * return's page: PageHeader (CSV and Print once there's a return), the
 * preview an attention right under it, above the choices and every figure
 * (lead's OK, Q2); a link's choices, a type this return isn't read for and
 * "only the owner saves" are notes; the form, its save and its refusals
 * unchanged; the return in StateBlock.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { linkMayOpen } from '../lib/credentials';
import { isNamedApprover, isOwnerSignIn, session, t } from '../lib/session';
import { today } from '../lib/format';
import { hasOwnerMenu } from '../lib/nav';
import { ownerAct } from '../lib/companies';
import { api, handleError, token } from '../lib/useApi';
import { useAnswerPurchase } from '../lib/answerPurchase';
import { usePageLook } from '../lib/pageLook';
import { useLoad } from '../lib/useLoad';
import {
  CIT_RETURN_FIRST_YEAR,
  citChoicesToSave,
  citChoiceTag,
  citLinkKeys,
  citReturnCsv,
  citReturnFormOf,
  citReturnSentOf,
  citSaveFieldProblem,
  citViewOnlyQuery,
  citReturnFieldProblem,
  citReturnFileName,
  citReturnInputsOf,
  citReturnQuery,
  citReturnRefusalKey,
  citYearLink,
  citFirstYear,
  citYearRefusal,
  CIT_YEAR_TRY_NEXT,
  citReturnHiddenType,
  type CitChoiceKey,
  type CitReturn,
  type CitReturnInputs,
  type SavedCitReturnChoices,
} from '../lib/citReturn';
import { formTypeRefusal } from '../lib/organizationType';
import MissingVndRates from '../components/MissingVndRates.vue';
import { amt } from '../lib/format';
import { errorWords } from '../lib/pageState';
import { reportState, reportsBack } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Notice from '../components/ui/Notice.vue';
import VatMethodNote from '../components/VatMethodNote.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Button from '../components/ui/Button.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import CitTrueUp from '../components/CitTrueUp.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import CsvButton from '../components/CsvButton.vue';
import EarlierReturns from '../components/EarlierReturns.vue';
import CitReturnSheet from '../components/CitReturnSheet.vue';

const foreignBooks = computed(() => !!session.company?.currency && session.company.currency !== 'VND');
const q1Limit = ref<string | null>(null);
const missingRates = ref<{ referenceType?: string; referenceName: string; date?: string }[]>([]);
async function showMissing(err: unknown) {
  const details = (err as { details?: { reason?: string; documents?: typeof missingRates.value } }).details;
  if (details?.reason !== 'VND_RATE_MISSING') return false;
  missingRates.value = details.documents ?? [];
  await nextTick();
  setTimeout(() => document.getElementById('cit-missing-rates')?.focus(), 0);
  return true;
}
const route = useRoute();
const router = useRouter();

/**
 * The last year ended, else this one (2026 at the earliest). Issue 116
 * piece 5 (Product/UX S2-1): this year when the last one ended can't be
 * given for the company's circular or type (`tryNextYear`).
 */
const tryNextYear = ref(false);
const thisYear = () => today().slice(0, 4);
/** Product/UX S3-2: from the year the books start, 2026 at the earliest. */
const firstYear = () =>
  citFirstYear(CIT_RETURN_FIRST_YEAR, session.companyView?.booksStart, thisYear());
const defaultYear = () =>
  tryNextYear.value
    ? thisYear()
    : String(Math.max(firstYear(), Number(thisYear()) - 1));
const years = computed(() => {
  const out: string[] = [];
  for (let y = Number(today().slice(0, 4)); y >= firstYear(); y--)
    out.push(String(y));
  return out;
});

const fromAddress = () => {
  const i = citReturnInputsOf(route.query);
  return { ...i, year: i.year || defaultYear() };
};
/**
 * What can't be read, said without a read: a year before 2026 in the
 * address, or a fiscal year that doesn't start on 1 January.
 */
const notAskedReason = computed(() => {
  const y = fromAddress().year;
  if (/^\d{4}$/.test(y) && Number(y) < CIT_RETURN_FIRST_YEAR)
    return 'formNotVerified';
  const start = session.companyView?.fiscalYearStart ?? '';
  if (/^\d{4}-\d{2}-\d{2}/.test(start) && start.slice(5, 10) !== '01-01')
    return 'calendarYearOnly';
  return '';
});
const notAsked = computed(() =>
  notAskedReason.value
    ? t(`citReturn.refused.${notAskedReason.value}`, {
        year: fromAddress().year,
      })
    : ''
);
/**
 * Issue 116 piece 5 (Product/UX S2-2): the server's reason the whole year
 * has no return. With one (or a year said without a read), the form is
 * the year and Show alone, which saves nothing.
 */
const yearRefusal = ref<string | null>(null);
const wholeYear = computed(() => notAskedReason.value || yearRefusal.value);
/** Product/UX Q1: the way on from the refused year, if there's one. */
const yearLink = computed(() =>
  citYearLink(
    wholeYear.value || null,
    fromAddress().year,
    thisYear(),
    // Issue 247: a link into Settings' tax group row is the owner's.
    (page) => linkMayOpen(session.role, isNamedApprover(), page)
  )
);
/**
 * ui r148a (Product/UX 112b S2): a household business isn't read here: said
 * in the page's words, with no form and no read. A micro-enterprise is read
 * from its own B02-DNSN since issue 116 piece 5. `typeRefused` is the same
 * from the server (the type changed under the page).
 */
const typeRefused = ref<string | null>(null);
const hidden = computed(
  () => citReturnHiddenType(session.companyView?.organizationType) ?? typeRefused.value
);
/** The choices the address names (laid over the saved ones). */
const linkKeys = computed(() => citLinkKeys(route.query));
/** What the address asks for: the view's query (the rest is saved). */
const asked = computed(() => {
  if (hidden.value || notAsked.value) return null;
  const q = citReturnQuery(fromAddress(), linkKeys.value);
  return 'query' in q ? q.query : null;
});

/**
 * issue 130: the owner's saved choices, by year (the accounts are the
 * company's, the same in each). Unread (or a year not read): none, and the
 * view still reads them itself.
 */
const savedByYear = ref<Record<string, SavedCitReturnChoices | null>>({});
const revenueMethodByYear = ref<Record<string, boolean | null>>({});
const choiceReadFailedByYear = ref<Record<string, boolean>>({});
const comparisonStatus = computed(() => revenueMethodByYear.value[fromAddress().year] ?? null);
const choiceReadFailed = computed(() => !!choiceReadFailedByYear.value[fromAddress().year]);
const readableYear = (y: string) =>
  /^\d{4}$/.test(y) && Number(y) >= CIT_RETURN_FIRST_YEAR;
/** Issue 284: a year's newest read counts, also for who asked before it. */
const savedAsk: Record<string, number> = {};
const savedRead: Record<string, Promise<void>> = {};
function loadSaved(year: string, again = false): Promise<void> {
  if (!again && year in savedByYear.value) return Promise.resolve();
  const ask = (savedAsk[year] = (savedAsk[year] ?? 0) + 1);
  return (savedRead[year] = readSaved(year, ask));
}
interface SavedChoices {
  got: SavedCitReturnChoices | null;
  revenueMethod: boolean | null;
  choiceReadFailed: boolean;
}
async function askSaved(year: string): Promise<SavedChoices> {
  let got: SavedCitReturnChoices | null = null;
  let revenueMethod: boolean | null = null;
  let choiceReadFailed = false;
  if (
    readableYear(year) &&
    !citReturnHiddenType(session.companyView?.organizationType)
  )
    try {
      const data = await api.view<{
        citReturnChoices: SavedCitReturnChoices;
        cooperativeRevenueMethodAttested: boolean;
      }>(token(), 'cit-return-choices', { year });
      got = data.citReturnChoices;
      if (typeof data.cooperativeRevenueMethodAttested !== 'boolean')
        throw new Error('The annual tax method could not be read.');
      revenueMethod = data.cooperativeRevenueMethodAttested;
    } catch {
      got = null;
      choiceReadFailed = true;
    }
  return { got, revenueMethod, choiceReadFailed };
}
async function readSaved(year: string, ask: number): Promise<void> {
  const answer = await askSaved(year);
  if (savedAsk[year] !== ask) return savedRead[year];
  putSaved(year, answer);
}
function putSaved(
  year: string,
  { got, revenueMethod, choiceReadFailed }: SavedChoices
) {
  savedByYear.value = { ...savedByYear.value, [year]: got };
  revenueMethodByYear.value = { ...revenueMethodByYear.value, [year]: revenueMethod };
  choiceReadFailedByYear.value = { ...choiceReadFailedByYear.value, [year]: choiceReadFailed };
}
function retryChoiceRead() {
  void loadSaved(fromAddress().year, true);
}
const savedOf = (year: string) => savedByYear.value[year] ?? null;
/** The form as the address's view uses it: saved, the link laid over. */
const applied = computed(() =>
  citReturnFormOf(
    fromAddress().year,
    savedOf(fromAddress().year),
    route.query
  )
);
const owner = computed(() => isOwnerSignIn());
/** The form, from the saved choices and the address; applied by "Show". */
const form = ref<CitReturnInputs>(fromAddress());
/** Each field's tag: saved, from the link, or changed and not applied. */
const tagOf = (k: CitChoiceKey) => {
  const tag = citChoiceTag(
    k,
    form.value,
    applied.value,
    savedOf(form.value.year),
    linkKeys.value
  );
  return tag ? t(`citReturn.choices.tag${cap1(tag)}`) : '';
};
/**
 * Product/UX set2 S4-1: a tag is its field's description, not part of its
 * name (it changes as the owner types).
 */
const describedBy = (k: CitChoiceKey, help: string) =>
  tagOf(k) ? `${help} cit-return-tag-${k}` : help;
/** The link's choices, named, for the note above the form. */
const linkWords = computed(() =>
  linkKeys.value.map((k) => t(`citReturn.choices.name.${k}`)).join(', ')
);
/** After a save: said once, until the form changes again. */
const savedNotice = ref(false);
const saveFailed = ref('');
const saving = ref(false);
/**
 * A year picked in the form: its own saved rate and Q1 amount, but not over
 * what was typed while they were on their way.
 */
async function fillYear(y: string) {
  const { rate, priorYearInQ1 } = form.value;
  await loadSaved(y);
  if (form.value.year !== y) return;
  const from =
    y === fromAddress().year
      ? applied.value
      : citReturnFormOf(y, savedOf(y), {});
  const now = form.value;
  form.value = {
    ...now,
    rate: now.rate === rate ? from.rate : now.rate,
    priorYearInQ1:
      now.priorYearInQ1 === priorYearInQ1
        ? from.priorYearInQ1
        : now.priorYearInQ1,
  };
}
/** Issue 284: Show waits for it: until then the form has another year's. */
let filled: Promise<void> | null = null;
watch(
  () => form.value.year,
  (y, before) => {
    if (before && readableYear(y)) filled = fillYear(y);
  }
);
async function yearFilled() {
  await nextTick();
  for (let f = filled; f; f = filled) {
    await f;
    if (f === filled) filled = null;
  }
}
const problems = ref<Partial<Record<keyof CitReturnInputs, string>>>({});
/** A non-deductible account the view refused, by its code. */
const refusedCode = ref('');

/**
 * The chart's expense accounts with a number, for [B4]: not 821, the CIT
 * expense, nor those under it. [A1] is profit before tax (B02-DNN line
 * 50), so 821 was never deducted, and adding it back would add tax that
 * isn't owed (Product/UX r144 S2).
 */
const isCitExpense = (code: string) => code.startsWith('821');
interface ExpenseAccount {
  name: string;
  accountNumber: string | null;
  level: number;
  disabled?: boolean;
}
const chart = useLoad<ExpenseAccount[]>(async () => {
  const out = await api.view<{ chart: { accounts: ExpenseAccount[] } }>(
    token(),
    'accounts',
    { rootType: 'Expense', includeDisabled: 'false' }
  );
  return out.chart.accounts.filter(
    (a) => a.accountNumber && !isCitExpense(a.accountNumber)
  );
});
if (!citReturnHiddenType(session.companyView?.organizationType))
  void chart.load();
const top = computed(() =>
  Math.min(...(chart.data.value ?? []).map((a) => a.level), 0)
);
/** "811 Chi phí khác"; a name that starts with its code, as it is. */
const accountWords = (a: ExpenseAccount) =>
  !a.accountNumber || a.name.startsWith(a.accountNumber)
    ? a.name
    : `${a.accountNumber} ${a.name}`;
/** Codes in the address the chart doesn't list (kept, and shown). */
const otherCodes = computed(() =>
  form.value.nonDeductibleAccounts.filter(
    (c) => !(chart.data.value ?? []).some((a) => a.accountNumber === c)
  )
);
type AccountList =
  | 'nonDeductibleAccounts'
  | 'interestAccounts'
  | 'interestIncomeAccounts';
function toggleAccount(code: string, on: boolean, list: AccountList) {
  const now = form.value[list].filter((c) => c !== code);
  form.value[list] = on ? [...now, code] : now;
  problems.value = { ...problems.value, [list]: undefined };
}
/**
 * Issue 116 follow-up (Product/UX S3-3): an owner's menu has no chart, so
 * the account lists start closed for one, under a line saying what's
 * ticked; open with a problem. Anyone else sees them open.
 */
const folds = computed(hasOwnerMenu);
/**
 * Verifier v35 S3-1: a fold stays open once a problem opened it (ticking
 * an account clears the problem, not the fold); only its summary closes
 * it, and a new problem opens it again.
 */
const opened = ref<Partial<Record<AccountList, boolean>>>({});
watch(problems, (now) => {
  for (const list of [
    'nonDeductibleAccounts',
    'interestAccounts',
    'interestIncomeAccounts',
  ] as const)
    if (now[list]) opened.value = { ...opened.value, [list]: true };
});
function onFold(list: AccountList, e: Event) {
  const open = (e.target as HTMLDetailsElement).open;
  if (opened.value[list] !== open)
    opened.value = { ...opened.value, [list]: open };
}
const tickedWords = (list: AccountList) =>
  form.value[list].length
    ? t('citReturn.ticked', { codes: form.value[list].join(', ') })
    : t('citReturn.tickedNone');
/**
 * Product/UX r188 S3: codes the address named that the list doesn't hold
 * (an agent's wrong link) can't be unticked; this drops them and shows the
 * return again.
 */
async function leaveOut(list: AccountList, codes: string[]) {
  form.value[list] = form.value[list].filter((c) => !codes.includes(c));
  problems.value = { ...problems.value, [list]: undefined };
  await show();
  await nextTick();
  // Product/UX v111 S3: the pressed button is gone; keep the owner where
  // they were (a field Show refused already has focus): the next "Leave
  // out", else the cleaned list's first checkbox.
  const at = document.activeElement;
  if (at && at !== document.body) return;
  const box = list === 'nonDeductibleAccounts' ? 'accounts' : list;
  (
    document.querySelector<HTMLElement>('[data-test=cit-return-leave-out]') ??
    document.querySelector<HTMLElement>(
      `[data-test=cit-return-${box}] input[type=checkbox]`
    )
  )?.focus();
}

/**
 * The last return shown: a field the view refuses keeps it on the page,
 * under the field's words (Product/UX r144 S3-1).
 */
let lastRet: CitReturn | null = null;
const view = useLoad<{ ret: CitReturn } | { refused: string }>(async () => {
  const sent = asked.value;
  if (!sent) return { refused: '' };
  missingRates.value = [];
  try {
    const out = await api.view<{ citReturn: CitReturn }>(
      token(),
      'cit-return',
      sent
    );
    lastRet = out.citReturn;
    typeRefused.value = null;
    yearRefusal.value = null;
    return { ret: out.citReturn };
  } catch (err) {
    if (await showMissing(err)) { lastRet = null; return { refused: '' }; }
    q1Limit.value = (err as { details?: { q1SetAsideVnd?: string } }).details?.q1SetAsideVnd ?? null;
    const type = formTypeRefusal(err);
    if (type) {
      lastRet = null;
      typeRefused.value = type;
      return { refused: '' };
    }
    const refused = citReturnRefusalKey(err, owner.value);
    if (refused) {
      lastRet = null;
      const reason = citYearRefusal(err);
      // Product/UX S2-1: opened with no year, on one the company can't
      // have: this year instead (its own read follows).
      if (
        reason &&
        CIT_YEAR_TRY_NEXT.includes(reason) &&
        !citReturnInputsOf(route.query).year &&
        !tryNextYear.value &&
        sent.year !== thisYear()
      ) {
        tryNextYear.value = true;
        return { refused: '' };
      }
      yearRefusal.value = reason;
      return { refused: t(refused, { year: sent.year ?? '' }) };
    }
    // A field the view refused: the rate, or an account named.
    // issue 130: the lists the view read (saved, or the link's).
    const at = citReturnFieldProblem(err, citReturnSentOf(applied.value));
    if (at) {
      problems.value = { [at.field]: at.key };
      refusedCode.value = at.code ?? '';
      return lastRet ? { ret: lastRet } : { refused: '' };
    }
    throw err;
  }
});
useAnswerPurchase(() => view.load({ keep: true }));
const ret = computed(() =>
  view.data.value && 'ret' in view.data.value ? view.data.value.ret : null
);
const refused = computed(
  () =>
    notAsked.value ||
    (view.data.value && 'refused' in view.data.value
      ? view.data.value.refused
      : '')
);

/**
 * ui r188: the interest cap's two lists, 635's accounts and 515's (an
 * account takes its sub-accounts, as in the view). Shown for a company
 * the last read gave the block, or when the address names some.
 */
const income = useLoad<ExpenseAccount[]>(async () => {
  const out = await api.view<{ chart: { accounts: ExpenseAccount[] } }>(
    token(),
    'accounts',
    { rootType: 'Income', includeDisabled: 'false' }
  );
  return out.chart.accounts.filter((a) => a.accountNumber);
});
/** "interestAccounts" → "InterestAccounts", for the list's own key. */
const cap1 = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const showInterest = computed(() => {
  const a = applied.value;
  return (
    !hidden.value &&
    (!!ret.value?.interestCap ||
      a.interestAccounts.length > 0 ||
      a.interestIncomeAccounts.length > 0)
  );
});
watch(
  showInterest,
  (on) => {
    if (on && !income.data.value && !income.loading.value) void income.load();
  },
  { immediate: true }
);
const interestLists = computed(() =>
  (
    [
      ['interestAccounts', '635', chart],
      ['interestIncomeAccounts', '515', income],
    ] as const
  ).map(([field, parent, from]) => {
    const accounts = (from.data.value ?? []).filter((a) =>
      (a.accountNumber ?? '').startsWith(parent)
    );
    return {
      field,
      parent,
      loading: from.loading.value && !from.data.value,
      unread: !!from.error.value,
      accounts,
      top: Math.min(...accounts.map((a) => a.level), 0),
      other: form.value[field].filter(
        (c) => !accounts.some((a) => a.accountNumber === c)
      ),
    };
  })
);

async function focusProblem() {
  await nextTick();
  document
    .querySelector<HTMLElement>('[data-test=cit-return-form] [aria-invalid=true]')
    ?.focus();
}

/**
 * Check the form. The owner: save what differs from the saved choices,
 * then show the return with only the year in the address. Anyone else (or
 * a save refused for another reason): what differs goes in the address,
 * for this view only. Or say why not, at the field.
 */
async function show() {
  // Product/UX set2 S3-2: the button stays focusable while saving
  // (aria-disabled), so a second press is ignored here.
  if (saving.value) return;
  await yearFilled();
  const q = citReturnQuery(form.value);
  if ('problems' in q) {
    problems.value = q.problems;
    return focusProblem();
  }
  problems.value = {};
  refusedCode.value = '';
  savedNotice.value = false;
  saveFailed.value = '';
  const y = form.value.year;
  const pressed = JSON.stringify(form.value);
  // Product/UX S2-2: a year with no return: Show reads the chosen year,
  // saving nothing.
  if (wholeYear.value) {
    const only = { year: y };
    if (JSON.stringify(only) === JSON.stringify(route.query))
      return void view.load();
    return void router.replace({ query: only });
  }
  await loadSaved(y);
  if (saving.value) return;
  let next: Record<string, string> | null = null;
  if (owner.value) {
    const body = citChoicesToSave(form.value, savedOf(y));
    if (body) {
      saving.value = true;
      try {
        await api.setApprovalSettings(token(), {
          citReturnChoices: body,
          ...ownerAct(session.name, t('citReturn.choices.reason')),
        });
        await loadSaved(y, true);
        savedNotice.value = true;
      } catch (err) {
        const at = citSaveFieldProblem(err, form.value);
        if (at) {
          problems.value = { [at.field]: at.key };
          refusedCode.value = at.code ?? '';
          return focusProblem();
        }
        saveFailed.value = handleError(err);
      } finally {
        saving.value = false;
      }
    }
    if (!saveFailed.value) next = { year: y };
  }
  next ??= citViewOnlyQuery(form.value, savedOf(y));
  if (JSON.stringify(next) === JSON.stringify(route.query))
    return void view.load();
  typedSince = JSON.stringify(form.value) !== pressed;
  // Issue 284: Show reads, also where only the year joins the address.
  lastAsked = null;
  void router.replace({ query: next });
}

/** issue 130: drop the link's choices; the saved ones are used again. */
async function useSaved() {
  const first = linkKeys.value[0];
  savedNotice.value = false;
  saveFailed.value = '';
  await router.replace({ query: { year: fromAddress().year } });
  // Product/UX set2 S3-2: the button goes with its note; focus moves to the
  // first field the link had set, now tagged "Saved".
  await nextTick();
  if (first)
    document
      .querySelector<HTMLElement>(
        `[data-test=cit-return-form] [data-field=${first}] input`
      )
      ?.focus();
}

/**
 * One read per question: on open with one in the address, then by value.
 * Every new address (Show, or a link to another) puts its own values in
 * the form and clears the last one's refusal at the fields; an address
 * whose question isn't valid (rate=0) says why at its fields, without a
 * read (verifier-2 r101 S3-1: it said nothing, and the next such address
 * didn't refill the form, since `asked` stayed null).
 */
let lastAsked: string | null = null;
/** Issue 284: ticked or typed while Show was saving: the form keeps it. */
let typedSince = false;
watch(
  () => JSON.stringify([route.query, asked.value]),
  async () => {
    // issue 130: the saved choices first, so the form is the view's; then
    // the read (a field it refuses is marked after the form is filled).
    const wanted = JSON.stringify(route.query);
    const keep = typedSince;
    typedSince = false;
    await loadSaved(fromAddress().year);
    if (JSON.stringify(route.query) !== wanted) return;
    if (!keep) {
      form.value = JSON.parse(JSON.stringify(applied.value)) as CitReturnInputs;
      const q = citReturnQuery(form.value);
      problems.value = !notAsked.value && 'problems' in q ? q.problems : {};
    }
    refusedCode.value = '';
    const now = JSON.stringify(asked.value);
    if (now === lastAsked) return;
    lastAsked = now;
    if (asked.value) void view.load();
    else {
      lastRet = null;
      view.data.value = null;
    }
  },
  { immediate: true }
);

/**
 * Issue 284: the saved choices are read again with the return, so its figures
 * and the fields are of one moment. The form takes them where it had the ones
 * from before.
 */
usePageLook({
  shown: () => savedByYear.value[fromAddress().year] ?? null,
  loading: () => saving.value,
  async again() {
    const year = fromAddress().year;
    const ask = savedAsk[year];
    const answer = await askSaved(year);
    if (answer.choiceReadFailed) return;
    return () => {
      if (savedAsk[year] !== ask || saving.value) return;
      const before = JSON.stringify(applied.value);
      putSaved(year, answer);
      if (JSON.stringify(form.value) === before)
        form.value = JSON.parse(JSON.stringify(applied.value)) as CitReturnInputs;
    };
  },
});

/** Nothing asked (a year said in words, a field to fix): no read to wait for. */
const block = computed(() =>
  asked.value
    ? reportState({ data: view.data.value, error: view.error.value })
    : 'ready'
);

function csv() {
  return Promise.resolve(ret.value ? citReturnCsv(ret.value) : undefined);
}
const PRINTING = 'cit-return-printing';
const donePrinting = () => document.body.classList.remove(PRINTING);
function print() {
  document.body.classList.add(PRINTING);
  window.addEventListener('afterprint', donePrinting, { once: true });
  window.print();
}
onBeforeUnmount(donePrinting);
</script>

<template>
  <main class="cit-return p-3 sm:p-6 space-y-4" data-test="cit-return">
    <PageHeader :title="t('citReturn.title')" :back="reportsBack()">
      <template v-if="ret && !notAsked && !hidden && comparisonStatus === false" #actions>
        <CsvButton :fetch-csv="csv" :file-name="citReturnFileName(ret)" />
        <Button
          variant="outline"
          size="sm"
          data-test="cit-return-print"
          @click="print"
          >{{ t('vatReturn.print') }}</Button
        >
      </template>
      <!-- issue 287: read before Download and Print. -->
      <template v-if="ret?.vatMethodNotSaved" #notice>
        <VatMethodNote about="cit" :before="ret.vatMethodNotSaved.before" />
      </template>
    </PageHeader>
    <!-- Issue 361: changed outside Pacioli, dated by then. -->
    <BooksChangedNotice v-if="ret" :up-to="ret.period.to" />
    <Notice v-if="!hidden" level="attention" data-test="cit-return-preview">{{
      t('vatReturn.preview')
    }}</Notice>

    <Notice
      v-if="comparisonStatus === true"
      level="attention"
      data-test="cit-return-profit-method-comparison"
    >{{ t('coopRevenue.profitDestination') }}</Notice>

    <Notice
      v-if="!hidden && readableYear(fromAddress().year) && comparisonStatus === null"
      level="attention"
      data-test="cit-return-method-unknown"
    >{{ t(choiceReadFailed ? 'coopRevenue.profitStatusFailed' : 'coopRevenue.profitStatusChecking') }}
      <template v-if="choiceReadFailed" #action>
        <Button type="button" variant="outline" size="sm" data-test="cit-return-method-retry" @click="retryChoiceRead">{{ t('coopRevenue.profitStatusRetry') }}</Button>
      </template>
    </Notice>

    <!-- ui r148a: a type this return isn't read for: words, no form. -->
    <Notice v-if="hidden" level="note" data-test="cit-return-hidden-chart">
      {{ t(`cit.hiddenChart.${hidden}`) }}
      <template v-if="hidden !== 'another'" #action>
        <router-link
          class="link"
          :to="{
            name: hidden === 'household' ? 'household' : 'accounting-books',
          }"
          data-test="cit-return-hidden-chart-link"
          >{{
            t(
              hidden === 'household'
                ? 'forms.householdLink'
                : 'forms.booksLinkPlain'
            )
          }}</router-link
        >
      </template>
    </Notice>

    <!-- issue 130: a link's choices are for this view only. -->
    <Notice
      v-if="!hidden && linkKeys.length"
      level="note"
      data-test="cit-return-from-link"
    >
      {{ t('citReturn.choices.fromLink', { list: linkWords }) }}
      <template #action>
        <Button
          type="button"
          variant="link"
          size="sm"
          data-test="cit-return-use-saved"
          @click="useSaved"
          >{{ t('citReturn.choices.useSaved') }}</Button
        >
      </template>
    </Notice>

    <form
      v-if="!hidden && (comparisonStatus !== null || !readableYear(fromAddress().year))"
      class="grid gap-4 sm:grid-cols-2"
      :class="comparisonStatus === true ? 'rounded-lg border border-border p-4' : ''"
      data-test="cit-return-form"
      novalidate
      @submit.prevent="show"
    >
      <h2 v-if="comparisonStatus === true" class="text-lg font-semibold sm:col-span-2" data-test="cit-return-comparison-form-title">{{ t('coopRevenue.profitFormTitle') }}</h2>
      <div class="space-y-1">
        <Label for="cit-return-year">{{ t('vatReturn.year') }}</Label>
        <Select
          id="cit-return-year"
          v-model="form.year"
          data-test="cit-return-year-input"
        >
          <!-- A year the page doesn't offer (2019 in the address): not
               shown as 2026 under a message about 2019 (Product/UX r146
               S4-3). -->
          <option
            v-if="!years.includes(form.year)"
            :value="form.year"
            :disabled="true"
            data-test="cit-return-year-choose"
          >
            {{ t('citReturn.chooseYear', { first: firstYear() }) }}
          </option>
          <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
        </Select>
      </div>
      <!-- issue 116 piece 5 (Product/UX S2-2): a year with no return: the
           year and Show alone. -->
      <div v-if="!wholeYear" class="space-y-1" data-field="rate">
        <Label for="cit-return-rate">{{ t('citReturn.rate') }}</Label>
        <p
          v-if="tagOf('rate')"
          id="cit-return-tag-rate"
          class="text-xs text-text-muted"
          data-test="cit-return-tag-rate"
        >
          {{ tagOf('rate') }}
        </p>
        <Input
          id="cit-return-rate"
          v-model="form.rate"
          inputmode="decimal"
          autocomplete="off"
          class="max-w-[10rem]"
          :aria-invalid="!!problems.rate"
          :aria-describedby="describedBy('rate', 'cit-return-rate-help')"
          data-test="cit-return-rate"
          @input="problems = { ...problems, rate: undefined }"
        />
        <HelpText id="cit-return-rate-help">{{
          t('citReturn.rateHelp')
        }}</HelpText>
        <FieldError v-if="problems.rate" field="rate">{{
          t(problems.rate)
        }}</FieldError>
      </div>
      <fieldset
        v-if="!wholeYear"
        class="space-y-1 sm:col-span-2"
        data-field="nonDeductibleAccounts"
        :aria-invalid="!!problems.nonDeductibleAccounts"
        :aria-describedby="
          describedBy('nonDeductibleAccounts', 'cit-return-accounts-help')
        "
        data-test="cit-return-accounts"
      >
        <legend class="text-sm font-medium">
          {{ t('citReturn.accounts') }}
        </legend>
        <p
          v-if="tagOf('nonDeductibleAccounts')"
          id="cit-return-tag-nonDeductibleAccounts"
          class="text-xs text-text-muted"
          data-test="cit-return-tag-nonDeductibleAccounts"
        >
          {{ tagOf('nonDeductibleAccounts') }}
        </p>
        <HelpText id="cit-return-accounts-help">{{
          t('citReturn.accountsHelp')
        }}</HelpText>
        <p
          v-if="chart.loading.value && !chart.data.value"
          class="text-sm text-text-muted"
        >
          {{ t('app.loading') }}
        </p>
        <p
          v-else-if="chart.error.value"
          class="text-sm text-text-muted"
          data-test="cit-return-accounts-unread"
        >
          {{ t('citReturn.accountsUnread') }}
        </p>
        <p
          v-else-if="!(chart.data.value ?? []).length"
          class="text-sm text-text-muted"
          data-test="cit-return-accounts-none"
        >
          {{ t('citReturn.accountsNone') }}
        </p>
        <component
          :is="folds ? 'details' : 'div'"
          v-else
          :open="folds ? !!opened.nonDeductibleAccounts : undefined"
          data-test="cit-return-fold-nonDeductibleAccounts"
          @toggle="onFold('nonDeductibleAccounts', $event)"
        >
          <summary v-if="folds" class="link cursor-pointer text-sm">
            {{ tickedWords('nonDeductibleAccounts') }}
          </summary>
          <div
            class="
              max-h-64
              overflow-y-auto
              scroll-reveal
              rounded
              border border-border
              p-2
            "
          >
            <label
              v-for="a in chart.data.value"
              :key="a.name"
              class="flex items-start gap-2 py-0.5 text-sm"
              :style="{ paddingInlineStart: `${(a.level - top) * 1}rem` }"
              :data-code="a.accountNumber"
              data-test="cit-return-account"
            >
              <input
                type="checkbox"
                class="mt-1"
                :checked="
                  form.nonDeductibleAccounts.includes(a.accountNumber ?? '')
                "
                @change="
                  toggleAccount(
                    a.accountNumber ?? '',
                    ($event.target as HTMLInputElement).checked,
                    'nonDeductibleAccounts'
                  )
                "
              />
              <span class="wrap-anywhere">{{ accountWords(a) }}</span>
            </label>
          </div>
        </component>
        <p
          v-if="otherCodes.length && chart.data.value"
          class="flex flex-wrap items-center gap-2 text-sm"
          data-test="cit-return-accounts-other"
        >
          <span>{{
            t('citReturn.accountsOther', { list: otherCodes.join(', ') })
          }}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-test="cit-return-leave-out"
            @click="void leaveOut('nonDeductibleAccounts', otherCodes)"
            >{{
              t('citReturn.leaveOut', { list: otherCodes.join(', ') })
            }}</Button
          >
        </p>
        <FieldError
          v-if="problems.nonDeductibleAccounts"
          field="nonDeductibleAccounts"
          data-test="cit-return-accounts-problem"
          >{{
            t(problems.nonDeductibleAccounts, { code: refusedCode })
          }}</FieldError
        >
      </fieldset>
      <!-- ui r188: the interest cap's accounts, B4's way. -->
      <template v-if="showInterest && !wholeYear">
        <fieldset
          v-for="l in interestLists"
          :key="l.field"
          class="space-y-1 sm:col-span-2"
          :data-field="l.field"
          :aria-invalid="!!problems[l.field]"
          :aria-describedby="describedBy(l.field, `cit-return-${l.field}-help`)"
          :data-test="`cit-return-${l.field}`"
        >
          <legend class="text-sm font-medium">
            {{ t(`citReturn.interest.${l.field}`) }}
          </legend>
          <p
            v-if="tagOf(l.field)"
            :id="`cit-return-tag-${l.field}`"
            class="text-xs text-text-muted"
            :data-test="`cit-return-tag-${l.field}`"
          >
            {{ tagOf(l.field) }}
          </p>
          <HelpText :id="`cit-return-${l.field}-help`">{{
            t(`citReturn.interest.${l.field}Help`)
          }}</HelpText>
          <p v-if="l.loading" class="text-sm text-text-muted">
            {{ t('app.loading') }}
          </p>
          <p
            v-else-if="l.unread"
            class="text-sm text-text-muted"
            data-test="cit-return-interest-unread"
          >
            {{ t('citReturn.accountsUnread') }}
          </p>
          <p
            v-else-if="!l.accounts.length"
            class="text-sm text-text-muted"
            data-test="cit-return-interest-none"
          >
            {{ t(`citReturn.interest.noAccount${cap1(l.field)}`) }}
          </p>
          <component
            :is="folds ? 'details' : 'div'"
            v-else
            :open="folds ? !!opened[l.field] : undefined"
            :data-test="`cit-return-fold-${l.field}`"
            @toggle="onFold(l.field, $event)"
          >
            <summary v-if="folds" class="link cursor-pointer text-sm">
              {{ tickedWords(l.field) }}
            </summary>
            <div
              class="
                max-h-48
                overflow-y-auto
                scroll-reveal
                rounded
                border border-border
                p-2
              "
            >
              <label
                v-for="a in l.accounts"
                :key="a.name"
                class="flex items-start gap-2 py-0.5 text-sm"
                :style="{ paddingInlineStart: `${(a.level - l.top) * 1}rem` }"
                :data-code="a.accountNumber"
                data-test="cit-return-interest-account"
              >
                <input
                  type="checkbox"
                  class="mt-1"
                  :checked="form[l.field].includes(a.accountNumber ?? '')"
                  @change="
                    toggleAccount(
                      a.accountNumber ?? '',
                      ($event.target as HTMLInputElement).checked,
                      l.field
                    )
                  "
                />
                <span class="wrap-anywhere">{{ accountWords(a) }}</span>
              </label>
            </div>
          </component>
          <p
            v-if="l.accounts.length === 1"
            class="text-xs text-text-muted"
            data-test="cit-return-interest-single"
          >
            {{
              t(`citReturn.interest.single${cap1(l.field)}`, {
                code: l.accounts[0].accountNumber ?? '',
              })
            }}
          </p>
          <p
            v-if="l.other.length && !l.loading"
            class="flex flex-wrap items-center gap-2 text-sm"
            data-test="cit-return-interest-other"
          >
            <span>{{
              t('citReturn.accountsOther', { list: l.other.join(', ') })
            }}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-test="cit-return-leave-out"
              @click="void leaveOut(l.field, l.other)"
              >{{
                t('citReturn.leaveOut', { list: l.other.join(', ') })
              }}</Button
            >
          </p>
          <FieldError
            v-if="problems[l.field]"
            :field="l.field"
            data-test="cit-return-interest-problem"
            >{{ t(problems[l.field] ?? '', { code: refusedCode }) }}</FieldError
          >
        </fieldset>
      </template>
      <div v-if="!wholeYear" class="space-y-1" data-field="priorYearInQ1">
        <Label for="cit-return-priorYearInQ1">{{
          t('citQuarters.priorYearField') + (foreignBooks ? ' (VND)' : '')
        }}</Label>
        <p
          v-if="tagOf('priorYearInQ1')"
          id="cit-return-tag-priorYearInQ1"
          class="text-xs text-text-muted"
          data-test="cit-return-tag-priorYearInQ1"
        >
          {{ tagOf('priorYearInQ1') }}{{ foreignBooks ? ' · VND' : '' }}
        </p>
        <Input
          id="cit-return-priorYearInQ1"
          v-model="form.priorYearInQ1"
          inputmode="numeric"
          autocomplete="off"
          :aria-invalid="!!problems.priorYearInQ1"
          :aria-describedby="
            describedBy('priorYearInQ1', 'cit-return-priorYearInQ1-help')
          "
          data-test="cit-return-priorYearInQ1"
          @input="problems = { ...problems, priorYearInQ1: undefined }"
        />
        <HelpText id="cit-return-priorYearInQ1-help">{{
          foreignBooks
            ? t('citVnd.q1Help', {
                currency: session.company?.currency ?? '',
                amount:
                  q1Limit ?? ret?.q1SetAside
                    ? amt(q1Limit ?? ret?.q1SetAside ?? '0', 'VND')
                    : '—',
              })
            : t('citReturn.priorYearHelp')
        }}</HelpText>
        <FieldError v-if="problems.priorYearInQ1" field="priorYearInQ1">{{
          t(problems.priorYearInQ1) + (foreignBooks ? ' (VND)' : '')
        }}</FieldError>
      </div>
      <div class="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button
          type="button"
          :aria-disabled="saving ? 'true' : undefined"
          data-test="cit-return-show"
          @click="show"
          >{{
            comparisonStatus === true
              ? t(owner && !wholeYear ? 'coopRevenue.profitSaveShow' : 'coopRevenue.profitShow')
              : t(owner && !wholeYear ? 'citReturn.saveAndShow' : 'citReturn.show')
          }}</Button
        >
      </div>
      <Notice
        v-if="!owner && !wholeYear"
        level="note"
        class="sm:col-span-2"
        data-test="cit-return-not-owner"
        >{{ t('citReturn.choices.notOwner') }}</Notice
      >
      <!-- verifier set2 v1 S4-2: the live region stays mounted; its text
           comes and goes, so a screen reader announces it. -->
      <p
        role="status"
        class="text-sm sm:col-span-2"
        :class="{ 'sr-only': !savedNotice }"
      >
        <span v-if="savedNotice" data-test="cit-return-saved">{{
          t('citReturn.choices.saved')
        }}</span>
      </p>
      <Alert
        v-if="saveFailed"
        tone="error"
        class="sm:col-span-2"
        data-test="cit-return-save-failed"
        >{{ t('citReturn.choices.saveFailed', { why: saveFailed }) }}</Alert
      >
    </form>

    <!-- issue 235 round 4: the owner's 31 December true-up, beside the
         amount booked in the next year's first quarter; its own block, so
         the return's view never reads it. -->
    <CitTrueUp
      v-if="!hidden && comparisonStatus === false && !wholeYear && readableYear(fromAddress().year)"
      :year="fromAddress().year"
      :saved="savedOf(fromAddress().year)?.yearEndTrueUp ?? null"
      :owner="owner"
      @saved="loadSaved(fromAddress().year, true)"
    />

    <StateBlock
      v-if="!hidden"
      :state="block"
      :rows="8"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <div
        v-if="missingRates.length"
        id="cit-missing-rates"
        tabindex="-1"
        data-test="cit-missing-rates"
      >
        <MissingVndRates
          :documents="missingRates"
          :count="missingRates.length"
          :owner="isOwnerSignIn()"
          kind="cit-return"
          :period="asked?.year ?? fromAddress().year"
        />
      </div>
      <Notice v-if="refused" level="note" data-test="cit-return-refused">
        {{ refused }}
        <template v-if="yearLink" #action>
          <router-link
            class="link"
            :to="yearLink.to"
            data-test="cit-return-refused-link"
            >{{ t(yearLink.key, yearLink.params) }}</router-link
          >
        </template>
      </Notice>
      <CitReturnSheet
        v-if="ret && !notAsked && comparisonStatus !== null"
        :ret="ret"
        :comparison="comparisonStatus === true"
      >
        <template #earlier>
          <EarlierReturns
            :ret="ret"
            :owner="owner"
            @saved="view.load({ keep: true })"
          />
        </template>
      </CitReturnSheet>
    </StateBlock>
  </main>
</template>
