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
 *   The opening count is compared with the cash account's ledger balance
 *   and any difference is stated. An `AuditRecord` is kept.
 * - **Drafts**: a document is attached to a session only while it is open
 *   (`assertTillSessionAttachable`, from Transactional.validate): a sale
 *   drafted after the closing count belongs to the next session.
 * - **Discard** (`discardTillSale`): a sale of the same session isn't
 *   returned; its drafts (invoice, payments, shipments) are deleted and the
 *   discard is recorded.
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
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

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
  | 'rejected';

/** The schemas whose drafts a session holds. */
export const TILL_SESSION_SCHEMAS = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.Shipment,
  ModelNameEnum.Payment,
] as const;

const money = (fyo: Fyo, v: unknown): Money =>
  isPesa(v) ? v : fyo.pesa((v as string | number | undefined) ?? 0);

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

async function audit(
  fyo: Fyo,
  input: {
    at: string;
    session: string;
    kind: 'TillSessionOpened' | 'TillSessionCounted' | 'TillSaleDiscarded';
    tag: string;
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
      before: input.before === undefined ? null : JSON.stringify(input.before),
      after: input.after === undefined ? null : JSON.stringify(input.after),
      note: JSON.stringify(input.note),
    })
    .sync();
  return name;
}

/** The till's sessions that haven't posted (at most one, by the rule). */
export async function unpostedSessionsOf(
  fyo: Fyo,
  till: string | null
): Promise<{ name: string; status: TillSessionStatus }[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['name', 'till', 'status'],
  })) as { name: string; till: string | null; status: TillSessionStatus }[];
  return rows
    .filter((r) => (r.till || null) === till && r.status !== 'posted')
    .map((r) => ({ name: r.name, status: r.status }));
}

export interface OpenedTillSession {
  session: string;
  cashAccount: string;
  openingTotal: Money;
  ledgerBalance: Money;
  /** The opening count − the cash account's ledger balance. */
  difference: Money;
  /** "Equal" or the difference said in words. */
  message: string;
  auditRecord: string;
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
      `${till ? `Till ${till}` : 'The till'} already has session ${s.name} (${
        s.status
      }); it must post before another opens.`
    );
  }
  const openingTotal = countTotal(fyo, input.openingCount ?? []);
  const balance = await ledgerBalance(fyo, cashAccount);
  const difference = openingTotal.sub(balance);
  const at = (input.at ?? new Date()).toISOString();
  const name = await nextSessionName(fyo);
  const fmt = (m: Money) => fyo.format(m, 'Currency');
  const message = difference.isZero()
    ? `The opening count equals ${cashAccount}'s balance (${fmt(balance)}).`
    : `The opening count (${fmt(openingTotal)}) is ${fmt(difference.abs())} ${
        difference.isPositive() ? 'more' : 'less'
      } than ${cashAccount}'s balance (${fmt(balance)}).`;

  const doc = fyo.doc.getNewDoc(ModelNameEnum.TillSession, {
    name,
    till,
    cashier,
    status: 'open',
    location,
    cashAccount,
    openedAt: new Date(at),
    openingTotal,
    ledgerBalance: balance,
    openingDifference: difference,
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
      ledgerBalance: balance.store,
      difference: difference.store,
    },
    note: { message },
  });
  return {
    session: name,
    cashAccount,
    openingTotal,
    ledgerBalance: balance,
    difference,
    message,
    auditRecord,
  };
}

async function sessionStatus(
  fyo: Fyo,
  session: string
): Promise<{ status: TillSessionStatus; countedAt: string | null } | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['status', 'countedAt'],
    filters: { name: session },
  })) as { status: TillSessionStatus; countedAt: string | null }[];
  return rows[0] ?? null;
}

/**
 * A document is attached to a till session only while it is open: a sale
 * drafted after the closing count belongs to the next session. Called by
 * Transactional.validate; a document already saved with the session keeps
 * it (fixing a draft of a rejected batch is allowed).
 */
export async function assertTillSessionAttachable(doc: Doc): Promise<void> {
  const session = doc.tillSession as string | undefined;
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
  if (!doc.notInserted || state.status === 'open') {
    return;
  }
  throw new TillSessionError(
    'TILL_SESSION_CLOSED',
    `Till session ${session} has been counted for closing (${state.status}); a document drafted now belongs to the next session.`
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
 */
export async function discardTillSale(
  fyo: Fyo,
  input: { session: string; invoice: string; by: string; reason?: string }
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
  if (state.status !== 'open' && state.status !== 'rejected') {
    throw new TillSessionError(
      'TILL_SESSION_LOCKED',
      `Till session ${input.session} is ${state.status}: its sales can't be discarded now.`
    );
  }
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'tillSession', 'submitted', 'cancelled'],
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
      linked.push({ schemaName: ModelNameEnum.Payment, name });
    }
  }
  const shipments = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['name', 'submitted'],
    filters: { tillSession: input.session, backReference: input.invoice },
  })) as Record<string, unknown>[];
  for (const s of shipments) {
    if (!Number(s.submitted)) {
      linked.push({ schemaName: ModelNameEnum.Shipment, name: String(s.name) });
    }
  }
  const discarded = [
    ...linked,
    { schemaName: ModelNameEnum.SalesInvoice, name: input.invoice },
  ];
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
  for (const d of discarded) {
    const doc = await fyo.doc.getDoc(d.schemaName, d.name, {
      skipDocumentCache: true,
    });
    await doc.delete();
  }
  const at = new Date().toISOString();
  const auditRecord = await audit(fyo, {
    at,
    session: input.session,
    kind: 'TillSaleDiscarded',
    tag: `discard-${input.invoice}`,
    before,
    note: { by: input.by, reason: input.reason ?? null },
  });
  return { discarded, auditRecord };
}

export interface ExpectedRow {
  paymentMethod: string;
  /** The opening count, on the cash method only. */
  opening: Money;
  /** Payments received (sales). */
  in: Money;
  /** Payments made (refunds). */
  out: Money;
  expected: Money;
}

/** The method that holds the till's cash (its opening count). */
async function cashMethod(fyo: Fyo): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PaymentMethod, {
    fields: ['name', 'type'],
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; type: string }[];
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
  const cash = await cashMethod(fyo);
  const by = new Map<string, ExpectedRow>();
  const row = (m: string) => {
    let r = by.get(m);
    if (!r) {
      r = {
        paymentMethod: m,
        opening: fyo.pesa(0),
        in: fyo.pesa(0),
        out: fyo.pesa(0),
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
    if (p.paymentType === 'Pay') r.out = r.out.add(money(fyo, p.amount));
    else r.in = r.in.add(money(fyo, p.amount));
  }
  return [...by.values()]
    .map((r) => ({ ...r, expected: r.opening.add(r.in).sub(r.out) }))
    .sort((a, b) =>
      a.paymentMethod === cash
        ? -1
        : b.paymentMethod === cash
        ? 1
        : a.paymentMethod.localeCompare(b.paymentMethod)
    );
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
  input: { session: string; closingCount: CountRow[]; by: string; at?: Date }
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
    countedAt: new Date(at),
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
    note: { by: input.by },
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
