/**
 * Pacioli (#139, task hh5): a Vietnamese individual landlord's VAT and PIT
 * on rent, as a preview laid out as 01/BĐS and its appendix 01/BK-BĐS
 * (regional/vnLandlordTax.ts has the table, the sources and the words).
 *
 * - **The owner's choices for a year** (LandlordYearSetup): filing twice a
 *   year or once (Decree 68/2026 Art. 8(3)(d)), and how the 1-billion
 *   allowance is spread over the leases the landlord files for (Art.
 *   4(4)(a)). Only the owner sets them, an approver action (POST
 *   /api/approvals/settings `landlordYear`), recorded as
 *   `set_landlord_year`. Each save adds a row; the year's latest is in
 *   force. No agent tool sets them. With none: twice a year, and the
 *   allowance by the leases' start (flagged, with words).
 * - **The figures** (`landlordTax`) come from the lease register
 *   (agent-tools/rentalProperties.ts), since revenue is the rent due under
 *   the lease (Art. 5(2)(đ)), not the ledger. The year's test counts every
 *   lease, the tenant-filed ones too (Art. 8(1)(b)); 01/BĐS counts only the
 *   leases the landlord files for (Art. 8(3)(đ): never taxed twice).
 *   Nothing is stored, posted or filed.
 */
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import { companyToday as companyTodayOf } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyCountryCode,
  storedOrganizationType,
} from 'models/organizationType';
import {
  fillLandlordWords,
  groupDong,
  LandlordFiling,
  LandlordPeriod,
  LandlordWords,
  landlordDue,
  LANDLORD_PIT_PERCENT,
  LANDLORD_RATE_BASES,
  LANDLORD_TAX_CHECKED,
  LANDLORD_TAX_READING,
  LANDLORD_TAX_SOURCES,
  LANDLORD_TAX_WORDS,
  LANDLORD_THRESHOLD,
  LANDLORD_VAT_PERCENT,
} from 'regional/vnLandlordTax';
import { AgentToolError, fieldError } from './errors';
import { moneyToString } from './money';
import {
  leaseCompensationIn,
  leaseRentIn,
  LeaseRow,
  leaseSchedule,
  listLeaseRows,
  listPropertyRows,
  ownerPart,
  RentalPropertyRow,
  roundMoney,
  scheduleTotal,
} from './rentalProperties';
import { recordApproverAction } from './selfApproval';

export const LANDLORD_YEAR_SETUP = 'LandlordYearSetup';
export const LANDLORD_ALLOWANCE_MODES = ['byStartDate', 'own'] as const;
export type LandlordAllowanceMode = typeof LANDLORD_ALLOWANCE_MODES[number];
export const LANDLORD_FILINGS = ['twice', 'once'] as const;

/* ------------------------------------------------------------------ */
/* Who may ask                                                         */
/* ------------------------------------------------------------------ */

/** Refused unless the company is a Vietnamese landlord (organization type landlord). */
export async function requireLandlord(
  fyo: Fyo,
  what: string,
  nothing: string
): Promise<void> {
  const type = await storedOrganizationType(fyo);
  if (type === 'landlord' && (await companyCountryCode(fyo)) === 'vn') return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${what} is for a Vietnamese individual landlord (organization type landlord); this company is ${
      type ?? 'of no organization type'
    }. A household business that rents out property keeps it in its own books (get_household_tax). ${nothing}`,
    { reason: 'NOT_LANDLORD', organizationType: type }
  );
}

/** The year, refused outside the table (2026). */
export function requireLandlordYear(field: string, year: number): void {
  const from = `${year}-01-01`;
  if (
    Number.isInteger(year) &&
    from >= LANDLORD_TAX_CHECKED.from &&
    `${year}-12-31` <= LANDLORD_TAX_CHECKED.through
  )
    return;
  const words = fillLandlordWords(LANDLORD_TAX_WORDS.yearNotInTable, {
    year: String(year),
  });
  throw fieldError(field, words.en, 'VALIDATION_ERROR', {
    reason: 'YEAR_NOT_IN_TABLE',
    checked: LANDLORD_TAX_CHECKED,
    words,
  });
}

/* ------------------------------------------------------------------ */
/* The owner's choices                                                 */
/* ------------------------------------------------------------------ */

export interface LandlordYearSetupRow {
  year: number;
  filing: LandlordFiling;
  allowanceMode: LandlordAllowanceMode;
  allowances: { lease: string; amount: string }[];
  approverId: string;
  reason: string;
  actionId: string | null;
  seq: number;
}

export async function landlordYearHistory(
  fyo: Fyo,
  year: number
): Promise<LandlordYearSetupRow[]> {
  const names = (
    (await fyo.db.getAllRaw(LANDLORD_YEAR_SETUP, {
      fields: ['name'],
      filters: { year: String(year) },
    })) as { name: string }[]
  )
    .map((r) => String(r.name))
    .sort((a, b) => Number(a) - Number(b));
  const out: LandlordYearSetupRow[] = [];
  for (const name of names) {
    const doc = await fyo.doc.getDoc(LANDLORD_YEAR_SETUP, name);
    out.push({
      year: Number(doc.year),
      filing: (doc.filing as LandlordFiling) || 'twice',
      allowanceMode:
        (doc.allowanceMode as LandlordAllowanceMode) || 'byStartDate',
      allowances: ((doc.allowances ?? []) as Record<string, unknown>[]).map(
        (a) => ({
          lease: String(a.lease),
          amount: moneyToString(a.amount as Money),
        })
      ),
      approverId: String(doc.approverId ?? ''),
      reason: String(doc.reason ?? ''),
      actionId: (doc.actionId as string) || null,
      seq: Number(name),
    });
  }
  return out;
}

export async function landlordYearFor(
  fyo: Fyo,
  year: number
): Promise<LandlordYearSetupRow | null> {
  return (await landlordYearHistory(fyo, year)).pop() ?? null;
}

const inYear = (l: LeaseRow, year: number) =>
  l.fromDate <= `${year}-12-31` && l.toDate >= `${year}-01-01`;

export async function setLandlordYear(
  fyo: Fyo,
  input: {
    year: number;
    filing: string;
    allowanceMode?: string | null;
    allowances?: { lease: string; amount: string }[] | null;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  year: number;
  filing: LandlordFiling;
  allowanceMode: LandlordAllowanceMode;
  changed: boolean;
  actionId: string | null;
}> {
  await requireLandlord(
    fyo,
    'The landlord’s choices for a year',
    'Nothing was changed.'
  );
  const year = Number(input.year);
  requireLandlordYear('landlordYear.year', year);
  if (!(LANDLORD_FILINGS as readonly string[]).includes(input.filing))
    throw fieldError(
      'landlordYear.filing',
      `"${input.filing}" is not a filing choice (twice: by 31 July and 31 January; once: by 31 January). Nothing was changed.`
    );
  const filing = input.filing as LandlordFiling;
  const leases = await listLeaseRows(fyo);
  const byName = new Map(leases.map((l) => [l.name, l]));
  const seen = new Set<string>();
  let total = fyo.pesa(0);
  const inForce = await landlordYearFor(fyo, year);
  // Only the filing given (no mode, no amounts): the spread in force stays
  // (task hh5 verdict v1, S4).
  const keep =
    input.allowanceMode == null && input.allowances == null ? inForce : null;
  const checked = (keep ? [] : input.allowances ?? []).map((a, i) => {
    const at = `landlordYear.allowances[${i}]`;
    const lease = byName.get(String(a.lease));
    if (!lease)
      throw fieldError(
        `${at}.lease`,
        `Lease "${a.lease}" does not exist. Nothing was changed.`
      );
    if (lease.tenantFiles)
      throw fieldError(
        `${at}.lease`,
        `Lease ${
          lease.name
        }'s tenant files for you: the amount it deducts is the one its contract states (${
          lease.contractAllowance ?? '0'
        }; Decree 68/2026 Art. 4(4)(b)), not yours to spread. Nothing was changed.`
      );
    if (!inYear(lease, year))
      throw fieldError(
        `${at}.lease`,
        `Lease ${lease.name} runs ${lease.fromDate}–${lease.toDate}, not in ${year}. Nothing was changed.`
      );
    if (seen.has(lease.name))
      throw fieldError(
        `${at}.lease`,
        `Lease ${lease.name} is named twice. Nothing was changed.`
      );
    seen.add(lease.name);
    if (!/^\d{1,15}(\.\d{1,6})?$/.test(String(a.amount)))
      throw fieldError(
        `${at}.amount`,
        `"${a.amount}" is not an amount of đồng of 0 or more. Nothing was changed.`
      );
    const amount = fyo.pesa(String(a.amount));
    total = total.add(amount);
    return { lease: lease.name, amount: moneyToString(amount) };
  });
  const contracts = leases
    .filter((l) => l.tenantFiles && inYear(l, year))
    .reduce((t, l) => t.add(fyo.pesa(l.contractAllowance ?? '0')), fyo.pesa(0));
  const all = total.add(contracts);
  if (all.gt(fyo.pesa(LANDLORD_THRESHOLD.amount))) {
    const words = fillLandlordWords(LANDLORD_TAX_WORDS.overAllowance, {
      total: moneyToString(all),
    });
    throw fieldError('landlordYear.allowances', words.en, 'VALIDATION_ERROR', {
      reason: 'ALLOWANCE_OVER_LIMIT',
      words,
      contracts: moneyToString(contracts),
    });
  }
  const allowances = keep
    ? keep.allowances.map((a) => ({ lease: a.lease, amount: a.amount }))
    : checked;
  const mode = keep
    ? keep.allowanceMode
    : input.allowanceMode ?? (allowances.length ? 'own' : 'byStartDate');
  if (!(LANDLORD_ALLOWANCE_MODES as readonly string[]).includes(mode))
    throw fieldError(
      'landlordYear.allowanceMode',
      `"${mode}" is not an allowance spread (byStartDate or own). Nothing was changed.`
    );
  const allowanceMode = mode as LandlordAllowanceMode;
  if (allowanceMode === 'byStartDate' && allowances.length)
    throw fieldError(
      'landlordYear.allowances',
      'Pacioli’s spread (byStartDate) takes no amounts: it follows the leases from the earliest start. Give allowanceMode own with the amounts, or no amounts. Nothing was changed.'
    );
  if (allowanceMode === 'own' && !allowances.length)
    throw fieldError(
      'landlordYear.allowances',
      'Your own spread needs the amount per lease. Nothing was changed.'
    );
  const key = (
    s: Pick<LandlordYearSetupRow, 'filing' | 'allowanceMode' | 'allowances'>
  ) =>
    JSON.stringify([
      s.filing,
      s.allowanceMode,
      [...s.allowances]
        .map((a) => [a.lease, Number(a.amount)])
        .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    ]);
  if (inForce && key(inForce) === key({ filing, allowanceMode, allowances }))
    return { year, filing, allowanceMode, changed: false, actionId: null };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_landlord_year',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        year,
        filing,
        allowanceMode,
        allowances,
        before: inForce
          ? {
              filing: inForce.filing,
              allowanceMode: inForce.allowanceMode,
              allowances: inForce.allowances,
            }
          : null,
      },
    });
    const doc = fyo.doc.getNewDoc(LANDLORD_YEAR_SETUP, {
      year,
      filing,
      allowanceMode,
      approverId: input.approverId,
      reason: input.reason,
      actionId: id,
    });
    for (const a of allowances)
      await doc.append('allowances', {
        lease: a.lease,
        amount: fyo.pesa(a.amount),
      });
    await doc.sync();
    return id;
  });
  return { year, filing, allowanceMode, changed: true, actionId };
}

/* ------------------------------------------------------------------ */
/* The figures                                                         */
/* ------------------------------------------------------------------ */

const pct = (fyo: Fyo, m: Money, p: number) =>
  roundMoney(fyo, m.mul(p).div(100));
const ms = moneyToString;
const ddmmyyyy = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export function periodDays(year: number, period: LandlordPeriod) {
  if (period === 'H1') return { from: `${year}-01-01`, to: `${year}-06-30` };
  if (period === 'H2') return { from: `${year}-07-01`, to: `${year}-12-31` };
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

interface LeaseFigures {
  lease: LeaseRow;
  property: RentalPropertyRow;
  /** The owner's share of the rent, by half and for the year. */
  rent: { H1: Money; H2: Money; year: Money };
  compensation: { H1: Money; H2: Money; year: Money };
}

/**
 * The allowance each of the landlord's own leases deducts in each half:
 * the pool (1 billion less what the tenant-filed leases' contracts use)
 * goes first to the owner's amounts (each capped by its own), then what is
 * left to every lease in order of start, the first half before the second
 * (Decree 68 Art. 4(4)(a): "trừ tiếp cho đến khi trừ đủ"; 01/BĐS's carried
 * line). A lease never deducts more than its rent.
 *
 * An owner's amount counts for no more than its lease's rent in the year,
 * and an amount for a lease that is not one of the landlord's own (ended
 * before the year, or now tenant-filed) counts for nothing: what it can't
 * use goes to the by-start pool, so the choice changes where the tax is
 * paid, never how much (task hh5 verdict v1, item 1).
 */
export function spreadLandlordAllowance(
  fyo: Fyo,
  own: { name: string; H1: Money; H2: Money }[],
  pool: Money,
  caps: Map<string, Money> | null
): Map<string, { H1: Money; H2: Money }> {
  const out = new Map(
    own.map((l) => [l.name, { H1: fyo.pesa(0), H2: fyo.pesa(0) }])
  );
  const usable = caps
    ? new Map(
        own
          .filter((l) => caps.has(l.name))
          .map((l) => {
            const cap = caps.get(l.name)!;
            const rent = l.H1.add(l.H2);
            return [l.name, cap.gt(rent) ? rent : cap];
          })
      )
    : null;
  const capped = usable
    ? [...usable.values()].reduce((t, c) => t.add(c), fyo.pesa(0))
    : fyo.pesa(0);
  const pools = usable
    ? [
        { caps: usable, left: capped.gt(pool) ? pool : capped },
        { caps: null, left: capped.gt(pool) ? fyo.pesa(0) : pool.sub(capped) },
      ]
    : [{ caps: null, left: pool }];
  const capLeft = new Map(usable ? [...usable] : []);
  for (const half of ['H1', 'H2'] as const)
    for (const p of pools)
      for (const l of own) {
        if (!p.left.gt(0)) break;
        const got = out.get(l.name)!;
        const room = l[half].sub(got[half]);
        if (!room.gt(0)) continue;
        let take = room.gt(p.left) ? p.left : room;
        if (p.caps) {
          const c = capLeft.get(l.name) ?? fyo.pesa(0);
          if (!c.gt(0)) continue;
          if (take.gt(c)) take = c;
          capLeft.set(l.name, c.sub(take));
        }
        got[half] = got[half].add(take);
        p.left = p.left.sub(take);
      }
  return out;
}

export interface LandlordTaxInput {
  year: number;
  period?: LandlordPeriod;
}

export async function landlordTax(fyo: Fyo, input: LandlordTaxInput) {
  await requireLandlord(fyo, 'get_landlord_tax', 'Nothing was read.');
  const year = Number(input.year);
  requireLandlordYear('year', year);
  const period: LandlordPeriod = input.period ?? 'year';
  const setup = await landlordYearFor(fyo, year);
  const filing: LandlordFiling = setup?.filing ?? 'twice';
  const properties = new Map(
    (await listPropertyRows(fyo)).map((p) => [p.name, p])
  );
  const leases = (await listLeaseRows(fyo)).filter((l) => inYear(l, year));
  const zero = fyo.pesa(0);
  const H1 = periodDays(year, 'H1');
  const H2 = periodDays(year, 'H2');

  const figures: LeaseFigures[] = leases.map((lease) => {
    const property = properties.get(lease.property)!;
    const share = property.ownerShare;
    const rentIn = (d: { from: string; to: string }) =>
      roundMoney(
        fyo,
        ownerPart(fyo, leaseRentIn(fyo, lease, d.from, d.to), share)
      );
    const compIn = (d: { from: string; to: string }) =>
      roundMoney(
        fyo,
        ownerPart(fyo, leaseCompensationIn(fyo, lease, d.from, d.to), share)
      );
    const rent = { H1: rentIn(H1), H2: rentIn(H2), year: zero };
    rent.year = rent.H1.add(rent.H2);
    const compensation = { H1: compIn(H1), H2: compIn(H2), year: zero };
    compensation.year = compensation.H1.add(compensation.H2);
    return { lease, property, rent, compensation };
  });

  // The year's test: every lease, tenant-filed ones too (Art. 8(1)(b)),
  // compensation included (Art. 5(1)).
  const yearRevenue = figures.reduce(
    (t, f) => t.add(f.rent.year).add(f.compensation.year),
    zero
  );
  const threshold = fyo.pesa(LANDLORD_THRESHOLD.amount);
  const over = yearRevenue.gt(threshold);

  const own = figures.filter((f) => !f.lease.tenantFiles);
  const tenantFiled = figures.filter((f) => f.lease.tenantFiles);

  // The allowance: the tenants' contract amounts first (fixed by their
  // contracts, each at most its lease's rent), then the pool for the
  // landlord's own leases.
  const tenantUsed = new Map(
    tenantFiled.map((f) => {
      const c = fyo.pesa(f.lease.contractAllowance ?? '0');
      return [f.lease.name, c.gt(f.rent.year) ? f.rent.year : c];
    })
  );
  const contractsUsed = [...tenantUsed.values()].reduce(
    (t, v) => t.add(v),
    zero
  );
  const pool = contractsUsed.gt(threshold)
    ? zero
    : threshold.sub(contractsUsed);
  const chosen = setup?.allowanceMode === 'own';
  const caps = chosen
    ? new Map(setup.allowances.map((a) => [a.lease, fyo.pesa(a.amount)]))
    : null;
  const deducted = spreadLandlordAllowance(
    fyo,
    own.map((f) => ({ name: f.lease.name, H1: f.rent.H1, H2: f.rent.H2 })),
    pool,
    caps
  );

  const halves: LandlordPeriod[] = period === 'year' ? ['H1', 'H2'] : [period];
  const pick = (h: { H1: Money; H2: Money }) =>
    halves.reduce((t, k) => t.add(h[k as 'H1' | 'H2']), zero);

  // 01/BK-BĐS: one row per own lease.
  const rows = own.map((f, i) => {
    const rev = pick(f.rent);
    const ded = over ? pick(deducted.get(f.lease.name)!) : zero;
    const comp = pick(f.compensation);
    const vat = over ? pct(fyo, rev, LANDLORD_VAT_PERCENT) : zero;
    const pit = over
      ? pct(fyo, rev.sub(ded).add(comp), LANDLORD_PIT_PERCENT)
      : zero;
    const periods = leaseSchedule(fyo, f.lease);
    return {
      no: i + 1,
      lease: f.lease.name,
      tenant: f.lease.tenant,
      property: f.property.name,
      '04': f.property.address,
      '05': f.property.ward,
      '06': f.property.province,
      '07': f.lease.contractValue ?? ms(scheduleTotal(fyo, periods)),
      '08': { from: f.lease.fromDate, to: f.lease.toDate },
      '09': ms(rev),
      '10': ms(ded),
      '11': ms(comp),
      '12': ms(vat),
      '13': ms(pit),
      ownerShare: f.property.ownerShare,
      severalYears:
        f.lease.rentEvery > 12 ? { spread: f.lease.spreadPrepaid } : null,
    };
  });
  const sum = (k: '09' | '10' | '11' | '12' | '13') =>
    rows.reduce((t, r) => t.add(fyo.pesa(r[k])), zero);

  // 01/BĐS section A, by the form's formulas.
  const f10 = sum('09');
  const f11 = over ? sum('10') : zero;
  const f12 = over ? pct(fyo, f10, LANDLORD_VAT_PERCENT) : zero;
  const f13 = over ? pct(fyo, f10.sub(f11), LANDLORD_PIT_PERCENT) : zero;
  const f14 = sum('11');
  const f15 = over ? pct(fyo, f14, LANDLORD_PIT_PERCENT) : zero;
  const f16 = f13.add(f15);
  const f17 = zero;
  const f18 = f16.sub(f17);
  const f19 = f12.add(f18);

  // What is left to deduct after this period (the form's closing line):
  // with two filings, after the first half.
  const usedTo = (k: 'H1' | 'H2') =>
    [...deducted.values()].reduce(
      (t, d) => t.add(k === 'H1' ? d.H1 : d.H1.add(d.H2)),
      zero
    );
  const carried = over && period === 'H1' ? pool.sub(usedTo('H1')) : zero;

  // Payment by location (Art. 8(4)(d)).
  const byPlace = new Map<
    string,
    { province: string; ward: string | null; vat: Money; pit: Money }
  >();
  for (const r of rows) {
    const k = `${r['06']}|${r['05'] ?? ''}`;
    const cur = byPlace.get(k) ?? {
      province: r['06'],
      ward: r['05'],
      vat: zero,
      pit: zero,
    };
    cur.vat = cur.vat.add(fyo.pesa(r['12']));
    cur.pit = cur.pit.add(fyo.pesa(r['13']));
    byPlace.set(k, cur);
  }

  const notice = !over;
  // Once a year (or only a notice), every period's answer is due with the
  // year's return, 31 January next (Decree 68 Art. 8(3)(d)); twice, the
  // first half by 31 July (task hh5 verdict v1, item 2).
  const dueDay =
    notice || period !== 'H1' || filing === 'once'
      ? landlordDue(year, 'H2')
      : landlordDue(year, 'H1');
  const due = {
    date: dueDay,
    words: fillLandlordWords(
      notice ? LANDLORD_TAX_WORDS.under : LANDLORD_TAX_WORDS.due,
      { date: ddmmyyyy(dueDay), due: ddmmyyyy(dueDay) }
    ),
  };
  const payments = [...byPlace.values()]
    .sort(
      (a, b) =>
        a.province.localeCompare(b.province) ||
        String(a.ward).localeCompare(String(b.ward))
    )
    .map((p) => ({
      province: p.province,
      ward: p.ward,
      vat: ms(p.vat),
      pit: ms(p.pit),
      total: ms(p.vat.add(p.pit)),
      due: dueDay,
      budgetCodes: null,
    }));

  // The tenant-filed leases, apart: never on 01/BĐS.
  const tenants = tenantFiled.map((f) => {
    const used = tenantUsed.get(f.lease.name)!;
    return {
      lease: f.lease.name,
      tenant: f.lease.tenant,
      property: f.property.name,
      address: f.property.address,
      province: f.property.province,
      periodRent: ms(pick(f.rent)),
      yearRent: ms(f.rent.year),
      contractAllowance: f.lease.contractAllowance ?? '0',
      allowanceUsed: ms(used),
      tenantVat: ms(over ? pct(fyo, f.rent.year, LANDLORD_VAT_PERCENT) : zero),
      tenantPit: ms(
        over
          ? pct(
              fyo,
              f.rent.year.sub(used).add(f.compensation.year),
              LANDLORD_PIT_PERCENT
            )
          : zero
      ),
      due: 'by the rent’s payment periods, filed by the tenant on 01/TCKT with 02/BK-KTBĐS (Decree 68/2026 Art. 8(3)(đ); Circular 18/2026 Art. 4(2)(b))',
    };
  });

  const notes: { key: string; words: LandlordWords }[] = [];
  const note = (
    key: keyof typeof LANDLORD_TAX_WORDS,
    vars: Record<string, string | LandlordWords> = {}
  ) =>
    notes.push({
      key,
      words: fillLandlordWords(LANDLORD_TAX_WORDS[key], vars),
    });
  if (!setup) note('defaultFiling');
  if (over && own.length && !chosen) note('defaultAllowance');
  if (over && chosen) note('ownAllowance');
  if (carried.gt(0)) note('carried', { amount: groupDong(ms(carried)) });
  if (filing === 'once' && period !== 'year')
    note('onceAYear', { due: ddmmyyyy(landlordDue(year, 'year')) });
  if (tenants.length) note('tenantFiles');
  if (leases.some((l) => l.deposit)) note('deposit');
  if (figures.some((f) => f.property.ownerShare < 100)) note('ownerShare');
  // Product/UX hh5 ask 2 S3-4: each lease as the page names it, by its
  // property's address (with its appendix number when it is the owner's).
  const noOf = new Map(rows.map((r) => [r.lease, r.no]));
  const before = leases
    .filter((l) => l.fromDate < '2026-01-01')
    .map((l) => {
      const address = properties.get(l.property)?.address ?? l.name;
      const no = noOf.get(l.name);
      return no ? `[${String(no).padStart(2, '0')}] ${address}` : address;
    });
  if (before.length) note('before2026', { leases: before.join('; ') });
  note('registerKnown');

  return {
    year,
    period,
    span:
      period === 'year' ? periodDays(year, 'year') : periodDays(year, period),
    form: '01/BĐS',
    box: notice ? 'notice' : 'over',
    yearRevenue: ms(yearRevenue),
    threshold: { amount: ms(threshold), basis: LANDLORD_THRESHOLD.basis },
    over,
    filing: { value: filing, chosen: Boolean(setup) },
    allowance: {
      chosen,
      mode: setup?.allowanceMode ?? 'byStartDate',
      limit: ms(threshold),
      tenantContracts: ms(contractsUsed),
      pool: ms(pool),
      carriedToNext: ms(carried),
    },
    lines: {
      '10': ms(f10),
      '11': ms(f11),
      '12': ms(f12),
      '13': ms(f13),
      '14': ms(f14),
      '15': ms(f15),
      '16': ms(f16),
      '17': ms(f17),
      '18': ms(f18),
      '19': ms(f19),
    },
    appendix: {
      form: '01/BK-BĐS',
      rows,
      totals: {
        '14': ms(rows.reduce((t, r) => t.add(fyo.pesa(r['07'])), zero)),
        '15': ms(sum('09')),
        '16': ms(sum('10')),
        '17': ms(sum('11')),
        '18': ms(sum('12')),
        '19': ms(sum('13')),
        '20': ms(zero),
        '21': ms(sum('12')),
        '22': ms(sum('13')),
      },
    },
    payments,
    tenantFiled: tenants,
    due,
    rates: {
      vatPercent: LANDLORD_VAT_PERCENT,
      pitPercent: LANDLORD_PIT_PERCENT,
      bases: LANDLORD_RATE_BASES,
    },
    checks: [
      {
        key: 'appendixTiesToReturn',
        ok: sum('09').eq(f10) && sum('11').eq(f14),
        words:
          '01/BK-BĐS [15] = 01/BĐS [10] and [17] = [14]; [18]/[19] may differ from [12]/[13] by rounding per row',
      },
    ],
    notes,
    reading: LANDLORD_TAX_READING,
    sources: LANDLORD_TAX_SOURCES,
    preview: true as const,
  };
}

export type LandlordTaxResult = Awaited<ReturnType<typeof landlordTax>>;

/** The approver surface's read of the owner's choices (settings GET). */
export async function landlordYearSettings(fyo: Fyo, today: string) {
  if ((await storedOrganizationType(fyo)) !== 'landlord') return null;
  const year = Number(today.slice(0, 4));
  const inTable =
    `${year}-01-01` >= LANDLORD_TAX_CHECKED.from &&
    `${year}-12-31` <= LANDLORD_TAX_CHECKED.through;
  const setup = inTable ? await landlordYearFor(fyo, year) : null;
  const leases = (await listLeaseRows(fyo)).filter((l) => inYear(l, year));
  return {
    year,
    inTable,
    setup,
    history: inTable ? await landlordYearHistory(fyo, year) : [],
    leases: leases.map((l) => ({
      lease: l.name,
      property: l.property,
      tenant: l.tenant,
      tenantFiles: l.tenantFiles,
      contractAllowance: l.contractAllowance,
    })),
  };
}

/** The settings GET's block: `landlordYear` for a landlord, else nothing. */
export async function landlordYearSettingsBlock(fyo: Fyo, today: string) {
  const v = await landlordYearSettings(fyo, today);
  return v ? { landlordYear: v } : {};
}

/**
 * The landlord page's read (GET /api/view/landlord): the register, the
 * year's figures (the whole year and each half), and the owner's choices.
 * A year outside the table is said in `refusal`, not refused, so the
 * register still reads.
 */
export async function landlordView(fyo: Fyo, asked: number | null) {
  await requireLandlord(fyo, 'The landlord page', 'Nothing was read.');
  const today = await companyTodayOf(fyo);
  const year = asked ?? Number(today.slice(0, 4));
  const leases = await listLeaseRows(fyo);
  const properties = await listPropertyRows(fyo);
  let figures: Record<LandlordPeriod, LandlordTaxResult> | null = null;
  let refusal: { reason: string; words: LandlordWords } | null = null;
  try {
    figures = {
      year: await landlordTax(fyo, { year, period: 'year' }),
      H1: await landlordTax(fyo, { year, period: 'H1' }),
      H2: await landlordTax(fyo, { year, period: 'H2' }),
    };
  } catch (e) {
    const d = e instanceof AgentToolError ? e.details : undefined;
    if (d?.reason !== 'YEAR_NOT_IN_TABLE') throw e;
    refusal = { reason: 'YEAR_NOT_IN_TABLE', words: d.words as LandlordWords };
  }
  return {
    year,
    today,
    properties,
    leases: leases.map((l) => ({
      ...l,
      ...leaseSummary(fyo, l),
    })),
    figures,
    refusal,
    setup: await landlordYearSettings(fyo, `${year}-01-01`),
    preview: true as const,
  };
}

function leaseSummary(fyo: Fyo, l: LeaseRow) {
  const periods = leaseSchedule(fyo, l);
  return {
    contractValueUsed: l.contractValue ?? ms(scheduleTotal(fyo, periods)),
    severalYears: l.rentEvery > 12,
  };
}
