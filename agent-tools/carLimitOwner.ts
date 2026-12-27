/**
 * Issue 381: the owner answers the VAT return's question about a car over the
 * limit, on the return's page: POST /api/approvals/settings `vatCarLimit`, a
 * Human only (the route refuses a Delegate), one approver action and one
 * FctReturnChoice row in one transaction. No agent tool gives, changes or
 * takes back an answer. It posts nothing, and the approval gate doesn't read
 * it.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { FCT_RETURN_CHOICE } from 'models/regionalModels/vn/fctReturnChoices';
import { savedFiling, stretchAt } from 'models/taxFilingChoices';
import {
  CarAnswer,
  CAR_ANSWERS,
  CAR_LIMIT,
  countsIn,
  noteGivesBack,
} from './carLimit';
import {
  AnsweredCar,
  basisOf,
  CarLimitAnswer,
  carLimitAnswers,
  CAR_LIMIT_CHOICE,
  CarLimitValue,
  CountedIn,
  laterNotes,
} from './carLimitAnswers';
import { answerHolds, overOf, PeriodCars, Span } from './carLimitReturn';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { s } from './spec';
import { AgentCallStore } from './store';
import { vatPeriod } from './tools/taxPeriod';
import { getVatReturnTool } from './tools/vatReturn';
import {
  filedLine,
  FiledReturn,
  filedReturns,
  lineOr0,
} from './vat/filedReturns';
import type { AssetBill } from './vatCarBills';

export const SET_CAR_LIMIT_ACTION = 'set_vat_car_limit';
const KEY = 'vatCarLimit';
const NOTHING = 'Nothing was saved.';
const amount = () => s.string({ min: 1, max: 40 });

export const vatCarLimitInput = s.object({
  bill: s.string({ min: 1, max: 140 }),
  /** The return the question is on: YYYY-MM or YYYY-Qn. */
  period: s.string({ min: 7, max: 7 }),
  /** Null: the answer is taken back. */
  cars: s.optional(
    s.nullable(
      s.array(
        s.object({
          line: s.string({ min: 1, max: 140 }),
          price: amount(),
          left: s.optional(s.nullable(amount())),
          answer: s.enum(CAR_ANSWERS),
        }),
        { min: 1, max: 100 }
      )
    )
  ),
  /**
   * Once the period has ended: null, its return isn't filed; or its [41] and
   * the refund asked for in [42], as filed.
   */
  filed: s.optional(
    s.nullable(s.object({ credit: amount(), refund: amount() }))
  ),
  /**
   * Of an answer that is changed or taken back once the period has ended: what
   * it took off [25] is off it in a return that is filed, the supplementary one
   * included.
   */
  declared: s.optional(s.boolean()),
  /**
   * The same for what it left for [37] of a return whose period has ended: the
   * filed return that has it; null: none has.
   */
  in37: s.optional(s.nullable(s.string({ min: 7, max: 7 }))),
  /**
   * What the accountant decided about the amount that was left open: how much
   * belongs in the bill's own return and how much in [37] of a later one.
   */
  split: s.optional(
    s.object({
      here: amount(),
      later: amount(),
      laterPeriod: s.optional(s.nullable(s.string({ min: 7, max: 7 }))),
    })
  ),
  /**
   * After a debit note in a later period (`period`, its return): what is left
   * of each car's price before VAT, in the order of the answer's cars.
   */
  afterNote: s.optional(
    s.object({ left: s.array(amount(), { min: 1, max: 100 }) })
  ),
  /** The return whose [37] has the amount; null: it isn't in one after all. */
  enteredIn: s.optional(s.nullable(s.string({ min: 7, max: 7 }))),
});

export interface CarLimitInput {
  bill: string;
  period: string;
  cars?:
    | { line: string; price: string; left?: string | null; answer: CarAnswer }[]
    | null;
  filed?: { credit: string; refund: string } | null;
  declared?: boolean;
  in37?: string | null;
  split?: { here: string; later: string; laterPeriod?: string | null };
  afterNote?: { left: string[] };
  enteredIn?: string | null;
}

/** The cars on a period's return, as it reads them. */
async function carsOn(fyo: Fyo, period: string): Promise<PeriodCars> {
  let cars: PeriodCars = { documents: [], rateOf: () => null };
  await getVatReturnTool.run(
    { fyo, store: new AgentCallStore(fyo) },
    { period },
    (seen) => {
      cars = seen;
    }
  );
  return cars;
}

const positive = (field: string, v: string, zero = false): Units => {
  const x = parseUnits(v.trim());
  if (x === null || x < ZERO || (!zero && x === ZERO))
    throw fieldError(
      `${KEY}.${field}`,
      `"${v}" isn't an amount in đồng, such as 2000000000. ${NOTHING}`
    );
  return x;
};

function checkedCars(
  given: NonNullable<CarLimitInput['cars']>,
  own: AssetBill,
  documents: AssetBill[]
): AnsweredCar[] {
  const notes = documents.filter((d) => d.isReturn && d.bill === own.document);
  const cars = given.map((car, i): AnsweredCar => {
    const at = `cars[${i}].`;
    if (!own.lines.some((l) => l.line === car.line))
      throw fieldError(
        `${KEY}.${at}line`,
        `"${car.line}" isn't a line on a fixed asset of ${own.document}. Load the return again and answer for the lines it shows. ${NOTHING}`
      );
    const price = positive(`${at}price`, car.price);
    // Without the limit, its price makes no difference.
    const limited = car.answer === 'limited';
    if (
      limited &&
      notes.length &&
      (car.left === undefined || car.left === null)
    )
      throw fieldError(
        `${KEY}.${at}left`,
        `${notes.map((n) => n.document).join(', ')} lowers ${
          own.document
        }: give the car's price before VAT that is left after it, 0 when the car went back. ${NOTHING}`
      );
    if (!(limited && notes.length) && car.left)
      throw fieldError(
        `${KEY}.${at}left`,
        `Give what is left only for a car with the limit on a bill with a debit note in the same period: leave this out. ${NOTHING}`
      );
    const left =
      limited && notes.length ? positive(`${at}left`, car.left!, true) : null;
    if (left !== null && left > price)
      throw fieldError(
        `${KEY}.${at}left`,
        `What is left can't be more than the price on the bill, ${car.price}. ${NOTHING}`
      );
    return {
      line: car.line,
      price: formatUnits(price),
      left: left === null ? null : formatUnits(left),
      answer: car.answer,
    };
  });
  for (const line of own.lines) {
    const here = cars.filter((c) => c.line === line.line);
    const net = formatUnits(line.net);
    if (!here.length) {
      if (line.net <= CAR_LIMIT) continue;
      throw fieldError(
        `${KEY}.cars`,
        `${line.item} on ${own.document} costs ${net} before VAT and has no answer. If it isn't a passenger car with up to 9 seats, answer that. ${NOTHING}`
      );
    }
    if (here.length > Math.ceil(line.quantity))
      throw fieldError(
        `${KEY}.cars`,
        `${own.document} has ${line.quantity} of ${line.item}, not ${here.length}. ${NOTHING}`
      );
    if (here.reduce((n, c) => n + parseUnits(c.price)!, ZERO) > line.net)
      throw fieldError(
        `${KEY}.cars`,
        `${line.item} on ${own.document} costs ${net} before VAT, after every discount. The prices given are more: leave out the VAT. ${NOTHING}`
      );
  }
  const left = cars.reduce((n, c) => n + parseUnits(c.left ?? '0')!, ZERO);
  const net = notes.reduce((n, d) => n + d.net, own.net);
  if (notes.length && left > net)
    throw fieldError(
      `${KEY}.cars`,
      `After its debit notes ${formatUnits(net)} before VAT is left on ${
        own.document
      }. The prices left are more. ${NOTHING}`
    );
  return cars;
}

/** The return of the day the answer is given: the period it is found in. */
async function periodOf(
  fyo: Fyo,
  day: string,
  kind: 'month' | 'quarter'
): Promise<string> {
  const month = day.slice(0, 7);
  const at = stretchAt((await savedFiling(fyo)).stretches, month);
  return (at ? at.months === 1 : kind === 'month')
    ? month
    : `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`;
}

const vatEnd = (period: string) => vatPeriod(period).toDate;
const sumOf = (counts: CountedIn[]) =>
  counts.reduce((n, c) => n + parseUnits(c.amount)!, ZERO);

/** For [37] of a return that can be filed, and nobody said if it has it. */
export const unsaidIn37 = (counts: CountedIn[], today: string): CountedIn[] =>
  counts.filter(
    (c) => c.line === '37' && c.enteredIn === null && today > vatEnd(c.period)
  );

/** What a filed return has in [37], by the owner: marked before, or now. */
function in37Of(
  { bill, period, counts }: CarLimitValue,
  in37: string | null | undefined,
  today: string
): CountedIn[] {
  const unsaid = unsaidIn37(counts, today);
  if (in37 && unsaid.length) laterReturn('in37', in37, period, today);
  if (in37 && !unsaid.length)
    throw fieldError(
      `${KEY}.in37`,
      `Nothing for ${bill} can be in [37] of a filed return without its mark. ${NOTHING}`
    );
  if (unsaid.length && in37 === undefined)
    throw fieldError(
      `${KEY}.in37`,
      `${unsaid
        .map((c) => c.period)
        .join(
          ', '
        )} has ended: say in which filed return's [37] the ${formatUnits(
        sumOf(unsaid)
      )} for ${bill} is, or null if it is in none. ${NOTHING}`
    );
  return counts.flatMap((c) =>
    c.enteredIn !== null
      ? [c]
      : in37 && unsaid.includes(c)
      ? [{ ...c, enteredIn: in37 }]
      : []
  );
}

/**
 * What stays of the answer before, as filed returns have it: what is in [37]
 * of one, and what is off [25] if the owner says that it was filed so. Only
 * they know that: the answer can be older than the return.
 */
function keptOf(
  before: CarLimitValue,
  { cars, filed, declared, in37 }: CarLimitInput,
  today: string
): CountedIn[] {
  const entered = in37Of(before, in37, today);
  const off = before.counts.filter((c) => c.line === '25');
  const notFiled = !!cars && filed === null;
  if (declared && (!off.length || notFiled || today <= vatEnd(before.period)))
    throw fieldError(
      `${KEY}.declared`,
      `No filed return can have the answer about ${before.bill}. ${NOTHING}`
    );
  if (!off.length || notFiled || today <= vatEnd(before.period)) return entered;
  if (declared === undefined)
    throw fieldError(
      `${KEY}.declared`,
      `${before.period} has ended: say whether ${formatUnits(
        sumOf(off)
      )} is off [25] for ${before.bill} in a return that is filed, ${
        before.period
      }'s${off.some((c) => c.late) ? ' supplementary one' : ' own'}. ${NOTHING}`
    );
  return declared
    ? [
        ...off.map(({ period, line, amount }) => ({
          ...{ period, line, amount, enteredIn: null },
        })),
        ...entered,
      ]
    : entered;
}

/**
 * Issue 403: [41] and [42] of the bill's own return as the owner recorded it
 * filed. An answer that says otherwise is refused with both.
 */
function asRecorded(
  record: FiledReturn | undefined,
  given: CarLimitInput['filed']
): { credit: Units; refund: Units } | null {
  if (!record || filedLine(record.last, '40') === null) return null;
  const refund = lineOr0(record.last, '42');
  const credit = lineOr0(record.last, '43') + refund;
  if (
    given === undefined ||
    (given &&
      parseUnits(given.credit) === credit &&
      parseUnits(given.refund) === refund)
  )
    return { credit, refund };
  throw fieldError(
    `${KEY}.filed`,
    `The return for ${record.period} is recorded as filed on ${
      record.last.filedOn
    } with [41] ${formatUnits(credit)} and [42] ${formatUnits(refund)}, and ${
      given
        ? `the answer has [41] ${given.credit} and [42] ${given.refund}`
        : "the answer says that it isn't filed"
    }. Correct the record on the VAT return page if it is wrong, or answer again. ${NOTHING}`,
    'CONFLICT',
    { reason: 'FILED_RECORD_DIFFERS' }
  );
}

/** Less than what filed returns have: that isn't put right in them. */
function checkKept(
  over: Units,
  kept: CountedIn[],
  bill: string,
  found: string
) {
  const less = sumOf(kept) - over;
  if (less <= ZERO) return;
  throw fieldError(
    `${KEY}.cars`,
    `${formatUnits(
      sumOf(kept)
    )} of the VAT on ${bill} is taken off in a return that is filed (${kept
      .map((c) => c.enteredIn ?? c.period)
      .join(', ')}), and this would leave ${formatUnits(
      over
    )}. That isn't put right there: ask the accountant to declare the ${formatUnits(
      less
    )} in the return for ${found}, and leave this answer as it is. In each return from the next one on, take as [22] the [43] of the return for the period just before it, as first filed; the tax calendar shows ${formatUnits(
      less
    )} too much to pay, or too little credit. ${NOTHING}`
  );
}

/** Where the amount counts; what a filed return has already stays in it. */
function placedIn(
  over: Units,
  kept: CountedIn[],
  filed: { credit: Units; refund: Units } | null,
  bill: string,
  found: string
): Pick<CarLimitValue, 'counts' | 'open'> {
  const rest = over - sumOf(kept);
  if (rest === ZERO) return { counts: kept, open: null };
  const part = (line: '25' | '37', period: string): CountedIn => ({
    period,
    line,
    amount: formatUnits(rest),
    enteredIn: null,
    ...(filed && line === '25' ? { late: true as const } : {}),
  });
  const place = countsIn(rest, filed);
  return place === 'split'
    ? { counts: kept, open: formatUnits(rest) }
    : {
        counts: [
          ...kept,
          place === 'bill' ? part('25', bill) : part('37', found),
        ],
        open: null,
      };
}

/** A return in which the amount can be: after the bill's own, begun by now. */
function laterReturn(field: string, given: string, own: string, today: string) {
  const at = vatPeriod(given);
  if (at.fromDate <= vatPeriod(own).toDate || at.fromDate > today)
    throw fieldError(
      `${KEY}.${field}`,
      `${given} isn't a return after ${own} that has begun: only such a one can have the amount in [37]. ${NOTHING}`
    );
  return given;
}

/** The accountant's word on an amount left open, as the owner records it. */
function splitOf(
  before: CarLimitValue,
  split: NonNullable<CarLimitInput['split']>,
  today: string
): CarLimitValue {
  const here = positive('split.here', split.here, true);
  const later = positive('split.later', split.later, true);
  if (before.open === null)
    throw fieldError(
      `${KEY}.split`,
      `Nothing is open for ${before.bill}: Pacioli knows in which return its amount counts. ${NOTHING}`
    );
  if (here + later !== parseUnits(before.open))
    throw fieldError(
      `${KEY}.split`,
      `The two parts have to be ${before.open} together, not ${formatUnits(
        here + later
      )}. ${NOTHING}`
    );
  if (later > ZERO && !split.laterPeriod)
    throw fieldError(
      `${KEY}.split.laterPeriod`,
      `Say in which return's [37] the later part belongs. ${NOTHING}`
    );
  const counts = [...before.counts];
  const add = (line: '25' | '37', period: string, x: Units) => {
    if (x === ZERO) return;
    // It is open only when the bill's own return is filed.
    const late = line === '25' ? { late: true as const } : {};
    const at = counts.findIndex(
      (c) =>
        c.line === line &&
        c.period === period &&
        c.enteredIn === null &&
        c.late === late.late
    );
    const was = at < 0 ? ZERO : parseUnits(counts[at].amount)!;
    const part = {
      period,
      line,
      amount: formatUnits(was + x),
      enteredIn: null,
      ...late,
    };
    if (at < 0) counts.push(part);
    else counts[at] = part;
  };
  add('25', before.period, here);
  if (later > ZERO)
    add(
      '37',
      laterReturn(
        'split.laterPeriod',
        split.laterPeriod!,
        before.period,
        today
      ),
      later
    );
  return { ...before, counts, open: null };
}

/**
 * Marks what has no return yet; what is marked stays where it is. If all is
 * marked, another return, or none, is about the latest one.
 */
function enteredOf(
  before: CarLimitValue,
  enteredIn: string | null,
  today: string
): CarLimitValue {
  if (!before.counts.some((c) => c.line === '37'))
    throw fieldError(
      `${KEY}.enteredIn`,
      `Nothing of ${before.bill} belongs in [37]. ${NOTHING}`
    );
  if (enteredIn) laterReturn('enteredIn', enteredIn, before.period, today);
  const in37 = before.counts.filter((c) => c.line === '37');
  const end = (c: CountedIn) => (c.enteredIn ? vatEnd(c.enteredIn) : '');
  const latest = in37.map(end).sort().pop()!;
  const isMeant = (c: CountedIn) =>
    enteredIn && in37.some((x) => x.enteredIn === null)
      ? c.enteredIn === null
      : end(c) === latest;
  return {
    ...before,
    counts: before.counts.map((c) =>
      c.line === '37' && isMeant(c) ? { ...c, enteredIn } : c
    ),
  };
}

/** What the owner says is left of the cars after a later debit note. */
async function afterNoteOf(
  fyo: Fyo,
  old: CarLimitAnswer & { cars: AnsweredCar[] },
  period: string,
  given: string[]
): Promise<CarLimitValue> {
  const { bill } = old;
  const field = `${KEY}.afterNote.left`;
  const at = vatPeriod(period);
  const seen = new Map<string, PeriodCars>();
  const read = async (span: Span) => {
    const its = [old.period, period, ...old.after.map((x) => x.period)].find(
      (x) => vatPeriod(x).toDate === span.toDate
    )!;
    const cars = seen.get(its) ?? (await carsOn(fyo, its));
    seen.set(its, cars);
    return cars;
  };
  const now = await answerHolds(old, read);
  if (!now?.holds)
    throw fieldError(
      `${KEY}.bill`,
      `${bill} has changed since you answered about it: answer again on the return for ${old.period} first. ${NOTHING}`
    );
  const notes = laterNotes(bill, old.basis, (await read(at)).documents);
  if (!notes.length)
    throw fieldError(
      `${KEY}.period`,
      `There is no debit note for ${bill} in ${period}. ${NOTHING}`
    );
  const kept = now.after.filter(
    (x) => vatPeriod(x.period).toDate < at.fromDate
  );
  const last = kept[kept.length - 1];
  const was = old.cars.map((c, i) => last?.left[i] ?? c.left ?? c.price);
  if (given.length !== was.length)
    throw fieldError(
      field,
      `You answered about ${was.length} on ${bill}: give what is left of each. ${NOTHING}`
    );
  let lower = ZERO;
  const left = given.map((v, i) => {
    const x = positive(`afterNote.left[${i}]`, v, true);
    const before = parseUnits(was[i])!;
    if (x > before)
      throw fieldError(
        `${KEY}.afterNote.left[${i}]`,
        `What is left can't be more than before the debit note, ${was[i]}. ${NOTHING}`
      );
    lower += before - x;
    return formatUnits(x);
  });
  const net = notes.reduce((n, d) => n + parseUnits(d.net)!, ZERO);
  if (lower > net)
    throw fieldError(
      field,
      `${notes.map((d) => d.note).join(', ')} takes ${formatUnits(
        net
      )} before VAT off ${bill}, and what you give as left is ${formatUnits(
        lower
      )} less than before. Leave out the VAT. ${NOTHING}`
    );
  const cars = old.cars.map((c, i) => ({ ...c, left: left[i] }));
  const over = overOf(cars, now.own)!;
  return {
    ...valueOf(old),
    after: [
      ...kept,
      {
        period,
        notes,
        left,
        amount: formatUnits(over),
        back: formatUnits(
          noteGivesBack(parseUnits((last ?? old).amount)!, over)
        ),
      },
    ],
  };
}

const valueOf = (a: CarLimitAnswer): CarLimitValue => ({
  bill: a.bill,
  period: a.period,
  cars: a.cars,
  basis: a.basis,
  amount: a.amount,
  counts: a.counts,
  open: a.open,
  filed: a.filed,
  after: a.after,
});

export async function setCarLimit(
  fyo: Fyo,
  input: CarLimitInput,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  },
  /** Asked again where it is written: a sign-in can have ended by then. */
  stillOwner: () => void = () => undefined
): Promise<{
  before: CarLimitValue | null;
  after: CarLimitValue;
  changed: boolean;
  actionId: string | null;
}> {
  if (
    fyo.singles.SystemSettings?.countryCode !== 'vn' ||
    !fyo.schemaMap[FCT_RETURN_CHOICE]
  )
    throw fieldError(
      KEY,
      `The limit on a car's VAT is for a company in Vietnam only. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION'
    );
  const bill = input.bill.trim();
  const p = vatPeriod(input.period);
  const old = (await carLimitAnswers(fyo)).get(bill);
  const before = old ? valueOf(old) : null;

  const asked = [
    input.cars,
    input.split,
    input.afterNote,
    input.enteredIn,
  ].filter((x) => x !== undefined).length;
  if (asked !== 1)
    throw fieldError(
      KEY,
      `Give one of cars, split, afterNote or enteredIn at a time. ${NOTHING}`
    );
  const today = await companyToday(fyo);
  let after: CarLimitValue;
  if (!input.cars) {
    if (!before)
      throw fieldError(
        `${KEY}.bill`,
        `There is no answer about ${bill} yet: say first which cars are on it. ${NOTHING}`
      );
    if (input.split) after = splitOf(before, input.split, today);
    else if (input.afterNote)
      after = await afterNoteOf(fyo, old!, input.period, input.afterNote.left);
    else if (input.enteredIn !== undefined)
      after = enteredOf(before, input.enteredIn, today);
    else {
      const entered = before.counts.find((c) => c.enteredIn);
      if (entered)
        throw fieldError(
          `${KEY}.cars`,
          `You said that ${
            entered.amount
          } of this is in the return for ${String(
            entered.enteredIn
          )}, so the answer can't be taken back. If it isn't there after all, say that first; if it is and was wrong, ask the accountant how to correct that return. ${NOTHING}`
        );
      checkKept(
        ZERO,
        keptOf(before, input, today),
        bill,
        await periodOf(fyo, today, vatPeriod(before.period).kind)
      );
      after = { ...before, cars: null };
    }
  } else {
    const { documents, rateOf } = await carsOn(fyo, input.period);
    const own = documents.find((d) => d.document === bill && !d.isReturn);
    if (!own)
      throw fieldError(
        `${KEY}.bill`,
        `${bill} isn't a posted bill with VAT deducted on a fixed asset in ${input.period}. Open the return for the bill's own month or quarter. ${NOTHING}`
      );
    if (own.owed)
      throw fieldError(
        `${KEY}.bill`,
        `The company owes tax itself on ${bill}, such as on an import. The price of a car that the company imported includes import duty and special consumption tax, which Pacioli doesn't count here: the accountant works out the VAT that can be deducted. ${NOTHING}`
      );
    const cars = checkedCars(input.cars, own, documents);
    const over = overOf(cars, own)!;
    const ended = today > p.toDate;
    const found = await periodOf(fyo, today, p.kind);
    const kept = before ? keptOf(before, input, today) : [];
    checkKept(over, kept, bill, found);
    const recorded = asRecorded(
      (await filedReturns(fyo)).all.find((x) => x.period === input.period),
      input.filed
    );
    if (over > sumOf(kept) && ended && input.filed === undefined && !recorded)
      throw fieldError(
        `${KEY}.filed`,
        `${input.period} has ended: say whether its return is filed. ${NOTHING}`
      );
    if (!ended && input.filed)
      throw fieldError(
        `${KEY}.filed`,
        `${input.period} hasn't ended, so its return can't be filed yet. ${NOTHING}`
      );
    const filed = recorded
      ? recorded
      : input.filed
      ? {
          credit: positive('filed.credit', input.filed.credit, true),
          refund: positive('filed.refund', input.filed.refund, true),
        }
      : null;
    if (filed && filed.refund > filed.credit)
      throw fieldError(
        `${KEY}.filed.refund`,
        `The refund asked for, [42], can't be more than the credit, [41]. ${NOTHING}`
      );
    after = {
      bill,
      period: input.period,
      cars,
      basis: basisOf(bill, documents, rateOf(bill)),
      amount: formatUnits(over),
      ...placedIn(over, kept, filed, input.period, found),
      filed: !!filed || !!input.declared,
      // The first answer again: what came after it is asked again too.
      after: [],
    };
  }
  if (JSON.stringify(before) === JSON.stringify(after))
    return { before, after, changed: false, actionId: null };

  const actionId = await withDbTransaction(fyo, async () => {
    stillOwner();
    const id = await recordApproverAction(fyo, {
      action: SET_CAR_LIMIT_ACTION,
      ...who,
      detail: {
        bill,
        period: input.period,
        filed: input.filed,
        declared: input.declared,
        in37: input.in37,
        before,
        after,
      },
    });
    await fyo.doc
      .getNewDoc(FCT_RETURN_CHOICE, {
        choice: CAR_LIMIT_CHOICE,
        year: p.toDate.slice(0, 4),
        value: JSON.stringify(after),
        approverId: who.approverId,
        reason: who.reason,
        actionId: id,
      })
      .sync();
    return id;
  });
  return { before, after, changed: true, actionId };
}
