<script setup lang="ts">
/**
 * #35 month end: what is still open in a period (GET /api/view/period-close),
 * then close the books up to its last day, or reopen with a reason
 * (POST /api/approvals/period-lock, approver token only; agents cannot), and
 * the lock's audit history.
 *
 * The core decides: nothing dated on or before the lock date posts or is
 * cancelled (PERIOD_LOCKED). The page says what a change does before it is
 * sent, as the signed-in Human, with a required reason and an explicit
 * confirmation.
 *
 * Task ga7 (G3 area 8, issue 164): the List template, 48 rem. PageHeader
 * with Refresh (the lock and the check, read again); the lock read is the
 * page's StateBlock (loading; failed with Try again). The check stays its
 * own section with PeriodPicker (the period checked is the page's subject,
 * not a filter), in a StateBlock of its own: ready, an ok Alert; not
 * ready, an attention with its two decisions under it; each account the
 * statements leave out, an attention. The open lists stay whole (complete
 * counts, at most 500 each). The history: Pager 25 with a count
 * (Product/UX ga7 Q6), instead of Show more.
 */
import BooksChangedList from '../components/BooksChangedList.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import GoodsAcrossYearEndNotice from '../components/GoodsAcrossYearEndNotice.vue';
import RestStaysNotice from '../components/RestStaysNotice.vue';
import StockOffValueNotice from '../components/StockOffValueNotice.vue';
import LateBillsNotice from '../components/LateBillsNotice.vue';
import ForeignPaidTwiceNotice from '../components/ForeignPaidTwiceNotice.vue';
import RatesAfterReturnNotice from '../components/RatesAfterReturnNotice.vue';
import ReturnsWithoutGoodsNotice from '../components/ReturnsWithoutGoodsNotice.vue';
import SentForEachLineNotice from '../components/SentForEachLineNotice.vue';
import HeldTaxWrongNotice from '../components/HeldTaxWrongNotice.vue';
import RatesOfOneNotice from '../components/RatesOfOneNotice.vue';
import FreeGoodsNotice from '../components/FreeGoodsNotice.vue';
import OtherPriceNotice from '../components/OtherPriceNotice.vue';
import OpenAfterReturnsNotice from '../components/OpenAfterReturnsNotice.vue';
import PaidInAdvanceNotice from '../components/PaidInAdvanceNotice.vue';
import BacksWithoutNoteNotice from '../components/BacksWithoutNoteNotice.vue';
import MatchedGoodsNotice from '../components/MatchedGoodsNotice.vue';
import WaitingNotesNotice from '../components/WaitingNotesNotice.vue';
import WithdrawnAtCloseNotice from '../components/WithdrawnAtCloseNotice.vue';
import RaisedByReturnNotice from '../components/RaisedByReturnNotice.vue';
import ChangedInvoicesNotice from '../components/ChangedInvoicesNotice.vue';
import WrongAmountsNotice from '../components/WrongAmountsNotice.vue';
import YearStartNotice from '../components/YearStartNotice.vue';
import LinkedText from '../components/LinkedText.vue';
import WholeText from '../components/WholeText.vue';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ChangedAtClosing } from '../lib/booksCheck';
import { ownRefusal } from '../lib/api';
import {
  checkItems,
  correctedLater,
  readFirst,
  closeDefault,
  historyPage,
  lockBody,
  lockChange,
  lockReasonIssue,
  type PeriodCloseCheck,
  type PeriodLock,
  positionForm,
  warningAccount,
  type StatementWarning,
} from '../lib/periodClose';
import { reasonOf } from '../lib/booksCheck';
import { isCooperative } from '../lib/cooperative';
import {
  approvalStaleWords,
  type IncomeDistributionPageView,
} from '../lib/incomeDistribution';
import { serverWords, type ServerWords } from '../lib/assets';
import { refusalText } from '../lib/ownDraft';
import { isOwnerSignIn, isNamedApprover, session, t, tn } from '../lib/session';
import { hasOwnerMenu } from '../lib/nav';
import { plain } from '../lib/ownerWords';
import { focusAfter } from '../lib/focusHeading';
import { findingsPage, openKindsWords } from '../lib/controlFindings';
import { documentTypeName } from '../lib/docTypes';
import {
  amt,
  day,
  num,
  today,
  when,
} from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { errorWords } from '../lib/pageState';
import { useListPage } from '../lib/listPage';
import { reportState } from '../lib/reportPage';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Textarea from '../components/ui/Textarea.vue';
import PeriodPicker from '../components/PeriodPicker.vue';
import YearEndRates from '../components/YearEndRates.vue';

const route = useRoute();
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const lock = ref<PeriodLock | null>(null);
const lockError = ref('');
async function loadLock() {
  lockError.value = '';
  try {
    lock.value = (await api.periodLock(token())).periodLock;
  } catch (err) {
    lockError.value = handleError(err);
  }
}

/** The page's StateBlock: the lock read. A failed reread (Refresh, or
 *  after a lock change) is said too, not hidden behind the old lock
 *  (verifier ga7 v4 must 1; base showed it as an error Alert). */
const lockState = computed(() =>
  lockError.value ? 'error' : lock.value ? 'ready' : 'loading'
);

/** The period in the query, else the month after the lock (or last month). */
const period = computed<{ from: string; to: string } | null>(() => {
  const from = String(route.query.from ?? '');
  const to = String(route.query.to ?? '');
  if (ISO.test(from) && ISO.test(to) && from <= to) return { from, to };
  if (!lock.value) return null;
  return closeDefault(lock.value.lockDate, today());
});

const check = useLoad(async () => {
  const p = period.value;
  if (!p) return null;
  return (
    await api.view<{ periodClose: PeriodCloseCheck }>(token(), 'period-close', {
      from: p.from,
      to: p.to,
    })
  ).periodClose;
});
// A failed reread of the check is said, not the old check as if fresh
// (verifier ga7 v4 must 1; master's DonorRestrictions pattern).
const checkState = computed(() =>
  reportState({
    data: check.error.value ? null : check.data.value,
    error: check.error.value,
  })
);
/** Refresh, and the page's Try again: the lock and the check, read
 *  again, what is shown kept (a failed reread of either is said). */
function refresh() {
  if (refreshing.value) return;
  refreshing.value = true;
  void Promise.all([
    loadLock(),
    period.value ? check.load({ keep: true }) : undefined,
    period.value ? yearSplit.load({ keep: true }) : undefined,
  ]).finally(() => (refreshing.value = false));
}
const refreshing = ref(false);
const items = computed(() =>
  check.data.value ? checkItems(check.data.value) : []
);
const openCount = computed(() =>
  items.value.filter((i) => !i.ok).reduce((n, i) => n + i.count, 0)
);
/** The checks still open, as the confirmation lists them (#76 S3-9). */
const openItems = computed(() => items.value.filter((i) => !i.ok));
/**
 * #76 S3-9: while the period isn't ready, the first thing to do is review
 * what is open; closing anyway stays possible, second.
 */
/**
 * v121 (issue 124): each account the period's statements leave out, in the
 * owner's words: apart from ready (nothing open can still mean a profit
 * that can't be relied on yet).
 */
const leftOutText = (w: StatementWarning) => {
  const c = check.data.value?.statementCompleteness;
  const vars = {
    form: w.form,
    account: warningAccount(w),
    amount: amt(String(w.amount).replace(/^-/, ''), check.data.value?.currency),
    position: c ? positionForm(c) : '',
    date: day(check.data.value?.toDate ?? ''),
  };
  if (w.profitEffect === undefined) return t('close.leftOut.position', vars);
  return t(
    w.profitEffect.startsWith('-') ? 'close.leftOut.lower' : 'close.leftOut.higher',
    vars
  );
};
/**
 * Issue 265: the approved income distributions of an approval (or batch)
 * that posting would refuse now: why each stays, and what ends it.
 */
const notPostingOf = (approvalId: string) =>
  (check.data.value?.distributionsNotPosting ?? [])
    .filter((d) => d.approvalId === approvalId)
    .map((d) => ({
      name: d.name,
      words: approvalStaleWords(
        d.stale,
        t,
        (v) => amt(v, check.data.value?.currency),
        day
      ),
    }));
/** Issue 349: only something to review, corrected after the period. */
const later = computed(
  () => !!check.data.value && correctedLater(check.data.value)
);
const said = (
  schemaName: string,
  x: { name: string; account: string; words: ServerWords }
) => ({
  key: `${x.account} ${x.name}`,
  documents: [{ schemaName, name: x.name }],
  ...serverWords(x.words, session.lang),
});
/** Issue 319: bills and invoices that nothing spreads, by name. */
const notSpread = computed(() => {
  const c = check.data.value;
  return [
    ...(c?.billsWithoutSchedule ?? []).map((x) => said('PurchaseInvoice', x)),
    ...(c?.invoicesWithoutSchedule ?? []).map((x) => said('SalesInvoice', x)),
  ];
});
/** Issue 319, Vietnam: 3387 is only for money received. */
const unpaidAhead = computed(() =>
  (check.data.value?.unpaidDeferred ?? []).map(({ invoice, ...x }) =>
    said('SalesInvoice', { ...x, name: invoice })
  )
);
/** Issue 497: of this period, and of earlier ones that aren't closed. */
const removedLines = computed(() => {
  const removed = check.data.value?.removedBankLines;
  if (!removed) return [];
  return [
    { key: 'period', lines: removed.lines, more: removed.linesNotListed },
    {
      key: 'earlier',
      lines: removed.earlier.map((l) => ({ ...l, closed: false })),
      more: removed.earlierNotListed,
    },
  ].filter((part) => part.lines.length);
});
const itemKey = (key: string) =>
  plain(
    key === 'yearStart' && later.value
      ? 'close.item.yearStartSince'
      : `close.item.${key}`
  );
const reviewFirst = computed(
  () => !!check.data.value && !check.data.value.ready && openCount.value > 0
);
/**
 * #76 v2 (Product/UX S3): each open check's list, by its heading; Review
 * goes to the first one, and each summary line links to its own.
 */
const LIST_OF: Record<string, string> = {
  drafts: 'check-drafts-title',
  approvals: 'check-approvals-title',
  bank: 'check-bank-title',
  bankRemoved: 'check-bank-removed-title',
  trialBalance: 'check-tb',
  yearStart: 'check-year-start',
  unnamed: 'check-items',
};
const toList = (key: string) => void focusAfter(`#${LIST_OF[key]}`);
/**
 * Issue 237 round 3 (Product/UX 237 r3 Q2): the period's open control
 * findings, per kind, as a reminder row with the findings page's link for
 * the same period. It doesn't change ready.
 */
const controlFindingsText = computed(() => {
  const open = check.data.value?.openControlFindings;
  if (!open) return '';
  return t('close.controlFindings', {
    count: open.count,
    kinds: openKindsWords(open.rules, t),
  });
});
/** Issue 310: questions to people that nobody answered, or too late. */
const peopleReminders = computed(() => {
  const { questionsWithoutAnswer: q, answeredAfterPosting: late } =
    check.data.value ?? {};
  return [
    ...(late
      ? [
          {
            key: 'answeredAfterPosting',
            text: t('close.answeredLate', { count: late.count }),
          },
        ]
      : []),
    ...(q
      ? [
          {
            key: 'questionsWithoutAnswer',
            text: t('close.questions', {
              count: q.count,
              posted: q.onPosted,
              open: q.notSentYet,
            }),
          },
        ]
      : []),
  ];
});
/**
 * Issue 265 step 5 (Product/UX PRODUCTUX-5 2): a cooperative's year that
 * ends with the period, and still needs the owner's answers before its
 * income can be split. Read on its own, so the check doesn't wait for it; a
 * failure leaves the line out. It doesn't change ready.
 */
const yearSplit = useLoad(async () => {
  const to = period.value?.to ?? '';
  const start = session.companyView?.fiscalYearStart;
  if (!to || !start || !isCooperative(session.companyView)) return null;
  const next = new Date(`${to}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  if (next.toISOString().slice(5, 10) !== start.slice(5, 10)) return null;
  const read = async (year: string) =>
    (
      await api.view<{ incomeDistribution: IncomeDistributionPageView }>(
        token(),
        'income-distribution',
        { year }
      )
    ).incomeDistribution;
  const first = await read(to.slice(0, 4));
  if (first.toDate === to) return first;
  const other = first.years.find((y) => y.toDate === to);
  return other ? read(other.year) : null;
});
const splitOpen = computed(() => {
  const y = yearSplit.data.value;
  return y?.questions?.open.length && y.toDate === period.value?.to
    ? { year: y.fiscalYear, count: y.questions.open.length }
    : null;
});
const reviewOpen = () => {
  const first = openItems.value.find((i) => LIST_OF[i.key]);
  if (first) toList(first.key);
};
/**
 * Task vn12 (issue 116): opening stock that is wrong in the books, and that
 * the entry correcting it can't post once its day is closed.
 */
const openingStockText = computed(() => {
  const s = check.data.value?.openingStock;
  if (!s) return '';
  const locked = !!current.value && s.date <= current.value;
  return [
    t(`close.openingStock.${s.state}`, {
      amount: amt(s.amount ?? '0', check.data.value?.currency),
      entries: s.entries.join(', '),
    }),
    t(locked ? 'close.openingStock.reopen' : 'close.openingStock.first', {
      date: day(s.date),
      lock: day(current.value ?? ''),
    }),
  ].join(' ');
});
const openingStockEntries = computed(() =>
  (check.data.value?.openingStock?.entries ?? []).map((name) => ({
    schemaName: 'JournalEntry',
    name,
  }))
);
/** Issue 186: balances in another currency at no revaluation's rate. */
const rates = ref<InstanceType<typeof YearEndRates> | null>(null);
const ratesCount = computed(() => {
  const y = check.data.value?.yearEnd;
  return (
    (y?.foreignAccountsNotRevalued?.length ?? 0) +
    (y?.foreignInvoicesNotRevalued?.length ?? 0)
  );
});
/** Issue 439: from the notice to the amount and the steps, at the foot. */
const seeClosing = () => void focusAfter('#closing-left');
/** Close anyway: to the reason and the close button (the lock card). */
const closeAnyway = () => void focusAfter('#close-reason');

/**
 * ui r143: the check once its period is known (from the address at once,
 * else when the lock arrives), and again only when the dates change. Loading
 * it on open as well, after the lock, read it twice.
 */
onMounted(loadLock);
watch(
  () => (period.value ? `${period.value.from} ${period.value.to}` : ''),
  (key) => {
    if (!key) return;
    void check.load();
    void yearSplit.load();
  },
  { immediate: true }
);

// ---- Changing the lock: close to the period's end, or reopen. ----
/** `confirm`: the status in force is right, the setting differs. */
type Mode = 'close' | 'reopen' | 'confirm';
const mode = ref<Mode>('close');
const reason = ref('');
const reopenTo = ref('');
const removeLock = ref(false);
const issue = ref<string | null>(null);
const confirming = ref(false);
const sending = ref(false);
const sendError = ref('');
const notice = ref('');
const reasonBox = ref<{ focus(): void } | null>(null);

/** Issue 312 (Product/UX): no all clear above goods with a wrong amount. */
const readyKey = computed(() =>
  check.data.value && (readFirst(check.data.value) || booksSeen.value)
    ? 'close.readyReview'
    : 'close.ready'
);
const current = computed(() => lock.value?.lockDate ?? null);
const target = computed<string | null>(() => {
  if (mode.value === 'close') return period.value?.to ?? null;
  if (mode.value === 'confirm') return current.value;
  return removeLock.value ? null : ISO.test(reopenTo.value) ? reopenTo.value : '';
});
const kind = computed(() =>
  target.value === '' ? 'same' : lockChange(current.value, target.value)
);
/** A status of the books: closed through a date, or not at all. */
const statusOf = (date: string | null | undefined) =>
  date ? t('close.status.closed', { date: day(date) }) : t('close.status.open');
const confirmedWords = (date: string | null) =>
  date
    ? t('close.confirmed.closed', { date: day(date) })
    : t('close.confirmed.open');
const alreadyClosed = computed(
  () =>
    !!current.value && !!period.value && period.value.to <= current.value
);

/** Issue 361: what is open and changed outside Pacioli, as shown above. */
/** Issue 361: what a period was closed over. */
const closedOver = ({ count, atLeast, other, ends }: ChangedAtClosing) =>
  count
    ? t(atLeast ? 'booksCheck.close.wasMany' : 'booksCheck.close.was', {
        count: num(count),
      })
    : t(
        ends && other.every((o) => ends.some((e) => e.kind === o))
          ? 'booksCheck.close.wasEnd'
          : 'booksCheck.close.wasElse'
      );
const booksNotice = ref<{
  load: () => Promise<void>;
  recordOn: () => boolean;
} | null>(null);
const booksSeen = ref<string | null>(null);
const booksRefused = ref(false);

const isConfirmRefused = (err: unknown) =>
  ownRefusal(err) &&
  (err.details as { periodCode?: unknown } | undefined)?.periodCode ===
    'PERIOD_CONFIRM_REFUSED';

async function ask(m: Mode) {
  mode.value = m;
  sendError.value = '';
  notice.value = '';
  booksRefused.value = false;
  if (m === 'reopen' && !removeLock.value && !ISO.test(reopenTo.value)) {
    issue.value = 'close.issue.reopenDate';
  } else if (m === 'reopen' && kind.value !== 'reopen') {
    issue.value = 'close.issue.notEarlier';
  } else {
    issue.value = lockReasonIssue(kind.value, reason.value);
  }
  if (issue.value) {
    await nextTick();
    if (issue.value.includes('eason')) reasonBox.value?.focus();
    return;
  }
  confirming.value = true;
}

async function send() {
  sending.value = true;
  sendError.value = '';
  try {
    const out = await api.setPeriodLock(
      token(),
      {
        ...lockBody(current.value, target.value, session.name, reason.value),
        ...(mode.value === 'confirm' ? { confirm: true as const } : {}),
        ...(kind.value === 'close' && booksSeen.value
          ? { booksSeen: booksSeen.value }
          : {}),
      }
    );
    // The answer carries the lock without its history: read both again.
    await loadLock();
    confirming.value = false;
    reason.value = '';
    removeLock.value = false;
    reopenTo.value = '';
    notice.value = out.action === 'confirm'
      ? confirmedWords(out.after)
      : out.changed
      ? out.after
        ? t(
            out.action === 'reopen' ? 'close.done.moved' : 'close.done.closed',
            { date: out.after }
          )
        : t('close.done.removed')
      : t('close.done.unchanged');
    await check.load();
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=close-notice]')?.focus();
  } catch (err) {
    // Issue 361: said on the page, beside what it is about, not over it.
    if (reasonOf(err) === 'BOOKS_CHANGED') {
      await booksNotice.value?.load();
      booksRefused.value = true;
      confirming.value = false;
      return void focusAfter('#close-books-refused');
    }
    sendError.value = isConfirmRefused(err)
      ? t('close.confirmed.refused')
      : ownRefusal(err)
        ? refusalText(err, 'close.refused', t)
        : handleError(err);
    await nextTick();
    document.querySelector<HTMLElement>('[data-test=close-error]')?.focus();
  } finally {
    sending.value = false;
  }
}

// ---- The history, newest first, 25 a page (Product/UX ga7 Q6). ----
const history = useListPage(
  () => historyPage(lock.value?.history ?? [], Infinity).rows,
  '#lock-history-box'
);

function docLink(schemaName: string, name: string) {
  return { name: 'document', params: { schemaName, name } };
}
/** A document's type in words (r23, lib/docTypes); unnamed: as given. */
const typeName = (
  s: unknown,
  c?: Record<string, unknown> | null
) => documentTypeName(t, s, c);

/** An owner without a chart of accounts: plain words (issue 116). */
const owner = computed(hasOwnerMenu);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="month-end">
    <PageHeader :title="t('close.title')" :intro="t('close.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="refreshing ? 'true' : undefined"
          data-test="refresh"
          @click="refresh"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <Alert
      v-if="booksRefused"
      id="close-books-refused"
      tone="warn"
      tabindex="-1"
      data-test="close-books-refused"
      >{{ t('booksCheck.close.refused') }}</Alert
    >
    <Alert v-if="notice" tone="ok" tabindex="-1" data-test="close-notice">{{
      notice
    }}</Alert>

    <StateBlock
      :state="lockState"
      :rows="2"
      :error="errorWords(lockError)"
      @retry="refresh"
    >
      <div class="space-y-4">
        <!-- The lock in force. -->
        <Card v-if="lock" class="p-4 sm:p-6 space-y-1" data-test="lock-state">
          <!-- Task ga8 (Product/UX ga8 ask 3 S3-1): the answer's date whole. -->
          <p class="font-semibold text-lg">
            <WholeText
              :text="
                lock.lockDate
                  ? t('close.lockedTo', { date: lock.lockDate })
                  : t('close.notLocked')
              "
            />
          </p>
          <p v-if="lock.lastChange" class="text-sm text-text-muted">
            <WholeText
              :text="
                t('close.lastChange', {
                  who: t('decision.label', {
                    kind: t(`approverKind.${lock.lastChange.approverKind}`),
                    id: lock.lastChange.approverId,
                  }),
                  at: when(lock.lastChange.at),
                  reason: lock.lastChange.reason,
                })
              "
            />
          </p>
        </Card>
        <!-- The setting and the change in force differ: the core says so. -->
        <Alert v-if="lock?.isUnsure" tone="warn" data-test="lock-unsure">{{
          t('close.lockUnsure')
        }}</Alert>

        <!-- The check for a period. -->
        <section v-if="period" class="space-y-3" aria-labelledby="check-title">
          <h2 id="check-title" class="font-semibold text-lg">
            {{ t('close.check.title') }}
          </h2>
          <PeriodPicker :from="period.from" :to="period.to" />
          <StateBlock
            :state="checkState"
            :rows="4"
            :error="errorWords(check.error.value)"
            retry-focus="block"
            @retry="check.load"
          >
            <div v-if="check.data.value" class="space-y-3">
              <Alert
                v-if="check.data.value.ready"
                tone="ok"
                data-test="check-ready"
              >
                <WholeText
                  :text="
                    t(plain(readyKey), {
                      from: day(check.data.value.fromDate),
                      to: day(check.data.value.toDate),
                    })
                  "
                />
              </Alert>
              <Notice v-else level="attention" data-test="check-ready"
                ><WholeText
                  :text="
                    t(later ? 'close.needsReview' : 'close.notReady', {
                      from: day(check.data.value.fromDate),
                      to: day(check.data.value.toDate),
                      count: openCount,
                    })
                  "
              /></Notice>
              <!-- Issue 268: beside "ready", as open money doesn't change it. -->
              <WithdrawnAtCloseNotice
                v-if="check.data.value.withdrawnApprovals"
                :list="check.data.value.withdrawnApprovals"
                :currency="check.data.value.currency"
              />
              <!-- Issue 349: last year's result, first: it can be the reason. -->
              <YearStartNotice
                :check="check.data.value"
                :lock="current"
                :may-close="later && reviewFirst && !alreadyClosed"
              />
              <!-- Issue 439: "posted" at the foot isn't all of the year. -->
              <Notice
                v-if="check.data.value.yearEnd?.closingLeft"
                level="attention"
                data-test="check-closing"
              >
                {{ t('close.closingLeft.short') }}
                <template v-if="!alreadyClosed">{{
                  t(
                    isNamedApprover()
                      ? 'close.rates.ownerCanClose'
                      : 'close.rates.canClose'
                  )
                }}</template
                >{{ ' '
                }}<button
                  type="button"
                  class="link font-semibold"
                  data-test="check-closing-link"
                  @click="seeClosing"
                >
                  {{ t('close.closingLeft.see') }}
                </button>
              </Notice>
              <!-- v121 (issue 124): what the statements leave out, under ready. -->
              <template v-if="check.data.value.statementCompleteness">
                <Notice
                  v-for="w in check.data.value.statementCompleteness.warnings"
                  :key="`left-out-${w.form}-${w.account}`"
                  level="attention"
                  data-test="check-left-out"
                >
                  {{ leftOutText(w) }}
                </Notice>
                <Notice
                  v-for="u in check.data.value.statementCompleteness.unread ??
                  []"
                  :key="`unread-${u.form}`"
                  level="attention"
                  data-test="check-left-out-unread"
                >
                  {{
                    t('close.leftOut.unread', {
                      form: u.form,
                      message: u.message,
                    })
                  }}
                </Notice>
              </template>
              <!-- Task vn12 (issue 116): apart from ready as well. -->
              <Notice
                v-if="check.data.value.openingStock"
                level="attention"
                data-test="check-opening-stock"
              >
                <LinkedText
                  :text="openingStockText"
                  :documents="openingStockEntries"
                />
              </Notice>
              <!-- Issue 243 (Product/UX PRODUCTUX-243): a reminder, apart
                   from ready, to the Balance Sheet's notice at the day. -->
              <Notice
                v-if="check.data.value.equityOutsideEquity"
                level="attention"
                data-test="check-equity-outside"
              >
                {{
                  t('close.equityOut', {
                    count: String(check.data.value.equityOutsideEquity.count),
                  })
                }}
                <template #action>
                  <router-link
                    class="link"
                    :to="{
                      path: '/bs',
                      query: { date: check.data.value.toDate },
                      hash: '#equity-outside',
                    }"
                    data-test="check-equity-outside-link"
                    >{{ t('close.equityOutLink') }}</router-link
                  >
                </template>
              </Notice>
              <!-- Issue 255: a reminder, apart from ready, to the schedules
                   page at the day, where each account is named. -->
              <Notice
                v-if="check.data.value.balancesWithoutSchedule"
                level="note"
                data-test="check-no-schedule"
              >
                {{
                  t('close.noSchedule', {
                    count: String(
                      check.data.value.balancesWithoutSchedule.count
                    ),
                  })
                }}
                <template #action>
                  <router-link
                    class="link"
                    :to="{
                      path: '/schedules',
                      query: { asOf: check.data.value.toDate },
                    }"
                    data-test="check-no-schedule-link"
                    >{{ t('close.noScheduleLink') }}</router-link
                  >
                </template>
              </Notice>
              <!-- Issue 319: reminders too, as on that page; what is not paid
                   first (Product/UX). -->
              <Notice
                v-if="unpaidAhead.length"
                level="attention"
                data-test="check-unpaid-ahead"
                ><template #title
                  ><WholeText
                    :text="
                      t('schedules.unpaid', {
                        date: day(check.data.value.toDate),
                      })
                    "
                /></template>
                <ul class="space-y-2">
                  <li
                    v-for="x in unpaidAhead"
                    :key="x.key"
                    :lang="x.lang"
                    class="break-words"
                    data-test="check-unpaid-ahead-line"
                  >
                    <LinkedText :text="x.text" :documents="x.documents" />
                  </li>
                </ul>
              </Notice>
              <!-- Issue 319: until it is corrected; then it goes. -->
              <PaidInAdvanceNotice
                v-if="check.data.value.returnedMonths"
                :returned="check.data.value.returnedMonths"
              />
              <Notice
                v-if="notSpread.length"
                level="note"
                data-test="check-not-spread"
              >
                <ul class="space-y-2">
                  <li
                    v-for="x in notSpread"
                    :key="x.key"
                    :lang="x.lang"
                    class="break-words"
                    data-test="check-not-spread-line"
                  >
                    <LinkedText :text="x.text" :documents="x.documents" />
                  </li>
                </ul>
              </Notice>
              <!-- Issue 301: a reminder too. -->
              <LateBillsNotice
                v-if="check.data.value.lateBills"
                :bills="check.data.value.lateBills.bills"
                :count="check.data.value.lateBills.count"
              />
              <!-- Issues 405, 409: at a year's end. -->
              <GoodsAcrossYearEndNotice
                v-if="check.data.value.goodsAcrossYearEnd"
                :goods="check.data.value.goodsAcrossYearEnd"
              />
              <!-- Issues 258, 462: goods that left after a VAT rate ended. -->
              <RestStaysNotice
                v-if="check.data.value.vatCutShippedLater"
                :rests="check.data.value.vatCutShippedLater"
                :title="t('vatShippedLater.cut')"
                data-test="vat-cut-shipped-later"
              />
              <RestStaysNotice
                v-if="check.data.value.fuelShippedLater"
                :rests="check.data.value.fuelShippedLater"
                :title="t('vatShippedLater.fuel')"
                data-test="fuel-shipped-later"
              />
              <!-- Issues 208, 404: it stops nothing either. -->
              <StockOffValueNotice
                v-if="check.data.value.stockOffValue"
                :stock="check.data.value.stockOffValue"
              />
              <!-- Issue 440: it stops nothing either. -->
              <RestStaysNotice
                v-if="check.data.value.restStays"
                :rests="check.data.value.restStays"
                :folds="!!check.data.value.restStays.title"
              />
              <!-- The same after a cancelled stock issue or production. -->
              <RestStaysNotice
                v-if="check.data.value.usedStays"
                :rests="check.data.value.usedStays"
                :title="t('usedStays.title')"
                folds
                data-test="used-stays"
              />
              <!-- Issue 480: a value that a cancelled production left. -->
              <RestStaysNotice
                v-if="check.data.value.madeStays"
                :rests="check.data.value.madeStays"
                data-test="made-stays"
              />
              <!-- Issue 443: a stock value outside the prices of the goods. -->
              <RestStaysNotice
                v-if="check.data.value.worthOutside"
                :rests="check.data.value.worthOutside"
                :title="t('worthOutside.title')"
                data-test="worth-outside"
              />
              <!-- Issue 451: a customer's return posted the wrong way round. -->
              <RestStaysNotice
                v-if="check.data.value.returnsWrongWay"
                :rests="check.data.value.returnsWrongWay"
                :title="t('returnsWrongWay.title')"
                data-test="returns-wrong-way"
              />
              <!-- Issue 467: a cancel after later sales, at a year's end. -->
              <RestStaysNotice
                v-if="check.data.value.offAfterCancel"
                :rests="check.data.value.offAfterCancel"
                :title="t('offAfterCancel.title')"
                data-test="off-after-cancel"
              />
              <!-- Issue 488: an earlier debit note was cancelled. -->
              <RestStaysNotice
                v-if="check.data.value.notesAfterCancel"
                :rests="check.data.value.notesAfterCancel"
                data-test="notes-after-cancel"
              />
              <!-- Issue 361: it stops nothing, but whoever closes has seen it. -->
              <BooksChangedNotice
                ref="booksNotice"
                :up-to="check.data.value.toDate"
                @seen="booksSeen = $event"
              >
                <p v-if="!alreadyClosed">{{ t('booksCheck.close.kept') }}</p>
              </BooksChangedNotice>
              <!-- Issue 384: a changed tax also stands in the VAT list. -->
              <ChangedInvoicesNotice />
              <WrongAmountsNotice
                v-if="check.data.value.wrongAmounts"
                :list="check.data.value.wrongAmounts"
              />
              <OpenAfterReturnsNotice
                v-if="check.data.value.openAfterReturns"
                :list="check.data.value.openAfterReturns"
                :currency="check.data.value.currency"
              />
              <OpenAfterReturnsNotice
                v-if="check.data.value.openAfterBills"
                :list="check.data.value.openAfterBills"
                :currency="check.data.value.currency"
                after="bills"
              />
              <FreeGoodsNotice
                v-if="check.data.value.freeGoods"
                :notes="check.data.value.freeGoods.bills"
                :count="check.data.value.freeGoods.count"
              />
              <OtherPriceNotice
                v-if="check.data.value.otherPrices"
                :left="check.data.value.otherPrices"
              />
              <!-- Issue 434: typed bills that may belong to such goods. -->
              <OtherPriceNotice
                v-if="check.data.value.typedBillsLeft"
                :left="check.data.value.typedBillsLeft"
                test="typed-bills-left"
              />
              <!-- Issue 434: prices rounded to tens, in one row. -->
              <OtherPriceNotice
                v-if="check.data.value.smallPricesLeft"
                :left="check.data.value.smallPricesLeft"
                test="small-prices-left"
              />
              <!-- Issue 474: VAT that bills made from an order left. -->
              <OtherPriceNotice
                v-if="check.data.value.orderVatLeft"
                :left="check.data.value.orderVatLeft"
                is-order-vat
              />
              <!-- Issue 379: a discount that goods from an order left. -->
              <OtherPriceNotice
                v-if="check.data.value.orderDiscountLeft"
                :left="check.data.value.orderDiscountLeft"
                is-order-discount
              />
              <FreeGoodsNotice
                v-if="check.data.value.backBeforeBill"
                :notes="check.data.value.backBeforeBill.bills"
                :count="check.data.value.backBeforeBill.count"
                is-back-before
              />
              <WaitingNotesNotice
                v-if="check.data.value.waitingNotes"
                :list="check.data.value.waitingNotes"
                :currency="check.data.value.currency"
                :is-year-end="!!check.data.value.yearEnd"
              />
              <BacksWithoutNoteNotice
                v-if="check.data.value.backsWithoutNote"
                :list="check.data.value.backsWithoutNote"
                :currency="check.data.value.currency"
              />
              <MatchedGoodsNotice
                v-if="check.data.value.matchedAtOtherPrice"
                :list="check.data.value.matchedAtOtherPrice"
                :currency="check.data.value.currency"
              />
              <RaisedByReturnNotice
                v-if="check.data.value.raisedByReturn"
                :list="check.data.value.raisedByReturn"
                :currency="check.data.value.currency"
              />
              <HeldTaxWrongNotice
                v-if="check.data.value.heldTaxWrong"
                :list="check.data.value.heldTaxWrong"
                :currency="check.data.value.currency"
              />
              <ForeignPaidTwiceNotice
                v-if="check.data.value.foreignPaidTwice"
                :list="check.data.value.foreignPaidTwice"
              />
              <ReturnsWithoutGoodsNotice
                v-if="check.data.value.returnsWithoutGoods"
                :list="check.data.value.returnsWithoutGoods"
              />
              <RatesAfterReturnNotice
                v-if="check.data.value.ratesAfterReturn"
                :list="check.data.value.ratesAfterReturn"
              />
              <SentForEachLineNotice
                v-if="check.data.value.returnsSentForEachLine"
                :list="check.data.value.returnsSentForEachLine"
                :currency="check.data.value.currency"
              />
              <RatesOfOneNotice
                v-if="check.data.value.ratesOfOne"
                :list="check.data.value.ratesOfOne"
                :currency="check.data.value.currency"
              />
              <!-- Issue 186: apart from ready, and it stops nothing. -->
              <Notice
                v-if="ratesCount"
                level="attention"
                data-test="check-rates"
              >
                {{ t('close.rates.title', { count: String(ratesCount) }) }}.
                <template v-if="!alreadyClosed">{{
                  t(
                    isNamedApprover()
                      ? 'close.rates.ownerCanClose'
                      : 'close.rates.canClose'
                  )
                }}</template
                >{{ ' '
                }}<button
                  type="button"
                  class="link font-semibold"
                  data-test="check-rates-link"
                  @click="rates?.see()"
                >
                  {{ t('close.rates.see') }}
                </button>
              </Notice>
              <!-- #76 v2 (Product/UX S3): the decision, where it is made. -->
              <div
                v-if="reviewFirst && !alreadyClosed"
                class="flex flex-wrap gap-2"
                data-test="check-decide"
              >
                <Button data-test="close-review-open" @click="reviewOpen">
                  {{
                    later
                      ? t('close.reviewSince')
                      : tn('close.reviewOpen', openCount)
                  }}
                </Button>
                <Button
                  variant="outline"
                  data-test="close-anyway"
                  @click="closeAnyway"
                >
                  {{ t('close.closeAnyway') }}
                </Button>
              </div>
              <ul id="check-items" class="space-y-1" data-test="check-items">
                <li
                  v-for="i in items"
                  :key="i.key"
                  class="flex gap-2"
                  :data-check="i.key"
                  :data-ok="i.ok"
                >
                  <span aria-hidden="true">{{ i.ok ? '✓' : '•' }}</span>
                  <span v-if="i.ok">{{
                    t(plain(`close.item.${i.key}.ok`))
                  }}</span>
                  <button
                    v-else
                    type="button"
                    class="link font-semibold text-start"
                    :data-to="LIST_OF[i.key]"
                    data-test="check-item-link"
                    @click="toList(i.key)"
                  >
                    {{ t(itemKey(i.key), { count: i.count }) }}
                  </button>
                </li>
                <!-- Issue 237 round 3: a reminder; ready doesn't change. -->
                <li
                  v-if="controlFindingsText && period"
                  class="flex gap-2"
                  data-check="controlFindings"
                  data-test="check-control-findings"
                >
                  <span aria-hidden="true">•</span>
                  <span
                    >{{ controlFindingsText }}
                    <router-link
                      class="link font-semibold"
                      :to="findingsPage(period)"
                      data-test="check-control-findings-link"
                      >{{ t('close.controlFindingsLink') }}</router-link
                    ></span
                  >
                </li>
                <!-- Issue 310: reminders too. -->
                <li
                  v-for="r in peopleReminders"
                  :key="r.key"
                  class="flex gap-2"
                  :data-check="r.key"
                  data-test="check-asking"
                >
                  <span aria-hidden="true">•</span>
                  <span
                    >{{ r.text }}
                    <router-link
                      v-if="isOwnerSignIn()"
                      class="link font-semibold"
                      :to="{ name: 'asking' }"
                      >{{ t('asking.title') }}</router-link
                    ></span
                  >
                </li>
                <!-- Issue 265 step 5: a reminder; ready doesn't change. -->
                <li
                  v-if="splitOpen"
                  class="flex gap-2"
                  data-check="incomeDistribution"
                  data-test="check-income-distribution"
                >
                  <span aria-hidden="true">•</span>
                  <span
                    >{{ t('dist.monthEnd.needs', splitOpen) }}
                    <router-link
                      class="link font-semibold"
                      :to="{
                        path: '/income-distribution',
                        query: { year: splitOpen.year },
                      }"
                      data-test="check-income-distribution-link"
                      >{{ t('dist.monthEnd.link') }}</router-link
                    ></span
                  >
                </li>
              </ul>

              <!-- Drafts dated in the period. -->
              <Card
                v-if="check.data.value.drafts.count"
                class="p-4 space-y-2"
                data-test="check-drafts"
              >
                <h3 id="check-drafts-title" class="font-semibold">
                  {{
                    t('close.drafts', { count: check.data.value.drafts.count })
                  }}
                </h3>
                <table class="tbl tbl-cards" role="table">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader">{{ t('close.col.document') }}</th>
                      <th role="columnheader">{{ t('ledger.col.date') }}</th>
                      <th role="columnheader">{{ t('doc.col.party') }}</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    <tr
                      v-for="d in check.data.value.drafts.documents"
                      :key="`${d.schemaName}/${d.name}`"
                      role="row"
                    >
                      <td class="break-words" role="cell">
                        <router-link
                          :to="docLink(d.schemaName, d.name)"
                          class="link"
                          >{{ typeName(d.schemaName) }}
                          <span class="whitespace-nowrap">{{
                            d.name
                          }}</span></router-link
                        >
                      </td>
                      <td
                        class="whitespace-nowrap"
                        role="cell"
                        :data-label="t('ledger.col.date')"
                      >
                        {{ day(d.date) }}
                      </td>
                      <td
                        class="break-words"
                        :class="{ 'cell-none': !d.party }"
                        role="cell"
                        :data-label="t('doc.col.party')"
                      >
                        {{ d.party ?? '' }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </Card>

              <!-- Approvals still open for documents in the period. -->
              <Card
                v-if="check.data.value.openApprovals.count"
                class="p-4 space-y-2"
                data-test="check-approvals"
              >
                <h3 id="check-approvals-title" class="font-semibold">
                  {{
                    t('close.approvals', {
                      count: check.data.value.openApprovals.count,
                    })
                  }}
                </h3>
                <ul class="space-y-1">
                  <li
                    v-for="a in check.data.value.openApprovals.approvals"
                    :key="a.id"
                    class="break-words"
                  >
                    <router-link
                      :to="{ name: 'detail', params: { id: a.id } }"
                      class="link id"
                      >{{ a.id }}</router-link
                    >{{ ' ' }}{{ typeName(a.schemaName) }} {{ a.name }} ·
                    {{ day(a.date) }} ·
                    {{ t(`status.${a.status}`) }}
                    <p
                      v-for="d in notPostingOf(a.id)"
                      :key="d.name"
                      class="text-sm text-text-muted"
                      data-test="check-distribution-stays"
                    >
                      {{ d.name }}:
                      <span :lang="d.words.en ? 'en' : undefined">{{
                        d.words.textApproved
                      }}</span>
                      {{ d.words.wayOutApproved }}
                      {{ t('dist.monthEndStays') }}
                    </p>
                  </li>
                  <li
                    v-for="b in check.data.value.openApprovals.batches"
                    :key="b.id"
                    class="break-words"
                  >
                    <router-link
                      :to="{ name: 'detail', params: { id: b.id } }"
                      class="link id"
                      >{{ b.id }}</router-link
                    >{{ ' '
                    }}{{ t('close.batchInPeriod', { count: b.inPeriod }) }} ·
                    {{ t(`status.${b.status}`) }}
                    <p
                      v-for="d in notPostingOf(b.id)"
                      :key="d.name"
                      class="text-sm text-text-muted"
                      data-test="check-distribution-stays"
                    >
                      {{ d.name }}:
                      <span :lang="d.words.en ? 'en' : undefined">{{
                        d.words.textApproved
                      }}</span>
                      {{ d.words.wayOutApproved }}
                      {{ t('dist.monthEndStays') }}
                    </p>
                  </li>
                </ul>
              </Card>

              <!-- Bank statement lines not reconciled yet. -->
              <Card
                v-if="check.data.value.unreconciledBankLines.count"
                class="p-4 space-y-2"
                data-test="check-bank"
              >
                <h3 id="check-bank-title" class="font-semibold">
                  {{
                    t('close.bank', {
                      count: check.data.value.unreconciledBankLines.count,
                    })
                  }}
                </h3>
                <div class="overflow-x-auto">
                  <table class="tbl tbl-cards tbl-cards-wide" role="table">
                    <thead role="rowgroup">
                      <tr role="row">
                        <th role="columnheader">{{ t('ledger.col.date') }}</th>
                        <th role="columnheader">{{ t('doc.col.account') }}</th>
                        <th class="num" role="columnheader">
                          {{ t('doc.col.amount') }}
                        </th>
                        <th role="columnheader">
                          {{ t('close.col.description') }}
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      <tr
                        v-for="l in check.data.value.unreconciledBankLines
                          .lines"
                        :key="l.name"
                        role="row"
                      >
                        <td class="whitespace-nowrap" role="cell">
                          {{ day(l.date) }}
                        </td>
                        <td
                          class="break-words"
                          role="cell"
                          :data-label="t('doc.col.account')"
                        >
                          {{ l.account }}
                        </td>
                        <td
                          class="num"
                          role="cell"
                          :data-label="t('doc.col.amount')"
                        >
                          {{ amt(l.amount, l.currency) }}
                        </td>
                        <td
                          class="cell-text"
                          :class="{ 'cell-none': !l.description }"
                          role="cell"
                          :data-label="t('close.col.description')"
                        >
                          {{ l.description ?? '' }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <router-link :to="{ name: 'bank' }" class="link">{{
                  t('close.openBank')
                }}</router-link>
              </Card>

              <!-- Issue 497: lines that the agent took out again. -->
              <Card
                v-if="check.data.value.removedBankLines"
                class="p-4 space-y-2"
                data-test="check-bank-removed"
              >
                <h3 id="check-bank-removed-title" class="font-semibold">
                  {{ t('close.removed.title') }}
                </h3>
                <p>{{ t('close.removed.lead') }}</p>
                <template v-for="part in removedLines" :key="part.key">
                  <h4
                    v-if="part.key === 'earlier'"
                    class="font-semibold"
                    data-test="check-bank-removed-earlier"
                  >
                    {{ t('close.removed.earlier') }}
                  </h4>
                  <ul class="space-y-2">
                    <li
                      v-for="l in part.lines"
                      :key="l.name"
                      class="break-words"
                      data-test="check-bank-removed-line"
                    >
                      <p>
                        {{ day(l.date) }} ·
                        {{ amt(l.foreignAmount ?? l.amount, l.currency) }} ·
                        {{ l.account
                        }}<template v-if="l.description">
                          · {{ l.description }}</template
                        >
                      </p>
                      <p class="text-sm text-text-muted">
                        {{
                          t('close.removed.by', {
                            who: l.removedBy,
                            reason: l.reason,
                          })
                        }}
                        <template v-if="l.closed">{{
                          t('close.removed.closed')
                        }}</template>
                      </p>
                    </li>
                  </ul>
                  <p v-if="part.more" data-test="check-bank-removed-more">
                    {{ t('close.removed.more', { count: part.more }) }}
                  </p>
                </template>
              </Card>

              <YearEndRates
                ref="rates"
                v-if="check.data.value.yearEnd && ratesCount"
                :key="check.data.value.yearEnd.fiscalYearEnd"
                :year-end="check.data.value.yearEnd"
                :currency="check.data.value.currency"
                :locked-to="alreadyClosed ? current : null"
              />

              <!-- An owner reads the check above, and gets this line and
          the trial balance only when the books don't add up. -->
              <p
                v-if="!owner || !check.data.value.trialBalance?.balanced"
                id="check-tb"
                class="text-sm"
                data-test="check-tb"
              >
                {{
                  check.data.value.trialBalance?.balanced
                    ? t('close.tbBalanced')
                    : t(plain('close.tbNotBalanced'))
                }}
                <router-link
                  :to="{
                    name: 'trial-balance',
                    query: {
                      from: check.data.value.fromDate,
                      to: check.data.value.toDate,
                    },
                  }"
                  class="link ml-1"
                  >{{ t('close.openTb') }}</router-link
                >
              </p>
              <!-- core2 r133 item 1 (the lead's 12-10 decision): the opening and
          the period as Trial balance shows them; the check is as posted. -->
              <p
                v-if="
                  !owner &&
                  check.data.value.trialBalance?.totals?.debit !== undefined
                "
                class="text-sm text-text-muted"
                data-test="check-tb-split"
              >
                {{
                  t('close.tbSplit', {
                    opening: amt(
                      check.data.value.trialBalance.totals.openingDebit,
                      check.data.value.currency
                    ),
                    period: amt(
                      check.data.value.trialBalance.totals.debit,
                      check.data.value.currency
                    ),
                    closing: amt(
                      check.data.value.trialBalance.totals.closingDebit,
                      check.data.value.currency
                    ),
                  })
                }}
                <template
                  v-if="check.data.value.trialBalance.openingEntries?.length"
                  >{{ ' ' }}{{ t('close.tbOpeningIncludes') }}
                  <template
                    v-for="(e, i) in check.data.value.trialBalance
                      .openingEntries"
                    :key="e.name"
                    >{{ i ? ',' : '' }}{{ ' '
                    }}<router-link
                      :to="{
                        name: 'document',
                        params: { schemaName: 'JournalEntry', name: e.name },
                      }"
                      class="link id"
                      >{{ e.name }}</router-link
                    ></template
                  ></template
                >
              </p>
              <p
                v-if="check.data.value.yearEnd"
                class="text-sm"
                data-test="check-year-end"
              >
                {{
                  check.data.value.yearEnd.otherLength &&
                  check.data.value.yearEnd.fiscalYearStart
                    ? t('close.yearEndFirst', {
                        start: check.data.value.yearEnd.fiscalYearStart,
                        end: check.data.value.yearEnd.fiscalYearEnd,
                        posted: check.data.value.yearEnd.closingEntries.length,
                        drafts: check.data.value.yearEnd.closingDrafts.length,
                      })
                    : t('close.yearEnd', {
                        date: check.data.value.yearEnd.fiscalYearEnd,
                        posted: check.data.value.yearEnd.closingEntries.length,
                        drafts: check.data.value.yearEnd.closingDrafts.length,
                      })
                }}
              </p>
              <p
                v-if="check.data.value.yearEnd?.closingLeft"
                id="closing-left"
                class="text-sm"
                data-test="check-closing-left"
              >
                {{
                  t('close.closingLeft', {
                    amount: `${amt(
                      check.data.value.yearEnd.closingLeft.replace('-', ''),
                      check.data.value.currency
                    )} ${check.data.value.currency}`,
                  })
                }}
              </p>
            </div>
          </StateBlock>
        </section>

        <!-- Close, or reopen: one reason, one confirmation. -->
        <Card
          v-if="lock && period"
          class="p-4 sm:p-6 space-y-4"
          data-test="lock-change"
        >
          <h2 class="font-semibold text-lg">{{ t('close.change.title') }}</h2>
          <div class="space-y-2">
            <Label for="close-reason">{{ t('close.reason') }}</Label>
            <Textarea
              id="close-reason"
              ref="reasonBox"
              v-model="reason"
              rows="2"
              maxlength="2000"
              :aria-invalid="!!issue && issue.includes('eason')"
              aria-describedby="close-reason-help"
              data-test="close-reason"
              @input="issue = null"
            />
            <FieldError v-if="issue" field="reason">{{ t(issue) }}</FieldError>
            <HelpText id="close-reason-help">{{
              t('close.reasonHelp', { name: session.name })
            }}</HelpText>
          </div>
          <div class="flex flex-wrap gap-2 items-center">
            <Button
              v-if="!alreadyClosed"
              :variant="reviewFirst ? 'outline' : 'primary'"
              data-test="close-send-ask"
              @click="ask('close')"
            >
              <WholeText :text="t('close.closeTo', { date: day(period.to) })" />
            </Button>
            <p
              v-else
              class="text-sm text-text-muted"
              data-test="already-closed"
            >
              {{ t('close.alreadyClosed', { date: current ?? '' }) }}
            </p>
          </div>
          <fieldset
            v-if="lock.isUnsure"
            class="space-y-2 border-t border-border pt-4"
            data-test="lock-confirm"
          >
            <legend class="font-semibold">{{ t('close.status.title') }}</legend>
            <p data-test="lock-confirm-both">
              {{
                t('close.status.both', {
                  inForce: statusOf(lock.lockDate),
                  setting: statusOf(lock.setting),
                })
              }}
            </p>
            <p class="text-sm text-text-muted">{{ t('close.status.help') }}</p>
            <Button
              variant="outline"
              data-test="lock-confirm-ask"
              @click="ask('confirm')"
            >
              {{ t('close.status.ask') }}
            </Button>
          </fieldset>
          <fieldset
            v-if="current"
            class="space-y-2 border-t border-border pt-4"
            data-test="reopen"
          >
            <legend class="font-semibold">{{ t('close.reopen.title') }}</legend>
            <p class="text-sm text-text-muted">{{ t('close.reopen.what') }}</p>
            <div class="flex flex-wrap items-end gap-3">
              <div class="space-y-1">
                <Label for="reopen-to">{{ t('close.reopen.to') }}</Label>
                <Input
                  id="reopen-to"
                  v-model="reopenTo"
                  type="date"
                  size="sm"
                  class="tnum"
                  :max="current"
                  :disabled="removeLock"
                  data-test="reopen-to"
                />
              </div>
              <label class="flex items-center gap-2 text-sm">
                <input
                  v-model="removeLock"
                  type="checkbox"
                  data-test="reopen-remove"
                />
                {{ t('close.reopen.remove') }}
              </label>
              <Button
                variant="outline"
                data-test="reopen-ask"
                @click="ask('reopen')"
              >
                {{ t('close.reopen.send') }}
              </Button>
            </div>
          </fieldset>
        </Card>

        <!-- The audit history. -->
        <section v-if="lock" class="space-y-2" aria-labelledby="history-title">
          <h2 id="history-title" class="font-semibold text-lg">
            {{ t('close.history.title') }}
          </h2>
          <p v-if="!lock.history.length" class="text-text-muted">
            {{ t('close.history.empty') }}
          </p>
          <div v-else id="lock-history-box" class="space-y-3" tabindex="-1">
            <table
              class="tbl tbl-cards tbl-cards-wide"
              role="table"
              data-test="lock-history"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('settings.log.at') }}</th>
                  <th role="columnheader">{{ t('close.history.change') }}</th>
                  <th role="columnheader">{{ t('settings.log.who') }}</th>
                  <th role="columnheader">{{ t('settings.log.reason') }}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="h in history.shown.value"
                  :key="h.auditRecord"
                  role="row"
                  :data-action="h.action"
                >
                  <td class="whitespace-nowrap" role="cell">
                    {{ when(h.at) }}
                  </td>
                  <td role="cell" :data-label="t('close.history.change')">
                    <WholeText
                      :text="
                        h.action === 'confirm'
                          ? confirmedWords(h.after)
                          : t(
                              h.action === 'reopen'
                                ? 'close.history.reopen'
                                : 'close.history.lock',
                              {
                                before: h.before
                                  ? day(h.before)
                                  : t('close.history.none'),
                                after: h.after
                                  ? day(h.after)
                                  : t('close.history.none'),
                              }
                            )
                      "
                    />
                  </td>
                  <td role="cell" :data-label="t('settings.log.who')">
                    {{
                      t('decision.label', {
                        kind: t(`approverKind.${h.approverKind}`),
                        id: h.approverId,
                      })
                    }}
                  </td>
                  <td
                    class="break-words"
                    role="cell"
                    :data-label="t('settings.log.reason')"
                  >
                    {{ h.reason }}
                    <div
                      v-if="h.changedOutside"
                      class="text-text-muted"
                      data-test="lock-changed-outside"
                    >
                      {{ closedOver(h.changedOutside) }}
                      <BooksChangedList
                        v-if="h.changedOutside.documents.length"
                        :documents="h.changedOutside.documents"
                        :count="h.changedOutside.count"
                      />
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
            <Pager :total="history.total.value" :page="history.page.value">
              <template #count>{{
                tn('close.historyCount', history.total.value)
              }}</template>
            </Pager>
          </div>
        </section>
      </div>
    </StateBlock>

    <Dialog
      id="close-confirm"
      :open="confirming"
      dismissal="explicit"
      role="alertdialog"
      data-test="close-confirm"
    >
      <template #title>
        {{
          mode === 'confirm'
            ? target
              ? t('close.confirmed.askClosed', { date: day(target) })
              : t('close.confirmed.askOpen')
            : kind === 'close'
            ? t('close.confirm.closeTitle', { date: target ?? '' })
            : target
            ? t('close.confirm.moveTitle', { date: target })
            : t('close.confirm.removeTitle')
        }}
      </template>
      <template #description>
        <p>
          {{
            mode === 'confirm'
              ? t('close.confirmed.what')
              : kind === 'close'
              ? t('close.confirm.closeWhat', { date: target ?? '' })
              : target
              ? t('close.confirm.moveWhat', {
                  date: target,
                  lock: current ?? '',
                })
              : t('close.confirm.removeWhat', { lock: current ?? '' })
          }}
        </p>
      </template>
      <div class="space-y-2">
        <!-- Issue 497: closing this period closes those before it too. -->
        <Alert
          v-if="
            kind === 'close' && check.data.value?.removedBankLines?.earlierCount
          "
          tone="warn"
          data-test="close-confirm-removed"
        >
          {{
            t('close.removed.confirm', {
              count: check.data.value.removedBankLines.earlierCount,
            })
          }}
        </Alert>
        <Alert
          v-if="kind === 'close' && check.data.value && !check.data.value.ready"
          tone="warn"
          data-test="close-confirm-open"
        >
          <p v-if="later">{{ t('close.confirm.since') }}</p>
          <template v-else>
            <p>
              {{
                t(
                  openItems.some((i) => ['drafts', 'approvals'].includes(i.key))
                    ? 'close.confirm.stillOpen'
                    : 'close.confirm.stillOpenOnly',
                  { count: openCount }
                )
              }}
            </p>
            <p class="mt-2">{{ t('close.confirm.openList') }}</p>
          </template>
          <ul v-if="!later" class="list-disc pl-5">
            <li
              v-for="i in openItems"
              :key="i.key"
              :data-check="i.key"
              data-test="close-confirm-open-item"
            >
              {{ t(plain(`close.item.${i.key}`), { count: i.count }) }}
            </li>
          </ul>
        </Alert>
        <p class="font-semibold">
          {{
            t('decide.confirmAs', {
              label: t('decision.label', {
                kind: t('approverKind.human'),
                id: session.name,
              }),
            })
          }}
        </p>
        <p class="whitespace-pre-wrap break-words">
          {{ t('decide.confirmReason', { reason: reason.trim() }) }}
        </p>
        <p
          v-if="sending && kind === 'close' && booksNotice?.recordOn()"
          role="status"
          data-test="close-comparing"
        >
          {{ t('booksCheck.comparing') }}
        </p>
        <Alert
          v-if="sendError"
          tone="error"
          tabindex="-1"
          data-test="close-error"
          >{{ sendError }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="sending"
          data-test="close-cancel"
          @click="confirming = false"
        >
          {{ t('decide.cancel') }}
        </Button>
        <Button :loading="sending" data-test="close-send" @click="send">
          {{
            mode === 'confirm'
              ? t('close.confirmed.send')
              : kind === 'close'
              ? t('close.confirm.closeSend')
              : t('close.confirm.reopenSend')
          }}
        </Button>
      </template>
    </Dialog>
  </main>
</template>
