/**
 * ui r157 (issue 74 U1; agent r203c's routes, agent-tools/VIEW.md "Card
 * clearing (#74)"): card takings waiting on a clearing account until the
 * processor's payout reaches the bank.
 *
 *   GET  /api/view/card-clearing?method&asOf  { methods, method, clearing }
 *   POST /api/approvals/card-clearing         the owner turns it on
 *   POST /api/card-clearing/payout            drafts a payout from a bank
 *        line and asks for approval; it never posts
 *
 * The page and the Settings card read and send only these; the refusals
 * are said in words by `details.reason`, never by code.
 */
import { ApiError } from './api';
import type { Approval } from './view';
import { toUnits } from './money';

type T = (key: string, params?: Record<string, string | number>) => string;

/** A card method: Bank-type, not the setup's Bank or Transfer. */
export interface CardMethod {
  name: string;
  /** The account it posts to; null: none (card clearing isn't on for it). */
  account: string | null;
  /**
   * agent r204: its account is the clearing account the owner's switch
   * recorded for it (`clearingAccount`, null if never switched on). An
   * older answer has neither: a method with an account was on clearing.
   */
  onClearing?: boolean;
  clearingAccount?: string | null;
  /** agent r204: why it isn't on clearing, in English (the page words it). */
  note?: string | null;
  /**
   * task set3 P3b: where the owner's switch put its fees (null when it isn't
   * on clearing); whether it has takings posted. An older answer has neither.
   */
  feeAccount?: string | null;
  posted?: boolean;
}
export interface ClearingDay {
  date: string;
  taken: string;
  waiting: string;
}
/** get_card_clearing's answer (agent r200/r201). */
export interface Clearing {
  clearingAccount: string;
  asOf: string;
  balance: string;
  days: ClearingDay[];
  oldestWaiting: string | null;
  oldestWaitingDays: number | null;
  draftPayouts: DraftPayout[];
  availableForPayout: string;
}
export interface CardClearingView {
  methods: CardMethod[];
  method: string | null;
  /** null for a method not on clearing, or several on it and none named. */
  clearing: Clearing | null;
  note?: string | null;
}

/**
 * ui r157b (agent r204): where a card method stands, from its fields: on
 * card clearing; posting to no account; never switched on (no clearing
 * account recorded); or moved off the clearing account recorded for it.
 */
export type MethodState = 'on' | 'noAccount' | 'never' | 'moved';
export function methodState(m: CardMethod): MethodState {
  if (m.onClearing === undefined) return m.account ? 'on' : 'noAccount';
  if (m.onClearing) return 'on';
  if (!m.account) return 'noAccount';
  return m.clearingAccount ? 'moved' : 'never';
}
/** The name core gives the method it makes on first use (models/cardClearing). */
export const CARD_METHOD = 'Card';

/**
 * ui r156c (Product/UX r157 S3): the built-in "Card" in the session's
 * words, display only (the value sent stays "Card"); when another method is
 * itself named so, the built-in one says "(Card)" too (words-r156c case 1).
 */
export function methodLabel(
  name: string,
  t: T,
  names: readonly string[] = []
): string {
  if (name !== CARD_METHOD) return name;
  const label = t('cardClearing.cardName');
  if (label === name) return name;
  return names.includes(label) ? t('cardClearing.cardNameBoth') : label;
}

/**
 * ui r156c (Product/UX r157 S3): the payout's bank accounts, without any
 * card method's clearing account (the payout moves money out of it).
 */
export function payoutBanks<A extends { account: string; foreign?: boolean }>(
  accounts: readonly A[],
  methods: readonly CardMethod[],
  clearing: string | null = null
): A[] {
  const out = new Set(
    [...methods.map((m) => m.clearingAccount), clearing].filter(
      (x): x is string => !!x
    )
  );
  return accounts.filter((a) => !a.foreign && !out.has(a.account));
}

/** The method's state in the session's words (not the server's `note`). */
export function methodWords(
  m: CardMethod,
  t: T,
  names: readonly string[] = []
): string {
  return t(`cardClearing.state.${methodState(m)}`, {
    method: methodLabel(m.name, t, names),
    account: m.account ?? '',
    clearing: m.clearingAccount ?? '',
  });
}

/** The switch's answer (set_till_settings' cardClearing). */
export interface CardClearingOn {
  on: true;
  method: {
    name: string;
    account: string | null;
    created: boolean;
    onClearing: boolean;
  };
  clearingAccount: {
    name: string;
    accountNumber: string | null;
    created: boolean;
    parentMadeGroup?: string;
  };
  feeAccount: { name: string; accountNumber: string | null; created: boolean };
  notes?: string[];
}

export interface PayoutAnswer {
  draftedBy: string;
  payout: {
    name?: string;
    payout?: {
      clearingAccount: string;
      bankAccount: string;
      feeAccount: string | null;
      date: string;
      net: string;
      fees: string;
      gross: string;
      balanceBefore: string;
      balanceAfter: string;
      covers?: { date: string; amount: string }[];
      bankLine: string | null;
    };
  };
  approval: { kind: string; created: boolean; approval: Approval };
  replayed: boolean;
}

/** The days still waiting, oldest first (the server's order). */
export function waitingDays(c: Clearing): ClearingDay[] {
  return c.days.filter((d) => (toUnits(d.waiting) ?? 0n) > 0n);
}

/** The payout form, as typed. */
export interface PayoutForm {
  bankLine: string;
  fees: string;
  remark: string;
}
export type PayoutField = 'bankLine' | 'fees';
export const FEES = /^\d{1,13}(\.\d{1,2})?$/;

/** What to ask at the fields before anything is sent. */
export function payoutIssues(f: PayoutForm): PayoutField[] {
  const out: PayoutField[] = [];
  if (!f.bankLine) out.push('bankLine');
  if (f.fees.trim() && !FEES.test(f.fees.trim())) out.push('fees');
  return out;
}

/**
 * POST /api/card-clearing/payout's body: the line gives the day, the bank
 * and the net; fees and the note only when given; no feeAccount (card
 * clearing's own); `draftedBy` the signed-in name.
 */
export function payoutBody(
  method: string,
  f: PayoutForm,
  draftedBy: string,
  idempotencyKey: string
): Record<string, unknown> {
  const fees = f.fees.trim();
  const remark = f.remark.trim();
  return {
    method,
    bankLine: f.bankLine,
    ...(fees && toUnits(fees) !== 0n ? { fees } : {}),
    ...(remark ? { remark } : {}),
    draftedBy,
    idempotencyKey,
  };
}

/** The core's account refusals when card clearing is turned on. */
const ACCOUNT_REASONS: Record<string, string> = {
  ACCOUNT_CLOSED: 'cardClearing.refused.accountClosed',
  NOT_A_CLEARING_ACCOUNT: 'cardClearing.refused.notClearing',
  NOT_A_FEE_ACCOUNT: 'cardClearing.refused.notFee',
  PARENT_HAS_POSTINGS: 'cardClearing.refused.parentHasPostings',
  PARENT_IS_CLEARING: 'cardClearing.refused.parentIsClearing',
  CHART_UNKNOWN: 'cardClearing.refused.chartUnknown',
};

/**
 * A refusal in the session's words by `details.reason`, or null to show
 * the server's own words (one this page doesn't know).
 */
export function cardRefusal(
  err: unknown,
  t: T,
  day: (iso: string) => string,
  money: (v: string) => string,
  asked: { method?: string; line?: string } = {}
): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
  const reason = str('reason');
  if (reason === 'PAYOUT_ABOVE_CLEARING') {
    const drafted = (toUnits(str('drafted')) ?? 0n) > 0n;
    // ui r185 (sweep 481; Product/UX words-r185 W4c): the lowest isn't
    // said when it is the balance; nor the available amount when that is
    // the balance too.
    const same = (a: string, b: string) =>
      toUnits(str(a)) !== null && toUnits(str(a)) === toUnits(str(b));
    const flat = same('lowest', 'balance');
    return t(
      drafted
        ? flat
          ? 'cardClearing.refused.aboveClearingDraftedFlat'
          : 'cardClearing.refused.aboveClearingDrafted'
        : flat && same('available', 'balance')
        ? 'cardClearing.refused.aboveClearingFlat'
        : 'cardClearing.refused.aboveClearing',
      {
        gross: money(str('gross')),
        date: day(str('date')),
        account: str('clearingAccount'),
        available: money(str('available')),
        balance: money(str('balance')),
        lowest: money(str('lowest')),
        lowestOn: day(str('lowestOn')),
        drafted: money(str('drafted')),
      }
    );
  }
  if (reason === 'BANK_LINE_NOT_OPEN')
    return t('cardClearing.refused.lineNotOpen', {
      line: asked.line ?? '',
      status: t(
        str('status') === 'Reconciled'
          ? 'cardClearing.line.reconciled'
          : 'cardClearing.line.drafted'
      ),
    });
  if (reason === 'NOT_A_CARD_METHOD')
    return t('cardClearing.refused.notCard', {
      method: str('method') || asked.method || '',
    });
  if (reason === 'METHOD_IN_OPEN_SESSION') {
    const sessions = Array.isArray(d.sessions) ? (d.sessions as string[]) : [];
    return t('cardClearing.refused.methodInSession', {
      method: str('method'),
      sessions: sessions.join(', '),
    });
  }
  if (reason === 'TILL_SESSION_OPEN')
    return t('cardClearing.refused.tillOpen', { session: str('session') });
  if (ACCOUNT_REASONS[reason])
    return t(ACCOUNT_REASONS[reason], { account: str('account') });
  return null;
}

/**
 * A drafted payout (agent r200); agent r208 (verifier-2 r119 S3-1): its
 * latest approval to post it, `effectiveStatus` as it reads now; null:
 * never asked.
 */
export interface DraftPayout {
  name: string;
  date: string;
  gross: string;
  approval?: { id: string; status: string; effectiveStatus: string } | null;
}

/**
 * ui r185 (words-r185 W4d/W4e; Product/UX S3): a drafted payout's next
 * step, from its approval: waiting; approved and drafted on the page
 * (`byPage` true): post it from its page; approved and the agent's: the
 * agent posts it next; rejected: said. null: never asked, another status,
 * or approved and not yet known whose (the page reads it).
 */
export function payoutStep(
  p: DraftPayout,
  byPage: boolean | undefined
): string | null {
  const a = p.approval;
  if (!a) return null;
  if (a.effectiveStatus === 'pending') return 'cardClearing.payout.waiting';
  if (a.effectiveStatus === 'approved')
    return byPage === undefined
      ? null
      : byPage
      ? 'cardClearing.payout.approved'
      : 'settle.waitingApproved';
  if (a.effectiveStatus === 'rejected') return 'settle.waitingRejected';
  return null;
}
