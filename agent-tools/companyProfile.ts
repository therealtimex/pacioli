/**
 * Task set1 (#129, plan-set1 with the lead's OK): what the company is, for
 * Settings' Company group, and the rules the owner and the agent share to
 * change it.
 *
 * **The tax code** is AccountingSettings.taxId (Vietnam's MST, the US EIN,
 * Singapore's UEN, Poland's NIP, Switzerland's), or India's `gstin`. One
 * rule per country, `checkTaxCode`, used by the owner's route (POST
 * /api/approvals/settings `companyTaxCode`) and the agent's
 * update_accounting_settings (`taxCode`, `ein`, `gstin`):
 * - Vietnam (Circular 86/2024/TT-BTC Art. 5): 10 digits, or 13 for a
 *   dependent unit (the 10, a hyphen, then 001–999). A household business
 *   may also use its owner's 12-digit personal identification number
 *   (Art. 5(5), from 1 July 2025; lead L-1: for organization type household
 *   only). Art. 5 calls the 10th digit a check digit but publishes no way to
 *   compute it, so none is checked (no invented checks).
 * - The US EIN: 9 digits, stored XX-XXXXXXX (unchanged from #91).
 * - India's GSTIN: gstinProblem (unchanged from #24).
 * - Poland's NIP: 10 digits whose last checks the others (weights 6 5 7 2 3
 *   4 5 6 7, mod 11; lead L-2), spaces and hyphens dropped.
 * - Singapore: setSgIdentifiers, unchanged (warn, never refuse; the owner's
 *   only, lead L-3).
 * - Any other country with the field: trimmed, no check.
 *
 * **Signed values.** An approved, unposted sales or purchase invoice signs
 * the company's address (#50); a Vietnamese sales invoice the e-invoice
 * sweep would issue also signs the seller's name, tax code and email (#114).
 * A change makes those approvals stale by the gate's own content rule;
 * nothing here lapses anything. `companyChangeLapses` counts them, so the
 * owner is told before Save.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { fiscalYearOf } from 'models/fiscalYear';
import { companyToday } from 'models/companyTimeZone';
import {
  chartOfType,
  organizationTypeDef,
  storedOrganizationType,
} from 'models/organizationType';
import { gstinProblem } from 'models/regionalModels/in/gstin';
import { ModelNameEnum } from 'models/types';
import { withdrawnCurrency } from 'utils/currency';
import type { WithdrawnCurrency } from 'utils/currency';
import { AgentToolError, fieldError } from './errors';
import { coverOf } from './lapse';
import { recordApproverAction } from './selfApproval';
import {
  setSgIdentifiers,
  sgIdentifiers,
  sgIdentifiersAvailable,
} from './sgIdentifiers';
import type { SgIdentifiersResult } from './sgIdentifiers';
import { companyContact, writeCompanyContact } from './tools/contacts';
import type { ContactIn, ContactOut } from './tools/contacts';

/** The tax code's name by country (what prints and the row's label). */
export const TAX_CODE_LABEL: Record<string, string> = {
  vn: 'MST',
  us: 'EIN',
  sg: 'UEN',
  in: 'GSTIN',
  pl: 'NIP',
};

/** A refusal's reason code per rule (a page words it in its language). */
export const TAX_CODE_REASON = {
  vn: 'TAX_CODE_VN_SHAPE',
  vnHousehold: 'TAX_CODE_VN_HOUSEHOLD_SHAPE',
  us: 'TAX_CODE_EIN_SHAPE',
  in: 'TAX_CODE_GSTIN_SHAPE',
  pl: 'TAX_CODE_NIP_SHAPE',
  plCheck: 'TAX_CODE_NIP_CHECK',
  sg: 'TAX_CODE_SG_OWNER_ONLY',
  none: 'TAX_CODE_NOT_AVAILABLE',
} as const;

const NOTHING = 'Nothing was changed.';

const fieldOf = (fyo: Fyo, f: string) =>
  !!fyo.schemaMap[ModelNameEnum.AccountingSettings]?.fields.some(
    (x) => x.fieldname === f
  );

export function countryCodeOf(fyo: Fyo): string {
  return String(fyo.singles.SystemSettings?.countryCode ?? '');
}

/** The field the company's tax code is stored in; null when it has none. */
export function taxCodeField(fyo: Fyo): 'taxId' | 'gstin' | null {
  if (countryCodeOf(fyo) === 'in')
    return fieldOf(fyo, 'gstin') ? 'gstin' : null;
  return fieldOf(fyo, 'taxId') ? 'taxId' : null;
}

/** NIP's check: the weighted sum of the first nine, mod 11, is the tenth. */
export function nipCheckDigitOk(digits: string): boolean {
  if (!/^\d{10}$/.test(digits)) return false;
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const sum = w.reduce((t, k, i) => t + k * Number(digits[i]), 0);
  const check = sum % 11;
  return check !== 10 && check === Number(digits[9]);
}

/**
 * The Vietnamese types whose tax code may be the owner's 12-digit personal
 * number: a household business (#112) and an individual landlord (#139,
 * task hh5), both individuals, not enterprises.
 */
export const PERSONAL_TAX_CODE_TYPES: readonly string[] = [
  'household',
  'landlord',
];

/**
 * The tax code as stored, or a refusal naming the format (VALIDATION_ERROR
 * on `field`, with `reason`). `household`: a Vietnamese household
 * business (the 12-digit personal number is accepted).
 */
export function checkTaxCode(
  country: string,
  raw: string,
  opts: { household?: boolean; field?: string } = {}
): string {
  const field = opts.field ?? 'taxCode';
  const refuse = (reason: string, words: string) =>
    fieldError(field, words, 'VALIDATION_ERROR', { reason });
  const v = raw.trim();
  if (country === 'vn') {
    const compact = v.replace(/\s+/g, '');
    const m = /^(\d{10})(?:-?(\d{3}))?$/.exec(compact);
    if (m && (m[2] === undefined || m[2] !== '000'))
      return m[2] ? `${m[1]}-${m[2]}` : m[1];
    if (opts.household && /^\d{12}$/.test(compact)) return compact;
    throw opts.household
      ? refuse(
          TAX_CODE_REASON.vnHousehold,
          `a Vietnamese tax code (MST) is 10 digits, 13 for a dependent unit (such as 0101234567 or 0101234567-001), or the owner's 12-digit personal identification number. ${NOTHING}`
        )
      : refuse(
          TAX_CODE_REASON.vn,
          `a Vietnamese tax code (MST) is 10 digits, or 13 for a dependent unit, such as 0101234567 or 0101234567-001. ${NOTHING}`
        );
  }
  if (country === 'us') {
    const digits = /^(\d{2})-?(\d{7})$/.exec(v);
    if (!digits)
      throw refuse(
        TAX_CODE_REASON.us,
        'an EIN is 9 digits, e.g. "12-3456789" (the hyphen is optional)'
      );
    return `${digits[1]}-${digits[2]}`;
  }
  if (country === 'in') {
    const problem = gstinProblem(v);
    if (problem) throw refuse(TAX_CODE_REASON.in, problem);
    return v.toUpperCase();
  }
  if (country === 'pl') {
    const digits = v.replace(/[\s-]/g, '');
    if (!/^\d{10}$/.test(digits))
      throw refuse(
        TAX_CODE_REASON.pl,
        `a NIP is 10 digits, such as 123-456-32-18. ${NOTHING}`
      );
    if (!nipCheckDigitOk(digits))
      throw refuse(
        TAX_CODE_REASON.plCheck,
        `this NIP's last digit doesn't match the others, so a digit is wrong: check it against the company's registration. ${NOTHING}`
      );
    return digits;
  }
  if (!v)
    throw refuse(
      TAX_CODE_REASON.none,
      `the tax code is empty (null clears it). ${NOTHING}`
    );
  return v;
}

export interface TaxCodeView {
  /** The country's name for it: MST, EIN, UEN, GSTIN, NIP, or null (say "Tax code"). */
  label: string | null;
  value: string | null;
  /** Singapore: the GST registration number beside the UEN. */
  gstRegistrationNumber?: string | null;
  /** Vietnam: a household business may use the 12-digit personal number. */
  household?: boolean;
}

async function singleValue(fyo: Fyo, parent: string, fieldname: string) {
  const rows = await fyo.db.getSingleValues({ fieldname, parent });
  const v = rows[0]?.value;
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

export async function taxCodeOf(fyo: Fyo): Promise<TaxCodeView | null> {
  const country = countryCodeOf(fyo);
  if (country === 'sg' && sgIdentifiersAvailable(fyo)) {
    const ids = await sgIdentifiers(fyo);
    return {
      label: TAX_CODE_LABEL.sg,
      value: ids?.uen ?? null,
      gstRegistrationNumber: ids?.gstRegistrationNumber ?? null,
    };
  }
  const field = taxCodeField(fyo);
  if (!field) return null;
  return {
    label: TAX_CODE_LABEL[country] ?? null,
    value: await singleValue(fyo, ModelNameEnum.AccountingSettings, field),
    ...(country === 'vn'
      ? {
          household: PERSONAL_TAX_CODE_TYPES.includes(
            (await storedOrganizationType(fyo)) ?? ''
          ),
        }
      : {}),
  };
}

/* ------------------------------------------------------------------ */
/* What a change makes stale                                           */
/* ------------------------------------------------------------------ */

export interface CompanyLapses {
  /** Approved, unposted invoices that sign the company's address. */
  address: number;
  /** Vietnamese sales invoices whose e-invoice block signs the tax code and email. */
  taxCode: number;
  email: number;
  /** …and the seller's name, when it is the company's name (no print name). */
  name: number;
}

/**
 * How many approvals (or batch items) that would post a draft now sign
 * each company value, so any change of it makes them stale. A cover whose
 * content was recorded before #50 (no companyAddress) doesn't sign the
 * address, and isn't counted for it.
 */
export async function companyChangeLapses(fyo: Fyo): Promise<CompanyLapses> {
  const out: CompanyLapses = { address: 0, taxCode: 0, email: 0, name: 0 };
  const printName = await singleValue(
    fyo,
    ModelNameEnum.PrintSettings,
    'companyName'
  );
  for (const schemaName of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ] as string[]) {
    const drafts = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { submitted: false, cancelled: false },
    })) as { name: string }[];
    for (const { name } of drafts) {
      const cover = await coverOf(fyo, schemaName, name);
      if (!cover) continue;
      if ('companyAddress' in cover.snapshot) out.address++;
      if (cover.snapshot.einvoice) {
        out.taxCode++;
        out.email++;
        if (!printName) out.name++;
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* The read                                                            */
/* ------------------------------------------------------------------ */

export interface CompanyProfile {
  name: string | null;
  country: string | null;
  countryCode: string;
  currency: string | null;
  /** #168 (task cur2): the currency is no longer in use, else null. */
  currencyWithdrawn: WithdrawnCurrency | null;
  /** The fiscal year today is in (the company's day). */
  fiscalYear: { start: string; end: string } | null;
  /** The chart chosen at setup (older companies without a saved name: null). */
  chart: string | null;
  taxCode: TaxCodeView | null;
  contact: ContactOut;
  lapses: CompanyLapses;
}

export async function companyProfile(fyo: Fyo): Promise<CompanyProfile> {
  const contact = await companyContact(fyo);
  const type = await storedOrganizationType(fyo);
  const def = type ? organizationTypeDef(type) : undefined;
  let fiscalYear: CompanyProfile['fiscalYear'] = null;
  try {
    const fy = await fiscalYearOf(fyo, await companyToday(fyo));
    fiscalYear = { start: fy.start, end: fy.end };
  } catch {
    fiscalYear = null;
  }
  return {
    name:
      (await singleValue(
        fyo,
        ModelNameEnum.AccountingSettings,
        'companyName'
      )) ?? contact.companyName,
    country: (fyo.singles.AccountingSettings?.country as string) || null,
    countryCode: countryCodeOf(fyo),
    currency: (fyo.singles.SystemSettings?.currency as string) || null,
    currencyWithdrawn: withdrawnCurrency(
      (fyo.singles.SystemSettings?.currency as string) || ''
    ),
    fiscalYear,
    chart: def
      ? chartOfType(def)
      : (fyo.singles.AccountingSettings?.chartOfAccounts as string) || null,
    taxCode: await taxCodeOf(fyo),
    contact: {
      email: contact.email,
      phone: contact.phone,
      address: contact.address,
    },
    lapses: await companyChangeLapses(fyo),
  };
}

/** GET settings: `company`. */
export async function companyProfileSettings(fyo: Fyo) {
  return { company: await companyProfile(fyo) };
}

/* ------------------------------------------------------------------ */
/* The owner's writes                                                  */
/* ------------------------------------------------------------------ */

type By = {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
};

export interface CompanyChangeResult {
  changed: boolean;
  actionId: string | null;
  /** Approvals the change made stale (0 when nothing changed). */
  lapsed: number;
  words: string;
}

const staleWords = (n: number) =>
  n === 0
    ? ''
    : n === 1
    ? ' 1 approved invoice now needs approval again.'
    : ` ${n} approved invoices now need approval again.`;

/**
 * The owner sets the tax code (null clears it). Singapore: the UEN and GST
 * registration number through setSgIdentifiers, unchanged.
 */
export async function setCompanyTaxCode(
  fyo: Fyo,
  input: { value?: string | null; gstRegistrationNumber?: string | null },
  by: By
): Promise<CompanyChangeResult & { sg?: SgIdentifiersResult }> {
  const country = countryCodeOf(fyo);
  if (country === 'sg' && sgIdentifiersAvailable(fyo)) {
    const sg = await setSgIdentifiers(
      fyo,
      {
        ...(input.value !== undefined ? { uen: input.value } : {}),
        ...(input.gstRegistrationNumber !== undefined
          ? { gstRegistrationNumber: input.gstRegistrationNumber }
          : {}),
      },
      by
    );
    return {
      changed: sg.changed,
      actionId: sg.actionId,
      lapsed: 0,
      words: sg.words,
      sg,
    };
  }
  const field = taxCodeField(fyo);
  if (!field)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `This company's country has no tax code field. ${NOTHING}`,
      { field: 'taxCode', reason: TAX_CODE_REASON.none }
    );
  if (input.value === undefined)
    throw fieldError('taxCode', 'give the tax code (null clears it)');
  const household =
    country === 'vn' &&
    PERSONAL_TAX_CODE_TYPES.includes((await storedOrganizationType(fyo)) ?? '');
  const next =
    input.value === null
      ? null
      : checkTaxCode(country, input.value, { household });
  const label = TAX_CODE_LABEL[country] ?? 'tax code';
  const before = await singleValue(
    fyo,
    ModelNameEnum.AccountingSettings,
    field
  );
  if (before === next)
    return {
      changed: false,
      actionId: null,
      lapsed: 0,
      words: `Nothing changed: the ${label} is already ${next ?? 'empty'}.`,
    };
  const lapsed = (await companyChangeLapses(fyo)).taxCode;
  const actionId = await withDbTransaction(fyo, async () => {
    await writeTaxCode(fyo, field, next);
    return recordApproverAction(fyo, {
      action: 'set_company_tax_code',
      approverId: by.approverId,
      approverKind: by.approverKind,
      reason: by.reason,
      detail: { field, label, before, after: next },
    });
  });
  return {
    changed: true,
    actionId,
    lapsed,
    words: `${
      next ? `Saved: the ${label} is ${next}.` : `The ${label} is cleared.`
    }${staleWords(lapsed)}`,
  };
}

/** One write of the tax code, for both paths (null deletes the row). */
export async function writeTaxCode(
  fyo: Fyo,
  field: 'taxId' | 'gstin',
  value: string | null
): Promise<void> {
  const doc = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await doc.set(field, value);
  await doc.sync();
  // A Single's field set to null keeps its stored row: delete it.
  if (value === null)
    await fyo.db.delete(ModelNameEnum.AccountingSettings, field);
}

/** The owner sets the address, email and phone: set_company_contact's write. */
export async function setCompanyContactByOwner(
  fyo: Fyo,
  input: ContactIn,
  by: By
): Promise<
  CompanyChangeResult & { contact: ContactOut; changedFields: string[] }
> {
  const lapses = await companyChangeLapses(fyo);
  const done = await writeCompanyContact(fyo, input, (before, after) =>
    recordApproverAction(fyo, {
      action: 'set_company_contact',
      approverId: by.approverId,
      approverKind: by.approverKind,
      reason: by.reason,
      detail: {
        before: {
          email: before.email,
          phone: before.phone,
          address: before.address?.formatted ?? null,
        },
        after: {
          email: after.email,
          phone: after.phone,
          address: after.address?.formatted ?? null,
        },
      },
    })
  );
  // The address goes stale on every cover that signs it; the email only on
  // the e-invoice ones (a subset of those, all sales invoices).
  const lapsed = done.changed.includes('address')
    ? lapses.address
    : done.changed.includes('email')
    ? lapses.email
    : 0;
  return {
    changed: done.changed.length > 0,
    changedFields: done.changed,
    actionId: done.recordId,
    lapsed,
    contact: {
      email: done.after.email,
      phone: done.after.phone,
      address: done.after.address,
    },
    words: done.changed.length
      ? `Saved.${staleWords(lapsed)}`
      : 'Nothing changed: these are the details already saved.',
  };
}
