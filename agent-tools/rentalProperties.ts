/**
 * Pacioli (#139, task hh5): the property master and the lease register.
 *
 * - **Properties** (RentalProperty): address, ward/city, province/state,
 *   the type, the owner's share and, per year, the days rented and of
 *   personal use. Any country: VN-6 reads it first; US-4 (Schedule E),
 *   SG-3, IN-4 and JP-3 reuse it.
 * - **Leases** (Lease): property, tenant, term, rent per period, how often
 *   it falls due, whether rent paid for several years is spread, whether
 *   the tenant files the tax for the landlord (Vietnam), the deposit, and
 *   penalties and compensation received.
 *
 * Master data: the agent records them with no approval, and each write
 * leaves an AuditRecord (RentalPropertyAdded/Changed, LeaseAdded/Changed)
 * with before and after. In a Vietnamese landlord company (organization
 * type landlord) lodging is refused: short stays are a business, not a
 * lease (Law 109/2025 Art. 7(4); regional/vnLandlordTax.ts).
 *
 * **The schedule** (`leaseSchedule`): periods start on the lease's first
 * day and every `rentEvery` months after it, each period's rent due on its
 * first day (Decree 68/2026 Art. 5(2)(đ): "số tiền bên thuê trả từng kỳ
 * theo hợp đồng thuê"). A last period cut short by the lease's end is
 * counted pro rata by days (Pacioli's default, VN-Q6 g). A period longer
 * than 12 months is rent paid in advance for several years: spread by days
 * over the days it covers, or taken when due (`spreadPrepaid`).
 */
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyCountryCode,
  storedOrganizationType,
} from 'models/organizationType';
import { getCurrencyMinorUnit } from 'utils/currency';
import {
  fillLandlordWords,
  LandlordWords,
  LANDLORD_TAX_WORDS,
  LANDLORD_THRESHOLD,
} from 'regional/vnLandlordTax';
import { recordConfigAudit } from './auditLog';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  validationError,
} from './errors';
import { companyCurrency } from './helpers';
import { moneyToString } from './money';

export const RENTAL_PROPERTY = 'RentalProperty';
export const LEASE = 'Lease';

export const PROPERTY_TYPES = [
  'house',
  'apartment',
  'shortTerm',
  'commercial',
  'land',
  'other',
] as const;
export type PropertyType = typeof PROPERTY_TYPES[number];

export const TENANT_KINDS = ['organization', 'individual'] as const;
export type TenantKind = typeof TENANT_KINDS[number];

/* ------------------------------------------------------------------ */
/* Days                                                                */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;
const utc = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The calendar day `n` days after `day` (n may be negative). */
export function addDays(day: string, n: number): string {
  return iso(utc(day) + n * DAY_MS);
}

/** Days from `a` to `b`, both counted (b on or after a; else 0). */
export function daysBetween(a: string, b: string): number {
  return b < a ? 0 : Math.round((utc(b) - utc(a)) / DAY_MS) + 1;
}

/**
 * `day` plus `months` months, from the same start each time so a 31st
 * doesn't drift: 2026-01-31 + 1 is 2026-02-28, + 2 is 2026-03-31.
 */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)
  ).getUTCDate();
  return iso(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))
  );
}

/* ------------------------------------------------------------------ */
/* The register's rows                                                 */
/* ------------------------------------------------------------------ */

export interface RentalPropertyRow {
  name: string;
  address: string;
  ward: string | null;
  province: string;
  countryCode: string | null;
  propertyType: PropertyType;
  /** The owner's share, in % (100 when not given). */
  ownerShare: number;
  days: { year: number; rentedDays: number; personalUseDays: number }[];
  disabled: boolean;
}

export interface LeaseRow {
  name: string;
  property: string;
  tenant: string;
  tenantKind: TenantKind;
  fromDate: string;
  toDate: string;
  rent: string;
  rentEvery: number;
  spreadPrepaid: boolean;
  contractValue: string | null;
  tenantFiles: boolean;
  contractAllowance: string | null;
  deposit: string | null;
  compensation: { date: string; amount: string; note: string | null }[];
  notes: string | null;
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
/**
 * A stored date as YYYY-MM-DD. A document's Date field is that day's local
 * midnight, so its local parts, not toISOString's UTC ones: east of UTC
 * (Vietnam, UTC+7) toISOString gives the day before (found on dtf's
 * TZ=Asia/Ho_Chi_Minh leg).
 */
const day = (v: unknown) => {
  if (!(v instanceof Date)) return str(v).slice(0, 10);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${v.getFullYear()}-${two(v.getMonth() + 1)}-${two(v.getDate())}`;
};
const money = (v: unknown) =>
  v instanceof Money
    ? moneyToString(v)
    : v === null || v === undefined || v === ''
    ? null
    : String(v);
const nonZero = (v: string | null) => (v && Number(v) !== 0 ? v : null);

export async function propertyRow(
  fyo: Fyo,
  name: string
): Promise<RentalPropertyRow> {
  const doc = await fyo.doc.getDoc(RENTAL_PROPERTY, name);
  return {
    name: str(doc.name),
    address: str(doc.address),
    ward: str(doc.ward) || null,
    province: str(doc.province),
    countryCode: str(doc.countryCode) || null,
    propertyType: doc.propertyType as PropertyType,
    ownerShare:
      doc.ownerShare === null || doc.ownerShare === undefined
        ? 100
        : Number(doc.ownerShare),
    days: ((doc.days ?? []) as Record<string, unknown>[]).map((r) => ({
      year: Number(r.year),
      rentedDays: Number(r.rentedDays ?? 0),
      personalUseDays: Number(r.personalUseDays ?? 0),
    })),
    disabled: Boolean(doc.disabled),
  };
}

export async function leaseRow(fyo: Fyo, name: string): Promise<LeaseRow> {
  const doc = await fyo.doc.getDoc(LEASE, name);
  return {
    name: str(doc.name),
    property: str(doc.property),
    tenant: str(doc.tenant),
    tenantKind: doc.tenantKind as TenantKind,
    fromDate: day(doc.fromDate),
    toDate: day(doc.toDate),
    rent: money(doc.rent) ?? '0',
    rentEvery: Number(doc.rentEvery ?? 1),
    spreadPrepaid: Boolean(doc.spreadPrepaid),
    contractValue: nonZero(money(doc.contractValue)),
    tenantFiles: Boolean(doc.tenantFiles),
    contractAllowance: doc.tenantFiles
      ? money(doc.contractAllowance) ?? '0'
      : null,
    deposit: nonZero(money(doc.deposit)),
    compensation: ((doc.compensation ?? []) as Record<string, unknown>[])
      .map((r) => ({
        date: day(r.date),
        amount: money(r.amount) ?? '0',
        note: str(r.note) || null,
      }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    notes: str(doc.notes) || null,
  };
}

/** Every property, by name. */
export async function listPropertyRows(fyo: Fyo): Promise<RentalPropertyRow[]> {
  const names = (
    (await fyo.db.getAllRaw(RENTAL_PROPERTY, { fields: ['name'] })) as {
      name: string;
    }[]
  )
    .map((r) => String(r.name))
    .sort((a, b) => a.localeCompare(b));
  const out: RentalPropertyRow[] = [];
  for (const n of names) out.push(await propertyRow(fyo, n));
  return out;
}

/** Every lease, by start, then by name (1, 2, …). */
export async function listLeaseRows(fyo: Fyo): Promise<LeaseRow[]> {
  const names = (
    (await fyo.db.getAllRaw(LEASE, { fields: ['name'] })) as { name: string }[]
  ).map((r) => String(r.name));
  const out: LeaseRow[] = [];
  for (const n of names) out.push(await leaseRow(fyo, n));
  return out.sort(leaseOrder);
}

export const leaseOrder = (a: LeaseRow, b: LeaseRow) =>
  a.fromDate.localeCompare(b.fromDate) ||
  Number(a.name) - Number(b.name) ||
  a.name.localeCompare(b.name);

/* ------------------------------------------------------------------ */
/* The schedule                                                        */
/* ------------------------------------------------------------------ */

export interface RentPeriod {
  /** The period's first day, when its rent falls due. */
  from: string;
  /** Its last day (the lease's end for a last period cut short). */
  to: string;
  /** The rent due for it (pro rata for a short last period). */
  amount: Money;
  /** Over 12 months: rent paid in advance for several years. */
  severalYears: boolean;
  /** Cut short by the lease's end. */
  short: boolean;
}

/** The currency's rounding: VND has no minor unit. */
export function roundMoney(fyo: Fyo, m: Money): Money {
  return m.clip(getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 0);
}

export function leaseSchedule(
  fyo: Fyo,
  lease: Pick<LeaseRow, 'fromDate' | 'toDate' | 'rent' | 'rentEvery'>
): RentPeriod[] {
  const out: RentPeriod[] = [];
  const rent = fyo.pesa(lease.rent);
  const every = Math.max(1, Math.floor(lease.rentEvery));
  for (let k = 0; ; k++) {
    const from = addMonths(lease.fromDate, k * every);
    if (from > lease.toDate) break;
    const nominalTo = addDays(addMonths(lease.fromDate, (k + 1) * every), -1);
    const short = nominalTo > lease.toDate;
    const to = short ? lease.toDate : nominalTo;
    const amount = short
      ? roundMoney(
          fyo,
          rent.mul(daysBetween(from, to)).div(daysBetween(from, nominalTo))
        )
      : rent;
    out.push({ from, to, amount, severalYears: every > 12, short });
    if (out.length > 2400) break; // 200 years of monthly rent: a guard.
  }
  return out;
}

/** The schedule's total: the contract value when none is given. */
export function scheduleTotal(fyo: Fyo, periods: RentPeriod[]): Money {
  return periods.reduce((t, p) => t.add(p.amount), fyo.pesa(0));
}

/**
 * The rent a lease brings in `from`..`to` (both counted), before the
 * owner's share: each period's rent in the window it falls due in, or,
 * for rent paid for several years with `spreadPrepaid`, its share by days
 * of the days it covers that fall in the window.
 */
export function leaseRentIn(
  fyo: Fyo,
  lease: Pick<
    LeaseRow,
    'fromDate' | 'toDate' | 'rent' | 'rentEvery' | 'spreadPrepaid'
  >,
  from: string,
  to: string
): Money {
  let total = fyo.pesa(0);
  for (const p of leaseSchedule(fyo, lease)) {
    if (p.severalYears && lease.spreadPrepaid) {
      const a = p.from > from ? p.from : from;
      const b = p.to < to ? p.to : to;
      const inside = daysBetween(a, b);
      if (!inside) continue;
      total = total.add(p.amount.mul(inside).div(daysBetween(p.from, p.to)));
    } else if (p.from >= from && p.from <= to) total = total.add(p.amount);
  }
  return total;
}

/** Penalties and compensation received in `from`..`to`. */
export function leaseCompensationIn(
  fyo: Fyo,
  lease: Pick<LeaseRow, 'compensation'>,
  from: string,
  to: string
): Money {
  return lease.compensation
    .filter((c) => c.date >= from && c.date <= to)
    .reduce((t, c) => t.add(fyo.pesa(c.amount)), fyo.pesa(0));
}

/** The owner's share of an amount (a property's %). */
export function ownerPart(fyo: Fyo, m: Money, share: number): Money {
  return share >= 100 ? m : m.mul(share).div(100);
}

/* ------------------------------------------------------------------ */
/* The rules                                                           */
/* ------------------------------------------------------------------ */

/** A Vietnamese landlord company (organization type landlord) today. */
export async function isVnLandlord(fyo: Fyo): Promise<boolean> {
  return (
    (await companyCountryCode(fyo)) === 'vn' &&
    (await storedOrganizationType(fyo)) === 'landlord'
  );
}

function refusedWords(
  field: string,
  words: LandlordWords,
  reason: string,
  code:
    | 'VALIDATION_ERROR'
    | 'BUSINESS_RULE_VIOLATION' = 'BUSINESS_RULE_VIOLATION'
) {
  return fieldError(field, words.en, code, { reason, words });
}

/** Lodging, refused in a Vietnamese landlord company. */
export function lodgingRefusal(field: string) {
  return refusedWords(field, LANDLORD_TAX_WORDS.lodging, 'LODGING_NOT_A_LEASE');
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export interface AuditCtx {
  key: string;
  agentId: string;
  reason: string;
  tool: string;
}

export interface PropertyInput {
  name: string;
  address?: string;
  ward?: string | null;
  province?: string;
  countryCode?: string | null;
  propertyType?: string;
  ownerShare?: string | null;
  days?:
    | { year: number; rentedDays?: number; personalUseDays?: number }[]
    | null;
  disabled?: boolean;
}

function checkPropertyInput(
  input: PropertyInput,
  issues: FieldIssue[],
  creating: boolean
) {
  for (const f of ['address', 'province'] as const) {
    const v = input[f];
    if (creating && (v === undefined || !String(v).trim()))
      issues.push({ field: f, message: `${f} is required` });
    else if (v !== undefined && !String(v).trim())
      issues.push({ field: f, message: `${f} can't be empty` });
  }
  if (creating && input.propertyType === undefined)
    issues.push({
      field: 'propertyType',
      message: `propertyType is required (${PROPERTY_TYPES.join(', ')})`,
    });
  if (
    input.propertyType !== undefined &&
    !(PROPERTY_TYPES as readonly string[]).includes(input.propertyType)
  )
    issues.push({
      field: 'propertyType',
      message: `"${
        input.propertyType
      }" is not a property type (${PROPERTY_TYPES.join(', ')})`,
    });
  if (input.ownerShare !== undefined && input.ownerShare !== null) {
    const n = Number(input.ownerShare);
    if (!/^\d{1,3}(\.\d{1,4})?$/.test(input.ownerShare) || !(n > 0) || n > 100)
      issues.push({
        field: 'ownerShare',
        message: `"${input.ownerShare}" is not a share: more than 0 and at most 100 (%), such as "50"`,
      });
  }
  const years = new Set<number>();
  for (const [i, r] of (input.days ?? []).entries()) {
    const yearDays = daysBetween(`${r.year}-01-01`, `${r.year}-12-31`);
    if (years.has(r.year))
      issues.push({
        field: `days[${i}].year`,
        message: `${r.year} is given twice`,
      });
    years.add(r.year);
    const rented = r.rentedDays ?? 0;
    const personal = r.personalUseDays ?? 0;
    if (rented < 0 || personal < 0 || rented + personal > yearDays)
      issues.push({
        field: `days[${i}]`,
        message: `the days rented and of personal use must be 0 or more and add up to at most ${yearDays} in ${r.year}`,
      });
  }
}

async function setPropertyFields(
  doc: Awaited<ReturnType<Fyo['doc']['getDoc']>>,
  input: PropertyInput
) {
  if (input.address !== undefined)
    await doc.set('address', input.address.trim());
  if (input.ward !== undefined) await doc.set('ward', input.ward?.trim() ?? '');
  if (input.province !== undefined)
    await doc.set('province', input.province.trim());
  if (input.countryCode !== undefined)
    await doc.set('countryCode', input.countryCode?.trim().toLowerCase() ?? '');
  if (input.propertyType !== undefined)
    await doc.set('propertyType', input.propertyType);
  if (input.ownerShare !== undefined)
    await doc.set(
      'ownerShare',
      input.ownerShare === null ? 100 : Number(input.ownerShare)
    );
  if (input.disabled !== undefined) await doc.set('disabled', input.disabled);
  if (input.days !== undefined) {
    await doc.set('days', []);
    for (const r of input.days ?? [])
      await doc.append('days', {
        year: r.year,
        rentedDays: r.rentedDays ?? 0,
        personalUseDays: r.personalUseDays ?? 0,
      });
  }
}

export async function createRentalProperty(
  fyo: Fyo,
  input: PropertyInput,
  audit: AuditCtx
) {
  const name = input.name.trim();
  const issues: FieldIssue[] = [];
  if (!name) issues.push({ field: 'name', message: 'name is required' });
  checkPropertyInput(input, issues, true);
  if (issues.length) throw validationError(issues);
  if (await fyo.db.exists(RENTAL_PROPERTY, name))
    throw new AgentToolError('CONFLICT', `Property "${name}" already exists`, {
      field: 'name',
      existing: await propertyRow(fyo, name),
    });
  if (input.propertyType === 'shortTerm' && (await isVnLandlord(fyo)))
    throw lodgingRefusal('propertyType');
  const doc = fyo.doc.getNewDoc(RENTAL_PROPERTY, { name }, false);
  await doc.set('name', name);
  await setPropertyFields(doc, {
    ...input,
    countryCode: input.countryCode ?? (await companyCountryCode(fyo)),
    ownerShare: input.ownerShare ?? null,
  });
  return withDbTransaction(fyo, async () => {
    await doc.sync();
    const after = await propertyRow(fyo, name);
    const auditRecord = await recordConfigAudit(fyo, {
      tool: audit.tool,
      kind: 'RentalPropertyAdded',
      key: audit.key,
      agentId: audit.agentId,
      reason: audit.reason,
      targetType: RENTAL_PROPERTY,
      targetName: name,
      before: null,
      after,
    });
    return { property: after, auditRecord };
  });
}

export async function updateRentalProperty(
  fyo: Fyo,
  input: PropertyInput,
  audit: AuditCtx
) {
  const name = input.name.trim();
  if (!(await fyo.db.exists(RENTAL_PROPERTY, name)))
    throw fieldError('name', `Property "${name}" does not exist`, 'NOT_FOUND');
  const issues: FieldIssue[] = [];
  checkPropertyInput(input, issues, false);
  if (issues.length) throw validationError(issues);
  if (input.propertyType === 'shortTerm' && (await isVnLandlord(fyo)))
    throw lodgingRefusal('propertyType');
  const before = await propertyRow(fyo, name);
  const doc = await fyo.doc.getDoc(RENTAL_PROPERTY, name);
  await setPropertyFields(doc, input);
  return withDbTransaction(fyo, async () => {
    await doc.sync();
    const after = await propertyRow(fyo, name);
    if (JSON.stringify(before) === JSON.stringify(after))
      return {
        property: after,
        before,
        after,
        changed: false,
        auditRecord: null,
      };
    const auditRecord = await recordConfigAudit(fyo, {
      tool: audit.tool,
      kind: 'RentalPropertyChanged',
      key: audit.key,
      agentId: audit.agentId,
      reason: audit.reason,
      targetType: RENTAL_PROPERTY,
      targetName: name,
      before,
      after,
    });
    return { property: after, before, after, changed: true, auditRecord };
  });
}

export interface LeaseInput {
  property?: string;
  tenant?: string;
  tenantKind?: string;
  fromDate?: string;
  toDate?: string;
  rent?: string;
  rentEvery?: number;
  spreadPrepaid?: boolean;
  contractValue?: string | null;
  tenantFiles?: boolean;
  contractAllowance?: string | null;
  deposit?: string | null;
  notes?: string | null;
  /** The agent's statement that the lease is for short stays (lodging). */
  lodging?: boolean;
}

/** A lease, as it would be with `input` applied, checked whole. */
async function checkLease(
  fyo: Fyo,
  next: LeaseRow,
  input: LeaseInput,
  self: string | null
) {
  const issues: FieldIssue[] = [];
  const vnLandlord = await isVnLandlord(fyo);
  if (input.lodging && vnLandlord) throw lodgingRefusal('lodging');
  if (!next.property)
    issues.push({ field: 'property', message: 'property is required' });
  else if (!(await fyo.db.exists(RENTAL_PROPERTY, next.property)))
    issues.push({
      field: 'property',
      message: `Property "${next.property}" does not exist; record it with create_rental_property`,
    });
  if (!next.tenant)
    issues.push({ field: 'tenant', message: 'tenant is required' });
  else {
    const party = (await fyo.db.exists('Party', next.tenant))
      ? await fyo.doc.getDoc('Party', next.tenant)
      : null;
    if (!party)
      issues.push({
        field: 'tenant',
        message: `Party "${next.tenant}" does not exist; create the tenant as a customer first`,
      });
    else if (!['Customer', 'Both'].includes(String(party.role)))
      issues.push({
        field: 'tenant',
        message: `"${next.tenant}" is a ${String(
          party.role
        )}, not a customer: a tenant is a customer (Party role Customer or Both)`,
      });
  }
  if (!(TENANT_KINDS as readonly string[]).includes(next.tenantKind))
    issues.push({
      field: 'tenantKind',
      message: 'tenantKind is required: organization or individual',
    });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next.fromDate))
    issues.push({ field: 'fromDate', message: 'fromDate is required' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next.toDate))
    issues.push({ field: 'toDate', message: 'toDate is required' });
  else if (next.toDate < next.fromDate)
    issues.push({
      field: 'toDate',
      message: `the lease ends (${next.toDate}) before it starts (${next.fromDate})`,
    });
  if (!(Number(next.rent) > 0))
    issues.push({ field: 'rent', message: 'rent must be greater than zero' });
  if (
    !Number.isInteger(next.rentEvery) ||
    next.rentEvery < 1 ||
    next.rentEvery > 120
  )
    issues.push({
      field: 'rentEvery',
      message:
        'rentEvery is a whole number of months, 1 to 120 (1 monthly, 3 quarterly, 12 yearly; more is rent paid for several years)',
    });
  if (issues.length) throw validationError(issues);

  const property = await propertyRow(fyo, next.property);
  if (property.disabled)
    throw fieldError(
      'property',
      `Property "${next.property}" is disabled; enable it first. Nothing was saved.`
    );
  if (vnLandlord && property.propertyType === 'shortTerm')
    throw lodgingRefusal('property');
  if (next.tenantFiles && next.tenantKind !== 'organization')
    throw refusedWords(
      'tenantFiles',
      LANDLORD_TAX_WORDS.individualTenant,
      'INDIVIDUAL_TENANT_CANNOT_FILE'
    );
  if (!next.tenantFiles && nonZero(next.contractAllowance))
    throw fieldError(
      'contractAllowance',
      'contractAllowance is the amount a lease the tenant files for says is deducted (Decree 68/2026 Art. 4(4)(b)); this lease has tenantFiles false. Nothing was saved.'
    );
  if (vnLandlord && next.tenantFiles) {
    // Decree 68 Art. 4(4): at most 1 billion a year over all leases; the
    // tenant-filed leases' amounts are fixed by their contracts.
    const limit = fyo.pesa(LANDLORD_THRESHOLD.amount);
    const others = (await listLeaseRows(fyo)).filter(
      (l) => l.tenantFiles && l.name !== self
    );
    const fromYear = Number(next.fromDate.slice(0, 4));
    const toYear = Number(next.toDate.slice(0, 4));
    for (let y = fromYear; y <= toYear; y++) {
      const a = `${y}-01-01`;
      const b = `${y}-12-31`;
      const total = [next, ...others]
        .filter((l) => l.fromDate <= b && l.toDate >= a)
        .reduce(
          (t, l) => t.add(fyo.pesa(l.contractAllowance ?? '0')),
          fyo.pesa(0)
        );
      if (total.gt(limit)) {
        const words = fillLandlordWords(LANDLORD_TAX_WORDS.overAllowance, {
          total: moneyToString(total),
        });
        throw fieldError(
          'contractAllowance',
          `${words.en} (${y})`,
          'VALIDATION_ERROR',
          {
            reason: 'ALLOWANCE_OVER_LIMIT',
            year: y,
            words,
          }
        );
      }
    }
  }
}

async function setLeaseFields(
  fyo: Fyo,
  doc: Awaited<ReturnType<Fyo['doc']['getDoc']>>,
  next: LeaseRow
) {
  await doc.set('property', next.property);
  await doc.set('tenant', next.tenant);
  await doc.set('tenantKind', next.tenantKind);
  await doc.set('fromDate', next.fromDate);
  await doc.set('toDate', next.toDate);
  await doc.set('rent', fyo.pesa(next.rent));
  await doc.set('rentEvery', next.rentEvery);
  await doc.set('spreadPrepaid', next.spreadPrepaid);
  await doc.set('contractValue', fyo.pesa(next.contractValue ?? '0'));
  await doc.set('tenantFiles', next.tenantFiles);
  await doc.set('contractAllowance', fyo.pesa(next.contractAllowance ?? '0'));
  await doc.set('deposit', fyo.pesa(next.deposit ?? '0'));
  await doc.set('notes', next.notes ?? '');
}

function applyLease(base: LeaseRow, input: LeaseInput): LeaseRow {
  const pick = <K extends keyof LeaseInput & keyof LeaseRow>(k: K) =>
    (input[k] === undefined ? base[k] : input[k]) as LeaseRow[K];
  return {
    ...base,
    property: pick('property')?.trim() ?? '',
    tenant: pick('tenant')?.trim() ?? '',
    tenantKind: pick('tenantKind'),
    fromDate: pick('fromDate'),
    toDate: pick('toDate'),
    rent: pick('rent'),
    rentEvery: pick('rentEvery'),
    spreadPrepaid: pick('spreadPrepaid'),
    contractValue: pick('contractValue'),
    tenantFiles: pick('tenantFiles'),
    contractAllowance: pick('contractAllowance'),
    deposit: pick('deposit'),
    notes: pick('notes'),
  };
}

const EMPTY_LEASE: LeaseRow = {
  name: '',
  property: '',
  tenant: '',
  tenantKind: '' as TenantKind,
  fromDate: '',
  toDate: '',
  rent: '0',
  rentEvery: 1,
  spreadPrepaid: true,
  contractValue: null,
  tenantFiles: false,
  contractAllowance: null,
  deposit: null,
  compensation: [],
  notes: null,
};

export async function createLease(
  fyo: Fyo,
  input: LeaseInput,
  audit: AuditCtx
) {
  const next = applyLease(EMPTY_LEASE, input);
  await checkLease(fyo, next, input, null);
  const doc = fyo.doc.getNewDoc(LEASE, {}, false);
  await setLeaseFields(fyo, doc, next);
  return withDbTransaction(fyo, async () => {
    await doc.sync();
    const name = String(doc.name);
    const after = await leaseRow(fyo, name);
    const auditRecord = await recordConfigAudit(fyo, {
      tool: audit.tool,
      kind: 'LeaseAdded',
      key: audit.key,
      agentId: audit.agentId,
      reason: audit.reason,
      targetType: LEASE,
      targetName: name,
      before: null,
      after,
    });
    return { lease: after, auditRecord };
  });
}

export async function updateLease(
  fyo: Fyo,
  name: string,
  input: LeaseInput,
  audit: AuditCtx,
  compensation?: { date: string; amount: string; note?: string | null }
) {
  if (!(await fyo.db.exists(LEASE, name)))
    throw fieldError('lease', `Lease "${name}" does not exist`, 'NOT_FOUND');
  const before = await leaseRow(fyo, name);
  const next = applyLease(before, input);
  next.name = name;
  await checkLease(fyo, next, input, name);
  if (compensation) {
    if (
      compensation.date < before.fromDate ||
      compensation.date > addDays(before.toDate, 366)
    )
      throw fieldError(
        'date',
        `The lease runs ${before.fromDate}–${before.toDate}; compensation is received under it, from its start to a year after its end. Nothing was saved.`
      );
  }
  const doc = await fyo.doc.getDoc(LEASE, name);
  await setLeaseFields(fyo, doc, next);
  if (compensation)
    await doc.append('compensation', {
      date: compensation.date,
      amount: fyo.pesa(compensation.amount),
      note: compensation.note ?? '',
    });
  return withDbTransaction(fyo, async () => {
    await doc.sync();
    const after = await leaseRow(fyo, name);
    if (JSON.stringify(before) === JSON.stringify(after))
      return { lease: after, before, after, changed: false, auditRecord: null };
    const auditRecord = await recordConfigAudit(fyo, {
      tool: audit.tool,
      kind: 'LeaseChanged',
      key: audit.key,
      agentId: audit.agentId,
      reason: audit.reason,
      targetType: LEASE,
      targetName: name,
      before,
      after,
    });
    return { lease: after, before, after, changed: true, auditRecord };
  });
}

/** A lease as the tools show it: with its schedule's total and periods. */
export function leaseView(fyo: Fyo, lease: LeaseRow) {
  const periods = leaseSchedule(fyo, lease);
  return {
    ...lease,
    contractValueUsed:
      lease.contractValue ?? moneyToString(scheduleTotal(fyo, periods)),
    periods: periods.length,
    severalYears: lease.rentEvery > 12,
    lastPeriodShort: periods.some((p) => p.short),
  };
}
