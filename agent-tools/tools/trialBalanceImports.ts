/**
 * Imports from a Vietnamese trial balance, CĐSPS layout (Spike 04 / WP2.2,
 * WP2.3; layout in imports/trialBalance.ts):
 *
 * - import_chart_from_trial_balance: the sub-accounts the file uses that the
 *   company does not have, each under its TT133 parent, made with core's
 *   createSubAccount. Standard accounts are never changed, except the one
 *   change createSubAccount makes: a leaf parent with no ledger rows becomes
 *   a group (reported).
 * - import_opening_balances: one DRAFT opening journal entry at a date, from
 *   the file's closing (or opening) balances of its leaf rows, rounded by
 *   lead's rule (imports/rounding.ts). Posts through approval.
 *
 * Both are idempotent: running them again on the same file creates nothing.
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import { calendarDateString } from 'models/posting/postingContent';
import {
  AccountError,
  createSubAccount,
  getAccountByCode,
} from 'models/baseModels/Account/accountCode';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { parseCsv } from 'models/bank/csv';
import { getCurrencyMinorUnit } from 'utils/currency';
import {
  Units,
  ZERO,
  abs,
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
import { JOURNAL_ENTRY } from '../helpers';
import {
  AccountIndex,
  loadAccountIndex,
  loadForeignAccounts,
  resolveAccountCode,
} from '../imports/accounts';
import {
  AGENT_IMPORT_RECORD,
  findImportRecord,
  writeImportRecord,
} from '../imports/records';
import { roundBalanced } from '../imports/rounding';
import {
  Hierarchy,
  TbParseResult,
  TbRow,
  inferHierarchy,
  isUsed,
  parseTrialBalance,
} from '../imports/trialBalance';
import { readAmount } from '../imports/csvImport';
import { decimalSeparatorInput } from '../imports/decimalSign';
import {
  DecimalSign,
  FileCell,
  SeeCell,
  amountsRead,
  readInTwoWays,
  twoWayIssues,
} from '../imports/fileAmounts';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import {
  MAX_IMPORT_CONTENT,
  companyDecimals,
  DraftLine,
  createDraftJournalEntry,
} from './imports';
import { remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

const contentField = s.string({
  max: MAX_IMPORT_CONTENT,
  description:
    'The trial balance (Bảng cân đối số phát sinh) as CSV text. Columns in order: account code, account name, opening Dr, opening Cr, period Dr, period Cr, closing Dr, closing Cr. Rows whose first cell is not an account code (titles, headers, totals) are skipped. Amounts plain decimals with "." (no thousands separators), unless decimalSeparator says how the file writes them. Convert an .xlsx sheet with `yarn xlsx:csv`.',
});
const delimiterField = s.optional(
  s.string({ min: 1, max: 1, description: 'Field delimiter (default ",").' })
);

interface LoadedTb {
  parsed: TbParseResult;
  hierarchy: Hierarchy;
  index: AccountIndex;
  /** Codes the company has, with their parents' codes. */
  existing: Map<string, string | null>;
}

async function loadTrialBalance(
  fyo: Fyo,
  content: string,
  delimiter?: string,
  sign?: DecimalSign,
  see?: SeeCell
): Promise<LoadedTb> {
  const parsed = parseTrialBalance(
    parseCsv(content, delimiter ?? ','),
    sign,
    see
  );
  // A balanced subset can still be incomplete. Stop before either tool
  // infers the hierarchy, creates accounts or records an opening draft.
  if (parsed.badRows.length) {
    const details = parsed.badRows.map(
      ({ row, code, message }) => `row ${row}, account ${code}: ${message}`
    );
    throw fieldError(
      'content',
      `Nothing was saved. Correct the amounts below and import again. Use a decimal point and no thousands separators, or say with decimalSeparator which sign the file has (and give a new idempotencyKey). Không có dữ liệu nào được lưu. Hãy sửa các số tiền sau rồi nhập lại. Dùng dấu chấm thập phân và không phân cách hàng nghìn. ${details.join(
        '; '
      )}`
    );
  }
  if (!parsed.rows.length) {
    throw fieldError(
      'content',
      'no rows with an account code were found in the content'
    );
  }
  if (parsed.duplicates.length) {
    throw fieldError(
      'content',
      `account codes listed more than once: ${parsed.duplicates
        .map((d) => `${d.code} (rows ${d.rows.join(', ')})`)
        .join('; ')}`
    );
  }
  const index = await loadAccountIndex(fyo);
  const existing = new Map<string, string | null>();
  for (const [code, infos] of index.byCode) {
    const parent = infos[0].parentAccount;
    existing.set(code, parent ? index.all.get(parent)?.code ?? null : null);
  }
  return {
    parsed,
    hierarchy: inferHierarchy(parsed.rows, existing),
    index,
    existing,
  };
}

const fileReport = (tb: LoadedTb) => ({
  rows: tb.parsed.rows.length,
  rollupProblems: tb.hierarchy.rollupProblems,
});

/* ------------------------------------------------------------------ */
/* import_chart_from_trial_balance                                     */
/* ------------------------------------------------------------------ */

const chartInput = s.object({
  ...writeFields,
  content: contentField,
  delimiter: delimiterField,
  decimalSeparator: decimalSeparatorInput,
  include: s.optional(
    s.enum(
      ['used', 'all'] as const,
      '"used" (default): only codes with a figure in any column, and the parents they need. "all": every code in the file.'
    )
  ),
  currencies: s.optional(
    s.array(
      s.object({
        code: s.string({
          min: 1,
          max: 40,
          description: 'Account code in the file, e.g. 1122-01.',
        }),
        currency: s.string({
          min: 3,
          max: 3,
          description: 'Currency code, e.g. USD.',
        }),
      }),
      {
        max: 200,
        description:
          "Currency of foreign-currency sub-accounts. Others take their parent's currency (none: the company currency).",
      }
    )
  ),
  dryRun: s.optional(
    s.boolean('Check everything, create nothing (default false).')
  ),
});

export const importChartFromTrialBalanceTool: WriteTool = {
  name: 'import_chart_from_trial_balance',
  kind: 'write',
  description:
    "Create the sub-accounts a trial balance (CĐSPS layout) uses that the company does not have yet, each under its parent in the chart: `X-NN` under X, otherwise under the longest code that prefixes it, checked against the file's parent totals (a code that only adds up under a shorter prefix goes there; listed in `moved`). Names come from the file. Existing accounts are never changed, except that a leaf parent with no ledger rows becomes a group when it gets its first sub-account (listed in `parentsMadeGroups`); what named that parent (settings such as write-off and round-off, item, party, payment method, tax row, loyalty, fixed asset and allocation accounts) then names the new sub-account, listed in `repointed` (moved; kept: a tax template posted invoices use; drafts: not touched, refused at submit until changed) with a one-line `summary` each. Codes that cannot be placed are listed in `unplaced`, never guessed. Idempotent: a second run creates nothing. Accounts are not postings, so no approval is needed; use dryRun to review first.",
  input: chartInput,
  async run(ctx, input: InferShape<typeof chartInput.shape>) {
    const { fyo } = ctx;
    const tb = await loadTrialBalance(
      fyo,
      input.content,
      input.delimiter,
      input.decimalSeparator
    );
    const { parsed, hierarchy, existing } = tb;
    const byCode = new Map(parsed.rows.map((r) => [r.code, r]));
    const unplacedCodes = new Set(hierarchy.unplaced.map((u) => u.code));
    const currencies = new Map(
      (input.currencies ?? []).map((c) => [
        c.code.trim(),
        c.currency.trim().toUpperCase(),
      ])
    );
    // Checked up front, dryRun included: one bad entry refuses the call.
    const currencyIssues: FieldIssue[] = [];
    const seen = new Set<string>();
    for (const [i, c] of (input.currencies ?? []).entries()) {
      const code = c.code.trim();
      const currency = c.currency.trim().toUpperCase();
      if (seen.has(code))
        currencyIssues.push({
          field: `currencies[${i}].code`,
          message: `${code} is given twice`,
        });
      seen.add(code);
      if (!byCode.has(code))
        currencyIssues.push({
          field: `currencies[${i}].code`,
          message: `code ${code} is not in the file`,
        });
      if (!(await fyo.db.exists('Currency', currency)))
        currencyIssues.push({
          field: `currencies[${i}].currency`,
          message: `${currency} is not a known currency code`,
        });
    }
    if (currencyIssues.length) throw validationError(currencyIssues);
    // An account that exists keeps its currency: a different one is refused,
    // never changed (core: the currency cannot change once it has rows).
    const base = companyCurrency(fyo);
    const currencyConflicts: {
      code: string;
      account: string;
      currency: string;
      requested: string;
    }[] = [];
    const currencyChecked: string[] = [];
    for (const [code, requested] of currencies) {
      if (!existing.has(code)) continue;
      const account = await getAccountByCode(fyo, code);
      if (!account) continue;
      const currency = account.currency || base;
      if (currency === requested) currencyChecked.push(code);
      else
        currencyConflicts.push({
          code,
          account: account.name,
          currency,
          requested,
        });
    }
    if (currencyConflicts.length) {
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `currencies: ${currencyConflicts
          .map(
            (c) =>
              `account ${c.code} exists in ${c.currency}, not ${c.requested}`
          )
          .join('; ')}. An existing account's currency is not changed.`,
        { field: 'currencies', currencyConflicts }
      );
    }

    // What to create: wanted new codes and their new ancestors in the file.
    const wanted = parsed.rows.filter(
      (r) => !existing.has(r.code) && (input.include === 'all' || isUsed(r))
    );
    const toCreate = new Map<string, TbRow>();
    const blocked: { code: string; message: string }[] = [];
    for (const r of wanted) {
      const chain: TbRow[] = [];
      let code: string | null = r.code;
      let problem: string | null = null;
      while (code && !existing.has(code)) {
        if (unplacedCodes.has(code)) {
          problem =
            code === r.code ? null : `its parent ${code} cannot be placed`;
          break;
        }
        const row = byCode.get(code);
        if (!row) {
          problem = `its parent ${code} is neither in the file nor in the chart`;
          break;
        }
        chain.push(row);
        code = hierarchy.parentOf.get(code) ?? null;
      }
      if (unplacedCodes.has(r.code)) continue; // listed under unplaced
      if (problem) {
        blocked.push({ code: r.code, message: problem });
        continue;
      }
      for (const row of chain) toCreate.set(row.code, row);
    }

    // Parents before children.
    const depth = (code: string): number => {
      let d = 0;
      let p = hierarchy.parentOf.get(code) ?? null;
      while (p && toCreate.has(p) && d < 50) {
        d++;
        p = hierarchy.parentOf.get(p) ?? null;
      }
      return d;
    };
    const order = [...toCreate.values()].sort(
      (a, b) => depth(a.code) - depth(b.code) || a.row - b.row
    );

    const created: {
      code: string;
      account: string;
      parent: string;
      currency: string | null;
    }[] = [];
    const planned: {
      code: string;
      name: string;
      parent: string;
      currency: string | null;
    }[] = [];
    const parentsMadeGroups: string[] = [];
    // lead (core2 r10): what named a parent that became a group names its
    // new sub-account now (createSubAccount's `repointed`).
    const repointed: {
      parent: string;
      account: string;
      moved: { schemaName: string; name: string; fieldname: string }[];
      kept: { schemaName: string; name: string; fieldname: string }[];
      drafts: { schemaName: string; name: string; fieldname: string }[];
      summary: string;
    }[] = [];
    const failed: {
      code: string;
      parent: string;
      error: string;
      message: string;
    }[] = [];
    const failedCodes = new Set<string>();
    for (const row of order) {
      const parent = hierarchy.parentOf.get(row.code)!;
      const name = row.name || row.code;
      const currency = currencies.get(row.code) ?? null;
      if (failedCodes.has(parent)) {
        failedCodes.add(row.code);
        failed.push({
          code: row.code,
          parent,
          error: 'PARENT_FAILED',
          message: `parent ${parent} was not created`,
        });
        continue;
      }
      if (input.dryRun) {
        planned.push({ code: row.code, name, parent, currency });
        continue;
      }
      try {
        const out = await createSubAccount(fyo, {
          parent,
          code: row.code,
          name,
          ...(currency ? { currency } : {}),
        });
        if (out.parentMadeGroup) parentsMadeGroups.push(out.parentAccount);
        const r = out.repointed;
        if (r && (r.moved.length || r.kept.length || r.drafts.length)) {
          const ref = (x: {
            schemaName: string;
            name: string;
            fieldname: string;
          }) => ({
            schemaName: x.schemaName,
            name: x.name,
            fieldname: x.fieldname,
          });
          const label = (x: {
            schemaName: string;
            name: string;
            fieldname: string;
          }) =>
            x.schemaName === x.name
              ? `${x.schemaName}.${x.fieldname}`
              : `${x.schemaName} ${x.name} (${x.fieldname})`;
          const parts = [
            r.moved.length
              ? `${r.moved.map(label).join(', ')} now name ${out.name}`
              : '',
            r.kept.length
              ? `kept on ${out.parentAccount}: ${r.kept
                  .map(label)
                  .join(
                    ', '
                  )} (a tax template posted invoices use is frozen: make a new one)`
              : '',
            r.drafts.length
              ? `drafts still naming ${
                  out.parentAccount
                }, refused at submit until changed: ${r.drafts
                  .map(label)
                  .join(', ')}`
              : '',
          ].filter(Boolean);
          repointed.push({
            parent: out.parentAccount,
            account: out.name,
            moved: r.moved.map(ref),
            kept: r.kept.map(ref),
            drafts: r.drafts.map(ref),
            summary: `${out.parentAccount} became a group: ${parts.join('; ')}`,
          });
        }
        if (out.created) {
          created.push({
            code: row.code,
            account: out.name,
            parent: out.parentAccount,
            currency,
          });
        }
      } catch (err) {
        if (!(err instanceof AccountError)) throw err;
        failedCodes.add(row.code);
        failed.push({
          code: row.code,
          parent,
          error: err.code,
          message: err.message,
        });
      }
    }

    const fileCodes = new Set(parsed.rows.map((r) => r.code));
    return {
      result: {
        dryRun: Boolean(input.dryRun),
        ...fileReport(tb),
        existing: parsed.rows.filter((r) => existing.has(r.code)).length,
        newCodes: parsed.rows.filter((r) => !existing.has(r.code)).length,
        created,
        createdCount: created.length,
        currencyChecked,
        planned: input.dryRun ? planned : undefined,
        parentsMadeGroups,
        repointed,
        skippedUnused: parsed.rows
          .filter(
            (r) =>
              !existing.has(r.code) &&
              !toCreate.has(r.code) &&
              !unplacedCodes.has(r.code) &&
              !isUsed(r)
          )
          .map((r) => r.code),
        unplaced: hierarchy.unplaced.map((u) => ({
          ...u,
          used: isUsed(byCode.get(u.code)!),
        })),
        blocked,
        moved: hierarchy.moved.filter((m) => fileCodes.has(m.code)),
        failed,
      },
      reference: null,
    };
  },
};

/* ------------------------------------------------------------------ */
/* import_opening_balances                                             */
/* ------------------------------------------------------------------ */

const openingInput = s.object({
  ...writeFields,
  content: contentField,
  delimiter: delimiterField,
  decimalSeparator: decimalSeparatorInput,
  date: s.date(
    'Date of the opening entry: the first day of the books in Pacioli (e.g. 2026-01-01 for a trial balance closing 2025-12-31).'
  ),
  balances: s.optional(
    s.enum(
      ['closing', 'opening'] as const,
      'Which columns to take (default "closing").'
    )
  ),
  foreignBalances: s.optional(
    s.array(
      s.object({
        code: s.string({
          max: 40,
          description: 'Code of a foreign-currency account, e.g. "1122-01".',
        }),
        currency: s.string({
          min: 3,
          max: 3,
          description: "The account's currency, e.g. USD.",
        }),
        foreign: s.money({
          signed: true,
          description:
            'Its balance in that currency at the opening date, on the same side as its balance in the trial balance (positive for a debit balance).',
        }),
      }),
      {
        max: 200,
        description:
          'The foreign-currency balance of each foreign-currency account (the bank statement or the ledger in that currency). The trial balance gives only the company-currency amount; the line posts both, and the core derives the rate (company amount ÷ foreign).',
      }
    )
  ),
  foreignAccountLines: s.optional(
    s.enum(
      ['refuse', 'fxAdjustment'] as const,
      'A balance on a foreign-currency account with no entry in foreignBalances: "refuse" (default) refuses the import and names the accounts; "fxAdjustment" posts it as a company-currency-only line, which leaves the account\'s foreign balance at 0. Only for a replay or test company, never for real books.'
    )
  ),
  dryRun: s.optional(
    s.boolean('Check everything, create nothing (default false).')
  ),
});

export const OPENING_SOURCE = 'opening';

/** The cells of the two columns that the entry is made from. */
const balancesOf =
  (balances: 'opening' | 'closing' = 'closing') =>
  (c: FileCell) =>
    c.column.startsWith(balances === 'opening' ? 'open' : 'close');

export const importOpeningBalancesTool: WriteTool = {
  name: 'import_opening_balances',
  kind: 'write',
  description:
    'Create one DRAFT opening journal entry (entry type "Opening Entry") at `date` from a trial balance (CĐSPS layout): one line per leaf row (a row with no sub-account rows in the file) with a balance, its net balance on its own account (closing columns by default, or opening). Parent rows are not posted; their figures are the sum of their children. Each balance is rounded to the company currency (whole đồng for VND) half away from zero; if the entry then no longer balances, the difference goes on the line with the largest rounding remainder; every changed line is listed in `rounding` with before and after. No new account is used: the whole import is refused if an account is missing (run import_chart_from_trial_balance first) or is a group, or if the balances do not add up to zero. Idempotent: the same file and date again creates nothing; any other opening entry, draft or posted and not cancelled, whatever its date, is refused (CONFLICT, details.reason OPENING_EXISTS with document and documentDate; agent r195): a second would put the balances in twice. Posts nothing: request_batch_approval (or request_approval) for the draft, then submit.',
  input: openingInput,
  askFirst({ fyo }, input: InferShape<typeof openingInput.shape>) {
    if (input.decimalSeparator) return Promise.resolve([]);
    const cells: FileCell[] = [];
    parseTrialBalance(
      parseCsv(input.content, input.delimiter ?? ','),
      undefined,
      (c) => cells.push(c)
    );
    return Promise.resolve(
      twoWayIssues(
        readInTwoWays(cells, companyDecimals(fyo), balancesOf(input.balances))
      )
    );
  },
  async run(ctx, input: InferShape<typeof openingInput.shape>, call) {
    const { fyo } = ctx;
    const cells: FileCell[] = [];
    const tb = await loadTrialBalance(
      fyo,
      input.content,
      input.delimiter,
      input.decimalSeparator,
      (c) => cells.push(c)
    );
    const { parsed, hierarchy, index } = tb;
    const column = input.balances ?? 'closing';
    const decimals = companyDecimals(fyo);

    // Leaf rows with a balance.
    const leaves = parsed.rows.filter((r) => !hierarchy.parents.has(r.code));
    const leafRows = new Set(leaves.map((r) => r.row));
    const lines: { row: TbRow; net: Units; netted: boolean }[] = [];
    for (const r of leaves) {
      const [dr, cr] =
        column === 'closing' ? [r.closeDr, r.closeCr] : [r.openDr, r.openCr];
      const net = dr - cr;
      if (net !== ZERO)
        lines.push({ row: r, net, netted: dr !== ZERO && cr !== ZERO });
      else if (dr !== ZERO) lines.push({ row: r, net, netted: true });
    }
    const unplaced = new Set(hierarchy.unplaced.map((u) => u.code));
    const offChart = lines.filter(
      (l) => unplaced.has(l.row.code) && /^0/.test(l.row.code)
    );
    // Off-balance-sheet accounts (001–007) are memorandum, never posted.
    const posted = lines.filter((l) => !offChart.includes(l) && l.net !== ZERO);
    if (!posted.length) {
      throw fieldError('content', `no leaf account has a ${column} balance`);
    }

    const problems: {
      code: string;
      row: number;
      reason: string;
      message: string;
    }[] = [];
    const accounts: string[] = [];
    for (const l of posted) {
      const res = resolveAccountCode(index, l.row.code);
      if (res.ok) accounts.push(res.account.name);
      else
        problems.push({
          code: l.row.code,
          row: l.row.row,
          reason: res.reason,
          message: res.message,
        });
    }
    if (problems.length) {
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `content: ${
          problems.length
        } account(s) cannot take the opening balance: ${problems
          .slice(0, 10)
          .map((p) => p.message)
          .join('; ')}${problems.length > 10 ? '; …' : ''}`,
        { field: 'content', accounts: problems }
      );
    }

    const total = posted.reduce((sum, l) => sum + l.net, ZERO);
    if (abs(total) > parseUnits('0.001')!) {
      throw fieldError(
        'content',
        `the ${column} balances of the leaf rows do not add up to zero (debit minus credit: ${formatUnits(
          total
        )})`,
        'VALIDATION_ERROR',
        { difference: formatUnits(total) }
      );
    }

    const fx = await foreignLines(fyo, input, posted, accounts);

    const { amounts, changes } = roundBalanced(
      posted.map((l) => l.net),
      decimals
    );
    const jeLines: DraftLine[] = posted
      .map((l, i) => ({
        account: accounts[i],
        amount: amounts[i],
        ...(fx.foreign.has(i)
          ? { foreign: abs(fx.foreign.get(i)!.foreign) }
          : {}),
        ...(fx.adjusted.has(i) ? { fxAdjustment: true } : {}),
      }))
      .filter((l) => l.amount !== ZERO);

    // Source key: the date and the exact balances taken (and the foreign
    // balances, when there are any).
    const foreignKey = posted
      .map((l, i) =>
        fx.foreign.has(i)
          ? [
              l.row.code,
              fx.foreign.get(i)!.currency,
              formatUnits(fx.foreign.get(i)!.foreign),
            ]
          : fx.adjusted.has(i)
          ? [l.row.code, 'fxAdjustment']
          : null
      )
      .filter(Boolean);
    const canonical = JSON.stringify([
      input.date,
      column,
      posted.map((l) => [l.row.code, formatUnits(l.net)]),
      ...(foreignKey.length ? [foreignKey] : []),
    ]);
    const hash = createHash('sha256')
      .update(canonical)
      .digest('hex')
      .slice(0, 32);
    const sourceKey = `${input.date}#${hash}`;

    let name: string | null = null;
    let createdNew = false;
    const record = await findImportRecord(fyo, OPENING_SOURCE, sourceKey);
    if (record && (await fyo.db.exists(record.schemaName, record.name))) {
      name = record.name;
    } else {
      const other = await otherOpening(fyo, sourceKey);
      if (other) {
        throw new AgentToolError(
          'CONFLICT',
          `${liveOpeningWords(other)}. Nothing was imported.`,
          {
            reason: 'OPENING_EXISTS',
            document: other.name,
            documentDate: other.date,
          }
        );
      }
      if (!input.dryRun) {
        name = await createDraftJournalEntry(fyo, {
          date: input.date,
          entryType: 'Opening Entry',
          referenceNumber: null,
          referenceDate: null,
          // Task lr1: the remark in the company's language; en1: and its
          // English copy.
          ...remarkPair(fyo, (language) =>
            language === 'en'
              ? `Opening balances (${column} balances of the trial balance)`
              : REMARK_WORDS.trialBalanceOpening[language](
                  column === 'opening' ? 'opening' : 'closing'
                )
          ),
          lines: jeLines,
        });
        await writeImportRecord(fyo, {
          source: OPENING_SOURCE,
          sourceKey,
          schemaName: JOURNAL_ENTRY,
          name,
          agentId: input.agentId,
          key: call.key,
        });
        createdNew = true;
      }
    }

    let draft = false;
    if (name) {
      const row = (await fyo.db.get(JOURNAL_ENTRY, name, [
        'submitted',
        'cancelled',
      ])) as {
        submitted?: unknown;
        cancelled?: unknown;
      };
      draft = !row.submitted && !row.cancelled;
    }
    const debit = jeLines.reduce(
      (sum, l) => (l.amount > ZERO ? sum + l.amount : sum),
      ZERO
    );

    return {
      result: {
        dryRun: Boolean(input.dryRun),
        balances: column,
        date: input.date,
        decimals,
        ...fileReport(tb),
        leafRows: leaves.length,
        lines: jeLines.length,
        debitTotal: formatUnits(debit),
        amountsRead: amountsRead(
          cells.filter((c) => balancesOf(column)(c) && leafRows.has(c.line)),
          (x) => readAmount(x, input.decimalSeparator)
        ),
        created: createdNew,
        existing: Boolean(name) && !createdNew,
        document: name,
        nettedAccounts: posted.filter((l) => l.netted).map((l) => l.row.code),
        zeroAfterNetting: lines
          .filter((l) => l.net === ZERO)
          .map((l) => l.row.code),
        offBalanceSheet: offChart.map((l) => l.row.code),
        foreignLines: [...fx.foreign.entries()].map(([i, f]) => ({
          code: posted[i].row.code,
          currency: f.currency,
          foreign: formatUnits(f.foreign),
          amount: formatUnits(amounts[i], decimals),
        })),
        fxAdjustmentLines: [...fx.adjusted.entries()].map(([i, currency]) => ({
          code: posted[i].row.code,
          currency,
          amount: formatUnits(amounts[i], decimals),
        })),
        ...(fx.adjusted.size
          ? {
              fxAdjustmentNote:
                'fxAdjustment lines post the company-currency amount only: these accounts keep a foreign balance of 0 and a book rate of nothing. Acceptable for a replay or test company only.',
            }
          : {}),
        rounding: changes.map((c) => ({
          ...c,
          code: posted[c.index].row.code,
          row: posted[c.index].row.row,
        })),
        drafts: name && draft ? [{ schemaName: JOURNAL_ENTRY, name }] : [],
      },
      reference: name ? { schemaName: JOURNAL_ENTRY, name } : null,
    };
  },
};

/**
 * The foreign-currency part of an opening: for each posted line on a
 * foreign-currency account, its foreign balance from `foreignBalances`, or
 * (only with foreignAccountLines "fxAdjustment") an fxAdjustment line.
 * Anything else is refused, naming every account at once.
 */
async function foreignLines(
  fyo: Fyo,
  input: {
    foreignBalances?: { code: string; currency: string; foreign: string }[];
    foreignAccountLines?: 'refuse' | 'fxAdjustment';
  },
  posted: { row: TbRow; net: Units }[],
  accounts: string[]
): Promise<{
  foreign: Map<number, { currency: string; foreign: Units }>;
  adjusted: Map<number, string>;
}> {
  const foreignAccounts = await loadForeignAccounts(fyo);
  const given = new Map<
    string,
    { currency: string; foreign: Units; i: number }
  >();
  const issues: { field: string; message: string }[] = [];
  for (const [i, f] of (input.foreignBalances ?? []).entries()) {
    const code = f.code.trim();
    const amount = parseUnits(f.foreign);
    if (given.has(code))
      issues.push({
        field: `foreignBalances[${i}].code`,
        message: `${code} is given twice`,
      });
    else if (amount === null)
      issues.push({
        field: `foreignBalances[${i}].foreign`,
        message: 'not a number',
      });
    else
      given.set(code, {
        currency: f.currency.trim().toUpperCase(),
        foreign: amount,
        i,
      });
  }

  const foreign = new Map<number, { currency: string; foreign: Units }>();
  const adjusted = new Map<number, string>();
  const missing: { code: string; currency: string }[] = [];
  const used = new Set<string>();
  for (const [i, l] of posted.entries()) {
    const currency = foreignAccounts.get(accounts[i]);
    if (!currency) continue;
    const code = l.row.code;
    const g = given.get(code);
    if (!g) {
      if (input.foreignAccountLines === 'fxAdjustment')
        adjusted.set(i, currency);
      else missing.push({ code, currency });
      continue;
    }
    used.add(code);
    const at = `foreignBalances[${g.i}]`;
    const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
    if (g.currency !== currency) {
      issues.push({
        field: `${at}.currency`,
        message: `account ${code} is in ${currency}, not ${g.currency}`,
      });
    } else if (g.foreign === ZERO) {
      issues.push({
        field: `${at}.foreign`,
        message: `account ${code} has a balance of ${formatUnits(
          l.net
        )} but a ${currency} balance of 0`,
      });
    } else if (g.foreign > ZERO !== l.net > ZERO) {
      issues.push({
        field: `${at}.foreign`,
        message: `account ${code}: the ${currency} balance is on the other side from its balance ${formatUnits(
          l.net
        )} in the trial balance`,
      });
    } else if (roundHalfAwayFromZero(g.foreign, decimals) !== g.foreign) {
      issues.push({
        field: `${at}.foreign`,
        message: `more than ${currency}'s ${decimals} decimals`,
      });
    } else {
      foreign.set(i, { currency, foreign: g.foreign });
    }
  }
  for (const [code, g] of given) {
    if (
      !used.has(code) &&
      !issues.some((x) => x.field.startsWith(`foreignBalances[${g.i}]`))
    )
      issues.push({
        field: `foreignBalances[${g.i}].code`,
        message: `${code} is not a foreign-currency account with a balance in this trial balance`,
      });
  }
  if (missing.length) {
    issues.push({
      field: 'foreignBalances',
      message: `${missing
        .map((m) => `${m.code} (${m.currency})`)
        .join(
          ', '
        )}: a balance on a foreign-currency account needs its foreign balance in foreignBalances`,
    });
  }
  if (issues.length) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      issues.map((x) => `${x.field}: ${x.message}`).join('; '),
      {
        field: issues[0].field,
        issues,
        ...(missing.length ? { accounts: missing } : {}),
      }
    );
  }
  return { foreign, adjusted };
}

/**
 * Another live opening entry than the one this source key made, whatever
 * its date (agent r195). Agent r186: exported, with the import source, for
 * create_draft_opening_from_tt200.
 */
export async function otherOpening(
  fyo: Fyo,
  sourceKey: string,
  source: string = OPENING_SOURCE
): Promise<LiveOpening | null> {
  const records = (await fyo.db.getAllRaw(AGENT_IMPORT_RECORD, {
    fields: ['sourceKey', 'referenceName'],
    filters: { source },
  })) as { sourceKey: string; referenceName: string }[];
  const ours = new Set<string>();
  for (const r of records) {
    if (r.sourceKey === sourceKey) ours.add(r.referenceName);
  }
  return liveOpening(fyo, ours);
}

/**
 * An opening entry's calendar day, from the raw row (a day string) or a
 * loaded document (a Date at local midnight): never toISOString, which
 * gives the day before east of UTC (agent r195; pinned in r196).
 */
export function openingDay(v: unknown): string {
  return calendarDateString(v) ?? String(v).slice(0, 10);
}

export type LiveOpening = { name: string; date: string; submitted: boolean };

/**
 * agent r194/r195 (verifier-2 r126 S3 1, r127 S3-1): an Opening Entry,
 * draft or submitted and not cancelled, other than `except`'s, whatever its
 * date. A second opening, before or after a live one, puts the balances in
 * twice once both are approved; every opening tool refuses it
 * (import_opening_balances, create_draft_opening_from_tt200 and _tt132),
 * naming this one. A cancelled one doesn't count.
 */
export async function liveOpening(
  fyo: Fyo,
  except: ReadonlySet<string> = new Set()
): Promise<LiveOpening | null> {
  const entries = (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
    fields: ['name', 'date', 'cancelled', 'submitted'],
    filters: { entryType: 'Opening Entry' },
    orderBy: 'date',
    order: 'asc',
  })) as {
    name: string;
    date: string | Date;
    cancelled: unknown;
    submitted: unknown;
  }[];
  for (const e of entries)
    if (!e.cancelled && !except.has(e.name))
      return {
        name: e.name,
        date: openingDay(e.date),
        submitted: !!e.submitted,
      };
  return null;
}

/** The words every opening tool's refusal uses for the live one. */
export function liveOpeningWords(o: LiveOpening) {
  return `an opening entry already exists: ${o.name}, dated ${o.date} (${
    o.submitted ? 'posted' : 'a draft'
  }); a second, before or after it, would put the balances in twice once both are approved. Cancel or delete it first`;
}
