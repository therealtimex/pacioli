/**
 * Tax templates (#8): create one, change one nothing has used yet, and read
 * them with where they are used. Drafts name a template per line
 * (create_draft_sales_invoice, create_draft_purchase_invoice,
 * update_draft_invoice), and the core computes the tax rows from it.
 *
 * A recorded configuration change, no approval, as for the chart (#7): a
 * template posts nothing by itself. Each change leaves the AgentToolCall row
 * and an insert-only AuditRecord (TaxTemplateAdded, TaxTemplateChanged) with
 * the template before and after, written in the same transaction.
 *
 * A template a document line names is frozen. The core reads an invoice's
 * tax rows from its template whenever the invoice is synced again, posted
 * ones included (a payment or a return re-syncs the invoice it settles), and
 * a payment reads the template's payment account the same way. Changing a
 * used template would change what posted invoices say they charged and what
 * their payments post, away from what the ledger holds; and a draft under
 * approval would no longer match what was approved. So a change to a used
 * template is refused, and the way forward is a new template.
 *
 * The Vietnam pack's VAT templates (`VAT-<rate>-OUT`, `VAT-<rate>-IN`) are
 * read by their name (the VAT category and side of the VAT invoice list), so
 * those names are reserved: no new template may take one, and the pack's own
 * are not changed here.
 *
 * #120 SG4: in a Singapore company, the pack's GST code templates (SR, ZR,
 * ES33, ESN33, OS, TX, ZP, EP, OP, NR; regional/sg.ts) are kept the same
 * way, as setup makes them: a document's side, and later the GST return's
 * boxes, are read from the name. Only the pack's own template is kept, so a
 * Singapore company that has none (made before SG4, or on another chart)
 * may make the codes itself. Elsewhere a template may well be called TX.
 *
 * #120 SG9a: SRLVG, SRCA-S and ME are reserved the same way. SG4 makes
 * templates only at setup, so a Singapore company made before SG9a lacks
 * them, and the agent adds each with create_tax_template. Under those three
 * names only the pack's own is made, or kept by update_tax_template: the
 * code as spelled, one row on its side's GST account at its rate, with no
 * payment account (`sgShapeRefusal`). SG4's ten keep verifier S2-1's rule
 * above: a name the company lacks is open to the owner's own.
 *
 * #120 SG9b: TXCA and TXRC-TS are reserved as SG9a's three are, in their
 * own shape: two rows, GST-Input at +9% then GST-Output at -9%, no payment
 * account (regional/sg.ts `sgGstCodeRows`). Setup makes TXCA; the agent
 * adds TXRC-TS when the owner says the company is under reverse charge, and
 * TXCA to a company made before SG9b. A rate below 0 is refused as before
 * (the same words, on the row's rate) under any other name, and in any
 * other shape under these two (`negativeRateRefusal`, then the shape
 * check). Each answer that makes one carries a note for the agent
 * (`sgCodeNote`): who the code is for, and that reverse charge is a preview
 * until a Singapore accountant says who should use it (plan-120 Q-SG9c-13).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { rowFields, taxRowChange } from 'models/baseModels/Tax/Tax';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { accountSideOf } from 'models/baseModels/Tax/taxSide';
import {
  categoryRate,
  FIXED_ASSET_VAT_ACCOUNT,
  parseVatTemplateName,
} from 'regional/vn';
import {
  SG9A_CODES,
  SG_TWO_SIDED_CODES,
  SgGstCode,
  isSingaporeCompany,
  sgGstCodeRows,
  sgGstCodeSide,
} from 'regional/sg';
import {
  cleanJurisdiction,
  hasJurisdictions,
  jurisdictionKey,
  jurisdictionSpellings,
  JURISDICTION_TYPES,
  JurisdictionType,
} from 'regional/us/jurisdiction';
import {
  configAuditName,
  configAuditsFor,
  recordConfigAudit,
} from '../auditLog';
import { AgentToolError, fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { ChartAccount, findChartAccount } from './chart';

const TAX = ModelNameEnum.Tax as string;
const TAX_DETAIL = 'TaxDetail';

/**
 * At most 4 decimals, up to 100. #120 SG9b: a minus sign passes the
 * pattern, and `negativeRateRefusal` refuses it, in the pattern's own
 * words, except in a Singapore company's TXCA and TXRC-TS.
 */
const RATE_PATTERN = /^-?\d{1,3}(\.\d{1,4})?$/;
const RATE_HINT =
  'must be a percentage from 0 to 100 as a decimal string with at most 4 decimals, such as "18" or "2.5"';

/** Account types a tax row must not post to: party, cash and stock accounts. */
const NOT_FOR_TAX = new Set([
  'Receivable',
  'Payable',
  'Bank',
  'Cash',
  'Stock',
  'Stock Received But Not Billed',
]);

export interface TaxRowOut {
  account: string;
  /** The account's code (its account number), or null. */
  accountNumber: string | null;
  /** Where a payment of the invoice moves this tax to, or null. */
  paymentAccount: string | null;
  rate: number;
  /** US companies only (#30): who the row's tax is owed to, or null. */
  jurisdiction?: string | null;
  /** US companies only (#30): State, County, City or District, or null. */
  jurisdictionType?: JurisdictionType | null;
}

export interface TaxUse {
  schemaName: string;
  name: string;
  /** An order never posts: it has its own, confirmed or closed among them. */
  status: 'draft' | 'posted' | 'confirmed' | 'closed' | 'cancelled' | 'missing';
}

export interface TaxTemplateOut {
  name: string;
  details: TaxRowOut[];
  /** The rates added up. */
  totalRate: number;
  /** The documents whose lines name it; the first 50 of `documentCount`. */
  usedBy: TaxUse[];
  /** Issue 332: how many documents name it, those not in `usedBy` too. */
  documentCount: number;
  /** How many document lines name it, all documents counted. */
  lineCount: number;
  /** True when a line names it: its rows can no longer change. */
  frozen: boolean;
  /**
   * Why (issue 332): a posted document names it; else a confirmed order; else
   * another one (a draft, a quote, a cancelled document). Null: not frozen.
   */
  frozenBy: 'posted' | 'order' | 'document' | null;
  /** Items and item groups that take it as their default. */
  defaultFor: { schemaName: string; name: string }[];
  /**
   * True for the Vietnam pack's VAT templates (`VAT-10-OUT`, …) and, in a
   * Singapore company, the pack's GST codes (`SR`, `TX`, …).
   */
  reserved: boolean;
}

const USED_BY_CAP = 50;
/** Documents whose status is read in one query. */
const READ_AT_ONCE = 500;
/** Submitted like an invoice, but it posts nothing. */
const QUOTE = ModelNameEnum.SalesQuote as string;

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

/** The schemas whose fields link a Tax: child tables (lines) and masters. */
function taxLinks(fyo: Fyo) {
  const lines: { schemaName: string; field: string }[] = [];
  const masters: { schemaName: string; field: string }[] = [];
  for (const schema of Object.values(fyo.schemaMap)) {
    if (!schema || schema.isSingle) continue;
    for (const f of schema.fields) {
      if (f.fieldtype !== 'Link' || (f as { target?: string }).target !== TAX)
        continue;
      (schema.isChild ? lines : masters).push({
        schemaName: schema.name,
        field: f.fieldname,
      });
    }
  }
  return { lines, masters };
}

async function rowsOf(fyo: Fyo, names: string[]) {
  if (!names.length) return new Map<string, TaxRowOut[]>();
  const withJurisdiction = hasJurisdictions(fyo);
  const rows = (await fyo.db.getAllRaw(TAX_DETAIL, {
    fields: [
      'parent',
      'account',
      'payment_account',
      'rate',
      'idx',
      ...(withJurisdiction ? ['jurisdiction', 'jurisdictionType'] : []),
    ],
    filters: { parent: ['in', names] } as never,
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  const numbers = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountNumber'],
      })) as { name: string; accountNumber: string | null }[]
    ).map((a) => [a.name, a.accountNumber?.trim() || null])
  );
  const out = new Map<string, TaxRowOut[]>();
  for (const r of rows) {
    const list = out.get(r.parent as string) ?? [];
    list.push({
      account: r.account as string,
      accountNumber: numbers.get(r.account as string) ?? null,
      paymentAccount: (r.payment_account as string) || null,
      rate: Number(r.rate),
      ...(withJurisdiction
        ? {
            jurisdiction: (r.jurisdiction as string) || null,
            jurisdictionType: (r.jurisdictionType as JurisdictionType) || null,
          }
        : {}),
    });
    out.set(r.parent as string, list);
  }
  return out;
}

/**
 * How the documents stand, in one read for each kind. Issue 316: an order has
 * no `submitted` or `cancelled` column to read, and says it in `status`.
 */
async function usesOf(
  fyo: Fyo,
  documents: { schemaName: string; name: string }[]
): Promise<TaxUse[]> {
  const found = new Map<string, TaxUse['status']>();
  for (const schemaName of new Set(documents.map((d) => d.schemaName))) {
    const posts = Boolean(fyo.schemaMap[schemaName]?.isSubmittable);
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', ...(posts ? ['submitted', 'cancelled'] : ['status'])],
      filters: {
        name: [
          'in',
          documents
            .filter((d) => d.schemaName === schemaName)
            .map((d) => d.name),
        ],
      } as never,
    })) as Record<string, unknown>[];
    for (const r of rows)
      found.set(
        documentKey(schemaName, String(r.name)),
        !posts
          ? (r.status as TaxUse['status'])
          : r.cancelled
          ? 'cancelled'
          : r.submitted
          ? 'posted'
          : 'draft'
      );
  }
  return documents.map(({ schemaName, name }) => ({
    schemaName,
    name,
    status: found.get(documentKey(schemaName, name)) ?? 'missing',
  }));
}

const documentKey = (schemaName: string, name: string) =>
  `${schemaName}\u0000${name}`;

/** The document lines that name `name`, and the masters that default to it. */
export async function taxTemplateUsage(fyo: Fyo, name: string) {
  const { lines, masters } = taxLinks(fyo);
  const documents = new Map<string, { schemaName: string; name: string }>();
  let lineCount = 0;
  for (const { schemaName, field } of lines) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['parent', 'parentSchemaName'],
      filters: { [field]: name },
    })) as { parent: string; parentSchemaName: string }[];
    lineCount += rows.length;
    for (const r of rows)
      documents.set(documentKey(r.parentSchemaName, r.parent), {
        schemaName: r.parentSchemaName,
        name: r.parent,
      });
  }
  // Issue 332: all are counted and only the first are listed. The reason is
  // looked for among all of them, until a posted one is found.
  const all = [...documents.values()];
  const usedBy: TaxUse[] = [];
  let frozenBy: TaxTemplateOut['frozenBy'] = all.length ? 'document' : null;
  for (
    let at = 0;
    at < all.length && frozenBy !== 'posted';
    at += READ_AT_ONCE
  ) {
    const uses = await usesOf(fyo, all.slice(at, at + READ_AT_ONCE));
    if (!at) usedBy.push(...uses.slice(0, USED_BY_CAP));
    if (uses.some((u) => u.status === 'posted' && u.schemaName !== QUOTE))
      frozenBy = 'posted';
    else if (uses.some((u) => u.status === 'confirmed')) frozenBy = 'order';
  }
  const defaultFor: { schemaName: string; name: string }[] = [];
  for (const { schemaName, field } of masters) {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { [field]: name },
    })) as { name: string }[];
    defaultFor.push(...rows.map((r) => ({ schemaName, name: r.name })));
  }
  return {
    usedBy,
    documentCount: all.length,
    lineCount,
    frozenBy,
    defaultFor,
  };
}

const total = (rows: TaxRowOut[]) =>
  Math.round(rows.reduce((sum, r) => sum + r.rate, 0) * 10000) / 10000;

export async function getTaxTemplate(
  fyo: Fyo,
  name: string
): Promise<TaxTemplateOut> {
  const details = (await rowsOf(fyo, [name])).get(name) ?? [];
  const usage = await taxTemplateUsage(fyo, name);
  return {
    name,
    details,
    totalRate: total(details),
    ...usage,
    frozen: usage.lineCount > 0,
    reserved:
      parseVatTemplateName(name) !== null || sgPackTemplate(fyo, name, details),
  };
}

/** The template an agent named: exact, else the one name differing in case. */
async function findTemplate(
  fyo: Fyo,
  value: string,
  field: string
): Promise<string> {
  const v = value.trim();
  if (await fyo.db.exists(TAX, v)) return v;
  const same = (
    (await fyo.db.getAllRaw(TAX, { fields: ['name'] })) as { name: string }[]
  ).filter((t) => t.name.toLowerCase() === v.toLowerCase());
  if (same.length === 1) return same[0].name;
  throw fieldError(
    field,
    `tax template "${v}" does not exist; see get_tax_templates`,
    'NOT_FOUND'
  );
}

const getInput = s.object({
  name: s.optional(
    s.string({
      max: 140,
      description:
        'One template by name; omit for all. Each comes with its rows, where it is used and whether it can still change.',
    })
  ),
});

export const getTaxTemplatesTool: ReadTool = {
  name: 'get_tax_templates',
  kind: 'read',
  description:
    'The tax templates: each with its rows (account and code, payment account, rate), the total rate, the documents whose lines name it (`usedBy`: the first 50; `documentCount` and `lineCount` count them all), the items and item groups that default to it, and `frozen` (a used template cannot change; make a new one; `frozenBy`: `posted`, a posted document names it; `order`, a confirmed order; `document`, another one, such as a draft). With `name`, that one only (NOT_FOUND on name).',
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    const { fyo } = ctx;
    if (input.name) {
      const name = await findTemplate(fyo, input.name, 'name');
      return { templates: [await getTaxTemplate(fyo, name)] };
    }
    const names = (
      (await fyo.db.getAllRaw(TAX, {
        fields: ['name'],
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((t) => t.name);
    const templates: TaxTemplateOut[] = [];
    for (const name of names) templates.push(await getTaxTemplate(fyo, name));
    return { templates };
  },
};

/** The AuditRecords of a template's changes, oldest first (the view). */
export function taxTemplateHistory(fyo: Fyo, name: string) {
  return configAuditsFor(fyo, TAX, name);
}

/* ------------------------------------------------------------------ */
/* Input                                                               */
/* ------------------------------------------------------------------ */

const rowInput = s.object({
  account: s.string({
    max: 200,
    description:
      'The account the tax posts to, by name or code: an enabled leaf asset or liability account in the company currency (not a receivable, payable, bank, cash or stock account).',
  }),
  rate: s.string({
    max: 8,
    pattern: RATE_PATTERN,
    patternHint: RATE_HINT,
    description:
      'The rate in percent, as a decimal string from 0 to 100: "18", "2.5", "0". Below 0 only in a Singapore company\'s TXCA and TXRC-TS, whose second row is GST-Output at "-9".',
  }),
  paymentAccount: s.optional(
    s.nullable(
      s.string({
        max: 200,
        description:
          'Optional: when a payment settles an invoice with this tax, the core moves the tax from `account` to this account, rounded to the currency (e.g. tax withheld). By name or code, the same rules as `account`, and not `account` itself. Omit or null for none. A journal entry settling such an invoice moves its part too, by generated lines (heldTaxOf); a foreign-currency invoice is settled that way.',
      })
    )
  ),
  jurisdiction: s.optional(
    s.nullable(
      s.string({
        max: 140,
        description:
          'US companies only (#30): who this row\'s tax is owed to, e.g. "California", "Los Angeles County"; get_sales_tax_liability reports by it. Elsewhere refused. Omit or null for none.',
      })
    )
  ),
  jurisdictionType: s.optional(
    s.nullable(
      s.enum(
        JURISDICTION_TYPES,
        'US companies only (#30), with `jurisdiction`: State, County, City or District.'
      )
    )
  ),
});

const detailsInput = s.array(rowInput, {
  min: 1,
  max: 10,
  description:
    'The rows, in order; each charges `rate` percent of the line amount to its account. Given whole: it replaces the template’s rows. One row per account.',
});

type RowIn = InferShape<typeof rowInput.shape>;

type RowResolved = {
  account: string;
  payment_account: string | null;
  rate: number;
  /** US companies only (#30); absent elsewhere. */
  jurisdiction?: string | null;
  jurisdictionType?: JurisdictionType | null;
};

async function checkAccount(
  fyo: Fyo,
  value: string,
  field: string
): Promise<ChartAccount> {
  const a = await findChartAccount(fyo, value, field);
  const problem = a.isGroup
    ? 'is a group; a tax posts to a leaf account'
    : a.disabled
    ? 'is disabled'
    : !['Asset', 'Liability'].includes(a.rootType)
    ? `is an ${a.rootType.toLowerCase()} account; tax is owed (a liability) or reclaimable (an asset), so the tax accounts' movement stays the invoices' tax`
    : a.accountType && NOT_FOR_TAX.has(a.accountType)
    ? `is a ${a.accountType} account; tax on it would mix with the amounts it settles`
    : a.currency && a.currency !== companyCurrency(fyo)
    ? `is in ${
        a.currency
      }; tax posts in the company currency (${companyCurrency(fyo)})`
    : null;
  if (problem) throw fieldError(field, `"${a.name}" ${problem}`);
  return a;
}

async function resolveRows(fyo: Fyo, rows: RowIn[]): Promise<RowResolved[]> {
  const out: RowResolved[] = [];
  const withJurisdiction = hasJurisdictions(fyo);
  // tools-dev's #30 review: one jurisdiction, one spelling. Cleaned (NFC,
  // trimmed, spaces collapsed); one matching a jurisdiction already on a
  // template by its folded key is stored as that one is spelled.
  const spellings = withJurisdiction
    ? await jurisdictionSpellings(fyo)
    : new Map<string, string>();
  for (const [i, row] of rows.entries()) {
    const path = `details[${i}]`;
    const cleaned = cleanJurisdiction(row.jurisdiction);
    const jurisdiction = cleaned
      ? spellings.get(jurisdictionKey(cleaned)) ?? cleaned
      : null;
    if (jurisdiction && withJurisdiction) {
      spellings.set(jurisdictionKey(jurisdiction), jurisdiction);
    }
    const jurisdictionType = row.jurisdictionType ?? null;
    if (!withJurisdiction && (jurisdiction || jurisdictionType)) {
      throw fieldError(
        `${path}.${jurisdiction ? 'jurisdiction' : 'jurisdictionType'}`,
        'a sales tax jurisdiction is for US companies (#30); omit it'
      );
    }
    if (jurisdictionType && !jurisdiction) {
      throw fieldError(
        `${path}.jurisdictionType`,
        'names the kind of a jurisdiction; give `jurisdiction` too'
      );
    }
    const rate = Number(row.rate);
    if (rate > 100)
      throw fieldError(`${path}.rate`, `${row.rate} is over 100 percent`);
    const account = await checkAccount(fyo, row.account, `${path}.account`);
    const earlier = out.findIndex((r) => r.account === account.name);
    if (earlier !== -1) {
      throw fieldError(
        `${path}.account`,
        `"${account.name}" is also details[${earlier}]'s; give one row per account with the rates added up`
      );
    }
    // Open again since core-dev's fix (master a5ad6ee4): a payment's
    // transfer of a payment-account tax is rounded to the minor unit (r4 had
    // found 11.9988 moved, 0.0012 left; tools-verify2 r4/r5).
    let payment: string | null = null;
    if (row.paymentAccount) {
      payment = (
        await checkAccount(fyo, row.paymentAccount, `${path}.paymentAccount`)
      ).name;
      if (payment === account.name) {
        throw fieldError(
          `${path}.paymentAccount`,
          `is the row's own account; a payment would move the tax onto itself`
        );
      }
    }
    out.push({
      account: account.name,
      payment_account: payment,
      rate,
      ...(withJurisdiction ? { jurisdiction, jurisdictionType } : {}),
    });
  }
  return out;
}

/** The core's comparison (Tax.ts taxRowChange): same, fill or change. */
function rowChange(fyo: Fyo, a: TaxRowOut[], b: RowResolved[]) {
  const stored = a.map((r) => ({
    account: r.account,
    payment_account: r.paymentAccount,
    rate: r.rate,
    jurisdiction: r.jurisdiction,
    jurisdictionType: r.jurisdictionType,
  }));
  return taxRowChange(
    stored,
    b as unknown as Record<string, unknown>[],
    rowFields(hasJurisdictions(fyo))
  );
}

/**
 * #120 SG4 (verifier S2-1): the pack's own template for one of Singapore's
 * GST codes, in a Singapore company: named by the code, with one row on the
 * code's side's account (GST-Output or GST-Input) at the code's rate, as
 * setup makes it. Only these are kept. A company made before SG4, or on the
 * standard chart, has none: there the names are open, and an owner's own SR
 * on another account or rate may be changed like any template.
 * #120 SG9b: a two-sided code's (TXCA, TXRC-TS) is its two rows in order,
 * GST-Input at +9% then GST-Output at -9% (`sgGstCodeRows`).
 */
function sgPackTemplate(fyo: Fyo, name: string, details: TaxRowOut[]): boolean {
  if (!sgGstCodeSide(name) || !isSingaporeCompany(fyo)) return false;
  const rows = sgGstCodeRows(name as SgGstCode);
  return (
    details.length === rows.length &&
    rows.every(
      (r, i) =>
        details[i].account === r.account &&
        details[i].rate === r.rate &&
        !details[i].paymentAccount
    )
  );
}

/**
 * #120 sweep-3a2 (the SG9b verifier's S3-2): the two-sided codes (TXCA,
 * TXRC-TS) whose template the company has in the pack's shape, each read
 * once, by its name exactly as stored. An own template so named with other
 * rows (made before SG9b reserved the names) isn't the code: the F5 and the
 * listings read its lines as uncoded, as they did before SG9b.
 */
export async function sgTwoSidedPackCodes(fyo: Fyo): Promise<Set<string>> {
  const names = [...SG_TWO_SIDED_CODES];
  const rows = await rowsOf(fyo, names);
  return new Set(
    names.filter((n) => sgPackTemplate(fyo, n, rows.get(n) ?? []))
  );
}

/** "GST-Input at 9% and GST-Output at -9%": the pack's rows, in words. */
const rowsInWords = (code: SgGstCode) =>
  sgGstCodeRows(code)
    .map((r) => `${r.account} at ${r.rate}%`)
    .join(' and ');

/** The code's template, where the company has the pack's own. */
async function sgPackTemplateNamed(fyo: Fyo, name: string) {
  const code = name.toUpperCase();
  if (!sgGstCodeSide(code) || !isSingaporeCompany(fyo)) return null;
  if (!(await fyo.db.exists(TAX, code))) return null;
  const details = (await rowsOf(fyo, [code])).get(code) ?? [];
  return sgPackTemplate(fyo, code, details) ? code : null;
}

/**
 * #120 SG9a and SG9b: the names whose shape is kept when the agent makes
 * them: SG9a's three and SG9b's two-sided TXCA and TXRC-TS.
 */
const SHAPE_KEPT: readonly SgGstCode[] = [...SG9A_CODES, ...SG_TWO_SIDED_CODES];

/**
 * #120 SG9a (brief point 3): in a Singapore company, a template named
 * SRLVG, SRCA-S or ME is made, or changed, only as the pack makes it: the
 * code as spelled, one row on its side's GST account at its rate, no
 * payment account. The side check and the F5 read the code from the name,
 * so any other shape under it is refused; a new template in another case
 * ("srlvg") too, as SG4's reserved names are compared. A template stored
 * in another case before SG9a isn't read as the code, and is changed like
 * any other. Null when the rows are the pack's, or the name isn't one of
 * them.
 * #120 SG9b: TXCA and TXRC-TS the same way, in their two rows, GST-Input
 * at +9% then GST-Output at -9%: one row, other accounts, another rate or
 * a third row is refused.
 */
function sgShapeRefusal(
  fyo: Fyo,
  name: string,
  rows: RowResolved[],
  field: string,
  done: 'saved' | 'changed'
) {
  const code = (
    done === 'saved' ? name.trim().toUpperCase() : name
  ) as SgGstCode;
  if (!isSingaporeCompany(fyo) || !SHAPE_KEPT.includes(code)) return null;
  const asStored: TaxRowOut[] = rows.map((r) => ({
    account: r.account,
    accountNumber: null,
    paymentAccount: r.payment_account,
    rate: r.rate,
  }));
  if (name === code && sgPackTemplate(fyo, code, asStored)) return null;
  const [row] = sgGstCodeRows(code);
  const twoSided = SG_TWO_SIDED_CODES.includes(code);
  return fieldError(
    field,
    twoSided
      ? `${code} is one of the Singapore GST codes. Pacioli reads which side, and which GST return boxes, a line goes to from that name, so a template called ${code} is kept in the shape Pacioli makes it: named ${code}, with two rows, ${rowsInWords(
          code
        )}, in that order, and no payment account. Give it those rows, or give yours another name. Nothing was ${done}.`
      : `${code} is one of the Singapore GST codes. Pacioli reads which side, and which GST return box, a line goes to from that name, so a template called ${code} is kept as setup makes it: named ${code}, with one row on ${row.account} at ${row.rate}% and no payment account. Give it that row, or give yours another name. Nothing was ${done}.`,
    'VALIDATION_ERROR',
    { taxCode: 'RESERVED_NAME' }
  );
}

/**
 * #120 SG9b: a rate below 0 is refused as RATE_PATTERN refused it before
 * (VALIDATION_ERROR on the row's rate, the pattern's words), except under a
 * name that may hold the two-sided shape: TXCA or TXRC-TS in a Singapore
 * company, where the shape check then takes only GST-Output at -9. `name`
 * as the agent gave it, any case (create, and update before the template is
 * found), or `exact`, as stored (update, once found: a template stored as
 * "txca" isn't read as the code). "-0" is refused too, as before.
 */
function negativeRateRefusal(
  fyo: Fyo,
  name: string,
  details: RowIn[],
  exact = false
) {
  const i = details.findIndex((r) => r.rate.trim().startsWith('-'));
  if (i === -1) return null;
  const code = exact ? name : name.trim().toUpperCase();
  if (isSingaporeCompany(fyo) && SG_TWO_SIDED_CODES.includes(code as SgGstCode))
    return null;
  return fieldError(`details[${i}].rate`, RATE_HINT);
}

/**
 * #120 SG9b (brief point 1): the agent's note on a template it made under
 * TXCA or TXRC-TS in a Singapore company: who the code is for. English, for
 * the agent only. Undefined for any other template.
 */
export function sgCodeNote(fyo: Fyo, name: string): string | undefined {
  if (!isSingaporeCompany(fyo)) return undefined;
  if (name === 'TXRC-TS')
    return 'TXRC-TS is reverse charge on imported services and low-value goods: each purchase on it posts the GST as output tax (IRAS\'s SRRC) and claims it back as input tax, and the supplier is owed the net. Reverse charge applies only to a business not entitled to full input tax credit, or one that elects to apply it (IRAS e-Tax Guide "GST: Reverse charge", 4.1.2 and 4.5). The GST F5\'s Box 14 is only for such a business; with this template the F5 answers it from the books, and puts the value in Boxes 1 and 5 too ("How do I prepare my GST return?", Box 14). Treat it as a preview until a Singapore accountant confirms which companies should use it, and tell the owner so.';
  if (name === 'TXCA')
    return "TXCA is customer accounting on the buyer's side: a GST-registered company buying prescribed goods (mobile phones, memory cards, off-the-shelf software) for more than S$10,000 before GST, on one invoice from a GST-registered supplier, accounts for the GST on the supplier's behalf (IRAS's SRCA-C) and claims it back as input tax; the supplier is owed the net (IRAS e-Tax Guide \"GST: Customer Accounting for Prescribed Goods\", 3.2.1, 7.3 and 7.4). Use it only on such purchases.";
  return undefined;
}

/** What the agent should know, or tell the owner, of a template it made. */
async function templateNote(
  fyo: Fyo,
  name: string
): Promise<string | undefined> {
  const sg = sgCodeNote(fyo, name);
  if (sg || !isVietnamCompany(fyo)) return sg;
  // Issue 296: sales VAT held until the customer pays.
  for (const { account, paymentAccount } of (await getTaxTemplate(fyo, name))
    .details)
    if (
      paymentAccount &&
      paymentAccount !== account &&
      (await accountSideOf(fyo, paymentAccount)) === 'sales'
    )
      return `This template holds the VAT of a sale on ${account} until the customer pays. The VAT return counts it in the month of the sale all the same, paid or not (VAT Law Art. 8(1)), so the VAT can be due before the customer pays. Tell the owner so.`;
  return undefined;
}

/** The code as the pack spells it. */
function sgReservedName(code: string, field: string) {
  return fieldError(
    field,
    `${code} is one of the Singapore GST codes, and this company already has its template. Use that template, or give yours another name. Nothing was saved.`,
    'VALIDATION_ERROR',
    { taxCode: 'RESERVED_NAME' }
  );
}

/**
 * Issue 291: a template for input VAT on fixed assets is the one shape its
 * name says: one row on 1332 at that rate, no payment account.
 */
async function fixedAssetShapeRefusal(
  fyo: Fyo,
  name: string,
  rows: RowResolved[]
) {
  const { category } = parseVatTemplateName(name)!;
  const on = await getAccountByCode(fyo, FIXED_ASSET_VAT_ACCOUNT);
  const [row] = rows;
  if (
    on &&
    rows.length === 1 &&
    row.account === on.name &&
    row.rate === categoryRate(category) &&
    !row.payment_account
  )
    return null;
  return fieldError(
    'name',
    on
      ? `${name} is the name of Pacioli's template for purchase VAT on fixed assets: one row on ${on.name} at ${category}%, and no payment account. Give it that row, or give yours another name. Nothing was saved.`
      : `${name} is the name of a template for purchase VAT on fixed assets, on account 1332, which this company's chart doesn't have. Give yours another name. Nothing was saved.`,
    'VALIDATION_ERROR',
    { taxCode: 'RESERVED_NAME' }
  );
}

/**
 * Issue 291 (agent-dev): one of the three names a company adds, in other
 * letters. Said how to write it: under another name, imports wouldn't take it.
 */
function fixedAssetNameAs(name: string) {
  const exact = name.toUpperCase();
  const { category } = parseVatTemplateName(exact)!;
  return fieldError(
    'name',
    `Write the name exactly ${exact}, in capitals: Pacioli's template for purchase VAT on fixed assets, one row on ${FIXED_ASSET_VAT_ACCOUNT} at ${category}%, no payment account. Under another name, imports don't take it. Nothing was saved.`,
    'VALIDATION_ERROR',
    { taxCode: 'RESERVED_NAME', name: exact }
  );
}

function reservedName(name: string, field: string) {
  return fieldError(
    field,
    `"${name}" is a Vietnam VAT template name (VAT-<10|8|5|0|KCT|KKKNT>-<OUT|IN>): the VAT invoice list reads the VAT category and side from it, so these names belong to the Vietnam pack; choose another name. Only VAT-10-IN-TSCD, VAT-8-IN-TSCD and VAT-5-IN-TSCD can be added, in a Vietnamese company, for purchase VAT on fixed assets (account ${FIXED_ASSET_VAT_ACCOUNT})`,
    'VALIDATION_ERROR',
    { taxCode: 'RESERVED_NAME' }
  );
}

const forAudit = (t: TaxTemplateOut) => ({ name: t.name, details: t.details });

type Who = { agentId: string; reason: string };

async function resumed(fyo: Fyo, key: string, name: string) {
  const auditRecord = configAuditName(key, name);
  const done = await fyo.db.exists(ModelNameEnum.AuditRecord, auditRecord);
  const note = await templateNote(fyo, name);
  return {
    ...(await getTaxTemplate(fyo, name)),
    changed: done,
    auditRecord: done ? auditRecord : null,
    ...(note ? { note } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* create_tax_template                                                 */
/* ------------------------------------------------------------------ */

const createInput = s.object({
  ...writeFields,
  name: s.string({
    max: 140,
    description:
      'The template name drafts will name on their lines, e.g. "Sales Tax 8.25". Not taken by another template (letter case ignored).',
  }),
  details: detailsInput,
});

export const createTaxTemplateTool: WriteTool = {
  name: 'create_tax_template',
  kind: 'write',
  description:
    'Add a tax template: one or more rows, each a rate on an account (a recorded configuration change, no approval: it posts nothing). Drafts then name it per line (`tax`). Refuses a name already taken, letter case ignored (CONFLICT on name), a Vietnam VAT template name (except VAT-10-IN-TSCD, VAT-8-IN-TSCD and VAT-5-IN-TSCD, purchase VAT on fixed assets: one row on 1332 at the rate in the name, no payment account; propose one only when the purchase line itself is booked to 211, 213, 217 or 241, never from the name or price of the item; tools and supplies on 153 or 242 stay on 1331; and not in a company that can\'t deduct its VAT: tax group 1 or 2, a household, a landlord, the direct method), a Singapore GST code whose template the company has as setup makes it (RESERVED_NAME), in a Singapore company a template named SRLVG, SRCA-S, ME, TXCA or TXRC-TS (any case) that is not in the shape Pacioli makes it (RESERVED_NAME), a rate over 100, a rate below 0 (VALIDATION_ERROR on details[i].rate) except in a Singapore company\'s TXCA and TXRC-TS, two rows on one account, a paymentAccount equal to the row account, and an account that is a group, disabled, not an asset or liability, a receivable/payable/bank/cash/stock account, or in another currency; in a Vietnamese company, rows that put the VAT on imports (33312) on what a supplier is owed (IMPORT_VAT_ON_SUPPLIER: that VAT is paid to customs, so enter the bill without it and book the VAT with a journal entry, debit 1331, credit 33312); each refusal names the field (details[i].account, …). Singapore (#120 SG9a): a company made before SG9a lacks the GST codes SRLVG (imported low-value goods, 9%), SRCA-S (customer accounting, the supplier\'s side, no GST) and ME (imports with GST suspended, 0%); add each here as setup makes it, named by the code with one row and no payment account: SRLVG on GST-Output at 9, SRCA-S on GST-Output at 0, ME on GST-Input at 0. Singapore (#120 SG9b, preview): two codes post both output and input tax, each a template of two rows in this order, GST-Input at "9" then GST-Output at "-9", no payment account (the supplier is owed the net; the GST nets to zero): TXCA, customer accounting on the buyer\'s side (prescribed goods over S$10,000 from a GST-registered supplier), which setup makes and a company made before SG9b lacks; and TXRC-TS, reverse charge on imported services and low-value goods, which setup never makes: add it only when the owner says the company is under reverse charge (not entitled to full input tax credit, or electing it). In a Vietnamese company, a template that holds sales VAT until payment (paymentAccount 33311) returns `note`: the VAT return counts the sale in its own month all the same. In Singapore, making TXCA or TXRC-TS returns `note` too, for the agent: who the code is for (TXRC-TS: a preview until a Singapore accountant confirms who should use it). Leaves an AuditRecord (TaxTemplateAdded). Returns the template.',
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === TAX &&
      (await fyo.db.exists(TAX, call.reference.name))
    ) {
      return {
        result: await resumed(fyo, call.key, call.reference.name),
        reference: call.reference,
      };
    }
    const name = input.name;
    const negative = negativeRateRefusal(fyo, name, input.details);
    if (negative) throw negative;
    const vat = parseVatTemplateName(name.toUpperCase());
    if (vat && !(vat.fixedAssets && isVietnamCompany(fyo)))
      throw reservedName(name, 'name');
    if (vat && name !== name.toUpperCase()) throw fixedAssetNameAs(name);
    const sgCode = await sgPackTemplateNamed(fyo, name);
    if (sgCode) throw sgReservedName(sgCode, 'name');
    const taken = (
      (await fyo.db.getAllRaw(TAX, { fields: ['name'] })) as { name: string }[]
    ).find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (taken) {
      throw new AgentToolError(
        'CONFLICT',
        `name: tax template "${taken.name}" already exists${
          taken.name === name
            ? ''
            : ' (names are compared without regard to letter case)'
        }; change it with update_tax_template, or choose another name`,
        {
          field: 'name',
          issues: [{ field: 'name', message: 'already exists' }],
          taxCode: 'TAX_TEMPLATE_EXISTS',
          existing: await getTaxTemplate(fyo, taken.name),
        }
      );
    }
    const rows = await resolveRows(fyo, input.details);
    const shape =
      sgShapeRefusal(fyo, name, rows, 'name', 'saved') ??
      (vat ? await fixedAssetShapeRefusal(fyo, name, rows) : null);
    if (shape) throw shape;

    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = fyo.doc.getNewDoc(TAX, {
        name,
        details: rows.map((r) => ({ ...r })),
      });
      await doc.sync();
      const after = await getTaxTemplate(fyo, name);
      const record = await recordConfigAudit(fyo, {
        tool: 'create_tax_template',
        kind: 'TaxTemplateAdded',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: TAX,
        targetName: name,
        before: null,
        after: forAudit(after),
      });
      await call.attach(TAX, name);
      return record;
    });
    const note = await templateNote(fyo, name);
    return {
      result: {
        ...(await getTaxTemplate(fyo, name)),
        changed: true,
        auditRecord,
        ...(note ? { note } : {}),
      },
      reference: { schemaName: TAX, name },
    };
  },
};

/* ------------------------------------------------------------------ */
/* update_tax_template                                                 */
/* ------------------------------------------------------------------ */

const updateInput = s.object({
  ...writeFields,
  template: s.string({
    max: 140,
    description: 'The template to change, by name.',
  }),
  details: detailsInput,
});

export const updateTaxTemplateTool: WriteTool = {
  name: 'update_tax_template',
  kind: 'write',
  description:
    "Replace the rows of a tax template no document line has used yet (a recorded configuration change, no approval). A used template is frozen, because posted invoices and their payments read it again: refused with CONFLICT (taxCode TAX_TEMPLATE_IN_USE, field template) listing the documents; create a new template instead and, for drafts, change their lines with update_draft_invoice. One exception, for US companies: an empty jurisdiction or jurisdictionType on a row may be filled in on a used template (recorded like any change); one already set cannot change or be cleared. The Vietnam VAT templates, and a Singapore company's GST code templates as setup makes them, are not changed here; in a Singapore company a template named SRLVG, SRCA-S or ME takes only setup's row, and one named TXCA or TXRC-TS only its two rows, GST-Input at 9 then GST-Output at -9 (RESERVED_NAME); a rate below 0 is refused elsewhere (VALIDATION_ERROR on details[i].rate). The same rows again: changed false and no record. Same row rules as create_tax_template. Leaves an AuditRecord (TaxTemplateChanged) with before and after.",
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === TAX &&
      (await fyo.db.exists(TAX, call.reference.name))
    ) {
      return {
        result: await resumed(fyo, call.key, call.reference.name),
        reference: call.reference,
      };
    }
    const early = negativeRateRefusal(fyo, input.template, input.details);
    if (early) throw early;
    const name = await findTemplate(fyo, input.template, 'template');
    const reference = { schemaName: TAX, name };
    const before = await getTaxTemplate(fyo, name);
    if (before.reserved) {
      throw fieldError(
        'template',
        sgPackTemplate(fyo, name, before.details)
          ? `${name} is one of the Singapore GST codes, kept as setup makes it: ${rowsInWords(
              name as SgGstCode
            )}. Pacioli reads which side, and later which GST return box, a line goes to from that name, so it can't be changed. To use another rate or account, make a new template with another name. Nothing was changed.`
          : `"${name}" is a Vietnam VAT template: its rate and side are read from its name, so it is not changed; make a new template with another name`,
        'VALIDATION_ERROR',
        { taxCode: 'RESERVED_NAME' }
      );
    }
    const negative = negativeRateRefusal(fyo, name, input.details, true);
    if (negative) throw negative;
    const rows = await resolveRows(fyo, input.details);
    const shape = sgShapeRefusal(fyo, name, rows, 'template', 'changed');
    if (shape) throw shape;
    const change = rowChange(fyo, before.details, rows);
    if (change === 'same') {
      return {
        result: { ...before, changed: false, auditRecord: null },
        reference,
      };
    }
    // A used template refuses new rows, except an empty jurisdiction (or
    // type) filled in (lead r20), as the core does.
    if (before.frozen && change === 'change') {
      const orders = before.usedBy.filter(
        (u) => !fyo.schemaMap[u.schemaName]?.isSubmittable
      );
      const others = before.usedBy.filter((u) => !orders.includes(u));
      const posted = others.filter((u) => u.status !== 'draft');
      const drafts = others.filter((u) => u.status === 'draft');
      throw new AgentToolError(
        'CONFLICT',
        `template: "${name}" is named on ${
          before.lineCount
        } document line(s) (${[
          posted.length
            ? `${posted.length} posted or cancelled document(s)`
            : '',
          drafts.length ? `${drafts.length} draft(s)` : '',
          orders.length ? `${orders.length} order(s)` : '',
        ]
          .filter(Boolean)
          .join(', ')}${
          before.documentCount > before.usedBy.length ? ', and more' : ''
        }). Posted invoices and their payments read their template again, so its rows cannot change (an empty jurisdiction may only be filled in); create a new template with create_tax_template and use it on new lines (update_draft_invoice for drafts).`,
        {
          field: 'template',
          issues: [{ field: 'template', message: 'is in use' }],
          taxCode: 'TAX_TEMPLATE_IN_USE',
          usedBy: before.usedBy,
          lineCount: before.lineCount,
        }
      );
    }

    const auditRecord = await withDbTransaction(fyo, async () => {
      // Drafts read templates through the document cache (Invoice.getTax);
      // this is the cached document, so they see the new rows. A rollback
      // empties the cache (withDbTransaction).
      const doc: Doc = await fyo.doc.getDoc(TAX, name);
      // Doc.set appends to a table; empty it first so the rows are replaced
      // (the database drops the rows the sync no longer holds).
      doc.details = [];
      await doc.set(
        'details',
        rows.map((r) => ({ ...r }))
      );
      await doc.sync();
      const after = await getTaxTemplate(fyo, name);
      const record = await recordConfigAudit(fyo, {
        tool: 'update_tax_template',
        kind: 'TaxTemplateChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: TAX,
        targetName: name,
        before: forAudit(before),
        after: forAudit(after),
      });
      await call.attach(TAX, name);
      return record;
    });
    const note = await templateNote(fyo, name);
    return {
      result: {
        ...(await getTaxTemplate(fyo, name)),
        changed: true,
        auditRecord,
        ...(note ? { note } : {}),
      },
      reference,
    };
  },
};

export const TAX_TEMPLATE_TOOLS = [
  getTaxTemplatesTool,
  createTaxTemplateTool,
  updateTaxTemplateTool,
];
