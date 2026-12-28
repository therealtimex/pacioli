/**
 * #45: a party's statement and ageing, and the overdue list. Read-only.
 *
 * Everything comes from the ledger: live rows (reverted = false) with the
 * party on its control accounts (Receivable for a customer, Payable for a
 * supplier), dated by calendar day, in company currency. A cancelled
 * document has no live rows, so it is in neither the statement nor the
 * ageing.
 *
 * - **Statement:** the balance before `fromDate`, then each document in date
 *   and posting order (a journal entry by its lines on the party), with a
 *   running balance, then the balance at `toDate`. That closing balance is
 *   the party's ledger balance on those accounts as at `toDate`. Foreign
 *   documents also show their own currency and amount. The statement adds no
 *   revaluation of its own; a posted year-end revaluation line is on the
 *   party's account, so it is a line like any other.
 * - **Ageing as at `toDate`:** the documents are replayed in that order,
 *   each settling what it names: a payment through its `for` rows, a credit
 *   note against its invoice (as the core applies it: up to that invoice's
 *   outstanding), a journal line through its reference. A payment or line
 *   dated before the document it names (a deposit) is on account until that
 *   document's date, then settles it (verifier-2 r57). So each invoice's
 *   outstanding is as at `toDate`, not today's `outstandingAmount`. What
 *   settles nothing (an unallocated payment, a credit note's rest, a journal
 *   line naming no document) is "on account". Invoices age by due date
 *   (`dueDate ?? date`: an invoice with no due date is due on its date). The buckets
 *   and on account add up to the closing balance (`difference` is 0).
 *
 * `partyStatement` builds the model; `statementCsv` serialises it. A
 * printed statement (PDF, with the print code) takes the same model.
 */
import { balancesInDoubt } from '../openAmountsList';
import { Fyo } from 'fyo';
import { Money } from 'pesa';
import { fieldError, validationError } from '../errors';
import { companyCurrency, loadRaw } from '../helpers';
import { dateToISO, ledgerDateToISO, moneyToString } from '../money';
import { formatUnits, parseUnits } from '../decimal';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { paymentMoneyOf } from '../paymentMoney';
import type { NotesInDoubt, PaymentMoney } from '../viewTypes';
import { csvLine } from './vnReports';

export type Side = 'receivable' | 'payable';
export const BUCKETS = ['notDue', '1-30', '31-60', '61-90', 'over90'] as const;
type Bucket = typeof BUCKETS[number];

const INVOICE = {
  receivable: 'SalesInvoice',
  payable: 'PurchaseInvoice',
} as const;

export interface StatementLine {
  date: string;
  schemaName: string;
  name: string;
  kind: string;
  /** A journal line's reference, when it names a document. */
  against: string | null;
  /** + increases what the party owes (customer) / is owed (supplier). */
  amount: Money;
  balance: Money;
  /**
   * Task ac1 (#245): a payment with a write-off: `amount` is the debt it
   * settles, not the money that moved.
   */
  payment?: PaymentMoney;
  /** The document's own currency and amount, when not the company's. */
  foreign: { currency: string; amount: string } | null;
}

export interface AgedItem {
  schemaName: string;
  name: string;
  date: string;
  dueDate: string;
  daysOverdue: number;
  outstanding: Money;
  bucket: Bucket | 'onAccount';
}

export interface PartyStatement {
  party: string;
  side: Side;
  currency: string;
  fromDate: string;
  toDate: string;
  opening: Money;
  lines: StatementLine[];
  closing: Money;
  ageing: {
    asOf: string;
    buckets: Record<Bucket, Money>;
    onAccount: Money;
    total: Money;
    difference: Money;
    items: AgedItem[];
  };
}

interface Row {
  date: string;
  created: string;
  schemaName: string;
  name: string;
  amount: Money;
}

const m = (fyo: Fyo, v: unknown) =>
  fyo.pesa(v === null || v === undefined || v === '' ? 0 : String(v));

/** Calendar days from `from` to `to` (YYYY-MM-DD). */
function daysBetween(from: string, to: string): number {
  const d = (s: string) =>
    Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((d(to) - d(from)) / (24 * 60 * 60 * 1000));
}

function bucketOf(days: number): Bucket {
  if (days <= 0) return 'notDue';
  if (days <= 30) return '1-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  return 'over90';
}

/** The leaf accounts of the side's control type. */
async function controlAccounts(fyo: Fyo, side: Side): Promise<string[]> {
  return (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: {
        accountType: side === 'receivable' ? 'Receivable' : 'Payable',
        isGroup: false,
      },
    })) as { name: string }[]
  ).map((r) => r.name);
}

/** The side a party's statement is on: its role, or `side` for a party in both. */
export async function sideOf(
  fyo: Fyo,
  party: string,
  side?: Side
): Promise<Side> {
  const raw = await loadRaw(fyo, 'Party', party);
  if (!raw)
    throw fieldError('party', `Party "${party}" does not exist`, 'NOT_FOUND');
  const role = raw.role as string;
  if (role === 'Both') {
    if (!side) {
      throw validationError([
        {
          field: 'side',
          message: `Party "${party}" is a customer and a supplier: give side "receivable" or "payable"`,
        },
      ]);
    }
    return side;
  }
  const own: Side = role === 'Supplier' ? 'payable' : 'receivable';
  if (side && side !== own) {
    throw validationError([
      {
        field: 'side',
        message: `Party "${party}" is a ${role}: its statement is ${own}`,
      },
    ]);
  }
  return own;
}

/** The party's live control-account rows to `toDate`, by document, in order. */
async function ledgerRows(
  fyo: Fyo,
  party: string,
  side: Side,
  toDate: string
): Promise<Row[]> {
  const accounts = await controlAccounts(fyo, side);
  if (!accounts.length) return [];
  const raw = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: [
      'date',
      'created',
      'name',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { party, reverted: false, account: ['in', accounts] },
  })) as Record<string, unknown>[];
  const byDoc = new Map<string, Row>();
  for (const r of raw) {
    // Ledger dates are UTC midnight of the calendar day (money.ts).
    const date = ledgerDateToISO(r.date) ?? '';
    if (!date || date > toDate) continue;
    const dr = m(fyo, r.debit);
    const cr = m(fyo, r.credit);
    const amount = side === 'receivable' ? dr.sub(cr) : cr.sub(dr);
    const key = `${String(r.referenceType)}\u0000${String(r.referenceName)}`;
    const row = byDoc.get(key);
    if (row) {
      row.amount = row.amount.add(amount);
      if (String(r.created) < row.created) row.created = String(r.created);
    } else {
      byDoc.set(key, {
        date,
        created: String(r.created ?? ''),
        schemaName: String(r.referenceType),
        name: String(r.referenceName),
        amount,
      });
    }
  }
  return [...byDoc.values()].sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.created < b.created
      ? -1
      : a.created > b.created
      ? 1
      : a.name < b.name
      ? -1
      : 1
  );
}

/** A journal entry's lines on the party's control accounts, signed. */
async function journalLines(
  fyo: Fyo,
  entry: string,
  party: string,
  side: Side,
  accounts: Set<string>
) {
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: [
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'idx',
    ],
    filters: { parent: entry, party },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows
    .filter((r) => accounts.has(String(r.account)))
    .map((r) => {
      const dr = m(fyo, r.debit);
      const cr = m(fyo, r.credit);
      return {
        amount: side === 'receivable' ? dr.sub(cr) : cr.sub(dr),
        referenceType: (r.referenceType as string) || null,
        referenceName: (r.referenceName as string) || null,
      };
    });
}

/** The statement and ageing of `party` (see the header). */
export async function partyStatement(
  fyo: Fyo,
  input: { party: string; fromDate: string; toDate: string; side?: Side }
): Promise<PartyStatement> {
  if (input.fromDate > input.toDate) {
    throw validationError([
      {
        field: 'toDate',
        message: `must be on or after fromDate (${input.fromDate})`,
        // Task vf1 (issue 153): the rule, for a page's own words.
        rule: 'onOrAfter',
        params: { after: 'fromDate', date: input.fromDate },
      },
    ]);
  }
  const side = await sideOf(fyo, input.party, input.side);
  const company = companyCurrency(fyo);
  const accounts = new Set(await controlAccounts(fyo, side));
  const rows = await ledgerRows(fyo, input.party, side, input.toDate);
  const zero = fyo.pesa(0);

  // The documents' own fields, once.
  const docs = new Map<string, Record<string, unknown>>();
  const load = async (schemaName: string, name: string) => {
    const key = `${schemaName}\u0000${name}`;
    if (!docs.has(key))
      docs.set(key, (await loadRaw(fyo, schemaName, name)) ?? {});
    return docs.get(key)!;
  };

  let opening = zero;
  let balance = zero;
  const lines: StatementLine[] = [];
  // Ageing state: each open document's outstanding, and what is on account.
  const open = new Map<string, AgedItem>();
  const onAccount: AgedItem[] = [];
  const keyOf = (schemaName: string, name: string) =>
    `${schemaName}\u0000${name}`;
  const putOnAccount = (row: Row, amount: Money): AgedItem | null => {
    if (amount.isZero()) return null;
    const item: AgedItem = {
      schemaName: row.schemaName,
      name: row.name,
      date: row.date,
      dueDate: row.date,
      daysOverdue: 0,
      outstanding: amount,
      bucket: 'onAccount',
    };
    onAccount.push(item);
    return item;
  };
  // verifier-2 r57 F2: a payment (or journal line) can be dated before the
  // document it settles (a deposit). Until that document opens its amount
  // is on account; when it opens (on or before toDate), the allocation moves
  // to it.
  const pending = new Map<string, { delta: Money; from: AgedItem }[]>();
  const keep = (key: string, delta: Money, from: AgedItem | null) => {
    if (!from) return;
    const list = pending.get(key) ?? [];
    list.push({ delta, from });
    pending.set(key, list);
  };

  /**
   * Issue 413: a note from Frappe Books that raises the balance. What an entry
   * linked to it takes back of that, at most twice the note, is the invoice's:
   * the invoice's own open amount goes by the note's paper already. The rest of
   * such an entry stays on account, where a settlement can take it from. Where
   * the paper gave too much, that much is left after the entry, and the invoice
   * doesn't show it open: what comes in for it is linked to the invoice.
   */
  const wrongWay = new Map<string, { its: string[]; left: Money }>();
  const takeBack = async (entry: string, amount: Money): Promise<Money> => {
    if (!wrongWay.size || !amount.isNegative()) return amount;
    const links = (await fyo.db.getAllRaw('JournalEntryLink', {
      fields: ['linkedName'],
      filters: { parent: entry, linkedType: INVOICE[side] },
    })) as { linkedName: string }[];
    const linked = new Set(
      links.map(({ linkedName }) => keyOf(INVOICE[side], linkedName))
    );
    let rest = amount;
    for (const wrong of wrongWay.values()) {
      if (!wrong.its.some((key) => linked.has(key))) continue;
      for (const key of wrong.its) {
        const target = open.get(key);
        if (!target?.outstanding.isPositive()) continue;
        const part = [rest.neg(), wrong.left, target.outstanding].reduce(
          (least, a) => (a.lt(least) ? a : least)
        );
        target.outstanding = target.outstanding.sub(part);
        wrong.left = wrong.left.sub(part);
        rest = rest.add(part);
      }
    }
    return rest;
  };

  for (const row of rows) {
    const doc = await load(row.schemaName, row.name);
    const inStatement = row.date >= input.fromDate;
    if (!inStatement) opening = opening.add(row.amount);
    balance = balance.add(row.amount);

    // Statement lines.
    if (row.schemaName === 'JournalEntry') {
      const jl = await journalLines(fyo, row.name, input.party, side, accounts);
      let rest = row.amount;
      let running = balance.sub(row.amount);
      for (const l of jl) {
        rest = rest.sub(l.amount);
        running = running.add(l.amount);
        if (inStatement) {
          lines.push({
            date: row.date,
            schemaName: row.schemaName,
            name: row.name,
            kind: 'Journal',
            against: l.referenceName,
            amount: l.amount,
            balance: running,
            foreign: null,
          });
        }
      }
      if (!rest.isZero() && inStatement) {
        lines.push({
          date: row.date,
          schemaName: row.schemaName,
          name: row.name,
          kind: 'Journal',
          against: null,
          amount: rest,
          balance,
          foreign: null,
        });
      }
      // Ageing: each line settles what it names, if open; one not open yet
      // waits on account for it; else on account.
      let unplaced = row.amount;
      const later: { key: string; delta: Money }[] = [];
      for (const l of jl) {
        if (!l.referenceName) continue;
        const key = keyOf(String(l.referenceType), l.referenceName);
        const target = open.get(key);
        if (target) {
          target.outstanding = target.outstanding.add(l.amount);
          unplaced = unplaced.sub(l.amount);
        } else later.push({ key, delta: l.amount });
      }
      unplaced = await takeBack(row.name, unplaced);
      const held = putOnAccount(row, unplaced);
      for (const w of later) keep(w.key, w.delta, held);
      continue;
    }

    const currency = (doc.currency as string) || company;
    const kind =
      row.schemaName === INVOICE[side]
        ? doc.returnAgainst
          ? side === 'receivable'
            ? 'Credit note'
            : 'Debit note'
          : 'Invoice'
        : row.schemaName === 'Payment'
        ? String(doc.paymentType ?? 'Payment')
        : row.schemaName;
    const foreignAmount =
      row.schemaName === 'Payment' ? doc.amount : doc.grandTotal;
    // The statement is in the company currency: figures in another aren't its.
    const payment =
      row.schemaName === 'Payment' && currency === company
        ? paymentMoneyOf({
            paymentType: doc.paymentType,
            amount: moneyToString(m(fyo, doc.amount)),
            writeoff: moneyToString(m(fyo, doc.writeoff)),
            roundOff: moneyToString(m(fyo, doc.roundOff)),
          })
        : null;
    if (inStatement) {
      lines.push({
        date: row.date,
        schemaName: row.schemaName,
        name: row.name,
        kind,
        against: (doc.returnAgainst as string) || null,
        amount: row.amount,
        balance,
        foreign:
          currency !== company
            ? { currency, amount: moneyToString(m(fyo, foreignAmount)) }
            : null,
        ...(payment ? { payment } : {}),
      });
    }

    // Ageing.
    if (row.schemaName === INVOICE[side] && !doc.returnAgainst) {
      const key = keyOf(row.schemaName, row.name);
      const item: AgedItem = {
        schemaName: row.schemaName,
        name: row.name,
        date: row.date,
        // #45 (lead r51): by its due date when it has one, else its date.
        dueDate: dateToISO(doc.dueDate) ?? row.date,
        daysOverdue: 0,
        outstanding: row.amount,
        bucket: 'notDue',
      };
      open.set(key, item);
      // What was paid for it before it was issued moves to it now.
      for (const w of pending.get(key) ?? []) {
        item.outstanding = item.outstanding.add(w.delta);
        w.from.outstanding = w.from.outstanding.sub(w.delta);
      }
      pending.delete(key);
    } else if (row.schemaName === INVOICE[side] && doc.returnAgainst) {
      // A credit (debit) note: applied to its invoice up to what it still
      // owes, as the core applies it; the rest is on account, and refunds
      // name the note itself.
      const target = open.get(keyOf(row.schemaName, String(doc.returnAgainst)));
      let rest = row.amount;
      if (rest.isPositive())
        wrongWay.set(row.name, {
          its: [String(doc.returnAgainst), row.name].map((name) =>
            keyOf(row.schemaName, name)
          ),
          left: rest.mul(2),
        });
      if (target && target.outstanding.isPositive()) {
        const applied = rest.abs().lt(target.outstanding)
          ? rest
          : target.outstanding.neg();
        target.outstanding = target.outstanding.add(applied);
        rest = rest.sub(applied);
      }
      if (!rest.isZero()) {
        open.set(keyOf(row.schemaName, row.name), {
          schemaName: row.schemaName,
          name: row.name,
          date: row.date,
          dueDate: row.date,
          daysOverdue: 0,
          outstanding: rest,
          bucket: 'onAccount',
        });
      }
    } else if (row.schemaName === 'Payment') {
      const fors = (await fyo.db.getAllRaw('PaymentFor', {
        fields: ['referenceType', 'referenceName', 'amount'],
        filters: { parent: row.name },
      })) as Record<string, unknown>[];
      let rest = row.amount;
      const later: { key: string; delta: Money }[] = [];
      for (const f of fors) {
        const key = keyOf(String(f.referenceType), String(f.referenceName));
        const target = open.get(key);
        const amount = m(fyo, f.amount).abs();
        const delta = row.amount.isNegative() ? amount.neg() : amount;
        if (!target) {
          later.push({ key, delta });
          continue;
        }
        target.outstanding = target.outstanding.add(delta);
        rest = rest.sub(delta);
      }
      const held = putOnAccount(row, rest);
      for (const w of later) keep(w.key, w.delta, held);
    } else {
      putOnAccount(row, row.amount);
    }
  }

  // The ageing as at toDate.
  const buckets = Object.fromEntries(BUCKETS.map((b) => [b, zero])) as Record<
    Bucket,
    Money
  >;
  let onAccountTotal = zero;
  const items: AgedItem[] = [];
  for (const it of [...open.values(), ...onAccount]) {
    if (it.outstanding.isZero()) continue;
    const isInvoice = it.bucket !== 'onAccount' && it.outstanding.isPositive();
    if (isInvoice) {
      // #45: not yet due (its due date after toDate) is 0 days overdue.
      it.daysOverdue = Math.max(0, daysBetween(it.dueDate, input.toDate));
      it.bucket = bucketOf(it.daysOverdue);
      buckets[it.bucket] = buckets[it.bucket].add(it.outstanding);
    } else {
      it.bucket = 'onAccount';
      it.daysOverdue = 0;
      onAccountTotal = onAccountTotal.add(it.outstanding);
    }
    items.push(it);
  }
  const total = BUCKETS.reduce((a, b) => a.add(buckets[b]), onAccountTotal);
  items.sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.name < b.name ? -1 : 1
  );

  return {
    party: input.party,
    side,
    currency: company,
    fromDate: input.fromDate,
    toDate: input.toDate,
    opening,
    lines,
    closing: balance,
    ageing: {
      asOf: input.toDate,
      buckets,
      onAccount: onAccountTotal,
      total,
      difference: balance.sub(total),
      items,
    },
  };
}

const money = (v: Money) => moneyToString(v);

/** The statement as tools and views give it (amounts as decimal strings). */
export function statementJson(st: PartyStatement) {
  return {
    party: st.party,
    side: st.side,
    currency: st.currency,
    fromDate: st.fromDate,
    toDate: st.toDate,
    opening: money(st.opening),
    lines: st.lines.map((l) => ({
      ...l,
      amount: money(l.amount),
      balance: money(l.balance),
    })),
    closing: money(st.closing),
    ageing: {
      asOf: st.ageing.asOf,
      buckets: Object.fromEntries(
        BUCKETS.map((b) => [b, money(st.ageing.buckets[b])])
      ),
      onAccount: money(st.ageing.onAccount),
      total: money(st.ageing.total),
      difference: money(st.ageing.difference),
      items: st.ageing.items.map((i) => ({
        ...i,
        outstanding: money(i.outstanding),
      })),
    },
  };
}

/** #262: the kind of the line that closes a payment's difference. */
export const DIFFERENCE_CLOSED = 'Difference closed';

/**
 * #262: the lines as a paper shows them. A payment with a write-off is two:
 * the money that moved, then the difference closed, with the balance after
 * each. Both take the sign of the line's own amount (a refund adds to the
 * balance) and add up to it. One written off in full moved no money, so only
 * the difference shows. Every other line is the same line; so is one whose
 * amount isn't the whole payment's (an association's unit statement has a
 * unit's part of it): which part of the difference is its isn't known.
 */
export function linesByMoney<
  T extends {
    kind: string;
    amount: string;
    balance: string;
    payment?: PaymentMoney;
  }
>(lines: T[]): T[] {
  return lines.flatMap((l) => {
    const amount = parseUnits(l.amount);
    const balance = parseUnits(l.balance);
    const settled = parseUnits(l.payment?.settled);
    const off = parseUnits(l.payment?.writtenOff);
    if (amount === null || balance === null || !settled || !off) return [l];
    const sign = amount < 0n ? -1n : 1n;
    if (amount * sign !== settled) return [l];
    const closed = {
      ...l,
      kind: DIFFERENCE_CLOSED,
      amount: formatUnits(sign * off),
    };
    if (settled === off) return [closed];
    return [
      {
        ...l,
        amount: formatUnits(amount - sign * off),
        balance: formatUnits(balance - sign * off),
      },
      closed,
    ];
  });
}

/**
 * The statement's lines as CSV (opening, documents, closing), then the
 * ageing. #262: a payment with a write-off is two rows (linesByMoney).
 * Issue 413: below the closing balance, the notes that may change it.
 */
export function statementCsv(st: PartyStatement, doubt?: NotesInDoubt): string {
  const out = [
    csvLine([
      'date',
      'kind',
      'document',
      'against',
      'amount',
      'balance',
      'currency',
      'documentAmount',
    ]),
    csvLine([
      st.fromDate,
      'Opening balance',
      '',
      '',
      '',
      money(st.opening),
      '',
      '',
    ]),
    ...linesByMoney(statementJson(st).lines).map((l) =>
      csvLine([
        l.date,
        l.kind,
        l.name,
        l.against,
        l.amount,
        l.balance,
        l.foreign?.currency,
        l.foreign?.amount,
      ])
    ),
    csvLine([
      st.toDate,
      'Closing balance',
      '',
      '',
      '',
      money(st.closing),
      '',
      '',
    ]),
    ...(doubt?.notes ?? []).map(({ note, correctedOn }) =>
      csvLine([
        st.toDate,
        correctedOn
          ? `Correction of ${correctedOn} not included`
          : 'Balance under review',
        note,
        '',
        '',
        '',
        '',
        '',
      ])
    ),
    '',
    csvLine(['ageing', ...BUCKETS, 'onAccount', 'total']),
    csvLine([
      st.ageing.asOf,
      ...BUCKETS.map((b) => money(st.ageing.buckets[b])),
      money(st.ageing.onAccount),
      money(st.ageing.total),
    ]),
  ];
  return `${out.join('\n')}\n`;
}

const statementInput = s.object({
  party: s.string({ max: 200, description: 'The customer or supplier.' }),
  fromDate: s.date(
    'First day of the statement (inclusive); the opening balance is the day before.'
  ),
  toDate: s.date(
    'Last day (inclusive): the closing balance and the ageing are as at this day.'
  ),
  side: s.optional(
    s.enum(
      ['receivable', 'payable'] as const,
      'Only for a party that is both a customer and a supplier.'
    )
  ),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default), or "csv": the lines and the ageing as CSV text in `csv` instead. There a payment with a write-off is two rows with the same document: the money (Receive or Pay), then "Difference closed"; count documents, not rows. A row "Balance under review" names a note that may change the closing balance, and "Correction of <date> not included" one that was corrected after toDate (`notesInDoubt`).'
    )
  ),
});

export const getPartyStatementTool: ReadTool = {
  name: 'get_party_statement',
  kind: 'read',
  description:
    "#45: a customer's (or supplier's) statement for fromDate..toDate from the live ledger on its control accounts, in company currency: the opening balance, each invoice, credit note, payment and journal line in date and posting order with a running balance, and the closing balance (= the party's ledger balance as at toDate). In the JSON, a payment with a write-off has `payment` { paymentType, moved, writtenOff, settled }: its `amount` is the debt settled, `moved` the money received or paid; say `moved`, not the amount, as what was received. Foreign documents show their own currency and amount too; the statement adds no revaluation of its own. `ageing` as at toDate: each open invoice's outstanding as at that day (not today's), by days overdue (days past its dueDate, or past its date when it has none): notDue, 1-30, 31-60, 61-90, over90, and `onAccount` (unallocated payments, credit notes' rest, unreferenced journal lines; a deposit dated before its invoice until that invoice's date); buckets + onAccount = the closing balance. Read-only.",
  input: statementInput,
  async run(ctx, input: InferShape<typeof statementInput.shape>) {
    const st = await partyStatement(
      ctx.fyo,
      input as { party: string; fromDate: string; toDate: string; side?: Side }
    );
    // Issues 413, 416: what came from Frappe Books and may be wrong in it.
    const doubt = await balancesInDoubt(ctx.fyo, st.toDate, st.party, st.side);
    if (input.format === 'csv') {
      const { lines: _lines, ...rest } = statementJson(st);
      void _lines;
      return { ...rest, ...doubt, csv: statementCsv(st, doubt.notesInDoubt) };
    }
    return { ...statementJson(st), ...doubt };
  },
};

const overdueInput = s.object({
  asOf: s.date('As at, YYYY-MM-DD.'),
  minDaysOverdue: s.optional(
    s.int({
      min: 1,
      max: 36500,
      description:
        'Only documents at least this many days overdue (default 1).',
    })
  ),
  side: s.optional(
    s.enum(
      ['receivable', 'payable'] as const,
      'Customers (receivable, default) or suppliers (payable).'
    )
  ),
});

export const listOverdueTool: ReadTool = {
  name: 'list_overdue',
  kind: 'read',
  description:
    "#45: open documents past due as at asOf, by party: each with its date, due date (its dueDate, from the party's or the company's payment terms or set on the draft; its date when it has none), days overdue past it and outstanding as at asOf (from the ledger and the allocations dated on or before it), and each party's total. Customers by default; side \"payable\" for suppliers. Read-only: it only lists. Sending a reminder is outside Pacioli.",
  input: overdueInput,
  async run(ctx, input: InferShape<typeof overdueInput.shape>) {
    const { fyo } = ctx;
    const side: Side = input.side ?? 'receivable';
    const min = input.minDaysOverdue ?? 1;
    const accounts = await controlAccounts(fyo, side);
    const parties = accounts.length
      ? [
          ...new Set(
            (
              (await fyo.db.getAllRaw('AccountingLedgerEntry', {
                fields: ['party'],
                filters: {
                  reverted: false,
                  account: ['in', accounts],
                  party: ['!=', ''],
                },
              })) as { party: string }[]
            ).map((r) => r.party)
          ),
        ].sort()
      : [];
    const out = [];
    for (const party of parties) {
      const raw = await loadRaw(fyo, 'Party', party);
      if (!raw) continue;
      const role = raw.role as string;
      if (
        (side === 'receivable' && role === 'Supplier') ||
        (side === 'payable' && role === 'Customer')
      )
        continue;
      const st = await partyStatement(fyo, {
        party,
        fromDate: input.asOf,
        toDate: input.asOf,
        side,
      });
      const items = st.ageing.items.filter(
        (i) => i.bucket !== 'onAccount' && i.daysOverdue >= min
      );
      if (!items.length) continue;
      out.push({
        party,
        items: items.map((i) => ({
          schemaName: i.schemaName,
          name: i.name,
          date: i.date,
          dueDate: i.dueDate,
          daysOverdue: i.daysOverdue,
          outstanding: moneyToString(i.outstanding),
        })),
        total: moneyToString(
          items.reduce((a, i) => a.add(i.outstanding), fyo.pesa(0))
        ),
      });
    }
    return {
      asOf: input.asOf,
      side,
      minDaysOverdue: min,
      count: out.length,
      parties: out,
      ...(await balancesInDoubt(fyo, input.asOf, undefined, side)),
    };
  },
};
