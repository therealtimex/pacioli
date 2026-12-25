/**
 * Pacioli (#21, lead core2-task r11, rule B): the till session core.
 *
 * A till session is one `TillSession` record: the till (a `POSProfile`, or
 * none for the company's one till), the cashier (the signed-in name), the
 * times, the opening and closing counts by denomination, the batch that
 * posts it, and a status: open → closingRequested → approved → posted, or
 * rejected (then fixed and requested again). Nothing here posts: the sales,
 * payments, shipments, returns and refunds of a session are drafts that
 * carry its id (`tillSession`), and one batch, requested at closing, posts
 * them in order (agent-tools/batches.ts).
 *
 * - **Open** (`openTillSession`): the till's cash account
 *   (`POSSettings.cashAccount`, else the first non-group Cash account) must
 *   not be a group, and the till must have no session that hasn't posted.
 *   The opening count is compared with the cash the till's last session
 *   left in it (#73, `expectedAtOpen`: its closing count less the cash
 *   taken out at that close) and any difference is stated; a till's first
 *   session states none. The cash account's ledger balance is kept as
 *   information (`ledgerAtOpen`). An `AuditRecord` is kept.
 * - **Drafts**: a document is attached to a session only while it is open
 *   (`assertTillSessionAttachable`, from Transactional.validate): a sale
 *   drafted after the closing count belongs to the next session.
 * - **Discard** (`discardTillSale`): a sale of the same session isn't
 *   returned; its drafts (invoice, payments, shipments) are deleted and the
 *   discard is recorded. A return's goods return goes with it (#67: it
 *   names the return's credit note as its backReference).
 * - **Expected per method** (`expectedPerMethod`): opening (the cash
 *   method only) + the session's payments in − its refunds out.
 * - **Closing count** (`recordClosingCount`): the count by denomination,
 *   recorded with expected and the difference; the session stops taking
 *   drafts. An `AuditRecord` is kept.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { isPesa } from 'fyo/utils';
import { ValidationError } from 'fyo/utils/errors';
import { companyTimeZone, dateIn, wallClockIn } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { recordNumberSeriesDiscard } from 'models/numberSeriesDiscard';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  companyCurrency,
  currencyDecimals,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { RemarkLanguage, remarkAmount, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

export class TillSessionError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'TillSessionError';
  }
}

export const TILL_SESSION_PREFIX = 'TILL-';
export const TILL_AUDIT_SOURCE = 'tillSession';

/** A count row: a denomination and how many of it. */
export interface CountRow {
  denomination: number | string | Money;
  count: number;
}

export type TillSessionStatus =
  | 'open'
  | 'closingRequested'
  | 'approved'
  | 'posted'
  | 'closed'
  | 'rejected';

/** The schemas whose drafts a session holds. */
export const TILL_SESSION_SCHEMAS = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.Shipment,
  ModelNameEnum.Payment,
  ModelNameEnum.JournalEntry,
] as const;

const money = (fyo: Fyo, v: unknown): Money =>
  isPesa(v) ? v : fyo.pesa((v as string | number | undefined) ?? 0);

/** A cash-out as sent: an account's name and an amount, or INVALID_CASH_OUT. */
function cashOutGiven(
  fyo: Fyo,
  given: unknown
): { account: string; amount: Money } {
  const { account, amount } = given as Record<string, unknown>;
  try {
    if (typeof account === 'string' && account && amount != null)
      return { account, amount: money(fyo, amount) };
  } catch {
    /* not an amount */
  }
  throw new TillSessionError(
    'INVALID_CASH_OUT',
    'Cash out: give the account it went to (account) and how much (amount, a number). Nothing was changed.'
  );
}

function countTotal(fyo: Fyo, rows: CountRow[]): Money {
  let total = fyo.pesa(0);
  for (const r of rows) {
    const count = Number(r.count);
    if (!Number.isInteger(count) || count < 0) {
      throw new TillSessionError(
        'INVALID_COUNT',
        `A count must be a whole number of 0 or more (got ${String(
          r.count
        )} of ${String(r.denomination)}).`
      );
    }
    const denomination = money(fyo, r.denomination);
    if (!denomination.gt(0)) {
      throw new TillSessionError(
        'INVALID_COUNT',
        `A denomination must be more than 0 (got ${String(r.denomination)}).`
      );
    }
    total = total.add(denomination.mul(count));
  }
  return total;
}

/**
 * The till's cash account: `POSSettings.cashAccount`, else the first
 * non-group Cash account (r9 item 4: Frappe Books' default, "Cash In Hand",
 * is a group). A group is refused, naming the setting.
 */
export async function tillCashAccount(fyo: Fyo): Promise<string> {
  const setting = fyo.singles.POSSettings?.cashAccount as string | undefined;
  if (setting) {
    const isGroup = await fyo.getValue(
      ModelNameEnum.Account,
      setting,
      'isGroup'
    );
    if (isGroup) {
      throw new TillSessionError(
        'CASH_ACCOUNT_IS_GROUP',
        `POSSettings.cashAccount is ${setting}, a group account: nothing can post to it. Set POSSettings.cashAccount to one of its cash accounts (not a group) before opening a till session.`
      );
    }
    return setting;
  }
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  if (!rows.length) {
    throw new TillSessionError(
      'CASH_ACCOUNT_MISSING',
      'POSSettings.cashAccount is empty and the company has no cash account (a non-group account of type Cash). Set one before opening a till session.'
    );
  }
  return rows[0].name;
}

/**
 * At setup (new companies only): `POSSettings.cashAccount` is the first
 * non-group Cash account. Frappe Books' schema default, "Cash In Hand", is a
 * group in the standard chart (r9 item 4); companies that stored it keep it
 * and are refused at open, naming the setting.
 */
export async function ensureTillCashAccount(fyo: Fyo): Promise<string | null> {
  if (fyo.singles.POSSettings?.cashAccount) {
    return null;
  }
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  if (!rows.length) {
    return null;
  }
  await fyo.db.update(ModelNameEnum.POSSettings, {
    cashAccount: rows[0].name,
  });
  await fyo.singles.POSSettings?.load();
  return rows[0].name;
}

export const CASH_OVER_SHORT = 'Cash Over/Short';

async function leafByNumber(fyo: Fyo, n: string): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'isGroup'],
    filters: { accountNumber: n },
  })) as { name: string; isGroup: unknown }[];
  const r = rows.find((x) => !Number(x.isGroup));
  return r?.name ?? null;
}

/**
 * Pacioli (#21, lead r11 item 5 and pos decision 4): the till's over/short
 * accounts, `POSSettings.cashSurplusAccount` and `cashShortageAccount`.
 * Vietnam: 3381 (a surplus pending decision) and 1381 (a shortage pending
 * decision), as for stock; a later decision moves them by an ordinary
 * approved entry. Other charts: one "Cash Over/Short" expense for both,
 * created at setup if missing. On open (`atSetup` false) an empty setting
 * is filled only where the account exists; a setting already set is never
 * changed.
 */
export async function ensureTillOverShortAccounts(
  fyo: Fyo,
  options: { atSetup?: boolean } = {}
): Promise<{
  cashSurplusAccount: string | null;
  cashShortageAccount: string | null;
}> {
  const pos = fyo.singles.POSSettings;
  const current = {
    cashSurplusAccount: (pos?.cashSurplusAccount as string) || null,
    cashShortageAccount: (pos?.cashShortageAccount as string) || null,
  };
  if (current.cashSurplusAccount && current.cashShortageAccount) {
    return current;
  }
  let surplus = await leafByNumber(fyo, '3381');
  let shortage = await leafByNumber(fyo, '1381');
  if (!surplus || !shortage) {
    surplus = shortage = null;
    if (await fyo.db.exists(ModelNameEnum.Account, CASH_OVER_SHORT)) {
      surplus = shortage = CASH_OVER_SHORT;
    } else if (options.atSetup) {
      const groups = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'parentAccount'],
        filters: { rootType: 'Expense', isGroup: true },
      })) as { name: string; parentAccount: string | null }[];
      const parent =
        groups.find((g) => g.name === 'Indirect Expenses') ??
        groups.find((g) => !g.parentAccount) ??
        groups[0];
      if (parent) {
        await fyo.doc
          .getNewDoc(ModelNameEnum.Account, {
            name: CASH_OVER_SHORT,
            rootType: 'Expense',
            parentAccount: parent.name,
            isGroup: false,
          })
          .sync();
        surplus = shortage = CASH_OVER_SHORT;
      }
    }
  }
  const update: Record<string, string> = {};
  if (!current.cashSurplusAccount && surplus) {
    update.cashSurplusAccount = surplus;
  }
  if (!current.cashShortageAccount && shortage) {
    update.cashShortageAccount = shortage;
  }
  if (Object.keys(update).length) {
    await fyo.db.update(ModelNameEnum.POSSettings, update);
    await fyo.singles.POSSettings?.load();
  }
  return {
    cashSurplusAccount:
      current.cashSurplusAccount ?? update.cashSurplusAccount ?? null,
    cashShortageAccount:
      current.cashShortageAccount ?? update.cashShortageAccount ?? null,
  };
}

/** The ledger balance (debit − credit) of `account` from live rows. */
async function ledgerBalance(fyo: Fyo, account: string): Promise<Money> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false },
  })) as { debit: string; credit: string }[];
  return rows.reduce(
    (a, r) => a.add(money(fyo, r.debit)).sub(money(fyo, r.credit)),
    fyo.pesa(0)
  );
}

async function nextSessionName(fyo: Fyo): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['name'],
  })) as { name: string }[];
  const last = rows
    .map((r) => Number(r.name.slice(TILL_SESSION_PREFIX.length)))
    .filter((n) => Number.isInteger(n))
    .reduce((a, n) => Math.max(a, n), 0);
  return `${TILL_SESSION_PREFIX}${String(last + 1).padStart(4, '0')}`;
}

/** One `AuditRecord` of a till session. */
export async function audit(
  fyo: Fyo,
  input: {
    at: string;
    session: string;
    kind:
      | 'TillSessionOpened'
      | 'TillSessionCounted'
      | 'TillSessionClosed'
      | 'TillSessionAskedAgain'
      | 'TillSaleDiscarded'
      | 'TillSalePriced';
    tag: string;
    /** The sale it is about. */
    invoice?: string;
    before?: unknown;
    after?: unknown;
    note: Record<string, unknown>;
  }
): Promise<string> {
  const run = `${TILL_AUDIT_SOURCE}@${input.at}`;
  const name = `${run}#${input.session}-${input.tag}`;
  await fyo.doc
    .getNewDoc(ModelNameEnum.AuditRecord, {
      name,
      run,
      source: TILL_AUDIT_SOURCE,
      kind: input.kind,
      targetType: ModelNameEnum.TillSession,
      targetName: input.session,
      ...(input.invoice
        ? {
            referenceType: ModelNameEnum.SalesInvoice,
            referenceName: input.invoice,
          }
        : {}),
      before: input.before === undefined ? null : JSON.stringify(input.before),
      after: input.after === undefined ? null : JSON.stringify(input.after),
      note: JSON.stringify(input.note),
    })
    .sync();
  return name;
}

/**
 * Task lp1 (#182): someone other than who closed the session asked for its
 * approval again: the new batch has more than one maker, recorded here by
 * name (a cashier by `cashier:<id>`).
 */
export async function auditAskedAgain(
  fyo: Fyo,
  input: { session: string; batch: string; askedBy: string; makers: string[] }
): Promise<string> {
  return await audit(fyo, {
    at: new Date().toISOString(),
    session: input.session,
    kind: 'TillSessionAskedAgain',
    tag: `asked-${input.batch}`,
    after: { batch: input.batch },
    note: { by: input.askedBy, makers: input.makers },
  });
}

/**
 * #73 (lead r88): an unposted session's state, in words, for the opening
 * refusal: agents and logs read it, so never the raw status.
 */
export const UNPOSTED_SESSION_WORDS: Record<
  Exclude<TillSessionStatus, 'posted' | 'closed'>,
  string
> = {
  open: 'still open',
  closingRequested: 'waiting for approval',
  approved: 'approved, not posted yet',
  rejected: 'its closing was rejected; close it again',
};

/** The words for an unposted session's status (never the status itself). */
export function unpostedSessionWords(status: TillSessionStatus): string {
  return (
    (UNPOSTED_SESSION_WORDS as Record<string, string | undefined>)[status] ??
    'not posted yet'
  );
}

/**
 * The till's sessions that haven't posted (at most one, by the rule). A
 * session closed with nothing to post (lead r12) is done, like a posted one.
 */
export async function unpostedSessionsOf(
  fyo: Fyo,
  till: string | null
): Promise<{ name: string; status: TillSessionStatus }[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['name', 'till', 'status'],
  })) as { name: string; till: string | null; status: TillSessionStatus }[];
  return rows
    .filter(
      (r) =>
        (r.till || null) === till &&
        r.status !== 'posted' &&
        r.status !== 'closed'
    )
    .map((r) => ({ name: r.name, status: r.status }));
}

/**
 * Built-in denominations per currency, largest first (lead's answer on
 * ui-dev r25: a default set per currency, overridable per till).
 */
export const DEFAULT_DENOMINATIONS: Record<string, string[]> = {
  VND: [
    '500000',
    '200000',
    '100000',
    '50000',
    '20000',
    '10000',
    '5000',
    '2000',
    '1000',
    '500',
    '200',
  ],
  USD: ['100', '50', '20', '10', '5', '2', '1', '0.25', '0.10', '0.05', '0.01'],
  EUR: [
    '500',
    '200',
    '100',
    '50',
    '20',
    '10',
    '5',
    '2',
    '1',
    '0.50',
    '0.20',
    '0.10',
    '0.05',
    '0.02',
    '0.01',
  ],
  INR: ['2000', '500', '200', '100', '50', '20', '10', '5', '2', '1'],
  JPY: ['10000', '5000', '2000', '1000', '500', '100', '50', '10', '5', '1'],
};

/**
 * A till's denominations, largest first, in the till cash account's
 * currency (the company currency in v1): the till's own set
 * (POSProfile.denominations), else the company default
 * (Defaults.posCashDenominations), else the built-in set for the currency
 * (empty for a currency without one: any denomination is then counted).
 */
export async function tillDenominations(
  fyo: Fyo,
  till?: string | null
): Promise<{ currency: string; denominations: string[] }> {
  const currency =
    (fyo.singles.SystemSettings?.currency as string | undefined) ?? 'USD';
  const ofRows = (rows: Record<string, unknown>[]) =>
    rows
      .map((r) => money(fyo, r.denomination))
      .filter((m) => m.gt(0))
      .sort((a, b) => (a.gt(b) ? -1 : a.lt(b) ? 1 : 0))
      .map((m) => m.round(2));
  if (till) {
    const own = (await fyo.db.getAllRaw('DefaultCashDenominations', {
      fields: ['denomination'],
      filters: { parent: till, parentSchemaName: ModelNameEnum.POSProfile },
    })) as Record<string, unknown>[];
    if (own.length) return { currency, denominations: ofRows(own) };
  }
  const company = (await fyo.db.getAllRaw('DefaultCashDenominations', {
    fields: ['denomination'],
    filters: { parentSchemaName: 'Defaults' },
  })) as Record<string, unknown>[];
  if (company.length) return { currency, denominations: ofRows(company) };
  return { currency, denominations: DEFAULT_DENOMINATIONS[currency] ?? [] };
}

export interface OpenedTillSession {
  session: string;
  cashAccount: string;
  openingTotal: Money;
  /** The cash account's ledger balance (information only since #73). */
  ledgerAtOpen: Money;
  /** #73: what the till's last session left in it; null: its first. */
  expectedAtOpen: Money | null;
  /** The session `expectedAtOpen` comes from, with its two figures. */
  lastClose: LastClose | null;
  /** The opening count − expectedAtOpen; null when that is null. */
  difference: Money | null;
  /** "Equal", the difference said in words, or "first session". */
  message: string;
  auditRecord: string;
}

/** #73: a till's last session that posted or closed, at its close. */
export interface LastClose {
  session: string;
  closingTotal: Money;
  /** The cash taken out at that close (its closing entry); 0 if none. */
  cashOut: Money;
  /** closingTotal − cashOut: the cash it left in the till. */
  expected: Money;
}

/**
 * #73 (lead core2-task r89, agent-dev's plan §E.3): the till's last
 * session that posted or closed with nothing to post, by its closing time,
 * and the cash it left in the till: its closing count less the cash taken
 * out at that close. null when the till has had none (its first session).
 *
 * Per till (`till`, or none for the company's unnamed till), so two tills
 * sharing one cash account, or cash moved on that account outside the
 * till, don't show as an opening difference.
 *
 * The cash taken out is read from the session's closing entry: its credits
 * to the session's cash account are the short (when the count was short)
 * and the cash out, so cash out = those credits − the short, the short
 * being expected cash − the closing count (expectedPerMethod).
 */
export async function lastCloseOf(
  fyo: Fyo,
  till: string | null
): Promise<LastClose | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: [
      'name',
      'till',
      'status',
      'closedAt',
      'closingTotal',
      'closingEntry',
      'cashAccount',
    ],
  })) as Record<string, unknown>[];
  const done = rows
    .filter(
      (r) =>
        ((r.till as string | null) || null) === till &&
        (r.status === 'posted' || r.status === 'closed') &&
        !!r.closedAt
    )
    .sort((a, b) => {
      const at = (r: Record<string, unknown>) =>
        new Date(String(r.closedAt)).getTime();
      return at(b) - at(a) || String(b.name).localeCompare(String(a.name));
    });
  const last = done[0];
  if (!last) return null;
  const session = String(last.name);
  const closingTotal = money(fyo, last.closingTotal);
  let cashOut = fyo.pesa(0);
  if (last.closingEntry) {
    const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['account', 'credit'],
      filters: {
        parent: String(last.closingEntry),
        account: String(last.cashAccount),
      },
    })) as { account: string; credit: string }[];
    const credits = lines.reduce(
      (a, r) => a.add(money(fyo, r.credit)),
      fyo.pesa(0)
    );
    if (!credits.isZero()) {
      const expected = await expectedPerMethod(fyo, session);
      const expectedCash = expected[0]?.expected ?? fyo.pesa(0);
      const short = expectedCash.gt(closingTotal)
        ? expectedCash.sub(closingTotal)
        : fyo.pesa(0);
      cashOut = credits.sub(short);
    }
  }
  // Issue 375: cash taken out and entered on its own has left the drawer
  // too, whether that entry has posted yet or not (lead's reading 1).
  const left = await cashOutLeftOf(fyo, session);
  if (left) cashOut = cashOut.add(money(fyo, left.amount));
  return {
    session,
    closingTotal,
    cashOut,
    expected: closingTotal.sub(cashOut),
  };
}

/**
 * #73: a stored session's opening as measured: the cash expected in the
 * till at opening and the opening difference, both null for a till's first
 * session (no `expectedFrom`; fyo stores the empty Currency fields as 0).
 * For readers (the till views); `ledgerAtOpen` is information only.
 */
export function openingOf(
  fyo: Fyo,
  row: {
    expectedFrom?: unknown;
    expectedAtOpen?: unknown;
    openingDifference?: unknown;
  }
): {
  expectedFrom: string | null;
  expectedAtOpen: Money | null;
  openingDifference: Money | null;
} {
  const from = (row.expectedFrom as string | null | undefined) || null;
  return {
    expectedFrom: from,
    expectedAtOpen: from ? money(fyo, row.expectedAtOpen) : null,
    openingDifference: from ? money(fyo, row.openingDifference) : null,
  };
}

/**
 * Opens a till session. Refused: a group cash account (naming the
 * setting), a till with a session that hasn't posted, a bad count.
 */
export async function openTillSession(
  fyo: Fyo,
  input: {
    till?: string | null;
    cashier: string;
    openingCount: CountRow[];
    at?: Date;
  }
): Promise<OpenedTillSession> {
  const cashier = (input.cashier ?? '').trim();
  if (!cashier) {
    throw new TillSessionError(
      'CASHIER_REQUIRED',
      'A till session needs the cashier (the signed-in name).'
    );
  }
  const till = input.till || null;
  let location: string | null =
    (fyo.singles.POSSettings?.inventory as string | undefined) || null;
  if (till) {
    if (!(await fyo.db.exists(ModelNameEnum.POSProfile, till))) {
      throw new TillSessionError(
        'TILL_NOT_FOUND',
        `Till ${till} does not exist (a POS profile).`
      );
    }
    location =
      ((await fyo.getValue(ModelNameEnum.POSProfile, till, 'inventory')) as
        | string
        | undefined) || location;
  }
  const cashAccount = await tillCashAccount(fyo);
  const unposted = await unpostedSessionsOf(fyo, till);
  if (unposted.length) {
    const s = unposted[0];
    throw new TillSessionError(
      'TILL_SESSION_OPEN',
      `${till ? `Till ${till}` : 'The till'} already has session ${
        s.name
      } (${unpostedSessionWords(s.status)}); it must post before another opens.`
    );
  }
  const openingTotal = countTotal(fyo, input.openingCount ?? []);
  const balance = await ledgerBalance(fyo, cashAccount);
  // #73: measured against what the till's last session left in it, not
  // the cash account's balance (another till's session waiting, or cash
  // moved on the account outside the till, isn't this till's difference).
  const lastClose = await lastCloseOf(fyo, till);
  const expectedAtOpen = lastClose?.expected ?? null;
  const difference = expectedAtOpen ? openingTotal.sub(expectedAtOpen) : null;
  const at = (input.at ?? new Date()).toISOString();
  const name = await nextSessionName(fyo);
  const fmt = (m: Money) => fyo.format(m, 'Currency');
  const lastCount = !lastClose
    ? ''
    : lastClose.cashOut.isZero()
    ? `the last closing count (${fmt(lastClose.closingTotal)}, session ${
        lastClose.session
      })`
    : `the last closing count less the cash taken out (${fmt(
        lastClose.closingTotal
      )} − ${fmt(lastClose.cashOut)} = ${fmt(lastClose.expected)}, session ${
        lastClose.session
      })`;
  const message =
    !lastClose || !difference
      ? `The till's first session: there is no earlier closing count to compare the opening count (${fmt(
          openingTotal
        )}) with.`
      : difference.isZero()
      ? `The opening count equals ${lastCount}.`
      : `The opening count (${fmt(openingTotal)}) is ${fmt(difference.abs())} ${
          difference.isPositive() ? 'more' : 'less'
        } than ${lastCount}.`;

  const doc = fyo.doc.getNewDoc(ModelNameEnum.TillSession, {
    name,
    till,
    cashier,
    status: 'open',
    location,
    cashAccount,
    openedAt: new Date(at),
    openingTotal,
    ledgerAtOpen: balance,
    // A Currency can't hold null (fyo stores 0): a first session has no
    // `expectedFrom`, and both figures are read as null (openingOf).
    expectedAtOpen: expectedAtOpen ?? fyo.pesa(0),
    expectedFrom: lastClose?.session ?? null,
    openingDifference: difference ?? fyo.pesa(0),
  });
  for (const r of input.openingCount ?? []) {
    await doc.append('openingCount', {
      denomination: money(fyo, r.denomination),
      count: Number(r.count),
    });
  }
  await doc.sync();
  const auditRecord = await audit(fyo, {
    at,
    session: name,
    kind: 'TillSessionOpened',
    tag: 'open',
    after: {
      till,
      cashier,
      cashAccount,
      openingTotal: openingTotal.store,
      ledgerAtOpen: balance.store,
      expectedAtOpen: expectedAtOpen?.store ?? null,
      lastClose: lastClose
        ? {
            session: lastClose.session,
            closingTotal: lastClose.closingTotal.store,
            cashOut: lastClose.cashOut.store,
          }
        : null,
      difference: difference?.store ?? null,
    },
    note: { message },
  });
  return {
    session: name,
    cashAccount,
    openingTotal,
    ledgerAtOpen: balance,
    expectedAtOpen,
    lastClose,
    difference,
    message,
    auditRecord,
  };
}

async function sessionStatus(
  fyo: Fyo,
  session: string
): Promise<{ status: TillSessionStatus; closedAt: string | null } | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['status', 'closedAt'],
    filters: { name: session },
  })) as { status: TillSessionStatus; closedAt: string | null }[];
  return rows[0] ?? null;
}

/**
 * A document joins or leaves a till session only while it is open: a sale
 * drafted (or moved) after the closing count belongs to the next session,
 * and a session's draft can't be taken out of a counted session. Compared
 * with the stored row (verifier-2 r35 item 2): a document whose session
 * doesn't change keeps it (fixing a draft of a rejected batch is allowed).
 * Called by Transactional.validate.
 */
export async function assertTillSessionAttachable(doc: Doc): Promise<void> {
  if (!doc.fyo.getField(doc.schemaName, 'tillSession')) {
    return;
  }
  const session = (doc.tillSession as string | undefined) || null;
  // The stored row, not fyo.getValue (it reads the cached document, which
  // already holds the new value).
  const stored = doc.notInserted
    ? null
    : (
        (await doc.fyo.db.getAllRaw(doc.schemaName, {
          fields: ['tillSession'],
          filters: { name: String(doc.name) },
        })) as { tillSession: string | null }[]
      )[0]?.tillSession || null;
  if (session === stored) {
    return;
  }
  if (stored) {
    const was = await sessionStatus(doc.fyo, stored);
    if (was && was.status !== 'open') {
      throw new TillSessionError(
        'TILL_SESSION_CLOSED',
        `${doc.schemaName} ${String(
          doc.name
        )} belongs to till session ${stored}, which has been counted for closing (${
          was.status
        }); it can't be taken out of it now.`
      );
    }
  }
  if (!session) {
    return;
  }
  const state = await sessionStatus(doc.fyo, session);
  if (!state) {
    throw new TillSessionError(
      'TILL_SESSION_NOT_FOUND',
      `Till session ${session} does not exist.`
    );
  }
  if (state.status === 'open') {
    return;
  }
  // The closing entry is drafted after the count (draftTillClosingEntry):
  // a new journal entry only, never an existing one moved in.
  if (
    doc.notInserted &&
    doc.schemaName === ModelNameEnum.JournalEntry &&
    (state.status === 'closingRequested' ||
      state.status === 'rejected' ||
      state.status === 'approved')
  ) {
    return;
  }
  throw new TillSessionError(
    'TILL_SESSION_CLOSED',
    `Till session ${session} has been counted for closing (${state.status}); a document drafted or moved into it now belongs to the next session.`
  );
}

export interface SessionDocument {
  schemaName: string;
  name: string;
  submitted: boolean;
  cancelled: boolean;
}

/** Every document that carries the session id, by schema and name. */
export async function sessionDocuments(
  fyo: Fyo,
  session: string
): Promise<SessionDocument[]> {
  const out: SessionDocument[] = [];
  for (const schemaName of TILL_SESSION_SCHEMAS) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'submitted', 'cancelled'],
      filters: { tillSession: session },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string; submitted: unknown; cancelled: unknown }[];
    for (const r of rows) {
      out.push({
        schemaName,
        name: r.name,
        submitted: !!Number(r.submitted ?? 0) || r.submitted === true,
        cancelled: !!Number(r.cancelled ?? 0) || r.cancelled === true,
      });
    }
  }
  return out;
}

/**
 * Discards a sale of the session (it isn't returned: it never posted): the
 * invoice draft, and the session's payment and shipment drafts made for
 * it. Refused once the invoice has posted (return it instead) or while the
 * session's batch is pending or approved. The discard is recorded.
 *
 * Task lp1 (#179, #180): `lapsed` is the session's approved batch when the
 * caller has just lapsed it, by the discard rule in agent-tools/lapse.ts
 * (which core doesn't judge). That batch posts nothing any more, so it alone
 * no longer locks the session or holds the documents.
 */
export async function discardTillSale(
  fyo: Fyo,
  input: {
    session: string;
    invoice: string;
    by: string;
    reason?: string;
    lapsed?: string;
    /** Kept on the discard's record (task lp1: a points sale's return). */
    pointsReturn?: Record<string, unknown>;
    /** The same (issue 261): a sale on a purchase tax, to ring up again. */
    taxSale?: Record<string, unknown>;
  }
): Promise<{
  discarded: { schemaName: string; name: string }[];
  auditRecord: string;
}> {
  const state = await sessionStatus(fyo, input.session);
  if (!state) {
    throw new TillSessionError(
      'TILL_SESSION_NOT_FOUND',
      `Till session ${input.session} does not exist.`
    );
  }
  if (
    state.status !== 'open' &&
    state.status !== 'rejected' &&
    !(state.status === 'approved' && input.lapsed)
  ) {
    throw new TillSessionError(
      'TILL_SESSION_LOCKED',
      `Till session ${input.session} is ${state.status}: its sales can't be discarded now.`
    );
  }
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'tillSession', 'submitted', 'cancelled', 'returnAgainst'],
    filters: { name: input.invoice },
  })) as Record<string, unknown>[];
  const inv = rows[0];
  if (!inv || inv.tillSession !== input.session) {
    throw new TillSessionError(
      'NOT_IN_SESSION',
      `${input.invoice} is not a sale of till session ${input.session}.`
    );
  }
  if (Number(inv.submitted) || Number(inv.cancelled)) {
    throw new TillSessionError(
      'SALE_POSTED',
      `${input.invoice} has posted; return it instead of discarding it.`
    );
  }

  const payments = (
    (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
      fields: ['parent'],
      filters: { referenceName: input.invoice },
    })) as { parent: string }[]
  ).map((r) => r.parent);
  const linked: { schemaName: string; name: string }[] = [];
  for (const name of [...new Set(payments)]) {
    const p = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: ['name', 'tillSession', 'submitted'],
      filters: { name },
    })) as Record<string, unknown>[];
    if (p[0]?.tillSession === input.session && !Number(p[0].submitted)) {
      // verifier-2 r35 item 3: a payment that also pays another sale isn't
      // deleted with this one.
      const others = (
        (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
          fields: ['referenceName'],
          filters: { parent: name },
        })) as { referenceName: string }[]
      )
        .map((r) => r.referenceName)
        .filter((r) => r !== input.invoice);
      if (others.length) {
        throw new TillSessionError(
          'PAYMENT_SHARED',
          `${
            input.invoice
          } can't be discarded on its own: its payment ${name} also pays ${[
            ...new Set(others),
          ].join(
            ', '
          )}. Change or discard that payment first (or discard those sales too).`
        );
      }
      linked.push({ schemaName: ModelNameEnum.Payment, name });
    }
  }
  linked.push(
    ...(
      await draftShipmentsOf(
        fyo,
        input.session,
        input.invoice,
        typeof inv.returnAgainst === 'string' ? inv.returnAgainst : ''
      )
    ).map((name) => ({ schemaName: ModelNameEnum.Shipment, name }))
  );
  const discarded = [
    ...linked,
    { schemaName: ModelNameEnum.SalesInvoice, name: input.invoice },
  ];
  // verifier-2 r35 note 3: not while one of them is in an approval or a
  // batch that can still post it (it is decided there, or lapses there).
  const inApproval = await approvalsHolding(
    fyo,
    discarded.map((d) => d.name),
    input.lapsed
  );
  if (inApproval.length) {
    throw new TillSessionError(
      'IN_APPROVAL',
      `${input.invoice} can't be discarded while ${inApproval.join(
        ', '
      )} holds it. Nothing was discarded.`
    );
  }
  const before: Record<string, unknown>[] = [];
  for (const d of discarded) {
    const doc = await fyo.doc.getDoc(d.schemaName, d.name, {
      skipDocumentCache: true,
    });
    before.push({
      schemaName: d.schemaName,
      name: d.name,
      date: doc.date ?? null,
      party: doc.party ?? null,
      grandTotal: (doc.grandTotal as Money | undefined)?.store ?? null,
      amount: (doc.amount as Money | undefined)?.store ?? null,
    });
  }
  // verifier-2 r35 note 2: all of it or nothing, the record included.
  const auditRecord = await withDbTransaction(fyo, async () => {
    for (const d of discarded) {
      const doc = await fyo.doc.getDoc(d.schemaName, d.name, {
        skipDocumentCache: true,
      });
      await recordNumberSeriesDiscard(doc, {
        by: input.by,
        reason: input.reason ?? null,
        source: 'discard_till_sale',
        referenceType: ModelNameEnum.TillSession,
        referenceName: input.session,
      });
      await doc.delete();
    }
    return await audit(fyo, {
      at: new Date().toISOString(),
      session: input.session,
      kind: 'TillSaleDiscarded',
      tag: `discard-${input.invoice}`,
      before,
      note: {
        by: input.by,
        reason: input.reason ?? null,
        ...(input.pointsReturn ? { pointsReturn: input.pointsReturn } : {}),
        ...(input.taxSale ? { taxSale: input.taxSale } : {}),
      },
    });
  });
  return { discarded, auditRecord };
}

/**
 * Task lp1 (#180, lead): what was discarded from the session, from its
 * `TillSaleDiscarded` records, for the record of a close without a batch:
 * no approver sees that session, so the owner finds it there.
 */
async function discardedInSession(fyo: Fyo, session: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'before', 'note'],
    filters: {
      targetType: ModelNameEnum.TillSession,
      targetName: session,
      kind: 'TillSaleDiscarded',
    },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => {
    const note = JSON.parse(String(r.note ?? '{}')) as Record<string, unknown>;
    return {
      auditRecord: String(r.name),
      by: note.by ?? null,
      reason: note.reason ?? null,
      documents: JSON.parse(String(r.before ?? '[]')) as unknown[],
    };
  });
}

/** The session's shipment drafts made for `invoice`, a sale or a return. */
export async function draftShipmentsOf(
  fyo: Fyo,
  session: string,
  invoice: string,
  returnAgainst: string
): Promise<string[]> {
  const out = (
    (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
      fields: ['name', 'submitted'],
      filters: { tillSession: session, backReference: invoice },
    })) as Record<string, unknown>[]
  )
    .filter((s) => !Number(s.submitted))
    .map((s) => String(s.name));
  // #67 (lead core2-task r87): a return's goods return names its credit
  // note (above). One the till drafted before that named the sale it
  // returns, as getReturnDoc copies it: it goes with this return only when
  // this is the session's one draft return of that sale. With two, nothing
  // tells whose it is, and it is left as before.
  if (returnAgainst) {
    // A goods return: one with returnAgainst (StockTransfer.isReturn).
    const unlinked = (
      (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
        fields: ['name', 'returnAgainst'],
        filters: {
          tillSession: session,
          backReference: returnAgainst,
          submitted: false,
        },
      })) as { name: string; returnAgainst?: string | null }[]
    ).filter((r) => !!r.returnAgainst);
    const notes = unlinked.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
          fields: ['name'],
          filters: {
            tillSession: session,
            returnAgainst,
            submitted: false,
            cancelled: false,
          },
        })) as { name: string }[])
      : [];
    if (notes.length === 1 && notes[0].name === invoice)
      out.push(...unlinked.map((u) => u.name));
  }
  return out;
}

/**
 * Approvals and batch items that can still post one of `names`: a single
 * approval pending or approved and not consumed, a batch item not consumed
 * in a pending or approved batch (but `lapsed`, which posts nothing).
 */
async function approvalsHolding(
  fyo: Fyo,
  names: string[],
  lapsed?: string
): Promise<string[]> {
  const out: string[] = [];
  const singles = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name', 'status', 'consumedAt'],
    filters: { referenceName: ['in', names] },
  })) as Record<string, unknown>[];
  for (const a of singles) {
    if (!a.consumedAt && (a.status === 'pending' || a.status === 'approved')) {
      out.push(`approval ${String(a.name)}`);
    }
  }
  const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['batch', 'consumedAt'],
    filters: { referenceName: ['in', names] },
  })) as Record<string, unknown>[];
  for (const i of items) {
    if (i.consumedAt || i.batch === lapsed) continue;
    // Task lp1 (#182): a batch that lapsed earlier posts nothing any more
    // (lapse.ts), so it holds nothing.
    const lapses = await fyo.db.getAllRaw('AgentApprovalEvent', {
      fields: ['name'],
      filters: { approval: String(i.batch), kind: 'lapsed' },
    });
    if (lapses.length) continue;
    const b = (await fyo.db.getAllRaw('AgentApprovalBatch', {
      fields: ['status'],
      filters: { name: String(i.batch) },
    })) as Record<string, unknown>[];
    if (b[0] && (b[0].status === 'pending' || b[0].status === 'approved')) {
      out.push(`batch ${String(i.batch)}`);
    }
  }
  return [...new Set(out)];
}

export interface ExpectedRow {
  method: string;
  /** PaymentMethod.type: Cash, Bank or Transfer. */
  type: string;
  /** PaymentMethod.account (null when the method names none). */
  account: string | null;
  /** The opening count, on the cash method only; 0 for the others. */
  opening: Money;
  /** Payments received (sales). */
  taken: Money;
  /** Payments made (refunds). */
  refunded: Money;
  expected: Money;
}

type MethodRow = { name: string; type: string; account: string | null };

async function paymentMethods(fyo: Fyo): Promise<MethodRow[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.PaymentMethod, {
    fields: ['name', 'type', 'account'],
    orderBy: 'name',
    order: 'asc',
  })) as MethodRow[];
}

/** The method that holds the till's cash (its opening count). */
function cashMethodOf(rows: MethodRow[]): string {
  return (
    rows.find((r) => r.name === 'Cash')?.name ??
    rows.find((r) => r.type === 'Cash')?.name ??
    'Cash'
  );
}

/**
 * Expected per payment method from the session's payments (drafts, or
 * posted once the batch has): opening (the cash method) + in − out.
 * Cancelled payments don't count.
 */
export async function expectedPerMethod(
  fyo: Fyo,
  session: string
): Promise<ExpectedRow[]> {
  const s = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['openingTotal'],
    filters: { name: session },
  })) as { openingTotal: string }[];
  if (!s.length) {
    throw new TillSessionError(
      'TILL_SESSION_NOT_FOUND',
      `Till session ${session} does not exist.`
    );
  }
  const methods = await paymentMethods(fyo);
  const cash = cashMethodOf(methods);
  const by = new Map<string, ExpectedRow>();
  const row = (m: string) => {
    let r = by.get(m);
    if (!r) {
      const method = methods.find((x) => x.name === m);
      r = {
        method: m,
        type: method?.type ?? (m === cash ? 'Cash' : 'Bank'),
        account: method?.account || null,
        opening: fyo.pesa(0),
        taken: fyo.pesa(0),
        refunded: fyo.pesa(0),
        expected: fyo.pesa(0),
      };
      by.set(m, r);
    }
    return r;
  };
  row(cash).opening = money(fyo, s[0].openingTotal);
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['paymentMethod', 'paymentType', 'amount', 'cancelled'],
    filters: { tillSession: session },
  })) as Record<string, unknown>[];
  for (const p of payments) {
    if (Number(p.cancelled)) continue;
    const r = row(String(p.paymentMethod || cash));
    if (p.paymentType === 'Pay')
      r.refunded = r.refunded.add(money(fyo, p.amount));
    else r.taken = r.taken.add(money(fyo, p.amount));
  }
  return [...by.values()]
    .map((r) => ({ ...r, expected: r.opening.add(r.taken).sub(r.refunded) }))
    .sort((a, b) =>
      a.method === cash
        ? -1
        : b.method === cash
        ? 1
        : a.method.localeCompare(b.method)
    );
}

/**
 * Issue 375 (rf1's verifier, S4 5): the cash expected of many sessions at
 * once, as expectedPerMethod's cash row: the opening, plus what was taken
 * in cash, less what was refunded in cash. One query for all of them.
 */
export async function expectedCashOfSessions(
  fyo: Fyo,
  sessions: readonly { name: string; openingTotal: unknown }[]
): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  if (!sessions.length) return out;
  const cash = cashMethodOf(await paymentMethods(fyo));
  for (const s of sessions) out.set(s.name, money(fyo, s.openingTotal));
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: [
      'tillSession',
      'paymentMethod',
      'paymentType',
      'amount',
      'cancelled',
    ],
    filters: { tillSession: ['in', sessions.map((s) => s.name)] },
  })) as Record<string, unknown>[];
  for (const p of payments) {
    const name = String(p.tillSession);
    const was = out.get(name);
    if (!was || Number(p.cancelled)) continue;
    if (String(p.paymentMethod || cash) !== cash) continue;
    const amount = money(fyo, p.amount);
    out.set(name, p.paymentType === 'Pay' ? was.sub(amount) : was.add(amount));
  }
  return out;
}

export interface ClosingCount {
  session: string;
  closingTotal: Money;
  expected: ExpectedRow[];
  /** The cash method's expected amount. */
  expectedCash: Money;
  /** The closing count − expected cash (positive: over, negative: short). */
  difference: Money;
  auditRecord: string;
}

/**
 * Records the closing count of an open session: from here on it takes no
 * new drafts (a sale drafted now belongs to the next session), and the
 * closing entry and the batch follow (part B).
 */
export async function recordClosingCount(
  fyo: Fyo,
  input: {
    session: string;
    closingCount: CountRow[];
    by: string;
    at?: Date;
    /** Task lp1 (#180): money paid back that the books don't hold. */
    outsideBooks?: unknown[];
  }
): Promise<ClosingCount> {
  const state = await sessionStatus(fyo, input.session);
  if (!state) {
    throw new TillSessionError(
      'TILL_SESSION_NOT_FOUND',
      `Till session ${input.session} does not exist.`
    );
  }
  if (state.status !== 'open') {
    throw new TillSessionError(
      'TILL_SESSION_LOCKED',
      `Till session ${input.session} is ${state.status}; only an open session is counted for closing.`
    );
  }
  const closingTotal = countTotal(fyo, input.closingCount ?? []);
  const expected = await expectedPerMethod(fyo, input.session);
  const expectedCash = expected[0]?.expected ?? fyo.pesa(0);
  const difference = closingTotal.sub(expectedCash);
  const at = (input.at ?? new Date()).toISOString();

  const doc = await fyo.doc.getDoc(ModelNameEnum.TillSession, input.session, {
    skipDocumentCache: true,
  });
  await doc.set('closingCount', []);
  for (const r of input.closingCount ?? []) {
    await doc.append('closingCount', {
      denomination: money(fyo, r.denomination),
      count: Number(r.count),
    });
  }
  await doc.setAndSync({
    closingTotal,
    closedAt: new Date(at),
    closedBy: input.by,
    status: 'closingRequested',
  });
  const auditRecord = await audit(fyo, {
    at,
    session: input.session,
    kind: 'TillSessionCounted',
    tag: 'count',
    after: {
      closingTotal: closingTotal.store,
      expectedCash: expectedCash.store,
      difference: difference.store,
    },
    note: {
      by: input.by,
      ...(input.outsideBooks?.length
        ? { outsideBooks: input.outsideBooks }
        : {}),
    },
  });
  return {
    session: input.session,
    closingTotal,
    expected,
    expectedCash,
    difference,
    auditRecord,
  };
}

export interface ClosingEntry {
  session: string;
  /** The journal entry draft, or null when the count is even and no cash is taken out. */
  entry: string | null;
  difference: Money;
  overShort: { account: string; amount: Money } | null;
  cashOut: { account: string; amount: Money } | null;
}

/**
 * The cash taken out at a close, checked: an account (not a group) other
 * than the till's cash account, more than 0 and at most the closing count.
 * The closing entry's, and issue 375's entry of its own.
 */
async function checkedCashOut(
  fyo: Fyo,
  s: Record<string, unknown>,
  given: unknown
): Promise<{ account: string; amount: Money }> {
  const cashAccount = String(s.cashAccount);
  const { account, amount } = cashOutGiven(fyo, given);
  const acc = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'isGroup'],
    filters: { name: account },
  })) as Record<string, unknown>[];
  if (!acc.length || Number(acc[0].isGroup) || account === cashAccount) {
    throw new TillSessionError(
      'INVALID_CASH_OUT',
      `Cash out: ${account} must be an account (not a group) other than the till's ${cashAccount}.`
    );
  }
  // Task lp1 (#182): less than the currency's smallest unit is nothing.
  const least = currencyDecimals(
    String(fyo.singles.SystemSettings?.currency ?? '')
  );
  if (
    !money(fyo, amount.round(least)).gt(0) ||
    amount.gt(money(fyo, s.closingTotal))
  ) {
    throw new TillSessionError(
      'INVALID_CASH_OUT',
      `Cash out: the amount must be more than 0 and at most the closing count (${fyo.format(
        money(fyo, s.closingTotal),
        'Currency'
      )}).`
    );
  }
  return { account, amount };
}

/**
 * Issue 375: a cash-out as given, checked as the closing entry checks it
 * (INVALID_CASH_OUT), its amount at the currency's minor unit, as the
 * till's section shows it. The session must be counted.
 */
export async function checkTillCashOut(
  fyo: Fyo,
  session: string,
  given: unknown
): Promise<{ account: string; amount: string }> {
  const [s] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['cashAccount', 'closingTotal'],
    filters: { name: session },
  })) as Record<string, unknown>[];
  const { account, amount } = await checkedCashOut(fyo, s ?? {}, given);
  const d = currencyDecimals(
    String(fyo.singles.SystemSettings?.currency ?? '')
  );
  return { account, amount: amount.round(d) };
}

/**
 * Pacioli (#21, lead r11 item 5): the closing entry of a counted session,
 * one journal entry draft (`tillSession` set), dated the closing count's
 * day:
 * - the over/short: closing count − expected cash. Over: Dr the till's
 *   cash account, Cr `POSSettings.cashSurplusAccount`; short: Dr
 *   `cashShortageAccount`, Cr the cash account. Refused when the setting
 *   it needs is empty.
 * - optionally the cash taken out to a safe or bank account: Dr that
 *   account, Cr the cash account (not a group, not the cash account, at
 *   most the closing count).
 * Drafted again (the earlier draft replaced) while the session's batch
 * hasn't been requested; none when the count is even and nothing is taken
 * out.
 */
export async function draftTillClosingEntry(
  fyo: Fyo,
  input: {
    session: string;
    cashOut?: { account: string; amount: number | string | Money } | null;
    by: string;
  }
): Promise<ClosingEntry> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: [
      'status',
      'cashAccount',
      'closingTotal',
      'closedAt',
      'closingEntry',
      'batch',
    ],
    filters: { name: input.session },
  })) as Record<string, unknown>[];
  const s = rows[0];
  if (!s) {
    throw new TillSessionError(
      'TILL_SESSION_NOT_FOUND',
      `Till session ${input.session} does not exist.`
    );
  }
  // Counted, rejected, or approved but not fully posted (verifier-2 r36: a
  // stuck session whose fix changes expected cash gets a new closing
  // entry, and the cashier requests its batch again).
  if (s.status === 'open' || !s.closedAt) {
    throw new TillSessionError(
      'TILL_SESSION_NOT_COUNTED',
      `Till session ${input.session} is open: count it for closing first.`
    );
  }
  if (s.status === 'posted') {
    throw new TillSessionError(
      'TILL_SESSION_POSTED',
      `Till session ${input.session} is posted; its closing entry has posted.`
    );
  }
  if (s.status === 'closed') {
    throw new TillSessionError(
      'TILL_SESSION_POSTED',
      `Till session ${input.session} is closed with nothing to post.`
    );
  }
  const cashAccount = String(s.cashAccount);
  const expected = await expectedPerMethod(fyo, input.session);
  const expectedCash = expected[0]?.expected ?? fyo.pesa(0);
  const difference = money(fyo, s.closingTotal).sub(expectedCash);

  let overShort: ClosingEntry['overShort'] = null;
  if (!difference.isZero()) {
    const field = difference.isPositive()
      ? 'cashSurplusAccount'
      : 'cashShortageAccount';
    const account = fyo.singles.POSSettings?.[field] as string | undefined;
    if (!account) {
      throw new TillSessionError(
        'OVER_SHORT_ACCOUNT_MISSING',
        `Till session ${input.session} is ${fyo.format(
          difference.abs(),
          'Currency'
        )} ${
          difference.isPositive() ? 'over' : 'short'
        }, and POSSettings.${field} is empty. Set it before closing.`
      );
    }
    overShort = { account, amount: difference };
  }

  let cashOut: ClosingEntry['cashOut'] = null;
  if (input.cashOut) cashOut = await checkedCashOut(fyo, s, input.cashOut);

  // A draft made earlier for this session is replaced. If a batch holds it,
  // that batch can no longer post it (its item is gone): the session's
  // batch is requested again (C2/C3). One that has posted stays.
  if (s.closingEntry) {
    const old = String(s.closingEntry);
    if (await fyo.db.exists(ModelNameEnum.JournalEntry, old)) {
      const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, old, {
        skipDocumentCache: true,
      });
      if (doc.submitted) {
        throw new TillSessionError(
          'TILL_SESSION_LOCKED',
          `Till session ${input.session}'s closing entry ${old} has posted.`
        );
      }
      // The session links it: unlink first (a foreign key).
      await withDbTransaction(fyo, async () => {
        await fyo.db.update(ModelNameEnum.TillSession, {
          name: input.session,
          closingEntry: null,
        } as Record<string, unknown> as never);
        fyo.doc.removeFromCache(ModelNameEnum.TillSession, input.session);
        await recordNumberSeriesDiscard(doc, {
          by: input.by,
          reason: 'the closing entry was drafted again',
          source: 'till_closing_redraft',
          referenceType: ModelNameEnum.TillSession,
          referenceName: input.session,
        });
        await doc.delete();
      });
    }
  }

  let entry: string | null = null;
  if (overShort || cashOut) {
    const fmt = (m: Money) => fyo.format(m, 'Currency');
    const currency = companyCurrency(fyo);
    // Task en1: the English copy's amounts in en form (1,200,000), as the
    // page's table; an en company keeps the app's format, as before.
    const local = (language: RemarkLanguage, m: Money) =>
      remarkAmount(language, m.round(currencyDecimals(currency)), currency);
    const remark = remarkPair(fyo, (language, enCopy) => {
      const en = (m: Money) => (enCopy ? local('en', m) : fmt(m));
      return (
        language === 'en'
          ? [
              `Till session ${input.session} closing`,
              overShort
                ? `${overShort.amount.isPositive() ? 'over' : 'short'} ${en(
                    overShort.amount.abs()
                  )}`
                : null,
              cashOut
                ? `cash out ${en(cashOut.amount)} to ${cashOut.account}`
                : null,
            ]
          : [
              // Task lr1: vi or pl, amounts in its format.
              REMARK_WORDS.tillClose[language].head(input.session),
              overShort
                ? (overShort.amount.isPositive()
                    ? REMARK_WORDS.tillClose[language].over
                    : REMARK_WORDS.tillClose[language].short)(
                    local(language, overShort.amount.abs())
                  )
                : null,
              cashOut
                ? REMARK_WORDS.tillClose[language].cashOut(
                    local(language, cashOut.amount),
                    cashOut.account
                  )
                : null,
            ]
      )
        .filter(Boolean)
        .join('; ');
    });
    const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      // #84 (lead core2 r109): the closing count's calendar day in the
      // company's zone, as the session's sales are dated (companyToday),
      // not the machine's: a session closed short at 23:30 in Los Angeles
      // on a Ho Chi Minh machine posts its entry on the sales' day.
      date: new Date(
        `${dateIn(
          new Date(String(s.closedAt)),
          (await companyTimeZone(fyo)).timeZone
        )}T00:00:00`
      ),
      tillSession: input.session,
      ...remark,
    });
    if (overShort) {
      const a = overShort.amount.abs();
      if (overShort.amount.isPositive()) {
        await je.append('accounts', { account: cashAccount, debit: a });
        await je.append('accounts', { account: overShort.account, credit: a });
      } else {
        await je.append('accounts', { account: overShort.account, debit: a });
        await je.append('accounts', { account: cashAccount, credit: a });
      }
    }
    if (cashOut) {
      await je.append('accounts', {
        account: cashOut.account,
        debit: cashOut.amount,
      });
      await je.append('accounts', {
        account: cashAccount,
        credit: cashOut.amount,
      });
    }
    await je.sync();
    entry = je.name!;
  }
  const doc = await fyo.doc.getDoc(ModelNameEnum.TillSession, input.session, {
    skipDocumentCache: true,
  });
  await doc.setAndSync({ closingEntry: entry });
  return { session: input.session, entry, difference, overShort, cashOut };
}

/**
 * Issue 375 (lead, reading-lead-code-1.md): the cash taken out at a close,
 * as its own journal entry, when nobody could approve the session's batch
 * with it. One per session: `entry` is the one there is, kept when it says
 * the same, drafted again when it is still a draft that says something else.
 * Not the session's (no `tillSession`): it needs its own approval, as any
 * entry that pays does. Its `referenceNumber` names the session, so the
 * till's wall finds it (tillWall.ts), and its remark says what was asked
 * for before, so its approver reads it.
 */
export async function draftCashOutEntry(
  fyo: Fyo,
  input: {
    session: string;
    cashOut: { account: string; amount: string };
    before: readonly { account: string; amount: string; at: string }[];
    entry: string | null;
    by: string;
  }
): Promise<string> {
  const [s] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['cashAccount', 'closedAt', 'closingTotal'],
    filters: { name: input.session },
  })) as Record<string, unknown>[];
  const cashAccount = String(s.cashAccount);
  const { account, amount } = await checkedCashOut(fyo, s, input.cashOut);
  const fmt = (m: Money | string) => fyo.format(money(fyo, m), 'Currency');
  // rf1's verifier S4 6: when, as the company's clock shows it.
  const { timeZone } = await companyTimeZone(fyo);
  const when = (at: string) => {
    const d = new Date(at);
    return Number.isNaN(d.getTime())
      ? at
      : `${wallClockIn(d, timeZone)
          .replace('T', ' ')
          .slice(0, 16)} ${timeZone}`;
  };
  const userRemark = [
    `Cash taken out at the close of till session ${input.session}: ${fmt(
      amount
    )} to ${account}. Left out of the session's batch, which nobody could approve with it.`,
    ...(input.before.length
      ? [
          `Asked for before: ${input.before
            .map((b) => `${fmt(b.amount)} to ${b.account} (${when(b.at)})`)
            .join('; ')}.`,
        ]
      : []),
  ].join(' ');
  if (
    input.entry &&
    (await fyo.db.exists(ModelNameEnum.JournalEntry, input.entry))
  ) {
    const old = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, input.entry, {
      skipDocumentCache: true,
    });
    const rows = (old.accounts ?? []) as Doc[];
    const same =
      old.userRemark === userRemark &&
      rows.length === 2 &&
      rows[0].account === account &&
      money(fyo, rows[0].debit).eq(amount) &&
      rows[1].account === cashAccount &&
      money(fyo, rows[1].credit).eq(amount);
    if (same || old.submitted) return input.entry;
    // Changed while a draft: drafted again, and a request for the old one
    // covers it no longer (as for the closing entry).
    await recordNumberSeriesDiscard(old, {
      by: input.by,
      reason: 'the cash taken out was drafted again',
      source: 'till_cash_out_redraft',
      referenceType: ModelNameEnum.TillSession,
      referenceName: input.session,
    });
    await old.delete();
  }
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(
      `${dateIn(
        new Date(String(s.closedAt)),
        (await companyTimeZone(fyo)).timeZone
      )}T00:00:00`
    ),
    referenceNumber: input.session,
    userRemark,
  });
  await je.append('accounts', { account, debit: amount });
  await je.append('accounts', { account: cashAccount, credit: amount });
  await je.sync();
  return je.name!;
}

/** Issue 375: the cash-out entry goes, while a draft: one entry again. */
export async function discardCashOutEntry(
  fyo: Fyo,
  input: { session: string; entry: string; by: string }
): Promise<void> {
  if (!(await fyo.db.exists(ModelNameEnum.JournalEntry, input.entry))) return;
  const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, input.entry, {
    skipDocumentCache: true,
  });
  if (doc.submitted) return;
  await recordNumberSeriesDiscard(doc, {
    by: input.by,
    reason: 'the cash taken out went back into the session',
    source: 'till_cash_out_redraft',
    referenceType: ModelNameEnum.TillSession,
    referenceName: input.session,
  });
  await doc.delete();
}

/**
 * Issue 375: the cash-out left out of a session's batch, as its latest
 * batch's signed header names it; null when there is none.
 */
export async function cashOutLeftOf(
  fyo: Fyo,
  session: string
): Promise<{ account: string; amount: string; entry: string } | null> {
  const [s] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['batch'],
    filters: { name: session },
  })) as { batch?: unknown }[];
  if (!s?.batch) return null;
  const [b] = (await fyo.db.getAllRaw('AgentApprovalBatch', {
    fields: ['till'],
    filters: { name: String(s.batch) },
  })) as { till?: unknown }[];
  try {
    const left = (
      JSON.parse(String(b?.till ?? 'null')) as {
        cashOutLeft?: { account: string; amount: string; entry: string };
      } | null
    )?.cashOutLeft;
    return left ?? null;
  } catch {
    return null;
  }
}

/**
 * Task lp1 (#180): the session has no draft left to post. Its closing entry
 * isn't one: each request drafts it again, or drafts none.
 */
export async function nothingLeftToPost(
  fyo: Fyo,
  session: string,
  closingEntry?: string | null
): Promise<boolean> {
  return (await sessionDocuments(fyo, session)).every(
    (d) => d.submitted || d.cancelled || d.name === closingEntry
  );
}

/** The closing count equals the cash expected in the drawer. */
export async function countIsEven(
  fyo: Fyo,
  session: string,
  closingTotal: Money
): Promise<boolean> {
  const [cash] = await expectedPerMethod(fyo, session);
  return closingTotal.eq(cash?.expected ?? fyo.pesa(0));
}

export interface ClosedTillSession {
  session: string;
  closedAt: string;
  closedBy: string;
  closingTotal: Money;
  auditRecord: string;
}

/**
 * Lead r12 (agent-dev's finding 2): a counted session with no documents
 * and no closing entry (no sales, the count equal to the expected float,
 * no cash taken out) closes with nothing to approve and nothing posted:
 * status `closed`, and a `TillSessionClosed` audit record of who and when.
 * Returns null when the session isn't that (it has documents or a closing
 * entry: its batch is requested as usual). Called by
 * requestTillSessionBatch (agent-tools/batches.ts).
 *
 * Task lp1 (#180): the same for a session whose batch was rejected or has
 * lapsed (`spent`: it posts nothing any more) and which has nothing left to
 * post: what wasn't posted was discarded, the count is even and there is no
 * closing entry. What it posted before, under its approvals, stays.
 */
export async function closeEmptyTillSession(
  fyo: Fyo,
  input: {
    session: string;
    by: string;
    at?: Date;
    spent?: boolean;
    /** Task lp1 (#180): money paid back that the books don't hold. */
    outsideBooks?: unknown[];
  }
): Promise<ClosedTillSession | null> {
  const [s] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['status', 'closedAt', 'closingTotal', 'closingEntry', 'batch'],
    filters: { name: input.session },
  })) as Record<string, unknown>[];
  if (!s || !s.closedAt) return null;
  const spent = !!input.spent && !!s.batch;
  if (
    spent
      ? s.status !== 'rejected' && s.status !== 'approved'
      : s.status !== 'closingRequested' || !!s.batch
  )
    return null;
  if (s.closingEntry) return null;
  if (
    spent
      ? !(await nothingLeftToPost(fyo, input.session))
      : (await sessionDocuments(fyo, input.session)).length
  )
    return null;
  const closingTotal = money(fyo, s.closingTotal);
  if (!(await countIsEven(fyo, input.session, closingTotal))) return null;

  const discarded = await discardedInSession(fyo, input.session);
  const at = (input.at ?? new Date()).toISOString();
  await fyo.db.update(ModelNameEnum.TillSession, {
    name: input.session,
    status: 'closed',
  } as Record<string, unknown> as never);
  fyo.doc.removeFromCache(ModelNameEnum.TillSession, input.session);
  const auditRecord = await audit(fyo, {
    at,
    session: input.session,
    kind: 'TillSessionClosed',
    tag: 'closed',
    before: { status: String(s.status) },
    after: { status: 'closed', closingTotal: closingTotal.store },
    note: {
      by: input.by,
      message: spent
        ? `Nothing left to post after batch ${String(
            s.batch
          )}, and the count equals the expected cash: closed with nothing to approve.`
        : `No documents and the count equals the expected cash: closed with nothing to approve.`,
      ...(input.outsideBooks?.length
        ? { outsideBooks: input.outsideBooks }
        : {}),
      ...(discarded.length ? { discarded } : {}),
    },
  });
  return {
    session: input.session,
    closedAt: at,
    closedBy: input.by,
    closingTotal,
    auditRecord,
  };
}

/**
 * verifier-2 r36, lead r12 item 1 (split tender): the payment check the
 * gate runs at posting, projected at request over a till batch's
 * documents in posting order. Each invoice's outstanding when its payments
 * post is its stored outstanding (a draft's is its total; a posted
 * return's is what is owed back), less the payments and draft returns
 * before them; a draft return's is what is left of it once applied to its
 * invoice, as posting applies it (lead r12).
 * - A payment whose rows against an invoice exceed what is left then is
 *   refused (overpaid: change is given in cash, so the cash payment is net
 *   of change).
 * - A session sale's payments are judged together: with partial payments
 *   off, their sum must settle the invoice (split tender: cash + card);
 *   short is refused naming the sale, the shortfall and the setting. A
 *   write-off exempts it, as at posting.
 */
export async function tillPaymentProblems(
  fyo: Fyo,
  documents: { schemaName: string; name: string }[]
): Promise<string[]> {
  const partial = !!fyo.singles.AccountingSettings?.enablePartialPayment;
  const start = new Map<string, Money>();
  const left = new Map<string, Money>();
  const paid = new Map<
    string,
    { name: string; amount: Money; payments: string[]; writeoff: boolean }
  >();
  const outstandingOf = async (schemaName: string, name: string) => {
    const key = `${schemaName}:${name}`;
    if (!start.has(key)) {
      const [row] = (await fyo.db.getAllRaw(schemaName, {
        fields: ['returnAgainst', 'outstandingAmount'],
        filters: { name },
      })) as Record<string, unknown>[];
      const stored = money(fyo, row?.outstandingAmount);
      // A return's outstanding is what is owed back (stored negative).
      const o = row?.returnAgainst ? stored.abs() : stored;
      start.set(key, o);
      left.set(key, o);
    }
    return left.get(key)!;
  };
  // Lead r12 (agent-dev's finding 3): a draft return is applied to the
  // invoice it returns as it will be when it posts
  // (Invoice._applyReturnToOriginal): min(|return|, that invoice's
  // outstanding then) comes off the invoice, and only the rest is the
  // return's outstanding, which its refund settles. Its stored value is
  // the draft formula's (min of the return and what was paid), which
  // posting doesn't keep. In posting order, so a second return of the same
  // invoice sees what the first left.
  const applyDraftReturn = async (schemaName: string, name: string) => {
    const [r] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['returnAgainst', 'baseGrandTotal', 'submitted'],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!r?.returnAgainst || Number(r.submitted)) return;
    const original = String(r.returnAgainst);
    const before = await outstandingOf(schemaName, original);
    const total = money(fyo, r.baseGrandTotal).abs();
    const applied = before.isPositive()
      ? before.lt(total)
        ? before
        : total
      : fyo.pesa(0);
    left.set(`${schemaName}:${original}`, before.sub(applied));
    const owed = total.sub(applied);
    start.set(`${schemaName}:${name}`, owed);
    left.set(`${schemaName}:${name}`, owed);
  };
  const fmt = (m: Money) => fyo.format(m, 'Currency');
  const problems: string[] = [];
  for (const d of documents) {
    if (
      d.schemaName === ModelNameEnum.SalesInvoice ||
      d.schemaName === ModelNameEnum.PurchaseInvoice
    ) {
      await applyDraftReturn(d.schemaName, d.name);
      continue;
    }
    if (d.schemaName !== ModelNameEnum.Payment) continue;
    const [pay] = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: ['writeoff'],
      filters: { name: d.name },
    })) as Record<string, unknown>[];
    const writeoff = !money(fyo, pay?.writeoff).isZero();
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
      fields: ['referenceType', 'referenceName', 'amount'],
      filters: { parent: d.name },
    })) as Record<string, unknown>[];
    const totals = new Map<
      string,
      { schemaName: string; name: string; amount: Money }
    >();
    for (const r of rows) {
      if (!r.referenceType || !r.referenceName) continue;
      const key = `${String(r.referenceType)}:${String(r.referenceName)}`;
      const t = totals.get(key) ?? {
        schemaName: String(r.referenceType),
        name: String(r.referenceName),
        amount: fyo.pesa(0),
      };
      t.amount = t.amount.add(money(fyo, r.amount).abs());
      totals.set(key, t);
    }
    for (const [key, t] of totals) {
      const now = await outstandingOf(t.schemaName, t.name);
      if (t.amount.gt(now)) {
        problems.push(
          `${d.name}: its rows against ${t.name} come to ${fmt(
            t.amount
          )}, more than the ${fmt(now)} outstanding when it posts`
        );
      }
      left.set(key, now.sub(t.amount));
      const p = paid.get(key) ?? {
        name: t.name,
        amount: fyo.pesa(0),
        payments: [],
        writeoff: false,
      };
      p.amount = p.amount.add(t.amount);
      p.payments.push(d.name);
      p.writeoff ||= writeoff;
      paid.set(key, p);
    }
  }
  if (!partial) {
    for (const [key, p] of paid) {
      const total = start.get(key)!;
      if (p.writeoff || !p.amount.lt(total)) continue;
      problems.push(
        `${p.name} is paid ${fmt(p.amount)} of ${fmt(
          total
        )} by ${p.payments.join(' + ')} (${fmt(
          total.sub(p.amount)
        )} short), and partial payments are off (Accounting Settings: Enable Partial Payment)`
      );
    }
  }
  return problems;
}

/**
 * Lead r12 item 1 (split tender), at posting: a session payment below its
 * invoice's outstanding is accepted when its session's current batch holds
 * it and the batch's other unposted payments of the session for that
 * invoice, which together with it settle the invoice exactly (the request
 * judged them together). Outside a till batch nothing changes.
 */
export async function tillBatchSettles(
  fyo: Fyo,
  input: {
    payment: string;
    session: string;
    /** The invoice's schema (agent-dev's review: matched with its name). */
    invoiceType: string;
    invoice: string;
    amount: Money;
    outstanding: Money;
  }
): Promise<boolean> {
  const [s] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['batch'],
    filters: { name: input.session },
  })) as { batch: string | null }[];
  if (!s?.batch) return false;
  const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['referenceName', 'consumedAt'],
    filters: { batch: s.batch, referenceType: ModelNameEnum.Payment },
  })) as { referenceName: string; consumedAt: string | null }[];
  if (!items.some((i) => i.referenceName === input.payment)) return false;
  const others = items
    .filter((i) => i.referenceName !== input.payment && !i.consumedAt)
    .map((i) => i.referenceName);
  let sum = input.amount;
  if (others.length) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
      fields: ['parent', 'referenceName', 'amount'],
      filters: {
        parent: ['in', others],
        referenceType: input.invoiceType,
        referenceName: input.invoice,
      },
    })) as Record<string, unknown>[];
    for (const r of rows) sum = sum.add(money(fyo, r.amount).abs());
  }
  return sum.eq(input.outstanding);
}
