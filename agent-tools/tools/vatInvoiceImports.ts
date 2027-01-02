/**
 * import_sales_invoices and import_purchase_invoices (Spike 04 / WP2.5):
 * Vietnamese VAT invoices (imports/vatInvoices.ts) as DRAFT sales and
 * purchase invoices: from e-invoice XML one line per printed line (Spike 05),
 * from a list one line per VAT rate, with the Vietnam pack's VAT
 * templates (`VAT-<rate>-OUT` / `-IN`) and the invoice's series, number and
 * date in `invoiceSeries`, `invoiceNumber` and `invoiceDate`.
 *
 * The VAT printed per rate is passed to the core as stated, and the core
 * bounds it by one minor unit per line at that rate; an invoice outside the
 * bounds is refused and listed, never adjusted. So are adjustment invoices, invoices
 * whose amounts are in a foreign currency (multi-currency invoices are out
 * of scope) and rows with no rate (unless `blankRate` says which category
 * they are). A USD or EUR invoice on a list that declares its unit as the
 * company currency (a Bảng kê: "Đơn vị tiền: Đồng Việt Nam (VND)") is
 * already converted on the list: it is booked at those amounts, with its
 * original amount and rate, as the row states them, in the notes, and
 * listed in `convertedOnList`.
 * Replaced and cancelled invoices are skipped and listed.
 *
 * An invoice is identified by party tax code, series and number. Importing
 * it again creates nothing; one already in the books with the same series,
 * number and party counts as existing too. A cancelled one doesn't (lead
 * r65): it is entered again, and its row names the cancelled invoice it
 * replaces (`replacesCancelled`). If the source now says something
 * different (date, net or VAT per rate, or the VAT's foreign basis), the
 * invoice is listed under `conflicts` and nothing changes.
 */
import { principalKey } from '../selfApproval';
import { Fyo } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import { recordNumberSeriesDiscard } from 'models/numberSeriesDiscard';
import { parseCsv } from 'models/bank/csv';
import { InvoiceTaxError } from 'models/baseModels/Invoice/vietnamInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { storedOrganizationType } from 'models/organizationType';
import { getCurrencyMinorUnit } from 'utils/currency';
import {
  parseVatTemplateName,
  VatCategory,
  vatTemplateName,
} from 'regional/vn';
import { parseBankAmount } from '../imports/bankLayouts';
import {
  Units,
  ZERO,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
} from '../decimal';
import { PERSONAL_TAX_CODE_TYPES, taxCodeOf } from '../companyProfile';
import { deferredAccounts, deferredTaxProblem } from '../deferredLine';
import { AgentToolError, fieldError } from '../errors';
import { PURCHASE_INVOICE, SALES_INVOICE, companyCurrency } from '../helpers';
import {
  loadAccountIndex,
  resolveAccountCode,
  resolveAccountRef,
} from '../imports/accounts';
import { readAmount } from '../imports/csvImport';
import { decimalSeparatorInput } from '../imports/decimalSign';
import {
  AmountsRead,
  DecimalSign,
  FileCell,
  SeeCell,
  amountsRead,
  readInTwoWays,
  twoWayIssues,
} from '../imports/fileAmounts';
import { findImportRecord, writeImportRecord } from '../imports/records';
import {
  VatInvoice,
  normalizeNumber,
  normalizeSeries,
  seriesKey,
  areParts,
  restOf,
  isOwnTaxCode,
  plainTaxCode,
  vatInvoiceKey,
  parseEInvoiceXml,
  parseVatList,
  rateKey,
  statedConversion,
  vatCategory,
} from '../imports/vatInvoices';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { AGENT_TOOL_CALL } from '../store';
import { Unavailable, withControlFindings } from '../controls/findings';
import type { DocumentFinding } from '../controls/findings';
import { VatCutNote, vatCutField } from '../vatCut';
import {
  PartyIndex,
  existingInvoices,
  loadParties,
} from '../vatInvoicesInBooks';
import {
  fixedAssetOn1331Field,
  FixedAssetOn1331,
  vatTemplateFor,
} from '../fixedAssetVat';
import { VatInCostNote, vatInCostField } from '../vatInCost';
import { vatOnDirectSalesField } from '../vatOnDirectSale';
import { MAX_IMPORT_CONTENT, companyDecimals } from './imports';

type Side = 'sales' | 'purchase';

const SIDE = {
  sales: {
    schemaName: SALES_INVOICE,
    source: 'vat-invoice-sales',
    template: 'OUT' as const,
    role: 'Customer',
    partyAccountCode: '131',
    defaultAccountCode: '5113',
    item: 'Hàng hóa, dịch vụ bán ra',
    itemFor: 'Sales',
  },
  purchase: {
    schemaName: PURCHASE_INVOICE,
    source: 'vat-invoice-purchase',
    template: 'IN' as const,
    role: 'Supplier',
    partyAccountCode: '331',
    defaultAccountCode: null,
    item: 'Hàng hóa, dịch vụ mua vào',
    itemFor: 'Purchases',
  },
};

const commonFields = {
  ...writeFields,
  delimiter: s.optional(
    s.string({
      min: 1,
      max: 1,
      description: 'Field delimiter of a vat-list (default ",").',
    })
  ),
  decimalSeparator: decimalSeparatorInput,
  series: s.optional(
    s.array(s.string({ min: 2, max: 20 }), {
      max: 50,
      description:
        'Only invoices of these series (form and series, e.g. "1C26TXX"); others are skipped.',
    })
  ),
  fromDate: s.optional(s.date('Only invoices dated on or after this date.')),
  toDate: s.optional(s.date('Only invoices dated on or before this date.')),
  blankRate: s.optional(
    s.enum(
      ['KCT', 'KKKNT', '0'] as const,
      'The VAT category of rows with no rate and no VAT. Without it such invoices are refused (never guessed).'
    )
  ),
  createParties: s.optional(
    s.boolean(
      'Create a missing customer/supplier from the tax code and name on the invoice (default true).'
    )
  ),
  dryRun: s.optional(
    s.boolean('Check everything, create nothing (default false).')
  ),
};

const salesInput = s.object({
  ...commonFields,
  layout: s.enum(
    ['einvoice-xml', 'vat-list'] as const,
    '"einvoice-xml": e-invoice XML files (meInvoice etc.) in `files`. "vat-list": the sales invoice list (portal export or Bảng kê bán ra) as CSV in `content`.'
  ),
  files: s.optional(
    s.array(
      s.object({
        name: s.string({ max: 300, description: 'File name, for the report.' }),
        content: s.string({
          max: MAX_IMPORT_CONTENT,
          description: 'The XML text.',
        }),
      }),
      {
        min: 1,
        max: 500,
        description:
          'E-invoice XML files, one invoice each (layout einvoice-xml).',
      }
    )
  ),
  content: s.optional(
    s.string({
      max: MAX_IMPORT_CONTENT,
      description:
        'The list as CSV text (layout vat-list). Convert an .xlsx sheet with `yarn xlsx:csv`.',
    })
  ),
  sellerTaxId: s.optional(
    s.string({
      max: 20,
      description:
        "The company's tax code, when none is saved in Pacioli: ask the Human, never take it from the files. Another seller's invoice is refused, a branch's (the company's ten digits and three more) is not. With a code saved, that one is compared; a household business that now uses its owner's personal number may give its older tax code here, for older invoices.",
    })
  ),
  account: s.optional(
    s.string({
      max: 40,
      description: 'Income account code for the lines (default 5113).',
    })
  ),
});

const purchaseInput = s.object({
  ...commonFields,
  layout: s.enum(
    ['vat-list'] as const,
    '"vat-list": the purchase invoice list from the tax portal, or a Bảng kê mua vào, as CSV.'
  ),
  content: s.string({
    max: MAX_IMPORT_CONTENT,
    description:
      'The list as CSV text. Convert an .xlsx sheet with `yarn xlsx:csv`.',
  }),
  account: s.optional(
    s.string({
      max: 40,
      description:
        'Default account code for the lines (expense, 242, 211, …), for suppliers not in `accounts`.',
    })
  ),
  accounts: s.optional(
    s.array(
      s.object({
        taxId: s.string({ max: 20, description: "Supplier's tax code." }),
        account: s.string({
          max: 40,
          description: 'Account code for its invoices.',
        }),
      }),
      { max: 1000, description: 'Account per supplier tax code.' }
    )
  ),
});

interface Refused {
  source: string;
  series: string;
  number: string;
  date: string | null;
  taxId: string;
  reason: string;
  message: string;
  net: string;
  vat: string;
  /** Core's code when the core refused it, e.g. STATED_VAT_OUT_OF_BOUNDS. */
  coreCode?: string;
}

const sum = (xs: Units[]) => xs.reduce((a, b) => a + b, ZERO);
const where = (inv: VatInvoice) =>
  inv.file ? inv.file : `rows ${inv.rows!.join(', ')}`;

/** Net and VAT per category; null with a reason when it cannot be booked. */
function categorize(
  inv: VatInvoice,
  blankRate: VatCategory | undefined,
  decimals: number
):
  | {
      lines: { category: VatCategory; net: Units; vat: Units }[];
      inferred: VatCategory[];
      /** The category each printed rate was booked at (by rateKey). */
      byRate: Map<string, VatCategory>;
    }
  | { reason: string; message: string } {
  const by = new Map<VatCategory, { net: Units; vat: Units }>();
  const inferred: VatCategory[] = [];
  const byRate = new Map<string, VatCategory>();
  for (const l of inv.lines) {
    let category = l.category;
    if (category === 'invalid') {
      return {
        reason: 'rate-invalid',
        message: `rate "${l.rateText}" has no VAT template (10, 8, 5, 0, KCT, KKKNT)`,
      };
    }
    if (category === null && l.vat !== ZERO) {
      // No rate (e.g. the portal's own export): the one rate that gives the
      // printed VAT exactly, or refused.
      const fits = (['10', '8', '5'] as const).filter(
        (c) =>
          roundHalfAwayFromZero(
            (l.net * BigInt(Number(c) * 100)) / 10000n,
            decimals
          ) === l.vat
      );
      if (fits.length !== 1) {
        return {
          reason: 'rate-missing',
          message: `a row has no rate, and ${
            fits.length ? `several rates (${fits.join(', ')})` : 'no rate'
          } gives its VAT`,
        };
      }
      category = fits[0];
      inferred.push(category);
    }
    if (category === null) {
      if (!blankRate) {
        return {
          reason: 'rate-missing',
          message:
            'a row has no rate and no VAT; say which category such rows are with blankRate (KCT, KKKNT or 0)',
        };
      }
      category = blankRate;
    }
    byRate.set(rateKey(l.rateText), category);
    const t = by.get(category) ?? { net: ZERO, vat: ZERO };
    by.set(category, { net: t.net + l.net, vat: t.vat + l.vat });
  }
  const lines = [...by.entries()].map(([category, t]) => ({ category, ...t }));
  for (const l of lines) {
    if (l.net < ZERO || l.vat < ZERO) {
      return {
        reason: 'negative',
        message:
          'negative amounts (an adjustment): book it as a credit or debit note',
      };
    }
    if (
      roundHalfAwayFromZero(l.net, decimals) !== l.net ||
      roundHalfAwayFromZero(l.vat, decimals) !== l.vat
    ) {
      return {
        reason: 'amount-fraction',
        message: `amounts beyond the currency's ${decimals} decimals`,
      };
    }
    // The printed VAT is passed to the core as stated (statedAmount), and
    // the core decides whether it is within bounds (STATED_VAT_*).
  }
  if (!lines.length) return { reason: 'empty', message: 'no amounts' };
  return { lines, inferred, byRate };
}

/** A line to book: its VAT category, net and description. */
interface BookLine {
  category: VatCategory;
  net: Units;
  description: string;
}

/**
 * The lines an invoice is booked with: one per printed line when the XML
 * gives them (so the core's stated-VAT bound is one minor unit per printed
 * line), else one per rate.
 */
function bookLines(
  inv: VatInvoice,
  cat: {
    lines: { category: VatCategory; net: Units }[];
    byRate: Map<string, VatCategory>;
  }
): BookLine[] {
  const items = inv.items?.map((i) => ({
    category: cat.byRate.get(rateKey(i.rateText)),
    net: i.net,
    description: i.name || inv.description,
  }));
  if (items?.length && items.every((i) => i.category)) {
    return items as BookLine[];
  }
  return cat.lines.map((l) => ({
    category: l.category,
    net: l.net,
    description: inv.description,
  }));
}

async function ensureItem(
  fyo: Fyo,
  side: Side,
  lineAccount: string,
  dryRun: boolean
): Promise<string> {
  const cfg = SIDE[side];
  if (dryRun || (await fyo.db.exists('Item', cfg.item))) return cfg.item;
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false },
        orderBy: 'name',
        order: 'asc',
        limit: 1,
      })) as { name: string }[]
    )[0]?.name ?? '';
  await fyo.doc
    .getNewDoc('Item', {
      name: cfg.item,
      for: cfg.itemFor,
      itemType: 'Service',
      incomeAccount: side === 'sales' ? lineAccount : await leaf('Income'),
      expenseAccount: side === 'purchase' ? lineAccount : await leaf('Expense'),
      description:
        'Imported VAT invoices: one line per printed line (e-invoice XML) or per VAT rate (lists); the account is set on each line.',
    })
    .sync();
  return cfg.item;
}

/** What differs between an existing invoice (its parts together) and the source. */
async function differences(
  fyo: Fyo,
  schemaName: string,
  names: string[],
  inv: VatInvoice,
  lines: { category: VatCategory; net: Units; vat: Units }[],
  side: Side,
  /**
   * The source's basis: null for a company-currency invoice (none), and
   * undefined when the source cannot say (a foreign invoice on a list with
   * no declared unit): its basis is then not compared.
   */
  basis: ForeignBasis | { reason: string; message: string } | null | undefined
): Promise<string[]> {
  const docs: Doc[] = [];
  for (const name of names)
    docs.push(
      await fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true })
    );
  const parts = docs.length > 1;
  // The parts' foreign amounts aren't added up: not compared.
  if (parts) basis = undefined;
  const problems: string[] = [];
  for (const doc of docs) {
    const day = dateToISO(doc.invoiceDate ?? doc.date);
    if (inv.date && day !== inv.date)
      problems.push(
        `${parts ? `${String(doc.name)}'s ` : ''}date is ${String(
          day
        )}, source says ${inv.date}`
      );
  }
  const have = new Map<string, Units>();
  for (const row of docs.flatMap((d) => (d.items as Doc[]) ?? [])) {
    // On 1332 or 1331, the invoice is the same (issue 291).
    const named = (row.tax as string) || '';
    const vat = parseVatTemplateName(named);
    const tax = vat?.fixedAssets
      ? vatTemplateName(vat.category, vat.side)
      : named;
    have.set(
      tax,
      (have.get(tax) ?? ZERO) + (parseUnits(moneyToString(row.amount)) ?? ZERO)
    );
  }
  for (const l of lines) {
    const tax = vatTemplateName(l.category, SIDE[side].template);
    const got = have.get(tax) ?? ZERO;
    if (got !== l.net)
      problems.push(
        `net at ${tax} is ${formatUnits(got, 0)}, source says ${formatUnits(
          l.net,
          0
        )}`
      );
    have.delete(tax);
  }
  for (const [tax] of have)
    problems.push(
      `the invoice has a ${tax || 'no-tax'} line the source does not`
    );

  // The VAT per rate (as posted: the stated VAT), and its foreign basis.
  const taxRows = new Map<
    number,
    { row: Doc; amount: Units; several: boolean }
  >();
  for (const row of docs.flatMap((d) => (d.taxes as Doc[]) ?? [])) {
    const rate = Number(row.rate);
    const amount = parseUnits(moneyToString(row.amount)) ?? ZERO;
    // The parts' are added up, and so are 1331's and 1332's of one bill.
    const before = taxRows.get(rate);
    taxRows.set(rate, {
      row,
      amount: (before?.amount ?? ZERO) + amount,
      several: !!before,
    });
  }
  const show = (u: Units) => formatUnits(u, 0);
  for (const l of lines) {
    const rate = Number(l.category);
    if (!(rate > 0) || l.vat === ZERO) continue;
    const {
      row,
      amount: got,
      several,
    } = taxRows.get(rate) ?? { row: null, amount: ZERO, several: false };
    taxRows.delete(rate);
    if (got !== l.vat) {
      problems.push(
        `VAT at ${rate}% is ${show(got)}, source says ${show(l.vat)}`
      );
    }
    // Each of several rows has a part of the basis: not compared.
    if (!row || several || basis === undefined) continue;
    const had = row.foreignCurrency
      ? `${String(row.foreignNet)} ${String(row.foreignCurrency)} at ${String(
          row.foreignExchangeRate
        )}`
      : null;
    const now =
      basis && 'foreignNet' in basis
        ? `${basis.foreignNet} ${basis.foreignCurrency} at ${basis.foreignExchangeRate}`
        : null;
    if (basis && 'reason' in basis && had) {
      problems.push(
        `VAT at ${rate}% has the basis ${had}; the source's cannot be read (${basis.message})`
      );
    } else if (had !== now && !(basis && 'reason' in basis)) {
      problems.push(
        `the basis of the VAT at ${rate}% is ${had ?? 'none'}, source says ${
          now ?? 'none'
        }`
      );
    }
  }
  for (const [rate, { amount }] of taxRows) {
    if (amount !== ZERO)
      problems.push(
        `the invoice has VAT at ${rate}% (${show(amount)}) the source does not`
      );
  }
  return problems;
}

async function importVatInvoices(
  fyo: Fyo,
  side: Side,
  invoices: VatInvoice[],
  input: {
    agentId: string;
    series?: string[];
    fromDate?: string;
    toDate?: string;
    blankRate?: VatCategory;
    createParties?: boolean;
    dryRun?: boolean;
    sellerTaxId?: string;
    account?: string;
    accounts?: { taxId: string; account: string }[];
    /**
     * #44 (draftPurchaseVatInvoice): the lines' account, already resolved
     * (by name). The import tools never pass it.
     */
    lineAccountName?: string;
  },
  key: string
) {
  const cfg = SIDE[side];
  const decimals = companyDecimals(fyo);
  const currency = companyCurrency(fyo);
  const index = await loadAccountIndex(fyo);
  const parties = await loadParties(fyo);
  const { live: existing, cancelled: cancelledIndex } = await existingInvoices(
    fyo,
    cfg.schemaName,
    parties
  );
  const dryRun = Boolean(input.dryRun);
  const own =
    side === 'sales'
      ? await ownTaxCodes(fyo, input.sellerTaxId, invoices, parties)
      : [];
  const personalNote = own.length ? await personalNumberNote(fyo) : '';
  const fromSeller: VatInvoice[] = [];

  const resolve = (code: string, field: string) => {
    const res = resolveAccountCode(index, code.trim());
    if (!res.ok) throw fieldError(field, res.message);
    return res.account.name;
  };
  const partyAccount = resolve(cfg.partyAccountCode, 'account');
  const defaultCode = input.account ?? cfg.defaultAccountCode;
  const defaultAccount =
    input.lineAccountName ??
    (defaultCode ? resolve(defaultCode, 'account') : null);
  const perParty = new Map<string, string>();
  for (const [i, a] of (input.accounts ?? []).entries()) {
    perParty.set(
      a.taxId.replace(/\s/g, ''),
      resolve(a.account, `accounts[${i}].account`)
    );
  }

  let deferred: Set<string> | undefined;
  const refused: Refused[] = [];
  const skipped: {
    source: string;
    series: string;
    number: string;
    reason: string;
  }[] = [];
  const conflicts: {
    source: string;
    series: string;
    number: string;
    document: string;
    /** Issue 340: the parts it is in the books in, compared together. */
    parts?: string[];
    differences: string[];
  }[] = [];
  const documents: {
    name: string | null;
    /** Issue 340: all its parts, `name` the last, when it is in several. */
    parts?: string[];
    created: boolean;
    series: string;
    number: string;
    date: string;
    lines: number;
    /** lead r65: the cancelled invoice this one is entered again in place of. */
    replacesCancelled?: string;
    /** Issue 258: its 8 % VAT is dated after the rate ended. */
    vatCut?: VatCutNote;
    vatInCost?: VatInCostNote;
    /** Issue 291: a fixed asset's VAT on 1331, for want of a template. */
    fixedAssetOn1331?: FixedAssetOn1331;
    /** Issue 340: it looks like another bill (controlFindings, 237). */
    controlFindings?: DocumentFinding[];
    controlFindingsUnavailable?: Unavailable['controlFindingsUnavailable'];
  }[] = [];
  const linesPerRate: {
    source: string;
    series: string;
    number: string;
    reason: string;
  }[] = [];
  const partiesCreated: { name: string; taxId: string }[] = [];
  const ratesInferred: {
    source: string;
    series: string;
    number: string;
    categories: string[];
  }[] = [];
  const totals = new Map<
    string,
    { net: Units; vat: Units; invoices: number }
  >();
  const convertedOnList: Converted[] = [];
  let created = 0;
  let existingCount = 0;

  for (const inv of invoices) {
    const net = sum(inv.lines.map((l) => l.net));
    const vat = sum(inv.lines.map((l) => l.vat));
    const refuse = (reason: string, message: string, coreCode?: string) =>
      refused.push({
        source: where(inv),
        series: inv.series,
        number: inv.number,
        date: inv.date,
        taxId: inv.taxId,
        reason,
        message,
        net: formatUnits(net, 0),
        vat: formatUnits(vat, 0),
        ...(coreCode ? { coreCode } : {}),
      });
    const skip = (reason: string) =>
      skipped.push({
        source: where(inv),
        series: inv.series,
        number: inv.number,
        reason,
      });

    if (
      input.series?.length &&
      !input.series.some((x) => seriesKey(x) === seriesKey(inv.series))
    ) {
      skip(`series ${inv.series} not selected`);
      continue;
    }
    if (
      inv.date &&
      ((input.fromDate && inv.date < input.fromDate) ||
        (input.toDate && inv.date > input.toDate))
    ) {
      skip('outside the dates');
      continue;
    }
    if (inv.kind === 'replaced' || inv.kind === 'cancelled') {
      skip(`${inv.kind} (${inv.status})`);
      continue;
    }
    if (inv.problems.length) {
      refuse('unreadable', inv.problems.join('; '));
      continue;
    }
    if (
      side === 'sales' &&
      inv.sellerTaxId !== undefined &&
      !own.some((code) => isOwnTaxCode(code, inv.sellerTaxId!))
    ) {
      refuse(
        'not-our-invoice',
        `the seller's tax code is ${
          inv.sellerTaxId || 'missing'
        }, not ${own.join(
          ' or '
        )}: not a sale of this company. If it is a supplier's invoice, enter it as a purchase.${
          PERSONAL.test(plainTaxCode(inv.sellerTaxId)) && OLDER.test(own[0])
            ? personalNote
            : ''
        }`
      );
      continue;
    }
    // Under an older code given by the agent, the household as the buyer
    // means a supplier's invoice.
    if (
      own[1] &&
      isOwnTaxCode(own[1], inv.sellerTaxId ?? '') &&
      own.some((code) => isOwnTaxCode(code, inv.taxId))
    ) {
      refuse(
        'not-our-invoice',
        `the buyer is this household (${inv.taxId}), so ${own[1]} is a supplier's tax code, not its older one: enter the invoice as a purchase.`
      );
      continue;
    }
    if (side === 'sales') fromSeller.push(inv);
    if (inv.kind === 'adjustment') {
      refuse(
        'adjustment',
        `an adjustment invoice${
          inv.relatedTo ? ` of ${inv.relatedTo}` : ''
        }: book it as a credit or debit note by hand`
      );
      continue;
    }
    // Already in the books: found before the row's currency check, so a
    // list that has since lost its unit declaration still finds it
    // (existing). A list declared in another currency is refused even so:
    // it contradicts the amounts the books hold.
    const branch = side === 'sales' ? branchOf(own, inv.sellerTaxId) : '';
    const invoiceKey = `${seriesKey(inv.series)}|${inv.number}`;
    const sourceKey = `${
      side === 'purchase' ? inv.taxId : branch ? `self-${branch}` : 'self'
    }|${invoiceKey}`;
    let record = await findImportRecord(fyo, cfg.source, sourceKey);
    // Before issue 339 a branch's was recorded as the company's.
    if (!record && branch) {
      const old = await findImportRecord(fyo, cfg.source, `self|${invoiceKey}`);
      if (
        old &&
        (await fyo.db.exists(old.schemaName, old.name)) &&
        (await soldTo(fyo, old.name, inv, parties))
      )
        record = old;
    }
    // lead r65: for a seller's (purchase) invoice, once only skips a
    // cancelled invoice (from the record or the books), so the corrected
    // one can be re-entered; the new draft names it (replacesCancelled). A
    // draft or a posted one still counts. A cancelled sale stays out of the
    // way only when it was to another customer (issue 339: a supplier's
    // invoice taken for a sale): the same invoice isn't drafted again.
    const reenter = side === 'purchase';
    const recorded =
      record && (await fyo.db.exists(record.schemaName, record.name))
        ? record.name
        : null;
    const recordCancelled =
      recorded &&
      Number(await fyo.getValue(record!.schemaName, recorded, 'cancelled')) &&
      (reenter || !(await soldTo(fyo, recorded, inv, parties)))
        ? recorded
        : null;
    const indexKey = vatInvoiceKey(inv.taxId, inv.series, inv.number);
    const known = existing.get(indexKey) ?? [];
    const found =
      (recorded && !recordCancelled ? recorded : null) ??
      known.at(-1)?.name ??
      null;
    // Issue 340: an invoice for several deliveries, compared together.
    // Issue 465: with one of them that has no goods receipt too.
    const parts =
      areParts(known) || restOf(known) ? known.map((k) => k.name).sort() : null;
    const replacesCancelled =
      found || !reenter
        ? null
        : recordCancelled ?? cancelledIndex.get(indexKey) ?? null;
    if (inv.amountsCurrency && inv.amountsCurrency !== currency) {
      refuse(
        'foreign-currency',
        `the list's amounts are in ${inv.amountsCurrency}: only ${currency} amounts are imported`
      );
      continue;
    }
    const cur = inv.currency && inv.currency !== '0' ? inv.currency : currency;
    // A foreign-currency invoice on a list declared in the company currency
    // (a Bảng kê) is booked at the list's amounts, already converted; its
    // original amount and rate, as the row states them, go in the notes.
    // Pacioli never converts at a rate of its own.
    let converted: Converted | null = null;
    if (cur !== currency) {
      if (/^[A-Z]{3}$/.test(cur) && inv.amountsCurrency === currency) {
        converted = {
          source: where(inv),
          series: inv.series,
          number: inv.number,
          taxId: inv.taxId,
          currency: cur,
          ...statedConversion(inv.description, cur),
          net: formatUnits(net, 0),
          vat: formatUnits(vat, 0),
        };
      } else if (!found) {
        refuse(
          /^[A-Z]{3}$/.test(cur) ? 'foreign-currency' : 'currency-invalid',
          `currency "${inv.currency}": the amounts are in ${inv.currency}, and only ${currency} amounts are imported (a list that declares its unit as ${currency}, such as a Bảng kê, is imported at its ${currency} amounts)`
        );
        continue;
      }
    }
    const cat = categorize(inv, input.blankRate, decimals);
    if ('reason' in cat) {
      refuse(cat.reason, cat.message);
      continue;
    }
    if (cat.inferred.length) {
      ratesInferred.push({
        source: where(inv),
        series: inv.series,
        number: inv.number,
        categories: cat.inferred,
      });
    }
    const lineAccount = perParty.get(inv.taxId) ?? defaultAccount;
    if (!lineAccount) {
      refuse(
        'no-account',
        `no account for supplier ${inv.taxId}: pass account, or accounts [{ taxId, account }]`
      );
      continue;
    }

    if (found) {
      const diff = await differences(
        fyo,
        cfg.schemaName,
        parts ?? [found],
        inv,
        cat.lines,
        side,
        converted
          ? foreignBasis(converted, cat.lines)
          : cur === currency
          ? null
          : undefined
      );
      if (diff.length) {
        conflicts.push({
          source: where(inv),
          series: inv.series,
          number: inv.number,
          document: found,
          ...(parts ? { parts } : {}),
          differences: diff,
        });
        continue;
      }
      existingCount++;
      if (converted) convertedOnList.push(converted);
      documents.push({
        name: found,
        ...(parts ? { parts } : {}),
        created: false,
        series: inv.series,
        number: inv.number,
        date: inv.date!,
        lines: (
          (await fyo.db.getAllRaw(`${cfg.schemaName}Item`, {
            fields: ['name'],
            filters: { parent: ['in', parts ?? [found]] } as never,
          })) as unknown[]
        ).length,
      });
      addTotals(totals, cat.lines);
      continue;
    }

    // Issue 319: income in advance, as for create_draft_sales_invoice.
    if (side === 'sales') {
      deferred ??= await deferredAccounts(fyo);
      const problem =
        deferred.has(lineAccount) &&
        (await deferredTaxProblem(
          fyo,
          inv.date!,
          `The lines are on "${lineAccount}", for income in advance`
        ));
      if (problem) {
        refuse(problem.code, `${problem.message}.`);
        continue;
      }
    }

    let basis: ForeignBasis | null = null;
    if (converted) {
      const b = foreignBasis(converted, cat.lines);
      if ('reason' in b) {
        refuse(b.reason, b.message);
        continue;
      }
      basis = b;
    }
    const taxOf = await vatTemplateFor(fyo, cfg.template, lineAccount);
    const taxes = await statedTaxes(fyo, taxOf, cat.lines, basis);
    const book = bookLines(inv, cat);
    // Not in the books yet. The core checks the printed VAT (and the basis) before anything is
    // created, dryRun included: a refusal is listed with its code.
    const vatProblem = await statedVatProblem(
      fyo,
      cfg.schemaName,
      book,
      taxOf,
      taxes
    );
    if (vatProblem) {
      refuse('stated-vat', vatProblem.message, vatProblem.code);
      continue;
    }
    // Party.
    let party = inv.taxId
      ? parties.byTaxId.get(inv.taxId)
      : parties.byName.get(inv.partyName);
    if (party && party.role !== 'Both' && party.role !== cfg.role) {
      refuse(
        'party-role',
        `party "${party.name}" (${inv.taxId}) is a ${party.role}; set its role to Both to book this invoice`
      );
      continue;
    }
    if (!party) {
      if (input.createParties === false) {
        refuse(
          'party-missing',
          `no party with tax code ${
            inv.taxId || '(none)'
          }; create it or allow createParties`
        );
        continue;
      }
      const base = (inv.partyName || inv.taxId).slice(0, 140);
      if (!base) {
        refuse('party-missing', 'the invoice names no party');
        continue;
      }
      let name = base;
      // #13: a name equal to an existing party's ignoring letter case, spaces
      // and compatibility forms (principalKey, agent-tools/partyNames.ts) is
      // taken too: "CÔNG TY A" next to "Công ty A" gets the tax code, as an
      // exact collision does. Parties are still found by tax code first.
      const key = principalKey(name);
      if ([...parties.names].some((n) => principalKey(n) === key))
        name = `${base} (${inv.taxId || 'no tax code'})`;
      if (!dryRun) {
        await fyo.doc
          .getNewDoc('Party', {
            name,
            role: cfg.role,
            ...(inv.taxId ? { taxId: inv.taxId } : {}),
          })
          .sync();
      }
      party = { name, role: cfg.role };
      parties.names.add(name);
      if (inv.taxId) parties.byTaxId.set(inv.taxId, party);
      else parties.byName.set(name, { ...party, taxId: '' });
      partiesCreated.push({ name, taxId: inv.taxId });
    }

    if (inv.itemsNote) {
      linesPerRate.push({
        source: where(inv),
        series: inv.series,
        number: inv.number,
        reason: inv.itemsNote,
      });
    }
    if (dryRun) {
      if (converted) convertedOnList.push(converted);
      documents.push({
        name: null,
        created: false,
        series: inv.series,
        number: inv.number,
        date: inv.date!,
        lines: book.length,
        ...(replacesCancelled ? { replacesCancelled } : {}),
      });
      addTotals(totals, cat.lines);
      continue;
    }

    const item = await ensureItem(fyo, side, lineAccount, dryRun);
    const doc = fyo.doc.getNewDoc(cfg.schemaName, {});
    await doc.set('party', party.name);
    await doc.set('date', dateFromISO(inv.date!));
    await doc.set('account', partyAccount);
    await doc.set('makeAutoPayment', false);
    await doc.set('makeAutoStockTransfer', false);
    await doc.set('invoiceSeries', inv.series);
    await doc.set('invoiceNumber', inv.number);
    await doc.set('invoiceDate', dateFromISO(inv.date!));
    if (converted) await doc.set('terms', conversionNote(converted, currency));
    for (const l of book) {
      await doc.append('items', {});
      const row = (doc.items as Doc[]).at(-1)!;
      await row.set('item', item);
      await row.set('account', lineAccount);
      await row.set('quantity', 1);
      await row.set('rate', fyo.pesa(formatUnits(l.net)));
      await row.set('tax', taxOf(l.category));
      if (l.description) await row.set('description', l.description);
    }
    if (taxes.length) await doc.set('taxes', taxes);
    await doc.sync();
    const name = doc.name as string;

    // The core must give exactly the invoice's figures.
    const grand = (doc.grandTotal as { float: number }).float;
    const expected = Number(
      formatUnits(net + sum(cat.lines.map((l) => l.vat)))
    );
    if (Math.abs(grand - expected) > 1e-6) {
      await withDbTransaction(fyo, async () => {
        await recordNumberSeriesDiscard(doc, {
          by: input.agentId,
          reason: `Pacioli's total is ${grand}, the invoice's ${expected}; nothing was created`,
          source: 'import_mismatch',
          referenceType: AGENT_TOOL_CALL,
          referenceName: key,
        });
        await doc.delete();
      });
      refuse(
        'core-differs',
        `Pacioli's total is ${grand}, the invoice's ${expected}; nothing was created`
      );
      continue;
    }
    await writeImportRecord(fyo, {
      source: cfg.source,
      sourceKey,
      schemaName: cfg.schemaName,
      name,
      agentId: input.agentId,
      key,
    });
    created++;
    if (converted) convertedOnList.push(converted);
    documents.push({
      name,
      created: true,
      series: inv.series,
      number: inv.number,
      date: inv.date!,
      lines: book.length,
      ...(replacesCancelled ? { replacesCancelled } : {}),
      ...(await vatCutField(await fyo.doc.getDoc(cfg.schemaName, name))),
      ...(await vatInCostField(await fyo.doc.getDoc(cfg.schemaName, name))),
      ...(await fixedAssetOn1331Field(
        fyo,
        cfg.template,
        lineAccount,
        inv.date!,
        cat.lines.map((l) => l.category)
      )),
    });
    addTotals(totals, cat.lines);
  }

  const drafts: { schemaName: string; name: string }[] = [];
  for (const d of documents) {
    if (!d.name) continue;
    // Issue 340: a row that looks like a bill entered without its number.
    if (d.created && side === 'purchase')
      Object.assign(
        d,
        await withControlFindings(fyo, {
          schemaName: cfg.schemaName,
          name: d.name,
        })
      );
    for (const name of d.parts ?? [d.name]) {
      const row = (await fyo.db.get(cfg.schemaName, name, [
        'submitted',
        'cancelled',
      ])) as {
        submitted?: unknown;
        cancelled?: unknown;
      };
      if (!row.submitted && !row.cancelled)
        drafts.push({ schemaName: cfg.schemaName, name });
    }
  }

  // Issue 339: only the invoices that are in the books now, or would be.
  const out = new Set([...refused, ...conflicts].map((x) => x.source));
  const notes = sellerNotes(
    own,
    fromSeller.filter((inv) => !out.has(where(inv)))
  );

  return {
    dryRun,
    invoices: invoices.length,
    created,
    existing: existingCount,
    refused,
    refusedCount: refused.length,
    skipped,
    conflicts,
    partiesCreated,
    ratesInferred,
    convertedOnList,
    linesPerRate,
    byRate: [...totals.entries()].map(([category, t]) => ({
      category,
      invoices: t.invoices,
      net: formatUnits(t.net, 0),
      vat: formatUnits(t.vat, 0),
    })),
    documents,
    drafts,
    ...(notes.length ? { sellerNotes: notes } : {}),
    // Issue 321: VAT on sales of a company that pays it on revenue.
    ...(await vatOnDirectSalesField(fyo, drafts)),
  };
}

/* ------------------------------------------------------------------ */
/* #44: one VAT invoice, for a caller (tools-dev's expense claims)      */
/* ------------------------------------------------------------------ */

/** The input of draftPurchaseVatInvoice (see its comment). */
export interface PurchaseVatInvoiceInput {
  /** The seller: found by tax code; else created from it and `name`. */
  vendor: { taxId: string; name?: string };
  /** Form and series together, as printed (e.g. "1C26TAA"). */
  series: string;
  /** The invoice number, as printed (leading zeros ignored). */
  number: string;
  /** The invoice date, YYYY-MM-DD; the draft is dated it. */
  date: string;
  /** The lines' account, by code or name (e.g. "64227"). */
  account: string;
  /**
   * As printed: one per printed line (or per rate). `rate` is 10, 8, 5, 0,
   * KCT or KKKNT; `net` and `vat` decimal strings in the company currency,
   * whole đồng for VND. The VAT goes to the core as stated, which accepts
   * it within one minor unit per line at that rate.
   */
  lines: { rate: string; net: string; vat: string; description?: string }[];
  /** The invoice's description (each line's when it has none). */
  description?: string;
  /** Create the seller when no party has its tax code (default true). */
  createParty?: boolean;
}

export interface PurchaseVatInvoiceResult {
  /** The purchase invoice: the one drafted now, or the one already there. */
  draft: { schemaName: 'PurchaseInvoice'; name: string };
  created: boolean;
  /** True when the invoice was already in the books (claim or import). */
  duplicate: boolean;
  /** Its state: a draft, or already submitted (it can be settled then). */
  submitted: boolean;
  /** The account its lines post to (an imported one keeps its own). */
  lineAccounts: string[];
  partyCreated: { name: string; taxId: string } | null;
  /**
   * lead r65: the cancelled invoice under the same seller, series and
   * number that this draft is entered again in place of; null if none.
   */
  replacesCancelled: string | null;
}

/** Which input field a refusal of the import names. */
const REFUSAL_FIELD: Record<string, string> = {
  'no-account': 'account',
  'party-role': 'vendor',
  'party-missing': 'vendor',
};

/**
 * #44 (lead r56): draft one Vietnamese VAT purchase invoice the way
 * import_purchase_invoices drafts each row of a list, for a caller such as
 * tools-dev's expense claims: the lines on the import's generic item with
 * their account, the seller's series, number and date in invoiceSeries /
 * invoiceNumber / invoiceDate (so the VAT list, bảng kê mua vào, shows it),
 * and the printed VAT passed to the core as stated.
 *
 * **Once only, shared with the import, both ways:** an invoice is the
 * seller's tax code, series and number. If the books already hold it (from
 * this function or from import_purchase_invoices, or any purchase invoice
 * with that series, number and seller), nothing is drafted: the existing
 * one is returned with `duplicate: true` when it says the same (date, net
 * and VAT per rate), and refused as CONFLICT (`details.differences`) when
 * it doesn't. An invoice drafted here is recorded under the import's own
 * key, so a later import of the same list row finds it as existing.
 *
 * **A cancelled invoice** under that key doesn't count (lead r65: cancel
 * and re-enter is the usual correction): the receipt drafts anew, and the
 * result names the cancelled one (`replacesCancelled`). A discarded draft
 * is gone, so the receipt drafts anew too.
 *
 * **Refusals** are the import's, thrown: VALIDATION_ERROR on `lines`
 * (rates, amounts, the core's stated-VAT bound with `details.coreCode`
 * STATED_VAT_*), `account` (unknown, a group, disabled; or one a purchase line never
 * posts to: cash, bank, receivable, payable, income, equity, a liability;
 * a narrower rule, such as expense leaves only for a claim, is the
 * caller's), `vendor` (a
 * Customer-only party, or none when `createParty` is false), or the field
 * given. Nothing is saved on a refusal.
 *
 * **The caller** runs it inside its own transaction (withDbTransaction),
 * in the write queue, passes its call's `agentId` and idempotency `key`
 * (stored on the import record), and attaches the receipt's source file
 * itself. It posts nothing: the draft goes into the caller's batch.
 */
export async function draftPurchaseVatInvoice(
  fyo: Fyo,
  input: PurchaseVatInvoiceInput,
  call: { agentId: string; key: string }
): Promise<PurchaseVatInvoiceResult> {
  const taxId = input.vendor.taxId.replace(/\s/g, '');
  const series = normalizeSeries(input.series);
  const number = normalizeNumber(input.number);
  if (!taxId)
    throw fieldError('vendor.taxId', "the seller's tax code is required");
  if (!series) throw fieldError('series', 'is required');
  if (!number) throw fieldError('number', 'is required');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date))
    throw fieldError('date', 'must be YYYY-MM-DD');
  if (!input.lines.length) throw fieldError('lines', 'give at least one line');
  const account = await resolveAccountRef(fyo, input.account);
  if (!account.ok) throw fieldError('account', account.message);
  // verifier-2 r68 note 1: an account a purchase line never posts to
  // (cash, bank, a receivable or payable, income, equity, a liability) is
  // refused. Narrower rules (an expense claim takes expense leaves) are the
  // caller's.
  const acc = (await fyo.db.get('Account', account.name, [
    'rootType',
    'accountType',
  ])) as { rootType?: string; accountType?: string };
  // verifier-2 r70 note 2: "an income account (Income Account)".
  const root = (acc.rootType ?? '').toLowerCase();
  const kind = `${/^[aeiou]/.test(root) ? 'an' : 'a'} ${root} account${
    acc.accountType ? ` (${acc.accountType})` : ''
  }`;
  if (
    ['Receivable', 'Payable', 'Cash', 'Bank'].includes(acc.accountType ?? '') ||
    ['Income', 'Equity', 'Liability'].includes(acc.rootType ?? '')
  )
    throw fieldError(
      'account',
      `"${account.name}" is ${kind}; a purchase line posts to an expense, stock or other asset account (e.g. 64227, 1561, 242)`
    );

  const lines: VatInvoice['lines'] = [];
  const items: NonNullable<VatInvoice['items']> = [];
  for (const [i, l] of input.lines.entries()) {
    const net = parseUnits(l.net);
    const vat = parseUnits(l.vat);
    if (net === null)
      throw fieldError(`lines[${i}].net`, `"${l.net}" is not a decimal`);
    if (vat === null)
      throw fieldError(`lines[${i}].vat`, `"${l.vat}" is not a decimal`);
    const category = vatCategory(l.rate);
    if (category === null || category === 'invalid')
      throw fieldError(
        `lines[${i}].rate`,
        `"${l.rate}" is not a VAT rate (10, 8, 5, 0, KCT, KKKNT)`
      );
    lines.push({ category, rateText: l.rate, net, vat });
    items.push({
      name: l.description ?? input.description ?? '',
      rateText: l.rate,
      net,
    });
  }
  const inv: VatInvoice = {
    file: 'draftPurchaseVatInvoice',
    series,
    number,
    date: input.date,
    taxId,
    partyName: (input.vendor.name ?? '').replace(/\s+/g, ' ').trim(),
    description: input.description ?? '',
    currency: companyCurrency(fyo),
    status: '',
    kind: 'original',
    lines,
    items,
    problems: [],
  };
  const out = await importVatInvoices(
    fyo,
    'purchase',
    [inv],
    {
      agentId: call.agentId,
      createParties: input.createParty !== false,
      lineAccountName: account.name,
    },
    call.key
  );

  const conflict = out.conflicts[0];
  if (conflict)
    throw new AgentToolError(
      'CONFLICT',
      `the books already hold ${
        conflict.document
      } for ${taxId} ${series} ${number}, and it says otherwise: ${conflict.differences.join(
        '; '
      )}`,
      {
        field: 'number',
        document: conflict.document,
        differences: conflict.differences,
      }
    );
  const refused = out.refused[0];
  if (refused)
    throw new AgentToolError('VALIDATION_ERROR', refused.message, {
      field: REFUSAL_FIELD[refused.reason] ?? 'lines',
      reason: refused.reason,
      ...(refused.coreCode ? { coreCode: refused.coreCode } : {}),
    });
  const doc = out.documents[0];
  // Issue 340: a claim is settled against one bill.
  if (doc?.parts)
    throw new AgentToolError(
      'CONFLICT',
      `the books already hold ${doc.parts.join(
        ' and '
      )} for ${taxId} ${series} ${number}, one for each delivery: a claim can't be settled against several bills. Tell the Human`,
      { field: 'number', document: doc.name, documents: doc.parts }
    );
  if (!doc?.name)
    throw new AgentToolError(
      'EXECUTION_ERROR',
      `no invoice was drafted for ${taxId} ${series} ${number}`
    );
  const row = (await fyo.db.get(PURCHASE_INVOICE, doc.name, ['submitted'])) as {
    submitted?: unknown;
  };
  const accounts = (
    (await fyo.db.getAllRaw(`${PURCHASE_INVOICE}Item`, {
      fields: ['account'],
      filters: { parent: doc.name },
    })) as { account: string }[]
  ).map((r) => r.account);
  return {
    draft: { schemaName: PURCHASE_INVOICE, name: doc.name },
    created: doc.created,
    duplicate: !doc.created,
    submitted: Boolean(Number(row.submitted)),
    lineAccounts: [...new Set(accounts)],
    partyCreated: out.partiesCreated[0] ?? null,
    replacesCancelled: doc.replacesCancelled ?? null,
  };
}

interface Converted {
  source: string;
  series: string;
  number: string;
  taxId: string;
  /** The invoice's own currency. */
  currency: string;
  /** As the row states them, e.g. "9,99 EUR" and "25.123 VND/EUR"; null if it does not. */
  original: string | null;
  rate: string | null;
  /** Booked at the list's amounts, in the company currency. */
  net: string;
  vat: string;
}

interface ForeignBasis {
  foreignNet: number;
  foreignCurrency: string;
  foreignExchangeRate: number;
}

/**
 * The foreign basis of a row converted on the list: the original net and
 * rate as the row states them ("0,56 USD", "25.432 VND/USD"), for the one
 * taxed rate it has. Refused when it cannot be read: the core bounds a
 * converted row's stated VAT by its basis.
 */
function foreignBasis(
  c: Converted,
  lines: { category: VatCategory; net: Units; vat: Units }[]
): ForeignBasis | { reason: string; message: string } {
  const minor = getCurrencyMinorUnit(c.currency)?.decimals ?? 2;
  const original = c.original
    ? parseBankAmount(c.original.replace(/[A-Za-z]/g, ''), minor)
    : null;
  const rate = c.rate
    ? parseBankAmount(c.rate.replace(/[A-Za-z/]/g, ''), 0)
    : null;
  if (!original || !rate || !(Number(original) > 0) || !(Number(rate) > 0)) {
    return {
      reason: 'basis-missing',
      message: `a ${c.currency} invoice converted on the list, but its ${
        !original ? `${c.currency} amount` : 'rate'
      } cannot be read from the row (${c.original ?? 'no amount'}, ${
        c.rate ?? 'no rate'
      }): the core needs the basis to check the printed VAT; book it by hand`,
    };
  }
  const taxed = lines.filter((l) => Number(l.category) > 0);
  if (taxed.length > 1) {
    return {
      reason: 'basis-ambiguous',
      message: `a ${
        c.currency
      } invoice converted on the list with VAT at ${taxed
        .map((l) => `${l.category}%`)
        .join(' and ')}: the row states one ${
        c.currency
      } amount, not one per rate; book it by hand`,
    };
  }
  return {
    foreignNet: Number(original),
    foreignCurrency: c.currency,
    foreignExchangeRate: Number(rate),
  };
}

/**
 * The VAT account of a pack template (e.g. VAT-10-IN → 1331 …), as this
 * company's books hold it now. #46 P0 (lead tools-task r43): no cache. A
 * module-level one keyed by the template's name gave a second company in
 * the same process the first one's account, and kept a template's old
 * account after it was edited; a few rows per invoice cost nothing to read.
 */
async function templateAccount(fyo: Fyo, template: string): Promise<string> {
  const [row] = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['account'],
    filters: { parent: template },
    orderBy: 'idx',
    order: 'asc',
    limit: 1,
  })) as { account: string }[];
  // agent-dev's review of f8a9c9b1 (lead r45): a template with no account
  // row (deleted, or emptied) is named, not left to surface as the core's
  // STATED_VAT_NO_ROW, which is P0's symptom with another cause.
  if (!row?.account)
    // On `lines` (agent-dev r83): `account` is the caller's line account,
    // not the template's; the template is named in details.
    throw fieldError(
      'lines',
      `VAT template ${template} has no account row (or doesn't exist); see get_tax_templates`,
      'NOT_FOUND',
      { template }
    );
  return row.account;
}

/** One tax row per taxed rate, with the printed VAT (and basis) as stated. */
async function statedTaxes(
  fyo: Fyo,
  taxOf: (category: VatCategory) => string,
  lines: { category: VatCategory; net: Units; vat: Units }[],
  basis: ForeignBasis | null
): Promise<DocValueMap[]> {
  const rows: DocValueMap[] = [];
  for (const l of lines) {
    const rate = Number(l.category);
    if (!(rate > 0) || l.vat === ZERO) continue;
    rows.push({
      account: await templateAccount(fyo, taxOf(l.category)),
      rate,
      statedAmount: fyo.pesa(formatUnits(l.vat, 0)),
      ...(basis ?? {}),
    });
  }
  return rows;
}

/** The core's verdict on the stated VAT, on an unsaved invoice. */
async function statedVatProblem(
  fyo: Fyo,
  schemaName: string,
  lines: BookLine[],
  taxOf: (category: VatCategory) => string,
  taxes: DocValueMap[]
): Promise<{ code: string; message: string } | null> {
  if (!taxes.length) return null;
  const doc = fyo.doc.getNewDoc(schemaName, {}) as Invoice;
  for (const l of lines) {
    await doc.append('items', {});
    const row = (doc.items as Doc[]).at(-1)!;
    await row.set('quantity', 1);
    await row.set('rate', fyo.pesa(formatUnits(l.net)));
    await row.set('tax', taxOf(l.category));
  }
  await doc.set('taxes', taxes);
  await doc.runFormulas();
  try {
    await doc.validateVietnamTaxes();
  } catch (e) {
    if (e instanceof InvoiceTaxError) {
      return {
        code: e.code,
        message: `${e.code}: ${e.message.replace(/^[^:]*:\s*/, '')}`,
      };
    }
    throw e;
  }
  return null;
}

function conversionNote(c: Converted, currency: string): string {
  const stated = [c.original, c.rate && `rate ${c.rate}`]
    .filter(Boolean)
    .join(', ');
  return `Invoice in ${c.currency}${
    stated ? ` (${stated})` : ''
  }; booked at the ${currency} amounts of the VAT list it came from.`;
}

function addTotals(
  totals: Map<string, { net: Units; vat: Units; invoices: number }>,
  lines: { category: VatCategory; net: Units; vat: Units }[]
) {
  for (const l of lines) {
    const t = totals.get(l.category) ?? { net: ZERO, vat: ZERO, invoices: 0 };
    totals.set(l.category, {
      net: t.net + l.net,
      vat: t.vat + l.vat,
      invoices: t.invoices + 1,
    });
  }
}

const COMMON_DESCRIPTION =
  "E-invoice XML is booked one line per printed line (HHDVu: its name and amount before VAT, quantity 1), so the core's bound is ±1 đồng per printed line; an XML invoice whose lines cannot be booked one by one (a commercial discount line, lines that do not add up to the VAT summary by rate) is booked one line per rate instead and listed in linesPerRate with the reason. A list (vat-list) is booked one line per VAT rate. Each line has the pack's VAT template, and the series, number and date go in invoiceSeries, invoiceNumber and invoiceDate. The VAT printed per rate is passed to the core as stated (one tax row per rate, statedAmount); the core accepts it within its bounds (±1 đồng per invoice line at that rate) and posts it exactly. For a USD/EUR invoice converted on a VND list, the row's stated original amount and rate go with it as the basis (foreignNet, foreignCurrency, foreignExchangeRate), and the core bounds the VAT by that basis; a converted row whose amount or rate cannot be read is refused (basis-missing). The core's refusals (STATED_VAT_*) are listed per invoice as reason stated-vat with coreCode, never adjusted. Also refused and listed: adjustment invoices, invoices whose amounts are in a foreign currency (a USD/EUR invoice on a list whose declared unit is the company currency, such as a Bảng kê \"Đơn vị tiền: Đồng Việt Nam (VND)\", is booked at the list's amounts, its stated original amount and rate in the notes, and listed in convertedOnList; Pacioli never converts), rows with no rate whose VAT fits no single rate (a row with VAT but no rate takes the one rate of 10, 8 or 5 that gives its VAT exactly; listed in ratesInferred), rows with no rate and no VAT unless blankRate says their category, unreadable rows. A dated row with amounts whose series or number can't be read refuses the whole list, dry runs included. Replaced and cancelled invoices are skipped. Missing parties are created from the tax code and name (createParties). Idempotent per party tax code, series and number: an invoice already in the books counts as existing (a cancelled purchase invoice doesn't: it is entered again, and the row names it in replacesCancelled; a cancelled sale does, unless it was to another customer), and one the source now describes differently (its date, its net or VAT per rate, or the foreign basis of its VAT) is listed under conflicts, never as existing. `byRate` gives invoices, net and VAT per category. Posts nothing: request_batch_approval { documents: drafts }, then submit_batch.";

/**
 * Issue 339: the tax codes whose invoices are the company's own sales: the
 * one saved in Pacioli, else the one given. Without either, an invoice that
 * names its seller can't be told from a supplier's: refused, and asked for.
 */
async function ownTaxCodes(
  fyo: Fyo,
  given: string | undefined,
  invoices: VatInvoice[],
  parties: PartyIndex
): Promise<string[]> {
  const saved = plainTaxCode((await taxCodeOf(fyo))?.value ?? '');
  const other = plainTaxCode(given ?? '');
  if (!saved && !other) {
    if (invoices.some((i) => i.sellerTaxId !== undefined))
      throw fieldError(
        'sellerTaxId',
        "Pacioli doesn't know this company's tax code, so it can't tell the company's own invoices from a supplier's. Nothing was imported. Ask the Human for it, don't take it from the files: then save it with update_accounting_settings (taxCode), or give it here as sellerTaxId."
      );
    return [];
  }
  if (!saved) return [other];
  if (!other || isOwnTaxCode(saved, other)) return [saved];
  // A household's older code, from before the owner's personal number (1 July
  // 2025): never one that a party in the books has.
  if (PERSONAL.test(saved) && OLDER.test(other)) {
    const party = [...parties.byTaxId].find(
      ([code]) => isOwnTaxCode(code, other) || isOwnTaxCode(other, code)
    );
    if (party)
      throw fieldError(
        'sellerTaxId',
        `${other} is the tax code of ${party[1].name} in these books, so it isn't this household's older one. Nothing was imported. A supplier's invoice is a purchase.`
      );
    return [saved, other];
  }
  throw fieldError(
    'sellerTaxId',
    `the company's tax code saved in Pacioli is ${saved}, not ${other}. Nothing was imported. Leave sellerTaxId out; if the saved one is wrong, ask the Human.${
      PERSONAL.test(other) ? await personalNumberNote(fyo) : ''
    }`
  );
}

/** A household's tax code since 1 July 2025: its owner's personal number. */
const PERSONAL = /^\d{12}$/;
/** What the tax office gave before: ten digits, or three more for a location. */
const OLDER = /^\d{10}(\d{3})?$/;
const OLDER_ENDED = '2025-06-30';

/** Issue 339: a household whose saved code is still the older one. */
async function personalNumberNote(fyo: Fyo): Promise<string> {
  const type = (await storedOrganizationType(fyo)) ?? '';
  return PERSONAL_TAX_CODE_TYPES.includes(type)
    ? " If this is the owner's personal number, which has been a household's tax code since 1 July 2025, ask the Human and save it with update_accounting_settings (taxCode)."
    : '';
}

/**
 * Issue 339: what the Human should hear about whose invoices came in: those
 * under a household's older code, and a branch's.
 */
function sellerNotes(own: string[], taken: VatInvoice[]): string[] {
  const by = new Map<string, VatInvoice[]>();
  for (const inv of taken) {
    const code = plainTaxCode(inv.sellerTaxId ?? '');
    by.set(code, [...(by.get(code) ?? []), inv]);
  }
  const from = (n: number) => (n === 1 ? '1 invoice is' : `${n} invoices are`);
  const notes: string[] = [];
  for (const [code, list] of by) {
    if (own[1] && isOwnTaxCode(own[1], code)) {
      const late = list.some((i) => (i.date ?? '') > OLDER_ENDED);
      notes.push(
        `${from(
          list.length
        )} from tax code ${code}, given as this household's older one. Tell the Human, who knows it from the old tax registration.${
          late ? ' It ended on 30 June 2025.' : ''
        }`
      );
    } else if (branchOf(own, code))
      notes.push(
        `${from(
          list.length
        )} from branch ${code}. If it files its own VAT return, tell the Human before you go on.`
      );
  }
  return notes;
}

/** Issue 339: a branch numbers its invoices itself, beside the company's. */
function branchOf(own: string[], sellerTaxId: string | undefined): string {
  const code = plainTaxCode(sellerTaxId ?? '');
  return code.length === 13 && !own.includes(code) ? code.slice(10) : '';
}

/** Issue 339: whether a cancelled sale was to this invoice's customer. */
async function soldTo(
  fyo: Fyo,
  name: string,
  inv: VatInvoice,
  parties: PartyIndex
): Promise<boolean> {
  const party = String(await fyo.getValue(SALES_INVOICE, name, 'party'));
  const taxId = plainTaxCode(parties.byName.get(party)?.taxId ?? '');
  return (
    (taxId !== '' && taxId === plainTaxCode(inv.taxId)) ||
    principalKey(party) === principalKey(inv.partyName)
  );
}

// Validate the entire file before either importer can create parties or drafts.
function checkedVatList(
  content: string,
  side: Side,
  delimiter = ',',
  sign?: DecimalSign,
  see?: SeeCell
): VatInvoice[] {
  const {
    invoices,
    badRows: issues,
    purchaseHeading,
  } = parseVatList(parseCsv(content, delimiter), side, sign, see);
  if (purchaseHeading)
    throw fieldError(
      'content',
      `this is a list of purchases: it names the seller and no buyer ("${purchaseHeading}"). Nothing was imported. As sales, every supplier would become a customer. Use import_purchase_invoices.`
    );
  // Only identifier errors have a ten-row limit. Report every line of
  // every conflicting invoice, even in a file that also has bad IDs.
  const conflicts = issues.filter((r) => r.conflict);
  const badRows = issues.filter((r) => !r.conflict);
  const messages: string[] = [];
  if (conflicts.length) {
    // task w1212 (ci1 follow-up, item 19b): each invoice's sentence once,
    // after all its rows; English before Vietnamese, sentence by sentence.
    const byInvoice = new Map<string, number[]>();
    for (const { row, message } of conflicts)
      byInvoice.set(message, [...(byInvoice.get(message) ?? []), row]);
    messages.push(
      [...byInvoice]
        .map(
          ([message, rows]) =>
            `${rows.length === 1 ? 'row' : 'rows'} ${rows.join(
              ', '
            )}: ${message}`
        )
        .join('; '),
      badRows.length
        ? 'Correct the conflicting values and import the list again. Hãy sửa các giá trị không thống nhất rồi nhập lại bảng kê. Không có dữ liệu nào được lưu.'
        : 'Correct the conflicting values and import the list again. Nothing was saved. Hãy sửa các giá trị không thống nhất rồi nhập lại bảng kê. Không có dữ liệu nào được lưu.'
    );
  }
  if (badRows.length) {
    if (badRows[0].row === 0) throw fieldError('content', badRows[0].message);
    // Product/UX's words (task ci1, PRODUCTUX-1): the first 10 rows, the
    // way out, and the tools' usual ending (parties are made too).
    const count = badRows.length;
    const shown = badRows
      .slice(0, 10)
      .map(({ row, message }) => `row ${row}: ${message}`);
    const more = count - shown.length;
    const rest =
      more > 0 ? `; and ${more} more ${more === 1 ? 'row' : 'rows'}` : '';
    messages.push(
      count === 1
        ? `1 row can't be read as an invoice: ${shown[0]}. Correct the series (Ký hiệu) and number (Số hóa đơn) in this row of the file, or delete it if it isn't an invoice, then import the list again. Nothing was saved.`
        : `${count} rows can't be read as invoices: ${shown.join(
            '; '
          )}${rest}. Correct the series (Ký hiệu) and number (Số hóa đơn) in these rows of the file, or delete any row that isn't an invoice, then import the list again. Nothing was saved.`
    );
  }
  if (messages.length) throw fieldError('content', messages.join(' '));
  if (!invoices.length)
    throw fieldError('content', 'no invoice rows were found');
  return invoices;
}

type ListInput = {
  layout: string;
  content?: string;
  delimiter?: string;
  decimalSeparator?: DecimalSign;
  fromDate?: string;
  toDate?: string;
};

/** The lines of the list's invoices in the asked period. */
const linesOf = (invoices: VatInvoice[], input: ListInput) =>
  new Set(
    invoices
      .filter(
        (i) =>
          (!input.fromDate || (i.date ?? '') >= input.fromDate) &&
          (!input.toDate || (i.date ?? '9') <= input.toDate)
      )
      .flatMap((i) => i.rows)
  );

/** Issue 471. An e-invoice's XML has one way to write an amount. */
function askList(fyo: Fyo, side: Side, input: ListInput) {
  if (input.layout !== 'vat-list' || input.decimalSeparator || !input.content)
    return [];
  const cells: FileCell[] = [];
  const { invoices } = parseVatList(
    parseCsv(input.content, input.delimiter ?? ','),
    side,
    undefined,
    (c) => cells.push(c)
  );
  const used = linesOf(invoices, input);
  return twoWayIssues(
    readInTwoWays(cells, companyDecimals(fyo), (c) => used.has(c.line))
  );
}

/** The list's invoices, and what its amounts were read as. */
function readList(side: Side, input: ListInput & { content: string }) {
  const cells: FileCell[] = [];
  const sign = input.decimalSeparator;
  const invoices = checkedVatList(
    input.content,
    side,
    input.delimiter,
    sign,
    (c) => cells.push(c)
  );
  const used = linesOf(invoices, input);
  return {
    invoices,
    read: amountsRead(
      cells.filter((c) => used.has(c.line)),
      (x) => readAmount(x, sign)
    ),
  };
}

export const importSalesInvoicesTool: WriteTool = {
  name: 'import_sales_invoices',
  kind: 'write',
  description: `Import issued sales e-invoices as DRAFT sales invoices, from e-invoice XML (meInvoice; layout einvoice-xml, e.g. series 1C26TXX) or a sales invoice list (layout vat-list). Only invoices this company issued: the seller is compared with the company's tax code, another seller's invoice is refused (not-our-invoice), and so is a list of purchases. sellerNotes in the answer (invoices under a household's older code, or a branch's): tell the Human before request_batch_approval. A supplier's XML file is a purchase: enter it with create_draft_purchase_invoice, with its series and number. Lines go to account (default 5113), the receivable to 131. Issue 321: \`vatOnDirectSale\` in the answer (a company that pays VAT as a percentage of revenue issued invoices with VAT): tell the Human its message and act on its \`steps\` before request_batch_approval. ${COMMON_DESCRIPTION}`,
  input: salesInput,
  askFirst: ({ fyo }, input: InferShape<typeof salesInput.shape>) =>
    Promise.resolve(askList(fyo, 'sales', input)),
  async run(ctx, input: InferShape<typeof salesInput.shape>, call) {
    let invoices: VatInvoice[];
    let read: AmountsRead[] | undefined;
    if (input.layout === 'einvoice-xml') {
      if (!input.files?.length)
        throw fieldError('files', 'layout einvoice-xml needs files');
      invoices = input.files.map((f) => parseEInvoiceXml(f.content, f.name));
    } else {
      if (!input.content)
        throw fieldError('content', 'layout vat-list needs content');
      ({ invoices, read } = readList('sales', {
        ...input,
        content: input.content,
      }));
    }
    const result = await importVatInvoices(
      ctx.fyo,
      'sales',
      invoices,
      input,
      call.key
    );
    return {
      result: {
        layout: input.layout,
        ...result,
        ...(read ? { amountsRead: read } : {}),
      },
      reference: null,
    };
  },
};

export const importPurchaseInvoicesTool: WriteTool = {
  name: 'import_purchase_invoices',
  kind: 'write',
  description: `Import purchase invoices from the tax portal's purchase invoice list, or a Bảng kê mua vào (layout vat-list, CSV), as DRAFT purchase invoices. Lines go to the supplier's account from accounts [{ taxId, account }], else account; the payable to 331, VAT to 1331; for lines on a fixed asset (211, 212, 213, 217, 241), to 1332 when the company has VAT-<rate>-IN-TSCD (create_tax_template adds it; add it before the import, at each rate you need). A drafted row with fixedAssetOn1331 had no such template: tell the Human its message. Issue 381: this is a way to enter a fixed asset's bill, such as a car's: account "2111" (Circular 133) or "211" (Circular 99); with other invoices in the list, name only its seller in accounts (JOURNAL_RECIPES.md, 5a). Only when the document, the Human or the accountant says that it is a fixed asset. Issue 340: a drafted row with controlFindings looks like a bill that is in the books already, often one made from a goods receipt without its series and number. Tell the Human before request_approval; if it is the same invoice, discard_draft this row's draft, and don't draft it again. An invoice in the books in several bills, one for each delivery, is compared with their sum and named in parts. ${COMMON_DESCRIPTION}`,
  input: purchaseInput,
  askFirst: ({ fyo }, input: InferShape<typeof purchaseInput.shape>) =>
    Promise.resolve(askList(fyo, 'purchase', input)),
  async run(ctx, input: InferShape<typeof purchaseInput.shape>, call) {
    const { invoices, read } = readList('purchase', input);
    const result = await importVatInvoices(
      ctx.fyo,
      'purchase',
      invoices,
      input,
      call.key
    );
    return {
      result: { layout: input.layout, ...result, amountsRead: read },
      reference: null,
    };
  },
};
