/**
 * Issue 438: Pacioli before v0.4.82 went on by payroll rules that had ended:
 * the base salary from before July 2026, and later the minimum wages of 2026
 * and the old work accident rate. It also took insurance by the payroll date.
 *
 * What it posted stays, and the tax returns need what was really withheld and
 * deducted. The books have that only for a month, but the older calculation
 * gives it for each person: where its total is the ledger's, it is what
 * happened. Tax (3335) and insurance (3383, 3384, 3385) are compared apart, as
 * the insurance may have been put right by hand. Read-only.
 */
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { storedOrganizationType } from 'models/organizationType';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import { Effective, vnPayrollAccountsFor } from 'regional/payroll/vnRules';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { AGENT_TOOL_CALL } from '../store';
import type { PayrollMonthView } from '../viewTypes';
import {
  calculateVnPayroll,
  PaidEarlier,
  PayrollInput,
  PayrollRow,
  PayrollRules,
  PayrollRun,
  VN_PAYROLL_RULES,
} from './vnPayroll';
import { paidIn, paidInOne, taxTogether } from './paidTogether';
import type { PitSourceRun } from './vndPosting';

const known = <T>(table: Effective<T>[]) => table.filter((r) => !r.since);

/** The rules as v0.4.81 and earlier have them. */
export const OLDER_RULES: PayrollRules = {
  ...VN_PAYROLL_RULES,
  baseSalary: known(VN_PAYROLL_RULES.baseSalary),
  regionalMinimumWage: known(VN_PAYROLL_RULES.regionalMinimumWage),
  insuranceRates: known(VN_PAYROLL_RULES.insuranceRates),
  isInsuranceByPayDate: true,
};

/** To the year's end every run that the older rules gave otherwise is told. */
const UPDATE_YEAR_END = '2026-12';

const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;
const vnd = (x: Units) => formatUnits(x, 0);

const taxOf = (run: PayrollRun) => u(run.totals.pit);
const deductedOf = (run: PayrollRun) =>
  u(run.totals.employeeBhxh) +
  u(run.totals.employeeBhyt) +
  u(run.totals.employeeBhtn);
const employerOf = (run: PayrollRun) =>
  u(run.totals.employerBhxh) +
  u(run.totals.employerBhyt) +
  u(run.totals.employerBhtn);
const insuranceOf = (run: PayrollRun) => deductedOf(run) + employerOf(run);
const sum = (xs: Units[]) => xs.reduce((a, x) => a + x, ZERO);

/** The run by the older rules, if they give any person another amount. */
export function olderRun(input: PayrollInput): PayrollRun | null {
  const [now, older] = [
    calculateVnPayroll(input),
    calculateVnPayroll(input, OLDER_RULES),
  ];
  if (!now.ok || !older.ok) return null;
  const amounts = (run: PayrollRun) =>
    JSON.stringify(run.rows.map((r) => r.amounts));
  return amounts(now.run) === amounts(older.run) ? null : older.run;
}

/** What the ledger or an entry has; null: nothing there to compare with. */
export interface InLedger {
  tax: Units | null;
  /** What can be this insurance: the likelier first. */
  insurance: Units[];
}

export interface MonthByOlderRules {
  month: string;
  /** Whose tax and insurance the figures take. */
  tax: 'older' | 'same' | 'now' | 'neither';
  insurance: 'older' | 'now';
  /** The ledger's insurance is the older one, or neither, or unknown. */
  ledgerInsurance: 'older' | 'now' | 'neither' | 'unknown';
  amounts: Record<
    'older' | 'now' | 'ledger',
    { tax: string | null; insuranceDeducted: string | null }
  >;
}

interface Pair {
  now: PitSourceRun;
  older: PayrollRun | null;
}

const isSamePay = ({ now, older }: Pair) =>
  !older ||
  now.run.rows.every(
    (r, i) =>
      r.employeeInsurance === older.rows[i].employeeInsurance &&
      r.amounts.pit === older.rows[i].amounts.pit
  );

/** New insurance, but the tax that was withheld on the older one. */
function withOlderTax(now: PayrollRun, older: PayrollRun): PayrollRun {
  const taxed = (
    a: PayrollRow['amounts'],
    pit: string,
    insurance: Units
  ): PayrollRow['amounts'] => ({
    ...a,
    pit,
    netPay: vnd(u(a.grossPay) - insurance - u(pit)),
  });
  return {
    ...now,
    rows: now.rows.map((r, i) => ({
      ...r,
      amounts: taxed(
        r.amounts,
        older.rows[i].amounts.pit,
        u(r.employeeInsurance)
      ),
    })),
    totals: taxed(now.totals, older.totals.pit, deductedOf(now)),
  };
}

/** One month's runs, or one run that names its entry, against the ledger. */
export function chooseRules(
  month: string,
  pairs: Pair[],
  ledger: InLedger
): { runs: PitSourceRun[]; told: MonthByOlderRules | null } {
  const now = pairs.map((p) => p.now);
  if (pairs.every(isSamePay)) return { runs: now, told: null };
  const newer = pairs.map((p) => p.now.run);
  const older = pairs.map((p) => p.older ?? p.now.run);
  const totals = (runs: PayrollRun[]) => ({
    tax: sum(runs.map(taxOf)),
    deducted: sum(runs.map(deductedOf)),
    insurance: sum(runs.map(insuranceOf)),
  });
  const [n, o] = [totals(newer), totals(older)];
  // No entry on 3335 is right where nobody owes tax.
  const has = ledger.tax ?? (n.tax === ZERO || o.tax === ZERO ? ZERO : null);
  const tax =
    has === null
      ? 'neither'
      : n.tax === o.tax
      ? has === n.tax
        ? 'same'
        : 'neither'
      : has === n.tax
      ? 'now'
      : has === o.tax
      ? 'older'
      : 'neither';
  const amounts = ledger.insurance.filter((x) => x !== ZERO);
  const fits = amounts.find((x) => x === o.insurance || x === n.insurance);
  const ledgerInsurance = !amounts.length
    ? 'unknown'
    : fits === undefined
    ? 'neither'
    : fits === n.insurance
    ? 'now'
    : 'older';
  // Not posted yet, or not by these rules at all: as it is calculated now.
  if (ledger.tax === null && !amounts.length) return { runs: now, told: null };
  const isOlder =
    (tax === 'older' &&
      (ledgerInsurance === 'older' || ledgerInsurance === 'unknown')) ||
    (tax === 'same' && ledgerInsurance === 'older');
  const told: MonthByOlderRules = {
    month,
    tax,
    insurance: isOlder ? 'older' : 'now',
    ledgerInsurance,
    amounts: {
      older: { tax: vnd(o.tax), insuranceDeducted: vnd(o.deducted) },
      now: { tax: vnd(n.tax), insuranceDeducted: vnd(n.deducted) },
      ledger: {
        tax: ledger.tax === null ? null : vnd(ledger.tax),
        insuranceDeducted: null,
      },
    },
  };
  const runs = isOlder
    ? pairs.map((p, i) => ({ ...p.now, run: older[i] }))
    : tax === 'older'
    ? pairs.map((p, i) => ({ ...p.now, run: withOlderTax(newer[i], older[i]) }))
    : now;
  const isAsNow =
    (tax === 'now' || tax === 'same') &&
    (ledgerInsurance === 'now' || ledgerInsurance === 'unknown');
  return { runs, told: isAsNow ? null : told };
}

const pairOf = (now: PitSourceRun, input: PayrollInput): Pair => ({
  now,
  older: olderRun(input),
});

/** The names of the accounts that the entries' insurance is on. */
async function insuranceAccounts(fyo: Fyo): Promise<Set<string>> {
  const codes = vnPayrollAccountsFor(await storedOrganizationType(fyo));
  const wanted = [codes.bhxh, codes.bhyt, codes.bhtn];
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup'],
  })) as { name: string; accountNumber?: string; isGroup?: unknown }[];
  return new Set(
    rows
      .filter(
        (a) =>
          !a.isGroup &&
          wanted.some((code) => (a.accountNumber ?? '').startsWith(code))
      )
      .map((a) => a.name)
  );
}

interface EntryOn {
  name: string;
  month: string;
  /** Drafted by a payroll call for that month. */
  isPayrollCall: boolean;
  /** It leaves something to pay on 3341, as a whole payroll entry does. */
  leavesPay: boolean;
  tax: Units;
  insurance: Units;
}

/** The posted entries on 3341 that withhold tax or insurance, by month. */
async function entriesOn(
  fyo: Fyo,
  months: Set<string>,
  pit: string,
  payable: string | undefined,
  periodOf: (fyo: Fyo, name: string) => Promise<string | null>
): Promise<EntryOn[]> {
  if (!payable) return [];
  const insurance = await insuranceAccounts(fyo);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit', 'referenceName', 'date'],
    filters: {
      referenceType: 'JournalEntry',
      reverted: false,
      account: ['in', [pit, payable, ...insurance]],
    },
  })) as Record<string, unknown>[];
  const byName = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const name = String(r.referenceName);
    byName.set(name, [...(byName.get(name) ?? []), r]);
  }
  const out: EntryOn[] = [];
  for (const [name, lines] of byName) {
    if (!lines.some((l) => l.account === payable)) continue;
    const on = (is: (account: string) => boolean) =>
      sum(
        lines
          .filter((l) => is(String(l.account)))
          .map((l) => u(l.credit) - u(l.debit))
      );
    const period = await periodOf(fyo, name);
    const day = new Date(lines[0].date as string | Date);
    const month = period ?? day.toISOString().slice(0, 7);
    if (!months.has(month)) continue;
    out.push({
      name,
      month,
      isPayrollCall: !!period,
      leavesPay: on((a) => a === payable) > ZERO,
      tax: on((a) => a === pit),
      insurance: on((a) => insurance.has(a)),
    });
  }
  return out;
}

const owed = (x: Units) => (x > ZERO ? x : ZERO);
function inLedger(entries: EntryOn[], month: string): InLedger {
  const its = entries.filter((e) => e.month === month);
  const calls = its.filter((e) => e.isPayrollCall);
  // Insurance made up later in an entry of its own isn't the month's payroll.
  const sets = [calls, its.filter((e) => e.leavesPay), its];
  return {
    tax: its.some((e) => e.tax > ZERO)
      ? sum(its.map((e) => owed(e.tax)))
      : null,
    insurance: sets.map((s) => sum(s.map((e) => owed(e.insurance)))),
  };
}

/**
 * The runs as they were posted, where the ledger proves it, else as they are
 * calculated now; and the months to say something about.
 */
export async function runsAsPosted(
  fyo: Fyo,
  runs: PitSourceRun[],
  inputs: PayrollInput[],
  o: {
    pit: string;
    payable: string;
    periodOf: (fyo: Fyo, name: string) => Promise<string | null>;
  }
): Promise<{ runs: PitSourceRun[]; told: MonthByOlderRules[] }> {
  const pairs = runs.map((r) => pairOf(r, inputs[r.index]));
  if (pairs.every(isSamePay)) return { runs, told: [] };
  const months = new Set(
    pairs.filter((p) => !isSamePay(p)).map((p) => p.now.run.period)
  );
  const [pit, payable] = [
    await getAccountByCode(fyo, o.pit),
    await getAccountByCode(fyo, o.payable),
  ];
  // Books in another currency have no amount in đồng to compare with.
  const isForeign = booksCurrency(fyo) !== 'VND';
  const entries =
    pit && !isForeign
      ? await entriesOn(fyo, months, pit.name, payable?.name, o.periodOf)
      : [];
  const chosen = new Map<number, PitSourceRun>();
  const told: MonthByOlderRules[] = [];
  for (const month of [...months].sort()) {
    const its = pairs.filter((p) => p.now.run.period === month);
    const names = its.map((p) => p.now.journalEntry?.trim());
    // Two runs of a month, one posted before the update and one after: each
    // against its own entry, where each names one.
    const isEach =
      its.length > 1 &&
      new Set(names).size === its.length &&
      names.every((n) =>
        entries.some((e) => e.name === n && e.month === month)
      );
    const groups = isEach
      ? its.map((p, i) => ({
          pairs: [p],
          ledger: inLedger(
            entries.filter((e) => e.name === names[i]),
            month
          ),
        }))
      : [{ pairs: its, ledger: inLedger(entries, month) }];
    for (const g of groups) {
      const answer = chooseRules(month, g.pairs, g.ledger);
      for (const r of answer.runs) chosen.set(r.index, r);
      if (answer.told) told.push(answer.told);
    }
    if (isForeign) told.push(notCompared(month, its));
  }
  return { runs: runs.map((r) => chosen.get(r.index) ?? r), told };
}

function notCompared(month: string, pairs: Pair[]): MonthByOlderRules {
  const of = (runs: PayrollRun[]) => ({
    tax: vnd(sum(runs.map(taxOf))),
    insuranceDeducted: vnd(sum(runs.map(deductedOf))),
  });
  return {
    month,
    tax: 'neither',
    insurance: 'now',
    ledgerInsurance: 'unknown',
    amounts: {
      older: of(pairs.map((p) => p.older ?? p.now.run)),
      now: of(pairs.map((p) => p.now.run)),
      ledger: { tax: null, insuranceDeducted: null },
    },
  };
}

const BEFORE =
  'the payroll rules of Pacioli before v0.4.82, which were out of date';
const amountsOf = (a: {
  tax: string | null;
  insuranceDeducted: string | null;
}) =>
  `tax ${a.tax ?? 'not found'}, insurance deducted from pay ${
    a.insuranceDeducted ?? 'not compared'
  }`;
const ACCOUNTANT =
  'Leave the posted entries as they are. If the missing insurance has been made up since, an accountant decides whether it belongs in this year.';

/** The two issues a tax return has about such months. */
export function olderRulesIssues(told: MonthByOlderRules[]) {
  const isShownOlder = (m: MonthByOlderRules) =>
    m.tax === 'older' || m.insurance === 'older';
  const [shown, differ] = [
    told.filter(isShownOlder),
    told.filter((m) => !isShownOlder(m)),
  ];
  const months = (all: MonthByOlderRules[]) => [
    ...new Set(all.map((m) => m.month)),
  ];
  const out: Record<string, unknown>[] = [];
  if (shown.length)
    out.push({
      code: 'PAYROLL_OLDER_RULES',
      months: months(shown),
      details: shown,
      message: `As they were posted, by ${BEFORE}, because the return needs what was really withheld and deducted: ${shown
        .map(
          ({ month, amounts, insurance, ledgerInsurance }) =>
            `${month}: ${amountsOf(
              amounts.older
            )}; by the right rules ${amountsOf(amounts.now)}${
              insurance === 'older'
                ? ledgerInsurance === 'unknown'
                  ? ' (the insurance could not be compared with the ledger: it is as Pacioli calculated it then)'
                  : ''
                : ledgerInsurance === 'now'
                ? ' (the ledger has the right insurance, so that is shown; only the tax was withheld on the older one)'
                : ' (the ledger’s insurance is neither, so the right one is shown: check it)'
            }`
        )
        .join('. ')}. ${ACCOUNTANT}`,
    });
  if (differ.length)
    out.push({
      code: 'PAYROLL_RULES_DIFFER',
      months: months(differ),
      details: differ,
      message: `Calculated by the rules as they are now. ${BEFORE[0].toUpperCase()}${BEFORE.slice(
        1
      )}, gave other amounts, and the ledger doesn’t settle which were used: ${differ
        .map(
          ({ month, amounts, tax }) =>
            `${month}: now ${amountsOf(amounts.now)}; before ${amountsOf(
              amounts.older
            )}; ${
              tax === 'neither'
                ? `tax in the ledger ${amounts.ledger.tax ?? 'not compared'}`
                : 'the ledger’s insurance isn’t the one shown'
            }`
        )
        .join(
          '. '
        )}. The form needs what was really withheld and deducted: compare the payroll entries before it is filed. ${ACCOUNTANT}`,
    });
  return out;
}

export interface EntryByOlderRules {
  name: string;
  status: 'Posted' | 'Draft';
  /** By its own amounts: which rules it was drafted with. */
  rules: 'older' | 'now' | 'unknown';
  missing?: PayrollMonthView['older'];
}

/** `of`: what the entry was drafted from, else null. */
async function readEntry(
  fyo: Fyo,
  name: string,
  of: PayrollInput | null,
  withCancelled = false
): Promise<EntryByOlderRules | null> {
  const [head] = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['submitted', 'cancelled'],
    filters: { name },
  })) as { submitted: unknown; cancelled: unknown }[];
  if (!head || (head.cancelled && !withCancelled)) return null;
  const status = head.submitted ? 'Posted' : 'Draft';
  const older = of && olderRun(of);
  const calc = of && calculateVnPayroll(of);
  if (!calc?.ok || booksCurrency(fyo) !== 'VND')
    return { name, status, rules: 'unknown' };
  if (!older) return { name, status, rules: 'now' };
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'credit', 'debit'],
    filters: { parent: name },
  })) as { account: string; credit: unknown; debit: unknown }[];
  // Everything in it: pay, both parts of the insurance, the fee and the tax.
  const has = sum(lines.map((l) => u(l.debit)));
  const all = (run: PayrollRun) =>
    u(run.totals.grossPay) +
    employerOf(run) +
    u(run.totals.tradeUnionFee) +
    deductedOf(run) +
    taxOf(run);
  if (has !== all(older))
    return { name, status, rules: has === all(calc.run) ? 'now' : 'unknown' };
  const { run } = calc;
  return {
    name,
    status,
    rules: 'older',
    missing: {
      employeeInsurance: vnd(deductedOf(run) - deductedOf(older)),
      employerInsurance: vnd(employerOf(run) - employerOf(older)),
      tradeUnionFee: vnd(
        u(run.totals.tradeUnionFee) - u(older.totals.tradeUnionFee)
      ),
      taxTooMuch: vnd(taxOf(older) - taxOf(run)),
    },
  };
}

interface Call {
  name: string;
  period: string;
  input: PayrollInput | null;
  /** The month in which it is paid, and the day, if the call had one. */
  paid: string;
  day?: string;
  created: string;
}

/** The payroll entries that calls drafted, each with what it was given. */
async function payrollCalls(
  fyo: Fyo,
  filters: Record<string, unknown> = {}
): Promise<Call[]> {
  const rows = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['request', 'referenceName', 'created'],
    filters: {
      ...filters,
      tool: ['in', ['create_draft_vn_payroll_entry', 'import_payroll_run']],
      referenceType: 'JournalEntry',
    } as never,
  })) as { request: unknown; referenceName: string; created: unknown }[];
  return rows.flatMap(({ request, referenceName: name, created: at }) => {
    try {
      const r = (
        typeof request === 'string' ? JSON.parse(request) : request
      ) as PayrollInput & { date?: string; paymentDate?: string };
      if (!name || !r?.period) return [];
      const payrollDate = r.payrollDate ?? r.paymentDate ?? r.date;
      const paid = paidIn({ period: r.period, payrollDate });
      const created = new Date(at as string).toISOString();
      const input = r.employees ? r : null;
      const day = payrollDate;
      return [{ name, period: r.period, paid, day, input, created }];
    } catch {
      return [];
    }
  });
}

/** The older rules can have too much as well: 0.5% instead of 0.3% in 2027. */
const entryWords = ({ name, status, missing: m }: EntryByOlderRules) =>
  `${name} (${status === 'Posted' ? 'posted' : 'a draft'}): ${[
    ['employees’ insurance', m!.employeeInsurance, 'little', 'much'],
    ['the employer’s insurance', m!.employerInsurance, 'little', 'much'],
    ['the trade union fee', m!.tradeUnionFee, 'little', 'much'],
    ['tax', m!.taxTooMuch, 'much', 'little'],
  ]
    .filter(([, amount]) => amount !== '0')
    .map(([what, amount, above, below]) =>
      amount.startsWith('-')
        ? `${what} ${amount.slice(1)} too ${below}`
        : `${what} ${amount} too ${above}`
    )
    .join(', ')}`;

/** What to do about entries that the older rules made. */
function nextFor(its: EntryByOlderRules[]): string {
  const posted = its.filter((e) => e.status === 'Posted');
  const insurance = posted.flatMap(({ missing: m }) => [
    m!.employeeInsurance,
    m!.employerInsurance,
    m!.tradeUnionFee,
  ]);
  const isLess = insurance.some((x) => Number(x) > 0);
  const isMore = insurance.some((x) => Number(x) < 0);
  return [
    ...(posted.length
      ? [
          'This compares only the payroll entry itself: a correction booked since isn’t seen here. Leave the posted one as it is.',
        ]
      : []),
    ...(isLess
      ? [
          'First look on 3383, 3384 and 3385 (and 3382) and ask the Human whether the missing insurance has been booked already. Book it only if it hasn’t, in an entry of its own. Check that the salary reported to the insurer isn’t cut off at the old limit.',
        ]
      : []),
    ...(isMore
      ? ['Ask the accountant how the insurance that is too much is settled.']
      : []),
    ...(posted.some((e) => e.missing!.taxTooMuch !== '0')
      ? ['Ask the accountant how the tax is settled.']
      : []),
    ...(posted.length < its.length ? [DRAFT_NEXT] : []),
  ].join(' ');
}
const DRAFT_NEXT =
  'Don’t post such a draft: discard it, reject its approval if one is open, and draft the month again.';

/**
 * For calculate_vn_payroll and the draft tool: entries of the month that the
 * older rules made, or that these rules changed for the month.
 */
export async function monthByOlderRules(fyo: Fyo, input: PayrollInput) {
  const calls = await payrollCalls(fyo);
  const entries: EntryByOlderRules[] = [];
  const others: Other[] = [];
  for (const c of calls) {
    const isSameMonth = c.period === input.period;
    if (!isSameMonth && !paidInOne(input, daysOf(c))) continue;
    // An imported sheet has no such input: this run's, if it is the same one.
    const entry = await readEntry(fyo, c.name, c.input ?? input);
    if (!entry) continue;
    if (isSameMonth) entries.push(entry);
    others.push({ call: c, entry });
  }
  const already = alreadyOf(input, input.period, others);
  const paidEarlier = paidEarlierFor(input, paidWith(input, others));
  const note = statedOtherwiseOf(input, knownFor(input, others));
  const asked = new Map(maybePaidWith(input, others));
  const dayMissing = dayMissingOf(input, null, others).map((x) => ({
    ...x,
    paidEarlier: paidEarlierFor(input, [
      ...paidWith(input, others),
      ...asked.get(x.month)!,
    ]),
  }));
  const statedOtherwise = note ? { note, paidEarlier } : undefined;
  const together = togetherOf(input, paidIn(input), others);
  const older = olderRun(input);
  const its = entries.filter((e) => e.rules === 'older');
  const isOnlyNow = async () => {
    // Pacioli made the month's payroll by these rules, if only to cancel it.
    for (const c of calls.filter((x) => x.period === input.period && x.input))
      if ((await readEntry(fyo, c.name, c.input, true))?.rules === 'now')
        return true;
    return false;
  };
  if (
    !its.length &&
    (!older || input.period > UPDATE_YEAR_END || (await isOnlyNow()))
  )
    return {
      already,
      together,
      paidEarlier,
      dayMissing,
      statedOtherwise,
      rulesChanged: undefined,
    };
  const words = its.length
    ? `Made by ${BEFORE}: ${its.map(entryWords).join('; ')}. ${nextFor(its)}`
    : `By ${BEFORE}, this run had ${amountsOf({
        tax: vnd(taxOf(older!)),
        insuranceDeducted: vnd(deductedOf(older!)),
      })}. If somebody was paid or reported to the insurer by those figures, tell the Human.`;
  return {
    already,
    together,
    paidEarlier,
    dayMissing,
    statedOtherwise,
    rulesChanged: {
      since: '0.4.82',
      ...(its.length ? { entries: its } : {}),
      message: words,
    },
  };
}

const statusWord = (status: 'Posted' | 'Draft') =>
  status === 'Posted' ? 'posted' : 'waiting';

interface Other {
  call: Call;
  entry: EntryByOlderRules;
}

/** As the entry was calculated; null for an imported sheet: no codes kept. */
function runOf({ call, entry }: Other): PayrollRun | null {
  if (!call.input) return null;
  const out = calculateVnPayroll(
    call.input,
    entry.rules === 'older' ? OLDER_RULES : undefined
  );
  return out.ok ? out.run : null;
}
const ownRun = (input: PayrollInput | null) => {
  const out = input && calculateVnPayroll(input);
  return out?.ok ? out.run : null;
};

/** The period's other entries, each with how many of the same people it has. */
function alreadyOf(
  input: PayrollInput | null,
  period: string,
  others: Other[]
): PayrollMonthView['already'] {
  const own = ownRun(input);
  const codes = new Set(own?.rows.map((r) => r.code));
  return others
    .filter((o) => o.call.period === period)
    .map((o) => {
      const theirs = runOf(o);
      const people =
        own && theirs
          ? theirs.rows.filter((r) => codes.has(r.code)).length
          : null;
      return { name: o.entry.name, status: o.entry.status, people };
    });
}

/** The amount of a total, unless it is one person's of several. */
const totalOf = (amount: Units, people: number, own: PayrollRun) =>
  people === 1 && own.rows.length > 1 ? null : vnd(amount);

type Days = Pick<PayrollInput, 'period' | 'payrollDate'>;
const daysOf = ({ period, day }: Call): Days => ({ period, payrollDate: day });

/** Those of the others that were paid in one month with this run. */
const paidWith = (days: Days, others: Other[]) =>
  others.filter((o) => paidInOne(days, daysOf(o.call))?.is);

/** Those that may have been, by the month: a day of payment is missing. */
function maybePaidWith(days: Days, others: Other[]) {
  const found = new Map<string, Other[]>();
  for (const o of others) {
    const one = paidInOne(days, daysOf(o.call));
    if (one && !one.is)
      found.set(one.month, [...(found.get(one.month) ?? []), o]);
  }
  return [...found].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** Both days are needed to say it; without one it is a question. */
function dayMissingOf(
  input: PayrollInput | null,
  name: string | null,
  others: Other[]
): NonNullable<PayrollMonthView['dayMissing']> {
  const own = ownRun(input);
  if (!own) return [];
  return maybePaidWith(input!, others).flatMap(([month, maybe]) => {
    const its = maybe.filter((o) => {
      const run = runOf(o);
      return !!run && !!taxTogether([own, run], own).people;
    });
    if (!its.length) return [];
    const without = its.filter((o) => !o.call.day).map((o) => o.entry.name);
    return {
      month,
      entries: its.map((o) => o.entry.name),
      without: [...(input!.payrollDate || !name ? [] : [name]), ...without],
      isOwn: !input!.payrollDate,
    };
  });
}

/** The payrolls paid in the same month that make this one's tax too low. */
function togetherOf(
  input: PayrollInput | null,
  month: string,
  others: Other[]
): PayrollMonthView['together'] {
  const own = ownRun(input);
  if (!own) return undefined;
  const its = paidWith(input!, others).flatMap((o) => {
    const run = runOf(o);
    const isShared = run?.rows.some(
      (r) => r.resident && own.rows.some((x) => x.code === r.code)
    );
    return run && isShared
      ? [{ run, entry: o.entry, period: o.call.period }]
      : [];
  });
  const { people, missing } = taxTogether([own, ...its.map((x) => x.run)], own);
  if (!people) return undefined;
  return {
    month,
    people,
    missing: totalOf(u(missing), people, own),
    isOneRunPossible: its.every(
      ({ entry, period: p }) => entry.status === 'Draft' && p === input!.period
    ),
    entries: its.map(({ entry: { name, status } }) => ({ name, status })),
  };
}

/**
 * For the agent, per code: what `paidEarlier` is for a run beside the payrolls
 * that `together` names.
 */
function paidEarlierFor(input: PayrollInput, its: Other[]) {
  const found = new Map<string, Record<string, Units>>();
  const who = new Map<string, { dependants: number; resident: boolean }>();
  for (const { call, entry } of its) {
    const run = runOf({ call, entry });
    if (!run) continue;
    for (const row of run.rows) {
      const given = call.input!.employees.find(
        (e) => e.code.trim() === row.code
      )!;
      const own = input.employees.find((e) => e.code.trim() === row.code);
      if (!own || own.resident === false) continue;
      who.set(row.code, {
        dependants: Math.max(
          row.dependants,
          who.get(row.code)?.dependants ?? 0
        ),
        resident: row.resident,
      });
      const was = found.get(row.code) ?? {};
      const add = (key: string, amount: Units) =>
        (was[key] = (was[key] ?? ZERO) + amount);
      add('taxablePay', u(row.taxableIncome));
      add('employeeInsurance', u(row.employeeInsurance));
      add('taxWithheld', u(row.amounts.pit));
      if (call.period === input.period)
        add('insuranceSalary', u(given.insuranceSalary ?? given.grossPay));
      found.set(row.code, was);
    }
  }
  return [...found].map(([code, amounts]) => ({
    code,
    ...who.get(code)!,
    paidEarlier: Object.fromEntries(
      Object.entries(amounts).map(([key, amount]) => [key, vnd(amount)])
    ),
  }));
}

const PAID_KEYS = [
  'taxablePay',
  'employeeInsurance',
  'taxWithheld',
  'insuranceSalary',
] as const;

type Known = ReturnType<typeof paidEarlierFor>[number];

/**
 * What Pacioli has for them: from the payrolls surely paid in that month, and
 * with those that may have been. Each is right, by what the Human answers.
 */
const knownFor = (input: PayrollInput, others: Other[]): Known[][] => {
  const sure = paidWith(input, others);
  return [
    sure,
    ...maybePaidWith(input, others).map(([, its]) => [...sure, ...its]),
  ].map((its) => paidEarlierFor(input, its));
};
const isSameAs = (was: PaidEarlier, is: Known) =>
  PAID_KEYS.every((key) => u(was[key]) === u(is.paidEarlier[key]));

/** The deduction counts once a month, so it needs the same dependants. */
const isOtherPerson = (e: PayrollInput['employees'][number], is: Known) =>
  !is.resident || e.dependants !== is.dependants;

/** Where the run was told otherwise than the payrolls in Pacioli have it. */
function statedOtherwiseOf(
  input: PayrollInput,
  known: Known[][]
): string | undefined {
  const told = input.employees.flatMap((e) => {
    const its = known.flatMap((x) => x.filter((y) => y.code === e.code.trim()));
    const was = e.paidEarlier;
    if (!was || !its.length) return [];
    const same = its.find((is) => isSameAs(was, is));
    return [{ e, is: same ?? its[0], isSame: !!same }];
  });
  const differ = told.filter((x) => !x.isSame);
  const others = told.filter(({ e, is }) => isOtherPerson(e, is));
  const words = [];
  if (others.length)
    words.push(
      `Dependants or tax residence aren’t the same as in the payroll that Pacioli drafted for ${paidIn(
        input
      )} (people: ${
        others.length
      }). The family deduction counts once a month, with all dependants: give them here too, or the tax is wrong.`
    );
  if (differ.length)
    words.push(
      `paidEarlier isn’t what the payrolls that Pacioli drafted for ${paidIn(
        input
      )} have (people: ${
        differ.length
      }). Check it with the Human: it is right only if they were paid something else, such as pay that was entered by hand. calculate_vn_payroll gives Pacioli’s figures (\`statedOtherwise.paidEarlier\`).`
    );
  return words.length ? words.join(' ') : undefined;
}

/**
 * For the approver: what the run was told was paid earlier in the month, in
 * all, and whether the payrolls in Pacioli have the same. It decides the tax,
 * and nobody but the agent has seen it.
 */
function toldOf(
  { input, created }: Call,
  others: Other[]
): PayrollMonthView['told'] {
  const own = ownRun(input);
  if (!input || !own) return undefined;
  const told = own.rows.flatMap(({ code, resident }) => {
    const e = input.employees.find((x) => x.code.trim() === code);
    return resident && e?.paidEarlier ? [{ code, e, was: e.paidEarlier }] : [];
  });
  if (!told.length) return undefined;
  // A payroll drafted later may be there too: it was told of this one.
  const known = [others.filter((o) => o.call.created <= created), others]
    .flatMap((its) => knownFor(input, its))
    .flat();
  /** What it was told of; else the first that there is. */
  const all = new Map<string, Known>();
  const isTold = new Set<string>();
  for (const { code, was } of told) {
    const its = known.filter((x) => x.code === code);
    const same = its.find((is) => isSameAs(was, is));
    if (same) isTold.add(code);
    if (its.length) all.set(code, same ?? its[0]);
  }
  const differ = told.filter(({ code }) => all.has(code) && !isTold.has(code));
  const totals = (its: (PaidEarlier | Record<string, string>)[]) => ({
    people: its.length,
    paid: totalOf(sum(its.map((x) => u(x.taxablePay))), its.length, own),
    taxWithheld: totalOf(
      sum(its.map((x) => u(x.taxWithheld))),
      its.length,
      own
    ),
  });
  // Beside the whole, the amounts of all but one would tell that one's.
  const isAllButOne = told.length - differ.length === 1;
  const differing = (its: Parameters<typeof totals>[0]) => ({
    ...totals(its),
    ...(isAllButOne ? { paid: null, taxWithheld: null } : {}),
  });
  return {
    month: paidIn(input),
    ...totals(told.map((x) => x.was)),
    unknown: told.filter(({ code }) => !all.has(code)).length,
    otherPerson: told.filter(
      ({ code, e }) => all.has(code) && isOtherPerson(e, all.get(code)!)
    ).length,
    ...(differ.length
      ? {
          differs: {
            told: differing(differ.map((x) => x.was)),
            inPacioli: differing(
              differ.map(({ code }) => all.get(code)!.paidEarlier)
            ),
          },
        }
      : {}),
  };
}

const toldWords = ({
  month,
  people,
  unknown,
  otherPerson,
  differs,
}: NonNullable<PayrollMonthView['told']>) =>
  `The tax counts what you gave as paid earlier in ${month} (\`paidEarlier\`; people: ${people}); the Human sees the totals.${
    differs
      ? ` Pacioli’s own payrolls have something else (people: ${differs.told.people}): check it with the Human before it is approved.`
      : ''
  }${
    unknown
      ? ` Pacioli knows no other payroll of that month with these people, so it can’t check it (people: ${unknown}).`
      : ''
  }${
    otherPerson
      ? ` Dependants or tax residence aren’t the same as in Pacioli’s other payroll (people: ${otherPerson}): the tax is wrong if they are missing here.`
      : ''
  }`;

/** What the month's other entry means, by whether the same people are in it. */
const alreadyWords = (already: PayrollMonthView['already']) =>
  already
    .map(
      ({ name, status, people }) =>
        `${name} (${statusWord(status)}): ${
          people === null
            ? 'Pacioli can’t tell whether the same people are in it, because an imported sheet’s codes aren’t kept. If they are, the income tax of both can be too low, and the same pay would be booked twice: ask the Human.'
            : people
            ? `some of the same people are in it (${people}). If it is the same pay, it would be booked twice: discard the new one.`
            : 'other people, which is normal for another group of staff.'
        }`
    )
    .join(' ');

export const togetherWords = ({
  month,
  people,
  missing,
  isOneRunPossible,
  entries,
}: NonNullable<PayrollMonthView['together']>) =>
  `Too little income tax: some people in this payroll (${people}) are also in ${entries
    .map((e) => `${e.name} (${statusWord(e.status)})`)
    .join(
      ', '
    )}, paid in ${month} too. Income tax counts all pay of a calendar month together, but each payroll took the family deduction and the lowest rates again${
    missing === null
      ? ''
      : `, ${missing} VND too little by Pacioli’s calculation`
  }. If this is the same pay again, discard it. If it is other pay, such as a bonus: ${
    isOneRunPossible
      ? 'discard both and draft one run with everything paid in the month, `insuranceSalary` without the bonus. If this run has everything already, discard only the other one.'
      : 'discard this draft first, or it counts as paid itself; then calculate it again, and draft it with the `paidEarlier` that calculate_vn_payroll gives for each of these people (`paidTogether.paidEarlier`), and the same dependants: the tax is that on everything together, less what was withheld. The other entry stays; only if it is posted, for the same period and nobody has been paid yet, it can be cancelled instead, and one run drafted for everything. Never draft the whole month again beside an entry that stays, and never put two months’ salaries in one run.'
  } Insurance is mostly paid only on the salary: \`insuranceSalary\` is 0 for a bonus on its own, unless the contract has it as a fixed part of each pay: ask the Human.`;

/** A question, never a claim: no amount and no "too little". */
export const dayMissingWords = (
  its: NonNullable<PayrollMonthView['dayMissing']>
) =>
  its
    .map(({ month, entries, without, isOwn }) => {
      const missing = [...(isOwn ? ['this payroll'] : []), ...without];
      return `Some people in this payroll are also in ${entries.join(
        ', '
      )}, and the day of payment is missing for ${[...new Set(missing)].join(
        ', '
      )}. Ask the Human whether they were paid by both in ${month}. If so, their income tax has to be worked out together: calculate this run with the \`paidEarlier\` that calculate_vn_payroll gives (\`paymentDayMissing\`), and draft that instead. If they were paid in different months, nothing is missing here.`;
    })
    .concat(
      'Don’t draft a December salary that is paid in January again with its `payrollDate`: the entry would then be dated in January.'
    )
    .join(' ');

/** For a new draft: what the month has already. */
export const payrollMonthWarnings = (
  {
    already,
    together,
    dayMissing,
    statedOtherwise,
  }: Pick<PayrollMonthView, 'already' | 'together' | 'dayMissing'> & {
    statedOtherwise?: { note: string };
  },
  period: string
) => [
  ...(already.length
    ? [
        `${period} has a payroll entry already. This draft is a whole payroll of its own, not a difference. ${alreadyWords(
          already
        )}`,
      ]
    : []),
  ...(together ? [togetherWords(together)] : []),
  ...(dayMissing?.length ? [dayMissingWords(dayMissing)] : []),
  ...(statedOtherwise ? [statedOtherwise.note] : []),
];

interface Asked {
  schemaName: string;
  name: string;
  action?: string;
  status?: string;
}

/**
 * Unposted payroll entries whose month has another one, or that older rules
 * made. The month is the one that the payroll call was given; an entry made by
 * hand has none, so it isn't named and nothing is said of it.
 */
async function payrollMonths(fyo: Fyo, asked: Asked[]) {
  const names = asked
    .filter(
      ({ schemaName, action, status }) =>
        schemaName === 'JournalEntry' &&
        (!action || action === 'submit') &&
        status !== 'rejected' &&
        status !== 'superseded'
    )
    .map((d) => d.name);
  if (!names.length) return [];
  if (fyo.singles.AccountingSettings?.country !== 'Vietnam') return [];
  const own = await payrollCalls(fyo, { referenceName: ['in', names] });
  if (!own.length) return [];
  const all = await payrollCalls(fyo);
  const read = new Map<string, EntryByOlderRules | null>();
  const entryOf = async (c: Call) => {
    if (!read.has(c.name))
      read.set(c.name, await readEntry(fyo, c.name, c.input));
    return read.get(c.name)!;
  };
  const found = [];
  for (const c of own) {
    const entry = await entryOf(c);
    if (entry?.status !== 'Draft') continue;
    const others: Other[] = [];
    for (const x of all) {
      if (x.name === c.name) continue;
      if (x.period !== c.period && !paidInOne(daysOf(c), daysOf(x))) continue;
      const other = await entryOf(x);
      if (other) others.push({ call: x, entry: other });
    }
    const already = alreadyOf(c.input, c.period, others);
    // By the older rules it is discarded and drafted again anyway.
    const older = entry.rules === 'older' ? entry.missing : undefined;
    const together = older ? undefined : togetherOf(c.input, c.paid, others);
    const told = older ? undefined : toldOf(c, others);
    const dayMissing = older ? [] : dayMissingOf(c.input, c.name, others);
    if (!already.length && !older && !together && !told && !dayMissing.length)
      continue;
    const payrollMonth: PayrollMonthView = {
      month: c.period,
      already,
      ...(together ? { together } : {}),
      ...(dayMissing.length ? { dayMissing } : {}),
      ...(told ? { told } : {}),
      ...(older ? { older } : {}),
      note: [
        ...(older
          ? [`Drafted by ${BEFORE}: ${entryWords(entry)}. ${DRAFT_NEXT}`]
          : []),
        ...(already.length
          ? [`${c.period} has another payroll entry. ${alreadyWords(already)}`]
          : []),
        ...(together ? [togetherWords(together)] : []),
        ...(dayMissing.length ? [dayMissingWords(dayMissing)] : []),
        ...(told ? [toldWords(told)] : []),
      ].join(' '),
    };
    found.push({ schemaName: 'JournalEntry', name: c.name, payrollMonth });
  }
  // As the batch has them.
  return found.sort((x, y) => names.indexOf(x.name) - names.indexOf(y.name));
}

/** Beside one draft or its approval; display only, never a refusal. */
export async function withPayrollMonth(
  fyo: Fyo,
  doc: Asked
): Promise<{ payrollMonth?: PayrollMonthView }> {
  const [found] = await payrollMonths(fyo, [doc]);
  return found ? { payrollMonth: found.payrollMonth } : {};
}

/** Beside a batch of approvals, until it is decided. */
export async function batchPayrollMonths(
  fyo: Fyo,
  items: { schemaName: string; name: string }[],
  status?: string
) {
  if (status !== 'pending') return {};
  const found = await payrollMonths(
    fyo,
    items.map(({ schemaName, name }) => ({ schemaName, name }))
  );
  return found.length ? { payrollMonths: found } : {};
}
