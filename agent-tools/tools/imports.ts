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
import { Fyo } from 'fyo';
import { parseCsv } from 'models/bank/csv';
import { getCurrencyMinorUnit } from 'utils/currency';
import { Units, ZERO, formatUnits } from '../decimal';
import { fieldError } from '../errors';
import { JOURNAL_ENTRY, companyCurrency } from '../helpers';
import {
  AccountIndex,
  loadAccountIndex,
  resolveAccountCode,
} from '../imports/accounts';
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

export async function createDraftJournalEntry(
  fyo: Fyo,
  args: {
    date: string;
    entryType?: string;
    referenceNumber: string | null;
    referenceDate: string | null;
    userRemark: string | null;
    lines: { account: string; amount: Units }[];
  }
): Promise<string> {
  const zero = fyo.pesa(0);
  const doc = fyo.doc.getNewDoc(JOURNAL_ENTRY, {
    entryType: args.entryType ?? 'Journal Entry',
    date: dateFromISO(args.date),
    referenceNumber: args.referenceNumber,
    referenceDate: args.referenceDate ? dateFromISO(args.referenceDate) : null,
    userRemark: args.userRemark,
    accounts: args.lines.map((l) => ({
      account: l.account,
      debit: l.amount > ZERO ? money(fyo, l.amount) : zero,
      credit: l.amount < ZERO ? money(fyo, l.amount) : zero,
    })),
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
    max: MAX_IMPORT_CONTENT,
    description:
      'The journal as CSV text. NKC columns in order: voucher date, voucher number, document date, party code (MST), description, posted flag, page, line, account, contra account, debit, credit. Dates YYYY-MM-DD or DD/MM/YYYY; amounts plain decimals with "." (no thousands separators). Title, header, totals and footer rows are skipped. Convert an .xlsx sheet with `yarn xlsx:csv`.',
  }),
  delimiter: s.optional(
    s.string({ min: 1, max: 1, description: 'Field delimiter (default ",").' })
  ),
  fromDate: s.optional(s.date('Only vouchers dated on or after this date.')),
  toDate: s.optional(s.date('Only vouchers dated on or before this date.')),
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

export const importJournalTool: WriteTool = {
  name: 'import_journal',
  kind: 'write',
  description:
    'Import a general journal kept elsewhere (layout "nkc": the Vietnamese Nhật ký chung, where every line appears twice, once from each side) as DRAFT journal entries, one per voucher (consecutive rows with the same voucher date, number, document date, party code and description), one line per row on its own account. Amounts are rounded to the company currency (whole đồng for VND) half away from zero; if a voucher then no longer balances, the difference goes on its line with the largest rounding remainder; every changed line is listed in `rounding`. Vouchers are refused and listed, never guessed, when a row has no valid account (e.g. "Đã ĐK"), an account that does not exist or is a group, or no mirror row. Idempotent per voucher: importing the same journal again creates nothing (existing). Posts nothing: request_batch_approval { documents: drafts }, then submit_batch.',
  input: journalInput,
  async run(ctx, input: InferShape<typeof journalInput.shape>, call) {
    const { fyo } = ctx;
    const grid = parseCsv(input.content, input.delimiter ?? ',');
    const parsed = parseNkc(grid);
    const decimals = companyDecimals(fyo);
    const index = await loadAccountIndex(fyo);

    const inRange = (v: NkcVoucher) =>
      (!input.fromDate || v.voucherDate >= input.fromDate) &&
      (!input.toDate || v.voucherDate <= input.toDate);
    const vouchers = parsed.vouchers.filter(inRange);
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
          rows: v.rows.map((r) => r.row),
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

      const { amounts, changes } = roundBalanced(
        v.rows.map((r) => r.amount),
        decimals
      );
      const lines = v.rows
        .map((r, i) => ({ account: accounts.names[i], amount: amounts[i] }))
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

      const record = await findImportRecord(fyo, 'nkc', v.sourceKey);
      let name: string | null = null;
      let isNew = false;
      if (record && (await fyo.db.exists(record.schemaName, record.name))) {
        name = record.name;
        existing++;
      } else if (!input.dryRun) {
        name = await createDraftJournalEntry(fyo, {
          date: v.voucherDate,
          referenceNumber: v.voucherNo || null,
          referenceDate: v.documentDate,
          userRemark: v.description || null,
          lines,
        });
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
    const parties = await partiesByTaxId(fyo, [...partyCodes]);
    const unknownPartyCodes = [...partyCodes]
      .filter((c) => !parties.has(c))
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

async function partiesByTaxId(
  fyo: Fyo,
  codes: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!codes.length) return out;
  const rows = (await fyo.db.getAllRaw('Party', {
    fields: ['name', 'taxId'],
  })) as {
    name: string;
    taxId: string | null;
  }[];
  for (const r of rows) {
    if (r.taxId && codes.includes(r.taxId.trim()))
      out.set(r.taxId.trim(), r.name);
  }
  return out;
}
