/**
 * Issue 403: what a person signs when they approve customs papers (Vietnam).
 * They post nothing, so an approval of them is a `confirm`, as a budget's is.
 *
 * The VAT return, the lists and the calendar count such a record only while
 * the approval that it was approved with has this content. So it is worked out
 * again at each reading, also by later versions: **a version's function is
 * never changed.** New content is a new version, and the old ones stay.
 *
 * Amounts are digits only (the records refuse anything else), the goods are in
 * their own order, the slips by their numbers, and what is empty is left out:
 * the same papers give the same content.
 */
import type { Fyo } from 'fyo';
import { DateTime } from 'luxon';

type Raw = Record<string, unknown>;
export type PapersOf = 'CustomsDeclaration' | 'CustomsBooking' | 'CustomsSlip';

/** A declaration's records as they are stored; the later two may be missing. */
export interface PapersRead {
  schemaName: PapersOf;
  /** The record that is approved. */
  record: Raw;
  /** Its goods, with `idx`. */
  goods?: Raw[];
  /** Approved with it: the entry that booked it, and its slips. */
  booking?: Raw | null;
  slips?: Raw[];
  /** The declaration that a later booking or slip is for. */
  declaration?: Raw | null;
}

export interface SignedPapers extends Raw {
  v: 1;
  schemaName: PapersOf;
  name: string;
}
export const PAPERS_VERSION = 1;

const text = (v: unknown) => String(v ?? '').trim();
/** Local days: the form gives a Date, the file an ISO text. */
const dayOf = (v: unknown) =>
  v instanceof Date
    ? DateTime.fromJSDate(v).toISODate() ?? ''
    : text(v).slice(0, 10);
/** Without what is empty, so that a new optional field changes no old hash. */
const given = (of: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(of).filter(([, v]) => text(v) !== ''));

export const signedGoods = (l: Raw) =>
  given({
    goods: text(l.goods),
    customsValue: text(l.customsValue),
    duty: text(l.duty),
    otherTaxes: text(l.otherTaxes),
    vat: text(l.vat),
    bill: text(l.bill),
    billLine: text(l.billLine),
    billShare: text(l.billShare),
  });
export const signedSlip = (s: Raw) =>
  given({
    slipNo: text(s.slipNo),
    date: dayOf(s.date),
    vat: text(s.vat),
    duty: text(s.duty),
    otherTaxes: text(s.otherTaxes),
    paidBy: text(s.paidBy),
  });

function papersV1(p: PapersRead): SignedPapers {
  const { schemaName, record } = p;
  const head = { v: 1 as const, schemaName, name: text(record.name) };
  if (schemaName === 'CustomsDeclaration')
    return {
      ...head,
      declarationNo: text(record.declarationNo),
      date: dayOf(record.date),
      party: text(record.party),
      goods: [...(p.goods ?? [])]
        .sort((a, b) => Number(a.idx ?? 0) - Number(b.idx ?? 0))
        .map(signedGoods),
      ...(p.booking ? { entry: text(p.booking.entry) } : {}),
      slips: (p.slips ?? [])
        .map(signedSlip)
        .sort((a, b) => (String(a.slipNo) < String(b.slipNo) ? -1 : 1)),
    };
  const of = {
    declaration: text(record.declaration),
    declarationNo: text(p.declaration?.declarationNo),
  };
  return schemaName === 'CustomsBooking'
    ? { ...head, ...of, entry: text(record.entry) }
    : { ...head, ...of, slip: signedSlip(record) };
}

/** By version. Null: of a later Pacioli, which this one can't read. */
export function papersContent(
  p: PapersRead,
  version: unknown = PAPERS_VERSION
): SignedPapers | null {
  return version === 1 ? papersV1(p) : null;
}

/**
 * Whether what was signed has this record as it is now. Each record by itself:
 * a slip that is cancelled later takes neither its declaration nor the other
 * slips out.
 */
export function signedHas(
  signed: Raw | null | undefined,
  what: 'record' | 'booking' | 'slip',
  p: PapersRead
): boolean {
  if (signed?.v !== 1) return false;
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  if (what === 'booking')
    return !!p.booking && text(signed.entry) === text(p.booking.entry);
  if (what === 'slip')
    return (p.slips ?? []).every((s) =>
      ((signed.slips ?? []) as Raw[]).some((x) =>
        same(sorted(x), sorted(signedSlip(s)))
      )
    );
  const now = papersV1({ ...p, booking: null, slips: [] });
  const { entry: _entry, slips: _slips, ...own } = signed;
  if (p.schemaName !== 'CustomsDeclaration')
    return same(sorted(signed), sorted(now));
  const { slips: _none, ...record } = now;
  return same(sorted(own), sorted(record));
}
/** By key, at every depth: a stored content can have them in another order. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(
    Object.entries(v as Raw)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => [k, sorted(x)])
  );
}

/**
 * A record with the papers that belong to it: a draft's are drafts, those of
 * one that stands stand too.
 */
export async function papersRead(
  fyo: Fyo,
  schemaName: PapersOf,
  record: Raw
): Promise<PapersRead> {
  const read = (from: string, filters: Raw) =>
    fyo.db.getAllRaw(from, {
      fields: Object.keys(fyo.db.fieldMap[from]).filter((f) => f !== 'rows'),
      filters: filters as never,
    }) as Promise<Raw[]>;
  if (schemaName !== 'CustomsDeclaration') {
    const [declaration] = await read('CustomsDeclaration', {
      name: text(record.declaration),
    });
    return { schemaName, record, declaration: declaration ?? null };
  }
  const its = {
    declaration: text(record.name),
    submitted: !!record.submitted,
    cancelled: false,
  };
  const [goods, [booking], slips] = await Promise.all([
    read('CustomsDeclarationLine', { parent: text(record.name) }),
    read('CustomsBooking', its),
    read('CustomsSlip', its),
  ]);
  return { schemaName, record, goods, booking: booking ?? null, slips };
}
