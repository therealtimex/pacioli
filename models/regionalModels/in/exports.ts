/**
 * Pacioli (#52, lead core-task r43/r44): India exports, guarded in the core.
 *
 * A sales invoice says whether it is an export (`gstExport`): `WPAY` with
 * IGST paid, `WOPAY` under a letter of undertaking (LUT) or bond, empty for
 * any other sale. The invoice decides; the register and the returns follow
 * it (reports/in). At submit, whatever makes the invoice (an agent tool, a
 * CSV import, the UI), an export is refused unless:
 *
 * - **EXPORT_ADDRESS_NOT_FOREIGN:** its billing address, as it will post
 *   (the party address snapshot, #50), names a country, and not India. A
 *   bill-to India / ship-to abroad (merchant) export is refused as an
 *   export until a CA answers (plan Q1).
 * - **EXPORT_TAX_MISMATCH:** every line has a tax template, none charges
 *   CGST or SGST/UTGST (an export is inter-state, IGST Act s.7(5)(a)), and:
 *   under WOPAY every rate is 0 (IGST-0, Exempt-IGST-0); under WPAY the
 *   line charges IGST above 0. The heads are the register's (gstHeadMap).
 * - **EXPORT_LUT_MISSING:** under WOPAY, a LUT in AccountingSettings'
 *   `exportLuts` is valid on the invoice's date (plan Q4: refused, not
 *   warned).
 * - **EXPORT_RETURN_MISMATCH:** a credit or debit note carries the
 *   `gstExport` of the invoice it returns (both ways), so it lands in the
 *   same tables. A note isn't checked against the LUT: its invoice was.
 *
 * A foreign billing address without `gstExport` posts (a supply in India
 * to a foreign party is possible); the register flags it instead.
 *
 * Nothing here posts or writes. `assertExportPostable` is exported so a
 * request for approval can refuse before a Human decides (agent-tools,
 * step 5), as the submit does.
 */
import { companyTodaySync } from 'models/companyTimeZone';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import {
  parseAddressSnapshot,
  partyAddressSnapshotFormula,
} from 'models/baseModels/Invoice/addressSnapshot';
import { ModelNameEnum } from 'models/types';
import { gstHeadMap } from './gstHeads';
import { toCalendarDate } from 'utils/dates';

export type GstExportType = 'WPAY' | 'WOPAY';
export const GST_EXPORT_TYPES: readonly GstExportType[] = ['WPAY', 'WOPAY'];

export const EXPORT_CODES = [
  'EXPORT_ADDRESS_NOT_FOREIGN',
  'EXPORT_TAX_MISMATCH',
  'EXPORT_LUT_MISSING',
  'EXPORT_RETURN_MISMATCH',
  'SHIPPING_BILL_EXISTS',
  'SHIPPING_BILL_INVOICE_INVALID',
  'SHIPPING_BILL_PORT_CODE_INVALID',
  'SHIPPING_BILL_ON_INVOICE',
] as const;
export type ExportCode = typeof EXPORT_CODES[number];

export class ExportError extends ValidationError {
  constructor(public readonly code: ExportCode, message: string) {
    super(message);
    this.name = 'ExportError';
  }
}

/**
 * Whether the company is India's, so it has the export tables
 * (`ShippingBill`, `ExportLut`) and `SalesInvoice.gstExport`: only India's
 * regional schemas add them. Code that reaches them asks this first, so a
 * company elsewhere never queries a table it doesn't have (lead r45 3).
 */
export function hasIndiaExports(fyo: Fyo): boolean {
  return Boolean(
    fyo.schemaMap[ModelNameEnum.ShippingBill] && fyo.schemaMap.ExportLut
  );
}

/** The export type a value names, or null (not an export). */
export function exportTypeOf(value: unknown): GstExportType | null {
  return GST_EXPORT_TYPES.includes(value as GstExportType)
    ? (value as GstExportType)
    : null;
}

/** A country named and not India (the address's `country`, as stored). */
export function isForeignCountry(country: unknown): boolean {
  return (
    typeof country === 'string' &&
    country.trim() !== '' &&
    country.trim().toLowerCase() !== 'india'
  );
}

/** The country of the party's billing address (its Address), or null. */
export async function partyCountryOf(
  fyo: Fyo,
  party: unknown
): Promise<string | null> {
  if (typeof party !== 'string' || !party) return null;
  const address = await fyo.getValue(ModelNameEnum.Party, party, 'address');
  if (typeof address !== 'string' || !address) return null;
  const country = await fyo.getValue(ModelNameEnum.Address, address, 'country');
  return typeof country === 'string' && country ? country : null;
}

/**
 * What a new sales invoice to `party` should carry in `gstExport`: the
 * company's default export type (AccountingSettings.defaultExportType) when
 * the party's billing address is abroad, else null. For the tools that make
 * drafts (step 5); the person drafting can change it.
 */
export async function defaultGstExportFor(
  fyo: Fyo,
  party: unknown
): Promise<GstExportType | null> {
  if (!hasIndiaExports(fyo)) return null;
  if (!isForeignCountry(await partyCountryOf(fyo, party))) return null;
  return exportTypeOf(
    await fyo.getValue(
      ModelNameEnum.AccountingSettings,
      ModelNameEnum.AccountingSettings,
      'defaultExportType'
    )
  );
}

export interface ExportLutRow {
  arn: string;
  fromDate: string;
  toDate: string;
}

/** The company's LUTs (AccountingSettings.exportLuts), as calendar dates. */
export async function exportLutsOf(fyo: Fyo): Promise<ExportLutRow[]> {
  if (!hasIndiaExports(fyo)) return [];
  const rows = (await fyo.db.getAllRaw('ExportLut', {
    fields: ['arn', 'fromDate', 'toDate'],
    filters: {
      parent: ModelNameEnum.AccountingSettings,
      parentFieldname: 'exportLuts',
    },
    orderBy: 'fromDate',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      arn: String(r.arn ?? ''),
      fromDate: toCalendarDate(r.fromDate as string) ?? '',
      toDate: toCalendarDate(r.toDate as string) ?? '',
    }))
    .filter((r) => r.arn && r.fromDate && r.toDate);
}

/** The LUT valid on `date` (YYYY-MM-DD, both ends inclusive), if any. */
export async function lutValidOn(
  fyo: Fyo,
  date: string
): Promise<ExportLutRow | null> {
  return (
    (await exportLutsOf(fyo)).find(
      (l) => l.fromDate <= date && date <= l.toDate
    ) ?? null
  );
}

/**
 * Refuses (ExportError) an export sales invoice that may not post as it
 * stands; nothing for an invoice that isn't an export (and whose note, if
 * a note, returns no export). Read-only.
 */
export async function assertExportPostable(doc: Doc): Promise<void> {
  if (doc.schemaName !== ModelNameEnum.SalesInvoice) return;
  const fyo = doc.fyo;
  if (!hasIndiaExports(fyo)) return;
  const type = exportTypeOf(doc.gstExport);
  const label = doc.name ?? 'This invoice';

  if (doc.isReturn && doc.returnAgainst) {
    const against = exportTypeOf(
      await fyo.getValue(
        ModelNameEnum.SalesInvoice,
        doc.returnAgainst as string,
        'gstExport'
      )
    );
    if (against !== type) {
      throw new ExportError(
        'EXPORT_RETURN_MISMATCH',
        `${label} returns ${String(doc.returnAgainst)}, ${
          against ? `an export (${against})` : 'not an export'
        }, but its gstExport is ${
          type ?? 'empty'
        }: a note carries its invoice's gstExport, so the returns report them in the same table. Set gstExport to ${
          against ?? 'empty'
        }.`
      );
    }
  }
  if (!type) return;

  // The billing address the invoice will post with (#50): the live address
  // while a draft, the snapshot once stored as submitted.
  const formula = await partyAddressSnapshotFormula(doc);
  const snapshot = parseAddressSnapshot(
    formula === undefined ? doc.partyAddressSnapshot : formula
  );
  if (!isForeignCountry(snapshot?.country)) {
    throw new ExportError(
      'EXPORT_ADDRESS_NOT_FOREIGN',
      `${label} is marked an export (gstExport ${type}), but ${String(
        doc.party
      )}'s billing address ${
        snapshot
          ? snapshot.country
            ? `is in ${snapshot.country}`
            : 'names no country'
          : 'is not set'
      }. An export (GSTR-1 table 6A) goes to a customer whose billing address is outside India: give the party its foreign address, or clear gstExport for a supply in India.`
    );
  }

  const heads = await gstHeadMap(fyo);
  const details = new Map<string, { account: string; rate: number }[]>();
  const detailsOf = async (template: string) => {
    if (!details.has(template)) {
      const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
        fields: ['account', 'rate'],
        filters: { parent: template },
      })) as { account: string; rate: unknown }[];
      details.set(
        template,
        rows.map((r) => ({ account: r.account, rate: Number(r.rate ?? 0) }))
      );
    }
    return details.get(template)!;
  };
  for (const [i, line] of ((doc.items ?? []) as Doc[]).entries()) {
    const template = line.tax as string | undefined;
    const where = `Row ${i + 1} (${String(line.item)})`;
    const want =
      type === 'WOPAY'
        ? 'IGST at 0% (IGST-0) or an exempt template (Exempt-IGST-0)'
        : 'IGST above 0%';
    if (!template) {
      throw new ExportError(
        'EXPORT_TAX_MISMATCH',
        `${where} has no tax template; an export under ${type} needs ${want}.`
      );
    }
    const rows = await detailsOf(template);
    const onState = rows.filter((r) => {
      const h = heads.get(r.account);
      return h === 'cgst' || h === 'sgst';
    });
    if (onState.length) {
      throw new ExportError(
        'EXPORT_TAX_MISMATCH',
        `${where}: ${template} charges ${onState
          .map((r) => r.account)
          .join(
            ' and '
          )}, but an export is an inter-state supply (IGST Act s.7(5)(a)): use ${want}.`
      );
    }
    const igst = rows
      .filter((r) => heads.get(r.account) === 'igst')
      .reduce((a, r) => a + r.rate, 0);
    const charged = rows.filter((r) => r.rate !== 0);
    if (type === 'WOPAY' && charged.length) {
      throw new ExportError(
        'EXPORT_TAX_MISMATCH',
        `${where}: ${template} charges ${charged
          .map((r) => `${r.account} ${r.rate}%`)
          .join(
            ', '
          )}, but an export under LUT or bond (WOPAY) pays no tax: use ${want}, or mark the invoice WPAY.`
      );
    }
    if (type === 'WPAY' && !(igst > 0)) {
      throw new ExportError(
        'EXPORT_TAX_MISMATCH',
        `${where}: ${template} charges no IGST, but an export with IGST paid (WPAY) charges ${want}: use the item's IGST template, or mark the invoice WOPAY (under LUT or bond).`
      );
    }
  }

  if (type === 'WOPAY' && !doc.isReturn) {
    const date =
      toCalendarDate(doc.date as Date | string) ?? companyTodaySync(fyo);
    if (!(await lutValidOn(fyo, date))) {
      const luts = await exportLutsOf(fyo);
      throw new ExportError(
        'EXPORT_LUT_MISSING',
        `${label} is an export under LUT or bond (WOPAY) dated ${date}, but no LUT recorded in Accounting Settings (Export LUTs) is valid then${
          luts.length
            ? ` (recorded: ${luts
                .map((l) => `${l.arn} ${l.fromDate}..${l.toDate}`)
                .join('; ')})`
            : ' (none recorded)'
        }. Add the LUT for that period, or mark the invoice WPAY and charge IGST.`
      );
    }
  }
}

/**
 * Refuses (SHIPPING_BILL_ON_INVOICE) deleting a sales invoice that has a
 * shipping bill, naming the bill, before the database would refuse it
 * (the bill links the invoice: FOREIGN KEY constraint failed). The real
 * case is a cancelled export the Human deletes (lead r45 1): the bill is
 * deleted first, which is audited (ShippingBillDeleted). Read-only.
 */
export async function assertNoShippingBill(doc: Doc): Promise<void> {
  const fyo = doc.fyo;
  if (doc.schemaName !== ModelNameEnum.SalesInvoice || !doc.name) return;
  if (!hasIndiaExports(fyo)) return;
  const [bill] = (await fyo.db.getAllRaw(ModelNameEnum.ShippingBill, {
    fields: ['name', 'billNumber', 'portCode'],
    filters: { salesInvoice: doc.name },
  })) as { name: string; billNumber: string; portCode: string }[];
  if (bill) {
    throw new ExportError(
      'SHIPPING_BILL_ON_INVOICE',
      `${doc.name} has shipping bill ${bill.name} (No. ${bill.billNumber}, port ${bill.portCode}): delete the shipping bill first (its delete is recorded in the audit log), then the invoice.`
    );
  }
}
