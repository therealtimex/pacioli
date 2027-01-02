/**
 * Imports of a Vietnamese company's existing books (Spike 04 / WP2).
 *
 * Every import creates DRAFTS only and is idempotent: each source item has
 * a source key derived from its content (imports/records.ts), so importing
 * the same file again creates nothing, whatever the idempotency key. The
 * drafts post through approval like any other: request_batch_approval with
 * the `drafts` the import returns, the approver decides, submit_batch.
 *
 * Amounts are rounded to the company currency's minor unit (whole đồng for
 * VND) by lead's rule (imports/rounding.ts), and every changed line is
 * reported.
 */
import { IndivisibleError } from 'models/cooperative/indivisible';
import { assertNoIndivisibleAccountToMember } from 'models/cooperative/indivisibleBook';
import { Fyo } from 'fyo';
import type { OwnerMoneyKind } from 'models/regionalModels/vn/householdOwnerMoney';
import { parseCsv } from 'models/bank/csv';
import { getCurrencyMinorUnit } from 'utils/currency';
import { Units, ZERO, formatUnits } from '../decimal';
import { fieldError } from '../errors';
import { JOURNAL_ENTRY, companyCurrency } from '../helpers';
import {
  AccountIndex,
  loadAccountIndex,
  loadForeignAccounts,
  loadPartyAccounts,
  resolveAccountCode,
} from '../imports/accounts';
import { readAmount } from '../imports/csvImport';
import { decimalSeparatorInput } from '../imports/decimalSign';
import {
  FileCell,
  amountsRead,
  readInTwoWays,
  twoWayIssues,
} from '../imports/fileAmounts';
import { NkcVoucher, parseNkc } from '../imports/nkc';
import { findImportRecord, writeImportRecord } from '../imports/records';
import { RoundingChange, roundBalanced } from '../imports/rounding';
import { dateFromISO } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

export const MAX_IMPORT_CONTENT = 1_000_000;

/** Decimals of the company currency (VND: 0). */
export function companyDecimals(fyo: Fyo): number {
  return getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;
}

const money = (fyo: Fyo, u: Units) => fyo.pesa(formatUnits(u < ZERO ? -u : u));

/**
 * One line of a draft journal entry. `amount` is the company-currency amount,
 * debit positive (0 when core computes it from `foreign` × `exchangeRate`).
 * On a foreign-currency account give `foreign` (positive, in the account's
 * currency) with `exchangeRate` or a non-zero `amount`, or set `fxAdjustment`
 * for a company-currency-only line.
 */
export interface DraftLine {
  account: string;
  amount: Units;
  foreign?: Units;
  /** Which side the foreign amount is on when `amount` is 0. */
  foreignSide?: 'debit' | 'credit';
  exchangeRate?: string;
  fxAdjustment?: boolean;
  /** Party name, on a receivable or payable line only (core checks it). */
  party?: string;
  /** The invoice this line settles (core: JournalEntry/journalReference.ts). */
  against?: { schemaName: string; name: string };
  /** #42 P4: the line's cost centre and project, when given. */
  costCenter?: string | null;
  project?: string | null;
  /** #90: the line's donor restriction, when given (core: restrictions.ts). */
  donorRestriction?: string | null;
  /** Issue 265: what a cooperative's line is for, when given. */
  cooperativePurpose?: string;
  /** Task fa1 (#246): the fixed asset the line names, when given. */
  fixedAsset?: string | null;
}

/** The lines as assertNoIndivisibleAccountToMember reads them. */
const indivisibleLines = (lines: DraftLine[]) =>
  lines.map((l) => ({
    account: l.account,
    party: l.party,
    credit:
      l.amount < ZERO || (l.amount === ZERO && l.foreignSide === 'credit'),
  }));

export async function createDraftJournalEntry(
  fyo: Fyo,
  args: {
    date: string;
    entryType?: string;
    referenceNumber: string | null;
    referenceDate: string | null;
    userRemark: string | null;
    /** A copy's own series, passed by post_whatif_entry only. */
    numberSeries?: string;
    /** Task en1: Pacioli's English copy of its remark, when it wrote one. */
    remarkEn?: string | null;
    lines: DraftLine[];
    /** #111 P5: a Vietnamese profit remittance's year and notice date. */
    remittance?: { year: string; noticeDate: string | null };
    /**
     * Issue 138 (task vn9): the kind of a household owner's own money. Only
     * create_draft_household_owner_money passes it; no input schema has it.
     */
    householdOwnerMoney?: OwnerMoneyKind;
    /**
     * Issue 221: the purchase invoice whose discount the entry corrects.
     * Only draft_receipt_discount_correction passes it.
     */
    discountCorrectionOf?: string;
    /**
     * Issue 301: the bill whose part the entry moves to a later year, and the
     * entry it follows. Only draft_late_bill_entries passes it.
     */
    yearMove?: { of: string; after?: string };
    /**
     * #111 piece D (task vn11): a payment from a VND account on books kept
     * in another currency: the rate as given, đồng per one unit of the
     * books' currency. Only create_draft_payment passes it.
     */
    vndRate?: string;
    /** Issue 231: the records the entry is linked to (journalLinks.ts). */
    links?: { linkedType: string; linkedName: string }[];
  }
): Promise<string> {
  // Task c113 items 4-5: every journal entry drafted here (the journal
  // tool, import_journal, expense claims, ...): an indivisible asset's
  // account credited in an entry naming a member goes through the disposal
  // draft instead.
  await assertNoIndivisibleAccountToMember(
    fyo,
    args.date,
    indivisibleLines(args.lines)
  );
  const zero = fyo.pesa(0);
  const doc = fyo.doc.getNewDoc(JOURNAL_ENTRY, {
    entryType: args.entryType ?? 'Journal Entry',
    ...(args.numberSeries ? { numberSeries: args.numberSeries } : {}),
    date: dateFromISO(args.date),
    referenceNumber: args.referenceNumber,
    referenceDate: args.referenceDate ? dateFromISO(args.referenceDate) : null,
    userRemark: args.userRemark,
    ...(args.remarkEn ? { remarkEn: args.remarkEn } : {}),
    ...(args.remittance
      ? {
          profitRemittanceYear: args.remittance.year,
          remittanceNoticeDate: args.remittance.noticeDate
            ? dateFromISO(args.remittance.noticeDate)
            : null,
        }
      : {}),
    ...(args.vndRate ? { vndRate: args.vndRate } : {}),
    ...(args.links?.length ? { links: args.links } : {}),
    ...(args.householdOwnerMoney
      ? { householdOwnerMoney: args.householdOwnerMoney }
      : {}),
    ...(args.discountCorrectionOf
      ? { discountCorrectionOf: args.discountCorrectionOf }
      : {}),
    ...(args.yearMove
      ? {
          yearMoveOf: args.yearMove.of,
          ...(args.yearMove.after
            ? { yearMoveAfter: args.yearMove.after }
            : {}),
        }
      : {}),
    accounts: args.lines.map((l) => {
      const debitSide =
        l.amount > ZERO || (l.amount === ZERO && l.foreignSide === 'debit');
      const foreign =
        l.foreign !== undefined ? Number(formatUnits(l.foreign)) : 0;
      return {
        account: l.account,
        debit: l.amount > ZERO ? money(fyo, l.amount) : zero,
        credit: l.amount < ZERO ? money(fyo, l.amount) : zero,
        ...(l.foreign !== undefined
          ? {
              foreignDebit: debitSide ? foreign : 0,
              foreignCredit: debitSide ? 0 : foreign,
            }
          : {}),
        ...(l.exchangeRate ? { exchangeRate: Number(l.exchangeRate) } : {}),
        ...(l.fxAdjustment ? { fxAdjustment: true } : {}),
        ...(l.party ? { party: l.party } : {}),
        ...(l.against
          ? {
              referenceType: l.against.schemaName,
              referenceName: l.against.name,
            }
          : {}),
        ...(l.costCenter ? { costCenter: l.costCenter } : {}),
        ...(l.project ? { project: l.project } : {}),
        ...(l.donorRestriction ? { donorRestriction: l.donorRestriction } : {}),
        ...(l.fixedAsset ? { fixedAsset: l.fixedAsset } : {}),
        ...(l.cooperativePurpose
          ? { cooperativePurpose: l.cooperativePurpose }
          : {}),
      };
    }),
  });
  await doc.sync();
  return doc.name as string;
}

/* ------------------------------------------------------------------ */
/* import_journal                                                      */
/* ------------------------------------------------------------------ */

const journalInput = s.object({
  ...writeFields,
  layout: s.enum(
    ['nkc'] as const,
    '"nkc": the Vietnamese general journal (Nhật ký chung), columns A..L as described.'
  ),
  content: s.string({
    compose: false,
    max: MAX_IMPORT_CONTENT,
    description:
      'The journal as CSV text. NKC columns in order: voucher date, voucher number, document date, party code (MST), description, posted flag, page, line, account, contra account, debit, credit. Dates YYYY-MM-DD or DD/MM/YYYY; amounts plain decimals with "." (no thousands separators). Title, header, totals and footer rows are skipped. Convert an .xlsx sheet with `yarn xlsx:csv`.',
  }),
  delimiter: s.optional(
    s.string({ min: 1, max: 1, description: 'Field delimiter (default ",").' })
  ),
  fromDate: s.optional(s.date('Only vouchers dated on or after this date.')),
  toDate: s.optional(s.date('Only vouchers dated on or before this date.')),
  decimalSeparator: decimalSeparatorInput,
  foreignAccountLines: s.optional(
    s.enum(
      ['refuse', 'fxAdjustment'] as const,
      'A row on a foreign-currency account (1122-xx in USD, …): NKC has no foreign amounts. "refuse" (default) refuses its voucher (reason foreign-account); "fxAdjustment" posts the row as a company-currency-only line, which leaves the account\'s foreign balance and book rate untouched. Only for a replay or test company, never for real books: book those vouchers with create_draft_journal_entry and the foreign amount from the bank advice.'
    )
  ),
  dryRun: s.optional(
    s.boolean('Parse and check everything, create nothing (default false).')
  ),
});

interface RefusedVoucher {
  voucherDate: string;
  voucherNo: string;
  description: string;
  rows: number[];
  reason: string;
  message: string;
  /** The voucher's debit total as written in the source. */
  amount: string;
}

/** The lines of the file's vouchers in the asked period. */
const linesOf = (
  vouchers: NkcVoucher[],
  { fromDate, toDate }: { fromDate?: string; toDate?: string }
) =>
  new Set(
    vouchers
      .filter(
        (v) =>
          (!fromDate || v.voucherDate >= fromDate) &&
          (!toDate || v.voucherDate <= toDate)
      )
      .flatMap((v) => v.rows.map((r) => r.row))
  );

export const importJournalTool: WriteTool = {
  name: 'import_journal',
  kind: 'write',
  description:
    'Import a general journal kept elsewhere (layout "nkc": the Vietnamese Nhật ký chung, where every line appears twice, once from each side) as DRAFT journal entries, one per voucher (consecutive rows with the same voucher date, number, document date, party code and description), one line per row on its own account. Amounts are rounded to the company currency (whole đồng for VND) half away from zero; if a voucher then no longer balances, the difference goes on its line with the largest rounding remainder; every changed line is listed in `rounding`. Vouchers are refused and listed, never guessed, when a row has no valid account (e.g. "Đã ĐK"), an account that does not exist or is a group, or no mirror row; and when a row is on a foreign-currency account, since NKC has no foreign amount (with foreignAccountLines "fxAdjustment" such rows post company-currency-only, leaving the foreign balance untouched: for a replay company only). A voucher\'s party code (MST) that matches one party (Party.taxId) puts that party on the voucher\'s receivable and payable lines (131, 331 and sub-accounts; partyLines), so it counts in the party\'s outstanding. Parties are never created here: an unknown MST is listed in unknownPartyCodes, and a party whose role does not fit the line (a Customer on 331) or an MST shared by several parties leaves the line without a party, listed in partyNotSet. Idempotent per voucher: importing the same journal again creates nothing (existing). Posts nothing: request_batch_approval { documents: drafts }, then submit_batch.',
  input: journalInput,
  askFirst({ fyo }, input: InferShape<typeof journalInput.shape>) {
    if (input.decimalSeparator) return Promise.resolve([]);
    const cells: FileCell[] = [];
    const { vouchers } = parseNkc(
      parseCsv(input.content, input.delimiter ?? ','),
      undefined,
      (c) => cells.push(c)
    );
    const used = linesOf(vouchers, input);
    return Promise.resolve(
      twoWayIssues(
        readInTwoWays(cells, companyDecimals(fyo), (c) => used.has(c.line))
      )
    );
  },
  async run(ctx, input: InferShape<typeof journalInput.shape>, call) {
    const { fyo } = ctx;
    const grid = parseCsv(input.content, input.delimiter ?? ',');
    const cells: FileCell[] = [];
    const parsed = parseNkc(grid, input.decimalSeparator, (c) => cells.push(c));
    if (parsed.unassignedRows.length) {
      const problems = parsed.unassignedRows
        .map((r) => `row ${r.row}: ${r.message}`)
        .join(', ');
      throw fieldError(
        'content',
        `Nothing was drafted. These rows could not be matched to one voucher. Correct the voucher dates and import again. Chưa tạo bản nháp nào vì không xác định được chứng từ cho các dòng sau. Hãy sửa ngày ghi sổ rồi nhập lại. ${problems}`
      );
    }
    const decimals = companyDecimals(fyo);
    const index = await loadAccountIndex(fyo);
    const foreignAccounts = await loadForeignAccounts(fyo);
    const fxAdjustment = input.foreignAccountLines === 'fxAdjustment';
    const fxLines = new Map<string, { currency: string; lines: number }>();

    const inRange = (v: NkcVoucher) =>
      (!input.fromDate || v.voucherDate >= input.fromDate) &&
      (!input.toDate || v.voucherDate <= input.toDate);
    const vouchers = parsed.vouchers.filter(inRange);
    const usedLines = linesOf(parsed.vouchers, input);
    // The party of a voucher (its MST), on its receivable/payable lines.
    const partyAccounts = await loadPartyAccounts(fyo);
    const knownParties = await partiesByTaxId(fyo, [
      ...new Set(vouchers.map((v) => v.partyCode).filter(Boolean)),
    ]);
    const partyNotSet: {
      voucherDate: string;
      voucherNo: string;
      partyCode: string;
      account: string;
      reason: 'role' | 'ambiguous';
      message: string;
    }[] = [];
    let partyLines = 0;
    if (!vouchers.length && !parsed.badRows.length) {
      throw fieldError(
        'content',
        'no journal rows with an amount and a voucher date were found in the content'
      );
    }

    const refused: RefusedVoucher[] = [];
    const rounding: {
      document: string | null;
      voucherDate: string;
      description: string;
      changes: (RoundingChange & { row: number; account: string })[];
    }[] = [];
    const documents: {
      name: string;
      created: boolean;
      voucherDate: string;
      rows: number[];
    }[] = [];
    const partyCodes = new Set<string>();
    let created = 0;
    let existing = 0;
    let refusedDebit = ZERO;
    const roundedToZero: {
      voucherDate: string;
      description: string;
      rows: number[];
      amount: string;
    }[] = [];

    for (const v of vouchers) {
      const debit = v.rows.reduce(
        (sum, r) => (r.amount > ZERO ? sum + r.amount : sum),
        ZERO
      );
      const refuse = (reason: string, message: string) => {
        refusedDebit += debit;
        refused.push({
          voucherDate: v.voucherDate,
          voucherNo: v.voucherNo,
          description: v.description,
          rows: v.refusal?.rows ?? v.rows.map((r) => r.row),
          reason,
          message,
          amount: formatUnits(debit),
        });
      };

      if (v.refusal) {
        refuse(v.refusal.reason, v.refusal.message);
        continue;
      }
      const accounts = resolveRows(index, v);
      if ('error' in accounts) {
        refuse(accounts.reason, accounts.error);
        continue;
      }

      const onForeign = accounts.names.filter((n) => foreignAccounts.has(n));
      if (onForeign.length && !fxAdjustment) {
        refuse(
          'foreign-account',
          `${[...new Set(onForeign)]
            .map((n) => `${n} is in ${foreignAccounts.get(n)!}`)
            .join('; ')}: the journal has no ${[
            ...new Set(onForeign.map((n) => foreignAccounts.get(n)!)),
          ].join(
            '/'
          )} amount for it. Book it with create_draft_journal_entry and the foreign amount (or, for a replay company only, foreignAccountLines "fxAdjustment")`
        );
        continue;
      }

      const { amounts, changes } = roundBalanced(
        v.rows.map((r) => r.amount),
        decimals
      );
      const lines: DraftLine[] = v.rows
        .map((r, i) => ({
          account: accounts.names[i],
          amount: amounts[i],
          ...(foreignAccounts.has(accounts.names[i])
            ? { fxAdjustment: true }
            : {}),
        }))
        .filter((l) => l.amount !== ZERO);
      if (!lines.length) {
        // Not refused: there is nothing to post at the currency's precision.
        roundedToZero.push({
          voucherDate: v.voucherDate,
          description: v.description,
          rows: v.rows.map((r) => r.row),
          amount: formatUnits(debit),
        });
        continue;
      }
      if (v.partyCode) partyCodes.add(v.partyCode);
      const candidates = v.partyCode ? knownParties.get(v.partyCode) ?? [] : [];
      const assigned: DraftLine[] = [];
      const notSet: typeof partyNotSet = [];
      for (const l of lines) {
        const type = partyAccounts.get(l.account);
        if (!type || !candidates.length) {
          assigned.push(l);
          continue;
        }
        const fit = candidates.filter((p) =>
          PARTY_ROLES[type].includes(p.role)
        );
        if (fit.length === 1) {
          assigned.push({ ...l, party: fit[0].name });
          continue;
        }
        assigned.push(l);
        notSet.push({
          voucherDate: v.voucherDate,
          voucherNo: v.voucherNo,
          partyCode: v.partyCode,
          account: l.account,
          reason: fit.length ? 'ambiguous' : 'role',
          message: fit.length
            ? `${fit.length} parties have tax code ${v.partyCode} (${fit
                .map((p) => p.name)
                .join(', ')})`
            : `${candidates
                .map((p) => `${p.name} is a ${p.role || 'party with no role'}`)
                .join(
                  '; '
                )}: a ${type.toLowerCase()} line needs a ${PARTY_ROLES[
                type
              ].join(' or ')}`,
        });
      }
      for (const l of lines) {
        if (!l.fxAdjustment) continue;
        const f = fxLines.get(l.account) ?? {
          currency: foreignAccounts.get(l.account)!,
          lines: 0,
        };
        f.lines++;
        fxLines.set(l.account, f);
      }

      const record = await findImportRecord(fyo, 'nkc', v.sourceKey);
      let name: string | null = null;
      let isNew = false;
      let drafted: string | null = null;
      if (record && (await fyo.db.exists(record.schemaName, record.name))) {
        name = record.name;
        existing++;
      } else {
        // Task c113 item 5: a voucher crediting an indivisible asset's
        // account to a member is refused and listed, as the other refusals
        // (a dry run too); the rest import.
        try {
          if (input.dryRun)
            await assertNoIndivisibleAccountToMember(
              fyo,
              v.voucherDate,
              indivisibleLines(assigned)
            );
          else
            drafted = await createDraftJournalEntry(fyo, {
              date: v.voucherDate,
              referenceNumber: v.voucherNo || null,
              referenceDate: v.documentDate,
              userRemark: v.description || null,
              lines: assigned,
            });
        } catch (e) {
          if (
            e instanceof IndivisibleError &&
            e.code === 'INDIVISIBLE_ACCOUNT_TO_MEMBER'
          ) {
            refuse(e.code, e.message);
            continue;
          }
          throw e;
        }
      }
      if (drafted) {
        name = drafted;
        await writeImportRecord(fyo, {
          source: 'nkc',
          sourceKey: v.sourceKey,
          schemaName: JOURNAL_ENTRY,
          name,
          agentId: input.agentId,
          key: call.key,
        });
        isNew = true;
        created++;
      }

      if (isNew || input.dryRun) {
        partyNotSet.push(...notSet);
        partyLines += assigned.filter((l) => l.party).length;
      }
      if (changes.length) {
        rounding.push({
          document: name,
          voucherDate: v.voucherDate,
          description: v.description,
          changes: changes.map((c) => ({
            ...c,
            row: v.rows[c.index].row,
            account: v.rows[c.index].account,
          })),
        });
      }
      if (name)
        documents.push({
          name,
          created: isNew,
          voucherDate: v.voucherDate,
          rows: v.rows.map((r) => r.row),
        });
    }

    // Which party codes (MST) are known parties (Party.taxId).
    const unknownPartyCodes = [...partyCodes]
      .filter((c) => !knownParties.has(c))
      .sort();

    const drafts: string[] = [];
    for (const d of documents) {
      const row = (await fyo.db.get(JOURNAL_ENTRY, d.name, [
        'submitted',
        'cancelled',
      ])) as {
        submitted?: unknown;
        cancelled?: unknown;
      };
      if (!row.submitted && !row.cancelled) drafts.push(d.name);
    }

    return {
      result: {
        layout: 'nkc',
        dryRun: Boolean(input.dryRun),
        decimals,
        vouchers: vouchers.length,
        created,
        existing,
        refused,
        refusedCount: refused.length,
        refusedDebitTotal: formatUnits(refusedDebit),
        badRows: parsed.badRows,
        skippedRows: parsed.skippedRows,
        rounding,
        roundedToZero,
        roundedLines: rounding.reduce((n, r) => n + r.changes.length, 0),
        unknownPartyCodes,
        partyLines,
        partyNotSet,
        amountsRead: amountsRead(
          cells.filter((c) => usedLines.has(c.line)),
          (x) => readAmount(x, input.decimalSeparator)
        ),
        fxAdjustmentLines: [...fxLines.values()].reduce(
          (n, f) => n + f.lines,
          0
        ),
        fxAdjustmentAccounts: [...fxLines.entries()].map(([account, f]) => ({
          account,
          ...f,
        })),
        ...(fxLines.size
          ? {
              fxAdjustmentNote:
                "Rows on foreign-currency accounts were posted as fxAdjustment lines (company currency only): those accounts' foreign balances are untouched by this import. Acceptable for a replay company only.",
            }
          : {}),
        documents,
        drafts: drafts.map((name) => ({ schemaName: JOURNAL_ENTRY, name })),
      },
      reference: null,
    };
  },
};

function resolveRows(
  index: AccountIndex,
  v: NkcVoucher
): { names: string[] } | { error: string; reason: string } {
  const names: string[] = [];
  const problems: string[] = [];
  let reason = 'account';
  for (const r of v.rows) {
    const res = resolveAccountCode(index, r.account);
    if (res.ok) {
      names.push(res.account.name);
    } else {
      problems.push(`row ${r.row}: ${res.message}`);
      reason = `account-${res.reason}`;
    }
  }
  return problems.length ? { error: problems.join('; '), reason } : { names };
}

/** The parties with each tax code (MST), with their roles. */
async function partiesByTaxId(
  fyo: Fyo,
  codes: string[]
): Promise<Map<string, { name: string; role: string }[]>> {
  const out = new Map<string, { name: string; role: string }[]>();
  if (!codes.length) return out;
  const wanted = new Set(codes);
  const rows = (await fyo.db.getAllRaw('Party', {
    fields: ['name', 'taxId', 'role'],
  })) as {
    name: string;
    taxId: string | null;
    role: string | null;
  }[];
  for (const r of rows) {
    const code = r.taxId?.trim();
    if (!code || !wanted.has(code)) continue;
    out.set(code, [
      ...(out.get(code) ?? []),
      { name: r.name, role: r.role ?? '' },
    ]);
  }
  return out;
}

const PARTY_ROLES: Record<'Receivable' | 'Payable', string[]> = {
  Receivable: ['Customer', 'Both'],
  Payable: ['Supplier', 'Both'],
};
