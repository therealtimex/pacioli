/**
 * #107 and #98, part 1 (core r95): the organization's type, one field for
 * both countries (`AccountingSettings.organizationType`; agents and setup:
 * `organizationType`).
 *
 * - Vietnam: the accounting regime (chế độ kế toán). tt133 (Circular
 *   133/2016, Pacioli's pack today), tt99 (Circular 99/2025, #110), micro
 *   (Circular 58/2026, #116), household (Circular 152/2025, #112: TT133's
 *   chart underneath, hidden),
 *   cooperative (#113 C1: a preview on TT133's chart until Circular
 *   71/2024 is read).
 *   landlord (#139, task hh5: an individual renting out real estate, Law
 *   109/2025 Art. 7(4); neither an enterprise nor a household business, so
 *   TT133's chart underneath, hidden, and a lease register instead of
 *   books).
 * - The United States: the entity type. sole-proprietor (#99: the
 *   Standard chart, as c-corp, which the chart still reads as), partnership
 *   (#100), s-corp (#101: the Standard chart, shared), c-corp (today's
 *   Standard chart; #102 adds the 1120), nonprofit (the US nonprofit
 *   chart, #89), private-foundation (#105: the nonprofit chart, shared).
 * - Other countries: none (null).
 *
 * The type decides the chart. A type whose pack hasn't landed is refused,
 * at setup and as a change, naming the issue that brings it (lead r95: no
 * company half set up). Companies made before r95 read as their chart says
 * (`typeOfChart`), stored once when they are opened (`ensureOrganizationType`).
 *
 * #116 (116-1, tools r142): **the type is dated.** Each change made by an
 * approver adds an OrganizationTypeChange row (effectiveFrom, from, to);
 * the type on a day is the last row recorded that is in force on it
 * (`organizationTypeOn`), so a later decision overrides an earlier one
 * from its own date. A change into or out of `micro` (Circular 58/2026
 * Art. 4(3)–(4): the regime is kept for a whole fiscal year) takes effect
 * at the next fiscal year's start, or at this one's when nothing is posted
 * in it yet (agent-tools/organizationType.ts). A company with no row reads
 * its stored field, as before.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { toCalendarDate } from 'utils/dates';
import { findCOA, getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import { ModelNameEnum } from 'models/types';
import {
  US_HOA,
  US_NONPROFIT,
  reportingPack,
} from 'models/statements/packWords';

export const ORGANIZATION_TYPE_FIELD = 'organizationType';

/**
 * #105: a US private foundation (a non-operating one: it files Form 990-PF,
 * pays the excise tax on net investment income and makes the minimum
 * distribution). Private operating foundations, exempt operating
 * foundations and section 4947(a)(1) trusts aren't covered.
 */
export const PRIVATE_FOUNDATION = 'private-foundation';

/** Product/UX words-105 A5: the one place the gap is said. */
export const FOUNDATION_NOT_COVERED =
  'Not covered yet: private operating foundations, exempt operating foundations, and charitable trusts treated as foundations. For those, work with your US preparer.';

/** #110: the Circular 99/2025 chart's pack id (fixtures/verified/vn-tt99.json). */
export const VN_TT99 = 'vn-tt99';

export interface OrganizationTypeDef {
  value: string;
  label: string;
  /** The country it belongs to (SystemSettings.countryCode). */
  countryCode: 'vn' | 'us';
  /**
   * The chart it is set up with, by its pack id ('standard' for the
   * Standard chart); null: no pack yet.
   */
  chart:
    | 'standard'
    | 'vn'
    | typeof VN_TT99
    | typeof US_NONPROFIT
    | typeof US_HOA
    | null;
  /** The issue that brings its pack, when it has none yet. */
  issue: number | null;
  /**
   * #99: a type that shares another type's chart and is never the one that
   * chart reads as (`typeOfChart`): the sole proprietor is on the Standard
   * chart, which stays the C corporation's.
   */
  sharesChart?: true;
  /**
   * #116 and #112: the chart is kept underneath and is not the owner's to
   * work in. A micro-enterprise keeps Circular 58's books and a household
   * business Circular 152's, both views of TT133's ledger. The flag only
   * says so; the setup page and the pages read it.
   */
  hiddenChart?: boolean;
}

/**
 * In the order the setup page lists them. A chart's own type (and so
 * setup's default) is typeOfChart's: the first with that chart that does
 * not share it (sharesChart).
 */
export const ORGANIZATION_TYPES: readonly OrganizationTypeDef[] = [
  {
    value: 'tt133',
    label: 'Small or medium enterprise (Circular 133/2016)',
    countryCode: 'vn',
    chart: 'vn',
    issue: null,
  },
  {
    value: 'tt99',
    label: 'Enterprise on Circular 99/2025',
    countryCode: 'vn',
    chart: VN_TT99,
    issue: null,
  },
  {
    value: 'micro',
    label: 'Micro-enterprise (Circular 58/2026)',
    countryCode: 'vn',
    // #116 (116-1): TT133's chart underneath, hidden; the chart still reads
    // as tt133 (typeOfChart), so tt133 ↔ micro never changes the chart.
    chart: 'vn',
    issue: null,
    sharesChart: true,
    hiddenChart: true,
  },
  {
    value: 'household',
    label: 'Household business (Circular 152/2025)',
    countryCode: 'vn',
    // #112: TT133's chart underneath, hidden. It shares tt133's chart, so a
    // TT133 chart with no stored type reads as tt133 (typeOfChart), whatever
    // the list's order (core-dev reading v1 S3-1).
    chart: 'vn',
    issue: null,
    hiddenChart: true,
    sharesChart: true,
  },
  {
    value: 'landlord',
    label: 'Individual landlord (rents out real estate)',
    countryCode: 'vn',
    // #139 (task hh5, the lead's L-3): an individual renting out real estate
    // (lodging excluded) pays PIT on rent, Law 109/2025 Art. 7(4), and is
    // neither an enterprise nor a household business, so the household's
    // books aren't imposed. TT133's chart underneath, hidden and shared as
    // the household's; the lease register (agent-tools/landlordTax.ts) in
    // place of books.
    chart: 'vn',
    issue: null,
    hiddenChart: true,
    sharesChart: true,
  },
  {
    value: 'cooperative',
    label: 'Cooperative (preview)',
    countryCode: 'vn',
    // #113 C1 (core r139, the lead's L-1): a preview on TT133's chart,
    // shared as micro's, and not hidden: the cooperative works in TT133's
    // accounts. Its own accounts are made on first use
    // (models/cooperative/accounts.ts). Circular 71/2024's chart and
    // statements come with C6, once the text is read.
    chart: 'vn',
    issue: null,
    sharesChart: true,
  },
  {
    value: 'sole-proprietor',
    label: 'Sole proprietor or single-member LLC',
    countryCode: 'us',
    // #99: the Standard chart, with the Schedule C summary on it.
    chart: 'standard',
    issue: null,
    sharesChart: true,
  },
  {
    value: 'partnership',
    label: 'Partnership or multi-member LLC',
    countryCode: 'us',
    // #100 P1 (core r115): the Standard chart, shared as #99 and #101;
    // the partners' accounts are made with the first record of partners
    // (models/partnership/accounts.ts). Into or out of it only while
    // nothing is posted: a partnership is a new company for tax
    // (agent-tools/organizationType.ts, the lead's L-3).
    chart: 'standard',
    issue: null,
    sharesChart: true,
  },
  {
    value: 's-corp',
    label: 'S corporation',
    countryCode: 'us',
    // #101 part 1 (tools r152): the Standard chart, shared with the C
    // corporation (as #99's sole proprietor), so a C corporation that
    // elects S status changes type with no chart change; Shareholder
    // Distributions is made on first use (models/sCorp/accounts.ts).
    chart: 'standard',
    issue: null,
    sharesChart: true,
  },
  {
    value: 'c-corp',
    label: 'C corporation',
    countryCode: 'us',
    chart: 'standard',
    issue: null,
  },
  {
    value: 'hoa',
    label: 'Homeowners or condo association (HOA)',
    countryCode: 'us',
    // #104 P0 (plan-104.md; Product/UX words-104 W1): its own chart, whose
    // equity is fund balances, so into or out of it only while nothing is
    // posted, as the nonprofit's.
    chart: US_HOA,
    issue: null,
  },
  {
    value: 'nonprofit',
    label: 'Nonprofit',
    countryCode: 'us',
    chart: US_NONPROFIT,
    issue: null,
  },
  {
    value: PRIVATE_FOUNDATION,
    label: 'Private foundation (files Form 990-PF)',
    countryCode: 'us',
    // #105-1 (tools-dev, plan-105.md §1): the nonprofit chart, shared, so
    // a nonprofit chart with no stored type still reads as nonprofit; the
    // foundation's own accounts are made when it becomes one
    // (models/foundation/accounts.ts). Into or out of it from a fiscal
    // year's start (agent-tools/organizationType.ts).
    chart: US_NONPROFIT,
    issue: null,
    sharesChart: true,
  },
];

/** The types a country has (by its code), in order; [] for most. */
export function organizationTypesOf(
  countryCode: string
): OrganizationTypeDef[] {
  return ORGANIZATION_TYPES.filter((x) => x.countryCode === countryCode);
}

export function organizationTypeDef(
  value: string
): OrganizationTypeDef | undefined {
  return ORGANIZATION_TYPES.find((x) => x.value === value);
}

const standardChart = () => getCOAList()[0].name;

/** The chart's name a type is set up with; null: no pack yet. */
export function chartOfType(def: OrganizationTypeDef): string | null {
  if (!def.chart) return null;
  if (def.chart === 'standard') return standardChart();
  if (def.chart === 'vn')
    return (
      getCOAList().find((c) => c.countryCode === 'vn' && !c.pack)?.name ?? null
    );
  return findCOA(def.chart)?.name ?? null;
}

/** The type a chart is for, in a country; null when no type has it. */
export function typeOfChart(countryCode: string, chart: string): string | null {
  return (
    organizationTypesOf(countryCode).find(
      (x) => !x.sharesChart && chartOfType(x) === chart
    )?.value ?? null
  );
}

/** The country's default: the type of its default chart. */
export function defaultOrganizationType(
  countryCode: string,
  defaultChart: string
): string | null {
  return typeOfChart(countryCode, defaultChart);
}

/** The setup page's list for a country. */
export function offeredOrganizationTypes(countryCode: string) {
  return organizationTypesOf(countryCode).map((x) => ({
    value: x.value,
    label: x.label,
    available: x.chart !== null,
    chartOfAccounts: chartOfType(x),
    issue: x.issue,
    hiddenChart: Boolean(x.hiddenChart),
  }));
}

/** A refusal of a type, in words, with the reason's code. */
export class OrganizationTypeRefusal extends Error {
  field: 'organizationType' | 'chartOfAccounts';
  reason: 'UNKNOWN_TYPE' | 'PACK_NOT_YET' | 'CHART_MISMATCH';
  issue: number | null;
  constructor(
    field: OrganizationTypeRefusal['field'],
    reason: OrganizationTypeRefusal['reason'],
    message: string,
    issue: number | null = null
  ) {
    super(`${field}: ${message}`);
    this.name = 'OrganizationTypeRefusal';
    this.field = field;
    this.reason = reason;
    this.issue = issue;
  }
}

/**
 * The type given, checked for a country (by name and code): one of its
 * types, with a pack. `nothing` ends the words ("Nothing was set up.",
 * "Nothing was changed.").
 */
export function checkOrganizationType(
  country: { name: string; code: string },
  value: unknown,
  nothing: string
): OrganizationTypeDef {
  const own = organizationTypesOf(country.code);
  if (!own.length)
    throw new OrganizationTypeRefusal(
      'organizationType',
      'UNKNOWN_TYPE',
      `${country.name} has no organization types yet; leave it out. ${nothing}`
    );
  const def =
    typeof value === 'string'
      ? own.find((x) => x.value === value.trim())
      : undefined;
  if (!def)
    throw new OrganizationTypeRefusal(
      'organizationType',
      'UNKNOWN_TYPE',
      `"${String(value)}" is not an organization type for ${country.name} (${own
        .map((x) => x.value)
        .join(', ')}). ${nothing}`
    );
  if (!def.chart)
    throw new OrganizationTypeRefusal(
      'organizationType',
      'PACK_NOT_YET',
      `"${def.value}" (${
        def.label
      }) has no pack in Pacioli yet: it comes with #${String(
        def.issue
      )}. ${nothing}`,
      def.issue
    );
  return def;
}

/**
 * Setup's type and chart, from what was given: a type decides the chart (a
 * chart given with it must be the type's); without one, the chart decides
 * the type (null when no type has that chart).
 */
export function setupOrganizationType(
  country: { name: string; code: string },
  organizationType: unknown,
  chart: string
): { organizationType: string | null; chartOfAccounts: string } {
  if (organizationType === undefined || organizationType === null)
    return {
      organizationType: typeOfChart(country.code, chart),
      chartOfAccounts: chart,
    };
  const def = checkOrganizationType(
    country,
    organizationType,
    'Nothing was set up.'
  );
  return { organizationType: def.value, chartOfAccounts: chartOfType(def)! };
}

/** The field as stored: the type set at setup or by the last immediate change. */
async function storedField(fyo: Fyo): Promise<string | null> {
  const rows = await fyo.db.getSingleValues({
    fieldname: ORGANIZATION_TYPE_FIELD,
    parent: ModelNameEnum.AccountingSettings,
  });
  const value = rows[0]?.value;
  return typeof value === 'string' && value ? value : null;
}

/**
 * The company's type today (in its time zone), or null (none, or not set
 * yet): the stored field, or (#116) the dated changes' type on that day.
 */
export async function storedOrganizationType(fyo: Fyo): Promise<string | null> {
  return organizationTypeOn(fyo, await companyToday(fyo));
}

/* ------------------------------------------------------------------ */
/* #116: the dated type                                                */
/* ------------------------------------------------------------------ */

export const ORGANIZATION_TYPE_CHANGE = 'OrganizationTypeChange';

export interface OrganizationTypeChangeRow {
  effectiveFrom: string;
  fromType: string | null;
  toType: string;
  approverId: string;
  reason: string;
  actionId: string | null;
  /** The order it was recorded in (1, 2, …). */
  seq: number;
}

const dateString = (v: unknown) =>
  toCalendarDate(v as Date | string) ?? String(v ?? '').slice(0, 10);

/** Every change, in the order recorded. */
export async function organizationTypeHistory(
  fyo: Fyo
): Promise<OrganizationTypeChangeRow[]> {
  const rows = (await fyo.db.getAllRaw(ORGANIZATION_TYPE_CHANGE, {
    fields: [
      'name',
      'effectiveFrom',
      'fromType',
      'toType',
      'approverId',
      'reason',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      effectiveFrom: dateString(r.effectiveFrom),
      fromType: (r.fromType as string) || null,
      toType: String(r.toType),
      approverId: String(r.approverId ?? ''),
      reason: String(r.reason ?? ''),
      actionId: (r.actionId as string) || null,
      seq: Number(r.name),
    }))
    .sort((a, b) => a.seq - b.seq);
}

/**
 * The type on a day: the last change recorded that is in force on it
 * (effectiveFrom on or before it); before every change, the first one's
 * "from"; with none recorded, the stored field.
 */
export async function organizationTypeOn(
  fyo: Fyo,
  asOf: string
): Promise<string | null> {
  const history = await organizationTypeHistory(fyo);
  if (!history.length) return storedField(fyo);
  const inForce = history.filter((h) => h.effectiveFrom <= asOf).pop();
  if (inForce) return inForce.toType;
  const first = [...history].sort(
    (a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.seq - b.seq
  )[0];
  return first.fromType;
}

/** The calendar day before `day` (YYYY-MM-DD). */
function dayBefore(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

/**
 * The first day of the unbroken stretch in which the company has the type
 * it has on `asOf`: the latest day, on or before `asOf`, that a change took
 * effect while the day before had another type. Null when it has had that
 * type since before every change recorded (or none is recorded). For micro,
 * that day is a fiscal year's start (a change into micro takes effect at
 * one). tools r143 (the lead's call on verifier-2 r101 S3 2): what was set
 * for an earlier stretch doesn't carry into a later one.
 */
export async function typeStretchStartOn(
  fyo: Fyo,
  asOf: string
): Promise<string | null> {
  const history = await organizationTypeHistory(fyo);
  const type = await organizationTypeOn(fyo, asOf);
  const days = [
    ...new Set(
      history.map((h) => h.effectiveFrom).filter((day) => day <= asOf)
    ),
  ]
    .sort()
    .reverse();
  for (const day of days) {
    if ((await organizationTypeOn(fyo, dayBefore(day))) !== type) return day;
  }
  return null;
}

/** The change recorded for a later day than `today`, if one is waiting. */
export async function pendingOrganizationType(
  fyo: Fyo,
  today: string
): Promise<OrganizationTypeChangeRow | null> {
  const history = await organizationTypeHistory(fyo);
  const later = history.filter((h) => h.effectiveFrom > today).pop();
  if (!later) return null;
  // One that leaves the type as it is today (a change taken back) waits for
  // nothing.
  return (await organizationTypeOn(fyo, later.effectiveFrom)) ===
    (await organizationTypeOn(fyo, today))
    ? null
    : later;
}

/**
 * The first day of the fiscal year that contains `date`. core2 r163: from
 * models/fiscalYear (the one year model; a stated first year may be
 * longer or shorter than 12 months).
 */
export { fiscalYearStartOn, nextFiscalYearStartOn } from 'models/fiscalYear';

/** The company's country code (SystemSettings.countryCode). */
export async function companyCountryCode(fyo: Fyo): Promise<string> {
  const rows = await fyo.db.getSingleValues({
    fieldname: 'countryCode',
    parent: ModelNameEnum.SystemSettings,
  });
  return String(rows[0]?.value ?? '');
}

/**
 * A company made before r95: the type its chart is for. Vietnam: a chart
 * with 911 and 4212 (the TT133 pack, as the year-end close recognises it)
 * is tt133, or tt99 when it also has 332 (#110: Circular 99's own level-1
 * account, which TT133 has not); the Standard chart has no Vietnamese type. The United States:
 * the nonprofit pack is nonprofit, the homeowners' association pack (#104)
 * hoa; the only other US chart, the Standard one, is c-corp.
 */
export async function typeOfCompanyChart(fyo: Fyo): Promise<string | null> {
  const code = await companyCountryCode(fyo);
  if (code === 'vn') {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['accountNumber'],
      filters: {
        isGroup: false,
        accountNumber: ['in', ['911', '4212', '332']],
      },
    })) as { accountNumber: string }[];
    const has = new Set(rows.map((r) => r.accountNumber));
    if (!has.has('911') || !has.has('4212')) return null;
    return has.has('332') ? 'tt99' : 'tt133';
  }
  if (code === 'us') {
    const pack = await reportingPack(fyo);
    return pack === US_NONPROFIT
      ? 'nonprofit'
      : pack === US_HOA
      ? 'hoa'
      : 'c-corp';
  }
  return null;
}

/**
 * On opening a company (server/core.ts openCompany): one from before r95
 * gets the type its chart is for. It writes that one setting, and only when
 * it is unset and the chart has a type; nothing else moves.
 */
export async function ensureOrganizationType(fyo: Fyo): Promise<void> {
  if (await storedField(fyo)) return;
  const type = await typeOfCompanyChart(fyo);
  if (!type) return;
  await fyo.singles.AccountingSettings!.setAndSync(
    ORGANIZATION_TYPE_FIELD,
    type
  );
}
