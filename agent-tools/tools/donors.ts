/**
 * Pacioli (#91, preview): donor contributions, values in return, the
 * acknowledgment check and the letter (IRS Publication 1771).
 *
 * - `get_donor_contributions`: per donor and calendar year, each
 *   contribution (a posted document's credit to contribution accounts, see
 *   models/regionalModels/us/donorAcknowledgment.ts) with its date, amount,
 *   the value of goods or services in return and the deductible part.
 * - `set_contribution_value`: the value in return of a contribution line,
 *   with a description. Not a posting: revenue keeps the full amount.
 * - `get_donor_acknowledgment_check`: contributions of 250.00 or more with
 *   no acknowledgment, and quid pro quo contributions over 75.00 with no
 *   disclosure of their current value.
 * - `print_donor_letter`: the letter as a PDF; producing it records a
 *   DonorAcknowledgment of what it covered.
 *
 * The approver surface's POSTs (`contribution-value`, `donor-letter`) use the
 * same functions. Nothing here posts, or touches an approval.
 */
import { createHash, randomUUID } from 'crypto';
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  ACKNOWLEDGMENT_THRESHOLD,
  acknowledgmentsOf,
  AcknowledgmentRow,
  benefitName,
  centsToString,
  Contribution,
  contributionAccounts,
  contributionLines,
  contributionsOfYear,
  CoveredItem,
  coveringAcknowledgment,
  deductibleOf,
  DISCLOSURE_THRESHOLD,
  settlementsOf,
  settlementPurposeName,
  toCents,
} from 'models/regionalModels/us/donorAcknowledgment';
import { ModelNameEnum } from 'models/types';
import { recordConfigAudit } from '../auditLog';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import {
  DONOR_LETTER_LANGUAGES,
  DonorLetterModel,
  donorLetterModel,
  renderDonorLetter,
} from '../print/donorLetterPdf';
import { amountStyle, formatAmount } from '../print/numberFormat';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { companyContact, partyContact } from './contacts';
import { copyFileName } from '../print/copyStamp';
import { printOptions } from './print';
import { csvLine } from './vnReports';

const money = centsToString;
const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
const CONTRIBUTION_SCHEMAS = ['SalesInvoice', 'JournalEntry'] as const;

const JE_GIFT =
  "A gift with no invoice is a journal entry: Dr Bank (or Cash), Cr the contribution account with the donor as the line's party. A receipt (payment) credits the receivable, so it is never a contribution itself; a payment settling a contribution invoice is not counted again.";

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

/**
 * 91b (Product/UX v2 S4 3): the latest letter that listed `c` when none
 * covers it as it is now: "Made for 300.00, changed since".
 */
function madeFor(c: Contribution, acks: AcknowledgmentRow[]) {
  for (let i = acks.length - 1; i >= 0; i--) {
    const a = acks[i];
    if (a.party !== c.party) continue;
    const hit = a.covered.find(
      (x) => x.schemaName === c.schemaName && x.name === c.name
    );
    if (hit)
      return {
        acknowledgment: a.name,
        amount: hit.amount,
        valueInReturn: hit.valueInReturn,
      };
  }
  return null;
}

function contributionJson(c: Contribution, acks: AcknowledgmentRow[]) {
  const ack = coveringAcknowledgment(c, acks, true);
  const descriptions = c.lines.map((l) => l.description).filter(Boolean);
  return {
    schemaName: c.schemaName,
    name: c.name,
    date: c.date,
    kind: c.kind,
    amount: money(c.amount),
    valueInReturn: money(c.valueInReturn),
    description: descriptions.length ? descriptions.join('; ') : null,
    deductible: money(deductibleOf(c.amount, c.valueInReturn)),
    quidProQuo: c.valueInReturn > 0n,
    lines: c.lines.map((l) => ({
      row: l.row,
      account: l.account,
      amount: money(l.amount),
      value: money(l.value),
      description: l.description,
    })),
    acknowledged: ack !== null,
    acknowledgment: ack?.name ?? null,
    madeFor: ack ? null : madeFor(c, acks),
    /** v2: credit notes against this gift, netted into amount. */
    returns: c.returns.map(returnJson),
    ...invoiceJson(c),
  };
}

function returnJson(r: Contribution['returns'][number]) {
  return {
    schemaName: r.schemaName,
    name: r.name,
    date: r.date,
    amount: money(r.amount),
  };
}

/**
 * v2 addendum: a gift by sales invoice counts only for what was paid in the
 * year (amount); invoiced is its contribution net of credit notes, pledged
 * what was unpaid at the year's end.
 */
function invoiceJson(c: Contribution) {
  return c.invoiced === undefined
    ? {}
    : {
        invoiceDate: c.invoiceDate ?? null,
        invoiced: money(c.invoiced),
        pledged: money(c.pledged ?? 0n),
        writtenOff: money(c.writtenOff ?? 0n),
        unresolved: money(c.unresolved ?? 0n),
        settlementReviews: (c.settlementReviews ?? []).map((r) => ({
          sourceType: r.sourceType,
          sourceName: r.sourceName,
          date: r.date,
          sourceRow: r.sourceRow,
          invoice: r.invoice,
          amount: money(r.amount),
          purpose: r.purpose,
          evidence: r.evidence,
          setBy: r.setBy,
          setAt: r.setAt,
        })),
        valueInReturnTotal: money(c.valueInReturnTotal ?? c.valueInReturn),
      };
}

const WRITTEN_OFF_NOTE =
  'A settlement used an amount other than money paid in. Only an owner-confirmed processor fee counts as given; a forgiven amount does not. An unknown amount holds any letter containing that gift until the owner reviews the settlement evidence.';

/** Issue 219: each gift with an amount written off, by name; {} with none. */
const writtenOffJson = (cs: Contribution[]) => {
  const writtenOff = cs
    .filter((c) => (c.writtenOff ?? 0n) > 0n)
    .map((c) => ({
      schemaName: c.schemaName,
      name: c.name,
      party: c.party,
      date: c.date,
      amount: money(c.amount),
      writtenOff: money(c.writtenOff!),
      unresolved: money(c.unresolved ?? 0n),
      settlementReviews: (c.settlementReviews ?? []).map((r) => ({
        sourceType: r.sourceType,
        sourceName: r.sourceName,
          date: r.date,
        sourceRow: r.sourceRow,
        invoice: r.invoice,
        amount: money(r.amount),
        purpose: r.purpose,
        evidence: r.evidence,
        setBy: r.setBy,
        setAt: r.setAt,
      })),
    }));
  return writtenOff.length
    ? { writtenOff, writtenOffNote: WRITTEN_OFF_NOTE }
    : {};
};

const max0 = (v: bigint) => (v > 0n ? v : 0n);

/**
 * 91b v2 (Product/UX S3 1): an invoice gift of an earlier year whose credit
 * notes in this year make it an adjustment here: the gift, its year and the
 * credit notes, which the row names (that year's letter isn't changed).
 */
function laterYearJson(c: Contribution, year: number) {
  const giftYear = Number((c.invoiceDate ?? '').slice(0, 4));
  if (c.amount >= 0n || !giftYear || giftYear >= year) return {};
  const creditNotes = c.returns.filter((r) => r.date.startsWith(`${year}-`));
  if (!creditNotes.length) return {};
  return {
    laterYear: {
      gift: c.name,
      giftYear,
      creditNotes: creditNotes.map(returnJson),
    },
  };
}

/** The organization's EIN as the letter prints it (US: AccountingSettings.taxId). */
const companyEin = (fyo: Fyo) =>
  str(fyo.singles.AccountingSettings?.gstin) ??
  str(fyo.singles.AccountingSettings?.taxId);

/**
 * 91b (Product/UX S3 8): what the letter needs and the company lacks: its
 * address (set_company_contact) and its EIN (update_accounting_settings ein).
 */
async function letterMissing(fyo: Fyo): Promise<('address' | 'ein')[]> {
  const company = await companyContact(fyo);
  const out: ('address' | 'ein')[] = [];
  if (!company.address?.lines?.length) out.push('address');
  if (!companyEin(fyo)) out.push('ein');
  return out;
}

export async function donorContributions(
  fyo: Fyo,
  input: { year: number; party?: string }
) {
  if (input.party && !(await fyo.db.exists(ModelNameEnum.Party, input.party))) {
    throw fieldError(
      'party',
      `Party "${input.party}" does not exist`,
      'NOT_FOUND'
    );
  }
  const accounts = await contributionAccounts(fyo);
  const read = await contributionsOfYear(fyo, input.year, input.party);
  const acks = await acknowledgmentsOf(fyo, input.year, input.party);
  const parties = [
    ...new Set(
      [...read.contributions, ...read.adjustments, ...read.pledges].map(
        (c) => c.party
      )
    ),
  ].sort();
  const donors = parties.map((party) => {
    const own = read.contributions.filter((c) => c.party === party);
    const cash = own.filter((c) => c.kind === 'Cash');
    const inKind = own.filter((c) => c.kind === 'In-kind');
    const adjustments = read.adjustments.filter((c) => c.party === party);
    const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
    const cashAdjusted = sum(
      adjustments.filter((c) => c.kind === 'Cash').map((c) => c.amount)
    );
    const pledges = read.pledges.filter((c) => c.party === party);
    const pledged = sum([...cash, ...pledges].map((c) => c.pledged ?? 0n));
    const mine = acks.filter((a) => a.party === party);
    const last = mine[mine.length - 1];
    return {
      party,
      contributions: cash.map((c) => contributionJson(c, mine)),
      inKind: inKind.map((c) => ({
        ...contributionJson(c, mine),
        note: 'described, not valued: in-kind letters are a follow-up',
      })),
      // v2: an adjustment is a refund the books can't tie to one gift (a
      // journal entry), or a gift returned in full by credit notes against
      // it. Neither is in a letter.
      adjustments: adjustments.map((c) => ({
        schemaName: c.schemaName,
        name: c.name,
        date: c.date,
        kind: c.kind,
        amount: money(c.amount),
        // 91b: returned in full in its year; a credit note in a later
        // year (a negative amount) is an adjustment not in the letter.
        returnedInFull: c.returns.length > 0 && c.amount === 0n,
        returns: c.returns.map(returnJson),
        inLetter: false,
        ...laterYearJson(c, input.year),
      })),
      // 91b v3 (Product/UX, v0.4.6 check): the letter's three totals, its
      // contributions only (a credit note on a gift is already in it).
      letter: {
        total: money(sum(cash.map((c) => c.amount))),
        valueInReturn: money(sum(cash.map((c) => c.valueInReturn))),
        deductible: money(
          sum(cash.map((c) => deductibleOf(c.amount, c.valueInReturn)))
        ),
      },
      // v2 (Product/UX S2): the three totals net the adjustments alike, so
      // received − given in return = deductible (never below 0).
      total: money(sum(cash.map((c) => c.amount)) + cashAdjusted),
      valueInReturn: money(sum(cash.map((c) => c.valueInReturn))),
      deductible: money(
        max0(
          sum(cash.map((c) => deductibleOf(c.amount, c.valueInReturn))) +
            cashAdjusted
        )
      ),
      // v2 addendum: invoiced but not yet paid: no letter line.
      // 91b (Product/UX v2 S4 1): a part-paid invoice's pledge is named
      // too, beside the unpaid ones.
      pledges: [...cash.filter((c) => (c.pledged ?? 0n) > 0n), ...pledges].map(
        (c) => ({
          schemaName: c.schemaName,
          name: c.name,
          date: c.invoiceDate ?? c.date,
          kind: c.kind,
          invoiced: money(c.invoiced ?? 0n),
          pledged: money(c.pledged ?? 0n),
        })
      ),
      pledged: money(pledged),
      // 91b v2 (Product/UX S4 4): what that letter said was received.
      lastAcknowledgment: last
        ? {
            name: last.name,
            date: last.date,
            total: money(
              last.covered.reduce((a, x) => a + toCents(x.amount), 0n)
            ),
          }
        : null,
    };
  });
  return {
    year: input.year,
    currency: companyCurrency(fyo),
    status: 'preview' as const,
    letterMissing: await letterMissing(fyo),
    contributionAccounts: [...accounts]
      .filter(([, a]) => a.kind && !a.isGroup)
      .map(([account, a]) => ({ account, kind: a.kind }))
      .sort((a, b) => (a.account < b.account ? -1 : 1)),
    donors,
    ...writtenOffJson(read.contributions.filter((c) => c.kind === 'Cash')),
    unattributed: {
      count: read.unattributed.count,
      total: money(read.unattributed.total),
      entries: read.unattributed.entries.map((e) => ({
        schemaName: e.schemaName,
        name: e.name,
        date: e.date,
        amount: money(e.amount),
      })),
      note: 'journal lines on contribution accounts with no party: no donor to acknowledge. A posted entry is corrected by reversing it and entering it again with the donor on the line.',
    },
    note: `Preview (#91): review with a US tax preparer. A gift by sales invoice counts only for what was paid in the year (payments allocated to it, pro rata when the invoice has other lines); the rest is pledged (pledges, pledged), with no letter line. A discount on the line or the invoice isn't a gift: the gift is what the invoice charged for it (issue 219). These totals count money received: an organization on the accrual method can't take them for Form 990 or its Schedules A and B. Its value in return is taken in the same share as the amount received in the year (valueInReturnTotal is the whole), the last payment taking the remainder. A credit note made against a gift's invoice is netted into that gift, in the letter too; a refund the books can't tie to one gift (a journal entry) is an adjustment: netted into the donor's three totals, not in a letter. Deductible is never below 0. ${JE_GIFT}`,
  };
}

export const DONOR_CSV_COLUMNS = [
  'party',
  'schemaName',
  'name',
  'date',
  'kind',
  'amount',
  'valueInReturn',
  'deductible',
  'description',
  'acknowledged',
];

function donorCsv(r: Awaited<ReturnType<typeof donorContributions>>) {
  const out = [csvLine(DONOR_CSV_COLUMNS)];
  for (const d of r.donors) {
    for (const c of [...d.contributions, ...d.inKind]) {
      out.push(
        csvLine([
          d.party,
          c.schemaName,
          c.name,
          c.date,
          c.kind,
          c.amount,
          c.valueInReturn,
          c.deductible,
          c.description ?? '',
          c.acknowledged ? 'yes' : 'no',
        ])
      );
    }
    for (const a of d.adjustments) {
      out.push(
        csvLine([
          d.party,
          a.schemaName,
          a.name,
          a.date,
          'adjustment',
          a.amount,
          '',
          '',
          '',
          '',
        ])
      );
    }
  }
  return out.join('');
}

export async function donorCheck(fyo: Fyo, year: number) {
  const read = await contributionsOfYear(fyo, year);
  const acks = await acknowledgmentsOf(fyo, year);
  const ackMin = toCents(ACKNOWLEDGMENT_THRESHOLD);
  const disclosureOver = toCents(DISCLOSURE_THRESHOLD);
  const item = (c: Contribution, reason: string) => ({
    party: c.party,
    schemaName: c.schemaName,
    name: c.name,
    date: c.date,
    amount: money(c.amount),
    valueInReturn: money(c.valueInReturn),
    reason,
  });
  const missingAcknowledgments = [];
  const missingDisclosures = [];
  // Issue 219 (Product/UX S2): a letter made that no longer matches the
  // gift, whatever its amount now: it is to be made again and sent.
  const lettersToCorrect = [];
  const inKindNotChecked = [];
  const unresolvedSettlements = read.contributions
    .filter((c) => c.kind === 'Cash')
    .flatMap((c) =>
      (c.settlementReviews ?? [])
        .filter((r) => r.purpose === 'unknown')
        .map((r) => ({
          party: c.party,
          gift: c.name,
          date: c.date,
          sourceType: r.sourceType,
          settlement: r.sourceName,
          sourceRow: r.sourceRow,
          amount: money(r.amount),
        }))
    );
  for (const c of read.contributions) {
    if (c.kind !== 'Cash') {
      inKindNotChecked.push(
        item(c, 'in-kind: described, not valued; not checked yet (follow-up)')
      );
      continue;
    }
    const made = coveringAcknowledgment(c, acks, true)
      ? null
      : madeFor(c, acks);
    const manualCorrection =
      c.amount === 0n &&
      (c.settlementReviews ?? []).some((r) => r.purpose === 'forgiven');
    if (made)
      lettersToCorrect.push({
        ...item(
          c,
          manualCorrection
            ? `letter ${made.acknowledgment} said ${made.amount} received; the current amount is 0.00 after the settlement was forgiven; correct or withdraw the earlier letter manually`
            : `letter ${made.acknowledgment} says ${made.amount} received and ${made.valueInReturn} given in return; it no longer matches`
        ),
        letter: made.acknowledgment,
        letterAmount: made.amount,
        letterValueInReturn: made.valueInReturn,
        manualCorrection,
      });
    // v2 addendum (lead): the 250 test is on the contribution, the payment
    // less the value given in return; the 75 test on the gross payment.
    // (v1 had the 250 test on the gross payment.)
    const contributed = deductibleOf(c.amount, c.valueInReturn);
    if (contributed >= ackMin && !coveringAcknowledgment(c, acks, false)) {
      missingAcknowledgments.push(
        item(
          c,
          `a contribution of ${money(
            contributed
          )} (received less the value given in return) is ${ACKNOWLEDGMENT_THRESHOLD} or more and no letter covers it`
        )
      );
    }
    if (
      c.valueInReturn > 0n &&
      c.amount > disclosureOver &&
      !coveringAcknowledgment(c, acks, true)
    ) {
      missingDisclosures.push(
        item(
          c,
          `quid pro quo over ${DISCLOSURE_THRESHOLD} and no letter discloses its value of ${money(
            c.valueInReturn
          )}`
        )
      );
    }
  }
  return {
    year,
    currency: companyCurrency(fyo),
    status: 'preview' as const,
    thresholds: {
      acknowledgment: ACKNOWLEDGMENT_THRESHOLD,
      disclosure: DISCLOSURE_THRESHOLD,
    },
    missingAcknowledgments,
    missingDisclosures,
    lettersToCorrect,
    unresolvedSettlements,
    inKindNotChecked,
    ...writtenOffJson(read.contributions.filter((c) => c.kind === 'Cash')),
    ok:
      !missingAcknowledgments.length &&
      !missingDisclosures.length &&
      !lettersToCorrect.length &&
      !unresolvedSettlements.length,
    note: 'IRS Publication 1771: a written acknowledgment for a single contribution of 250 or more; a disclosure for a quid pro quo contribution of more than 75. Adjustments (credit notes, refunds) are in no check. Preview: review with a US tax preparer.',
  };
}

/* ------------------------------------------------------------------ */
/* Writing: the value in return                                        */
/* ------------------------------------------------------------------ */

export interface Actor {
  /** The agent or approver. */
  by: string;
  reason: string;
  /** The tool call's key; an approver POST gets one of its own. */
  key: string;
  tool: string;
}

/** Owner-only decision about one settlement allocation; no ledger mutation. */
export async function setDonorSettlementPurpose(
  fyo: Fyo,
  input: {
    invoice: string;
    sourceType: 'Payment' | 'JournalEntry';
    sourceName: string;
    sourceRow: string;
    purpose: 'processor_fee' | 'forgiven' | 'unknown';
    evidence: string;
  },
  actor: Actor
) {
  const evidence = input.evidence.trim();
  if (evidence.length < 3)
    throw fieldError('evidence', 'Say what record shows who paid this amount.');
  const [invoice] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'party', 'submitted', 'cancelled'],
    filters: { name: input.invoice },
  })) as Record<string, unknown>[];
  if (!invoice || !invoice.submitted || invoice.cancelled)
    throw fieldError('invoice', 'Choose a posted, live gift invoice.');
  const giftLines = await contributionLines(
    fyo,
    ModelNameEnum.SalesInvoice,
    input.invoice,
    String(invoice.party),
    await contributionAccounts(fyo),
    'Cash'
  );
  if (!giftLines.length)
    throw fieldError('invoice', 'This invoice has no cash gift for its donor.');
  const source = (await settlementsOf(fyo, [input.invoice])).find(
    (x) =>
      x.sourceType === input.sourceType &&
      x.sourceName === input.sourceName &&
      x.sourceRow === input.sourceRow &&
      x.invoice === input.invoice &&
      x.writtenOff > 0n
  );
  if (!source)
    throw fieldError(
      'sourceRow',
      'This settlement allocation is no longer posted with an amount to review. Refresh Donors and choose its current row.'
    );
  const name = settlementPurposeName(input.sourceType, input.sourceRow);
  const [saved] = (await fyo.db.getAllRaw(ModelNameEnum.DonorSettlementPurpose, {
    fields: [
      'name', 'sourceType', 'sourceName', 'sourceRow', 'invoice', 'amount',
      'purpose', 'evidence', 'setBy', 'setAt',
    ],
    filters: { name },
  })) as Record<string, unknown>[];
  if (
    saved &&
    (saved.sourceType !== input.sourceType ||
      saved.sourceName !== input.sourceName ||
      saved.invoice !== input.invoice)
  ) throw fieldError('sourceRow', 'This settlement row belongs to another gift.');
  const before = saved
    ? {
        amount: money(toCents(saved.amount)),
        purpose: String(saved.purpose),
        evidence: String(saved.evidence ?? ''),
      }
    : { amount: money(source.writtenOff), purpose: 'unknown', evidence: '' };
  const after = {
    amount: money(source.writtenOff),
    purpose: input.purpose,
    evidence,
  };
  const changed =
    before.amount !== after.amount ||
    before.purpose !== after.purpose ||
    before.evidence !== after.evidence;
  let auditRecord: string | null = null;
  if (changed) {
    auditRecord = await withDbTransaction(fyo, async () => {
      const setAt = new Date();
      if (saved) {
        const doc = await fyo.doc.getDoc(ModelNameEnum.DonorSettlementPurpose, name, {
          skipDocumentCache: true,
        });
        await doc.set({
          amount: fyo.pesa(after.amount),
          purpose: after.purpose,
          evidence,
          setBy: actor.by,
          setAt,
        });
        await doc.sync();
      } else {
        await fyo.doc.getNewDoc(ModelNameEnum.DonorSettlementPurpose, {
          name,
          sourceType: input.sourceType,
          sourceName: input.sourceName,
          sourceRow: input.sourceRow,
          invoice: input.invoice,
          amount: fyo.pesa(after.amount),
          purpose: after.purpose,
          evidence,
          setBy: actor.by,
          setAt,
        }).sync();
      }
      return recordConfigAudit(fyo, {
        tool: actor.tool,
        kind: 'DonorSettlementPurposeChanged',
        key: actor.key,
        agentId: actor.by,
        reason: actor.reason,
        targetType: ModelNameEnum.SalesInvoice,
        targetName: input.invoice,
        before: { source: input, ...before },
        after: { source: input, ...after },
      });
    });
  }
  return {
    invoice: input.invoice,
    sourceType: input.sourceType,
    sourceName: input.sourceName,
    sourceRow: input.sourceRow,
    ...after,
    changed,
    auditRecord,
  };
}

export async function setContributionValue(
  fyo: Fyo,
  input: {
    schemaName: string;
    name: string;
    row?: string;
    value: string;
    description?: string | null;
  },
  actor: Actor
) {
  if (!(CONTRIBUTION_SCHEMAS as readonly string[]).includes(input.schemaName)) {
    throw fieldError(
      'schemaName',
      'must be SalesInvoice or JournalEntry: the documents a contribution is recorded on'
    );
  }
  const [doc] = (await fyo.db.getAllRaw(input.schemaName, {
    fields: [
      'name',
      'submitted',
      'cancelled',
      ...(input.schemaName === 'SalesInvoice' ? ['party'] : []),
    ],
    filters: { name: input.name },
  })) as Record<string, unknown>[];
  if (!doc)
    throw fieldError(
      'name',
      `${input.schemaName} "${input.name}" does not exist`,
      'NOT_FOUND'
    );
  if (!doc.submitted || doc.cancelled) {
    throw fieldError(
      'name',
      `${input.name} is not posted: a value in return is recorded on a posted contribution`
    );
  }
  const accounts = await contributionAccounts(fyo);
  let parties: string[] = [];
  if (input.schemaName === 'SalesInvoice') parties = [String(doc.party)];
  else {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['party'],
      filters: { parent: input.name },
    })) as Record<string, unknown>[];
    parties = [
      ...new Set(rows.map((r) => String(r.party ?? '')).filter(Boolean)),
    ];
  }
  const lines = [];
  for (const p of parties) {
    for (const l of await contributionLines(
      fyo,
      input.schemaName,
      input.name,
      p,
      accounts,
      'Cash'
    )) {
      lines.push({ ...l, party: p });
    }
  }
  if (!lines.length) {
    throw fieldError(
      'name',
      `${input.name} has no line on a Cash contribution account with a donor`
    );
  }
  let line = lines[0];
  if (input.row) {
    const hit = lines.find((l) => l.row === input.row);
    if (!hit) {
      throw fieldError(
        'row',
        `not a contribution line of ${input.name}; its lines: ${lines
          .map((l) => l.row)
          .join(', ')}`
      );
    }
    line = hit;
  } else if (lines.length > 1) {
    throw fieldError(
      'row',
      `${input.name} has ${lines.length} contribution lines; name one: ${lines
        .map((l) => l.row)
        .join(', ')}`
    );
  }
  if (!/^\d+(\.\d{1,2})?$/.test(input.value.trim())) {
    throw fieldError(
      'value',
      'a decimal amount of 0 or more, at most 2 decimals, e.g. "120.00"'
    );
  }
  const value = toCents(input.value);
  const description = input.description?.trim() || null;
  // v2 (Product/UX S3 1): Pub. 1771 asks for a description of what was
  // given; the letter would otherwise say only "goods or services".
  if (value > 0n && !description) {
    throw fieldError(
      'description',
      'say what was given (e.g. "2 festival tickets"): the letter describes it with its value'
    );
  }
  const before = { value: money(line.value), description: line.description };
  const after = { value: money(value), description };
  const name = benefitName(input.schemaName, input.name, line.row);
  const changed =
    before.value !== after.value || before.description !== after.description;
  let auditRecord: string | null = null;
  if (changed) {
    auditRecord = await withDbTransaction(fyo, async () => {
      const exists = await fyo.db.exists(
        ModelNameEnum.ContributionBenefit,
        name
      );
      if (value === 0n && !description) {
        if (exists)
          await fyo.db.delete(ModelNameEnum.ContributionBenefit, name);
      } else if (exists) {
        const d = await fyo.doc.getDoc(
          ModelNameEnum.ContributionBenefit,
          name,
          { skipDocumentCache: true }
        );
        await d.set({
          value: fyo.pesa(after.value),
          description,
          setBy: actor.by,
          reason: actor.reason,
        });
        await d.sync();
      } else {
        await fyo.doc
          .getNewDoc(ModelNameEnum.ContributionBenefit, {
            name,
            referenceType: input.schemaName,
            referenceName: input.name,
            rowName: line.row,
            value: fyo.pesa(after.value),
            description,
            setBy: actor.by,
            reason: actor.reason,
          })
          .sync();
      }
      return recordConfigAudit(fyo, {
        tool: actor.tool,
        kind: 'ContributionValueChanged',
        key: actor.key,
        agentId: actor.by,
        reason: actor.reason,
        targetType: input.schemaName,
        targetName: input.name,
        before: { row: line.row, ...before },
        after: { row: line.row, ...after },
      });
    });
  }
  // The contribution as it is now (all its lines).
  const now = await contributionLines(
    fyo,
    input.schemaName,
    input.name,
    line.party,
    accounts,
    'Cash'
  );
  const amount = now.reduce((a, l) => a + l.amount, 0n);
  const valueInReturn = now.reduce((a, l) => a + l.value, 0n);
  return {
    schemaName: input.schemaName,
    name: input.name,
    row: line.row,
    party: line.party,
    value: after.value,
    description,
    amount: money(amount),
    valueInReturn: money(valueInReturn),
    deductible: money(deductibleOf(amount, valueInReturn)),
    before,
    after,
    changed,
    auditRecord,
  };
}

/* ------------------------------------------------------------------ */
/* Writing: the letter                                                 */
/* ------------------------------------------------------------------ */

export interface PrintedDonorLetter {
  fileName: string;
  contentType: 'application/pdf';
  bytes: number;
  pages: number;
  sha256: string;
  fonts: string[];
  pdfBase64: string;
  letter: DonorLetterModel;
  acknowledgment: string;
  covered: CoveredItem[];
  /** Issue 219: its gifts with an amount written off; absent with none. */
  writtenOff?: {
    schemaName: string;
    name: string;
    party: string;
    date: string;
    amount: string;
    writtenOff: string;
  }[];
  writtenOffNote?: string;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
/** 2026-12-08 → "December 8, 2026" (fixed words: the same letter, the same bytes). */
export function usDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

async function letterFor(
  fyo: Fyo,
  party: string,
  year: number,
  date: string,
  covered: CoveredItem[]
) {
  const currency = companyCurrency(fyo);
  const style = amountStyle('en-US', currency);
  // 91b (Product/UX S4 4): a US letter writes "$1,000.00" and "December 8,
  // 2026". Another currency keeps its code in the intro.
  const usd = currency === 'USD';
  const fmt = (v: string) => {
    const f = formatAmount(v, style);
    if (!usd) return f;
    return f.startsWith('-') ? `-$${f.slice(1)}` : `$${f}`;
  };
  const when = (iso: string) => (usd ? usDate(iso) : iso);
  const company = await companyContact(fyo);
  const donor = await partyContact(fyo, party);
  const sum = (k: 'amount' | 'valueInReturn' | 'deductible') =>
    money(covered.reduce((a, c) => a + toCents(c[k]), 0n));
  const model = donorLetterModel({
    organization: {
      name: company.companyName ?? '',
      address: company.address?.lines ?? [],
      ein: companyEin(fyo),
    },
    donor: { name: party, address: donor.address?.lines ?? [] },
    date: when(date),
    isoDate: date,
    year,
    currency,
    currencyShown: usd,
    contributions: covered.map((c) => ({
      date: when(c.date),
      document: c.name,
      received: fmt(c.amount),
      value: fmt(c.valueInReturn),
      deductible: fmt(c.deductible),
      description: c.description ?? null,
      quidProQuo: toCents(c.valueInReturn) > 0n,
    })),
    totals: {
      received: fmt(sum('amount')),
      value: fmt(sum('valueInReturn')),
      deductible: fmt(sum('deductible')),
    },
  });
  const made = await printOptions(fyo);
  const out = await renderDonorLetter(model, made);
  const buffer = Buffer.from(out.bytes);
  const safe = party
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-');
  return {
    fileName: copyFileName(made.copy, `donor-letter-${safe}-${year}.pdf`),
    contentType: 'application/pdf' as const,
    bytes: buffer.length,
    pages: out.pages,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    fonts: out.fonts,
    pdfBase64: buffer.toString('base64'),
    letter: model,
  };
}

async function nextAcknowledgmentName(fyo: Fyo, year: number) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.DonorAcknowledgment, {
    fields: ['name'],
    filters: { year: String(year) },
  })) as Record<string, unknown>[];
  let n = rows.length + 1;
  const name = () => `DACK-${year}-${String(n).padStart(4, '0')}`;
  while (await fyo.db.exists(ModelNameEnum.DonorAcknowledgment, name())) n++;
  return name();
}

/** A recorded letter again, from its record (a resumed call). */
export async function recordedLetter(
  fyo: Fyo,
  ack: string
): Promise<PrintedDonorLetter> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.DonorAcknowledgment, {
    fields: ['party', 'year', 'date', 'covered'],
    filters: { name: ack },
  })) as Record<string, unknown>[];
  const covered = JSON.parse(String(row.covered)) as CoveredItem[];
  const date = String(row.date).slice(0, 10);
  const out = await letterFor(
    fyo,
    String(row.party),
    Number(row.year),
    date,
    covered
  );
  return { ...out, acknowledgment: ack, covered };
}

export async function produceDonorLetter(
  fyo: Fyo,
  input: { party: string; year: number },
  actor: Actor
): Promise<PrintedDonorLetter> {
  if (!(await fyo.db.exists(ModelNameEnum.Party, input.party))) {
    throw fieldError(
      'party',
      `Party "${input.party}" does not exist`,
      'NOT_FOUND'
    );
  }
  const read = await contributionsOfYear(fyo, input.year, input.party);
  const cash = read.contributions.filter(
    (c) => c.kind === 'Cash' && (c.amount > 0n || (c.unresolved ?? 0n) > 0n)
  );
  const unresolved = cash.flatMap((c) =>
    (c.settlementReviews ?? [])
      .filter((r) => r.purpose === 'unknown')
      .map((r) => ({
        gift: c.name,
        settlement: r.sourceName,
        sourceRow: r.sourceRow,
        amount: money(r.amount),
      }))
  );
  if (unresolved.length) {
    throw fieldError(
      'party',
      `This letter is on hold: review ${unresolved.length} unclassified settlement amount(s) before making it.`,
      'BUSINESS_RULE_VIOLATION',
      { code: 'DONOR_SETTLEMENT_UNKNOWN', unresolved }
    );
  }
  if (!cash.length) {
    const acks = await acknowledgmentsOf(fyo, input.year, input.party);
    const manual = read.contributions
      .filter((c) => c.kind === 'Cash' && c.amount === 0n &&
        (c.settlementReviews ?? []).some((r) => r.purpose === 'forgiven'))
      .map((c) => ({ gift: c.name, prior: madeFor(c, acks) }))
      .filter((c) => c.prior);
    if (manual.length) {
      throw fieldError(
        'party',
        'The earlier donor acknowledgment needs manual correction or withdrawal with the donor. Have a US nonprofit preparer review the wording.',
        'BUSINESS_RULE_VIOLATION',
        { code: 'DONOR_MANUAL_CORRECTION_REQUIRED', manual }
      );
    }
    throw fieldError(
      'party',
      `${input.party} has no cash contribution in ${input.year} (in-kind ones are a follow-up)`,
      'VALIDATION_ERROR',
      { code: 'NO_CONTRIBUTIONS' }
    );
  }
  const covered: CoveredItem[] = cash.map((c) => {
    const d = c.lines.map((l) => l.description).filter(Boolean);
    return {
      schemaName: c.schemaName,
      name: c.name,
      date: c.date,
      amount: money(c.amount),
      valueInReturn: money(c.valueInReturn),
      deductible: money(deductibleOf(c.amount, c.valueInReturn)),
      description: d.length ? d.join('; ') : null,
    };
  });
  const date = await companyToday(fyo);
  const out = await letterFor(fyo, input.party, input.year, date, covered);
  const sum = (k: 'amount' | 'valueInReturn' | 'deductible') =>
    fyo.pesa(money(covered.reduce((a, c) => a + toCents(c[k]), 0n)));
  const acknowledgment = await withDbTransaction(fyo, async () => {
    const name = await nextAcknowledgmentName(fyo, input.year);
    await fyo.doc
      .getNewDoc(ModelNameEnum.DonorAcknowledgment, {
        name,
        party: input.party,
        year: input.year,
        date,
        covered: JSON.stringify(covered),
        total: sum('amount'),
        valueInReturn: sum('valueInReturn'),
        deductible: sum('deductible'),
        letterSha256: out.sha256,
        producedBy: actor.by,
        reason: actor.reason,
      })
      .sync();
    await recordConfigAudit(fyo, {
      tool: actor.tool,
      kind: 'DonorLetterRecorded',
      key: actor.key,
      agentId: actor.by,
      reason: actor.reason,
      targetType: ModelNameEnum.DonorAcknowledgment,
      targetName: name,
      before: null,
      after: {
        party: input.party,
        year: input.year,
        date,
        covered,
        letterSha256: out.sha256,
      },
    });
    return name;
  });
  return { ...out, acknowledgment, covered, ...writtenOffJson(cash) };
}

/** A key for an approver POST's audit record (no tool call). */
export const approverKey = (what: string) => `approver-${what}-${randomUUID()}`;

/* ------------------------------------------------------------------ */
/* Tools                                                               */
/* ------------------------------------------------------------------ */

const yearSpec = s.int({
  min: 1900,
  max: 2999,
  description:
    'The calendar year (1 January to 31 December, by document date).',
});

const contributionsInput = s.object({
  year: yearSpec,
  party: s.optional(
    s.string({ max: 200, description: 'One donor; default all.' })
  ),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      'csv adds `csv`: one row per contribution and adjustment.'
    )
  ),
});

export const getDonorContributionsTool: ReadTool = {
  name: 'get_donor_contributions',
  kind: 'read',
  description: `#91 (US nonprofits, preview: review with a US tax preparer): per donor (party), the contributions of a calendar year. A contribution is a posted document's net credit to contribution accounts (set_account_contribution) for its party: a sales invoice line, or a journal entry line naming the donor. ${JE_GIFT} A discounted invoice counts what it charged for the gift, after the discounts. Each has date, amount, valueInReturn (set_contribution_value; never changes the posting), description, deductible (amount − value, never below 0), quidProQuo, its lines, and acknowledged (a recorded letter covers it as it is now). In-kind contributions are listed under inKind (described, not valued: a follow-up). A credit note made against a gift's invoice is netted into that gift (its returns), in the letter too. A refund the books can't tie to one gift (a journal entry) is under adjustments (inLetter false), as is a gift returned in full: netted into the donor's three totals, in no letter or check. A credit note dated in a later year than the gift's payment is an adjustment of that later year (a negative amount, inLetter false), with laterYear: the gift, giftYear and the creditNotes of that year (the earlier year's letter isn't changed). letter: the letter's total, valueInReturn and deductible (its contributions; total, valueInReturn and deductible net the adjustments too). lastAcknowledgment: the latest letter's name, date and total received. madeFor: when no letter covers a contribution as it is now, the latest letter that listed it, and its amount then: that letter stays as it was sent; to correct it, print_donor_letter again and send the new one, saying it replaces the earlier one. pledges: unpaid and part-paid invoices, each named. writtenOff: gifts settled partly without money paid in; each settlementReviews row names the payment or journal row and its owner-confirmed purpose. Unknown amounts are shown apart from the known amount and hold a letter until the owner classifies them with evidence. Forgiven amounts are excluded; confirmed processor fees keep the gross donor charge. unattributed: contribution-account lines with no party, with their entries (reverse one and enter it again with the donor). letterMissing: what the letter needs and the company lacks, "address" (set_company_contact) and "ein" (update_accounting_settings ein). Read-only.`,
  input: contributionsInput,
  async run(ctx, i: InferShape<typeof contributionsInput.shape>) {
    const out = await donorContributions(ctx.fyo, {
      year: i.year,
      party: i.party,
    });
    return i.format === 'csv' ? { ...out, csv: donorCsv(out) } : out;
  },
};

const checkInput = s.object({ year: yearSpec });

export const getDonorAcknowledgmentCheckTool: ReadTool = {
  name: 'get_donor_acknowledgment_check',
  kind: 'read',
  description: `#91 (US nonprofits, preview): IRS Publication 1771 checks for a calendar year. missingAcknowledgments: contributions (received less the value given in return) of ${ACKNOWLEDGMENT_THRESHOLD} or more that no recorded letter (print_donor_letter) covers at their current amount. missingDisclosures: quid pro quo payments (a value in return) of more than ${DISCLOSURE_THRESHOLD} received that no recorded letter discloses at their current value. A contribution posted, or a value changed, after the letter shows again. inKindNotChecked: in-kind ones (a follow-up). writtenOff: as in get_donor_contributions; unresolvedSettlements names every unknown allocation and ok remains false until the owner classifies it. lettersToCorrect: contributions a recorded letter lists at another amount or value, whatever the amount now (issue 219): that letter stays as sent; a positive current gift can be included in a replacement letter; a fully forgiven zero gift needs manual correction or withdrawal of the earlier letter. ok: all three lists empty. Read-only.`,
  input: checkInput,
  async run(ctx, i: InferShape<typeof checkInput.shape>) {
    return donorCheck(ctx.fyo, i.year);
  },
};

const valueInput = s.object({
  ...writeFields,
  schemaName: s.enum(
    CONTRIBUTION_SCHEMAS,
    'The posted document the contribution is on.'
  ),
  name: s.string({ max: 200, description: 'Its name, e.g. "SINV-1001".' }),
  row: s.optional(
    s.string({
      max: 200,
      description:
        'The line (its row name, from get_donor_contributions lines[].row); needed only when the document has more than one contribution line.',
    })
  ),
  value: s.string({
    max: 30,
    description:
      'The good-faith estimated value of the goods or services the donor received in return for this line, in company currency, e.g. "120.00". "0.00" with no description removes it.',
  }),
  description: s.optional(
    s.nullable(
      s.string({
        max: 200,
        description:
          'What was given, e.g. "2 festival tickets". Printed on the letter; required when value is above 0.',
      })
    )
  ),
});

export const setContributionValueTool: WriteTool = {
  name: 'set_contribution_value',
  kind: 'write',
  description:
    '#91 (US nonprofits, preview): record the value of goods or services a donor received in return for a contribution line (a quid pro quo), with a description. It never changes the posting: revenue keeps the full amount; deductible = amount − value, never below 0. The document must be posted and the line on a Cash contribution account with a donor. Not a posting and no approval; leaves an AuditRecord (ContributionValueChanged). The same value and description again: changed false. A value changed after a letter brings the contribution back to the check.',
  input: valueInput,
  async run(
    ctx,
    i: InferShape<typeof valueInput.shape> & {
      agentId: string;
      reason: string;
    },
    call
  ) {
    const result = await setContributionValue(ctx.fyo, i, {
      by: i.agentId,
      reason: i.reason,
      key: call.key,
      tool: 'set_contribution_value',
    });
    return { result, reference: { schemaName: i.schemaName, name: i.name } };
  },
};

const letterInput = s.object({
  ...writeFields,
  party: s.string({ max: 200, description: 'The donor.' }),
  year: yearSpec,
  language: s.optional(
    s.enum(DONOR_LETTER_LANGUAGES, 'en only: the letter is US legal text.')
  ),
});

export const printDonorLetterTool: WriteTool = {
  name: 'print_donor_letter',
  kind: 'write',
  description:
    '#91 (US nonprofits, preview): a donor\'s acknowledgment letter for a calendar year as a US Letter PDF (IRS Publication 1771), and the record that it was produced. The letter: the organization\'s name, address and EIN (company details), the date, the donor, each cash contribution of the year with date, amount received, value of goods or services and deductible part, then "No goods or services were provided in exchange for this contribution" or, per quid pro quo contribution, the disclosure with the good-faith estimate and the deductible part. Marked "Preview: review with a US tax preparer". Producing it records a DonorAcknowledgment of what it covered (so the check clears) and an AuditRecord (DonorLetterRecorded); it posts nothing and needs no approval. Returns pdfBase64, fileName, bytes, pages, sha256, the letter model, acknowledgment and covered, and writtenOff for reviewed settlements. An unknown settlement on a gift in the letter refuses before PDF or acknowledgment creation (DONOR_SETTLEMENT_UNKNOWN); the owner must classify it with evidence on the Donors page. A donor with no cash contribution that year: VALIDATION_ERROR (details.code NO_CONTRIBUTIONS).',
  input: letterInput,
  async run(
    ctx,
    i: InferShape<typeof letterInput.shape> & {
      agentId: string;
      reason: string;
    },
    call
  ) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === ModelNameEnum.DonorAcknowledgment &&
      (await fyo.db.exists(
        ModelNameEnum.DonorAcknowledgment,
        call.reference.name
      ))
    ) {
      return {
        result: await recordedLetter(fyo, call.reference.name),
        reference: call.reference,
      };
    }
    const out = await produceDonorLetter(
      fyo,
      { party: i.party, year: i.year },
      {
        by: i.agentId,
        reason: i.reason,
        key: call.key,
        tool: 'print_donor_letter',
      }
    );
    await call.attach(ModelNameEnum.DonorAcknowledgment, out.acknowledgment);
    return {
      result: out,
      reference: {
        schemaName: ModelNameEnum.DonorAcknowledgment,
        name: out.acknowledgment,
      },
    };
  },
};

/** The check's thresholds as numbers, for pages. */
export const DONOR_THRESHOLDS = {
  acknowledgment: ACKNOWLEDGMENT_THRESHOLD,
  disclosure: DISCLOSURE_THRESHOLD,
};
