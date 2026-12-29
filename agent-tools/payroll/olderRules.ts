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
  PayrollInput,
  PayrollRow,
  PayrollRules,
  PayrollRun,
  VN_PAYROLL_RULES,
} from './vnPayroll';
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
  of: PayrollInput | null
): Promise<EntryByOlderRules | null> {
  const [head] = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['submitted', 'cancelled'],
    filters: { name },
  })) as { submitted: unknown; cancelled: unknown }[];
  if (!head || head.cancelled) return null;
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
}

/** The payroll entries that calls drafted, each with what it was given. */
async function payrollCalls(
  fyo: Fyo,
  filters: Record<string, unknown> = {}
): Promise<Call[]> {
  const rows = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['request', 'referenceName'],
    filters: {
      ...filters,
      tool: ['in', ['create_draft_vn_payroll_entry', 'import_payroll_run']],
      referenceType: 'JournalEntry',
    } as never,
  })) as { request: unknown; referenceName: string }[];
  return rows.flatMap(({ request, referenceName: name }) => {
    try {
      const r = (
        typeof request === 'string' ? JSON.parse(request) : request
      ) as PayrollInput;
      return name && r?.period
        ? [{ name, period: r.period, input: r.employees ? r : null }]
        : [];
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
  for (const c of calls.filter((x) => x.period === input.period)) {
    // An imported sheet has no such input: this run's, if it is the same one.
    const entry = await readEntry(fyo, c.name, c.input ?? input);
    if (entry) entries.push(entry);
  }
  const older = olderRun(input);
  const its = entries.filter((e) => e.rules === 'older');
  if (!its.length && !(older && input.period <= UPDATE_YEAR_END))
    return { entries, rulesChanged: undefined };
  const words = its.length
    ? `Made by ${BEFORE}: ${its.map(entryWords).join('; ')}. ${nextFor(its)}`
    : `By ${BEFORE}, this run had ${amountsOf({
        tax: vnd(taxOf(older!)),
        insuranceDeducted: vnd(deductedOf(older!)),
      })}. If somebody was paid or reported to the insurer by those figures, tell the Human.`;
  return {
    entries,
    rulesChanged: {
      since: '0.4.82',
      ...(its.length ? { entries: its } : {}),
      message: words,
    },
  };
}

const SECOND =
  'A bonus or another group of staff is normal. If it is the same pay for the same people, it would be booked twice: discard the new one.';
const listed = (its: PayrollMonthView['already']) =>
  its
    .map((e) => `${e.name} (${e.status === 'Posted' ? 'posted' : 'waiting'})`)
    .join(', ');

/** For a new draft: what the month has already. */
export const alreadyDrafted = (
  already: PayrollMonthView['already'],
  period: string
) =>
  already.length
    ? [
        `${period} has a payroll entry already: ${listed(
          already
        )}. This draft is a whole payroll of its own, not a difference. ${SECOND}`,
      ]
    : [];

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
    const already: PayrollMonthView['already'] = [];
    for (const x of all) {
      if (x.period !== c.period || x.name === c.name) continue;
      const other = await entryOf(x);
      if (other) already.push({ name: other.name, status: other.status });
    }
    const older = entry.rules === 'older' ? entry.missing : undefined;
    if (!already.length && !older) continue;
    const payrollMonth: PayrollMonthView = {
      month: c.period,
      already,
      ...(older ? { older } : {}),
      note: [
        ...(older
          ? [`Drafted by ${BEFORE}: ${entryWords(entry)}. ${DRAFT_NEXT}`]
          : []),
        ...(already.length
          ? [
              `${c.period} has another payroll entry: ${listed(
                already
              )}. ${SECOND}`,
            ]
          : []),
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
