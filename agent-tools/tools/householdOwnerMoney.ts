/**
 * Issue 138 (VN-5, task vn9): a Vietnamese household owner's own money.
 *
 * - create_draft_household_owner_money: a DRAFT journal entry for money the
 *   owner put in or took out, from a bank line or by hand. It posts only
 *   through request_approval and submit_document, like any draft.
 * - get_household_owner_money: what they put in and took out, what S2c-HKD
 *   leaves out and why, and what may still be in costs or revenue.
 *
 * The rule and words: regional/vnHouseholdOwner.ts; the accounts and the
 * kind's checks: models/regionalModels/vn/householdOwnerMoney.ts.
 */
import {
  createDraftFromBankLine,
  getBankLine,
} from 'models/bank/bankStatement';
import { BankError } from 'models/bank/errors';
import { withDbTransaction } from 'models/dbTransaction';
import {
  ensureHouseholdOwnerAccounts,
  OWNER_MONEY_FIELD,
  OWNER_MONEY_KINDS,
  OWNER_MONEY_REMARK,
  OWNER_MONEY_RULE,
} from 'models/regionalModels/vn/householdOwnerMoney';
import type { OwnerMoneyKind } from 'models/regionalModels/vn/householdOwnerMoney';
import { ModelNameEnum } from 'models/types';
import { VN_S2C_HKD } from 'regional/books/vnTT152';
import {
  HOUSEHOLD_OWNER_WORDS,
  OWNER_MONEY_RULE_WORDS,
} from 'regional/vnHouseholdOwner';
import { remarkPair } from 'utils/remarks';
import { linkLineDraft } from '../asking/questions';
import { recordConfigAudit } from '../auditLog';
import { evaluateBook } from '../books/engine';
import { parseUnits, roundHalfAwayFromZero, ZERO } from '../decimal';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  validationError,
} from '../errors';
import {
  companyCurrency,
  conflict,
  JOURNAL_ENTRY,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import { requireHousehold, requireHouseholdOn } from '../household';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { bankAccountOf } from './bank';
import { companyDecimals, createDraftJournalEntry } from './imports';

const ACCOUNT = ModelNameEnum.Account;
const NOTHING = 'Nothing was drafted.';

const draftInput = s.object({
  ...writeFields,
  kind: s.enum(
    OWNER_MONEY_KINDS,
    "What the owner says it is. putIn: they put their own money in. takenOut: they took cash out (Decree 68/2026 Art. 6(2)(a)). personalSpending: the business paid something personal or for the family (point g). ownerPay: pay to the owner or a household member (point c); not their compulsory insurance, which is a cost (JOURNAL_RECIPES.md §11). Ask the owner; don't decide it."
  ),
  note: s.optional(
    s.string({
      max: 500,
      description:
        'What it was for, in the owner\'s words, e.g. "Tiền học của con". It follows the kind in the entry\'s description. No personal ID or bank details.',
    })
  ),
  bankLine: s.optional(
    s.string({
      max: 200,
      description:
        'A bank line not reconciled yet, e.g. "BSL-…": its date, amount and account are used. Give this, or date, amount and account.',
    })
  ),
  date: s.optional(s.date('Without bankLine: the day it happened.')),
  amount: s.optional(
    s.money({
      positive: true,
      description: 'Without bankLine: the amount, above 0.',
    })
  ),
  account: s.optional(
    s.string({
      max: 200,
      description:
        'Without bankLine: the cash or bank account it went into or came from, by code or name (e.g. "1111", "1121").',
    })
  ),
});
type DraftArgs = InferShape<typeof draftInput.shape>;

/** The kind, its rule in words, and what the draft does to costs. */
const aboutKind = (kind: OwnerMoneyKind) => {
  const rule = OWNER_MONEY_RULE[kind];
  return {
    kind,
    rule,
    ruleWords: rule ? OWNER_MONEY_RULE_WORDS[rule] : null,
    inCosts: false as const,
    preview: HOUSEHOLD_OWNER_WORDS.preview,
  };
};

export const createDraftHouseholdOwnerMoneyTool: WriteTool = {
  name: 'create_draft_household_owner_money',
  kind: 'write',
  description:
    "Issue 138: for a Vietnamese household business, DRAFT one journal entry for the owner's own money, kept out of the business's costs and revenue. Ask the owner first: is this your own money, or the business's? Never decide it. `kind` putIn: Dr cash or bank / Cr 4111. takenOut, personalSpending, ownerPay: Dr the owner's withdrawals account (4111-01, beside 4111; made on first use) / Cr cash or bank. Give `bankLine` (its date, amount and account are used, and the line becomes Drafted; a kind that goes the other way is refused, OWNER_MONEY_WRONG_WAY; a line that already has a draft is refused, CONFLICT), or `date`, `amount` and `account`. The kind is stored on the entry, signed with its approval and fixed from then on: to change it, discard the draft, or cancel the posted entry with its own approval, and draft it again. The owner's and members' compulsory insurance is a cost, not this; a business bill the owner paid from their own pocket is two entries: putIn, then the bill paid (JOURNAL_RECIPES.md §11). Returns `journalEntry`, `kind`, `rule` (the point of Decree 68/2026 Art. 6(2) that keeps it out of costs, with `ruleWords`), `accounts` and `drafts`. Posts nothing: request_approval, then submit_document (then reconcile_bank_line for a bank line). Company-currency accounts only. Refused for a company that isn't a household on that day (NOT_HOUSEHOLD).",
  input: draftInput,
  async run(ctx, args: DraftArgs, call) {
    const { fyo } = ctx;
    const { kind } = args;
    const answer = async (name: string, accounts: Record<string, unknown>) => {
      const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
      return {
        result: {
          ...aboutKind(doc[OWNER_MONEY_FIELD] as OwnerMoneyKind),
          accounts,
          journalEntry: await serializeJournalEntry(fyo, doc),
          ...(args.bankLine ? { bankLine: args.bankLine } : {}),
          drafts: doc.submitted ? [] : [{ schemaName: JOURNAL_ENTRY, name }],
        },
        reference: { schemaName: JOURNAL_ENTRY, name },
      };
    };
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    )
      return answer(call.reference.name, { resumed: true });

    const issues: FieldIssue[] = [];
    const byHand = ['date', 'amount', 'account'] as const;
    for (const f of byHand) {
      if (args.bankLine && args[f] !== undefined)
        issues.push({
          field: f,
          message: 'the bank line gives it: leave it out',
        });
      if (!args.bankLine && args[f] === undefined)
        issues.push({
          field: f,
          message: 'give it, or a bankLine that has it',
        });
    }
    if (issues.length) throw validationError(issues);

    const remark = remarkPair(fyo, (language) =>
      [OWNER_MONEY_REMARK[kind][language], args.note?.trim()]
        .filter(Boolean)
        .join(': ')
    );
    const moneyIn = kind === 'putIn';

    let line: Awaited<ReturnType<typeof getBankLine>> | null = null;
    let cash = { name: '', currency: '' };
    let amount = ZERO;
    let date = args.date ?? '';
    if (args.bankLine) {
      try {
        line = await getBankLine(fyo, args.bankLine);
      } catch (e) {
        if (!(e instanceof BankError)) throw e;
        throw fieldError('bankLine', e.message, 'NOT_FOUND', {
          bankCode: e.code,
        });
      }
      date = line.date;
      cash = {
        name: line.account,
        currency: line.currency || companyCurrency(fyo),
      };
    } else cash = await bankAccountOf(fyo, args.account!);
    await requireHouseholdOn(fyo, date, NOTHING);
    if (cash.currency !== companyCurrency(fyo))
      throw fieldError(
        args.bankLine ? 'bankLine' : 'account',
        `${cash.name} is in ${
          cash.currency
        }; this tool drafts in ${companyCurrency(
          fyo
        )} only. Book it with create_draft_journal_entry, against the same owner's account, at the bank's rate. ${NOTHING}`
      );
    if (line) {
      if (line.status === 'Reconciled')
        throw conflict(
          `Bank line ${line.name} is already reconciled. ${NOTHING}`,
          { field: 'bankLine', bankCode: 'BANK_LINE_ALREADY_RECONCILED' }
        );
      const drafted = line.payment ?? line.journalEntry;
      if (line.status === 'Drafted' && drafted) {
        const raw = await loadRaw(
          fyo,
          line.payment ? 'Payment' : JOURNAL_ENTRY,
          drafted
        );
        // A cancelled entry frees its line (bankStatement.ts).
        if (raw && !raw.cancelled)
          throw conflict(
            `Bank line ${line.name} already has ${
              line.payment ? 'Payment' : JOURNAL_ENTRY
            } ${drafted}. If that is wrong, discard it while it's a draft, or cancel it once posted, then use the line again. ${NOTHING}`,
            {
              field: 'bankLine',
              bankCode: 'BANK_LINE_ALREADY_DRAFTED',
              schemaName: line.payment ? 'Payment' : JOURNAL_ENTRY,
              name: drafted,
            }
          );
      }
      if (line.amount.isPositive() !== moneyIn)
        throw new AgentToolError(
          'VALIDATION_ERROR',
          `Bank line ${line.name} is money ${
            moneyIn ? 'out' : 'in'
          }, and ${kind} is money ${moneyIn ? 'in' : 'out'}. ${NOTHING}`,
          { field: 'kind', reason: 'OWNER_MONEY_WRONG_WAY' }
        );
    } else {
      amount = parseUnits(args.amount) ?? ZERO;
      const decimals = companyDecimals(fyo);
      if (roundHalfAwayFromZero(amount, decimals) !== amount)
        throw fieldError(
          'amount',
          `has more than the company currency's ${decimals} decimals; round it first`
        );
    }

    const { name, accounts } = await withDbTransaction(fyo, async () => {
      const made = await ensureHouseholdOwnerAccounts(fyo);
      if (made.created)
        await recordConfigAudit(fyo, {
          tool: 'create_draft_household_owner_money',
          kind: 'AccountAdded',
          key: call.key,
          agentId: args.agentId,
          reason: args.reason,
          targetType: ACCOUNT,
          targetName: made.created,
          before: null,
          after: { name: made.created, rootType: 'Equity' },
        });
      const owner = moneyIn ? made.capital : made.draws;
      let name: string;
      if (line) {
        name = (
          await createDraftFromBankLine(fyo, line.name, {
            type: 'JournalEntry',
            account: owner,
            ownerMoney: { kind, remark },
          })
        ).name;
        await linkLineDraft(fyo, line.name, { type: 'JournalEntry', name });
      } else {
        const type = await fyo.getValue(ACCOUNT, cash.name, 'accountType');
        name = await createDraftJournalEntry(fyo, {
          date,
          entryType: type === 'Cash' ? 'Cash Entry' : 'Bank Entry',
          referenceNumber: null,
          referenceDate: null,
          userRemark: remark.userRemark,
          remarkEn: remark.remarkEn ?? null,
          householdOwnerMoney: kind,
          lines: moneyIn
            ? [
                { account: cash.name, amount },
                { account: owner, amount: -amount },
              ]
            : [
                { account: owner, amount },
                { account: cash.name, amount: -amount },
              ],
        });
      }
      await call.attach(JOURNAL_ENTRY, name);
      return { name, accounts: made };
    });
    return answer(name, { ...accounts });
  },
};

const readInput = s.object({
  fromDate: s.date('The first day (inclusive).'),
  toDate: s.date('The last day (inclusive).'),
});

export const getHouseholdOwnerMoneyTool: ReadTool = {
  name: 'get_household_owner_money',
  kind: 'read',
  description:
    "Issue 138: a Vietnamese household owner's own money in the books for fromDate..toDate, a PREVIEW. `putIn` and `takenOut` (totals, documents; closing entries and the entry that starts the books left out): taken out `byKind` (takenOut, personalSpending, ownerPay, or unstated: entered straight on the owner's account, or paid from 4212 straight out of cash or the bank), each document with the `rule` that keeps it out of S2c-HKD's costs (Decree 68/2026 Art. 6(2): a cash taken out, c the owner's and members' pay but not their compulsory insurance, g personal and family spending) in en/vi/pl. `toCheck`: entries booked as costs or revenue whose description, party or bank line says the owner (`matched`): a QUESTION for the owner, never a finding. Costs are asked about only when some of the dates are on taxable income or have no status: otherwise they don't change the tax. They stay counted in S2c-HKD and the tax until they're corrected. `costs` and `revenue` each have an `effect`: PIT for the dates as booked and if every entry of that group were the owner's, after Decree 398/2026's 30 %: for all of them together, not tax owed (say so when you quote it), and never add or net the two; null when not worked out (`effectWords`). `answer`: what the owner or a named approver said on the Household page; `owner`: correct it as below; null: ask. You can't set an answer. `answered`: the ones that are the business's, left out of the question. `correction`: the request to cancel it. `limit`: Pacioli only finds entries whose description says so. If one is the owner's: request_approval { action: \"cancel\" }, cancel_document, then create_draft_household_owner_money; never by yourself. A cancelled entry's bank line can be used again (unreconcile_bank_line first if it was reconciled); in a closed period an approver reopens it first. The same lists come with S2c-HKD as `beside` (get_accounting_book). Refused for a company that isn't a household.",
  input: readInput,
  async run(ctx, args: InferShape<typeof readInput.shape>) {
    await requireHousehold(ctx.fyo);
    if (args.toDate < args.fromDate)
      throw fieldError(
        'toDate',
        `must be on or after fromDate (${args.fromDate})`
      );
    const book = await evaluateBook(ctx, VN_S2C_HKD, args);
    return {
      fromDate: args.fromDate,
      toDate: args.toDate,
      currency: book.currency,
      ...book.beside!,
    };
  },
};
