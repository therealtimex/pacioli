/**
 * #120, InvoiceNow slice 4: the loader for the classifier (route.ts, 4a)
 * and the aggregator (aggregate.ts, 4b). It reads what Pacioli already
 * stores for one period and builds their pure inputs. It writes nothing,
 * builds no file and sends nothing (decision A: prepare only). It isn't a
 * tool: its refusals reach only its callers (4c and 4e later, and tests).
 *
 * - The documents: submitted, not-cancelled sales invoices and credit notes
 *   dated in the period (document date, company time), as slice 1's
 *   readiness tool and the F5 read them. Their per-code figures are the
 *   F5's own (sgGstF5.ts invoicesOf, with sweep-3a2's packTwoSided read
 *   once), as sgGstListings.ts reuses them: no amount is computed a second
 *   way. Each line's code for the classifier is its part's code (an IRAS
 *   sales code, or null for no code or another template).
 * - A credit note's original: read the same way, from the period's figures
 *   when it falls in the period, else scanned with the F5's scanLines
 *   (codes only; its amounts aren't summed anywhere).
 * - The till: each session's till (TillSession.till), the till's default
 *   customer as stored now (POSProfile.posCustomer; the one at the time of
 *   the sale isn't stored, plan section 2) and the session's status. A
 *   session's dates are those of its sales and credit notes in the period,
 *   drafts included, since an unposted session's drafts are what a day
 *   waits on; `allDates` those of all its documents, read from the same
 *   query whatever their date, so the cross-check skips a session across
 *   midnight at the period's edge (verifier S3-3).
 * - Each document's `uncodedTax`: the F5's GST on its parts with no code,
 *   for the classifier's "if coded" pass (the STI limit).
 * - A session's close totals, for the cross-check: TillSession stores only
 *   its cash counts, so they are read from the signed till section of its
 *   approval batch (batches.ts tillSectionOfBatch), only for a posted
 *   session; none when it has no batch.
 * - The company's identity for the UUIDs: its UEN, else its name.
 *
 * Queries are per period, not per line: one each for the sales documents,
 * the sessions and the tills; the F5's own reads per invoice; one per
 * original outside the period and one per posted session's batch.
 *
 * Refused, as slice 1's tool refuses (the same error and reasons): a
 * company outside Singapore (INVOICENOW_NOT_SINGAPORE), one with no GST
 * registration number (INVOICENOW_NO_GST_NUMBER).
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { isSingaporeCompany, SG_GST_OUTPUT_ACCOUNT } from 'regional/sg';
import { getBatch, tillSectionOfBatch } from '../batches';
import { parseUnits, roundHalfAwayFromZero, Units, ZERO } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { sgIdentifiers } from '../sgIdentifiers';
import {
  asPosted,
  InvoiceParts,
  invoicesOf,
  LineIssue,
  scanLines,
} from '../tools/sgGstF5';
import { sgTwoSidedPackCodes } from '../tools/taxTemplates';
import {
  invoiceNowAggregate,
  InvoiceNowAggregateArgs,
  InvoiceNowAggregateSession,
  InvoiceNowAggregation,
  InvoiceNowPart,
} from './aggregate';
import {
  invoiceNowRoute,
  InvoiceNowRouteInput,
  InvoiceNowRouteOptions,
} from './route';

export interface InvoiceNowPeriodArgs {
  /** The period's first day (document date). */
  from: string;
  /** Its last day, inclusive. */
  to: string;
  /** The owner's choices at this export (L-S4-1). */
  options: InvoiceNowRouteOptions;
}

/** The pure inputs: for 4a each document's input, for 4b its parts too. */
export interface InvoiceNowPeriodInputs {
  period: { from: string; to: string };
  options: InvoiceNowRouteOptions;
  company: InvoiceNowAggregateArgs['company'];
  documents: { input: InvoiceNowRouteInput; parts: InvoiceNowPart[] }[];
  sessions: InvoiceNowAggregateSession[];
}

function refuse(reason: string, message: string) {
  return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field: 'from',
    reason,
  });
}

const str = (v: unknown) =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
const units = (v: unknown) => parseUnits(String(v ?? 0)) ?? ZERO;

interface SalesRow {
  name: string;
  date: string;
  isReturn: boolean;
  returnAgainst: string | null;
  tillSession: string | null;
  party: string | null;
  currency: string | null;
  baseGrandTotal: Units;
  outstandingAmount: Units;
  exchangeRate: number;
  submitted: boolean;
  cancelled: boolean;
}

/** Every sales document's fields the classifier reads, in one query. */
async function salesRows(fyo: Fyo): Promise<Map<string, SalesRow>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: [
      'name',
      'date',
      'returnAgainst',
      'tillSession',
      'party',
      'currency',
      'baseGrandTotal',
      'outstandingAmount',
      'exchangeRate',
      'submitted',
      'cancelled',
    ],
  })) as Record<string, unknown>[];
  const out = new Map<string, SalesRow>();
  for (const r of rows)
    out.set(String(r.name), {
      name: String(r.name),
      date: calendarDateString(r.date) ?? '',
      // As Invoice.isReturn reads it: a return names what it returns.
      isReturn: Boolean(str(r.returnAgainst)),
      returnAgainst: str(r.returnAgainst),
      tillSession: str(r.tillSession),
      party: str(r.party),
      currency: str(r.currency),
      baseGrandTotal: units(r.baseGrandTotal),
      outstandingAmount: units(r.outstandingAmount),
      exchangeRate: Number(r.exchangeRate ?? 0) || 1,
      submitted: Boolean(r.submitted),
      cancelled: Boolean(r.cancelled),
    });
  return out;
}

/** The period's pure inputs for the classifier and the aggregator. */
export async function aggregateInputs(
  fyo: Fyo,
  args: InvoiceNowPeriodArgs
): Promise<InvoiceNowPeriodInputs> {
  if (!isSingaporeCompany(fyo)) {
    const country = (await fyo.getValue('AccountingSettings', 'country')) as
      | string
      | undefined;
    throw refuse(
      'INVOICENOW_NOT_SINGAPORE',
      `InvoiceNow is Singapore's, and this company isn't set up as a Singapore company${
        country && country !== 'Singapore' ? ` (its country is ${country})` : ''
      }, so Pacioli doesn't prepare its totals. Nothing was read.`
    );
  }
  const ids = await sgIdentifiers(fyo);
  // As SG4's invoice check reads it: a number is stored, once trimmed.
  if (!ids?.gstRegistrationNumber)
    throw refuse(
      'INVOICENOW_NO_GST_NUMBER',
      "InvoiceNow is for GST-registered businesses, and this company has no GST registration number in Settings, so Pacioli doesn't prepare its totals. Nothing was read. If the company is registered, the owner adds its GST registration number in Settings; then ask again."
    );
  if (args.from > args.to)
    throw fieldError('to', `${args.to} is before from ${args.from}`);
  const { from, to } = args;
  const currency = companyCurrency(fyo);

  // The F5's own figures for the period's posted sales documents.
  const packTwoSided = await sgTwoSidedPackCodes(fyo);
  const lineIssues: LineIssue[] = [];
  const figures = await invoicesOf(
    fyo,
    'sales',
    from,
    to,
    lineIssues,
    packTwoSided
  );
  const partsOf = new Map<string, InvoiceParts>(
    figures.map((f) => [f.name, f])
  );

  const rows = await salesRows(fyo);
  const sessionRows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['name', 'till', 'status', 'batch'],
  })) as { name: string; till?: string; status?: string; batch?: string }[];
  const sessionOf = new Map(sessionRows.map((s) => [String(s.name), s]));
  const tillRows = (await fyo.db.getAllRaw(ModelNameEnum.POSProfile, {
    fields: ['name', 'posCustomer'],
  })) as { name: string; posCustomer?: string }[];
  const customerOf = new Map(
    tillRows.map((t) => [String(t.name), str(t.posCustomer)])
  );

  /**
   * An original outside the period: its codes, and the GST on its lines
   * with none, scanned as the F5 does.
   */
  const scanOutside = async (row: SalesRow) => {
    const invoice = await asPosted(
      (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, row.name)) as Invoice
    );
    const lines = await scanLines(
      invoice,
      'sales',
      SG_GST_OUTPUT_ACCOUNT,
      row.exchangeRate,
      packTwoSided
    );
    return {
      codes: lines.map((l) => (l.own ? l.template : null)),
      uncodedTax: roundHalfAwayFromZero(
        lines.filter((l) => !l.own).reduce((a, l) => a + l.gst, ZERO),
        2
      ),
    };
  };

  const inputOf = async (
    row: SalesRow,
    depth: number
  ): Promise<InvoiceNowRouteInput> => {
    const session = row.tillSession ? sessionOf.get(row.tillSession) : null;
    const till = str(session?.till);
    const figure = partsOf.get(row.name);
    const { codes, uncodedTax } = figure
      ? {
          codes: figure.parts.map((p) => p.code),
          uncodedTax: figure.parts
            .filter((p) => p.code === null)
            .reduce((a, p) => a + p.gst, ZERO),
        }
      : await scanOutside(row);
    const originalRow =
      row.isReturn && row.returnAgainst && depth === 0
        ? rows.get(row.returnAgainst)
        : undefined;
    return {
      name: row.name,
      schemaName: ModelNameEnum.SalesInvoice,
      date: row.date,
      isReturn: row.isReturn,
      returnAgainst: row.returnAgainst,
      tillSession: row.tillSession,
      till,
      tillCustomer: till ? customerOf.get(till) ?? null : null,
      party: row.party,
      currency: row.currency ?? currency,
      baseGrandTotal: row.baseGrandTotal,
      outstandingAmount: row.outstandingAmount,
      codes,
      uncodedTax,
      original:
        originalRow && originalRow.submitted && !originalRow.cancelled
          ? await inputOf(originalRow, depth + 1)
          : null,
    };
  };

  const documents: InvoiceNowPeriodInputs['documents'] = [];
  for (const f of figures) {
    const row = rows.get(f.name);
    if (!row) continue;
    documents.push({
      input: await inputOf(row, 0),
      parts: f.parts.map((p) => ({ code: p.code, base: p.base, gst: p.gst })),
    });
  }

  // The sessions holding sales documents of the period, drafts included;
  // and the dates of all their documents, in the period or not (for the
  // cross-check's single-date test).
  const datesOf = new Map<string, Set<string>>();
  const allDatesOf = new Map<string, Set<string>>();
  for (const r of rows.values()) {
    if (!r.tillSession || r.cancelled) continue;
    const all = allDatesOf.get(r.tillSession) ?? new Set<string>();
    all.add(r.date);
    allDatesOf.set(r.tillSession, all);
    if (r.date < from || r.date > to) continue;
    const set = datesOf.get(r.tillSession) ?? new Set<string>();
    set.add(r.date);
    datesOf.set(r.tillSession, set);
  }
  const sessions: InvoiceNowAggregateSession[] = [];
  for (const [name, dates] of [...datesOf.entries()].sort()) {
    const s = sessionOf.get(name);
    const status = str(s?.status) ?? 'open';
    let totals: InvoiceNowAggregateSession['totals'] = null;
    const batch =
      status === 'posted' && str(s?.batch)
        ? await getBatch(fyo, String(s!.batch))
        : null;
    const section = batch ? await tillSectionOfBatch(fyo, batch) : null;
    if (section)
      totals = {
        sales: units(section.sales.total),
        returns: units(section.returns.total),
        loyaltyRedeemed: units(section.loyaltyRedeemed.amount),
      };
    sessions.push({
      name,
      till: str(s?.till),
      status,
      dates: [...dates].sort(),
      allDates: [...(allDatesOf.get(name) ?? dates)].sort(),
      totals,
    });
  }

  return {
    period: { from, to },
    options: { pos: Boolean(args.options.pos), sti: Boolean(args.options.sti) },
    company: {
      uen: ids.uen,
      name: String(
        (await fyo.getValue('AccountingSettings', 'companyName')) ?? ''
      ),
    },
    documents,
    sessions,
  };
}

/**
 * The period's totals: the loader, the classifier on each document, then
 * the aggregator. For tests now and the export (4c, 4e) later.
 */
export async function aggregatePeriod(
  fyo: Fyo,
  args: InvoiceNowPeriodArgs
): Promise<
  InvoiceNowAggregation & {
    period: { from: string; to: string };
    options: InvoiceNowRouteOptions;
  }
> {
  const inputs = await aggregateInputs(fyo, args);
  const aggregation = invoiceNowAggregate({
    company: inputs.company,
    options: inputs.options,
    documents: inputs.documents.map((d) => ({
      ...d,
      route: invoiceNowRoute(d.input, inputs.options),
    })),
    sessions: inputs.sessions,
  });
  return { period: inputs.period, options: inputs.options, ...aggregation };
}
