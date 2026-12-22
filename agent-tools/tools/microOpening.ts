/**
 * Pacioli (#116 round 116-5, agent r193): a micro-enterprise moving from
 * Circular 132 to Circular 58 opens its books from its TT132 balances.
 * TT58 Art. 11(1) names the book each TT132 account opens; Pacioli keeps
 * TT133's chart underneath, so 116-1's map (`TT132_TO_TT133_OPENING`,
 * preview, Q-116-7) gives the TT133 account. This tool only DRAFTS the
 * Opening Entry through create_draft_journal_entry, so the approval gate,
 * the posting and every line rule are that tool's, unchanged. A TT132
 * account the map doesn't name is refused, all of them listed.
 *
 * Task vn12, piece 2:
 * - a balance may be on its other side (a loss on 4118, a customer's
 *   prepayment on 1311), when the caller says so; it is never read from the
 *   amount, and the answer names it (Q-116-14);
 * - 1318 and 3318 hold several things together, so each part names its
 *   TT133 account (Q-116-15);
 * - 211 is net of depreciation: its cost and depreciation open apart, so
 *   the ledger holds both as the register will;
 * - stock received item by item as well is counted once:
 *   create_draft_opening_stock_offset (below) takes the opening's total
 *   out through the receipt account (3381).
 */
import { TT132_TO_TT133_OPENING, Tt132OpeningRow } from 'regional/vnMicro';
import { fixedAssets } from 'models/fixedAssets/fixedAssets';
import { investmentPropertyAccounts } from 'models/fixedAssets/unregistered';
import { Fyo } from 'fyo';
import { remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
import { booksStartDate } from 'reports/statements/ledger';
import { ZERO, formatUnits, parseUnits } from '../decimal';
import {
  AgentToolError,
  FieldIssue,
  fieldError,
  validationError,
} from '../errors';
import { microRegimeOn, requireMicroOn } from '../micro';
import { moneyToString } from '../money';
import {
  OPENING_STOCK_OFFSET_TOOL,
  OpeningStock,
  liveOpeningEntries,
  openingStock,
} from 'models/openings/openingStock';
import { openingStockNote, openingStockView } from '../openings';
import { liveOpening, liveOpeningWords } from './trialBalanceImports';
import { InferShape, s, writeFields } from '../spec';
import { WriteOutcome, WriteTool } from '../types';
import { createDraftJournalEntryTool } from './journal';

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
      // Signed so a minus gets this tool's own words (give `side`).
      amount: s.money({
        signed: true,
        description:
          'Its closing balance under TT132, never negative, in the company currency. On its other side: say so with `side`. For 211: the balance as TT132 keeps it, cost less depreciation so far ("0" for an asset fully depreciated).',
      }),
      side: s.optional(
        s.enum(
          ['debit', 'credit'] as const,
          'The side the balance is on. Default: the account’s usual side (debit for an asset, credit for a liability or equity). Give the other side for a loss on 4118 (debit), a customer’s prepayment on 1311 (credit), overpaid tax on 33131, 33134 or 33138 (debit), and so on. Ask the owner when the books don’t say: Pacioli never works it out from the amount.'
        )
      ),
      accumulatedDepreciation: s.optional(
        s.money({
          signed: true,
          description:
            'For 211 only, and required there: the depreciation so far on these assets ("0" when none). The entry then opens the cost (amount + this) on 2111 or 2113 and this on 2141 or 2143.',
        })
      ),
      tt133: s.optional(
        s.string({
          max: 20,
          description:
            'The TT133 account to open it on, one of the map’s for this TT132 account (default its first): e.g. 1521 → 152 or 153 (split a balance over two lines). Required for 1318 and 3318, which hold several things together: one line per part, e.g. 3318 → 331 a supplier, 3411 a loan; 1318 → 141 an advance, 242 prepaid costs.',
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

const STOCK_STEP =
  'S2c-DNSN reads the stock ledger. Keeping this stock item by item: post a material receipt of each item on the same day (create_draft_stock_movement), then create_draft_opening_stock_offset, which takes this total out so it is counted once. Not item by item: nothing more to do, and S2c-DNSN stays empty.';
/**
 * core-dev-2's reading (r193): two books don't open from a journal alone.
 * S2c reads the stock ledger, S4b the fixed asset register.
 */
const ALSO_NEEDS: Record<string, string> = {
  '1521': STOCK_STEP,
  '1524': STOCK_STEP,
  '1526': STOCK_STEP,
  '211':
    'S4b-DNSN reads the fixed asset register: after this entry posts, add each asset with create_fixed_asset (openingDate the day before this entry, a month’s last day; openingAccumulatedDepreciation; remainingLifeMonths). Their costs and depreciation must come to what this entry opens.',
};

const units = (v: string) => parseUnits(v) ?? ZERO;

interface OpeningLine {
  account: string;
  debit?: string;
  credit?: string;
  party?: string;
}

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
      )}. Check the code: a balance under another account belongs on one of these`,
    });
  const lines: OpeningLine[] = [];
  const mapping: {
    tt132: string;
    tt132Name: string;
    tt133: string;
    side: 'debit' | 'credit';
    /** On the side Art. 11(1) doesn't name. */
    unusualSide: boolean;
    book: string;
    amount: string;
    /** 211: what opens for it. */
    cost?: string;
    accumulatedDepreciation?: string;
    depreciationAccount?: string;
    note: string | null;
    /** Pacioli's reading, to check with an accountant. */
    questions: string[];
    alsoNeeds: string | null;
  }[] = [];
  for (const [i, b] of args.balances.entries()) {
    const row = ROWS.find((r) => r.tt132 === b.tt132.trim());
    if (!row) continue;
    const at = `balances[${i}]`;
    const before = issues.length;
    const given = b.tt133?.trim();
    if (row.parts && !given)
      issues.push({
        field: `${at}.tt133`,
        message: `TT132 ${row.tt132} (${
          row.tt132Name
        }) holds several things that the new books keep apart. Give one line per part, each with its tt133: ${String(
          row.note
        )}. Ask the owner or the accountant what is in it`,
      });
    const tt133 = given || row.tt133[0];
    if (!row.tt133.includes(tt133))
      issues.push({
        field: `${at}.tt133`,
        message: `${tt133} is not in the map for TT132 ${row.tt132} (${
          row.tt132Name
        }): one of ${row.tt133.join(', ')}`,
      });
    const amount = units(b.amount);
    const side = b.side ?? row.side;
    const unusualSide = side !== row.side;
    if (amount < ZERO)
      issues.push({
        field: `${at}.amount`,
        message: `give the amount without a minus sign, and its side with \`side\` (TT132 ${
          row.tt132
        } is usually ${row.side}; the other side is "${
          row.side === 'debit' ? 'credit' : 'debit'
        }")`,
      });
    if (row.depreciation) {
      if (unusualSide)
        issues.push({
          field: `${at}.side`,
          message: `TT132 ${row.tt132} is the assets’ cost less depreciation, so it is never on the credit side`,
        });
      if (b.accumulatedDepreciation === undefined)
        issues.push({
          field: `${at}.accumulatedDepreciation`,
          message: `TT132 ${row.tt132} is net of depreciation, and the new books keep the cost and the depreciation apart: give the depreciation so far ("0" when none)`,
        });
      else if (units(b.accumulatedDepreciation) < ZERO)
        issues.push({
          field: `${at}.accumulatedDepreciation`,
          message: 'give the depreciation so far without a minus sign',
        });
      if (!args.date.endsWith('-01'))
        issues.push({
          field: 'date',
          message: `an opening with fixed assets is dated the first day of a month (${args.date} isn’t): the asset register opens on a month’s last day, the day before`,
        });
    } else if (b.accumulatedDepreciation !== undefined)
      issues.push({
        field: `${at}.accumulatedDepreciation`,
        message: 'only for TT132 211, fixed assets',
      });
    const depreciation = row.depreciation
      ? units(b.accumulatedDepreciation ?? '0')
      : ZERO;
    if (amount === ZERO && depreciation === ZERO)
      issues.push({ field: `${at}.amount`, message: 'is 0: leave it out' });
    if (issues.length > before) continue;

    const party = b.party?.trim() ? { party: b.party.trim() } : {};
    const cost = formatUnits(amount + depreciation);
    const contra = row.depreciation?.[tt133];
    lines.push({
      account: tt133,
      [side]: row.depreciation ? cost : b.amount,
      ...party,
    });
    if (contra && depreciation > ZERO)
      lines.push({ account: contra, credit: formatUnits(depreciation) });
    mapping.push({
      tt132: row.tt132,
      tt132Name: row.tt132Name,
      tt133,
      side,
      unusualSide,
      book: row.book,
      amount: b.amount,
      ...(contra
        ? {
            cost,
            accumulatedDepreciation: formatUnits(depreciation),
            depreciationAccount: contra,
          }
        : {}),
      note: row.note ?? null,
      questions: [
        TT132_TO_TT133_OPENING.question,
        ...(unusualSide ? ['Q-116-14'] : []),
        ...(row.parts ? ['Q-116-15'] : []),
      ],
      alsoNeeds: ALSO_NEEDS[row.tt132] ?? null,
    });
  }
  return { issues, lines, mapping };
}

/** The day before a calendar day. */
function dayBefore(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** What the books still need after the opening, in order. */
function stillToDo(
  date: string,
  mapping: ReturnType<typeof tt132OpeningLines>['mapping']
): string[] {
  const out: string[] = [];
  const total = (key: 'cost' | 'accumulatedDepreciation', account: string) =>
    formatUnits(
      mapping
        .filter((m) => m.tt133 === account)
        .reduce((a, m) => a + units(m[key] ?? '0'), ZERO)
    );
  if (mapping.some((m) => m.alsoNeeds === STOCK_STEP))
    out.push(
      `Stock: if it is kept item by item, receive each item on ${date} (create_draft_stock_movement, MaterialReceipt), then create_draft_opening_stock_offset. Without the second step the stock is counted twice. If it isn't kept item by item, do neither.`
    );
  for (const account of new Set(
    mapping.filter((m) => m.depreciationAccount).map((m) => m.tt133)
  ))
    out.push(
      `Fixed assets on ${account}: after this entry posts, add each one with create_fixed_asset, openingDate ${dayBefore(
        date
      )}. Their costs must come to ${total(
        'cost',
        account
      )} and their depreciation so far to ${total(
        'accumulatedDepreciation',
        account
      )}.`
    );
  const check = mapping.filter((m) => m.unusualSide);
  if (check.length)
    out.push(
      `Check with an accountant: Circular 58 Art. 11(1) names each balance on its usual side only. On the other side here: ${check
        .map((m) => `${m.tt132} ${m.amount} ${m.side}, opened on ${m.tt133}`)
        .join('; ')}.`
    );
  const parts = mapping.filter((m) => m.questions.includes('Q-116-15'));
  if (parts.length)
    out.push(
      `Check with an accountant: the Circular doesn't say which account each part of 1318 and 3318 goes to. Chosen here: ${parts
        .map((m) => `${m.tt132} ${m.amount} on ${m.tt133}`)
        .join('; ')}.`
    );
  return out;
}

export const createDraftOpeningFromTt132Tool: WriteTool = {
  name: 'create_draft_opening_from_tt132',
  kind: 'write',
  description:
    "Vietnam (#116, preview): DRAFT the Opening Entry of a micro-enterprise moving from Circular 132 to Circular 58, from its TT132 closing balances (`balances`). Each TT132 account opens on the TT133 account under it in the map (TT58 Art. 11(1) names the TT58 book; the TT133 account is Pacioli's reading until an accountant answers Q-116-7): the map's first by default, or `tt133` among its candidates. Ask rather than guess: 1318 and 3318 hold several things together (advances, prepaid costs, suppliers, loans), so each part is its own line with its own `tt133`; a balance on its other side (a loss on 4118, a customer's prepayment on 1311, overpaid tax) needs `side`, which Pacioli never works out from the amount; 211 is net of depreciation, so it needs `accumulatedDepreciation`, and its cost and depreciation open apart. Refused: a TT132 account the map doesn't name (all of them listed) or a tt133 not among its candidates (VALIDATION_ERROR); a company not micro on `date` (NOT_MICRO); a fiscal year still on Circular 132 (TT132_YEAR); books that already started before `date` (BOOKS_ALREADY_STARTED); any other Opening Entry, draft or posted and not cancelled, whatever its date (CONFLICT, details.reason OPENING_EXISTS), since either would add the balances a second time. Debits must equal credits. It posts nothing: request_approval, then submit. Returns the draft and `tt132`: the map's status and question, each line's accounts, side (`unusualSide`), the TT58 book it opens, `questions` and `alsoNeeds`; and `stillToDo`, the steps after it in order: stock kept item by item is received with a material receipt and then create_draft_opening_stock_offset, or it is counted twice; each asset is added with create_fixed_asset.",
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
          stillToDo: stillToDo(args.date, mapping),
        },
      },
    };
  },
};

/* ------------------------------------------------------------------ */
/* create_draft_opening_stock_offset                                    */
/* ------------------------------------------------------------------ */

const offsetInput = s.object({
  ...writeFields,
  accounts: s.optional(
    s.array(s.string({ max: 200 }), {
      min: 1,
      max: 20,
      description:
        'The opening’s stock accounts whose stock was received item by item, by name as get_micro_status `opening.stock.accounts` gives them, or by number (e.g. "1561"). Default: those usually kept by item (152, 153, 155, 156), not work in progress (154), goods on the way (151) or on consignment (157). Name them when only some of the stock was received by item.',
    })
  ),
});
type OffsetInput = InferShape<typeof offsetInput.shape>;

function refuseOffset(
  reason: string,
  message: string,
  stock: OpeningStock | null
): never {
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${message} Nothing was drafted.`,
    { reason, ...(stock ? { openingStock: openingStockView(stock) } : {}) }
  );
}

export const createDraftOpeningStockOffsetTool: WriteTool = {
  name: OPENING_STOCK_OFFSET_TOOL,
  kind: 'write',
  description:
    'Vietnam (#116): DRAFT the entry that keeps opening stock from being counted twice. An Opening Entry holds the stock as a total (152, 153, 155, 156); receiving the same stock item by item (create_draft_stock_movement, MaterialReceipt, on the opening’s day) adds it again, against 3381. This entry takes the opening’s total out: debit 3381, credit the opening’s stock accounts, on the opening’s day. The stock is then what was received by item, and B01’s opening column still shows the opening’s own figures. It also corrects books where the stock was already counted twice; nothing posted changes. When the items come to more or less than the opening’s total, the difference stays on 3381 and `openingStock.leftOnReceiptAccount` gives it, with every item and its value, for the owner and the accountant: nothing is written off (`openingStock.note` says it in words). Until this entry posts the stock stays counted twice (state `waiting`), so ask for one approval of the opening, the receipts and this entry together. At posting the amount is checked against the posted opening again: an opening cancelled or changed since, and it is refused (OPENING_STOCK_CHANGED), to be discarded and drafted again. Items received after it don’t take the opening’s stock out again: their value is extra, on 3381. Date the opening the first day of the fiscal year: on 1 January, January’s books then show the items coming in and the opening’s total going out, while the opening column keeps the opening’s figures; an opening on the last day of the year before puts both in that year, and the new year opens with the items only. Refused: NO_OPENING_STOCK, NO_STOCK_RECEIPTS (it names receipts of another day; stock not kept by item needs no such entry), NOTHING_LEFT (already taken out), OPENING_CHANGED (the opening was cancelled, made again or added to after its stock was taken out: cancel the entry named, then run this again). It posts nothing: request_approval, then submit.',
  input: offsetInput,
  async run(ctx, args: OffsetInput, call) {
    const { fyo } = ctx;
    if (fyo.singles.SystemSettings?.countryCode !== 'vn')
      refuseOffset(
        'VIETNAM_ONLY',
        'This is for books on a Vietnamese chart of accounts.',
        null
      );
    const done = async (out: WriteOutcome) => {
      const now = await openingStock(fyo);
      return {
        ...out,
        result: {
          ...(out.result as Record<string, unknown>),
          openingStock: now ? openingStockView(now) : null,
        },
      };
    };
    // Run again after an interruption: its own draft.
    if (
      call.reference &&
      (await fyo.db.exists('JournalEntry', call.reference.name))
    )
      return done(
        await createDraftJournalEntryTool.run(ctx, { lines: [] }, call)
      );
    const stock = await openingStock(fyo);
    if (!stock)
      refuseOffset(
        'NO_OPENING_STOCK',
        'No opening entry holds stock, so there is nothing to take out.',
        null
      );
    if (stock.state === 'changed')
      refuseOffset('OPENING_CHANGED', openingStockNote(stock) ?? '', stock);
    if (!stock.receiptAccount)
      refuseOffset(
        'NO_RECEIPT_ACCOUNT',
        'The account material receipts are credited to isn’t set (update_inventory_settings, stockReceiptAdjustment).',
        stock
      );
    if (!stock.receipts.length)
      refuseOffset(
        'NO_STOCK_RECEIPTS',
        `No item was received on ${stock.date}, the opening’s day, against ${
          stock.receiptAccount
        }. ${
          stock.otherReceipts.length
            ? `${stock.otherReceipts
                .slice(0, 10)
                .map((r) => `${r.name} of ${r.date}`)
                .join(', ')}${
                stock.otherReceipts.length > 10
                  ? ` and ${stock.otherReceipts.length - 10} more`
                  : ''
              } ${
                stock.otherReceipts.length > 1 ? 'were' : 'was'
              } received against it on another day. If that is the opening’s stock, it is counted twice: cancel it and receive it again dated ${
                stock.date
              }. If it is other stock, receive`
            : 'Receive'
        } the opening’s items first, dated ${
          stock.date
        }. Stock that isn’t kept item by item needs nothing more.`,
        stock
      );
    const named = args.accounts?.map((a) => a.trim());
    const unknown = (named ?? []).filter(
      (a) =>
        !stock.accounts.some((x) => x.account === a || x.accountNumber === a)
    );
    if (unknown.length)
      throw fieldError(
        'accounts',
        `the opening holds no stock on ${unknown.join(
          ', '
        )}; it does on ${stock.accounts
          .map((a) => a.account)
          .join(', ')}. Nothing was drafted.`
      );
    // Entries made by hand already took out all that was received.
    const byHand = stock.accounts.reduce(
      (a, x) => a.add(x.takenOut).sub(x.byTool),
      fyo.pesa(0)
    );
    const allByHand = byHand.isPositive() && !stock.received.gt(stock.takenOut);
    const lines = stock.accounts
      // What the tool took out of an account it took out whole.
      .filter((a) => !allByHand && a.byTool.isZero())
      .filter((a) =>
        named
          ? named.includes(a.account) || named.includes(a.accountNumber)
          : a.byItem
      )
      .filter((a) => a.left.isPositive());
    if (!lines.length)
      refuseOffset(
        'NOTHING_LEFT',
        stock.takenOutBy.length
          ? `The opening’s stock is already taken out by ${stock.takenOutBy
              .map((e) => `${e.name} (${e.submitted ? 'posted' : 'a draft'})`)
              .join(', ')}, so it isn’t taken out again. ${
              openingStockNote(stock) ?? ''
            }`.trim()
          : `The opening’s stock is on ${stock.accounts
              .map((a) => a.account)
              .join(
                ', '
              )}, which is not usually kept by item. If it was received by item, name the account in \`accounts\`.`,
        stock
      );
    const total = lines.reduce((a, l) => a.add(l.left), fyo.pesa(0));
    const entries = stock.entries.map((e) => e.name).join(', ');
    return done(
      await createDraftJournalEntryTool.run(
        ctx,
        {
          idempotencyKey: args.idempotencyKey,
          agentId: args.agentId,
          reason: args.reason,
          date: stock.date,
          ...remarkPair(fyo, (language) =>
            language === 'en'
              ? `Takes out stock counted twice: the opening (${entries}) already holds this value, and the goods were also received item by item.`
              : REMARK_WORDS.openingStockOffset[language](entries)
          ),
          lines: [
            { account: stock.receiptAccount, debit: moneyToString(total) },
            ...lines.map((l) => ({
              account: l.account,
              credit: moneyToString(l.left),
            })),
          ],
        },
        call
      )
    );
  },
};

/**
 * The opening as the books stand, for get_micro_status: its entries, its
 * stock against the items received, and its fixed assets against the
 * register. Null with no live Opening Entry, unless an entry still takes one's
 * stock out.
 */
export async function openingStanding(fyo: Fyo) {
  const entries = await liveOpeningEntries(fyo);
  const stock = await openingStock(fyo);
  if (!entries.length && !stock) return null;
  const types = new Map(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountType'],
      })) as Record<string, unknown>[]
    ).map((a) => [String(a.name), String(a.accountType ?? '')])
  );
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'account', 'debit', 'credit'],
    filters: { parent: ['in', entries.map((e) => e.name)] },
  })) as Record<string, unknown>[];
  const registered = await fixedAssets(fyo);
  const brought = registered.filter((a) => a.openingDate);
  // Task fa4: as S09, 2147 (investment property) isn't in this register,
  // unless an asset uses it. "Uses" is any asset at any date here, unlike the
  // register's, because this answer has no date of its own.
  const used = new Set(
    registered.flatMap((a) => [
      a.assetAccount,
      a.accumulatedDepreciationAccount,
    ])
  );
  const investmentProperty = await investmentPropertyAccounts(fyo);
  const assets = [...new Set(rows.map((r) => String(r.account)))]
    .filter((a) =>
      ['Fixed Asset', 'Accumulated Depreciation'].includes(types.get(a) ?? '')
    )
    .filter((a) => used.has(a) || !investmentProperty(a))
    .sort()
    .map((account) => {
      const opening = rows
        .filter((r) => r.account === account)
        .reduce(
          (a, r) => a.add(String(r.debit ?? 0)).sub(String(r.credit ?? 0)),
          fyo.pesa(0)
        )
        .abs();
      const isCost = types.get(account) === 'Fixed Asset';
      const registered = brought
        .filter((a) =>
          isCost
            ? a.assetAccount === account
            : a.accumulatedDepreciationAccount === account
        )
        .reduce(
          (a, x) => a.add(isCost ? x.cost : x.openingAccumulated),
          fyo.pesa(0)
        );
      return {
        account,
        what: isCost ? ('cost' as const) : ('depreciation' as const),
        opening: moneyToString(opening),
        registered: moneyToString(registered),
        left: moneyToString(opening.sub(registered)),
        agrees: opening.eq(registered),
      };
    });
  return { entries, stock: stock ? openingStockView(stock) : null, assets };
}
