/**
 * Issue 381: the owner's answers about a car over the limit, kept in
 * FctReturnChoice (`choice: carLimit`). Append-only: the latest row of a bill
 * is in force and holds all there is to know, earlier ones are the history.
 * Only the owner writes one; nothing here is posted or read by the approval
 * gate.
 */
import type { Fyo } from 'fyo';
import { FCT_RETURN_CHOICE } from 'models/regionalModels/vn/fctReturnChoices';
import { CarAnswer, CAR_ANSWERS, CountsIn } from './carLimit';
import { formatUnits } from './decimal';
import type { AssetBill } from './vatCarBills';

export const CAR_LIMIT_CHOICE = 'carLimit';

export interface AnsweredCar {
  /** The bill's row, by its own name. */
  line: string;
  /** Before VAT, in đồng. */
  price: string;
  /** What is left of it after a debit note that came before the answer. */
  left: string | null;
  answer: CarAnswer;
}

/** What an answer was given on: when it differs, the owner is asked again. */
export interface AnswerBasis {
  lines: { line: string; quantity: number; price: string; tax: string }[];
  /** The debit notes in the bill's own period, by name. */
  notes: string[];
  /** For a bill in another currency: its rate in đồng, and from where. */
  rate: { rate: string; source: string } | null;
}

export interface CarLimitValue {
  bill: string;
  /** Null: the owner took the answer back. */
  cars: AnsweredCar[] | null;
  basis: AnswerBasis;
  /** Over the limit, in đồng, as it was worked out for the answer. */
  amount: string;
  /** Set once, by the answer; a later look at the return doesn't move it. */
  countsIn: {
    place: CountsIn;
    /** The return with the amount: YYYY-MM or YYYY-Qn; null for `split`. */
    period: string | null;
  };
  /** The return whose [37] has the amount, once the owner said so. */
  dealtWith: string | null;
}

export interface CarLimitAnswer extends CarLimitValue {
  record: string;
  savedAt: string;
  approverId: string;
  actionId: string | null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v !== '';
const isPeriod = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-(\d{2}|Q[1-4])$/.test(v);

/** A stored value; null when it can't be read, so that it is asked again. */
export function parseCarLimit(stored: unknown): CarLimitValue | null {
  let v: unknown;
  try {
    v = JSON.parse(String(stored ?? ''));
  } catch {
    return null;
  }
  if (!isObject(v) || !isText(v.bill) || !isText(v.amount)) return null;
  const { cars, basis, countsIn, dealtWith } = v;
  const known = (c: unknown) =>
    isObject(c) &&
    isText(c.line) &&
    isText(c.price) &&
    (c.left === null || isText(c.left)) &&
    (CAR_ANSWERS as readonly unknown[]).includes(c.answer);
  if (cars !== null && !(Array.isArray(cars) && cars.every(known))) return null;
  if (
    !isObject(basis) ||
    !Array.isArray(basis.lines) ||
    !Array.isArray(basis.notes)
  )
    return null;
  if (
    !isObject(countsIn) ||
    !['bill', 'found', 'split'].includes(String(countsIn.place)) ||
    (countsIn.place === 'split'
      ? countsIn.period !== null
      : !isPeriod(countsIn.period)) ||
    (dealtWith !== null && !isPeriod(dealtWith))
  )
    return null;
  return v as unknown as CarLimitValue;
}

/** What the books say now of a bill, to compare with an answer's basis. */
export function basisOf(
  bill: string,
  /** The return's, for the bill's own period. */
  documents: AssetBill[],
  rate: AnswerBasis['rate']
): AnswerBasis {
  const own = documents.find((d) => d.document === bill && !d.isReturn);
  return {
    lines: (own?.lines ?? []).map(({ line, quantity, net, tax }) => ({
      line,
      quantity,
      price: formatUnits(net),
      tax,
    })),
    notes: documents
      .filter((d) => d.isReturn && d.bill === bill)
      .map((d) => d.document)
      .sort(),
    rate,
  };
}

/** The lines in any order; everything else as it is. */
export function sameBasis(a: AnswerBasis, b: AnswerBasis): boolean {
  const said = ({ lines, notes, rate }: AnswerBasis) =>
    JSON.stringify([
      lines
        .map((l) => [l.line, Number(l.quantity), l.price, l.tax])
        .sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1)),
      [...notes].sort(),
      rate ? [rate.rate, rate.source] : null,
    ]);
  return said(a) === said(b);
}

/** Every row there is, the oldest first. */
export async function carLimitHistory(fyo: Fyo): Promise<CarLimitAnswer[]> {
  if (!fyo.schemaMap[FCT_RETURN_CHOICE]) return [];
  const rows = (await fyo.db.getAllRaw(FCT_RETURN_CHOICE, {
    fields: ['name', 'value', 'approverId', 'actionId', 'created'],
    filters: { choice: CAR_LIMIT_CHOICE },
  })) as Record<string, unknown>[];
  const at = (r: Record<string, unknown>) =>
    r.created instanceof Date
      ? r.created.toISOString()
      : String(r.created ?? '');
  return (
    rows
      // `created` can tie; the autoincrement name breaks it.
      .sort(
        (a, b) => at(a).localeCompare(at(b)) || Number(a.name) - Number(b.name)
      )
      .flatMap((r) => {
        const value = parseCarLimit(r.value);
        return value
          ? [
              {
                ...value,
                record: String(r.name),
                savedAt: at(r),
                approverId: String(r.approverId ?? ''),
                actionId: r.actionId ? String(r.actionId) : null,
              },
            ]
          : [];
      })
  );
}

/** The answer in force for each bill; one taken back isn't there. */
export async function carLimitAnswers(
  fyo: Fyo
): Promise<Map<string, CarLimitAnswer & { cars: AnsweredCar[] }>> {
  const last = new Map<string, CarLimitAnswer>();
  for (const a of await carLimitHistory(fyo)) last.set(a.bill, a);
  const out = new Map<string, CarLimitAnswer & { cars: AnsweredCar[] }>();
  for (const [bill, a] of last)
    if (a.cars) out.set(bill, { ...a, cars: a.cars });
  return out;
}
