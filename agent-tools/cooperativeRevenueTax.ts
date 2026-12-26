/** #216: cooperative CIT on revenue under Decree 320/2025 Art. 12(5).
 * Owner choices are dated and append-only. This is a preview, never a return
 * or posting. The 03/TNDN profit method is separate.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { COOPERATIVE } from 'models/cooperative/cooperative';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { organizationTypeOn } from 'models/organizationType';
import { decimalsOf } from 'models/inventory/valuation';
import {
  businessLineShares,
  NO_BUSINESS_LINE,
  revenueVouchers,
} from './books/revenue';
import { spreadIncomeOf } from './deferredTax';
import type { SpreadIncome } from './deferredTax';
import { fieldError } from './errors';
import { moneyToString } from './money';
import { recordApproverAction } from './selfApproval';

export const COOP_REVENUE_CHOICE = 'CooperativeRevenueChoice';
export const COOP_REVENUE_KINDS = [
  'services',
  'educationHealthArts',
  'goods',
  'other',
] as const;
export type CoopRevenueKind = typeof COOP_REVENUE_KINDS[number];
export const COOP_REVENUE_RATES: Record<CoopRevenueKind, string> = {
  services: '5',
  educationHealthArts: '2',
  goods: '1',
  other: '2',
};
export interface CoopLineChoice {
  businessLine: string;
  kind: CoopRevenueKind;
  exempt: boolean;
  exemptReason: string | null;
  exemptBasis: string | null;
}
export interface CoopInterestChoice {
  date: string;
  referenceType: string;
  referenceName: string;
}
export interface CoopRevenueChoice {
  year: number;
  eligible: boolean | null;
  lines: CoopLineChoice[];
  interest: CoopInterestChoice[];
}
export interface SavedCoopRevenueChoice extends CoopRevenueChoice {
  savedOn: string;
  approverId: string;
  reason: string;
  actionId: string | null;
}
const keyOf = (v: CoopInterestChoice) =>
  `${v.date}\u0000${v.referenceType}\u0000${v.referenceName}`;
const isKind = (v: string): v is CoopRevenueKind =>
  (COOP_REVENUE_KINDS as readonly string[]).includes(v);
const NOTHING = 'Nothing was saved.';

export async function requireCooperativeOn(fyo: Fyo, day: string) {
  if ((await organizationTypeOn(fyo, day)) !== COOPERATIVE)
    throw fieldError(
      'organizationType',
      `The company must be a cooperative on ${day}.`
    );
}

export async function savedCoopRevenueChoice(
  fyo: Fyo,
  year: number
): Promise<SavedCoopRevenueChoice | null> {
  if (!fyo.schemaMap[COOP_REVENUE_CHOICE]) return null;
  const rows = (await fyo.db.getAllRaw(COOP_REVENUE_CHOICE, {
    fields: [
      'name',
      'year',
      'value',
      'approverId',
      'reason',
      'actionId',
      'created',
    ],
    filters: { year: String(year) },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  rows.sort(
    (a, b) =>
      String(a.created ?? '').localeCompare(String(b.created ?? '')) ||
      Number(a.name) - Number(b.name)
  );
  const last = rows.at(-1);
  if (!last) return null;
  const choice = JSON.parse(String(last.value)) as CoopRevenueChoice;
  const zone = (await companyTimeZone(fyo)).timeZone;
  const created =
    last.created instanceof Date
      ? last.created
      : new Date(String(last.created));
  return {
    ...choice,
    savedOn: dateIn(created, zone),
    approverId: String(last.approverId),
    reason: String(last.reason),
    actionId: last.actionId ? String(last.actionId) : null,
  };
}

export async function setCoopRevenueChoice(
  fyo: Fyo,
  input: {
    year: number;
    eligible: boolean | null;
    lines: {
      businessLine: string;
      kind: string;
      exempt: boolean;
      exemptReason?: string | null;
      exemptBasis?: string | null;
    }[];
    interest: CoopInterestChoice[];
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
) {
  if (input.year < 2025)
    throw fieldError(
      'cooperativeRevenueChoice.year',
      'Decree 320/2025 applies from tax year 2025. Nothing was saved.'
    );
  await requireCooperativeOn(fyo, `${input.year}-12-31`);
  const seen = new Set<string>();
  const lines: CoopLineChoice[] = input.lines.map((l, i) => {
    const businessLine = l.businessLine.trim();
    const at = `cooperativeRevenueChoice.lines[${i}]`;
    if (
      !businessLine ||
      businessLine === NO_BUSINESS_LINE ||
      seen.has(businessLine)
    )
      throw fieldError(
        `${at}.businessLine`,
        `Give each named business line once. ${NOTHING}`
      );
    seen.add(businessLine);
    if (!isKind(l.kind))
      throw fieldError(
        `${at}.kind`,
        `Choose one of ${COOP_REVENUE_KINDS.join(', ')}. ${NOTHING}`
      );
    const exemptReason = l.exemptReason?.trim() || null;
    const exemptBasis = l.exemptBasis?.trim() || null;
    if (l.exempt && (!exemptReason || !exemptBasis))
      throw fieldError(
        `${at}.exemptReason`,
        `Claimed exempt revenue needs a reason and legal basis. ${NOTHING}`
      );
    if (!l.exempt && (exemptReason || exemptBasis))
      throw fieldError(
        `${at}.exempt`,
        `An exemption reason or legal basis contradicts taxable revenue. ${NOTHING}`
      );
    return {
      businessLine,
      kind: l.kind,
      exempt: l.exempt,
      exemptReason,
      exemptBasis,
    };
  });
  const interest = input.interest.map((v, i) => {
    if (
      !/^\d{4}-\d\d-\d\d$/.test(v.date) ||
      Number(v.date.slice(0, 4)) !== input.year ||
      !v.referenceType.trim() ||
      !v.referenceName.trim()
    )
      throw fieldError(
        `cooperativeRevenueChoice.interest[${i}]`,
        `Name a 515 voucher in ${input.year}. ${NOTHING}`
      );
    return {
      date: v.date,
      referenceType: v.referenceType.trim(),
      referenceName: v.referenceName.trim(),
    };
  });
  if (new Set(interest.map(keyOf)).size !== interest.length)
    throw fieldError(
      'cooperativeRevenueChoice.interest',
      `A 515 voucher is named twice. ${NOTHING}`
    );
  const value: CoopRevenueChoice = {
    year: input.year,
    eligible: input.eligible,
    lines,
    interest,
  };
  const before = await savedCoopRevenueChoice(fyo, input.year);
  const normalized = (c: CoopRevenueChoice) =>
    JSON.stringify({
      eligible: c.eligible,
      lines: [...c.lines].sort((a, b) =>
        a.businessLine.localeCompare(b.businessLine)
      ),
      interest: [...c.interest].sort((a, b) =>
        keyOf(a).localeCompare(keyOf(b))
      ),
    });
  if (before && normalized(before) === normalized(value))
    return { year: input.year, changed: false, actionId: null };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_cooperative_revenue_choice',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { year: input.year, value, before },
    });
    const doc = fyo.doc.getNewDoc(COOP_REVENUE_CHOICE, {
      year: input.year,
      value: JSON.stringify(value),
      approverId: input.approverId,
      reason: input.reason,
      actionId: id,
    });
    await doc.sync();
    return id;
  });
  return { year: input.year, changed: true, actionId };
}

/** Revenue from 511 and identified 515 interest, with specific gaps. */
export async function cooperativeRevenueTax(
  fyo: Fyo,
  fromDate: string,
  toDate: string
) {
  if (toDate < fromDate)
    throw fieldError('toDate', `${toDate} is before ${fromDate}.`);
  await requireCooperativeOn(fyo, fromDate);
  await requireCooperativeOn(fyo, toDate);
  if (fromDate.slice(0, 4) !== toDate.slice(0, 4))
    throw fieldError('fromDate', 'Choose dates within one calendar year.');
  if (Number(toDate.slice(0, 4)) < 2025)
    throw fieldError('toDate', 'Decree 320/2025 applies from tax year 2025.');
  const zero = () => fyo.pesa(0);
  const decimals = decimalsOf(fyo);
  const year = Number(toDate.slice(0, 4));
  const saved = await savedCoopRevenueChoice(fyo, year);
  const perYear = new Map<number, CoopRevenueChoice | null>();
  const choiceFor = async (y: number) => {
    if (!perYear.has(y)) perYear.set(y, await savedCoopRevenueChoice(fyo, y));
    return perYear.get(y)!;
  };
  const vouchers = await revenueVouchers(fyo, fromDate, toDate);
  const shares = await businessLineShares(fyo, vouchers);
  const returns = vouchers
    .filter((v) => v.referenceType === 'SalesInvoice')
    .map((v) => v.referenceName);
  const against = new Map<string, string>();
  if (returns.length)
    for (const r of (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name', 'returnAgainst'],
      filters: { name: ['in', returns] },
    })) as Record<string, unknown>[])
      if (r.returnAgainst) against.set(String(r.name), String(r.returnAgainst));
  const sales = [...new Set(against.values())];
  const saleYear = new Map<string, number>();
  if (sales.length)
    for (const r of (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name', 'date'],
      filters: { name: ['in', sales] },
    })) as Record<string, unknown>[]) {
      const d =
        r.date instanceof Date ? r.date.toISOString() : String(r.date ?? '');
      saleYear.set(String(r.name), Number(d.slice(0, 4)));
    }
  const amounts = new Map<CoopRevenueKind, Money>();
  const lines = new Map<CoopRevenueKind, Set<string>>();
  const toSort: {
    line: string | null;
    year: number | null;
    revenue: string;
    reason: string;
    spread?: SpreadIncome;
  }[] = [];
  const exempt: {
    line: string;
    year: number;
    revenue: string;
    reason: string;
    basis: string;
  }[] = [];
  const withheldReturns: {
    originalSale: string;
    originalYear: number | null;
    line: string | null;
    revenue: string;
    reasonCode:
      | 'saleMissing'
      | 'beforeMethod'
      | 'methodMissing'
      | 'profitMethod';
    reason: string;
  }[] = [];
  const yearsUsed = new Set<number>([year]);
  // Issue 319: an entry has no item to give a business line, so it is named.
  const spreadIncome = await spreadIncomeOf(
    fyo,
    vouchers
      .filter((v) => v.referenceType === 'JournalEntry')
      .map((v) => ({ name: v.referenceName, date: v.date }))
  );
  let revenue = zero();
  for (const v of vouchers) {
    const original = against.get(v.referenceName);
    const y = original
      ? saleYear.get(original) ?? null
      : Number(v.date.slice(0, 4));
    if (y !== null && y >= 2025) yearsUsed.add(y);
    const choices = y === null ? null : await choiceFor(y);
    const kinds = new Map(
      (choices?.lines ?? []).map((l) => [l.businessLine, l])
    );
    for (const s of shares.get(v) ?? []) {
      revenue = revenue.add(s.net);
      if (original && (y === null || y < 2025 || choices?.eligible !== true)) {
        const reasonCode =
          y === null
            ? 'saleMissing'
            : y < 2025
            ? 'beforeMethod'
            : choices?.eligible === false
            ? 'profitMethod'
            : 'methodMissing';
        const reason = {
          saleMissing: 'The original sale is not in the books.',
          beforeMethod:
            'The original sale year is before this revenue method applies.',
          methodMissing:
            'The original sale year has no eligible revenue-method attestation.',
          profitMethod:
            'The original sale year was not attested for the revenue method.',
        }[reasonCode];
        withheldReturns.push({
          originalSale: original,
          originalYear: y,
          line: s.line === NO_BUSINESS_LINE ? null : s.line,
          revenue: moneyToString(s.net),
          reasonCode,
          reason,
        });
        continue;
      }
      const choice = kinds.get(s.line);
      if (!choice || y === null || s.line === NO_BUSINESS_LINE) {
        const spread = spreadIncome.get(v.referenceName);
        toSort.push({
          line: s.line === NO_BUSINESS_LINE ? null : s.line,
          year: y,
          revenue: moneyToString(s.net),
          reason:
            y === null
              ? 'The returned sale is not in the books.'
              : 'The business line has no owner classification for this year.',
          ...(spread ? { spread } : {}),
        });
      } else if (choice.exempt) {
        exempt.push({
          line: s.line,
          year: y,
          revenue: moneyToString(s.net),
          reason: choice.exemptReason!,
          basis: choice.exemptBasis!,
        });
      } else {
        amounts.set(
          choice.kind,
          (amounts.get(choice.kind) ?? zero()).add(s.net)
        );
        lines.set(
          choice.kind,
          (lines.get(choice.kind) ?? new Set()).add(s.line)
        );
      }
    }
  }
  let financialIncomeToSort = zero();
  const financialUnsorted: {
    date: string;
    referenceType: string;
    referenceName: string;
    revenue: string;
  }[] = [];
  const interestIn = new Set(
    (saved?.interest ?? [])
      .filter((v) => v.date >= fromDate && v.date <= toDate)
      .map(keyOf)
  );
  const seenInterest = new Set<string>();
  for (const v of await revenueVouchers(fyo, fromDate, toDate, ['515'])) {
    if (interestIn.has(keyOf(v))) {
      seenInterest.add(keyOf(v));
      revenue = revenue.add(v.net);
      amounts.set('services', (amounts.get('services') ?? zero()).add(v.net));
    } else if (!v.net.isZero()) {
      financialIncomeToSort = financialIncomeToSort.add(v.net);
      financialUnsorted.push({
        date: v.date,
        referenceType: v.referenceType,
        referenceName: v.referenceName,
        revenue: moneyToString(v.net),
      });
    }
  }
  const missingInterest = [...interestIn].filter((k) => !seenInterest.has(k));
  const rows = COOP_REVENUE_KINDS.map((kind) => {
    const taxableRevenue = amounts.get(kind) ?? zero();
    const amount = taxableRevenue
      .mul(Number(COOP_REVENUE_RATES[kind]))
      .div(100)
      .clip(decimals);
    return {
      kind,
      percent: COOP_REVENUE_RATES[kind],
      article: 'Decree 320/2025 Art. 12(5)',
      businessLines: [...(lines.get(kind) ?? [])],
      revenue: moneyToString(taxableRevenue),
      amount: saved?.eligible === true ? moneyToString(amount) : null,
    };
  });
  const subtotal = rows.reduce(
    (sum, r) => sum.add(fyo.pesa(r.amount ?? 0)),
    zero()
  );
  const incomplete: string[] = [];
  if (!saved || saved.eligible === null)
    incomplete.push(
      `The owner has not confirmed whether the cooperative records revenue but cannot determine the activities' costs and income for ${year}.`
    );
  if (saved?.eligible === false)
    incomplete.push(
      `The owner has not attested that the cooperative qualifies for the revenue method in ${year}.`
    );
  if (toSort.some((r) => !fyo.pesa(r.revenue).isZero()))
    incomplete.push(
      'Some 511 revenue has no owner classification, business line or original sale.'
    );
  if (withheldReturns.length)
    incomplete.push(
      'A return from a sale year without an eligible revenue-method attestation was withheld from the CIT subtotal.'
    );
  if (financialUnsorted.length)
    incomplete.push(
      'Some 515 financial income has not been identified as interest or otherwise resolved.'
    );
  if (missingInterest.length)
    incomplete.push('A saved interest voucher was not found in this period.');
  const toSortRevenue = toSort.reduce(
    (sum, r) => sum.add(fyo.pesa(r.revenue)),
    zero()
  );
  const exemptRevenue = exempt.reduce(
    (sum, r) => sum.add(fyo.pesa(r.revenue)),
    zero()
  );
  return {
    fromDate,
    toDate,
    year,
    yearsUsed: [...yearsUsed].sort(),
    preview: true,
    method: 'cooperativeRevenue',
    law: 'Decree 320/2025 Art. 12(5), consolidated text 19/VBHN-BTC',
    choice: saved,
    rows,
    toSort,
    toSortRevenue: moneyToString(toSortRevenue),
    exempt,
    exemptRevenue: moneyToString(exemptRevenue),
    withheldReturns,
    financialIncomeToSort: moneyToString(financialIncomeToSort),
    financialUnsorted,
    missingInterest,
    totals: {
      revenue: moneyToString(revenue),
      citSubtotal: saved?.eligible === true ? moneyToString(subtotal) : null,
      complete: incomplete.length === 0,
      incomplete,
    },
    profitMethodComparison:
      '03/TNDN is a separate profit-method preview. It is not another amount payable or the return for this revenue-method choice.',
  };
}
