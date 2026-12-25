/**
 * Pacioli (#21, lead core2-task r11 item 8): a till session's section of
 * its batch summary, computed from what the batch signs alone: the till
 * header (session, accounts, the opening and closing counts; batch-3) and
 * the items' snapshots and stored postings. Anyone holding the batch gets
 * the same figures; nothing is read from the live drafts or the session
 * record. `tillSessionTie` compares it with the ledger after posting.
 *
 * - sales / returns: the count and grand totals of the session's sales
 *   invoices (returns positive);
 * - discounts: per invoice, its lines + taxes − grand total − loyalty
 *   redeemed (what the customer didn't pay), sales less returns;
 * - taxes: the invoices' tax rows, signed (returns reduce them);
 * - loyaltyRedeemed: points from the invoices, the amount from their
 *   postings (the loyalty expense account);
 * - loyaltyReturned (#201 part 2, only when there are any): the same for
 *   the returns that give points back, the amount positive;
 * - byMethod: the payments per method, taken (received) and refunded
 *   (paid), on the method's cash or bank account;
 * - expectedCash = opening total + cash taken − cash refunded, cash being
 *   payments on the till's cash account;
 * - difference = closing total − expected cash;
 * - overShort and cashOut: the closing entry's lines on the over/short
 *   accounts and on any other account.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { decimalsOf } from '../valuation';

export interface TillCountRow {
  denomination: string;
  count: number;
}

/** What batch-3 signs besides the items: the session as counted. */
export interface TillHeader {
  session: string;
  till: string | null;
  cashier: string;
  cashAccount: string;
  cashSurplusAccount: string | null;
  cashShortageAccount: string | null;
  closingEntry: string | null;
  openedAt: string;
  closedAt: string;
  currency: string;
  openingCount: TillCountRow[];
  closingCount: TillCountRow[];
  /**
   * Earlier batches of the session whose posted items belong to it (lead
   * r11 C3: a stuck approved batch re-requested); their posted items count
   * in the section with this batch's. Empty for a session's first batch.
   */
  postedUnder?: string[];
  /**
   * Task lp1 (#182): who asked for this batch, when someone else closed the
   * session and the drafts keep that person's name (draftedBy): both made
   * it, and neither may be its second approver. Signed with the header.
   * Absent on every other batch.
   * Issue 199: in a cashier's session (drafted by that cashier), the approver
   * who asked for it, or who counted and closed the session.
   */
  alsoMadeBy?: string;
  /**
   * Issue 199: the approver who counted and closed a cashier's session. They
   * may not be its second approver either, whoever asks. Signed. Absent when
   * the cashier closed it, and on every other batch.
   */
  countedBy?: string;
  /**
   * Issue 375: the cash taken out, left out of this batch because nobody
   * could approve the session with it, and entered as its own journal entry
   * (`entry`), which needs its own approval. Signed. Absent otherwise.
   */
  cashOutLeft?: CashOutLeft;
  /**
   * Issue 375 (lead, reading-lead-code-1.md): the cash-outs asked for before
   * this one, each with when, oldest first, while nothing of it was
   * approved or posted. Signed. Absent when it never changed.
   */
  cashOutBefore?: CashOutBefore[];
}

/** Issue 375: a cash-out left out of a till session's batch. */
export interface CashOutLeft {
  account: string;
  amount: string;
  entry: string;
}

/** Issue 375: a cash-out asked for before, and when. */
export interface CashOutBefore {
  account: string;
  amount: string;
  at: string;
}

export interface TillSectionItem {
  schemaName: string;
  name: string;
  snapshot: Record<string, unknown>;
  posting?:
    | { account: string; party: string | null; debit: string; credit: string }[]
    | null;
}

export interface TillSection {
  session: string;
  till: string | null;
  cashier: string;
  openedAt: string;
  closedAt: string;
  currency: string;
  sales: { count: number; total: string };
  returns: { count: number; total: string };
  discounts: string;
  taxes: string;
  taxesByAccount: { account: string; amount: string }[];
  loyaltyRedeemed: { points: number; amount: string };
  loyaltyReturned?: { points: number; amount: string };
  /** #201 part 2: the loyalty expense accounts the points posted to. */
  loyaltyAccounts?: string[];
  byMethod: {
    method: string;
    type: string;
    account: string;
    taken: string;
    refunded: string;
  }[];
  openingCount: TillCountRow[];
  openingTotal: string;
  expectedCash: string;
  closingCount: TillCountRow[];
  closingTotal: string;
  difference: string;
  overShort: { account: string; amount: string } | null;
  cashOut: { account: string; amount: string } | null;
  /** Issue 375: as the header says, each only when set. */
  cashOutLeft?: CashOutLeft;
  cashOutBefore?: CashOutBefore[];
}

const rowsOf = (v: unknown) =>
  Array.isArray(v) ? (v as Record<string, unknown>[]) : [];

export function countTotalOf(fyo: Fyo, rows: TillCountRow[]): Money {
  return rows.reduce(
    (a, r) => a.add(fyo.pesa(r.denomination).mul(Number(r.count))),
    fyo.pesa(0)
  );
}

/**
 * The till section of a batch. `methodTypes` (PaymentMethod name → type)
 * only labels the methods; every figure comes from the header and items.
 */
export function tillSectionOf(
  fyo: Fyo,
  header: TillHeader,
  items: TillSectionItem[],
  methodTypes: Record<string, string> = {}
): TillSection {
  const d = decimalsOf(fyo);
  const m = (v: unknown) => fyo.pesa((v as string | number | undefined) ?? 0);
  const s = (v: Money) => v.round(d);
  const zero = fyo.pesa(0);

  let salesCount = 0;
  let salesTotal = zero;
  let returnsCount = 0;
  let returnsTotal = zero;
  let discounts = zero;
  let taxes = zero;
  const taxBy = new Map<string, Money>();
  let points = 0;
  let loyaltyAmount = zero;
  let pointsBack = 0;
  let loyaltyBack = zero;
  const loyaltyAccounts = new Set<string>();
  const methods = new Map<
    string,
    { method: string; account: string; taken: Money; refunded: Money }
  >();
  let cashIn = zero;
  type Line = { account: string; amount: Money };
  let overShort = null as Line | null;
  let cashOut = null as Line | null;
  const overShortAccounts = new Set(
    [header.cashSurplusAccount, header.cashShortageAccount].filter(
      (a): a is string => !!a
    )
  );

  for (const item of items) {
    const c = item.snapshot;
    if (item.schemaName === ModelNameEnum.SalesInvoice) {
      const grand = m(c.baseGrandTotal ?? c.grandTotal);
      const isReturn = !!c.isReturn;
      if (isReturn) {
        returnsCount++;
        returnsTotal = returnsTotal.add(grand.abs());
      } else {
        salesCount++;
        salesTotal = salesTotal.add(grand);
      }
      let lines = zero;
      for (const r of rowsOf(c.items)) lines = lines.add(m(r.amount));
      let tax = zero;
      for (const r of rowsOf(c.taxes)) {
        const amount = m(r.amount);
        tax = tax.add(amount);
        const account = String(r.account);
        taxBy.set(account, (taxBy.get(account) ?? zero).add(amount));
      }
      taxes = taxes.add(tax);
      let loyalty = zero;
      if (c.redeemLoyaltyPoints && c.loyaltyExpenseAccount) {
        for (const l of item.posting ?? []) {
          if (l.account === c.loyaltyExpenseAccount) {
            loyalty = loyalty.add(m(l.debit)).sub(m(l.credit));
          }
        }
        loyaltyAccounts.add(String(c.loyaltyExpenseAccount));
        if (!isReturn) {
          points += Number(c.loyaltyPoints ?? 0);
          loyaltyAmount = loyaltyAmount.add(loyalty);
        } else {
          // #201 part 2: a return gives its points back, crediting the
          // account the sale's points were spent on.
          pointsBack += Number(c.loyaltyPoints ?? 0);
          loyaltyBack = loyaltyBack.sub(loyalty);
        }
      }
      // lines + taxes − grand − loyalty: signed (a return's are negative,
      // its loyalty posting a credit).
      const discount = lines.add(tax).sub(grand).sub(loyalty);
      discounts = discounts.add(discount);
    } else if (item.schemaName === ModelNameEnum.Payment) {
      const receive = c.paymentType !== 'Pay';
      const account = String(receive ? c.paymentAccount : c.account);
      const method = String(c.paymentMethod ?? '');
      const amount = m(c.amount);
      const key = `${method}\u0000${account}`;
      const r = methods.get(key) ?? {
        method,
        account,
        taken: zero,
        refunded: zero,
      };
      if (receive) r.taken = r.taken.add(amount);
      else r.refunded = r.refunded.add(amount);
      methods.set(key, r);
      if (account === header.cashAccount) {
        cashIn = receive ? cashIn.add(amount) : cashIn.sub(amount);
      }
    } else if (
      item.schemaName === ModelNameEnum.JournalEntry &&
      item.name === header.closingEntry
    ) {
      for (const r of rowsOf(c.accounts)) {
        const account = String(r.account);
        const net = m(r.debit).sub(m(r.credit));
        if (account === header.cashAccount) continue;
        if (overShortAccounts.has(account)) {
          // A credit to the over/short account: over (+); a debit: short.
          const amount = net.neg().add(overShort?.amount ?? zero);
          overShort = { account, amount };
        } else if (net.gt(0)) {
          cashOut = {
            account,
            amount: net.add(cashOut?.amount ?? zero),
          };
        }
      }
    }
  }

  const openingTotal = countTotalOf(fyo, header.openingCount);
  const closingTotal = countTotalOf(fyo, header.closingCount);
  const expectedCash = openingTotal.add(cashIn);
  const difference = closingTotal.sub(expectedCash);
  const ov = overShort;
  const co = cashOut;
  return {
    session: header.session,
    till: header.till,
    cashier: header.cashier,
    openedAt: header.openedAt,
    closedAt: header.closedAt,
    currency: header.currency,
    sales: { count: salesCount, total: s(salesTotal) },
    returns: { count: returnsCount, total: s(returnsTotal) },
    discounts: s(discounts),
    taxes: s(taxes),
    taxesByAccount: [...taxBy.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([account, amount]) => ({ account, amount: s(amount) })),
    loyaltyRedeemed: { points, amount: s(loyaltyAmount) },
    ...(pointsBack
      ? { loyaltyReturned: { points: pointsBack, amount: s(loyaltyBack) } }
      : {}),
    ...(loyaltyAccounts.size
      ? { loyaltyAccounts: [...loyaltyAccounts].sort() }
      : {}),
    byMethod: [...methods.values()]
      .sort((a, b) => a.method.localeCompare(b.method))
      .map((r) => ({
        method: r.method,
        type:
          r.account === header.cashAccount
            ? 'Cash'
            : methodTypes[r.method] ?? 'Bank',
        account: r.account,
        taken: s(r.taken),
        refunded: s(r.refunded),
      })),
    openingCount: header.openingCount,
    openingTotal: s(openingTotal),
    expectedCash: s(expectedCash),
    closingCount: header.closingCount,
    closingTotal: s(closingTotal),
    difference: s(difference),
    overShort: ov ? { account: ov.account, amount: s(ov.amount) } : null,
    cashOut: co ? { account: co.account, amount: s(co.amount) } : null,
    ...(header.cashOutLeft ? { cashOutLeft: header.cashOutLeft } : {}),
    ...(header.cashOutBefore?.length
      ? { cashOutBefore: header.cashOutBefore }
      : {}),
  };
}

/**
 * Refusal reasons at request: the closing entry's over/short must equal
 * closing − expected cash, from the snapshots (none when even).
 */
export function tillSectionProblem(
  fyo: Fyo,
  section: TillSection
): string | null {
  const diff = fyo.pesa(section.difference);
  const os = section.overShort
    ? fyo.pesa(section.overShort.amount)
    : fyo.pesa(0);
  if (!diff.eq(os)) {
    return `the closing entry's over/short (${
      section.overShort?.amount ?? '0'
    }) is not the closing count − expected cash (${section.closingTotal} − ${
      section.expectedCash
    } = ${section.difference})`;
  }
  return null;
}

export interface TillTieRow {
  key:
    | 'sales'
    | 'returns'
    | 'method'
    | 'cashAccount'
    | 'overShort'
    | 'cashOut'
    | 'tax'
    | 'loyalty'
    | 'loyaltyPoints';
  method?: string;
  account?: string;
  approved: string;
  ledger: string;
  difference: string;
}

export interface TillTie {
  session: string;
  batch: string | null;
  /** Every item of the batch posted. */
  posted: boolean;
  ties: boolean;
  rows: TillTieRow[];
}

/**
 * Pacioli (#21, lead r11 item 9): after posting, the ledger against the
 * approved till section (recomputed from the stored batch: its signed
 * header, snapshots and postings), at the minor unit, each difference
 * shown. Rows: sales and returns (posted invoices with the session id), each
 * method's account (its payments' ledger rows), the till cash account (the
 * session's movement on it), the closing entry's over/short and cash-out,
 * and each tax account.
 */
export async function tillSessionTie(
  fyo: Fyo,
  session: string
): Promise<TillTie> {
  const d = decimalsOf(fyo);
  const m = (v: unknown) => fyo.pesa((v as string | number | undefined) ?? 0);
  const zero = fyo.pesa(0);
  const s = (rows: Record<string, unknown>[]) => rows[0];
  const sess = s(
    (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
      fields: ['name', 'batch', 'status'],
      filters: { name: session },
    })) as Record<string, unknown>[]
  );
  if (!sess) throw new Error(`Till session ${session} does not exist.`);
  // Lead r12: closed with nothing to post (no documents, the count even):
  // nothing was approved and nothing posted, so the tie is equal.
  // Task lp1 (#180): one closed after its batch was rejected or lapsed may
  // have posted before that. What it posted is compared, and only that.
  const closed = sess.status === 'closed';
  const batchId = (sess.batch as string) || null;
  if (closed && !batchId) {
    return { session, batch: null, posted: true, ties: true, rows: [] };
  }
  const batchRow = batchId
    ? s(
        (await fyo.db.getAllRaw('AgentApprovalBatch', {
          fields: ['name', 'till'],
          filters: { name: batchId },
        })) as Record<string, unknown>[]
      )
    : undefined;
  if (!batchRow?.till) {
    return { session, batch: batchId, posted: false, ties: false, rows: [] };
  }
  const header = JSON.parse(String(batchRow.till)) as TillHeader;
  const itemRows = (
    (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
      fields: [
        'referenceType',
        'referenceName',
        'snapshot',
        'posting',
        'consumedAt',
      ],
      filters: { batch: batchId! },
      orderBy: 'position',
      order: 'asc',
    })) as Record<string, unknown>[]
  ).filter((r) => !closed || !!r.consumedAt);
  const parse = (v: unknown) => {
    try {
      return v ? (JSON.parse(String(v)) as unknown) : null;
    } catch {
      return null;
    }
  };
  const toItem = (r: Record<string, unknown>): TillSectionItem => ({
    schemaName: String(r.referenceType),
    name: String(r.referenceName),
    snapshot: (parse(r.snapshot) as Record<string, unknown>) ?? {},
    posting: parse(r.posting) as TillSectionItem['posting'],
  });
  // Items an earlier batch of the session posted (C3) count too.
  const earlier: TillSectionItem[] = [];
  for (const id of header.postedUnder ?? []) {
    const rows = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
      fields: [
        'referenceType',
        'referenceName',
        'snapshot',
        'posting',
        'consumedAt',
      ],
      filters: { batch: id },
      orderBy: 'position',
      order: 'asc',
    })) as Record<string, unknown>[];
    earlier.push(...rows.filter((r) => !!r.consumedAt).map(toItem));
  }
  const items: TillSectionItem[] = [...earlier, ...itemRows.map(toItem)];
  const section = tillSectionOf(fyo, header, items);
  const posted = itemRows.every((r) => !!r.consumedAt);

  // The session's posted documents.
  const live = async (schemaName: string, fields: string[]) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'submitted', 'cancelled', ...fields],
        filters: { tillSession: session },
      })) as Record<string, unknown>[]
    ).filter((r) => Number(r.submitted) && !Number(r.cancelled));
  // A return is recognised by returnAgainst (isReturn isn't stored).
  const invoices = await live(ModelNameEnum.SalesInvoice, [
    'returnAgainst',
    'baseGrandTotal',
    'redeemLoyaltyPoints',
  ]);
  const payments = await live(ModelNameEnum.Payment, [
    'paymentMethod',
    'paymentType',
    'account',
    'paymentAccount',
  ]);
  const entries = await live(ModelNameEnum.JournalEntry, []);
  const ledgerOn = async (account: string, refs: string[]) => {
    if (!refs.length) return zero;
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: { account, reverted: false, referenceName: ['in', refs] },
    })) as Record<string, unknown>[];
    return rows.reduce((a, r) => a.add(m(r.debit)).sub(m(r.credit)), zero);
  };

  const rows: TillTieRow[] = [];
  const push = (
    row: Omit<TillTieRow, 'approved' | 'ledger' | 'difference'>,
    approved: Money,
    ledger: Money
  ) =>
    rows.push({
      ...row,
      approved: approved.round(d),
      ledger: ledger.round(d),
      difference: ledger.sub(approved).round(d),
    });

  push(
    { key: 'sales' },
    m(section.sales.total),
    invoices
      .filter((r) => !r.returnAgainst)
      .reduce((a, r) => a.add(m(r.baseGrandTotal)), zero)
  );
  push(
    { key: 'returns' },
    m(section.returns.total),
    invoices
      .filter((r) => !!r.returnAgainst)
      .reduce((a, r) => a.add(m(r.baseGrandTotal).abs()), zero)
  );
  for (const bm of section.byMethod) {
    const refs = payments
      .filter(
        (p) =>
          String(p.paymentMethod ?? '') === bm.method &&
          String(p.paymentType === 'Pay' ? p.account : p.paymentAccount) ===
            bm.account
      )
      .map((p) => String(p.name));
    push(
      { key: 'method', method: bm.method, account: bm.account },
      m(bm.taken).sub(m(bm.refunded)),
      await ledgerOn(bm.account, refs)
    );
  }
  const cashMovement = section.byMethod
    .filter((bm) => bm.account === header.cashAccount)
    .reduce((a, bm) => a.add(m(bm.taken)).sub(m(bm.refunded)), zero)
    .add(section.overShort ? m(section.overShort.amount) : zero)
    .sub(section.cashOut ? m(section.cashOut.amount) : zero);
  push(
    { key: 'cashAccount', account: header.cashAccount },
    cashMovement,
    await ledgerOn(header.cashAccount, [
      ...payments.map((p) => String(p.name)),
      ...entries.map((e) => String(e.name)),
    ])
  );
  const closing = entries
    .filter((e) => e.name === header.closingEntry)
    .map((e) => String(e.name));
  if (section.overShort) {
    push(
      { key: 'overShort', account: section.overShort.account },
      m(section.overShort.amount),
      (await ledgerOn(section.overShort.account, closing)).neg()
    );
  }
  if (section.cashOut) {
    push(
      { key: 'cashOut', account: section.cashOut.account },
      m(section.cashOut.amount),
      await ledgerOn(section.cashOut.account, closing)
    );
  }
  // #201 part 2: points redeemed less points given back, in money on the
  // loyalty expense account and in points on the customers' point entries
  // (only where the session used or gave back any).
  if (section.loyaltyAccounts?.length) {
    const refs = invoices.map((r) => String(r.name));
    let ledger = zero;
    for (const account of section.loyaltyAccounts)
      ledger = ledger.add(await ledgerOn(account, refs));
    push(
      { key: 'loyalty', account: section.loyaltyAccounts.join(', ') },
      m(section.loyaltyRedeemed.amount).sub(
        m(section.loyaltyReturned?.amount ?? 0)
      ),
      ledger
    );
    const spending = invoices
      .filter((r) => Number(r.redeemLoyaltyPoints))
      .map((r) => String(r.name));
    const entries = spending.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.LoyaltyPointEntry, {
          fields: ['loyaltyPoints'],
          filters: { invoice: ['in', spending] },
        })) as Record<string, unknown>[])
      : [];
    push(
      { key: 'loyaltyPoints' },
      fyo.pesa(
        section.loyaltyRedeemed.points - (section.loyaltyReturned?.points ?? 0)
      ),
      entries.reduce((a, r) => a.sub(m(r.loyaltyPoints)), zero)
    );
  }
  for (const t of section.taxesByAccount) {
    push(
      { key: 'tax', account: t.account },
      m(t.amount),
      (
        await ledgerOn(
          t.account,
          invoices.map((r) => String(r.name))
        )
      ).neg()
    );
  }
  return {
    session,
    batch: batchId,
    posted,
    ties: posted && rows.every((r) => m(r.difference).isZero()),
    rows,
  };
}
