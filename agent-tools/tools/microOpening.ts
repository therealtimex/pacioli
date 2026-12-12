/**
 * Pacioli (#116 round 116-5, agent r193): a micro-enterprise moving from
 * Circular 132 to Circular 58 opens its books from its TT132 balances.
 * TT58 Art. 11(1) names the book each TT132 account opens; Pacioli keeps
 * TT133's chart underneath, so 116-1's map (`TT132_TO_TT133_OPENING`,
 * preview, Q-116-7) gives the TT133 account. This tool only DRAFTS the
 * Opening Entry through create_draft_journal_entry, so the approval gate,
 * the posting and every line rule are that tool's, unchanged. A TT132
 * account the map doesn't name is refused, all of them listed.
 */
import { TT132_TO_TT133_OPENING, Tt132OpeningRow } from 'regional/vnMicro';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import { microRegimeOn, requireMicroOn } from '../micro';
import { booksStartDate } from 'reports/statements/ledger';
import { liveOpening, liveOpeningWords } from './trialBalanceImports';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { createDraftJournalEntryTool } from './journal';
import { remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

const ROWS: readonly Tt132OpeningRow[] = TT132_TO_TT133_OPENING.rows;

const input = s.object({
  ...writeFields,
  date: s.date(
    'The opening day: the first day the company keeps its books on Circular 58 (a micro-enterprise then, in a fiscal year starting on or after 2026-07-01).'
  ),
  userRemark: s.optional(s.string({ max: 500 })),
  balances: s.array(
    s.object({
      tt132: s.string({
        max: 20,
        description: `The TT132 account code (TT58 Art. 11(1)): ${ROWS.map(
          (r) => r.tt132
        ).join(', ')}.`,
      }),
      amount: s.money({
        positive: true,
        description:
          'Its closing balance under TT132, positive, on the side the map gives the account (debit for an asset, credit for a liability or equity), in the company currency. A balance on the other side (an overpaid payable, a negative retained profit on 4118) can’t be entered here: open it with create_draft_journal_entry.',
      }),
      tt133: s.optional(
        s.string({
          max: 20,
          description:
            'The TT133 account to open it on, one of the map’s for this TT132 account (default its first): e.g. 1521 → 152 or 153 (split a balance over two lines).',
        })
      ),
      party: s.optional(
        s.string({
          max: 200,
          description:
            'For a receivable or payable (1311, 3318 → 331): the party.',
        })
      ),
    }),
    { min: 1, max: 500 }
  ),
});
type Input = InferShape<typeof input.shape>;

/**
 * core-dev-2's reading (r193): two books don't open from a journal alone.
 * S2c reads the stock ledger, S4b the fixed asset register.
 */
const ALSO_NEEDS: Record<string, string> = {
  '1521':
    'S2c-DNSN reads the stock ledger: also post the opening stock per item (create_draft_stock_movement on the same day), or the stock tie fails.',
  '1524':
    'S2c-DNSN reads the stock ledger: also post the opening stock per item (create_draft_stock_movement on the same day), or the stock tie fails.',
  '1526':
    'S2c-DNSN reads the stock ledger: also post the opening stock per item (create_draft_stock_movement on the same day), or the stock tie fails.',
  '211':
    'S4b-DNSN reads the fixed asset register: after this entry posts, add each asset with create_fixed_asset (openingDate a month end, openingAccumulatedDepreciation, remainingLifeMonths); the depreciation opens on 214.',
};

export function tt132OpeningLines(args: Input) {
  const issues: FieldIssue[] = [];
  const unmapped = [
    ...new Set(
      args.balances
        .map((b) => b.tt132.trim())
        .filter((c) => !ROWS.some((r) => r.tt132 === c))
    ),
  ];
  if (unmapped.length)
    issues.push({
      field: 'balances',
      message: `no TT132 → TT133 mapping for ${unmapped.join(
        ', '
      )}: Circular 58 Art. 11(1) names ${ROWS.map((r) => r.tt132).join(
        ', '
      )}; open any other balance with create_draft_journal_entry, on an account an accountant chose`,
    });
  const lines: {
    account: string;
    debit?: string;
    credit?: string;
    party?: string;
  }[] = [];
  const mapping: {
    tt132: string;
    tt132Name: string;
    tt133: string;
    side: 'debit' | 'credit';
    book: string;
    amount: string;
    note: string | null;
    alsoNeeds: string | null;
  }[] = [];
  for (const [i, b] of args.balances.entries()) {
    const row = ROWS.find((r) => r.tt132 === b.tt132.trim());
    if (!row) continue;
    const tt133 = b.tt133?.trim() || row.tt133[0];
    if (!row.tt133.includes(tt133)) {
      issues.push({
        field: `balances[${i}].tt133`,
        message: `${tt133} is not in the map for TT132 ${row.tt132} (${
          row.tt132Name
        }): one of ${row.tt133.join(', ')}`,
      });
      continue;
    }
    lines.push({
      account: tt133,
      [row.side]: b.amount,
      ...(b.party?.trim() ? { party: b.party.trim() } : {}),
    });
    mapping.push({
      tt132: row.tt132,
      tt132Name: row.tt132Name,
      tt133,
      side: row.side,
      book: row.book,
      amount: b.amount,
      note: row.note ?? null,
      alsoNeeds: ALSO_NEEDS[row.tt132] ?? null,
    });
  }
  return { issues, lines, mapping };
}

export const createDraftOpeningFromTt132Tool: WriteTool = {
  name: 'create_draft_opening_from_tt132',
  kind: 'write',
  description:
    "Vietnam (#116, agent r193, preview): DRAFT the Opening Entry of a micro-enterprise moving from Circular 132 to Circular 58, from its TT132 closing balances (`balances`: tt132 code, amount on the account's own side, optional tt133 and party). Each TT132 account opens on the TT133 account under it in 116-1's map (TT58 Art. 11(1) names the TT58 book; the TT133 account is Pacioli's reading until an accountant answers Q-116-7): the map's first by default, or `tt133` among its candidates (1521 → 152 or 153, 1526 → 1561 or 155, 211 → 2111 or 2113, 3312 by fund, 33138 by tax; split a balance over several lines). A TT132 account the map doesn't name is refused (VALIDATION_ERROR on `balances`, all of them listed), as is a tt133 not among its candidates. The company must be micro on `date` (NOT_MICRO), in a fiscal year on Circular 58 (TT132_YEAR), and the entry must start the books: live entries dated before `date` refuse it (BOOKS_ALREADY_STARTED), and so does any other Opening Entry, draft or posted and not cancelled, whatever its date (CONFLICT, details.reason OPENING_EXISTS with document and documentDate; agent r194/r195), since either would add the balances a second time. Each balance is on the side the map gives its account; one on the other side (an overpaid payable, a negative 4118) can't be entered here: open it with create_draft_journal_entry. Debits must equal credits. It drafts through create_draft_journal_entry (entryType Opening Entry) and posts nothing: request_approval, then submit. Returns the draft and `tt132` (the map's status, question and note, and each line's TT132 account, TT133 account, side, the TT58 book it opens, the map's note, and `alsoNeeds`: S2c-DNSN (1521, 1524, 1526) also needs the opening stock per item in the stock ledger, and S4b-DNSN (211) each asset in the register, create_fixed_asset after this entry posts).",
  input,
  async run(ctx, args: Input, call) {
    const { fyo } = ctx;
    await requireMicroOn(fyo, args.date, 'Nothing was drafted.');
    const regime = await microRegimeOn(fyo, args.date);
    if (regime.regime !== 'TT58')
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${args.date} is in the fiscal year from ${regime.fiscalYearStart}, which began before 2026-07-01 and is still on Circular 132 (a question for your accountant): the move to Circular 58's books opens in a fiscal year starting on or after 2026-07-01. Nothing was drafted.`,
        {
          field: 'date',
          reason: 'TT132_YEAR',
          question: 'Q-116-2',
          fiscalYearStart: regime.fiscalYearStart,
        }
      );
    // core-dev-2's reading (r193): an Opening Entry opens the books only
    // when it starts them; after live entries it is a row of the period
    // and would double balances already in the ledger.
    const start = await booksStartDate(fyo);
    if (start && start < args.date)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The books already start on ${start}, before ${args.date}: an opening from Circular 132 balances must start the books, or it adds those balances a second time to the ones already in the ledger. Nothing was drafted.`,
        { field: 'date', reason: 'BOOKS_ALREADY_STARTED', booksStart: start }
      );
    const { issues, lines, mapping } = tt132OpeningLines(args);
    if (issues.length) throw validationError(issues);
    // agent r194/r195 (verifier-2 r126 S3 1, r127 S3-1): no second live
    // opening, whatever its date. Its own draft is excepted: an interrupted
    // attempt run again has it as the call's reference.
    const own = call.reference?.name;
    const other = await liveOpening(fyo, new Set(own ? [own] : []));
    if (other)
      throw new AgentToolError(
        'CONFLICT',
        `${
          liveOpeningWords(other).charAt(0).toUpperCase() +
          liveOpeningWords(other).slice(1)
        }. Nothing was drafted.`,
        {
          field: 'date',
          reason: 'OPENING_EXISTS',
          document: other.name,
          documentDate: other.date,
        }
      );
    const out = await createDraftJournalEntryTool.run(
      ctx,
      {
        idempotencyKey: args.idempotencyKey,
        agentId: args.agentId,
        reason: args.reason,
        date: args.date,
        entryType: 'Opening Entry',
        // Task lr1: the remark in the company's language; en1: and its
        // English copy. The agent's own remark is passed through.
        ...(args.userRemark != null
          ? { userRemark: args.userRemark }
          : remarkPair(fyo, (language) =>
              language === 'en'
                ? 'Opening from Circular 132 balances (Circular 58 Art. 11(1)). Preview: the accounts these balances open on are a question for your accountant.'
                : REMARK_WORDS.microOpening[language]
            )),
        lines,
      },
      call
    );
    return {
      ...out,
      result: {
        ...(out.result as Record<string, unknown>),
        tt132: {
          status: TT132_TO_TT133_OPENING.status,
          question: TT132_TO_TT133_OPENING.question,
          basis: TT132_TO_TT133_OPENING.basis,
          note: TT132_TO_TT133_OPENING.note,
          lines: mapping,
        },
      },
    };
  },
};
