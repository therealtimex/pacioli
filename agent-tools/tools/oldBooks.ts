/**
 * Issue 309: do the imported books match the old trial balance?
 *
 * - compare_old_trial_balance: compares, and keeps the result with the file.
 * - get_old_trial_balance_comparison: a kept one, and what changed since.
 *
 * Neither corrects, drafts or posts anything (agent-tools/oldBooks).
 */
import {
  getComparison,
  keepComparison,
  listComparisons,
  OLD_BOOKS_COMPARISON,
} from '../oldBooks/comparisons';
import { fieldError } from '../errors';
import { sha256Of } from '../sources/store';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { MAX_IMPORT_CONTENT } from './imports';

const compareInput = s.object({
  ...writeFields,
  openingDay: s.optional(
    s.date(
      'For opening balances: the first day of the books in Pacioli, the date of the opening entry (e.g. 2027-01-01 for an old trial balance that closes on 2026-12-31). Give either this or fromDate and toDate.'
    )
  ),
  fromDate: s.optional(
    s.date(
      'For a period: its first day in the old trial balance (e.g. 2027-01-01). With toDate.'
    )
  ),
  toDate: s.optional(s.date('For a period: its last day (e.g. 2027-01-31).')),
  trialBalance: s.string({
    max: MAX_IMPORT_CONTENT,
    description:
      'The old trial balance (Bảng cân đối số phát sinh) as CSV text, exported from the old books, with its title rows: they are kept and shown. Columns in order: account code, account name, opening Dr, opening Cr, period Dr, period Cr, closing Dr, closing Cr. Amounts plain decimals with "." (no thousands separators). Convert an .xlsx sheet with `yarn xlsx:csv`. Give it as it is: never add, leave out or correct a row.',
  }),
  journal: s.optional(
    s.string({
      max: MAX_IMPORT_CONTENT,
      description:
        'For a period only, and only for `causes`: the old general journal of these days as CSV text, exactly as import_journal took it (the same rows, or its vouchers aren’t recognised). Without it the comparison is the same, but names no cause.',
    })
  ),
  journalFileName: s.optional(
    s.string({
      max: 200,
      description: "The journal file's own name. Required with `journal`.",
    })
  ),
  delimiter: s.optional(
    s.string({ min: 1, max: 1, description: 'Field delimiter (default ",").' })
  ),
  fileName: s.string({
    max: 200,
    description:
      'The file\'s own name, e.g. "CDSPS 2026.csv": the owner sees it.',
  }),
  foreignBalances: s.optional(
    s.array(
      s.object({
        code: s.string({
          max: 40,
          description: 'Code of a foreign-currency account, as in Pacioli.',
        }),
        currency: s.string({
          min: 3,
          max: 3,
          description: "The account's currency, e.g. USD.",
        }),
        foreign: s.money({
          signed: true,
          description:
            'Its balance in that currency in the old books at the end of the day before `openingDay`, or of `toDate` (positive for a debit balance).',
        }),
      }),
      {
        max: 200,
        description:
          'The trial balance has company-currency amounts only. An account that is left out here is listed in `foreign.notCompared`.',
      }
    )
  ),
  headingConfirmed: s.optional(
    s.boolean(
      'True only when the Human has said that the file is for this period and in whole amounts, after an ASK_FIRST refusal.'
    )
  ),
});

/** The last day that it reads, and a period's first one. */
function daysOf(input: {
  openingDay?: string;
  fromDate?: string;
  toDate?: string;
}): { day: string; from?: string } {
  const { openingDay, fromDate, toDate } = input;
  if (openingDay && !fromDate && !toDate) return { day: openingDay };
  if (openingDay || !fromDate || !toDate)
    throw fieldError(
      'openingDay',
      'give openingDay for the opening balances, or fromDate and toDate for a period, not both'
    );
  if (fromDate > toDate)
    throw fieldError('toDate', `is before fromDate ${fromDate}`);
  return { day: toDate, from: fromDate };
}

export const compareOldTrialBalanceTool: WriteTool = {
  name: 'compare_old_trial_balance',
  kind: 'write',
  description:
    'Compare the old trial balance with the books, account by account, and keep the result with the file: with `openingDay`, its closing balances against the balances with which the books open in Pacioli that day; with `fromDate` and `toDate`, its opening, debit, credit and closing against the same days in Pacioli. It corrects nothing: no entry is drafted, changed or posted. The file stays in the company’s folder on this computer. `outcome`: MATCHES; MATCHES_APART_FROM_ROUNDING (every unit is explained by the rounding rule of the import; see `rounded`); DOES_NOT_MATCH. `differences`, the largest first: `old` and `pacioli` (debit positive; null: that side doesn’t have the account), `difference` (Pacioli less old), and of it `ofItRounding` and `unexplained`; `agreesWithin` names an account above it whose total agrees. Tell the Human each difference. Pacioli doesn’t know the cause of one, so say that it isn’t known; draft a correction only when the Human asks for that one, and never an entry only to make the two agree. `fileProblems`: rows that can’t be read, are listed twice, don’t add up, or have an amount and no account (`by`: by how much; for kind "sides" a row may be missing, which one can’t be known); with any of them it never matches, and the Human needs a complete file. `bothSides`: the old books have a debit and a credit there and Pacioli has the net, so what customers or suppliers paid in advance isn’t shown apart. `lastYearsResultMoved`: last year’s result is on 4211 now, and 421 agrees. `otherCodes`: what the import from Circular 200 or 132 put under another code. `notClosed`: revenue, cost and result accounts that still have a balance in the file: the old year has to be closed there first. `columnsReversed`: debit and credit are the other way round in the file. `postedBefore`: rows posted before `openingDay`, which count in Pacioli’s balances. Always say `notProven` with the result, in the Human’s language: a match shows that the figures in this file arrived, not that the old books were right. Refused, with nothing kept (details.reason): OTHER_LAYOUT, ask the Human for a file in this layout and never reorder columns by guessing; ASK_FIRST, its heading names another day, no day that can be read, or thousands; OPENING_NOT_POSTED, NO_OPENING, NOTHING_POSTED, CODES_CHANGED, FILE_MISSING. For a period each difference has `figures` (opening, debit, credit, closing; null where it agrees) and `sameOnBothSides`: its balances agree, and debit and credit are both off by this. `balancesAgree`: that is so for all of them; say it, and that the result still is DOES_NOT_MATCH. `draftDocuments`: documents of these days that aren’t posted, so not compared; name them before looking for another reason. `closedOnlyInOldBooks`: the old books closed revenue and costs to 911 in these days and Pacioli didn’t, so those accounts differ; compare the whole year once it is closed. `movedTwice`: an import had already put this amount of `from` on `to`, and the same entry then stands in both books, so Pacioli has it twice; say this first. `comparedTogether`: codes that an import joined (`movedByImport`) and that agree only as a sum; such a difference names the others in `comparedWith`, and what the old books moved between them themselves (`movedByOldBooks`) is left out; `apartAtEnd`: at the end this amount is on `to` in Pacioli and on `from` in the old books, so tell the Human to check that it belongs to what the import moved. Rounding counts only where an import wrote it down for a posted entry. `foreignBalances` are then those at the end of `toDate`. `causes` (null without `journal`): `found`, each voucher or entry that makes the two differ, the largest first: `notPosted` (with its `state`: draft, cancelled, gone, notImported, and `refusal`), `otherPeriod`, `otherAccount`, `otherAmount`, `onlyInPacioli`, `sameChange` (it only moves a balance to a code where the other book already has it: nothing is missing); each with the accounts and amounts of both sides. That is a fact about the entry, not which book is right: say "posted on 1112; the old journal has 1111", never "wrong account". `accounts`: how much of each difference that explains, and `rest`, what the old journal and the old trial balance differ by themselves: its cause isn’t known. `sameFigures`: so many vouchers weren’t imported, but an entry has the same day, accounts and amounts (an invoice, for example), so they aren’t in `found`. `skippedNumbers` are only possible: a voucher with that number may be missing in the journal file, and its amount isn’t known. Post or change nothing because of a cause unless the Human asks for that one.',
  input: compareInput,
  // The file is kept beside the comparison: its hash is enough here.
  logRequest: (input) => ({
    ...input,
    trialBalance: `sha256:${sha256Of(
      Buffer.from(String(input.trialBalance), 'utf8')
    )}`,
    ...(input.journal === undefined
      ? {}
      : {
          journal: `sha256:${sha256Of(
            Buffer.from(String(input.journal), 'utf8')
          )}`,
        }),
  }),
  async run({ fyo }, input: InferShape<typeof compareInput.shape>, call) {
    const { day, from } = daysOf(input);
    if (input.journal !== undefined && from === undefined)
      throw fieldError('journal', 'give it with fromDate and toDate only');
    if ((input.journal === undefined) !== (input.journalFileName === undefined))
      throw fieldError('journalFileName', 'give it together with journal');
    const name = await keepComparison(fyo, {
      day,
      fileName: input.fileName,
      content: input.trialBalance,
      ...(input.journal === undefined
        ? {}
        : {
            journal: {
              content: input.journal,
              fileName: input.journalFileName!,
            },
          }),
      given: {
        delimiter: input.delimiter ?? ',',
        foreignBalances: input.foreignBalances ?? [],
        headingConfirmed: Boolean(input.headingConfirmed),
        ...(from === undefined ? {} : { from }),
      },
      by: input.agentId,
      callKey: call.key,
    });
    return {
      result: await getComparison(fyo, name),
      reference: { schemaName: OLD_BOOKS_COMPARISON, name },
    };
  },
};

const getInput = s.object({
  comparison: s.optional(
    s.string({
      max: 140,
      description: 'Its id (OBC-…), from `comparisons`. Default: the newest.',
    })
  ),
});

export const getOldTrialBalanceComparisonTool: ReadTool = {
  name: 'get_old_trial_balance_comparison',
  kind: 'read',
  description:
    'A kept comparison of the old trial balance with the books (compare_old_trial_balance describes its fields), as it was found on `comparedAt`, or null when there is none; and `comparisons`, the last 50, the newest first. `changedSince` says what has changed in the books up to that day since: posted, cancelled, accounts (a code or a parent) or other; when it isn’t empty, say that the result is from before that and offer to compare again. Not noticed: a change made to the company file outside Pacioli. Correct nothing for it: tell the Human each difference, and draft a correction only when the Human asks for that one. Always say `notProven` with a result. Read-only.',
  input: getInput,
  async run({ fyo }, input: InferShape<typeof getInput.shape>) {
    const comparisons = await listComparisons(fyo);
    const name = input.comparison ?? comparisons[0]?.comparison;
    return {
      comparison: name ? await getComparison(fyo, name) : null,
      comparisons,
    };
  },
};
