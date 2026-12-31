<script setup lang="ts">
/**
 * Home, on its template (task hm6, G3 area 6: the Home Screen,
 * ui/gallery/screens/HomePage.vue; Product/UX's answers in
 * team/productux/PRODUCTUX-g3-home-area6.md and team/task/hm6/PRODUCTUX-1.md):
 *
 * - **PageHeader:** the company's name; country, currency and fiscal year.
 *   Under it the agent-access alerts as one `stop` Notice (a block each,
 *   with its action and Dismiss), and the time zone `note`.
 * - **Needs you:** up to four cards, most urgent first (lib/home
 *   CARD_ORDER): connect your agent, approvals (the count and the oldest,
 *   never a money total), the month to close, the household's next return,
 *   its e-invoice threshold, customers overdue. One loading state until
 *   every read has settled; the approvals read failing is the block's
 *   error; another failing leaves its card out and says so in one line with
 *   Try again (never "Nothing needs you" then); a read this sign-in may not
 *   make leaves its card out quietly. The owner's other companies, an
 *   `attention` Notice, sit under the cards.
 * - **Where your books are** (StatusBand): books closed, bank reconciled,
 *   the household's next return, the agent's last recorded action.
 * - **The year so far** (HomeCharts): the four figures and three charts.
 */
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import {
  actionKey,
  alertWordsKey,
  openAlerts,
  REPLACE_KEY_DOC,
  WORKSPACE_REASONS,
  type AccessAlert,
} from '../lib/agentAccess';
import { focusAfter } from '../lib/focusHeading';
import {
  listNames,
  ownerAct,
  workspaceAttention,
} from '../lib/companies';
import { pack } from '../locales';
import { bankAccountInUse } from '../lib/views';
import type { AgentActionsView, BankView, CompanyView } from '../lib/views';
import { unverifiedOf, type Credential } from '../lib/credentials';
import { toMakeNew, type OldCashiers } from '../lib/cashiers';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { plain } from '../lib/ownerWords';
import {
  approvalOutOfDate,
  batchCantPost,
  batchOutOfDate,
} from '../lib/view';
import { amt, day, num, today, when } from '../lib/format';
import { isHousehold } from '../lib/household';
import type { HouseholdView } from '../lib/household';
import { api, handleError, token } from '../lib/useApi';
import { ApiError, LIST_LIMIT } from '../lib/api';
import { usePageLook } from '../lib/pageLook';
import { useLoad } from '../lib/useLoad';
import { inboxRow, inboxWhat, inboxWho } from '../lib/inbox';
import type { InboxListRow } from '../lib/inbox';
import { checkItems, correctedLater, readFirst } from '../lib/periodClose';
import type { PeriodCloseCheck } from '../lib/periodClose';
import type { OverdueView } from '../lib/statement';
import type { PayByBank } from '../lib/view';
import type {
  RecurringOpenTemplate,
  RecurringOpenView,
} from '../../../agent-tools/viewTypes';
import {
  bankFact,
  cashInBank,
  daysSince,
  firstOpenMonth,
  isBehind,
  monthEnded,
  monthLead,
  monthWords,
  nextReturn,
  orderCards,
  overdueFacts,
  RETURN_CARD_DAYS,
} from '../lib/home';
import type { BandItem, HomeCard } from '../lib/home';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Label from '../components/ui/Label.vue';
import NeedsYou from '../components/ui/NeedsYou.vue';
import { overAnySector, overByCapitalAlone, type MicroSize } from '../lib/microOwner';
import ApprovalRulesNotice from '../components/ApprovalRulesNotice.vue';
import ChangedInvoicesNotice from '../components/ChangedInvoicesNotice.vue';
import RecurringOpenNotice from '../components/RecurringOpenNotice.vue';
import NoteTotalsNotice from '../components/NoteTotalsNotice.vue';
import FirstSignIns from '../components/FirstSignIns.vue';
import KeysShownNotice from '../components/KeysShownNotice.vue';
import OpenAmountsNotice from '../components/OpenAmountsNotice.vue';
import OwnerPasswordNotice from '../components/OwnerPasswordNotice.vue';
import PasskeysNotice from '../components/PasskeysNotice.vue';
import SignInsNotice from '../components/SignInsNotice.vue';
import BooksChangedNotice from '../components/BooksChangedNotice.vue';
import PostedAsCopyNotice from '../components/PostedAsCopyNotice.vue';
import CashiersNotice from '../components/CashiersNotice.vue';
import Notice from '../components/ui/Notice.vue';
import CurrencyWithdrawnAttention from '../components/CurrencyWithdrawnAttention.vue';
import {
  currencyWithdrawnOf,
  seenPerson,
  storeWithdrawnDismissed,
  withdrawnDismissed,
} from '../lib/withdrawnCurrency';
import type { FromCompany, SeenBy } from '../lib/withdrawnCurrency';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import StatusBand from '../components/ui/StatusBand.vue';
import Textarea from '../components/ui/Textarea.vue';
import HomeCharts from '../components/HomeCharts.vue';
import { countryZoneCase } from '../lib/zone';
import { countryName } from '../lib/countryName';

/**
 * ui r135 (Product/UX S4 5): why the company's times are in UTC, naming
 * its country and its case when the server says (r105's `countryTimeZones`).
 */
function zoneFallbackWords(c: CompanyView): string {
  const how = countryZoneCase(c.countryTimeZones);
  // ui r136 (S4 2): the country named in the page's language.
  const country = countryName(c.country, session.lang);
  return c.country && how === 'several'
    ? t('home.zone.fallbackSeveral', { country })
    : c.country && how === 'none'
    ? t('home.zone.fallbackNone', { country })
    : t('home.zone.fallback');
}
const company = useLoad(async () => {
  const { company: c } = await api.view<{ company: CompanyView }>(
    token(),
    'company'
  );
  session.companyView = c;
  return c;
});
/**
 * Task hm6: a read Needs you waits on. `refused`: this sign-in may not make
 * it (403): its card is left out, quietly. `failed`: its card is left out
 * and the "couldn't check" line names it.
 */
type ReadState = 'idle' | 'loading' | 'ok' | 'failed' | 'refused';
interface Read<T> {
  state: ReadState;
  data: T | null;
}
const blank = <T,>(): Read<T> => ({ state: 'idle', data: null });
/**
 * Issue 284: reading again for a person who came back keeps what is shown
 * until every answer is in; one that fails leaves its card as it is.
 */
let answers: (() => void)[] | null = null;
async function readInto<T>(r: Read<T>, fn: () => Promise<T>) {
  if (answers) {
    const [all, was] = [answers, r.data];
    try {
      const data = await fn();
      all.push(() => {
        if (r.data === was && r.state !== 'loading')
          Object.assign(r, { data, state: 'ok' });
      });
    } catch {
      // Asked again on the next return.
    }
    return;
  }
  r.state = 'loading';
  try {
    r.data = await fn();
    r.state = 'ok';
  } catch (err) {
    r.data = null;
    r.state =
      err instanceof ApiError && err.status === 403 ? 'refused' : 'failed';
  }
}

interface Waiting {
  batches: number;
  singles: number;
  changed: number;
  /** Issue 332: how many wait in all, when the lists read were cut; else 0. */
  all: number;
  /** The oldest request, as the inbox lists it (oldest first). */
  oldest: InboxListRow | null;
}
const reads = reactive({
  waiting: blank<Waiting>(),
  close: blank<PeriodCloseCheck | null>(),
  overdue: blank<OverdueView>(),
  household: blank<HouseholdView>(),
  microSize: blank<MicroSize | null>(),
  payByBank: blank<PayByBank | null>(),
  asking: blank<{ unsettled: number; answers: number } | null>(),
  signIns: blank<{ people: Credential[]; till: OldCashiers } | null>(),
  recurring: blank<RecurringOpenTemplate[]>(),
});
/** What waits for approval: the count, the changed ones, the oldest. */
function readWaiting() {
  return readInto(reads.waiting, async () => {
    const [b, a, inbox] = await Promise.all([
      api.listBatches(token(), 'pending'),
      api.listApprovals(token(), 'pending'),
      api
        .listInbox(token(), { waiting: true, order: 'asc', limit: 1, offset: 0 })
        .then((x) => ({
          all: x.waitingCount,
          oldest: x.requests[0] ? inboxRow(x.requests[0]) : null,
        }))
        .catch(() => null),
    ]);
    // #86 S4 (lead r173): how many of them changed since the request; ui
    // r167 (Product/UX r125 S2, r166 S3): a year-end close out of date isn't.
    const changed = [
      ...b.batches.filter((r) => !batchOutOfDate(r) && !batchCantPost(r)),
      ...a.approvals.filter((r) => !approvalOutOfDate(r)),
    ].filter((r) => r.effectiveStatus === 'stale').length;
    return {
      batches: b.batches.length,
      singles: a.approvals.length,
      changed,
      all:
        Math.max(b.batches.length, a.approvals.length) >= LIST_LIMIT
          ? inbox?.all ?? 0
          : 0,
      oldest: inbox?.oldest ?? null,
    };
  });
}
// Home's company name until the company view answers: the session's.
const homeName = computed(
  () =>
    company.data.value?.companyName ||
    session.company?.name ||
    session.company?.id ||
    ''
);
const homeIntro = computed(() => {
  const c = company.data.value;
  if (!c) return '';
  const country = countryName(c.country, session.lang) || c.country;
  return c.fiscalYearStart && c.fiscalYearEnd
    ? t('home.intro', {
        country,
        currency: c.currency,
        from: day(c.fiscalYearStart),
        to: day(c.fiscalYearEnd),
      })
    : `${country} · ${c.currency}`;
});
const bank = useLoad(() => api.view<BankView>(token(), 'bank'));
const bankShown = computed(() =>
  (bank.data.value?.accounts ?? []).filter(bankAccountInUse)
);
const actions = useLoad(() =>
  api.view<AgentActionsView>(token(), 'agent-actions', { limit: '1' })
);

/** The first month the books leave open (lib/home), today. */
const openMonth = computed(() => {
  const c = company.data.value;
  return c ? firstOpenMonth(c.lockDate, c.booksStart, today()) : null;
});
const openEnded = computed(
  () => !!openMonth.value && monthEnded(openMonth.value, today())
);
const behind = computed(
  () => openEnded.value && isBehind(openMonth.value!, today())
);
const openMonthWords = computed(() =>
  openMonth.value ? monthWords(openMonth.value, session.lang) : ''
);
/** The same, opening a sentence. */
const openMonthLead = computed(() =>
  openMonth.value ? monthLead(openMonth.value, session.lang) : ''
);
/** Month end's check for the first open month, once it has ended (§3). */
function readClose() {
  const m = openMonth.value;
  if (!m || !openEnded.value) {
    reads.close.state = 'ok';
    reads.close.data = null;
    return Promise.resolve();
  }
  return readInto(reads.close, async () =>
    (
      await api.view<{ periodClose: PeriodCloseCheck }>(
        token(),
        'period-close',
        { from: m.from, to: m.to }
      )
    ).periodClose
  );
}
/** Customers who owe, overdue today (§3). */
function readOverdue() {
  return readInto(reads.overdue, async () =>
    (
      await api.view<{ overdue: OverdueView }>(token(), 'overdue', {
        asOf: today(),
        side: 'receivable',
      })
    ).overdue
  );
}
// issue 112 v2 (Product/UX S3-2): a household's revenue against the
// 1-billion threshold; task hm6: and its returns calendar's next return.
// The household view for today alone: its threshold is the year to date.
// An approver's read (a viewer's is refused).
function readHousehold() {
  if (!isHousehold(company.data.value) || session.role !== 'approver') {
    reads.household.state = 'ok';
    reads.household.data = null;
    return Promise.resolve();
  }
  const d = today();
  return readInto(
    reads.household,
    async () =>
      (
        await api.view<{ household: HouseholdView }>(token(), 'household', {
          from: d,
          to: d,
        })
      ).household
  );
}
// issue 116 (task vn12): a micro-enterprise over the size limits by its
// books; an approver's read.
function readMicroSize() {
  if (
    company.data.value?.organizationType !== 'micro' ||
    session.role !== 'approver'
  ) {
    reads.microSize.state = 'ok';
    reads.microSize.data = null;
    return Promise.resolve();
  }
  return readInto(
    reads.microSize,
    async () =>
      (await api.view<{ microSize: MicroSize | null }>(token(), 'micro-size'))
        .microSize
  );
}

/** Issue 293: big purchases a bank payment can still save, in Vietnam. */
function readPayByBank() {
  if (company.data.value?.country !== 'Vietnam') {
    reads.payByBank.state = 'ok';
    reads.payByBank.data = null;
    return Promise.resolve();
  }
  return readInto(
    reads.payByBank,
    async () =>
      (await api.view<{ payByBank: PayByBank | null }>(token(), 'pay-by-bank'))
        .payByBank
  );
}

/** Issue 310: messages and answers that only the owner can settle. */
function readAsking() {
  if (!isOwnerSignIn()) {
    reads.asking.state = 'ok';
    reads.asking.data = null;
    return Promise.resolve();
  }
  return readInto(reads.asking, () => api.askingSwitch(token()));
}

/** Issue 308: recurring periods that nobody billed or booked. */
function readRecurring() {
  return readInto(reads.recurring, async () => {
    const { recurringOpen } = await api.view<{
      recurringOpen: RecurringOpenView;
    }>(token(), 'recurring-open');
    return recurringOpen.templates.filter((o) => o.open.length || o.stopped);
  });
}

/** Issue 365: people whose sign-in doesn't count any more, for the owner. */
function readSignIns() {
  if (!isOwnerSignIn()) {
    reads.signIns.state = 'ok';
    reads.signIns.data = null;
    return Promise.resolve();
  }
  return readInto(reads.signIns, async () => {
    // Issue 398: and cashiers whose sign-in the owner should make new.
    const [people, till] = await Promise.all([
      api.credentials(token()),
      api.cashiers(token()),
    ]);
    return {
      people: unverifiedOf(people.credentials),
      till: { ...till, cashiers: toMakeNew(till.cashiers) },
    };
  });
}

// #68: the agent's refused calls (S1-1): one alert per open scope, the
// company's, then the installation's (the owner's only). A failed read
// shows nothing here: the rest of Home doesn't wait on it.
const access = useLoad(() => api.agentAccess(token()));
const allAlerts = computed(() => openAlerts(access.data.value));
/**
 * #83 P3 (Product/UX S2-1, lead r106): a workspace alert's "Open Companies"
 * lands on this company's row, where the owner replaces or unlinks its key.
 * A further company's approver can't do either: their alert says to ask
 * the installation's owner instead. Product/UX S3-1: for a workspace that
 * keeps another company, the alert's own fix needs no owner, so the line
 * only offers them.
 */
const isWorkspace = (a: AccessAlert) =>
  a.scope === 'company' && WORKSPACE_REASONS.includes(a.reason);
// tools r116 (Product/UX's new S3): a tie that ended has nothing to ask.
const askOwner = (a: AccessAlert) =>
  isWorkspace(a) && access.data.value?.owner === false && !a.settledAt;
const alertTo = (a: AccessAlert) =>
  isWorkspace(a)
    ? {
        name: 'companies',
        query: { company: access.data.value?.company.id ?? 'main' },
      }
    : actionKey(a.reason) === 'agentAccess.do.connectAll'
    ? { name: a.action, query: { agents: '1' } }
    : { name: a.action };
/**
 * #83 P4 (S3-5): the owner's Home names each further company whose agent
 * was refused for its workspace (its own approver can't act), and any
 * company in a contest, one line each, to its row on Companies. Read only
 * once Home's own alerts say the session is the owner's.
 */
const listed = useLoad(() => api.companies(token()));
const attention = computed(() =>
  access.data.value?.owner && listed.data.value?.owner
    ? workspaceAttention(
        listed.data.value.companies,
        access.data.value.company.id
      )
    : []
);
/**
 * lead r113 (Product/UX's P4 look, S3): the owner's own alert from a tied
 * workspace isn't shown while the tie's line below names this company: the
 * tie line says what to do (link one), the alert's "give it a workspace of
 * its own" would contradict it.
 */
const alerts = computed(() =>
  allAlerts.value.filter(
    (a) =>
      !(
        a.scope === 'company' &&
        a.tied &&
        attention.value.some(
          (x) =>
            x.why === 'contest' &&
            x.ids.includes(access.data.value?.company.id ?? '')
        )
      )
  )
);
const alertWords = (a: AccessAlert) =>
  a.agentConnected && !a.askOwner
    ? t('agentAccess.reason.approver_key_connected')
    : t(alertWordsKey(a)!, {
        at: when(a.at),
        name: a.name,
        linkedAt: a.settledAt ? when(a.settledAt) : '',
      });
/** lead r113 (S4-1): a tie's companies as the language lists them. */
const namesWords = (names: string[]) =>
  listNames(names, pack(session.lang).locale);
const dismissing = ref<AccessAlert | null>(null);
const dismissReason = ref('');
const dismissTried = ref(false);
const dismissSending = ref(false);
const dismissError = ref('');
function askDismiss(a: AccessAlert) {
  dismissing.value = a;
  dismissReason.value = '';
  dismissTried.value = false;
  dismissError.value = '';
}
function closeDismiss() {
  if (!dismissSending.value) dismissing.value = null;
}
async function sendDismiss() {
  const a = dismissing.value;
  if (!a) return;
  dismissTried.value = true;
  dismissError.value = '';
  if (!dismissReason.value.trim()) {
    // lead r97 (Product/UX S4 12): to the field that says why.
    void focusAfter('#home-agent-dismiss-reason');
    return;
  }
  dismissSending.value = true;
  try {
    await api.dismissAgentAccess(
      token(),
      a.scope,
      ownerAct(session.name, dismissReason.value)
    );
    dismissing.value = null;
    await access.load();
    // lead r90 (S3 4): on to the next alert, or the page's heading.
    void focusAfter(
      alerts.value.length ? '[data-test="home-agent-alert"]' : 'main h1'
    );
  } catch (err) {
    dismissError.value = handleError(err);
  } finally {
    dismissSending.value = false;
  }
}

/** The household's threshold line (issue 112 v2), now its card's detail. */
const threshold = computed(() => reads.household.data?.threshold ?? null);
const householdLine = computed(() => {
  const th = threshold.value;
  if (!th) return '';
  if (th.status === 'crossed' || th.status === 'overAllYear')
    return th.crossedOn
      ? t('home.household.crossed', { day: day(th.crossedOn) })
      : t('home.household.overAllYear');
  if (th.status === 'near')
    return t('home.household.near', { percent: num(th.percentOfThreshold) });
  return '';
});
const next = computed(() =>
  nextReturn(reads.household.data?.returns?.calendar, today())
);
const returnName = (e: NonNullable<typeof next.value>['entry']) =>
  `${e.formWords[session.lang]}, ${e.period.words[session.lang]}`;

/**
 * "Connect your agent" (§4, PRODUCTUX-1 P1: first): for the owner's
 * sign-in (who can show the key), while the agent has never sent its key,
 * and only when no agent-access alert says so already.
 */
const agentCard = computed(
  () =>
    isOwnerSignIn() &&
    !!access.data.value &&
    !access.data.value.company.keyInUseAt &&
    !alerts.value.length
);

/** The approvals card (§1): the count and the oldest, never a money total. */
function approvalCard(w: Waiting): HomeCard | null {
  const count = w.batches + w.singles;
  if (!count) return null;
  const o = w.oldest;
  const money = (a: string, c: string) => `${amt(a, c)} ${c}`;
  const what = o ? inboxWhat(t, tn, o, money, amt) : '';
  const who = o ? inboxWho(t, o.overview) : '';
  const asked = o ? when(o.requestedAt) : '';
  const about = (one: boolean) =>
    !o
      ? ''
      : t(
          `home.approval.${one ? 'one' : 'oldest'}${who ? 'Detail' : 'DetailNoParty'}`,
          { what, who, when: asked }
        );
  const changed = !w.changed
    ? ''
    : w.all
    ? ` ${t('home.approval.changedAtLeast', { count: w.changed })}`
    : ` ${tn('home.approval.changed', w.changed)}`;
  if (count === 1) {
    const total = o?.overview.total;
    const docs = o?.kind === 'batch' ? o.overview.documents : 0;
    // Task ac1 (issue 245): with a write-off the figure is the money that moved;
    // what was settled and written off follows in the words.
    const paid = o?.overview.payment;
    const rest = paid
      ? ` ${t('home.approval.writtenOff', {
          settled: amt(paid.settled, total?.currency),
          writtenOff: amt(paid.writtenOff, total?.currency),
        })}`
      : '';
    return {
      key: 'approval',
      icon: 'seal-check',
      title: t('home.approval.oneTitle'),
      figure: total
        ? amt(paid ? paid.moved : total.amount, total.currency)
        : docs
        ? String(docs)
        : '',
      unit: total
        ? total.currency
        : docs
        ? tn('home.approval.documents', docs)
        : '',
      detail: about(true) + rest + changed,
      action: t('home.approval.review'),
      to: o ? { name: 'detail', params: { id: o.id } } : { name: 'list' },
    };
  }
  const parts = [
    w.batches ? tn('count.batch', w.batches) : '',
    w.singles ? tn('count.single', w.singles) : '',
  ].filter(Boolean);
  const days = o ? daysSince(o.requestedAt, Date.now()) : null;
  return {
    key: 'approval',
    icon: 'seal-check',
    title: w.all
      ? tn('inbox.pager.waiting', w.all)
      : t('home.waitingCount', { what: parts.join(t('list.and')) }),
    figure:
      days === null
        ? ''
        : days
        ? tn('home.approval.waited', days)
        : t('home.approval.waitedToday'),
    unit:
      days === null
        ? ''
        : days
        ? t('home.approval.oldestUnit')
        : t('home.approval.askedUnit'),
    detail: (about(false) + changed).trim(),
    action: t('home.approval.reviewAll'),
    to: { path: '/approvals', query: { status: 'pending' } },
  };
}

/** The close card (§2, §3): the first open month, once it has ended. */
function closeCard(c: PeriodCloseCheck): HomeCard {
  const open = checkItems(c).filter((i) => !i.ok);
  const count = open.reduce((n, i) => n + i.count, 0);
  const month = openMonthWords.value;
  /** Issue 349: only something to review, corrected after the month. */
  const later = correctedLater(c);
  const named = open.map((i) =>
    i.key === 'trialBalance' || i.key === 'yearStart' || i.key === 'unnamed'
      ? t(plain(`home.close.item.${i.key}${later ? 'Since' : ''}`))
      : tn(`home.close.item.${i.key}`, i.count)
  );
  const what = listNames(named, pack(session.lang).locale);
  const review = !count && readFirst(c);
  const behindWords = behind.value
    ? `${t('home.close.behind', { month: openMonthLead.value })} `
    : '';
  return {
    key: 'close',
    icon: 'calendar-check',
    title: count
      ? t('home.close.title', { month })
      : t(review ? 'home.close.review' : 'home.close.ready', {
          month: openMonthLead.value,
        }),
    figure: count ? String(count) : '',
    unit: later
      ? t('home.close.unitReview')
      : count
      ? tn('home.close.unit', count)
      : '',
    detail:
      behindWords +
      (count
        ? t(later ? 'home.close.toReview' : 'home.close.open', { what })
        : t(review ? 'home.close.reviewDetail' : 'home.close.readyDetail')),
    action: t('home.close.action'),
    to: {
      name: 'month-end',
      query: { from: c.fromDate, to: c.toDate },
    },
    tone: behind.value ? 'attention' : 'default',
  };
}

/** Bills to pay by bank before their VAT comes off, past due first. */
function payByBankCard(p: PayByBank): HomeCard {
  const parts = [
    p.late ? t('home.payByBank.late', { count: p.late }) : '',
    p.soon ? t('home.payByBank.soon', { count: p.soon }) : '',
    t('home.payByBank.vat', { amount: amt(p.total, 'VND') }),
    p.drafted ? t('home.payByBank.drafted', { count: p.drafted }) : '',
  ];
  return {
    key: 'payByBank',
    icon: 'bank',
    title: tn('home.payByBank.title', p.late + p.soon),
    figure: day(p.payBy),
    unit: t('home.payByBank.unit'),
    detail: parts.filter(Boolean).join(' '),
    action: t('home.payByBank.action'),
    to: { name: 'vat-return', query: { period: p.period, bills: 'pay' } },
    tone: 'attention',
  };
}

const cards = computed<HomeCard[]>(() => {
  const out: HomeCard[] = [];
  if (agentCard.value)
    out.push({
      key: 'agent',
      icon: 'robot',
      title: t('home.agent.title'),
      detail: t('home.agent.detail'),
      action: t('home.agent.action'),
      to: { name: 'agent-key' },
    });
  // PRODUCTUX-1: a viewer can't approve, so no approvals card: loadNeeds
  // doesn't read what waits for a viewer.
  if (reads.waiting.data) {
    const a = approvalCard(reads.waiting.data);
    if (a) out.push(a);
  }
  const asking = reads.asking.data;
  if (asking && asking.answers + asking.unsettled)
    out.push({
      key: 'asking',
      icon: 'robot',
      title: t('asking.title'),
      detail: [
        asking.answers && t('home.asking.answers', { count: asking.answers }),
        asking.unsettled &&
          t('home.asking.unsettled', { count: asking.unsettled }),
      ]
        .filter(Boolean)
        .join(' '),
      action: t('home.asking.action'),
      to: { name: 'asking' },
      tone: 'attention',
    });
  if (reads.close.data) out.push(closeCard(reads.close.data));
  if (reads.payByBank.data) out.push(payByBankCard(reads.payByBank.data));
  const n = next.value;
  if (n && n.days >= 0 && n.days <= RETURN_CARD_DAYS)
    out.push({
      key: 'return',
      icon: 'file-text',
      title: returnName(n.entry),
      figure: day(n.entry.due),
      unit: t('home.return.unit'),
      detail: n.days
        ? tn('home.return.inDays', n.days)
        : t('home.return.today'),
      action: t('home.return.action'),
      to: { name: 'household', query: { return: n.entry.key } },
      tone: 'attention',
    });
  const th = threshold.value;
  if (th && householdLine.value) {
    const near = th.status === 'near';
    out.push({
      key: 'threshold',
      icon: 'receipt',
      title: t('home.threshold.title'),
      figure: near
        ? `${num(th.percentOfThreshold)}%`
        : th.crossedOn
        ? day(th.crossedOn)
        : '',
      unit: near
        ? t('home.threshold.ofUnit')
        : th.crossedOn
        ? t('home.threshold.crossedUnit')
        : '',
      detail: householdLine.value,
      action: t('home.household.open'),
      to: { name: 'household' },
      tone: near ? 'default' : 'attention',
    });
  }
  // Only when over for every line of business (Product/UX S3-2): a trading
  // company within its own limits could never clear the card.
  const size = reads.microSize.data;
  if (size && overAnySector(size))
    out.push({
      key: 'microSize',
      icon: 'receipt',
      title: t('home.microSize.title'),
      detail: t(
        overByCapitalAlone(size)
          ? 'home.microSize.capital'
          : 'home.microSize.any',
        { from: day(size.changeFrom) }
      ),
      action: t('home.microSize.action'),
      to: { name: 'accounting-books' },
    });
  const o = overdueFacts(reads.overdue.data);
  if (o) {
    const currency = company.data.value?.currency ?? '';
    out.push({
      key: 'overdue',
      icon: 'clock',
      title: tn('home.overdue.title', o.customers),
      figure: amt(o.total, currency),
      unit: currency,
      detail: o.oldest
        ? tn('home.overdue.oldest', o.oldest.days, { invoice: o.oldest.name })
        : '',
      action: t('home.overdue.action'),
      // Issue 236 round 3 (Product/UX S4): the owner's Monday start opens
      // Collections, who to call first; Overdue is one link from there.
      to: { name: 'collections' },
    });
  }
  return orderCards(out);
});

type NeedRead =
  | 'close'
  | 'overdue'
  | 'household'
  | 'microSize'
  | 'payByBank'
  | 'asking'
  | 'signIns'
  | 'recurring';
/**
 * The reads Try again is asking again: still named in the line (with the
 * button loading) until they answer, so Needs you never says "Nothing
 * needs you" meanwhile (verdict v1, S2).
 */
const retryingKeys = ref<NeedRead[]>([]);
/** The reads that failed, in words, for the one "couldn't check" line. */
const failed = computed(() =>
  (
    [
      'close',
      'overdue',
      'household',
      'microSize',
      'payByBank',
      'asking',
      'signIns',
      'recurring',
    ] as const
  ).filter(
    (k) => reads[k].state === 'failed' || retryingKeys.value.includes(k)
  )
);
const failedWords = computed(() =>
  listNames(
    failed.value.map((k) => t(`home.unchecked.${k}`)),
    pack(session.lang).locale
  )
);
const retrying = ref(false);
async function retryFailed() {
  const keys = [...failed.value];
  const go = { close: readClose, overdue: readOverdue, household: readHousehold, microSize: readMicroSize, payByBank: readPayByBank, signIns: readSignIns, asking: readAsking, recurring: readRecurring };
  retryingKeys.value = keys;
  retrying.value = true;
  try {
    await Promise.all(keys.map((k) => go[k]()));
  } finally {
    retryingKeys.value = [];
    retrying.value = false;
  }
  // PRODUCTUX-2 S3-1: the button was disabled while it ran, so focus fell
  // to the page. Still failing: back to Try again; answered: the line goes
  // with its button, on to Needs you, so the next Tab reaches the new card.
  void focusAfter(
    failed.value.length
      ? '[data-test=home-unchecked-retry]'
      : '#needs-you-heading'
  );
}

/**
 * Issue 168 (task cur2, Product/UX cur2 ask 2): this company's currency is
 * no longer in use. Its attention comes from the company read, not Needs
 * you's, so it shows first in Needs you in every state (loading, the
 * block's error, ready), until this person dismisses it on this device.
 */
const withdrawn = computed(() =>
  currencyWithdrawnOf(company.data.value?.currencyWithdrawn)
);
const withdrawnFrom = computed<FromCompany>(() => ({
  companyName: company.data.value?.companyName ?? '',
  country: company.data.value?.country ?? '',
  fiscalYearStart: company.data.value?.fiscalYearStart,
  fiscalYearEnd: company.data.value?.fiscalYearEnd,
  organizationType: company.data.value?.organizationType ?? null,
  chartOfAccounts: company.data.value?.chartOfAccounts ?? null,
}));
const seenBy = (code: string): SeenBy => ({ ...seenPerson(session), code });
const withdrawnDismissedNow = ref<string | null>(null);
const showWithdrawn = computed(() => {
  const w = withdrawn.value;
  if (!w || withdrawnDismissedNow.value === w.code) return false;
  return !withdrawnDismissed(seenBy(w.code));
});
function dismissWithdrawn() {
  const w = withdrawn.value;
  if (!w) return;
  storeWithdrawnDismissed(seenBy(w.code));
  withdrawnDismissedNow.value = w.code;
  onToNeedsYou();
}
/** Q3: a dismissed notice's focus goes on to Needs you's heading. */
function onToNeedsYou() {
  void focusAfter(
    needsState.value === 'ready' ? '#needs-you-heading' : '#home-needs-wait'
  );
}

/** Needs you's one state: loading until every read it waits on settles. */
const companySettled = ref(false);
const accessSettled = ref(false);
const needsState = computed<'loading' | 'error' | 'ready'>(() => {
  const waiting = session.role === 'viewer' ? 'ok' : reads.waiting.state;
  if (waiting === 'failed') return 'error';
  const all = [waiting, reads.close.state, reads.overdue.state, reads.household.state, reads.microSize.state, reads.payByBank.state, reads.signIns.state, reads.asking.state, reads.recurring.state];
  if (
    !companySettled.value ||
    !accessSettled.value ||
    all.some((x) => x === 'idle' || x === 'loading')
  )
    return retrying.value ? 'ready' : 'loading';
  return 'ready';
});
const waitingError = computed(() => t('home.approval.failed'));

/** Where the books are (StatusBand). */
const band = computed<BandItem[]>(() => {
  const c = company.data.value;
  if (!c) return [];
  const items: BandItem[] = [];
  const m = openMonth.value;
  items.push({
    key: 'closed',
    icon: 'lock-simple',
    label: t('home.band.closed'),
    value: c.lockDate
      ? t('home.band.to', { date: day(c.lockDate) })
      : t('home.band.notYet'),
    note: !m
      ? undefined
      : openEnded.value
      ? t('home.band.stillOpen', { month: openMonthLead.value })
      : c.lockDate
      ? t('home.band.upToDate')
      : c.booksStart
      ? t('home.band.booksStart', { date: day(c.booksStart) })
      : undefined,
    warn: behind.value,
    to: { name: 'month-end' },
    link: t('home.monthEnd'),
  });
  if (bank.data.value) {
    const f = bankFact(bank.data.value.accounts ?? []);
    items.push({
      key: 'bank',
      icon: 'bank',
      label: t('home.band.bank'),
      value: f.to ? t('home.band.to', { date: day(f.to) }) : t('home.band.notYet'),
      note: f.differs.length === 1
        ? t('home.band.differs', { account: f.differs[0] })
        : f.differs.length
        ? tn('home.band.differsMany', f.differs.length)
        : f.linesOpen
        ? tn('home.band.linesOpen', f.linesOpen)
        : !f.anyStatement
        ? t('home.band.noStatement')
        : tn('home.band.accounts', f.accounts),
      warn: f.differs.length > 0,
      to: '/bank',
      link: t('home.band.bankLink'),
    });
  }
  const n = next.value;
  if (n)
    items.push({
      key: 'return',
      icon: 'calendar-blank',
      label: t('home.band.return'),
      value: t('home.band.due', { date: day(n.entry.due) }),
      note: returnName(n.entry),
    });
  const last = actions.data.value?.actions?.[0];
  if (actions.data.value)
    items.push({
      key: 'agent',
      icon: 'robot',
      label: t('home.band.agent'),
      value: last
        ? t('home.band.lastRecorded', { when: when(last.created) })
        : access.data.value && !access.data.value.company.keyInUseAt
        ? t('home.band.notConnected')
        : t('home.band.nothingYet'),
      // PRODUCTUX-1: only while the card it points at is there.
      note: agentCard.value ? t('home.band.connectAbove') : undefined,
      to: '/activity',
      link: t('home.band.activity'),
    });
  return items;
});
const cash = computed(() =>
  bank.data.value ? cashInBank(bank.data.value.accounts ?? []) : null
);

const readNeeds = () => [
  readOverdue(),
  readSignIns(),
  readAsking(),
  readRecurring(),
  ...(session.role === 'viewer' ? [] : [readWaiting()]),
];
/** These go by the company, once it is read. */
const readCompanyNeeds = () => [
  readClose(),
  readHousehold(),
  readMicroSize(),
  readPayByBank(),
];
/** Needs you's reads; Try again on the block's error reads them all again. */
const loadNeeds = (companyRead: Promise<unknown> = Promise.resolve()) =>
  Promise.all([
    ...readNeeds(),
    companyRead.then(() => Promise.all(readCompanyNeeds())),
  ]);
usePageLook({
  shown: () => (needsState.value === 'ready' ? true : null),
  loading: () => needsState.value === 'loading' || retrying.value,
  async again() {
    const all: (() => void)[] = [];
    answers = all;
    const asked = [...readNeeds(), ...readCompanyNeeds()];
    answers = null;
    await Promise.all(asked);
    return () => all.forEach((show) => show());
  },
});
// Closed meanwhile, in another tab: the check is of the next month then.
watch(
  () => openMonth.value?.from,
  () => {
    if (needsState.value === 'ready') void readClose();
  }
);

// The charts (#26) start only once the company, what waits for approval
// and the bank have answered, so they never hold those up.
const chartsReady = ref(false);
onMounted(() => {
  const companyRead = company.load();
  const first = [companyRead, loadNeeds(companyRead), bank.load()];
  void companyRead.finally(() => (companySettled.value = true));
  void actions.load();
  void access
    .load()
    .then(() => {
      if (access.data.value?.owner) void listed.load();
    })
    .finally(() => (accessSettled.value = true));
  void Promise.allSettled(first).then(() => (chartsReady.value = true));
});
</script>

<template>
  <main class="p-3 sm:p-6 space-y-6" data-test="home">
    <PageHeader>
      <template #title
        ><span data-test="home-name">{{ homeName }}</span></template
      >
      <template v-if="homeIntro" #intro
        ><span data-test="home-company">{{ homeIntro }}</span></template
      >
    </PageHeader>
    <!-- One stop under the header (docs/design.md, Notices): the agent's
         refused calls, one block per open scope, each with its action and
         Dismiss (PRODUCTUX-1 Q4). -->
    <Notice v-if="alerts.length" level="stop" data-test="home-agent-alerts">
      <div class="home-alert-blocks">
        <div
          v-for="a in alerts"
          :key="a.scope"
          class="home-alert-block"
          :data-scope="a.scope"
          :data-reason="a.reason"
          data-test="home-agent-alert"
          tabindex="-1"
        >
          <p data-test="home-agent-alert-words">{{ alertWords(a) }}</p>
          <p class="text-sm" data-test="home-agent-alert-count">
            {{ tn('agentAccess.count', a.count, { first: when(a.firstAt) }) }}
          </p>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <!-- lead r97 (Product/UX r3 S3): once the agent sends its own key,
                 replacing the approver key is what's left: the button. A link
                 out (the docs), so Button's look on an anchor. -->
            <a
              v-if="a.agentConnected && !a.askOwner"
              :href="REPLACE_KEY_DOC"
              target="_blank"
              rel="noopener noreferrer"
              class="ui-btn"
              data-variant="primary"
              data-size="sm"
              data-test="home-agent-alert-action"
              >{{ t('agentAccess.howReplace') }}</a
            >
            <!-- lead r122 (#83 reading 3a): Companies opens on its "Connect your
                 agents" step (?agents=1) only for that action's reasons (no key,
                 an unknown key); a workspace refusal or a refused folder isn't
                 about connecting agents. -->
            <p
              v-else-if="askOwner(a)"
              class="text-sm"
              data-test="home-agent-alert-ask-owner"
            >
              {{
                t(
                  a.tied
                    ? 'agentAccess.askOwnerTied'
                    : a.reason === 'workspace_has_company'
                    ? 'agentAccess.askOwnerHasCompany'
                    : 'agentAccess.askOwner'
                )
              }}
            </p>
            <!-- tools r116 (Product/UX's new S3): a tie that ended with this
                 company linked: its words say to dismiss it once the agent
                 works, so there's nothing to open. -->
            <!-- ui r175 (Product/UX r171 S3): a further company's approver
                 whose agent now sends its own key: nothing to open; the words
                 (ask the owner) and Dismiss are the next step. -->
            <Button
              v-else-if="!a.settledAt && !(a.agentConnected && a.askOwner)"
              :to="alertTo(a)"
              size="sm"
              data-test="home-agent-alert-action"
              >{{ t(actionKey(a.reason)) }}</Button
            >
            <Button
              variant="outline"
              size="sm"
              data-test="home-agent-alert-dismiss"
              @click="askDismiss(a)"
              >{{ t('agentAccess.dismiss') }}</Button
            >
          </div>
          <!-- lead r99 addendum 2: the alert says the reason in words; a raw
               code (company_token_required) means nothing to the owner, so
               Details is there only for what it adds (Agent activity keeps the
               code). -->
          <details
            v-if="
              a.reason === 'approver_key' && !a.agentConnected && !a.askOwner
            "
            class="mt-2 text-sm"
            data-test="home-agent-alert-details"
          >
            <summary class="cursor-pointer">
              {{ t('agentAccess.details') }}
            </summary>
            <a
              :href="REPLACE_KEY_DOC"
              target="_blank"
              rel="noopener noreferrer"
              class="link block mt-1"
              data-test="home-agent-alert-replace"
              >{{ t('agentAccess.howReplace') }}</a
            >
          </details>
        </div>
      </div>
    </Notice>
    <!-- Issue 359: the approval rules, what waits for the owner. -->
    <ApprovalRulesNotice v-if="isOwnerSignIn()" />
    <!-- Issue 360: the passkeys, what the owner should know of them. -->
    <PasskeysNotice v-if="isOwnerSignIn()" />
    <!-- Keys shown at a web address lately: the installation's owner alone. -->
    <KeysShownNotice
      v-if="listed.data.value?.owner"
      :view="listed.data.value"
      @dismissed="onToNeedsYou"
    />
    <!-- Issue 361: until the owner has explained it; and the record off. -->
    <BooksChangedNotice home />
    <!-- Issue 384: posted invoices whose lines the owner can put back. -->
    <ChangedInvoicesNotice v-if="isOwnerSignIn()" />

    <NoteTotalsNotice v-if="isOwnerSignIn()" />
    <OpenAmountsNotice v-if="isOwnerSignIn()" />
    <!-- Issue 376: these books were a copy until lately. -->
    <PostedAsCopyNotice v-if="isOwnerSignIn()" />
    <!-- Issue 414: the owner's own password, until there is one. -->
    <OwnerPasswordNotice v-if="isOwnerSignIn()" />
    <!-- #84: a company whose country gives no one zone shows its times in
         UTC: said here, on Home only, until a zone is picked. -->
    <Notice
      v-if="company.data.value?.timeZoneSource === 'fallback'"
      level="note"
      data-test="home-zone-fallback"
    >
      {{ zoneFallbackWords(company.data.value) }}
      <!-- Issue 247: the time zone is a company row of Settings, the
           owner's: anyone else reads the note without the link. -->
      <template v-if="isOwnerSignIn()" #action
        ><router-link
          :to="{ name: 'settings', query: { focus: 'zone' } }"
          class="link"
          data-test="home-zone-pick"
          >{{ t('home.zone.pick') }}</router-link
        ></template
      >
    </Notice>
    <Alert v-if="company.error.value" tone="error">{{
      company.error.value
    }}</Alert>

    <!-- Needs you: one StateBlock throughout, so it says "Loaded" once
         it's in; NeedsYou brings its own heading when ready. -->
    <div class="space-y-3" data-test="home-waiting">
      <!-- Issue 414: who signed in for the first time, until it is seen. -->
      <FirstSignIns v-if="isOwnerSignIn()" />
      <h2
        v-if="needsState !== 'ready'"
        id="home-needs-wait"
        tabindex="-1"
        class="text-lg font-semibold"
      >
        {{ t('needsYou.heading') }}
      </h2>
      <CurrencyWithdrawnAttention
        v-if="needsState !== 'ready' && showWithdrawn && withdrawn"
        :withdrawn="withdrawn"
        :from="withdrawnFrom"
        :may-create="isOwnerSignIn()"
        @dismiss="dismissWithdrawn"
      />
      <SignInsNotice
        v-if="needsState !== 'ready' && reads.signIns.data?.people.length"
        :credentials="reads.signIns.data.people"
        home
      />
      <CashiersNotice
        v-if="needsState !== 'ready' && reads.signIns.data?.till.cashiers.length"
        v-bind="reads.signIns.data.till"
        home
      />
      <RecurringOpenNotice
        v-if="needsState !== 'ready' && reads.recurring.data?.length"
        :templates="reads.recurring.data"
      />
      <StateBlock
        :state="needsState"
        :rows="2"
        :error="waitingError"
        retry-focus="block"
        @retry="loadNeeds()"
      >
        <NeedsYou :items="cards" :incomplete="failed.length > 0">
          <template #first>
            <CurrencyWithdrawnAttention
              v-if="showWithdrawn && withdrawn"
              :withdrawn="withdrawn"
              :from="withdrawnFrom"
              :may-create="isOwnerSignIn()"
              @dismiss="dismissWithdrawn"
            />
            <!-- Issue 365: people whose sign-in doesn't count any more. -->
            <SignInsNotice
              v-if="reads.signIns.data?.people.length"
              :credentials="reads.signIns.data.people"
              home
            />
            <!-- Issue 398: cashiers to make a new sign-in in time. -->
            <CashiersNotice
              v-if="reads.signIns.data?.till.cashiers.length"
              v-bind="reads.signIns.data.till"
              home
            />
            <!-- Issue 308: recurring periods nobody billed or booked. -->
            <RecurringOpenNotice
              v-if="reads.recurring.data?.length"
              :templates="reads.recurring.data"
            />
            <!-- Issue 363 (Product/UX): an older company file was put back:
                 the agent key stays needed until the owner decides. -->
            <Notice
              v-if="access.data.value?.company.key?.keptOn"
              level="attention"
              data-test="home-agent-key-review"
            >
              {{ t('agentKey.always.review') }}
              <template #action
                ><router-link
                  :to="{ name: 'agent-key' }"
                  class="link"
                  data-test="home-agent-key-review-open"
                  >{{ t('agentKey.always.reviewOpen') }}</router-link
                ></template
              >
            </Notice>
          </template>
          <p
            v-if="failed.length"
            class="home-unchecked"
            data-test="home-unchecked"
          >
            <span>{{ t('home.uncheckedLine', { what: failedWords }) }}</span>
            <Button
              variant="outline"
              size="sm"
              :loading="retrying"
              data-test="home-unchecked-retry"
              @click="retryFailed"
              >{{ t('app.retry') }}</Button
            >
          </p>
          <!-- #83 P4 (S3-5), PRODUCTUX-1 S3-1: further companies' workspace
               refusals and ties, the owner's only: an attention here, in
               the section about where the owner is needed. -->
          <Notice
            v-if="attention.length"
            level="attention"
            data-test="home-workspace-others"
          >
            <ul class="space-y-1">
              <!-- lead r113 (S4-1): one line per tie, naming its companies and
                   workspace; (S4-2) a refusal before a first call's link says so.
                   tools r116 (Product/UX S4-2): a tie of two says "neither". -->
              <li
                v-for="x in attention"
                :key="x.slug ?? x.id"
                :data-company="x.id"
                :data-why="x.why"
                data-test="home-workspace-other"
              >
                {{
                  t(
                    x.why === 'contest' && x.names.length === 2
                      ? 'agentAccess.other.contestTwo'
                      : `agentAccess.other.${x.why}`,
                    {
                      name: x.names[0],
                      names: namesWords(x.names),
                      slug: x.slug ?? '',
                    }
                  )
                }}{{ ' '
                }}<RouterLink
                  class="link"
                  :to="{ name: 'companies', query: { company: x.id } }"
                  data-test="home-workspace-other-open"
                  >{{ t('agentAccess.do.companies') }}</RouterLink
                >
              </li>
            </ul>
          </Notice>
        </NeedsYou>
      </StateBlock>
    </div>

    <StateBlock
      v-if="!company.data.value && company.loading.value"
      state="loading"
      :rows="1"
    />
    <StatusBand v-else-if="band.length" :items="band" data-test="home-band" />

    <HomeCharts
      v-if="chartsReady && company.data.value"
      :fiscal-year-start="company.data.value.fiscalYearStart ?? null"
      :fiscal-year-end="company.data.value.fiscalYearEnd ?? null"
      :currency="company.data.value.currency"
      :bank-accounts="bankShown.map((a) => a.account)"
      :bank-failed="Boolean(bank.error.value)"
      :cash="cash"
    />

    <Dialog
      id="home-agent-dismiss"
      :open="!!dismissing"
      dismissal="explicit"
      role="alertdialog"
      data-test="home-agent-dismiss"
      @close="closeDismiss"
    >
      <template #title>{{ t('agentAccess.dismissTitle') }}</template>
      <template #description>
        <p
          v-if="dismissing?.reason === 'approver_key'"
          class="font-semibold"
          data-test="home-agent-dismiss-replace"
        >
          {{
            t(
              dismissing?.askOwner
                ? 'agentAccess.askOwnerKey.dismiss'
                : 'agentAccess.dismissReplace'
            )
          }}
        </p>
        <p
          v-else-if="
            dismissing && WORKSPACE_REASONS.includes(dismissing.reason)
          "
          class="font-semibold"
          data-test="home-agent-dismiss-workspace"
        >
          {{ t('agentAccess.dismissWorkspace') }}
        </p>
        <p>{{ t('agentAccess.dismissWhat') }}</p>
      </template>
      <div class="space-y-1" data-field="reason">
        <Label for="home-agent-dismiss-reason">{{
          t('companies.act.reason')
        }}</Label>
        <Textarea
          id="home-agent-dismiss-reason"
          v-model="dismissReason"
          rows="2"
          :aria-invalid="dismissTried && !dismissReason.trim()"
          data-test="home-agent-dismiss-reason"
        />
        <HelpText>{{
          t('companies.act.reasonHelp', { name: session.name })
        }}</HelpText>
        <FieldError
          v-if="dismissTried && !dismissReason.trim()"
          field="reason"
          >{{ t('companies.act.reasonRequired') }}</FieldError
        >
        <Alert
          v-if="dismissError"
          tone="error"
          data-test="home-agent-dismiss-error"
          >{{ dismissError }}</Alert
        >
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="dismissSending"
          data-test="home-agent-dismiss-cancel"
          @click="closeDismiss"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          :loading="dismissSending"
          data-test="home-agent-dismiss-send"
          @click="sendDismiss"
          >{{ t('agentAccess.dismiss') }}</Button
        >
      </template>
    </Dialog>
  </main>
</template>

<style>
/* Two alerts in one stop: each block apart, so their buttons never read
   as one row (PRODUCTUX-1 Q4). */
.home-alert-blocks > .home-alert-block + .home-alert-block {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid currentColor;
  border-top-color: color-mix(in srgb, currentColor 25%, transparent);
}
.home-alert-block:focus {
  outline: none;
}
.home-unchecked {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
</style>
