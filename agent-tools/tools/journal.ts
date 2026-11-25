/**
 * create_draft_journal_entry (Spike 04 / WP2.7): a DRAFT journal entry from
 * explicit lines, for the bookings JOURNAL_RECIPES.md describes (payroll,
 * insurance, PIT, prepaid allocation, depreciation, owner funding). Accounts
 * are given by TT133 code (`3341`, `1121-01`) or by account name. Amounts
 * must already be in the company currency's minor unit: nothing is rounded
 * here. Posts nothing: request_approval (or request_batch_approval), then
 * submit_document.
 */
import { Fyo } from 'fyo';
import {
  Units,
  ZERO,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
} from '../decimal';
import { FieldIssue, validationError } from '../errors';
import {
  JOURNAL_ENTRY,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import {
  AccountIndex,
  codeOfAccountName,
  loadAccountIndex,
  resolveAccountCode,
} from '../imports/accounts';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { companyDecimals, createDraftJournalEntry } from './imports';

const ENTRY_TYPES = [
  'Journal Entry',
  'Bank Entry',
  'Cash Entry',
  'Depreciation Entry',
  'Opening Entry',
] as const;

const input = s.object({
  ...writeFields,
  date: s.date('Posting date, YYYY-MM-DD.'),
  entryType: s.optional(s.enum(ENTRY_TYPES, 'Default "Journal Entry".')),
  referenceNumber: s.optional(
    s.string({
      max: 140,
      description: 'Voucher or document number, e.g. "BL-2026-07".',
    })
  ),
  referenceDate: s.optional(s.date('Date of the source document.')),
  userRemark: s.optional(
    s.string({
      max: 2000,
      description: 'What the entry is, e.g. "Lương tháng 7/2026".',
    })
  ),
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
    }),
    { min: 2, max: 200, description: 'The lines. Debits must equal credits.' }
  ),
});

type Input = InferShape<typeof input.shape>;

async function resolveAccount(
  fyo: Fyo,
  index: AccountIndex,
  value: string
): Promise<{ name: string } | { message: string }> {
  const v = value.trim();
  const byName = await loadRaw(fyo, 'Account', v);
  if (byName) {
    if (byName.isGroup)
      return {
        message: `account "${v}" is a group; post to one of its sub-accounts`,
      };
    return { name: v };
  }
  const res = resolveAccountCode(index, codeOfAccountName(v) ?? v);
  return res.ok ? { name: res.account.name } : { message: res.message };
}

export const createDraftJournalEntryTool: WriteTool = {
  name: 'create_draft_journal_entry',
  kind: 'write',
  description:
    'Create a DRAFT journal entry from explicit lines (account by TT133 code or name; debit or credit per line; debits must equal credits; amounts in the company currency, at most its decimals: whole đồng for VND). For bookings with no invoice or payment: payroll, insurance, PIT, prepaid allocation, depreciation, owner funding; see agent-tools/JOURNAL_RECIPES.md. Posts nothing: request_approval or request_batch_approval, then submit_document / submit_batch.',
  input,
  async run(ctx, args: Input, call) {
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
    const issues: FieldIssue[] = [];
    const lines: { account: string; amount: Units }[] = [];
    let debit = ZERO;
    let credit = ZERO;
    for (const [i, line] of args.lines.entries()) {
      const path = `lines[${i}]`;
      const d = line.debit ? parseUnits(line.debit) ?? ZERO : ZERO;
      const c = line.credit ? parseUnits(line.credit) ?? ZERO : ZERO;
      if ((d === ZERO) === (c === ZERO)) {
        issues.push({
          field: path,
          message: 'give a non-zero debit or credit, not both',
        });
        continue;
      }
      const amount = d - c;
      if (roundHalfAwayFromZero(amount, decimals) !== amount) {
        issues.push({
          field: `${path}.${d ? 'debit' : 'credit'}`,
          message: `has more than the company currency's ${decimals} decimals; round it first`,
        });
      }
      const account = await resolveAccount(fyo, index, line.account);
      if ('message' in account) {
        issues.push({ field: `${path}.account`, message: account.message });
        continue;
      }
      debit += d;
      credit += c;
      lines.push({ account: account.name, amount });
    }
    if (!issues.length && debit !== credit) {
      issues.push({
        field: 'lines',
        message: `debits ${formatUnits(debit)} and credits ${formatUnits(
          credit
        )} differ by ${formatUnits(debit - credit)}`,
      });
    }
    if (issues.length) throw validationError(issues);

    const name = await createDraftJournalEntry(fyo, {
      date: args.date,
      entryType: args.entryType,
      referenceNumber: args.referenceNumber ?? null,
      referenceDate: args.referenceDate ?? null,
      userRemark: args.userRemark ?? null,
      lines,
    });
    await call.attach(JOURNAL_ENTRY, name);
    const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
    return {
      result: await serializeJournalEntry(fyo, doc),
      reference: { schemaName: JOURNAL_ENTRY, name },
    };
  },
};
