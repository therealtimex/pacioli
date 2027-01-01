/**
 * create_draft_journal_entry (Spike 04 / WP2.7): a DRAFT journal entry from
 * explicit lines, for the bookings JOURNAL_RECIPES.md describes (payroll,
 * insurance, PIT, prepaid allocation, depreciation, owner funding). Accounts
 * are given by TT133 code (`3341`, `1121-01`) or by account name. Amounts
 * must already be in the company currency's minor unit: nothing is rounded
 * here. Posts nothing: request_approval (or request_batch_approval), then
 * submit_document.
 */
import { withControlFindings } from '../controls/findings';
import { dimensionInputs } from '../dimensionInputs';
import { checkLineDimension } from '../lineDimensions';
import {
  linePurposeInput,
  linePurposeIssues,
  memberIncomeDraftWarnings,
} from '../linePurpose';
import {
  Units,
  ZERO,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
} from '../decimal';
import {
  AgentToolError,
  FieldIssue,
  fieldError,
  validationError,
} from '../errors';
import {
  JOURNAL_ENTRY,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import {
  loadAccountIndex,
  loadForeignAccounts,
  resolveAccountRef,
} from '../imports/accounts';
import { Fyo } from 'fyo';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { ratesViews } from '../foreignPaidBefore';
import { revalueForeignCurrencyAccounts } from 'models/baseModels/JournalEntry/foreignCurrency';
import type { RevaluationRate } from 'models/baseModels/JournalEntry/foreignCurrency';
import { getCurrencyMinorUnit } from 'utils/currency';
import { isForeignCurrencyDoc } from 'models/baseModels/Invoice/foreignInvoice';
import { ownerMoneyDraftWarnings } from '../householdOwnerMoney';
import { refundChecks, refundWarnings } from '../refunds';
import { liveOpeningEntries } from 'models/openings/openingStock';
import { DraftLine, companyDecimals, createDraftJournalEntry } from './imports';
import {
  LINKED_TYPES,
  MAX_JOURNAL_LINKS,
  journalLinksOf,
} from 'models/baseModels/JournalEntry/journalLinks';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { withDbTransaction } from 'models/dbTransaction';
import {
  FixedAssetError,
  checkJournalAssetLines,
  fixedAssets,
} from 'models/fixedAssets/fixedAssets';
import { unlinkedDepreciationWarning } from './fixedAssets';
import { withDepreciationLeftOut } from '../depreciationLeftOut';
import {
  documentRate,
  dongOnForeignBooks,
  vndRateInput,
  vndRateView,
} from '../vndRate';
import { undoesNote } from '../undoesRejected';
import { assertNotWaitingAfterWithdrawal } from '../withdrawnLock';

const ENTRY_TYPES = [
  'Journal Entry',
  'Bank Entry',
  'Cash Entry',
  'Depreciation Entry',
  'Opening Entry',
] as const;

/**
 * Issue 231: the records a journal entry is linked to, at its header
 * (models/baseModels/JournalEntry/journalLinks.ts has the rules).
 */
const linksInput = s.array(
  s.object({
    schemaName: s.enum(
      LINKED_TYPES as unknown as readonly [string, ...string[]],
      'SalesInvoice, PurchaseInvoice (their credit and debit notes too), Payment, JournalEntry or BankStatementLine.'
    ),
    name: s.string({ max: 200, description: 'The record’s name.' }),
  }),
  {
    max: MAX_JOURNAL_LINKS,
    description: `Issue 231: the Pacioli records this entry adjusts, accrues, reverses or reclassifies, for the approver to check it against (e.g. the accrual a reversal reverses, the invoice a write-off writes off). Optional, at most ${MAX_JOURNAL_LINKS}. Posted or cancelled records only (a draft: JOURNAL_LINK_DRAFT). Not an invoice a line settles (that line's \`against\` links it already: JOURNAL_LINK_SETTLED_BY_LINE), nor the bank line the entry comes from. Signed with the entry: a change after request_approval makes it stale; a posted entry's links don't change.`,
  }
);

const toLinks = (links: { schemaName: string; name: string }[] | undefined) =>
  (links ?? []).map((l) => ({
    linkedType: l.schemaName,
    linkedName: l.name.trim(),
  }));

export const journalDraftInput = s.object({
  ...writeFields,
  date: s.date('Posting date, YYYY-MM-DD.'),
  entryType: s.optional(s.enum(ENTRY_TYPES, 'Default "Journal Entry".')),
  // Task vn12 (issue 116): a second live opening only by naming the first.
  besideOpening: s.optional(
    s.array(s.string({ max: 200 }), {
      min: 1,
      max: 20,
      description:
        'Only for an "Opening Entry" while another one exists (a draft or posted, not cancelled): the names of all of them, which says this one brings in other balances, not the same ones again. Without it the call is refused, OPENING_EXISTS.',
    })
  ),
  referenceNumber: s.optional(
    s.string({
      max: 140,
      description: 'Voucher or document number, e.g. "BL-2026-07".',
    })
  ),
  referenceDate: s.optional(s.date('Date of the source document.')),
  // #111 P5 (core2 r185): a Vietnamese profit remittance.
  profitRemittanceYear: s.optional(
    s.string({
      max: 4,
      description:
        'Vietnam (#111 P5): when this entry remits a year’s profit to a foreign investor (Dr 4211/4212), the calendar year its fiscal year ends in, YYYY. The entry’s date is the remittance’s. Not yet paid (dated after the company’s today): request_approval and submit refuse it unless the year is closed, its CIT finalization and audited statements are recorded as filed (by the owner, settings annualFiling) on or before the date, retained earnings stay at 0 or above, and remittanceNoticeDate is at least 7 working days (Monday to Friday) before. Paid already: it posts, and the approval carries remittancePaidEarly, a warning for the accountant.',
    })
  ),
  remittanceNoticeDate: s.optional(
    s.date(
      'Vietnam (#111 P5): the day the tax office was notified of this remittance; with profitRemittanceYear only.'
    )
  ),
  userRemark: s.optional(
    s.string({
      max: 2000,
      description: 'What the entry is, e.g. "Lương tháng 7/2026".',
    })
  ),
  // Issue 231: the records the entry is linked to.
  links: s.optional(linksInput),
  lines: s.array(
    s.object({
      account: s.string({
        max: 200,
        description:
          'TT133 code (e.g. "3341", "1121-01") or the account name. Must be a leaf account.',
      }),
      debit: s.optional(
        s.money({
          description: 'Debit amount; give debit or credit, not both.',
        })
      ),
      credit: s.optional(
        s.money({
          description: 'Credit amount; give debit or credit, not both.',
        })
      ),
      foreignDebit: s.optional(
        s.money({
          description:
            "Foreign-currency account only: the debit in the account's currency (e.g. USD). Give it with exchangeRate (the company amount is then foreign × rate, rounded) or with the debit in the company currency.",
        })
      ),
      foreignCredit: s.optional(
        s.money({
          description:
            "Foreign-currency account only: the credit in the account's currency; as foreignDebit.",
        })
      ),
      exchangeRate: s.optional(
        s.money({
          bookRate: true,
          description:
            'Foreign-currency account only: the transaction rate, company currency per unit, as printed on the bank advice or voucher (e.g. "25432"). Pacioli never picks a rate. Required when a line takes more than the account holds in posted entries. On a VND account of books kept in another currency this is still the rate to give (at most 6 decimals; vndRate isn\'t taken on a line yet); a line that adds to the balance can give the company amount as its debit or credit instead, which is exact.',
        })
      ),
      fxAdjustment: s.optional(
        s.boolean(
          'Foreign-currency account only: a company-currency-only line (no foreign amount), e.g. a correction; it changes the book value, not the foreign balance.'
        )
      ),
      party: s.optional(
        s.string({
          max: 200,
          description:
            "The line's party, by name or tax code (MST); it must exist. On a receivable or payable line (131, 331 and their sub-accounts): a Customer (or Both) on a receivable, a Supplier (or Both) on a payable; it then counts in the party's outstanding. On an untyped asset or liability leaf, such as an employee advance (141) or another payable (3388): any role; the line is read per party in the ledger and counts in no outstanding, ageing or statement (#44). On an Income account marked as a contribution account (#91, set_account_contribution): the donor, any role; this is how a gift with no invoice is recorded (Dr Bank, Cr the contribution account, party = the donor). On Shareholder Distributions (#101): the shareholder, any role, only while the company is an S corporation on the entry's date and the party holds shares that day (Dr Shareholder Distributions, party = the shareholder, Cr Bank); otherwise refused with details.reason NOT_S_CORPORATION or NOT_A_SHAREHOLDER (only the owner records shares, in Settings). Refused on any other account: other income, expense, other equity and other typed accounts (JOURNAL_PARTY_NOT_ALLOWED).",
        })
      ),
      // #42 P4: only on an income or expense line.
      ...dimensionInputs,
      donorRestriction: s.optional(
        s.string({
          max: 140,
          description:
            "#90, a US nonprofit pack company only: the donor restriction this line belongs to (list_donor_restrictions). On an Income line it makes the line *with donor restrictions* (a restricted gift: Dr Bank, Cr 4110 naming it; a refund the other way); a line on net assets with donor restrictions (32xx) must name one. Refused anywhere else (expenses, assets, liabilities, 3100), adding to a retired one (a retired one's releases and refunds still post, core2 r169d), and when the entry would take the restriction below zero at its date or later (BUSINESS_RULE_VIOLATION, details.reason RESTRICTION_EXCEEDED). To release one, use create_draft_restriction_release.",
        })
      ),
      // Issue 265: what a cooperative's line is for.
      ...linePurposeInput,
      // Task fa1 (#246): the fixed asset the line depreciates or buys.
      fixedAsset: s.optional(
        s.string({
          max: 140,
          description:
            "Task fa1 (#246): the fixed asset this line is for (its code, get_fixed_asset_register), so the register counts it: on the asset's depreciation expense and accumulated depreciation accounts, a hand-booked depreciation (Dr expense / Cr accumulated, the same amount, both lines naming it; the other way to reverse), or on its asset account a debit for its purchase. Signed with the entry. Refused (details.assetCode): NOT_FOUND; FIXED_ASSET_ACCOUNT (another account); FIXED_ASSET_DISPOSAL_LINE (a credit to its asset account: use create_draft_asset_disposal); ASSET_DISPOSED; FIXED_ASSET_BEFORE_OPENING (dated on or before its opening date: that history is in its opening); FIXED_ASSET_BEFORE_IN_SERVICE (depreciation before it was put in use); FIXED_ASSET_UNPAIRED (its expense and accumulated lines differ); FIXED_ASSET_OVER_DEPRECIATED (its booked depreciation with this entry above cost − residual value, or below 0).",
        })
      ),
      against: s.optional(
        s.object({
          schemaName: s.enum(
            ['SalesInvoice', 'PurchaseInvoice'] as const,
            'The invoice type.'
          ),
          name: s.string({
            max: 200,
            description: 'The invoice, e.g. "SINV-1001".',
          }),
        })
      ),
    }),
    { min: 2, max: 200, description: 'The lines. Debits must equal credits.' }
  ),
});

type Input = InferShape<typeof journalDraftInput.shape>;

/** A party by its name or, failing that, its one tax code (MST). */
export async function resolveParty(
  fyo: Fyo,
  value: string
): Promise<{ ok: true; name: string } | { ok: false; message: string }> {
  const v = value.trim();
  if (await fyo.db.exists('Party', v)) return { ok: true, name: v };
  // Only a regional schema that has the tax code (e.g. Vietnam's taxId).
  const hasTaxId = !!fyo.schemaMap.Party?.fields.some(
    (f) => f.fieldname === 'taxId'
  );
  const rows = hasTaxId
    ? ((await fyo.db.getAllRaw('Party', {
        fields: ['name'],
        filters: { taxId: v },
      })) as { name: string }[])
    : [];
  if (rows.length === 1) return { ok: true, name: rows[0].name };
  return {
    ok: false,
    message: rows.length
      ? `tax code ${v} belongs to ${rows.length} parties (${rows
          .map((r) => r.name)
          .join(', ')}): give the party's name`
      : `no party "${v}" (by name or tax code)`,
  };
}

const num = (v?: string) => (v ? parseUnits(v) ?? ZERO : ZERO);

/**
 * Task fa1 (#246): the lines naming a fixed asset, by the core's rules
 * (checkJournalAssetLines); a refusal names the line (`lines[i].fixedAsset`)
 * and `details.assetCode`.
 */
async function checkAssetLines(
  fyo: Fyo,
  date: string,
  lines: DraftLine[]
): Promise<void> {
  const named = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.fixedAsset);
  try {
    await checkJournalAssetLines(
      fyo,
      date,
      named.map(({ l }) => ({
        account: l.account,
        amount: fyo.pesa(formatUnits(l.amount)),
        fixedAsset: l.fixedAsset!,
      }))
    );
  } catch (e) {
    if (!(e instanceof FixedAssetError)) throw e;
    const index = named[(e as FixedAssetError & { line: number }).line].i;
    const field = `lines[${index}].fixedAsset`;
    throw new AgentToolError(
      e.code === 'NOT_FOUND'
        ? 'NOT_FOUND'
        : e.code === 'FIXED_ASSET_ACCOUNT'
        ? 'VALIDATION_ERROR'
        : 'BUSINESS_RULE_VIOLATION',
      `${field}: ${e.message}`,
      { field, assetCode: e.code }
    );
  }
}

/**
 * Task fa1 (lead's control 3): for each asset whose depreciation the entry
 * books, the posted entries on its accumulated account after its start that
 * name no asset: the same UNLINKED_DEPRECIATION warning as
 * create_draft_depreciation's. Never a refusal. Only when the entry books
 * depreciation for it (its expense lines net a debit): a reversal un-books,
 * so it can't book those entries a second time (verifier v1 S2).
 */
async function linkedDepreciationWarnings(
  fyo: Fyo,
  date: string,
  lines: DraftLine[]
) {
  const names = [
    ...new Set(lines.filter((l) => l.fixedAsset).map((l) => l.fixedAsset!)),
  ];
  if (!names.length) return [];
  const assets = (await fixedAssets(fyo)).filter((a) => names.includes(a.name));
  const out = [];
  for (const a of assets) {
    const expense = lines
      .filter(
        (l) =>
          l.fixedAsset === a.name && l.account === a.depreciationExpenseAccount
      )
      .reduce((s, l) => s + l.amount, ZERO);
    if (expense > ZERO) {
      const w = await unlinkedDepreciationWarning(fyo, a, date);
      if (w) out.push(w);
    }
  }
  return out;
}

/**
 * The company-currency amount of one line (debit positive) and its foreign
 * part, or null after recording the line's problems in `issues`.
 * - Company-currency account: debit or credit, nothing foreign.
 * - Foreign-currency account: foreignDebit or foreignCredit with exchangeRate
 *   (the amount is foreign × rate, rounded half away from zero, as the core
 *   posts it) and/or the company amount on the same side; or fxAdjustment
 *   with a company amount only.
 */
function lineAmounts(
  line: {
    debit?: string;
    credit?: string;
    foreignDebit?: string;
    foreignCredit?: string;
    exchangeRate?: string;
    fxAdjustment?: boolean;
  },
  currency: string | null,
  decimals: number,
  path: string,
  issues: FieldIssue[]
): Omit<DraftLine, 'account'> | null {
  const d = num(line.debit);
  const c = num(line.credit);
  const fd = num(line.foreignDebit);
  const fc = num(line.foreignCredit);
  const rate = num(line.exchangeRate);
  const hasForeign = fd !== ZERO || fc !== ZERO || rate !== ZERO;
  const before = issues.length;
  const add = (field: string, message: string) =>
    issues.push({ field: `${path}${field}`, message });

  if (d !== ZERO && c !== ZERO) add('', 'give a debit or a credit, not both');

  if (!currency || line.fxAdjustment) {
    if (!currency && (hasForeign || line.fxAdjustment))
      add(
        '',
        'the account is in the company currency: no foreign amount, exchangeRate or fxAdjustment'
      );
    if (currency && hasForeign)
      add('', 'an fxAdjustment line has no foreign amount or exchangeRate');
    if (d === ZERO && c === ZERO)
      add('', 'give a non-zero debit or credit, not both');
    const amount = d - c;
    if (roundHalfAwayFromZero(amount, decimals) !== amount)
      add(
        d ? '.debit' : '.credit',
        `has more than the company currency's ${decimals} decimals; round it first`
      );
    if (issues.length > before) return null;
    return { amount, ...(line.fxAdjustment ? { fxAdjustment: true } : {}) };
  }

  // A foreign-currency account.
  if ((fd === ZERO) === (fc === ZERO)) {
    add(
      '',
      `the account is in ${currency}: give foreignDebit or foreignCredit (one of them), or fxAdjustment for a company-currency-only line`
    );
    return null;
  }
  const side = fd !== ZERO ? 'debit' : 'credit';
  const foreign = fd !== ZERO ? fd : fc;
  const minor = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  if (roundHalfAwayFromZero(foreign, minor) !== foreign)
    add(
      `.foreign${side === 'debit' ? 'Debit' : 'Credit'}`,
      `more than ${currency}'s ${minor} decimals`
    );
  if ((side === 'debit' && c !== ZERO) || (side === 'credit' && d !== ZERO))
    add(
      '',
      `the ${currency} amount and the company amount must be on the same side`
    );
  const given = side === 'debit' ? d : c;
  let amount = given;
  if (rate !== ZERO) {
    const atRate = roundHalfAwayFromZero(
      (foreign * rate) / parseUnits('1')!,
      decimals
    );
    if (given !== ZERO && given !== atRate)
      add(
        `.${side}`,
        `is ${formatUnits(given, 0)}, but ${formatUnits(
          foreign,
          0
        )} ${currency} × ${formatUnits(rate, 0)} = ${formatUnits(
          atRate,
          0
        )}; give one or make them agree`
      );
    amount = atRate;
  } else if (given === ZERO) {
    add(
      '.exchangeRate',
      `give the rate printed on the voucher, or the company amount with the ${currency} amount; Pacioli never picks a rate`
    );
  } else if (roundHalfAwayFromZero(given, decimals) !== given) {
    add(
      `.${side}`,
      `has more than the company currency's ${decimals} decimals; round it first`
    );
  }
  if (issues.length > before) return null;
  return {
    amount: side === 'debit' ? amount : -amount,
    foreign,
    foreignSide: side,
    ...(rate !== ZERO ? { exchangeRate: formatUnits(rate) } : {}),
  };
}

/** Issue #5: the currency of a foreign-currency invoice, else null. */
async function foreignInvoiceCurrency(
  fyo: Fyo,
  against: { schemaName: string; name: string }
): Promise<string | null> {
  if (!(await fyo.db.exists(against.schemaName, against.name))) {
    return null;
  }
  const currency = await fyo.getValue(
    against.schemaName,
    against.name,
    'currency'
  );
  return isForeignCurrencyDoc(fyo, currency) ? String(currency) : null;
}

/**
 * Task vn12 (issue 116, the lead's decision): an Opening Entry while others
 * are live is refused in every country, unless the caller names each of
 * them. An opening split over two entries is supported (models/openings/
 * bookStart.ts); the same balances entered twice double the books.
 */
async function assertBesideOpening(
  fyo: Fyo,
  entryType: string | undefined,
  named: string[] | undefined,
  own: string | undefined
): Promise<void> {
  if (entryType !== 'Opening Entry') {
    if (named)
      throw fieldError(
        'besideOpening',
        'besideOpening is only for an "Opening Entry". Nothing was drafted.'
      );
    return;
  }
  const live = (await liveOpeningEntries(fyo)).filter((o) => o.name !== own);
  const given = new Set((named ?? []).map((n) => n.trim()));
  const unknown = [...given].filter((n) => !live.some((o) => o.name === n));
  if (unknown.length)
    throw fieldError(
      'besideOpening',
      `not a live opening entry: ${unknown.join(', ')} (${
        live.length
          ? `there ${live.length === 1 ? 'is' : 'are'} ${live
              .map((o) => o.name)
              .join(', ')}`
          : 'there is none, so leave besideOpening out'
      }). Nothing was drafted.`
    );
  const missing = live.filter((o) => !given.has(o.name));
  if (!missing.length) return;
  const words = missing
    .map(
      (o) =>
        `${o.name}, dated ${o.date} (${o.submitted ? 'posted' : 'a draft'})`
    )
    .join('; ');
  throw new AgentToolError(
    'CONFLICT',
    `${
      missing.length === 1
        ? 'An opening entry already exists'
        : 'Opening entries already exist'
    }: ${words}. Entering the same balances again would count them twice. Nothing was drafted. If there is nothing more to bring in, stop here. If it has a mistake, cancel it (discard_draft while it is a draft) and make it again. If this entry brings in other balances, call again with besideOpening: ${JSON.stringify(
      live.map((o) => o.name)
    )}.`,
    {
      field: 'besideOpening',
      reason: 'OPENING_EXISTS',
      document: missing[0].name,
      documentDate: missing[0].date,
      openings: live,
    }
  );
}

export const createDraftJournalEntryTool: WriteTool = {
  name: 'create_draft_journal_entry',
  kind: 'write',
  description:
    "Create a DRAFT journal entry from explicit lines (account by TT133 code or name; debit or credit per line; debits must equal credits; amounts in the company currency, at most its decimals: whole đồng for VND). For bookings with no invoice or payment: payroll, insurance, PIT, prepaid allocation, depreciation, owner funding; see agent-tools/JOURNAL_RECIPES.md. An Opening Entry while another one exists is refused (CONFLICT, details.reason OPENING_EXISTS, with `openings`) unless `besideOpening` names every one: the same balances entered twice double the books. A receivable or payable line may name its party (it counts in the party's outstanding), and so may an untyped asset or liability line such as an employee advance 141 or 3388 (#44: any role, read per party in the ledger, in no outstanding, ageing or statement), and so may a line on a contribution account (#91: a gift with no invoice is Dr Bank, Cr the contribution account with the donor as party); the core refuses it elsewhere: JOURNAL_PARTY_NOT_ALLOWED, PARTY_NOT_FOUND, PARTY_ROLE_MISMATCH, in details.coreCode. Posts nothing: request_approval or request_batch_approval, then submit_document / submit_batch. Issue 237: the answer may carry `controlFindings` (UNSUPPORTED_MANUAL_JE with its `markers`, UNUSUAL_PAIR), the entry read as if posted on its date: a warning, never a refusal; attach its source (attach_source) or link the record it comes from before asking. Absent when there is none. Issue 287, Vietnam: the answer may carry `vatNotDeducted` (it puts VAT on 133, and this company can't deduct it): read its message before request_approval. Issue 381, Vietnam: or `vatNotOnReturn` (it books a purchase's VAT, which only a bill puts on the VAT return): tell the Human its message before request_approval. Issue 317: an entry that pays a customer back, or takes money back from a supplier, may carry `refundWarnings` ({ code, message }): another refund may be the same one; tell the owner before you ask for the approval. Issue 389: an entry that takes back or adjusts a document names it in `links`. If a person rejected cancelling that document, only a person can approve the entry, also when it settles the document by a line without money and has no link: `undoes` in the answer says so ([{ schemaName, name, rejected, at, by, reason, words }]: the document, and the request that was rejected); tell the Human first. Leaving the link out so that a Delegate can approve it is undoing the document another way: never do that. Issue 381: the entry for a passenger car's VAT that can't be deducted is get_vat_return's `carLimitEntry`, passed on unchanged and only when the owner asks for it. Issue 250: `depreciationLeftOut`, on a Depreciation Entry dated a month's last day that leaves out assets which need some: as request_approval describes it.",
  input: journalDraftInput,
  /**
   * Task en1: `remarkEn` is Pacioli's English copy of a remark it wrote,
   * from the tools that draft through this one. It isn't in the input
   * schema, so an agent can't give it (unknown fields are refused).
   */
  async run(
    ctx,
    args: Input & { remarkEn?: string; numberSeries?: string },
    call
  ) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    ) {
      const doc = await loadDoc(
        fyo,
        JOURNAL_ENTRY,
        call.reference.name,
        'idempotencyKey'
      );
      return {
        result: await serializeJournalEntry(fyo, doc),
        reference: call.reference,
      };
    }

    const decimals = companyDecimals(fyo);
    const index = await loadAccountIndex(fyo);
    const foreignAccounts = await loadForeignAccounts(fyo);
    const issues: FieldIssue[] = [];
    const lines: DraftLine[] = [];
    let debit = ZERO;
    let credit = ZERO;
    for (const [i, line] of args.lines.entries()) {
      const path = `lines[${i}]`;
      const account = await resolveAccountRef(fyo, line.account, index);
      if (!account.ok) {
        issues.push({ field: `${path}.account`, message: account.message });
        continue;
      }
      // Issue #5: a line against a foreign-currency invoice is in the
      // invoice's currency (foreignDebit / foreignCredit and the payment's
      // exchangeRate); the core posts it at the invoice's book value.
      const currency =
        foreignAccounts.get(account.name) ??
        (line.against ? await foreignInvoiceCurrency(fyo, line.against) : null);
      const out = lineAmounts(line, currency, decimals, path, issues);
      if (!out) continue;
      if (out.amount > ZERO) debit += out.amount;
      else credit -= out.amount;
      let party: string | undefined;
      if (line.party?.trim()) {
        const found = await resolveParty(fyo, line.party);
        if (!found.ok) {
          issues.push({ field: `${path}.party`, message: found.message });
          continue;
        }
        party = found.name;
      }
      // #42 P4: the line's dimensions, on its own input.
      // #42 P4: the names exist; the rules are the core's, at save.
      if (line.costCenter || line.project)
        await checkLineDimension(fyo, path, {
          costCenter: line.costCenter,
          project: line.project,
        });
      lines.push({
        account: account.name,
        ...out,
        ...(party ? { party } : {}),
        ...(line.costCenter ? { costCenter: line.costCenter } : {}),
        ...(line.project ? { project: line.project } : {}),
        ...(line.donorRestriction?.trim()
          ? { donorRestriction: line.donorRestriction.trim() }
          : {}),
        ...(line.fixedAsset?.trim()
          ? { fixedAsset: line.fixedAsset.trim() }
          : {}),
        ...(line.cooperativePurpose
          ? { cooperativePurpose: line.cooperativePurpose }
          : {}),
        ...(line.against
          ? {
              against: {
                schemaName: line.against.schemaName,
                name: line.against.name,
              },
            }
          : {}),
      });
    }
    if (!issues.length && debit !== credit) {
      issues.push({
        field: 'lines',
        message: `debits ${formatUnits(debit)} and credits ${formatUnits(
          credit
        )} differ by ${formatUnits(debit - credit)}`,
      });
    }
    // Issue 265: every line resolved, so `lines` has the input's indexes.
    if (!issues.length) {
      const roots = new Map(
        [...index.byCode.values()].flat().map((a) => [a.name, a.rootType])
      );
      issues.push(
        ...(await linePurposeIssues(
          fyo,
          { schemaName: JOURNAL_ENTRY, date: args.date },
          lines,
          'lines',
          { rootType: (i) => roots.get(lines[i].account), lines }
        ))
      );
    }
    if (issues.length) throw validationError(issues);
    // Task fa1 (#246): lines naming a fixed asset.
    await checkAssetLines(fyo, args.date, lines);
    await assertBesideOpening(
      fyo,
      args.entryType,
      args.besideOpening,
      call.reference?.name
    );

    // #42 P4: the core's refusal of a line's dimensions names `lines[i]`
    // (errors.ts dimensionPath).
    if (
      (args.profitRemittanceYear !== undefined ||
        args.remittanceNoticeDate !== undefined) &&
      fyo.singles.SystemSettings?.countryCode !== 'vn'
    )
      throw fieldError(
        args.profitRemittanceYear !== undefined
          ? 'profitRemittanceYear'
          : 'remittanceNoticeDate',
        'a profit remittance is marked on a Vietnamese company’s entry only'
      );
    if (
      args.remittanceNoticeDate !== undefined &&
      args.profitRemittanceYear === undefined
    )
      throw fieldError(
        'remittanceNoticeDate',
        'give it with profitRemittanceYear, the year whose profit is remitted'
      );
    const name = await createDraftJournalEntry(fyo, {
      date: args.date,
      entryType: args.entryType,
      referenceNumber: args.referenceNumber ?? null,
      referenceDate: args.referenceDate ?? null,
      userRemark: args.userRemark ?? null,
      numberSeries: args.numberSeries,
      links: toLinks(args.links),
      ...(args.remarkEn ? { remarkEn: args.remarkEn } : {}),
      lines,
      ...(args.profitRemittanceYear !== undefined
        ? {
            remittance: {
              year: args.profitRemittanceYear,
              noticeDate: args.remittanceNoticeDate ?? null,
            },
          }
        : {}),
    });
    await call.attach(JOURNAL_ENTRY, name);
    const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
    // Issue 138 (task vn9): a household owner's own money booked as a cost.
    const warnings = [
      ...(await ownerMoneyDraftWarnings(fyo, doc)),
      // Issue 265: income for members that doesn't say which member.
      ...(await memberIncomeDraftWarnings(doc)),
    ];
    // Task fa1 (lead's control 3): a linked depreciation on an account
    // holding entries that name no asset.
    const fixedAssetWarnings = await linkedDepreciationWarnings(
      fyo,
      args.date,
      lines
    );
    // Issue 317: an entry that pays a party back, as the other tools tell it.
    const refunds = refundWarnings(
      await refundChecks(fyo, { schemaName: JOURNAL_ENTRY, name }),
      String(fyo.singles.SystemSettings?.currency ?? '')
    );
    return {
      result: {
        ...(await serializeJournalEntry(fyo, doc)),
        ...(warnings.length ? { warnings } : {}),
        ...(refunds.length ? { refundWarnings: refunds } : {}),
        ...(await undoesNote(fyo, doc)),
        ...(fixedAssetWarnings.length ? { fixedAssetWarnings } : {}),
        // Issue 250: a month's depreciation written by hand.
        ...(await withDepreciationLeftOut(fyo, {
          schemaName: JOURNAL_ENTRY,
          name,
        })),
        // Issue 237 round 2: read as if posted (a manual entry with nothing
        // attached yet); a warning, never a refusal; absent with none.
        ...(await withControlFindings(
          fyo,
          { schemaName: JOURNAL_ENTRY, name },
          { agentId: args.agentId }
        )),
      },
      reference: { schemaName: JOURNAL_ENTRY, name },
    };
  },
};

/* ------------------------------------------------------------------ */
/* create_draft_revaluation                                            */
/* ------------------------------------------------------------------ */

const revaluationInput = s.object({
  ...writeFields,
  date: s.date('Revaluation date, YYYY-MM-DD (usually the year end).'),
  rates: s.array(
    s.object({
      currency: s.string({
        min: 3,
        max: 3,
        description: 'Currency code, e.g. USD.',
      }),
      rate: s.optional(
        s.money({
          bookRate: true,
          positive: true,
          description:
            'Closing rate for both sides, company currency per unit, as given by the caller. Pacioli never picks a rate. Give rate, or receivable and payable. For VND on books kept in another currency, vndRate instead.',
        })
      ),
      ...vndRateInput('a balance'),
      receivable: s.optional(
        s.money({
          bookRate: true,
          positive: true,
          description:
            "Closing rate for assets (receivables, foreign bank and cash accounts), only where the company's accounting rules use a different rate for each side. With payable, instead of rate. A Vietnamese company on TT133 or TT99 gives rate instead.",
        })
      ),
      payable: s.optional(
        s.money({
          bookRate: true,
          positive: true,
          description:
            "Closing rate for liabilities (payables, foreign loans), only where the company's accounting rules use a different rate for each side. With receivable, instead of rate. A Vietnamese company on TT133 or TT99 gives rate instead.",
        })
      ),
    }),
    {
      min: 1,
      max: 20,
      description:
        "Closing rates per currency: one rate for both sides, or receivable and payable where the company's accounting rules use two. A Vietnamese company on TT133 (Art. 52) or TT99 (account 413) gives one rate for both sides: the average of the transfer buying and selling rates, at the closing date, of the bank it usually deals with. Under TT99 a foreign-currency demand deposit takes the average of the bank that holds it: with several banks, make one draft per bank with accounts. The usual bank's draft also names every other foreign-currency account (cash, term deposits, loans) and is the only one with invoices: true. An account no draft names isn't revalued. A balance or open invoice in a currency with no rate for its side refuses the whole revaluation.",
    }
  ),
  invoices: s.optional(
    s.boolean(
      "Also revalue open foreign-currency invoices (#5): each sales invoice's foreign amount still owed at the date at the receivable rate, each purchase invoice's at the payable rate, against its book value. The line is on the invoice's receivable or payable account and names it; what it owes in its currency does not change, its book value does, so a later payment books only the difference since the revaluation. Default false (accounts only)."
    )
  ),
  invoicesOnly: s.optional(
    s.boolean(
      'Issue 439: only open foreign-currency invoices, no account, so a bank account keeps the rate of the bank that holds it. For rates made again after a payment, a credit note or other rates of that day were cancelled: give the rates get_period_close_check has in yearEnd.foreignRatesAgain. Not together with accounts.'
    )
  ),
  accounts: s.optional(
    s.array(
      s.string({
        max: 200,
        description: 'Account code (e.g. "1122-01") or name.',
      }),
      {
        max: 100,
        description: 'Only these foreign-currency accounts (default: all).',
      }
    )
  ),
});

type RevaluationArgs = InferShape<typeof revaluationInput.shape>;

export const createDraftRevaluationTool: WriteTool = {
  name: 'create_draft_revaluation',
  kind: 'write',
  description:
    "Create the DRAFT year-end revaluation of foreign-currency accounts and, with invoices: true, of open foreign-currency invoices (core's revalueForeignCurrencyAccounts): for each account with a balance (and each invoice with something owed at the date), round(foreign amount × closing rate for its side) − its book value against 4131, then the net of 4131 moved to the exchange gain (515) or loss (635) account, so 4131 ends at 0. Rates come from the caller, one per currency; a missing rate is refused. Returns every account's foreign balance, book value, revalued amount and difference, and the draft (null when nothing changes). A payment that Frappe Books recorded without the foreign amount counts at the invoice's rate; only when there are any, `first` lists the invoices whose line counts one for the first time, `byHand` the entries that can be their gain or loss booked by hand (it would count twice), and `leftOut` those without a line: such a payment is dated after `date`, or, `atOne`, they were posted at an exchange rate of 1 and the rate given isn't within 5 percent of 1: tell the Human each `note` before they approve. Posts nothing: request_approval, then submit_document. The core rebuilds the draft at submit: if the books moved since it was drafted (another revaluation, a receipt or payment on the account), it is refused as stale (BUSINESS_RULE_VIOLATION, fxCode REVALUATION_STALE) and stays a draft; then draft it again with a new idempotencyKey and approve the new draft. See JOURNAL_RECIPES.md.",
  input: revaluationInput,
  async run(ctx, args: RevaluationArgs, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    ) {
      const doc = await loadDoc(
        fyo,
        JOURNAL_ENTRY,
        call.reference.name,
        'idempotencyKey'
      );
      return {
        result: {
          journalEntry: await serializeJournalEntry(fyo, doc),
          drafts: doc.submitted
            ? []
            : [{ schemaName: JOURNAL_ENTRY, name: doc.name as string }],
        },
        reference: call.reference,
      };
    }

    const rates: Record<string, RevaluationRate> = {};
    const issues: FieldIssue[] = [];
    for (const [i, r] of args.rates.entries()) {
      const currency = r.currency.trim().toUpperCase();
      if (currency in rates)
        issues.push({
          field: `rates[${i}].currency`,
          message: `${currency} is given twice`,
        });
      const sides = r.receivable !== undefined || r.payable !== undefined;
      // Issue 276: đồng on other books, at the rate the bank prints.
      if (r.vndRate !== undefined || dongOnForeignBooks(fyo, currency)) {
        const rate = documentRate(
          fyo,
          currency,
          {
            vndRate: r.vndRate,
            exchangeRate: r.rate ?? r.receivable ?? r.payable,
          },
          `The balance is in ${currency}`,
          null,
          sides ? 'receivable' : 'rate'
        );
        if (rate.issue)
          issues.push({
            ...rate.issue,
            field: `rates[${i}].${rate.issue.field}`,
          });
        else rates[currency] = rate.exchangeRate!;
        continue;
      }
      if (r.rate !== undefined && sides) {
        issues.push({
          field: `rates[${i}]`,
          message: `give rate (both sides) or receivable and payable, not both`,
        });
      } else if (r.rate !== undefined) {
        rates[currency] = r.rate;
      } else if (r.receivable !== undefined && r.payable !== undefined) {
        rates[currency] = { receivable: r.receivable, payable: r.payable };
      } else {
        issues.push({
          field: `rates[${i}]`,
          message: sides
            ? `give both receivable and payable (or one rate for both)`
            : `give rate, or receivable and payable`,
        });
      }
    }
    if (args.invoicesOnly && args.accounts?.length)
      issues.push({
        field: 'accounts',
        message: 'leave accounts out with invoicesOnly: it takes no account',
      });
    if (issues.length) throw validationError(issues);

    const out = await revalueForeignCurrencyAccounts(fyo, {
      date: args.date,
      rates,
      ...(args.accounts?.length ? { accounts: args.accounts } : {}),
      ...(args.invoices ? { invoices: true } : {}),
      ...(args.invoicesOnly ? { invoicesOnly: true } : {}),
    });
    const oldPaid = await ratesViews(fyo, args.date, out);
    if (!out.journalEntry) {
      return {
        result: {
          journalEntry: null,
          lines: out.lines.map((l) => ({
            ...l,
            ...vndRateView(fyo, l.currency, l.rate),
          })),
          net: out.net,
          ...oldPaid,
          drafts: [],
        },
        reference: null,
      };
    }
    await call.attach(JOURNAL_ENTRY, out.journalEntry);
    const doc = await loadDoc(
      fyo,
      JOURNAL_ENTRY,
      out.journalEntry,
      'idempotencyKey'
    );
    return {
      result: {
        journalEntry: await serializeJournalEntry(fyo, doc),
        lines: out.lines.map((l) => ({
          ...l,
          ...vndRateView(fyo, l.currency, l.rate),
        })),
        net: out.net,
        ...oldPaid,
        drafts: [{ schemaName: JOURNAL_ENTRY, name: out.journalEntry }],
      },
      reference: { schemaName: JOURNAL_ENTRY, name: out.journalEntry },
    };
  },
};

/* ------------------------------------------------------------------ */
/* set_journal_links (issue 231)                                       */
/* ------------------------------------------------------------------ */

const setLinksInput = s.object({
  ...writeFields,
  name: s.string({ max: 200, description: 'The draft journal entry.' }),
  links: linksInput,
});

type Who = { agentId: string; reason: string };

export const setJournalLinksTool: WriteTool = {
  name: 'set_journal_links',
  kind: 'write',
  description:
    'Issue 231: set the Pacioli records a DRAFT journal entry is linked to (sales and purchase invoices and notes, payments, other journal entries, bank lines), replacing its list; [] removes them all. The same rules as create_draft_journal_entry `links`. Posts nothing and changes no ledger row, but the links are signed with the entry: a change after request_approval makes the approval stale (ask again). A posted or cancelled entry keeps its links (CONFLICT, linkCode JOURNAL_LINKS_POSTED): a new entry can link it. Leaves an AuditRecord (JournalLinksChanged) with the links before and after. The same list again: changed false.',
  input: setLinksInput,
  async run(ctx, input: InferShape<typeof setLinksInput.shape> & Who, call) {
    const { fyo } = ctx;
    const reference = { schemaName: JOURNAL_ENTRY, name: input.name };
    // Issue 268: withdrawn, and it waits as it is for a person.
    await assertNotWaitingAfterWithdrawal(fyo, JOURNAL_ENTRY, input.name);
    const auditName = configAuditName(call.key, input.name);
    const doc = await loadDoc(fyo, JOURNAL_ENTRY, input.name, 'name');
    const result = async (changed: boolean, auditRecord: string | null) => ({
      result: {
        name: input.name,
        links: journalLinksOf(
          await loadDoc(fyo, JOURNAL_ENTRY, input.name, 'name')
        ).map((l) => ({ schemaName: l.linkedType, name: l.linkedName })),
        changed,
        auditRecord,
      },
      reference,
    });
    // A resumed call: what it wrote, if it wrote.
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      call.reference.name === input.name
    ) {
      const done = await fyo.db.exists('AuditRecord', auditName);
      return result(done, done ? auditName : null);
    }
    if (doc.submitted || doc.cancelled) {
      throw new AgentToolError(
        'CONFLICT',
        `name: JournalEntry "${input.name}" is ${
          doc.cancelled ? 'cancelled' : 'posted'
        }; its linked records are those its approval signed and don't change. A new entry (a reversal or a correction) can link it.`,
        {
          field: 'name',
          issues: [{ field: 'name', message: 'is not a draft' }],
          linkCode: 'JOURNAL_LINKS_POSTED',
        }
      );
    }
    const before = journalLinksOf(doc);
    const wanted = toLinks(input.links);
    const key = (l: { linkedType: string; linkedName: string }) =>
      `${l.linkedType}\u0000${l.linkedName}`;
    const same =
      before.map(key).join('\n') === [...wanted.map(key)].sort().join('\n');
    if (same && wanted.length === before.length) return result(false, null);

    const auditRecord = await withDbTransaction(fyo, async () => {
      const record = await recordConfigAudit(fyo, {
        tool: 'set_journal_links',
        kind: 'JournalLinksChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: JOURNAL_ENTRY,
        targetName: input.name,
        before,
        after: wanted,
      });
      // Doc.set on a table appends: the rows go one by one, then the list.
      while (((doc.links as unknown as unknown[]) ?? []).length)
        await doc.remove('links', 0);
      for (const l of wanted) await doc.append('links', l);
      await doc.sync();
      await call.attach(JOURNAL_ENTRY, input.name);
      return record;
    });
    return result(true, auditRecord);
  },
};
