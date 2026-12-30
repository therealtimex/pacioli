/**
 * Issue 237 round 1: the duplicate rules (research/advisory/04-spec-controls.md
 * §4.4, §4.5; the lead's PLAN-237 OK, P1–P3). Read-only: a finding names
 * documents, it never changes, holds or blocks one. Nothing here is stored;
 * the same books always give the same findings.
 *
 * DUPLICATE_BILL, over purchase invoices that are not returns, posted or
 * draft (cancelled ones are read for resolution):
 * - exact: two or more bills share a supplier's own document key, any of
 *   - Vietnam's e-invoice key: the once-only check's own (#242's
 *     vatInvoiceKey: the seller's tax code + the series without its
 *     template digit + the number without leading zeros);
 *   - Singapore's Peppol document (supplierDocumentUuid, any letter case);
 *   - the supplier's bill number (#238's supplierBillKey: tax id, else the
 *     party, + the number as compared), for a bill with no e-invoice key.
 *   Bills sharing a key are joined transitively.
 * - likely, for bills in no exact group, and for the one live bill of a
 *   resolved one: the same supplier (party, or two
 *   parties with the same tax id), the same currency and grand total in it,
 *   seller's dates at most 7 days apart, and not when both name purchase
 *   receipts (or orders) and those differ. Joined transitively.
 * A group is resolved when at most one of its bills is still live (not
 * cancelled, not fully returned by posted debit notes).
 *
 * DUPLICATE_PAYMENT, over posted payments of money out to a supplier (Cr a
 * cash or bank account, Dr a payable: by the accounts, since a paymentType
 * stored before issue 271 followed the party's role, and a supplier's refund
 * was "Pay" too): the same party and
 * amount, dates at most 3 days apart, and at least one leaving part of its
 * amount unallocated. Joined transitively. Resolved when one is cancelled,
 * or when the party's amount on account at the read's end date is 0.
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { supplierBillKey } from '../billNumber';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { areParts, restOf, vatInvoiceKey } from '../imports/vatInvoices';
import { partyStatement } from '../tools/partyStatement';
import {
  BILL_SETTINGS,
  DUPLICATE_BILL,
  DUPLICATE_PAYMENT,
  PAYMENT_SETTINGS,
} from './rules';

export { DUPLICATE_BILL, DUPLICATE_PAYMENT };

export type KeyKind = 'einvoice' | 'peppol' | 'billNumber';
export type Strength = 'exact' | 'likely';
/** dismissed: the latest answer on its fingerprint is a dismissal (round 3). */
export type FindingStatus = 'open' | 'dismissed' | 'resolved';

export interface SubjectDoc {
  schemaName: string;
  name: string;
  party: string;
  date: string;
  currency: string;
  /** Grand total (a bill) or amount (a payment), in `currency`. */
  amount: string;
  /** draft, posted, cancelled, or returned (a bill fully returned). */
  state: 'draft' | 'posted' | 'cancelled' | 'returned';
  /** A payment's part not allocated to a bill. */
  unallocated?: string;
}

export interface DocRef {
  schemaName: string;
  name: string;
}

export interface Finding {
  /** A rule code: the duplicate rules here, the others in journal.ts and prices.ts. */
  rule: string;
  /** For journal entries: the characteristics found (§4.6). */
  markers?: string[];
  strength?: Strength;
  fingerprint: string;
  status: FindingStatus;
  subject: SubjectDoc[];
  facts: Record<string, unknown>;
  /** The parties named, when the group spans more than one record. */
  suppliers?: string[];
  /** What resolved it (a resolved finding only). */
  resolvedBy?: DocRef[];
}

export interface CannotCheck {
  reason: string;
  count: number;
}

interface Bill {
  name: string;
  party: string;
  taxId: string;
  date: string;
  sellerDate: string;
  currency: string;
  total: Units;
  submitted: boolean;
  cancelled: boolean;
  keys: { kind: KeyKind; key: string }[];
  receipts: Set<string>;
  /** The receipt it was made from. */
  backReference: string | null;
  order: string;
  returned: Units;
  returnedBy: string[];
  /** Why it can't take part in an exact match (no key), or null. */
  cannot: string | null;
}

interface Pay {
  name: string;
  party: string;
  date: string;
  amount: Units;
  allocated: Units;
  cancelled: boolean;
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const units = (v: unknown) => parseUnits(v) ?? ZERO;

/** Adds to the key's list in place: a copy each time grows with its square. */
export function addTo<K, T>(lists: Map<K, T[]>, key: K, value: T) {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
}

const abs = (u: Units) => (u < ZERO ? -u : u);
const taxOf = (v: unknown) => str(v).replace(/\s+/g, '').toUpperCase();

/** Days from a to b, both calendar days (YYYY-MM-DD). */
export function dayGap(a: string, b: string): number {
  const t = (d: string) =>
    Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round(Math.abs(t(b) - t(a)) / 86_400_000);
}

const day = (v: unknown) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return str(v).slice(0, 10);
};

function has(fyo: Fyo, schemaName: string, fieldname: string): boolean {
  return !!fyo.schemaMap[schemaName]?.fields.some(
    (f) => f.fieldname === fieldname
  );
}

/** A stable identity: the rule, the documents (sorted) and its key facts. */
export function fingerprintOf(
  rule: string,
  names: string[],
  facts: unknown
): string {
  const body = JSON.stringify([rule, [...names].sort(), facts]);
  return createHash('sha256').update(body).digest('hex').slice(0, 32);
}

/** Union-find over indexes. */
function groupsOf(n: number, joins: [number, number][]): number[][] {
  const up = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i])));
  for (const [a, b] of joins) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) up[Math.max(ra, rb)] = Math.min(ra, rb);
  }
  const by = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    addTo(by, r, i);
  }
  return [...by.values()].filter((g) => g.length > 1);
}

// ---------------------------------------------------------------- bills

/**
 * The bills to compare. With `parties`, only those parties' bills (a
 * document's own check: every match needs the same party or tax id), and
 * with `uuid` also any bill with that Peppol document.
 */
async function loadBills(
  fyo: Fyo,
  only?: { parties: string[]; uuid: string }
): Promise<Bill[]> {
  const S = ModelNameEnum.PurchaseInvoice;
  const vn = has(fyo, S, 'invoiceSeries') && has(fyo, S, 'invoiceNumber');
  const peppol = has(fyo, S, 'supplierDocumentUuid');
  const sellerDate = has(fyo, S, 'invoiceDate');
  const fields = [
    'name',
    'party',
    'date',
    'currency',
    'grandTotal',
    'submitted',
    'cancelled',
    'returnAgainst',
    'backReference',
    'order',
    'supplierReference',
    ...(vn ? ['invoiceSeries', 'invoiceNumber'] : []),
    ...(peppol ? ['supplierDocumentUuid'] : []),
    ...(sellerDate ? ['invoiceDate'] : []),
  ];
  const read = async (filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(S, {
      fields,
      filters: filters as never,
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[];
  let rows: Record<string, unknown>[];
  if (only) {
    rows = only.parties.length
      ? await read({ party: ['in', only.parties] })
      : [];
    if (peppol && only.uuid) {
      const seen = new Set(rows.map((r) => str(r.name)));
      for (const r of await read({}))
        if (
          !seen.has(str(r.name)) &&
          str(r.supplierDocumentUuid).toLowerCase() === only.uuid.toLowerCase()
        )
          rows.push(r);
    }
  } else rows = await read({});

  const originals = rows.filter((r) => !str(r.returnAgainst));
  const names = originals.map((r) => str(r.name));
  const partyNames = [...new Set(originals.map((r) => str(r.party)))];
  const taxIds = new Map<string, string>();
  if (partyNames.length && has(fyo, ModelNameEnum.Party, 'taxId'))
    for (const p of (await fyo.db.getAllRaw(ModelNameEnum.Party, {
      fields: ['name', 'taxId'],
      filters: { name: ['in', partyNames] } as never,
    })) as Record<string, unknown>[])
      taxIds.set(str(p.name), taxOf(p.taxId));

  // Receipts a bill names: its own backReference, or a receipt naming it.
  const receipts = new Map<string, Set<string>>();
  const addReceipt = (bill: string, receipt: string) => {
    if (!bill || !receipt) return;
    receipts.set(bill, (receipts.get(bill) ?? new Set()).add(receipt));
  };
  for (const r of originals) addReceipt(str(r.name), str(r.backReference));
  if (names.length)
    for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
      fields: ['name', 'backReference', 'cancelled'],
      filters: { backReference: ['in', names] } as never,
    })) as Record<string, unknown>[])
      if (!Number(r.cancelled)) addReceipt(str(r.backReference), str(r.name));

  // Posted debit notes against each bill.
  const returned = new Map<string, { total: Units; by: string[] }>();
  if (names.length)
    for (const r of (await fyo.db.getAllRaw(S, {
      fields: ['name', 'returnAgainst', 'grandTotal'],
      filters: {
        returnAgainst: ['in', names],
        submitted: true,
        cancelled: false,
      } as never,
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[]) {
      const k = str(r.returnAgainst);
      const was = returned.get(k) ?? { total: ZERO, by: [] };
      returned.set(k, {
        total: was.total + abs(units(r.grandTotal)),
        by: [...was.by, str(r.name)],
      });
    }

  return originals.map((r) => {
    const name = str(r.name);
    const party = str(r.party);
    const taxId = taxIds.get(party) ?? '';
    const keys: Bill['keys'] = [];
    const series = str(r.invoiceSeries);
    const number = str(r.invoiceNumber);
    if (vn && taxId && series.trim() && number.trim())
      keys.push({
        kind: 'einvoice',
        // The once-only check's own key (#242's vatInvoiceKey).
        key: `einvoice:${vatInvoiceKey(taxId, series, number.trim())}`,
      });
    const uuid = str(r.supplierDocumentUuid).trim().toLowerCase();
    if (uuid) keys.push({ kind: 'peppol', key: `peppol:${uuid}` });
    if (!keys.some((k) => k.kind === 'einvoice')) {
      const bill = supplierBillKey(party, taxId, str(r.supplierReference));
      if (bill) keys.push({ kind: 'billNumber', key: `bill:${bill}` });
    }
    // §4.10: why a bill can't take part in an exact match.
    const cannot = keys.length
      ? null
      : vn
      ? taxId
        ? 'noSeriesOrNumber'
        : 'noSupplierTaxCode'
      : 'noSupplierBillNumber';
    const ret = returned.get(name);
    return {
      name,
      party,
      taxId,
      date: day(r.date),
      sellerDate: day(r.invoiceDate) || day(r.date),
      currency: str(r.currency),
      total: abs(units(r.grandTotal)),
      submitted: !!Number(r.submitted),
      cancelled: !!Number(r.cancelled),
      keys,
      receipts: receipts.get(name) ?? new Set(),
      backReference: str(r.backReference) || null,
      order: str(r.order),
      returned: ret?.total ?? ZERO,
      returnedBy: ret?.by ?? [],
      cannot,
    };
  });
}

function billState(b: Bill): SubjectDoc['state'] {
  if (b.cancelled) return 'cancelled';
  if (b.submitted && b.total > ZERO && b.returned >= b.total) return 'returned';
  return b.submitted ? 'posted' : 'draft';
}

function billSubject(b: Bill): SubjectDoc {
  return {
    schemaName: ModelNameEnum.PurchaseInvoice,
    name: b.name,
    party: b.party,
    date: b.date,
    currency: b.currency,
    amount: formatUnits(b.total),
    state: billState(b),
  };
}

const differ = (a: Set<string>, b: Set<string>) =>
  a.size > 0 && b.size > 0 && ![...a].some((x) => b.has(x));

/** Two bills that are a likely match (§4.4). */
function likely(a: Bill, b: Bill): boolean {
  if (a.currency !== b.currency || a.total !== b.total) return false;
  if (!(a.party === b.party || (a.taxId && a.taxId === b.taxId))) return false;
  if (dayGap(a.sellerDate, b.sellerDate) > BILL_SETTINGS.likelyDays)
    return false;
  if (differ(a.receipts, b.receipts)) return false;
  if (
    differ(new Set(a.order ? [a.order] : []), new Set(b.order ? [b.order] : []))
  )
    return false;
  return true;
}

/**
 * Issue 465: the bills are one VAT invoice, all but one made from a goods
 * receipt of its own: maybe its parts, maybe entered twice. The books can't
 * tell, so it stays a finding, with what a person needs to tell: the sum, and
 * the items on both (`withBoth`). Not in the fingerprint.
 */
export interface MaybeParts {
  rest: string;
  together: string | null;
  currency: string;
  both: string[];
}
function maybeParts(live: Bill[], keys: string[]): MaybeParts | null {
  const rest = restOf(live);
  if (!rest || !keys.some((k) => k.startsWith('einvoice:'))) return null;
  const { currency } = rest;
  return {
    rest: rest.name,
    together: live.every((b) => b.currency === currency)
      ? formatUnits(live.reduce((a, b) => a + b.total, ZERO))
      : null,
    currency,
    both: [],
  };
}
async function withBoth(fyo: Fyo, findings: Finding[]): Promise<Finding[]> {
  for (const f of findings) {
    const its = f.facts.maybeParts as MaybeParts | undefined;
    if (!its) continue;
    const live = f.subject.filter(
      (s) => s.state === 'draft' || s.state === 'posted'
    );
    const rows = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
      fields: ['parent', 'item'],
      filters: { parent: ['in', live.map((s) => s.name)] } as never,
    })) as { parent: string; item: string }[];
    const received = new Set(
      rows.filter((r) => r.parent !== its.rest).map((r) => r.item)
    );
    its.both = [
      ...new Set(rows.filter((r) => r.parent === its.rest).map((r) => r.item)),
    ]
      .filter((item) => received.has(item))
      .sort();
  }
  return findings;
}

function billFinding(group: Bill[], strength: Strength): Finding {
  const names = group.map((b) => b.name).sort();
  const subject = [...group]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(billSubject);
  const parties = [...new Set(group.map((b) => b.party))].sort();
  let facts: Record<string, unknown>;
  if (strength === 'exact') {
    // The keys at least two of the group share.
    const count = new Map<string, { kind: KeyKind; n: number }>();
    for (const b of group)
      for (const k of b.keys)
        count.set(k.key, { kind: k.kind, n: (count.get(k.key)?.n ?? 0) + 1 });
    const shared = [...count.entries()]
      .filter(([, v]) => v.n > 1)
      .map(([key, v]) => ({ kind: v.kind, key }))
      .sort((a, b) => a.key.localeCompare(b.key));
    facts = {
      matchedBy: [...new Set(shared.map((k) => k.kind))].sort(),
      keys: shared.map((k) => k.key),
    };
  } else {
    const taxIds = [
      ...new Set(group.map((b) => b.taxId).filter(Boolean)),
    ].sort();
    facts = {
      supplier: taxIds.length
        ? { taxId: taxIds.join(',') }
        : { party: parties.join(',') },
      currency: group[0].currency,
      total: formatUnits(group[0].total),
      days: Math.max(
        ...group.flatMap((a) =>
          group.map((b) => dayGap(a.sellerDate, b.sellerDate))
        )
      ),
    };
  }
  const fpFacts =
    strength === 'exact'
      ? facts.keys
      : [facts.supplier, facts.currency, facts.total];
  const live = group.filter(
    (b) => !['cancelled', 'returned'].includes(billState(b))
  );
  const resolved = live.length <= 1;
  const parts =
    strength === 'exact' && !resolved
      ? maybeParts(live, facts.keys as string[])
      : null;
  if (parts) facts.maybeParts = parts;
  return {
    rule: DUPLICATE_BILL,
    strength,
    fingerprint: fingerprintOf(`${DUPLICATE_BILL}/${strength}`, names, fpFacts),
    status: resolved ? 'resolved' : 'open',
    subject,
    facts,
    ...(parties.length > 1 ? { suppliers: parties } : {}),
    ...(resolved
      ? {
          resolvedBy: group
            .filter((b) => !live.includes(b))
            .flatMap((b): DocRef[] =>
              b.cancelled
                ? [{ schemaName: ModelNameEnum.PurchaseInvoice, name: b.name }]
                : b.returnedBy.map((n) => ({
                    schemaName: ModelNameEnum.PurchaseInvoice,
                    name: n,
                  }))
            ),
        }
      : {}),
  };
}

/** Every duplicate-bill group among `bills`: exact first, then likely. */
function billFindings(bills: Bill[]): Finding[] {
  const byKey = new Map<string, number[]>();
  bills.forEach((b, i) => b.keys.forEach((k) => addTo(byKey, k.key, i)));
  const isLive = (i: number) =>
    !['cancelled', 'returned'].includes(billState(bills[i]));
  const exactJoins: [number, number][] = [];
  for (const [key, all] of byKey) {
    // Issue 340: the parts of one invoice repeat nothing: the first stands
    // for them all.
    const live = all.filter(isLive);
    const parts =
      key.startsWith('einvoice:') && areParts(live.map((i) => bills[i]));
    const idx = parts ? all.filter((i) => !live.slice(1).includes(i)) : all;
    for (let j = 1; j < idx.length; j++) exactJoins.push([idx[0], idx[j]]);
  }
  const exact = groupsOf(bills.length, exactJoins);
  // A settled group's one live bill is compared like any other: it can still
  // repeat a bill without the key, such as one made from a goods receipt.
  const inExact = new Set(
    exact.flatMap((g) =>
      g.filter(isLive).length > 1 ? g : g.filter((i) => !isLive(i))
    )
  );

  // Likely: only bills with the same currency and total can match.
  const bucket = new Map<string, number[]>();
  bills.forEach((b, i) => {
    if (inExact.has(i)) return;
    const k = `${b.currency}\u0000${b.total}`;
    addTo(bucket, k, i);
  });
  const likelyJoins: [number, number][] = [];
  for (const idx of bucket.values())
    for (let x = 0; x < idx.length; x++)
      for (let y = x + 1; y < idx.length; y++)
        if (likely(bills[idx[x]], bills[idx[y]]))
          likelyJoins.push([idx[x], idx[y]]);
  const likelyGroups = groupsOf(bills.length, likelyJoins);

  const order = (f: Finding) => f.subject[0].name;
  return [
    ...exact
      .map((g) =>
        billFinding(
          g.map((i) => bills[i]),
          'exact'
        )
      )
      .sort((a, b) => order(a).localeCompare(order(b))),
    ...likelyGroups
      .map((g) =>
        billFinding(
          g.map((i) => bills[i]),
          'likely'
        )
      )
      .sort((a, b) => order(a).localeCompare(order(b))),
  ];
}

// ------------------------------------------------------------- payments

/** Each account's type, to tell a payment's direction by its accounts. */
async function accountTypes(fyo: Fyo): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const a of (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType'],
  })) as Record<string, unknown>[])
    out.set(str(a.name), str(a.accountType));
  return out;
}
const CASH = new Set(['Cash', 'Bank']);

/**
 * Which way a payment moves money with a supplier: out (Cr cash or bank, Dr
 * a payable) or back (Dr cash or bank, Cr a payable); null otherwise.
 */
function directionOf(
  types: Map<string, string>,
  r: Record<string, unknown>
): 'out' | 'back' | null {
  const from = types.get(str(r.account)) ?? '';
  const to = types.get(str(r.paymentAccount)) ?? '';
  if (CASH.has(from) && to === 'Payable') return 'out';
  if (from === 'Payable' && CASH.has(to)) return 'back';
  return null;
}

async function loadPayments(fyo: Fyo, party?: string): Promise<Pay[]> {
  const types = await accountTypes(fyo);
  let rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: [
        'name',
        'party',
        'date',
        'amount',
        'roundOff',
        'cancelled',
        'account',
        'paymentAccount',
      ],
      filters: {
        submitted: true,
        ...(party ? { party } : {}),
      } as never,
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[]
  ).filter((r) => directionOf(types, r) === 'out');
  // Only parties that have a supplier's (payable) statement: money paid out
  // to a Customer on the payable account (a bank line's refund) is no
  // supplier payment, and its statement is receivable (#237 r1 S2-1).
  const parties = [...new Set(rows.map((r) => str(r.party)))];
  const supplier = new Set<string>();
  if (parties.length)
    for (const p of (await fyo.db.getAllRaw(ModelNameEnum.Party, {
      fields: ['name', 'role'],
      filters: { name: ['in', parties] } as never,
    })) as Record<string, unknown>[])
      if (str(p.role) === 'Supplier' || str(p.role) === 'Both')
        supplier.add(str(p.name));
  rows = rows.filter((r) => supplier.has(str(r.party)));
  const names = rows.map((r) => str(r.name));
  const allocated = new Map<string, Units>();
  if (names.length)
    for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
      fields: ['parent', 'amount'],
      filters: { parent: ['in', names] } as never,
    })) as Record<string, unknown>[])
      allocated.set(
        str(r.parent),
        (allocated.get(str(r.parent)) ?? ZERO) + units(r.amount)
      );
  return rows.map((r) => ({
    name: str(r.name),
    party: str(r.party),
    date: day(r.date),
    amount: units(r.amount),
    // Issue 420: a rounding difference isn't on account either.
    allocated: (allocated.get(str(r.name)) ?? ZERO) + units(r.roundOff),
    cancelled: !!Number(r.cancelled),
  }));
}

const unallocatedOf = (p: Pay) =>
  p.amount > p.allocated ? p.amount - p.allocated : ZERO;

/** The documents that took the party's money on account back to 0. */
async function settledBy(
  fyo: Fyo,
  party: string,
  from: string,
  to: string
): Promise<DocRef[]> {
  const out: DocRef[] = [];
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent'],
    filters: { party } as never,
  })) as Record<string, unknown>[];
  const parents = [...new Set(lines.map((l) => str(l.parent)))];
  if (parents.length)
    for (const je of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name', 'date'],
      filters: {
        name: ['in', parents],
        submitted: true,
        cancelled: false,
        date: ['>=', from],
      } as never,
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[])
      if (day(je.date) <= to)
        out.push({
          schemaName: ModelNameEnum.JournalEntry,
          name: str(je.name),
        });
  // Money back from the supplier (a refund), whatever its stored type.
  const types = await accountTypes(fyo);
  for (const p of (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name', 'date', 'account', 'paymentAccount'],
    filters: {
      party,
      submitted: true,
      cancelled: false,
      date: ['>=', from],
    } as never,
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[])
    if (day(p.date) <= to && directionOf(types, p) === 'back')
      out.push({ schemaName: ModelNameEnum.Payment, name: str(p.name) });
  return out;
}

async function paymentFindings(
  fyo: Fyo,
  pays: Pay[],
  asOf: string
): Promise<Finding[]> {
  const bucket = new Map<string, number[]>();
  pays.forEach((p, i) => {
    const k = `${p.party}\u0000${p.amount}`;
    addTo(bucket, k, i);
  });
  const joins: [number, number][] = [];
  for (const idx of bucket.values())
    for (let x = 0; x < idx.length; x++)
      for (let y = x + 1; y < idx.length; y++) {
        const a = pays[idx[x]];
        const b = pays[idx[y]];
        if (
          dayGap(a.date, b.date) <= PAYMENT_SETTINGS.days &&
          (unallocatedOf(a) > ZERO || unallocatedOf(b) > ZERO)
        )
          joins.push([idx[x], idx[y]]);
      }
  const currency = str(fyo.singles.SystemSettings?.currency);
  const out: Finding[] = [];
  for (const g of groupsOf(pays.length, joins)) {
    const group = g
      .map((i) => pays[i])
      .sort((a, b) => a.name.localeCompare(b.name));
    const party = group[0].party;
    const amount = formatUnits(group[0].amount);
    const cancelled = group.filter((p) => p.cancelled);
    let resolvedBy: DocRef[] | undefined;
    if (cancelled.length)
      resolvedBy = cancelled.map((p) => ({
        schemaName: ModelNameEnum.Payment,
        name: p.name,
      }));
    else {
      const later = group
        .map((p) => p.date)
        .sort()
        .at(-1)!;
      // Read as at a day before the later payment: not settled yet.
      const st =
        later <= asOf
          ? await partyStatement(fyo, {
              party,
              fromDate: later,
              toDate: asOf,
              side: 'payable',
            })
          : null;
      if (st?.ageing.onAccount.isZero())
        resolvedBy = await settledBy(fyo, party, later, asOf);
    }
    out.push({
      rule: DUPLICATE_PAYMENT,
      fingerprint: fingerprintOf(
        DUPLICATE_PAYMENT,
        group.map((p) => p.name),
        [party, amount]
      ),
      status: resolvedBy ? 'resolved' : 'open',
      subject: group.map((p) => ({
        schemaName: ModelNameEnum.Payment,
        name: p.name,
        party: p.party,
        date: p.date,
        currency,
        amount: formatUnits(p.amount),
        state: p.cancelled ? 'cancelled' : 'posted',
        unallocated: formatUnits(unallocatedOf(p)),
      })),
      facts: {
        party,
        amount,
        days: Math.max(
          ...group.flatMap((a) => group.map((b) => dayGap(a.date, b.date)))
        ),
      },
      ...(resolvedBy ? { resolvedBy } : {}),
    });
  }
  return out.sort((a, b) => a.subject[0].name.localeCompare(b.subject[0].name));
}

// ---------------------------------------------------------------- reads

export interface DuplicateRead {
  bills: {
    findings: Finding[];
    examined: number;
    drafts: number;
    cannotCheck: CannotCheck[];
  };
  payments: { findings: Finding[]; examined: number };
}

const inPeriod = (d: string, from: string, to: string) => d >= from && d <= to;

/**
 * A period's duplicate findings: groups with a member dated in
 * fromDate..toDate (both inclusive); payment resolution as at toDate. The
 * counts are of the period's own documents (not cancelled).
 */
export async function duplicatesForPeriod(
  fyo: Fyo,
  from: string,
  to: string
): Promise<DuplicateRead> {
  const bills = await loadBills(fyo);
  const inside = (f: Finding) =>
    f.subject.some((s) => inPeriod(s.date, from, to));
  const periodBills = bills.filter(
    (b) => !b.cancelled && inPeriod(b.date, from, to)
  );
  const cannot = new Map<string, number>();
  for (const b of periodBills)
    if (b.cannot) cannot.set(b.cannot, (cannot.get(b.cannot) ?? 0) + 1);
  const pays = await loadPayments(fyo);
  return {
    bills: {
      findings: await withBoth(fyo, billFindings(bills).filter(inside)),
      examined: periodBills.length,
      drafts: periodBills.filter((b) => !b.submitted).length,
      cannotCheck: [...cannot.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([reason, count]) => ({ reason, count })),
    },
    payments: {
      findings: (await paymentFindings(fyo, pays, to)).filter(inside),
      examined: pays.filter((p) => !p.cancelled && inPeriod(p.date, from, to))
        .length,
    },
  };
}

/**
 * The open duplicate findings whose subject includes one document, with no
 * period (a draft tool's answer, an approval view). A purchase invoice is
 * compared with its supplier's bills (the same party, or any party with the
 * same tax id) and any bill with its Peppol document; a payment with its
 * party's payments, as at today.
 */
export async function openDuplicatesFor(
  fyo: Fyo,
  schemaName: string,
  name: string,
  today: string
): Promise<Finding[]> {
  if (schemaName === ModelNameEnum.PurchaseInvoice) {
    const S = ModelNameEnum.PurchaseInvoice;
    const own = (await fyo.db.getAllRaw(S, {
      fields: [
        'name',
        'party',
        'returnAgainst',
        ...(has(fyo, S, 'supplierDocumentUuid')
          ? ['supplierDocumentUuid']
          : []),
      ],
      filters: { name } as never,
    })) as Record<string, unknown>[];
    const row = own[0];
    if (!row || str(row.returnAgainst)) return [];
    const party = str(row.party);
    const parties = new Set([party]);
    if (has(fyo, ModelNameEnum.Party, 'taxId')) {
      const p = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
        fields: ['taxId'],
        filters: { name: party } as never,
      })) as Record<string, unknown>[];
      const tax = taxOf(p[0]?.taxId);
      if (tax)
        for (const q of (await fyo.db.getAllRaw(ModelNameEnum.Party, {
          fields: ['name', 'taxId'],
        })) as Record<string, unknown>[])
          if (taxOf(q.taxId) === tax) parties.add(str(q.name));
    }
    const bills = await loadBills(fyo, {
      parties: [...parties],
      uuid: str(row.supplierDocumentUuid).trim(),
    });
    return withBoth(
      fyo,
      billFindings(bills).filter(
        (f) => f.status === 'open' && f.subject.some((s) => s.name === name)
      )
    );
  }
  if (schemaName === ModelNameEnum.Payment) {
    const own = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: ['party', 'submitted', 'account', 'paymentAccount'],
      filters: { name } as never,
    })) as Record<string, unknown>[];
    if (
      !own[0] ||
      !Number(own[0].submitted) ||
      directionOf(await accountTypes(fyo), own[0]) !== 'out'
    )
      return [];
    const pays = await loadPayments(fyo, str(own[0].party));
    return (await paymentFindings(fyo, pays, today)).filter(
      (f) => f.status === 'open' && f.subject.some((s) => s.name === name)
    );
  }
  return [];
}
