/**
 * Pacioli (#128, task v128, a preview): each document's figures in VND, for
 * the Vietnamese returns of a company keeping its books in another currency
 * (Circular 99/2025 Art. 4 allows USD; the returns stay in VND: Law 38/2019
 * Art. 7(2), Law 108/2025 Art. 12(7)). Read from the documents, never by
 * translating the ledger (plan-v128 §0):
 * - a document **in VND** gives its amounts as entered: a VND invoice's
 *   lines, tax rows and discount; a journal line on a VND account, its
 *   foreignDebit / foreignCredit (`asEntered`);
 * - any other document gives round(amount × its VND rate) to the đồng, per
 *   line and tax row as the posting rounds per row (foreignInvoice.ts). The
 *   rate is the one recorded for the document (a VndRate row: `recorded`),
 *   or, on a journal entry with VND lines, those lines' own rate (`lineRate`);
 * - a document with neither is `missing`, and named by whoever reads it.
 *
 * Nothing here posts or changes a document: the books stay in their own
 * currency (rule 5). Pacioli never picks a rate: the owner records each one
 * with its source.
 */
import { fromBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';

export const VND_RATE = 'VndRate';

/** The documents that post to the ledger and may need a VND rate. */
export const VND_RATE_DOCUMENTS = [
  'SalesInvoice',
  'PurchaseInvoice',
  'JournalEntry',
  'Payment',
  'Shipment',
  'PurchaseReceipt',
  'StockMovement',
] as const;

/** A rate as recorded: đồng for one unit, at most 9 digits and 9 decimals. */
export const VND_RATE_PATTERN = /^\d{1,9}(\.\d{1,9})?$/;

export type DocRef = { referenceType: string; referenceName: string };
export const refKey = (r: DocRef) =>
  `${r.referenceType}\u0000${r.referenceName}`;

export type VndRateRow = {
  name: string;
  rate: string;
  source: string;
  recordedBy: string;
  recordedAt: string;
  reason: string | null;
};

export type VndBasis = 'asEntered' | 'recorded' | 'lineRate';

export type DocumentVnd = DocRef & {
  /** The document's own currency (an invoice's; otherwise the books'). */
  currency: string;
  basis: VndBasis;
  /** Đồng for one unit of `currency` ('1' for a VND document). */
  rate: string;
  /** The rate's source as recorded (null when as entered or a line's own). */
  source: string | null;
  /** Every rate recorded for it, oldest first: more than one = changed. */
  history: VndRateRow[];
  /**
   * VND by account, debit positive, whole đồng, of every ledger row the
   * document posts, except the exchange-difference rows (below).
   */
  byAccount: Record<string, string>;
  /**
   * Rows on the exchange gain/loss and revaluation accounts, and journal
   * lines marked as an exchange difference or a company-currency-only
   * adjustment: in VND they are not the books' figure (H-128-3), so a
   * return shows them apart.
   */
  exchange: Record<string, string>;
  /**
   * #111 piece D: a journal entry's rate is the one given on it (its
   * vndRate), so its amounts in the books' currency are exact in đồng.
   */
  given?: true;
};

export type MissingVnd = DocRef & {
  date: string;
  currency: string;
  /** In the document's currency: an invoice's grand total, else its debits. */
  amount: string;
};

export type InvoiceVnd = {
  lines: Money[];
  taxes: Money[];
  discount: Money;
};

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));

export function booksCurrency(fyo: Fyo): string {
  return text(fyo.singles.SystemSettings?.currency);
}

/** Whether the books are in VND (every figure is then the books' own). */
export function booksInVnd(fyo: Fyo): boolean {
  return booksCurrency(fyo) === 'VND';
}

const isInvoice = (t: string) =>
  t === ModelNameEnum.SalesInvoice || t === ModelNameEnum.PurchaseInvoice;

/** A whole-đồng amount as a string ("-1200"). */
const dong = (m: Money) => roundHalfAwayFromZero(m, 0).round(0);

/** round(amount × rate) to the đồng. */
export function toVnd(fyo: Fyo, amount: Money | number | string, rate: string) {
  const m = typeof amount === 'object' ? amount : fyo.pesa(String(amount ?? 0));
  return roundHalfAwayFromZero(m.mul(rate), 0);
}

/**
 * Issue 470: by document, the moments at which its rates were recorded; of
 * all documents, or of these. Reads no document, so it is quick to ask first.
 */
export async function vndRateMoments(
  fyo: Fyo,
  refs?: DocRef[]
): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>();
  if (!fyo.schemaMap[VND_RATE] || refs?.length === 0) return out;
  const names = refs && [...new Set(refs.map((r) => r.referenceName))];
  const rows = (await fyo.db.getAllRaw(VND_RATE, {
    fields: ['referenceType', 'referenceName', 'recordedAt'],
    ...(names ? { filters: { referenceName: ['in', names] } } : {}),
  })) as Record<string, unknown>[];
  for (const r of rows) {
    const key = refKey({
      referenceType: text(r.referenceType),
      referenceName: text(r.referenceName),
    });
    const at =
      r.recordedAt instanceof Date
        ? r.recordedAt.getTime()
        : Date.parse(text(r.recordedAt));
    out.set(key, [...(out.get(key) ?? []), at]);
  }
  return out;
}

/** Every VND rate recorded for these documents, oldest first. */
export async function vndRateHistory(
  fyo: Fyo,
  refs: DocRef[]
): Promise<Map<string, VndRateRow[]>> {
  const out = new Map<string, VndRateRow[]>();
  if (!fyo.schemaMap[VND_RATE] || !refs.length) return out;
  const names = [...new Set(refs.map((r) => r.referenceName))];
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < names.length; i += 500) {
    rows.push(
      ...((await fyo.db.getAllRaw(VND_RATE, {
        fields: [
          'name',
          'referenceType',
          'referenceName',
          'rate',
          'source',
          'recordedBy',
          'recordedAt',
          'reason',
        ],
        filters: { referenceName: ['in', names.slice(i, i + 500)] },
      })) as Record<string, unknown>[])
    );
  }
  // autoincrement names: the order they were recorded in.
  rows.sort((a, b) => Number(a.name) - Number(b.name));
  for (const r of rows) {
    const key = refKey({
      referenceType: text(r.referenceType),
      referenceName: text(r.referenceName),
    });
    const list = out.get(key) ?? [];
    list.push({
      name: text(r.name),
      rate: text(r.rate),
      source: text(r.source),
      recordedBy: text(r.recordedBy),
      recordedAt:
        r.recordedAt instanceof Date
          ? r.recordedAt.toISOString()
          : text(r.recordedAt),
      reason: r.reason ? text(r.reason) : null,
    });
    out.set(key, list);
  }
  return out;
}

/** The document's own currency: an invoice's, otherwise the books'. */
async function documentHead(
  fyo: Fyo,
  ref: DocRef
): Promise<{
  currency: string;
  date: string;
  cancelled: boolean;
  exchangeRate: number;
} | null> {
  if (!(VND_RATE_DOCUMENTS as readonly string[]).includes(ref.referenceType))
    return null;
  const fields = ['name', 'date', 'cancelled'];
  if (isInvoice(ref.referenceType)) fields.push('currency', 'exchangeRate');
  const rows = (await fyo.db.getAllRaw(ref.referenceType, {
    fields,
    filters: { name: ref.referenceName },
  })) as Record<string, unknown>[];
  const r = rows[0];
  if (!r) return null;
  return {
    currency: text(r.currency) || booksCurrency(fyo),
    // A shipment's or receipt's is an instant: its day here, not in UTC.
    date: storedCalendarDate(r.date as string) ?? '',
    cancelled: Boolean(r.cancelled),
    exchangeRate: Number(r.exchangeRate ?? 1) || 1,
  };
}

/**
 * Checked on every save of a VndRate (VndRate.ts): a known, live document
 * in a currency other than VND, on books not kept in VND; a positive rate
 * as a decimal string; a source in words.
 */
export async function assertVndRateRow(
  fyo: Fyo,
  row: {
    referenceType: string;
    referenceName: string;
    rate: string;
    source: string;
  }
) {
  const label = `${row.referenceType} ${row.referenceName}`;
  if (booksInVnd(fyo))
    throw new ValidationError(
      'This company keeps its books in VND, so its documents need no VND rate.'
    );
  if (!(VND_RATE_DOCUMENTS as readonly string[]).includes(row.referenceType))
    throw new ValidationError(
      `${
        row.referenceType
      } isn't a document that posts: a VND rate is for a ${VND_RATE_DOCUMENTS.join(
        ', '
      )}.`
    );
  const head = await documentHead(fyo, row);
  if (!head) throw new ValidationError(`${label} doesn't exist.`);
  if (head.cancelled)
    throw new ValidationError(`${label} is cancelled: it needs no VND rate.`);
  if (head.currency === 'VND')
    throw new ValidationError(
      `${label} is in VND: its amounts are used as entered, so it needs no rate.`
    );
  const rate = text(row.rate).trim();
  if (!VND_RATE_PATTERN.test(rate) || !(Number(rate) > 0))
    throw new ValidationError(
      `The VND rate for ${label} must be the đồng for one ${head.currency}, a positive number such as "25432.5", not "${rate}".`
    );
  if (!text(row.source).trim())
    throw new ValidationError(
      `Say where the VND rate for ${label} comes from (for example, a bank's buying rate on the day).`
    );
}

/**
 * An invoice's lines, tax rows and discount in VND at `rate` (đồng for one
 * unit of the invoice's currency), each rounded to the đồng as the posting
 * rounds each row (foreignBaseAmounts). Signed as the invoice is (a return's
 * are negative). `rate` '1' for a VND invoice: its amounts as entered.
 * #122: the posted amounts read the invoice's tax base state, so it's
 * loaded first, as the posting loads it (SalesInvoice.buildPosting).
 */
export async function invoiceVnd(doc: Doc, rate: string): Promise<InvoiceVnd> {
  const fyo = doc.fyo;
  const inv = doc as unknown as {
    loadTaxBase(): Promise<unknown>;
    getPostedLineAmounts(): { lines: Money[]; discount: Money };
    taxes?: { amount?: Money }[];
  };
  await inv.loadTaxBase();
  const posted = inv.getPostedLineAmounts();
  return {
    lines: posted.lines.map((m) => toVnd(fyo, m, rate)),
    taxes: (inv.taxes ?? []).map((t) =>
      toVnd(fyo, (t.amount as Money) ?? fyo.pesa(0), rate)
    ),
    discount: toVnd(fyo, posted.discount, rate),
  };
}

/** The exchange gain, loss and revaluation accounts. */
export function exchangeAccounts(fyo: Fyo): Set<string> {
  const s = fyo.singles.AccountingSettings;
  return new Set(
    [
      s?.exchangeGainAccount,
      s?.exchangeLossAccount,
      s?.exchangeRevaluationAccount,
    ]
      .filter(Boolean)
      .map(String)
  );
}

function add(map: Record<string, Money>, fyo: Fyo, account: string, m: Money) {
  map[account] = (map[account] ?? fyo.pesa(0)).add(m);
}

const strings = (map: Record<string, Money>) =>
  Object.fromEntries(
    Object.entries(map)
      .filter(([, m]) => !m.isZero())
      .map(([k, m]) => [k, dong(m)])
  );

/** The document's ledger rows, net (debit − credit) by account. */
async function ledgerNet(
  fyo: Fyo,
  ref: DocRef
): Promise<Record<string, Money>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      referenceType: ref.referenceType,
      referenceName: ref.referenceName,
      reverted: false,
    },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const out: Record<string, Money> = {};
  for (const r of rows)
    add(
      out,
      fyo,
      r.account,
      fyo.pesa(text(r.debit) || 0).sub(fyo.pesa(text(r.credit) || 0))
    );
  return out;
}

/**
 * An invoice by account in VND: each line on its account, each tax row on
 * its, the discount on the discount account, from the document; any other
 * row the ledger has (loyalty, round-off) at the rate for one unit of the
 * books' currency; the party's account takes what balances them, which is
 * the invoice's total in VND.
 */
async function invoiceByAccount(
  fyo: Fyo,
  ref: DocRef,
  rate: string,
  exchangeRate: number
) {
  const doc = await fyo.doc.getDoc(ref.referenceType, ref.referenceName);
  const sales = ref.referenceType === ModelNameEnum.SalesInvoice;
  const sign = sales ? -1 : 1; // lines and taxes: credit on a sale
  const vnd = await invoiceVnd(doc, rate);
  const out: Record<string, Money> = {};
  const items = (doc.get('items') as Doc[] | undefined) ?? [];
  items.forEach((item, i) =>
    add(out, fyo, text(item.get('account')), vnd.lines[i].mul(sign))
  );
  const taxes = (doc.get('taxes') as Doc[] | undefined) ?? [];
  taxes.forEach((t, j) =>
    add(out, fyo, text(t.get('account')), vnd.taxes[j].mul(sign))
  );
  const discountAccount =
    text(doc.get('discountAccount')) ||
    text(fyo.singles.AccountingSettings?.discountAccount);
  const ledger = await ledgerNet(fyo, ref);
  if (discountAccount && !vnd.discount.isZero()) {
    let discount = vnd.discount.mul(-sign);
    // Task w1216 (lead): a note's discount can come out the other way round
    // (it debits back what an earlier note over-credited). One posted
    // before w1216 credited it anyway, with a round-off row; one posted
    // since debits it. Their stored totals are the same, so the side is
    // read from the note's own ledger row: its VND figures match what it
    // posted, either way. Only when the discount account is its own row.
    const booked = ledger[discountAccount];
    if (
      booked &&
      !booked.isZero() &&
      !(discountAccount in out) &&
      booked.isNegative() !== discount.isNegative()
    )
      discount = discount.neg();
    add(out, fyo, discountAccount, discount);
  }

  // Rows the document doesn't give (loyalty points, a round-off): at the
  // rate for one unit of the books' currency.
  const party = text(doc.get('account'));
  const perBooksUnit = fromBooks(fyo.pesa(rate), exchangeRate || 1);
  for (const [account, net] of Object.entries(ledger)) {
    if (account === party || account in out) continue;
    out[account] = roundHalfAwayFromZero(net.mul(perBooksUnit.float), 0);
  }
  const rest = Object.values(out).reduce((a, b) => a.add(b), fyo.pesa(0));
  add(out, fyo, party, rest.neg());
  return out;
}

/** A journal entry's lines in VND: a VND account's as entered, others × rate. */
async function journalByAccount(
  fyo: Fyo,
  ref: DocRef,
  recorded: string | null
): Promise<{
  byAccount: Record<string, Money>;
  exchange: Record<string, Money>;
  rate: string;
  basis: VndBasis;
  given: boolean;
} | null> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: [
      'account',
      'debit',
      'credit',
      'currency',
      'foreignDebit',
      'foreignCredit',
      'exchangeRate',
      'fxAdjustment',
      'isExchangeDifference',
    ],
    filters: { parent: ref.referenceName },
  })) as Record<string, unknown>[];
  const vndLines = lines.filter(
    (l) =>
      text(l.currency) === 'VND' && !l.fxAdjustment && !l.isExchangeDifference
  );
  let rate = recorded;
  let basis: VndBasis = 'recorded';
  let given: unknown = null;
  if (!rate) {
    const rates = [...new Set(vndLines.map((l) => Number(l.exchangeRate)))];
    if (rates.length !== 1 || !(rates[0] > 0)) return null;
    // #111 piece D (task vn11): a payment from a VND account keeps its rate
    // as given (đồng per books unit); its VND lines are at 1 / that rate.
    given = (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['vndRate'],
        filters: { name: ref.referenceName },
      })) as Record<string, unknown>[]
    )[0]?.vndRate;
    // Else the lines' rate inverted, to the 9 decimals a VND rate has
    // (VND_RATE_PATTERN): 1 / 0.000039 has more.
    rate = given
      ? text(given)
      : String(Number(fyo.pesa(1).div(rates[0]).float.toFixed(9)));
    basis = 'lineRate';
  }
  const exchangeAcc = exchangeAccounts(fyo);
  const byAccount: Record<string, Money> = {};
  const exchange: Record<string, Money> = {};
  for (const l of lines) {
    const account = text(l.account);
    const net = fyo.pesa(text(l.debit) || 0).sub(fyo.pesa(text(l.credit) || 0));
    const asEntered =
      text(l.currency) === 'VND' && !l.fxAdjustment && !l.isExchangeDifference;
    const v = asEntered
      ? fyo
          .pesa(text(l.foreignDebit) || 0)
          .sub(fyo.pesa(text(l.foreignCredit) || 0))
      : toVnd(fyo, net, rate);
    const apart =
      Boolean(l.fxAdjustment) ||
      Boolean(l.isExchangeDifference) ||
      exchangeAcc.has(account);
    add(apart ? exchange : byAccount, fyo, account, v);
  }
  return { byAccount, exchange, rate, basis, given: Boolean(given) };
}

/**
 * The VND figures of these documents (posted or draft, never cancelled),
 * and the documents that have none (`missing`), in the order given. On books
 * kept in VND every document is as entered.
 */
export async function vndFiguresFor(
  fyo: Fyo,
  refs: DocRef[],
  /** Issue 470: by the rates that were recorded up to this moment. */
  upTo?: string
): Promise<{ documents: Map<string, DocumentVnd>; missing: MissingVnd[] }> {
  const unique = [...new Map(refs.map((r) => [refKey(r), r])).values()];
  const history = await vndRateHistory(fyo, unique);
  const documents = new Map<string, DocumentVnd>();
  const missing: MissingVnd[] = [];
  const exchangeAcc = exchangeAccounts(fyo);
  const books = booksCurrency(fyo);

  for (const ref of unique) {
    const head = await documentHead(fyo, ref);
    const key = refKey(ref);
    const rows = (history.get(key) ?? []).filter(
      (x) => !upTo || Date.parse(x.recordedAt) <= Date.parse(upTo)
    );
    const latest = rows.length ? rows[rows.length - 1] : null;
    const base = {
      referenceType: ref.referenceType,
      referenceName: ref.referenceName,
      history: rows,
    };

    if (!head) {
      // Not a document type with a rate (or gone): by its ledger rows, as
      // the books' own figures only on VND books.
      if (books === 'VND') {
        const net = await ledgerNet(fyo, ref);
        documents.set(key, {
          ...base,
          currency: books,
          basis: 'asEntered',
          rate: '1',
          source: null,
          ...split(net),
        });
      } else missing.push({ ...ref, date: '', currency: books, amount: '0' });
      continue;
    }

    const asEntered = head.currency === 'VND' || books === 'VND';
    if (asEntered) {
      if (isInvoice(ref.referenceType) && books !== 'VND') {
        const net = await invoiceByAccount(fyo, ref, '1', head.exchangeRate);
        documents.set(key, {
          ...base,
          currency: 'VND',
          basis: 'asEntered',
          rate: '1',
          source: null,
          ...split(net),
        });
      } else {
        const net = await ledgerNet(fyo, ref);
        documents.set(key, {
          ...base,
          currency: 'VND',
          basis: 'asEntered',
          rate: '1',
          source: null,
          ...split(net),
        });
      }
      continue;
    }

    if (ref.referenceType === ModelNameEnum.JournalEntry) {
      const je = await journalByAccount(fyo, ref, latest?.rate ?? null);
      if (je) {
        documents.set(key, {
          ...base,
          currency: head.currency,
          basis: je.basis,
          rate: je.rate,
          source: je.basis === 'recorded' ? latest?.source ?? null : null,
          byAccount: strings(je.byAccount),
          exchange: strings(je.exchange),
          ...(je.given ? { given: true as const } : {}),
        });
        continue;
      }
    } else if (latest) {
      const net = isInvoice(ref.referenceType)
        ? await invoiceByAccount(fyo, ref, latest.rate, head.exchangeRate)
        : Object.fromEntries(
            Object.entries(await ledgerNet(fyo, ref)).map(([a, m]) => [
              a,
              toVnd(fyo, m, latest.rate),
            ])
          );
      documents.set(key, {
        ...base,
        currency: head.currency,
        basis: 'recorded',
        rate: latest.rate,
        source: latest.source,
        ...split(net),
      });
      continue;
    }

    missing.push({
      ...ref,
      date: head.date,
      currency: head.currency,
      amount: await documentAmount(fyo, ref),
    });
  }
  return { documents, missing };

  function split(net: Record<string, Money>) {
    const byAccount: Record<string, Money> = {};
    const exchange: Record<string, Money> = {};
    for (const [a, m] of Object.entries(net))
      (exchangeAcc.has(a) ? exchange : byAccount)[a] = m;
    return { byAccount: strings(byAccount), exchange: strings(exchange) };
  }
}

/** An invoice's grand total in its currency; otherwise its debits. */
export async function documentAmount(fyo: Fyo, ref: DocRef): Promise<string> {
  if (isInvoice(ref.referenceType)) {
    const rows = (await fyo.db.getAllRaw(ref.referenceType, {
      fields: ['grandTotal'],
      filters: { name: ref.referenceName },
    })) as { grandTotal: unknown }[];
    return fyo.pesa(text(rows[0]?.grandTotal) || 0).round(2);
  }
  const net = await ledgerNet(fyo, ref);
  return Object.values(net)
    .filter((m) => m.isPositive())
    .reduce((a, b) => a.add(b), fyo.pesa(0))
    .round(2);
}
