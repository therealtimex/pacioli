/**
 * Bank statements (Spike 03 / WP2.4): agent tools over core-dev's bank model
 * (models/bank/bankStatement.ts, WP1.5).
 *
 * - import_bank_statement: CSV text plus a column mapping, or a bank's own
 *   export with `layout` (Spike 04 / WP2.6: `vcb`, imports/bankLayouts.ts),
 *   which finds the columns and the balances itself. Lines are keyed by
 *   a hash of (account, date, amount, description, reference, occurrence), so
 *   importing the same lines again creates nothing (they come back as
 *   duplicates), whatever the idempotency key.
 * - list_unreconciled_bank_lines, suggest_matches: reads.
 * - reconcile_bank_line: ties a line to a posted Payment or JournalEntry on
 *   the same bank account, for the same signed amount, within the core's
 *   match window. Not a posting, and nothing is written to the document
 *   (lead decision 1): the line is the record, `clearedOn` its date.
 * - unreconcile_bank_line: undoes it (audited); needed before cancelling a
 *   document a line clears.
 * - create_draft_from_bank_line: a DRAFT Payment (on account, no invoice) or
 *   JournalEntry for a line nothing matches. It posts only through
 *   request_approval and submit_document, like any draft; then
 *   reconcile_bank_line ties the line to it.
 *
 * Foreign-currency accounts (Spike 05 / WP2.3, core WP1.1): a USD or EUR
 * statement is imported in the account's currency. Its lines carry
 * `currency` and `foreignAmount` (amount 0: the VND value is fixed when the
 * line is booked), matching compares the foreign amount, a draft from a
 * foreign line is a journal entry at the rate the caller gives, and the
 * reconciliation is in the account's currency with the VND ledger beside it.
 *
 * Every write takes agentId and reason; reconcile_bank_line stores them on the
 * line (reconciledBy, reconcileReason) as the core requires.
 */
import { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import {
  BankError,
  BankLine,
  MatchCandidate,
  createDraftFromBankLine,
  getBankLine,
  getBankReconciliation,
  importBankLines,
  newBankLineNames,
  listUnreconciledBankLines,
  reconcileBankLine,
  suggestMatches,
  unreconcileBankLine,
  MATCH_WINDOW_DAYS,
} from 'models/bank/bankStatement';
import {
  BankCsvMapping,
  ParsedBankLine,
  parseAmount,
  parseBankCsv,
  parseCsv,
} from 'models/bank/csv';
import { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import {
  ownerMoneyDraftWarnings,
  ownerMoneyQuestion,
} from '../householdOwnerMoney';
import { linkLineDraft } from '../asking/questions';
import { AccountRefReason, resolveAccountRef } from '../imports/accounts';
import {
  BANK_LAYOUTS,
  NormalizedStatement,
  normalizeStatement,
} from '../imports/bankLayouts';
import {
  FileCell,
  amountsRead,
  readInTwoWays,
  twoWayIssues,
} from '../imports/fileAmounts';
import {
  APP_DATE_FORMATS,
  AppLine,
  AppStatement,
  PAYMENT_APP_LAYOUTS,
  PaymentAppLayout,
  EVENTBRITE_FEE_TAX,
  parsePaymentApp,
  zelleCounterparty,
} from '../imports/paymentApps';
import {
  AgentToolError,
  BANK_CODES,
  FieldIssue,
  bankToolError,
  fieldError,
  validationError,
} from '../errors';
import {
  JOURNAL_ENTRY,
  PAYMENT,
  assertCompanyCurrency,
  companyCurrency,
  conflict,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import { dateToISO, moneyToString } from '../money';
import { owedToEmployee, show } from '../claims/claims';
import { parseUnits, Units, ZERO } from '../decimal';
import {
  noteAmountIssue,
  noteForeign,
  noteNotPosted,
  noteNothingLeft,
  noteOwes,
  noteWord,
} from '../noteRefusals';
import { notesToRefund, refundChecks, refundWarnings } from '../refunds';
import { isForeignCurrencyDoc } from 'models/baseModels/Invoice/foreignInvoice';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { documentRate, vndRateInput } from '../vndRate';
import { partyNamed } from '../partyNamed';
import { removedBankLines } from '../removedBankLines';
import { draftResult } from './payments';

const BANK_STATEMENT = 'BankStatement';
const BANK_LINE = 'BankStatementLine';

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

/**
 * Core BankErrors and CSV errors (a ValidationError from models/bank/csv.ts,
 * an input error on `content` or `mapping`) in the agent error contract.
 * `target` names the reconcile input (payment / journalEntry) for errors about
 * the document.
 */
async function bankCall<T>(
  run: () => Promise<T>,
  target?: 'payment' | 'journalEntry'
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof BankError) {
      const field = BANK_CODES[error.code]?.field;
      throw bankToolError(
        error,
        target && field === 'payment' ? target : undefined
      );
    }

    if (error instanceof ValidationError && /^CSV/.test(error.message)) {
      const field = /^CSV mapping/.test(error.message) ? 'mapping' : 'content';
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `${field}: ${error.message}`,
        {
          field,
          issues: [{ field, message: error.message }],
        }
      );
    }

    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Serialization                                                       */
/* ------------------------------------------------------------------ */

/**
 * A line as the tools return it. `currency` is the account's (the company's
 * on a company-currency line); `foreignAmount` is set on a foreign line only,
 * whose `amount` is 0.
 */
export function serializeLine(fyo: Fyo, line: BankLine) {
  const signed = line.currency
    ? line.foreignAmount ?? fyo.pesa(0)
    : line.amount;
  return {
    name: line.name,
    statement: line.statement,
    account: line.account,
    date: line.date,
    currency: line.currency ?? companyCurrency(fyo),
    amount: moneyToString(line.amount),
    foreignAmount: line.currency ? moneyToString(signed) : null,
    direction: signed.isNegative() ? 'out' : 'in',
    description: line.description,
    reference: line.reference || null,
    status: line.status,
    payment: line.payment,
    journalEntry: line.journalEntry,
    // #92: payment-app lines (PayPal, Venmo, Eventbrite) only.
    ...(line.kind
      ? {
          kind: line.kind,
          externalId: line.externalId,
          counterAccount: line.counterAccount,
          counterparty: line.counterparty,
          layout: line.layout,
        }
      : {}),
  };
}

/* ------------------------------------------------------------------ */
/* import_bank_statement                                               */
/* ------------------------------------------------------------------ */

/** Issue 497: lines that were taken out, and that this file brings back. */
async function broughtBack(fyo: Fyo, names: () => Promise<string[]>) {
  const lines = await removedBankLines(fyo, await names());
  return lines.length ? { broughtBack: lines } : {};
}

const DATE_FORMATS = [
  'YYYY-MM-DD',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'DD.MM.YYYY',
] as const;

const mappingSpec = s.object(
  {
    date: s.column('Column with the line date.'),
    amount: s.optional(
      s.column(
        'One signed amount column: + money in, - money out. Give this, or moneyIn and/or moneyOut.'
      )
    ),
    moneyIn: s.optional(
      s.column(
        'Unsigned money-in column (used when there is no signed amount column).'
      )
    ),
    moneyOut: s.optional(
      s.column(
        'Unsigned money-out column (used when there is no signed amount column).'
      )
    ),
    description: s.optional(s.column('Description / narrative column.')),
    reference: s.optional(
      s.column(
        'Bank reference column (matched against payment referenceId / journal entry referenceNumber).'
      )
    ),
    dateFormat: s.optional(s.enum(DATE_FORMATS, 'Default YYYY-MM-DD.')),
    decimalSeparator: s.optional(
      s.enum(
        ['.', ','] as const,
        'Leave it out unless you know how this file writes its numbers: given, it is taken as the answer and nothing is asked. Left out, it is ".", and the import asks when the file can be read in two ways (500.000). The other sign, a space or an apostrophe is read only between groups of three digits before the decimal sign.'
      )
    ),
    delimiter: s.optional(
      s.enum([',', ';', '\t', '|'] as const, 'Field delimiter. Default ",".')
    ),
    hasHeader: s.optional(
      s.boolean(
        'Whether the first row is a header. Default true. Without a header, columns are 0-based indexes.'
      )
    ),
    invertSign: s.optional(
      s.boolean(
        'Negate the signed amount column (for banks that show withdrawals as positive). Default false.'
      )
    ),
  },
  'Which CSV column holds what. A column is a header name (case-insensitive) or a 0-based index.'
);

const importInput = s.object({
  ...writeFields,
  account: s.string({
    max: 200,
    description:
      'The Bank or Cash ledger account the statement is for: its name (see get_company_context.accounts) or its TT133 code, e.g. "1121-01".',
  }),
  content: s.string({
    compose: false,
    max: 900_000,
    description:
      'The statement as CSV text (RFC 4180: quoted fields, "" inside quotes, CRLF or LF).',
  }),
  mapping: s.optional(mappingSpec),
  layout: s.optional(
    s.enum(
      [...BANK_LAYOUTS, ...PAYMENT_APP_LAYOUTS] as const,
      '"vcb": a Vietcombank account statement (sao kê) as exported, converted with `yarn xlsx:csv` if it is .xlsx or .xls (the DigiBiz export, Excel 97–2003: read as is, the same lines as when saved as .xlsx). The header, balances and currency are found in the file; give no mapping. "paypal" (PayPal Activity Download CSV), "venmo" (Venmo statement CSV, business or personal) and "eventbrite" (Eventbrite payout export): `account` is the app\'s own Bank-type account (e.g. "PayPal"); each row becomes lines that sum to its net: a Gross line (to income or the party), a Fee line per fee (drafts to feeAccount), a Transfer line per payout or bank transfer (drafts to transferAccount and matches the bank statement\'s own line). Pending, held, denied and memo rows are not imported (counted in rows.skipped); a row already imported (its transaction id on this account) is skipped (rows.duplicateRows).'
    )
  ),
  feeAccount: s.optional(
    s.string({
      max: 200,
      description:
        'paypal/venmo/eventbrite: the expense account fee lines draft to (name or code). Default: the one used at the last import with the same layout. Required when the file has fees and there is no default.',
    })
  ),
  feeTaxAccount: s.optional(
    s.string({
      max: 200,
      description:
        "eventbrite: the account for Eventbrite's tax on its fees (its own Fee line). Default: feeAccount.",
    })
  ),
  transferAccount: s.optional(
    s.string({
      max: 200,
      description:
        'paypal/venmo/eventbrite: the Bank account payouts go to (name or code). Transfer lines then draft a journal entry to it without `account`. Optional.',
    })
  ),
  dateFormat: s.optional(
    s.enum(
      APP_DATE_FORMATS,
      'paypal/venmo/eventbrite: how slashed dates in the export read. Default MM/DD/YYYY (US exports); ISO dates are always read.'
    )
  ),
  currency: s.optional(
    s.string({
      max: 3,
      description:
        "The statement's currency (ISO code, e.g. \"USD\"), if known; refused unless it is the account's (bankCode BANK_CURRENCY_MISMATCH). A vcb statement states its own currency. Amounts and balances are always read in the account's currency.",
    })
  ),
  dryRun: s.optional(
    s.boolean(
      'Read and check the statement, import nothing; returns the lines read and, with a mapping, its amounts as they were read (amountsRead) (default false).'
    )
  ),
  source: s.optional(
    s.string({
      max: 200,
      description:
        'Where the file came from, e.g. the file name. Stored on the statement.',
    })
  ),
  openingBalance: s.optional(
    s.money({
      signed: true,
      description:
        "Statement opening balance in the account's currency, decimal string, may be negative.",
    })
  ),
  closingBalance: s.optional(
    s.money({
      signed: true,
      description:
        "Statement closing balance in the account's currency, decimal string, may be negative. Stored on the statement for the reconciliation check.",
    })
  ),
});

type ImportArgs = InferShape<typeof importInput.shape>;

function mappingOf(args: ImportArgs): BankCsvMapping {
  const m = args.mapping;
  if (!m) throw fieldError('mapping', 'give a mapping, or a layout');
  const issues: FieldIssue[] = [];
  if (
    m.amount === undefined &&
    m.moneyIn === undefined &&
    m.moneyOut === undefined
  ) {
    issues.push({
      field: 'mapping.amount',
      message: 'give an amount column, or moneyIn and/or moneyOut columns',
    });
  }
  if (
    m.amount !== undefined &&
    (m.moneyIn !== undefined || m.moneyOut !== undefined)
  ) {
    issues.push({
      field: 'mapping.amount',
      message: 'give either amount, or moneyIn/moneyOut, not both',
    });
  }
  if (m.hasHeader === false) {
    for (const key of [
      'date',
      'amount',
      'moneyIn',
      'moneyOut',
      'description',
      'reference',
    ] as const) {
      if (typeof m[key] === 'string') {
        issues.push({
          field: `mapping.${key}`,
          message: 'without a header row, columns must be 0-based indexes',
        });
      }
    }
  }
  if (m.invertSign && m.amount === undefined) {
    issues.push({
      field: 'mapping.invertSign',
      message: 'applies only to a signed amount column',
    });
  }
  if (issues.length) throw validationError(issues);

  return {
    date: m.date,
    amount: m.amount,
    moneyIn: m.moneyIn,
    moneyOut: m.moneyOut,
    description: m.description,
    reference: m.reference,
    dateFormat: m.dateFormat,
    decimalSeparator: m.decimalSeparator,
    delimiter: m.delimiter,
    hasHeader: m.hasHeader,
    invertSign: m.invertSign,
  };
}

export const importBankStatement: WriteTool = {
  name: 'import_bank_statement',
  kind: 'write',
  description:
    'Import a bank statement from CSV text into a Bank or Cash account, with a column mapping (date; a signed amount column or moneyIn/moneyOut; optional description and reference). Every row is checked first; if any row is invalid nothing is imported and the error lists the bad rows. Each line is identified by its account, date, amount, description, reference and how many identical lines precede it in the file, so importing the same lines again creates nothing: they are returned as duplicates (a new statement is created only for new lines). `broughtBack`, in a dry run and in the result, names lines that were taken out before (remove_bank_line), with who and why: in the dry run ask the Human about those whose `reason` names them as wrong, before you import; in the result, tell the Human, and take them out again only if they say that the lines are wrong. The same lines with other balances are refused (CONFLICT, bankCode BANK_STATEMENT_CONFLICT). A statement for a foreign-currency account (e.g. a USD 1122-xx) is read in that currency: its lines keep `currency` and `foreignAmount` (their `amount` is 0; the VND value is fixed when each line is booked, at the rate on the bank advice) and its balances are in that currency. Posts nothing to the ledger. Then: list_unreconciled_bank_lines, suggest_matches, reconcile_bank_line.',
  input: importInput,
  /** Issue 471. The ready layouts know how their bank writes. */
  async askFirst({ fyo }, args: ImportArgs) {
    if (args.layout || !args.mapping || args.mapping.decimalSeparator)
      return [];
    const cells: FileCell[] = [];
    let decimals = 2;
    try {
      const { currency } = await bankAccountOf(fyo, args.account);
      decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
      parseBankCsv(args.content, mappingOf(args), undefined, (c) =>
        cells.push(c)
      );
    } catch {
      // `run` says what is wrong; what was read before it is still asked.
      if (!cells.length) return [];
    }
    return twoWayIssues(
      readInTwoWays(cells, decimals),
      'mapping.decimalSeparator'
    );
  },
  async run(ctx, args: ImportArgs) {
    const { fyo } = ctx;
    let content = args.content;
    let mapping: BankCsvMapping;
    let layout: NormalizedStatement | null = null;
    let openingBalance = args.openingBalance;
    let closingBalance = args.closingBalance;
    const { name: account, currency: accountCurrency } = await bankAccountOf(
      fyo,
      args.account
    );
    const appOnly = (
      ['feeAccount', 'feeTaxAccount', 'transferAccount', 'dateFormat'] as const
    ).filter((f) => args[f] !== undefined);
    const isApp = (PAYMENT_APP_LAYOUTS as readonly string[]).includes(
      args.layout ?? ''
    );
    if (appOnly.length && !isApp) {
      throw validationError(
        appOnly.map((field) => ({
          field,
          message: 'applies only to layout paypal, venmo or eventbrite',
        }))
      );
    }
    if (isApp) {
      if (args.mapping)
        throw fieldError('mapping', 'give a mapping or a layout, not both');
      return await importPaymentApp(
        fyo,
        args,
        args.layout as PaymentAppLayout,
        account,
        accountCurrency
      );
    }
    if (args.layout) {
      if (args.mapping)
        throw fieldError('mapping', 'give a mapping or a layout, not both');
      const normalized = normalizeStatement(
        args.layout as typeof BANK_LAYOUTS[number],
        parseCsv(args.content),
        (currency) =>
          getCurrencyMinorUnit(currency ?? accountCurrency)?.decimals ?? 2
      );
      if ('error' in normalized) throw fieldError('content', normalized.error);
      layout = normalized;
      if (
        args.currency &&
        normalized.currency &&
        args.currency.toUpperCase() !== normalized.currency
      ) {
        throw fieldError(
          'currency',
          `the statement says it is in ${normalized.currency}, not ${args.currency}`,
          'VALIDATION_ERROR',
          { bankCode: 'BANK_CURRENCY_MISMATCH' }
        );
      }
      content = normalized.content;
      mapping = normalized.mapping;
      openingBalance ??= normalized.openingBalance ?? undefined;
      closingBalance ??= normalized.closingBalance ?? undefined;
    } else {
      mapping = mappingOf(args);
    }
    // Checked here too, so dryRun refuses what the import would.
    const statementCurrency =
      args.currency?.toUpperCase() ?? layout?.currency ?? undefined;
    if (statementCurrency && statementCurrency !== accountCurrency) {
      throw fieldError(
        args.currency ? 'currency' : 'account',
        `the statement is in ${statementCurrency}; account ${account} is in ${accountCurrency}`,
        'VALIDATION_ERROR',
        { bankCode: 'BANK_CURRENCY_MISMATCH', currency: statementCurrency }
      );
    }
    const layoutInfo = layout && {
      layout: args.layout,
      headerRow: layout.headerRow,
      columns: layout.columns,
      skippedRows: layout.skippedRows,
      currency: layout.currency,
      accountNumber: layout.accountNumber,
      openingBalance: layout.openingBalance,
      closingBalance: layout.closingBalance,
    };

    const cells: FileCell[] = [];
    const lines = await bankCall(() =>
      Promise.resolve(
        parseBankCsv(content, mapping, layout?.sourceLines, (c) =>
          cells.push(c)
        )
      )
    );
    // Issue 471. A ready layout's cells are rewritten before they come here.
    const read = layout
      ? {}
      : {
          amountsRead: amountsRead(cells, (x) =>
            parseAmount(x, mapping.decimalSeparator)
          ),
        };
    if (args.dryRun) {
      return {
        result: {
          dryRun: true,
          account,
          currency: accountCurrency,
          ...layoutInfo,
          ...(await broughtBack(fyo, () =>
            newBankLineNames(fyo, account, lines)
          )),
          linesInFile: lines.length,
          lines,
          ...read,
        },
        reference: null,
      };
    }
    const back = await broughtBack(fyo, () =>
      newBankLineNames(fyo, account, lines)
    );
    const result = await bankCall(() =>
      importBankLines(fyo, {
        account,
        lines,
        source: args.source,
        currency: statementCurrency,
        openingBalance,
        closingBalance,
      })
    );

    return {
      result: {
        statement: result.statement,
        account,
        currency: accountCurrency,
        linesInFile: result.lines,
        created: result.created.length,
        duplicates: result.duplicates.length,
        ...back,
        createdLines: result.created,
        duplicateLines: result.duplicates,
        ...layoutInfo,
        ...read,
        postedToLedger: false,
      },
      reference: result.statement
        ? { schemaName: BANK_STATEMENT, name: result.statement }
        : null,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Payment apps (#92): paypal, venmo, eventbrite                        */
/* ------------------------------------------------------------------ */

/** A leaf account given by name or code, or a refusal on `field`. */
async function leafAccount(fyo: Fyo, field: string, value: string) {
  const res = await resolveAccountRef(fyo, value);
  if (!res.ok) {
    throw fieldError(field, res.message, 'VALIDATION_ERROR', {
      bankCode: accountRefCode(res.reason),
    });
  }
  return res.name;
}

/**
 * The fee account used at the last import with this layout (any app
 * account): the default the tool remembers. Read from the fee lines
 * themselves, so there is no separate store.
 */
async function rememberedFeeAccount(
  fyo: Fyo,
  layout: PaymentAppLayout
): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(BANK_LINE, {
    fields: ['counterAccount', 'description'],
    filters: { layout, kind: 'Fee', counterAccount: ['!=', ''] },
    orderBy: 'created',
    order: 'desc',
    limit: 50,
  })) as { counterAccount?: string; description?: string }[];
  const row = rows.find(
    (r) => !(r.description ?? '').startsWith(EVENTBRITE_FEE_TAX)
  );
  return row?.counterAccount ?? null;
}

/**
 * #92 N1: an overlapping re-export. The statement holds only the rows not
 * imported before, so its balances are the ones around those rows (from
 * PayPal's running Balance), not the whole file's. When the new rows are
 * not one unbroken run of the file, or the file has no per-row balances
 * (Venmo, Eventbrite), no balances are taken and the note says why.
 */
function freshBalances(
  parsed: AppStatement,
  fresh: AppLine[],
  duplicateRows: number[]
): Pick<AppStatement, 'openingBalance' | 'closingBalance' | 'balanceNote'> {
  const whole = {
    openingBalance: parsed.openingBalance,
    closingBalance: parsed.closingBalance,
    balanceNote: parsed.balanceNote,
  };
  if (!duplicateRows.length || !fresh.length || whole.openingBalance === null) {
    return whole;
  }
  const rows = new Set(fresh.map((l) => l.row));
  const chain = parsed.rowBalances ?? [];
  const at = chain.flatMap((r, i) => (rows.has(r.row) ? [i] : []));
  const first = at[0];
  const last = at[at.length - 1];
  if (at.length === rows.size && at.length && last - first + 1 === at.length) {
    return {
      openingBalance: chain[first].before,
      closingBalance: chain[last].after,
      balanceNote: null,
    };
  }
  return {
    openingBalance: null,
    closingBalance: null,
    balanceNote: `rows ${duplicateRows.join(
      ', '
    )} were imported before, and the file's balances (${
      whole.openingBalance
    } to ${
      whole.closingBalance ?? '?'
    }) are not this statement's, which holds only the new rows; give openingBalance and closingBalance`,
  };
}

/** Transaction ids already imported on the account. */
async function importedIds(fyo: Fyo, account: string, ids: string[]) {
  const seen = new Set<string>();
  for (let i = 0; i < ids.length; i += 500) {
    const rows = (await fyo.db.getAllRaw(BANK_LINE, {
      fields: ['externalId'],
      filters: { account, externalId: ['in', ids.slice(i, i + 500)] },
    })) as { externalId: string }[];
    rows.forEach((r) => seen.add(r.externalId));
  }
  return seen;
}

async function importPaymentApp(
  fyo: Fyo,
  args: ImportArgs,
  layout: PaymentAppLayout,
  account: string,
  accountCurrency: string
) {
  if (args.currency && args.currency.toUpperCase() !== accountCurrency) {
    throw fieldError(
      'currency',
      `account ${account} is in ${accountCurrency}, not ${args.currency}`,
      'VALIDATION_ERROR',
      { bankCode: 'BANK_CURRENCY_MISMATCH', currency: args.currency }
    );
  }
  const decimals = getCurrencyMinorUnit(accountCurrency)?.decimals ?? 2;
  const parsed = parsePaymentApp(layout, parseCsv(args.content), {
    currency: accountCurrency,
    decimals,
    dateFormat: args.dateFormat,
  });
  if ('error' in parsed) {
    throw fieldError('content', parsed.error, 'VALIDATION_ERROR', {
      ...(parsed.bankCode ? { bankCode: parsed.bankCode } : {}),
      ...(parsed.rows ? { rows: parsed.rows } : {}),
      ...(parsed.currencies ? { currencies: parsed.currencies } : {}),
    });
  }

  // Re-import: a row whose transaction id is on this account already.
  const seen = await importedIds(fyo, account, [...parsed.rowsById.keys()]);
  const duplicateRows = [...seen]
    .flatMap((id) => parsed.rowsById.get(id) ?? [])
    .sort((a, b) => a - b);
  const fresh = parsed.lines.filter((l) => !seen.has(l.externalId));
  const { openingBalance, closingBalance, balanceNote } = freshBalances(
    parsed,
    fresh,
    duplicateRows
  );

  // Fee and transfer accounts.
  const freshFees = fresh.some((l) => l.kind === 'Fee');
  let feeAccount: string | null = null;
  let feeAccountSource: 'given' | 'remembered' | null = null;
  if (args.feeAccount) {
    feeAccount = await leafAccount(fyo, 'feeAccount', args.feeAccount);
    feeAccountSource = 'given';
  } else if (parsed.hasFees) {
    feeAccount = await rememberedFeeAccount(fyo, layout);
    feeAccountSource = feeAccount ? 'remembered' : null;
  }
  if (freshFees && !feeAccount) {
    throw fieldError(
      'feeAccount',
      `the ${layout} file has fees and there is no fee account: give feeAccount (the expense account fees go to, e.g. "Bank Fees"); later ${layout} imports remember it. Nothing was imported.`
    );
  }
  const feeTaxAccount = args.feeTaxAccount
    ? await leafAccount(fyo, 'feeTaxAccount', args.feeTaxAccount)
    : feeAccount;
  let transferAccount: string | null = null;
  if (args.transferAccount) {
    const bank = await bankAccountOf(fyo, args.transferAccount).catch(
      (error: unknown) => {
        if (error instanceof AgentToolError) {
          throw fieldError(
            'transferAccount',
            error.message.replace(/^account: /, ''),
            'VALIDATION_ERROR',
            { bankCode: error.details?.bankCode }
          );
        }
        throw error;
      }
    );
    if (bank.name === account) {
      throw fieldError(
        'transferAccount',
        `the bank account payouts go to cannot be ${account} itself`
      );
    }
    transferAccount = bank.name;
  }

  const lines: ParsedBankLine[] = fresh.map((l) => ({
    row: l.row,
    date: l.date,
    amount: l.amount,
    description: l.description,
    reference: l.externalId.replace(/^payout:/, ''),
    extra: {
      kind: l.kind,
      externalId: l.externalId,
      counterAccount:
        l.kind === 'Fee'
          ? l.feeRole === 'feeTax'
            ? feeTaxAccount
            : feeAccount
          : l.kind === 'Transfer'
          ? transferAccount
          : null,
      counterparty: l.counterparty || null,
      layout,
    },
  }));

  const rows = {
    inFile: parsed.rowsImported + Object.values(parsed.skipped).flat().length,
    imported: new Set(fresh.map((l) => l.row)).size,
    duplicateRows,
    skipped: parsed.skipped,
  };
  const info = {
    layout,
    headerRow: parsed.headerRow,
    columns: parsed.columns,
    rows,
    totals: parsed.totals,
    feeAccount,
    feeAccountSource,
    feeTaxAccount: parsed.hasFeeTax ? feeTaxAccount : null,
    transferAccount,
    converted: parsed.converted,
    openingBalance,
    closingBalance,
    balanceNote,
    ...(layout === 'eventbrite' ? { reserveHeld: parsed.reserveHeld } : {}),
  };

  if (args.dryRun) {
    return {
      result: {
        dryRun: true,
        account,
        currency: accountCurrency,
        ...info,
        linesInFile: parsed.lines.length,
        lines: lines.map((l) => ({
          row: l.row,
          date: l.date,
          kind: l.extra!.kind,
          amount: l.amount,
          description: l.description,
          reference: l.reference,
          counterAccount: l.extra!.counterAccount,
          counterparty: l.extra!.counterparty,
          duplicate: false,
        })),
      },
      reference: null,
    };
  }

  if (!lines.length) {
    return {
      result: {
        statement: null,
        account,
        currency: accountCurrency,
        linesInFile: parsed.lines.length,
        created: 0,
        duplicates: parsed.lines.length,
        createdLines: [],
        duplicateLines: [],
        ...info,
        postedToLedger: false,
      },
      reference: null,
    };
  }

  const back = await broughtBack(fyo, () =>
    newBankLineNames(fyo, account, lines)
  );
  const result = await bankCall(() =>
    importBankLines(fyo, {
      account,
      lines,
      source: args.source,
      currency: accountCurrency,
      openingBalance: args.openingBalance ?? openingBalance ?? undefined,
      closingBalance: args.closingBalance ?? closingBalance ?? undefined,
    })
  );
  const kinds = new Map<string, string>();
  for (const name of result.created) {
    const line = await getBankLine(fyo, name);
    kinds.set(name, line.kind ?? '');
  }
  return {
    result: {
      statement: result.statement,
      account,
      currency: accountCurrency,
      linesInFile: parsed.lines.length,
      created: result.created.length,
      duplicates:
        result.duplicates.length + (parsed.lines.length - lines.length),
      createdLines: result.created.map((name) => ({
        name,
        kind: kinds.get(name),
      })),
      duplicateLines: result.duplicates,
      ...info,
      ...back,
      postedToLedger: false,
    },
    reference: result.statement
      ? { schemaName: BANK_STATEMENT, name: result.statement }
      : null,
  };
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

const listInput = s.object({
  account: s.optional(
    s.string({
      max: 200,
      description:
        'Bank or Cash account: its name or its TT133 code, e.g. "1121-01". An account that does not exist or is not Bank or Cash is refused (bankCode BANK_ACCOUNT_NOT_FOUND / BANK_ACCOUNT_INVALID), never an empty list.',
    })
  ),
  statement: s.optional(
    s.string({
      max: 200,
      description:
        'Statement name from import_bank_statement, e.g. "BST-…". An unknown statement is NOT_FOUND; with `account`, it must be that account\'s (else VALIDATION_ERROR on statement).',
    })
  ),
  limit: s.optional(s.int({ min: 1, max: 5000, description: 'Default 500.' })),
});

export const listUnreconciledBankLinesTool: ReadTool = {
  name: 'list_unreconciled_bank_lines',
  kind: 'read',
  description:
    "Bank statement lines not reconciled yet, oldest first: status Unreconciled (nothing tied to it) or Drafted (a draft Payment/JournalEntry was made from it with create_draft_from_bank_line; post that draft, then reconcile the line to it). Amounts are signed: + money in, - money out. Each line gives its `currency`; a line on a foreign-currency account gives its amount in `foreignAmount` (`amount` is 0). `netAmount` sums the company-currency lines; `netByCurrency` sums every currency's lines in that currency.",
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const filters: { account?: string; statement?: string } = {};
    // Resolved and checked: a code or a typo gives a refusal, never an
    // empty list that looks like "all reconciled".
    if (input.account) {
      filters.account = (
        await bankAccountOf(ctx.fyo, input.account, { allowDisabled: true })
      ).name;
    }
    if (input.statement) {
      const statement = await loadRaw(ctx.fyo, BANK_STATEMENT, input.statement);
      if (!statement) {
        throw new AgentToolError(
          'NOT_FOUND',
          `statement: ${BANK_STATEMENT} "${input.statement}" does not exist`,
          { field: 'statement' }
        );
      }
      // Both given and they disagree: refused, not an empty list.
      if (filters.account && statement.account !== filters.account) {
        throw fieldError(
          'statement',
          `statement ${input.statement} is for account "${String(
            statement.account
          )}", not "${
            filters.account
          }"; give one of them, or both for the same account`,
          'VALIDATION_ERROR',
          { account: filters.account, statementAccount: statement.account }
        );
      }
      filters.statement = input.statement;
    }
    const lines = await listUnreconciledBankLines(ctx.fyo, filters);
    const limit = input.limit ?? 500;
    const total = lines.reduce((sum, l) => sum.add(l.amount), ctx.fyo.pesa(0));
    const byCurrency = new Map<string, Money>();
    for (const l of lines) {
      const cur = l.currency ?? companyCurrency(ctx.fyo);
      const value = l.currency ? l.foreignAmount ?? ctx.fyo.pesa(0) : l.amount;
      byCurrency.set(cur, (byCurrency.get(cur) ?? ctx.fyo.pesa(0)).add(value));
    }
    return {
      count: lines.length,
      truncated: lines.length > limit,
      netAmount: moneyToString(total),
      netByCurrency: Object.fromEntries(
        [...byCurrency.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([cur, sum]) => [cur, moneyToString(sum)])
      ),
      lines: lines.slice(0, limit).map((l) => serializeLine(ctx.fyo, l)),
    };
  },
};

const suggestInput = s.object({
  line: s.string({ max: 200, description: 'Bank line name, e.g. "BSL-…".' }),
  windowDays: s.optional(
    s.int({
      min: 0,
      max: 31,
      description: `Days either side of the line date to search. Default ${MATCH_WINDOW_DAYS}.`,
    })
  ),
});

export const suggestMatchesTool: ReadTool = {
  name: 'suggest_matches',
  kind: 'read',
  description: `Posted Payments and JournalEntries a bank line can be reconciled to: same bank account, same signed amount (on a foreign-currency account, the same signed foreign amount: the line's foreignAmount against what the document posted to the account in its currency, foreignDebit - foreignCredit; only journal entries post to a foreign account), dated within windowDays (default ${MATCH_WINDOW_DAYS}) of the line, not cleared by another line on this account. Best first: reference matches, then the line's party (partyMatches), then nearest date. counterparty is the other party's name: from a payment-app export (PayPal Name, Venmo From/To), or read from a Zelle line's description ("Zelle payment from …", "ZELLE TO … ON 01/15", "Zelle Transfer Conf# …; …"); partyMatch is the Party with that name (case and punctuation ignored), else null; with no candidate and a partyMatch, suggestedDraft is a Payment for that party, or (#96), for money out to a claimant the company owes exactly the line's amount on one untyped liability (a claims payable such as 3388 or "Volunteer Reimbursements": posted, less draft payments), a JournalEntry { type, account: that payable, party } to pass to create_draft_from_bank_line. A document dated earlier (e.g. a cheque cleared weeks later) can still be reconciled: look wider with windowDays. In a Vietnamese household business (issue 138), a line with no candidate whose words say the owner comes with ownerMoney: the question to ask them, and create_draft_household_owner_money with the kinds that fit. Empty: post the missing payment (create_draft_payment against the invoice, or create_draft_from_bank_line), then reconcile.`,
  input: suggestInput,
  async run(ctx, input: InferShape<typeof suggestInput.shape>) {
    const line = await bankCall(() => getBankLine(ctx.fyo, input.line));
    const windowDays = input.windowDays ?? MATCH_WINDOW_DAYS;
    const candidates = await bankCall(() =>
      suggestMatches(ctx.fyo, line.name, windowDays)
    );
    // #92: the other party, from the export or a Zelle description.
    const counterparty =
      line.counterparty || zelleCounterparty(line.description);
    const partyMatch = counterparty
      ? await partyNamed(ctx.fyo, counterparty)
      : null;
    const ranked = candidates
      .map((c, i) => ({ c, i, party: !!partyMatch && c.party === partyMatch }))
      .sort(
        (a, b) =>
          Number(b.c.referenceMatches) - Number(a.c.referenceMatches) ||
          Number(b.party) - Number(a.party) ||
          a.i - b.i
      );
    let suggestedDraft: Record<string, string> | null = null;
    if (
      !candidates.length &&
      partyMatch &&
      line.kind !== 'Fee' &&
      line.kind !== 'Transfer'
    ) {
      const payable = await claimantPayable(ctx.fyo, line, partyMatch);
      suggestedDraft = payable
        ? { type: JOURNAL_ENTRY, account: payable, party: partyMatch }
        : { type: PAYMENT, party: partyMatch };
    }
    // Issue 138 (task vn9): a household's line whose words say the owner.
    const ownerMoney = candidates.length
      ? null
      : await ownerMoneyQuestion(ctx.fyo, {
          name: line.name,
          date: line.date,
          description: line.description,
          counterparty: counterparty ?? null,
          moneyIn: (line.foreignAmount ?? line.amount).isPositive(),
        });
    return {
      line: serializeLine(ctx.fyo, line),
      windowDays,
      counterparty: counterparty ?? null,
      partyMatch,
      suggestedDraft,
      ...(ownerMoney ? { ownerMoney } : {}),
      candidates: ranked.map(({ c, party }) => ({
        schemaName: c.schemaName,
        name: c.name,
        date: c.date,
        amount: moneyToString(c.amount),
        foreignAmount: c.foreignAmount ? moneyToString(c.foreignAmount) : null,
        party: c.party,
        reference: c.reference,
        dayDistance: c.dayDistance,
        referenceMatches: c.referenceMatches,
        partyMatches: party,
        withinReconcileWindow: c.dayDistance <= MATCH_WINDOW_DAYS,
      })),
    };
  },
};

const reconciliationInput = s.object({
  statement: s.string({
    max: 200,
    description: 'Statement name from import_bank_statement, e.g. "BST-…".',
  }),
});

export const getBankReconciliationTool: ReadTool = {
  name: 'get_bank_reconciliation',
  kind: 'read',
  description:
    "The bank account's ledger balance at the statement's last date against the statement's closing balance, with the reconciling items: statement lines not reconciled yet (on the statement, not in the books) and posted bank movements no line clears (in the books, not on the statement) from the first imported line on. difference = ledgerBalance - (statementBalance - unreconciled lines + uncleared documents); 0 when the books and the bank agree. reconciled is true only when difference is 0. On a foreign-currency account (foreign: true) every amount is in the account's `currency` (ledgerBalance is the foreign balance, foreignDebit - foreignCredit) and baseLedgerBalance is the same rows in the company currency, as the trial balance has them; on a company-currency account the two are equal. openingDifference explains a difference from before the account's first imported line (e.g. a cheque written before the first statement and not yet reconciled; candidates lists the likely documents); it is not added into difference. statementBalance, difference and reconciled are null when the statement was imported without balances.",
  input: reconciliationInput,
  async run(ctx, input: InferShape<typeof reconciliationInput.shape>) {
    const { fyo } = ctx;
    if (!(await loadRaw(fyo, BANK_STATEMENT, input.statement))) {
      throw new AgentToolError(
        'NOT_FOUND',
        `statement: ${BANK_STATEMENT} "${input.statement}" does not exist`,
        {
          field: 'statement',
        }
      );
    }
    const r = await getBankReconciliation(fyo, input.statement);
    return {
      statement: input.statement,
      account: r.account,
      date: r.date,
      currency: r.currency,
      foreign: r.foreign,
      ledgerBalance: moneyToString(r.ledgerBalance),
      baseLedgerBalance: moneyToString(r.baseLedgerBalance),
      statementBalance: r.statementBalance
        ? moneyToString(r.statementBalance)
        : null,
      difference: r.difference ? moneyToString(r.difference) : null,
      reconciled: r.difference ? r.difference.isZero() : null,
      openingDifference: r.openingDifference
        ? {
            date: r.openingDifference.date,
            ledgerBefore: moneyToString(r.openingDifference.ledgerBefore),
            statementOpening: moneyToString(
              r.openingDifference.statementOpening
            ),
            clearedSince: moneyToString(r.openingDifference.clearedSince),
            amount: moneyToString(r.openingDifference.amount),
            candidates: r.openingDifference.candidates.map((d) => ({
              ...d,
              amount: moneyToString(d.amount),
            })),
          }
        : null,
      unreconciledLines: r.unreconciledLines.map((l) => ({
        ...l,
        amount: moneyToString(l.amount),
      })),
      unclearedDocuments: r.unclearedDocuments.map((d) => ({
        ...d,
        amount: moneyToString(d.amount),
      })),
    };
  },
};

/* ------------------------------------------------------------------ */
/* reconcile_bank_line                                                 */
/* ------------------------------------------------------------------ */

const reconcileInput = s.object({
  ...writeFields,
  line: s.string({ max: 200, description: 'Bank line name, e.g. "BSL-…".' }),
  payment: s.optional(
    s.string({
      max: 200,
      description:
        'A posted Payment to reconcile the line to. Give payment or journalEntry, not both.',
    })
  ),
  journalEntry: s.optional(
    s.string({
      max: 200,
      description: 'A posted JournalEntry to reconcile the line to.',
    })
  ),
});

export const reconcileBankLineTool: WriteTool = {
  name: 'reconcile_bank_line',
  kind: 'write',
  description: `Reconcile a bank line to one posted Payment or JournalEntry (see suggest_matches): same bank account, same signed amount (in the account's currency on a foreign-currency account), dated any time before the line or up to ${MATCH_WINDOW_DAYS} days after it, and not cleared by another line. Posts nothing and writes nothing to the document: the line is the record (clearedOn = the line date, the day the bank cleared it; who = agentId; why = reason). Reconciling the line to the same document again changes nothing (changed: false); to another document is refused (CONFLICT). To undo it, unreconcile_bank_line.`,
  input: reconcileInput,
  async run(ctx, input: InferShape<typeof reconcileInput.shape>) {
    const { fyo } = ctx;
    if (!!input.payment === !!input.journalEntry) {
      throw validationError([
        {
          field: 'payment',
          message: 'give exactly one of payment or journalEntry',
        },
      ]);
    }

    const result = await bankCall(
      () =>
        reconcileBankLine(fyo, input.line, {
          payment: input.payment,
          journalEntry: input.journalEntry,
          by: input.agentId,
          reason: input.reason,
        }),
      input.payment ? 'payment' : 'journalEntry'
    );
    const line = await getBankLine(fyo, result.line);

    return {
      result: {
        line: serializeLine(fyo, line),
        reconciledTo: { schemaName: result.schemaName, name: result.name },
        clearedOn: result.clearedOn,
        changed: result.changed,
        postedToLedger: false,
      },
      reference: { schemaName: BANK_LINE, name: result.line },
    };
  },
};

const unreconcileInput = s.object({
  ...writeFields,
  line: s.string({
    max: 200,
    description: 'A Reconciled bank line name, e.g. "BSL-…".',
  }),
});

export const unreconcileBankLineTool: WriteTool = {
  name: 'unreconcile_bank_line',
  kind: 'write',
  description:
    'Undo a reconciliation: the line is Unreconciled again with no link. Posts nothing and writes nothing to the document; an AuditRecord keeps what was undone, who undid it (agentId) and why (reason). A line that is not reconciled changes nothing (changed: false). Needed before cancelling a Payment or JournalEntry that a line clears (cancel_document refuses it with CONFLICT, bankCode BANK_DOCUMENT_RECONCILED); afterwards the line can be reconciled to the replacement.',
  input: unreconcileInput,
  async run(ctx, input: InferShape<typeof unreconcileInput.shape>) {
    const { fyo } = ctx;
    const result = await bankCall(() =>
      unreconcileBankLine(fyo, input.line, {
        by: input.agentId,
        reason: input.reason,
      })
    );
    const line = await getBankLine(fyo, result.line);
    return {
      result: {
        line: serializeLine(fyo, line),
        unreconciledFrom: result.schemaName
          ? { schemaName: result.schemaName, name: result.name }
          : null,
        changed: result.changed,
        auditRecord: result.auditRecord,
        postedToLedger: false,
      },
      reference: { schemaName: BANK_LINE, name: result.line },
    };
  },
};

/* ------------------------------------------------------------------ */
/* create_draft_from_bank_line                                         */
/* ------------------------------------------------------------------ */

const draftInput = s.object({
  ...writeFields,
  line: s.string({
    max: 200,
    description: 'An Unreconciled bank line name, e.g. "BSL-…".',
  }),
  type: s.enum(
    [PAYMENT, JOURNAL_ENTRY] as const,
    'Payment: money from a customer / to a supplier, on account (not against an invoice; to pay an invoice use create_draft_payment instead), or the refund of a credit or debit note when `invoice` names it; company-currency lines only. JournalEntry: any other movement (bank charges, interest, transfers), against `account`; the only type for a line on a foreign-currency account.'
  ),
  party: s.optional(
    s.string({
      max: 200,
      description:
        "type Payment: the customer (money in) or supplier (money out); required. type JournalEntry: the party on the `account` line, when `account` is receivable or payable (131, 331): it then counts in the party's outstanding; or an untyped asset or liability leaf such as an employee advance (141) or 3388 (#44: any role, read per party in the ledger, in no outstanding).",
    })
  ),
  partyAccount: s.optional(
    s.string({
      max: 200,
      description:
        "type Payment: the Receivable/Payable account, by name or TT133 code (e.g. \"131\"). Default, for a customer or a supplier only: the party's own; without one, the one that all the party's posted invoices stand on, or without any the company's only one, if open; else it is asked for (BANK_PARTY_ACCOUNT_NEEDED). Required for a party with role Both (BANK_PARTY_SIDE_NEEDED): receivable for its payments, deposits and refunds as a customer, payable as a supplier. Ask the owner when you don't know which.",
    })
  ),
  paymentMethod: s.optional(
    s.string({
      max: 200,
      description: 'type Payment: e.g. "Bank", "Transfer".',
    })
  ),
  invoiceType: s.optional(
    s.enum(
      ['SalesInvoice', 'PurchaseInvoice'] as const,
      'type Payment, with `invoice`: SalesInvoice for a credit note (money out to a customer), PurchaseInvoice for a debit note (money in from a supplier).'
    )
  ),
  invoice: s.optional(
    s.string({
      max: 200,
      description:
        'Issue 317, type Payment: the credit or debit note this line refunds, e.g. "SINV-1012". Only a note that still owes a refund, and at least the line\'s amount; never an invoice. Give it when the line is a note\'s refund, so the line has one draft and it names the note.',
    })
  ),
  account: s.optional(
    s.string({
      max: 200,
      description:
        'type JournalEntry: the other side of the bank movement (an expense, income, or another bank account), by name or TT133 code (e.g. "64227"). Required for JournalEntry. An account that does not exist or is a group is refused (bankCode BANK_ACCOUNT_NOT_FOUND / BANK_ACCOUNT_INVALID).',
    })
  ),
  entryType: s.optional(
    s.string({
      max: 100,
      description: 'type JournalEntry: default "Bank Entry".',
    })
  ),
  exchangeRate: s.optional(
    s.money({
      bookRate: true,
      description:
        'type JournalEntry on a foreign-currency line only, and required there: company currency per unit of the line\'s currency, as printed on the bank advice (e.g. "25432"). Pacioli never picks a rate. The bank side posts the foreign amount at this rate (at the book rate when it takes from the balance, with the exchange difference); `account` gets foreign amount x rate, rounded. A line in VND on books kept in another currency takes vndRate instead.',
    })
  ),
  ...vndRateInput('a line'),
});

type DraftArgs = InferShape<typeof draftInput.shape>;

/**
 * Checks the draft's arguments and returns the ledger account (`account` or
 * `partyAccount`) resolved from a name or TT133 code.
 */
async function checkDraftArgs(
  fyo: Fyo,
  args: DraftArgs,
  lineAccount: string | null = null,
  /** Set for a line on an account in another currency. */
  lineCurrency: string | null = null
): Promise<string | undefined> {
  const issues: FieldIssue[] = [];
  const onlyFor = (field: keyof DraftArgs, type: string) => {
    if (args[field] !== undefined && args.type !== type) {
      issues.push({ field, message: `applies only to type ${type}` });
    }
  };
  onlyFor('partyAccount', PAYMENT);
  onlyFor('paymentMethod', PAYMENT);
  onlyFor('invoiceType', PAYMENT);
  onlyFor('invoice', PAYMENT);
  if (!args.invoice !== !args.invoiceType)
    issues.push({
      field: args.invoice ? 'invoiceType' : 'invoice',
      message: 'give both invoiceType and invoice, or neither',
    });
  onlyFor('account', JOURNAL_ENTRY);
  onlyFor('entryType', JOURNAL_ENTRY);
  onlyFor('exchangeRate', JOURNAL_ENTRY);
  onlyFor('vndRate', JOURNAL_ENTRY);

  if (args.type === PAYMENT) {
    if (!args.party) {
      issues.push({ field: 'party', message: 'required for type Payment' });
    } else {
      const party = await loadRaw(fyo, 'Party', args.party);
      if (!party)
        issues.push({
          field: 'party',
          message: `Party "${args.party}" does not exist`,
        });
      // Issue 318: no payment can be drafted from a foreign line, for any
      // party; the core's refusal says what to draft instead.
      else if (!lineCurrency)
        assertCompanyCurrency(fyo, party.currency, 'party');
    }
    if (
      args.paymentMethod &&
      !(await loadRaw(fyo, 'PaymentMethod', args.paymentMethod))
    ) {
      issues.push({
        field: 'paymentMethod',
        message: `PaymentMethod "${args.paymentMethod}" does not exist`,
      });
    }
  } else if (args.party && !(await loadRaw(fyo, 'Party', args.party))) {
    issues.push({
      field: 'party',
      message: `Party "${args.party}" does not exist`,
    });
  }

  // #92: a payment-app fee or transfer line names its own account (the fee
  // account, the bank payouts go to); an `account` given still wins.
  const ledgerAccount =
    args.type === PAYMENT
      ? args.partyAccount
      : args.account ?? lineAccount ?? undefined;
  const ledgerField = args.type === PAYMENT ? 'partyAccount' : 'account';
  if (args.type === JOURNAL_ENTRY && !ledgerAccount) {
    issues.push({
      field: 'account',
      message: 'required for type JournalEntry',
    });
  }
  let resolved: string | undefined;
  let bankCode: string | undefined;
  if (ledgerAccount) {
    const res = await resolveAccountRef(fyo, ledgerAccount);
    if (res.ok) {
      resolved = res.name;
    } else {
      issues.push({ field: ledgerField, message: res.message });
      bankCode = accountRefCode(res.reason);
    }
  }

  if (issues.length) {
    const error = validationError(issues);
    if (bankCode) {
      throw new AgentToolError('VALIDATION_ERROR', error.message, {
        ...error.details,
        bankCode,
      });
    }
    throw error;
  }
  return resolved;
}

/** The rate to draft a line at, from what was given (issue 276). */
function lineRate(
  fyo: Fyo,
  line: BankLine,
  args: DraftArgs
): string | undefined {
  const currency = line.currency ?? companyCurrency(fyo);
  const { exchangeRate, issue } = documentRate(
    fyo,
    currency,
    args,
    `Bank line ${line.name} is in ${currency}`
  );
  if (!issue) return exchangeRate;
  const error = validationError([issue]);
  throw new AgentToolError('VALIDATION_ERROR', error.message, {
    ...error.details,
    bankCode:
      args.exchangeRate === undefined && args.vndRate === undefined
        ? 'BANK_EXCHANGE_RATE_REQUIRED'
        : 'BANK_EXCHANGE_RATE_NOT_ALLOWED',
  });
}

/**
 * #96 Q4: for money out to a claimant, the one untyped liability (3388, a
 * reimbursement payable: the accounts moreThanOwed reads) on which the
 * company owes them exactly the line's amount, posted less draft payments.
 * None, or two that each owe it: null (suggest_matches keeps the Payment).
 * A line on a foreign-currency account is never one: its amount is 0 and
 * its draft needs a rate.
 */
async function claimantPayable(
  fyo: Fyo,
  line: BankLine,
  party: string
): Promise<string | null> {
  if (line.currency) return null;
  const out = -(parseUnits(moneyToString(line.amount)) ?? ZERO);
  if (out <= ZERO) return null;
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account'],
    filters: { party, reverted: false },
  })) as { account: string }[];
  const found: string[] = [];
  for (const account of [...new Set(rows.map((r) => r.account))].sort()) {
    const acc = (await loadRaw(fyo, 'Account', account)) as {
      rootType?: string;
      accountType?: string | null;
    } | null;
    if (acc?.rootType !== 'Liability' || acc.accountType) continue;
    if ((await owedToEmployee(fyo, account, party)) === out)
      found.push(account);
  }
  return found.length === 1 ? found[0] : null;
}

/**
 * #96: a journal entry drafted from a bank line that pays a claimant more
 * than the claims payable holds for them (posted, less other draft
 * payments) says so. A warning, never a refusal: such an account may hold
 * other amounts too. Only for an untyped liability with a party (3388, a
 * reimbursement payable), the debit the draft puts on it.
 */
async function moreThanOwed(fyo: Fyo, entry: string, party: string) {
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'party', 'debit'],
    filters: { parent: entry, party },
  })) as { account: string; party: string; debit: unknown }[];
  const out: Record<string, unknown>[] = [];
  for (const row of rows) {
    const debit = parseUnits(String(row.debit ?? 0)) ?? ZERO;
    if (debit <= ZERO) continue;
    const acc = (await loadRaw(fyo, 'Account', row.account)) as {
      rootType?: string;
      accountType?: string | null;
    } | null;
    if (acc?.rootType !== 'Liability' || acc.accountType) continue;
    const owed = await owedToEmployee(fyo, row.account, party, [entry]);
    if (debit <= owed) continue;
    out.push({
      code: 'MORE_THAN_OWED',
      account: row.account,
      party,
      amount: show(fyo, debit),
      owed: show(fyo, owed),
      message: `the draft pays ${party} ${show(fyo, debit)} on ${
        row.account
      }, more than is owed to them there (${show(
        fyo,
        owed
      )}, posted, less other draft payments): check the claim before requesting approval`,
    });
  }
  return out;
}

/**
 * Issue 317: the credit or debit note a line refunds, once it can: the
 * party's, posted, in the company currency, the money going its way, and
 * owing back at least the line's amount.
 */
async function noteOfLine(
  fyo: Fyo,
  line: BankLine,
  args: DraftArgs,
  partyAccount: string | undefined
): Promise<{ schemaName: string; name: string; account: string } | null> {
  if (!args.invoice || !args.invoiceType) return null;
  const { invoice: name, invoiceType: schemaName } = args;
  const field = 'invoice';
  const refuse = (issue: FieldIssue) => validationError([issue]);
  const row = await loadRaw(fyo, schemaName, name);
  if (!row)
    throw refuse({ field, message: `${schemaName} "${name}" does not exist` });
  if (!row.returnAgainst)
    throw refuse({
      field,
      code: 'NOT_A_NOTE',
      message: `${name} is an invoice; a bank line names only a credit or debit note. To pay an invoice use create_draft_payment, then reconcile_bank_line. Nothing was created.`,
      params: { invoice: name },
    });
  if (row.party !== args.party)
    throw refuse({
      field,
      message: `${name} is ${String(row.party)}'s, not ${String(
        args.party
      )}'s. Nothing was created.`,
    });
  if (isForeignCurrencyDoc(fyo, row.currency))
    throw refuse(noteForeign(field, name));
  if (!row.submitted || row.cancelled)
    throw refuse(
      noteNotPosted(field, schemaName, name, Boolean(row.cancelled))
    );
  const account = String(row.account);
  if (partyAccount && partyAccount !== account)
    throw refuse({
      field: 'partyAccount',
      message: `${name} is on ${account}; leave partyAccount out. Nothing was created.`,
    });
  const sales = schemaName === 'SalesInvoice';
  if (line.amount.isPositive() === sales)
    throw refuse({
      field,
      code: 'NOTE_WRONG_DIRECTION',
      message: sales
        ? `bank line ${line.name} is money in, and a credit note is paid back with money out. Nothing was created.`
        : `bank line ${line.name} is money out, and a debit note is got back with money in. Nothing was created.`,
      params: { note: name },
    });
  const owed = noteOwes(moneyToString(row.outstandingAmount));
  if (!owed)
    throw refuse(
      await noteNothingLeft(
        fyo,
        field,
        schemaName,
        name,
        String(row.returnAgainst)
      )
    );
  const issue = await noteAmountIssue(
    fyo,
    { schemaName, name, party: String(row.party), owed },
    parseUnits(moneyToString(line.amount.abs())) ?? ZERO,
    { field }
  );
  if (issue) throw refuse(issue);
  return { schemaName, name, account };
}

/** The note a draft payment names; null for one on account. */
async function noteNamedBy(fyo: Fyo, payment: string): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['referenceName'],
    filters: { parent: payment },
  })) as { referenceName?: string }[];
  return row?.referenceName ?? null;
}

/**
 * Issue 317: what a line's draft says about refunds: the other refunds it
 * could be; and, naming no note, the party's notes it may refund, with the
 * two calls that make it so, and a payment that is this line's already.
 */
async function lineRefundWarnings(
  fyo: Fyo,
  line: BankLine,
  args: DraftArgs,
  draft: { schemaName: string; name: string }
) {
  const checks = await refundChecks(fyo, draft);
  const currency = companyCurrency(fyo);
  const out = refundWarnings(checks, currency);
  const notes = notesToRefund(checks);
  if (notes.length) {
    const list = notes
      .map((n) => `${n.name} (${currency} ${n.amount})`)
      .join(', ');
    const [first] = notes;
    const again =
      draft.schemaName === PAYMENT
        ? `discard_draft { schemaName: "${PAYMENT}", name: "${draft.name}" }, then create_draft_from_bank_line { line: "${line.name}", type: "${PAYMENT}", party: "${first.party}", invoiceType: "${first.schemaName}", invoice }`
        : `post this draft, then create_draft_settlement { party: "${first.party}", refund: { schemaName: "${draft.schemaName}", name: "${draft.name}" }, invoices: [{ schemaName: "${first.schemaName}", name }] }`;
    out.push({
      code: 'NOTES_TO_REFUND',
      message: `This draft names no ${noteWord(first.schemaName)}, and ${
        first.party
      } has some still to refund: ${list}. Ask the owner whether this line is the refund of one. If it is: ${again}.`,
    });
  }
  // A payment on a note with the line's amount, not cleared by a line yet.
  if (draft.schemaName === PAYMENT && !args.invoice && args.party) {
    const amount = parseUnits(moneyToString(line.amount.abs())) ?? ZERO;
    for (const p of await paymentsOnNotes(fyo, args.party, draft.name))
      if (p.amount === amount && p.receives === line.amount.isPositive())
        out.push({
          code: 'LINE_MAY_BE_POSTED_REFUND',
          message: `${p.name} of ${p.date ?? 'no date'} already refunds ${
            p.note
          } with this line's amount. If this line is that payment: discard_draft { schemaName: "${PAYMENT}", name: "${
            draft.name
          }" }, then reconcile_bank_line { line: "${line.name}", payment: "${
            p.name
          }" }.`,
        });
  }
  return out;
}

async function paymentsOnNotes(fyo: Fyo, party: string, except: string) {
  const payments = (await fyo.db.getAllRaw(PAYMENT, {
    fields: ['name', 'date', 'amount', 'paymentType'],
    filters: { party, submitted: true, cancelled: false },
  })) as Record<string, unknown>[];
  const out: {
    name: string;
    date: string | null;
    amount: Units;
    receives: boolean;
    note: string;
  }[] = [];
  for (const p of payments) {
    const name = String(p.name);
    if (name === except) continue;
    const [row] = (await fyo.db.getAllRaw('PaymentFor', {
      fields: ['referenceType', 'referenceName'],
      filters: { parent: name },
    })) as { referenceType?: string; referenceName?: string }[];
    if (
      !row?.referenceType ||
      !row.referenceName ||
      !(await fyo.getValue(
        row.referenceType,
        row.referenceName,
        'returnAgainst'
      ))
    )
      continue;
    const cleared = (await fyo.db.getAllRaw(BANK_LINE, {
      fields: ['name'],
      filters: { payment: name, status: 'Reconciled' },
    })) as unknown[];
    if (cleared.length) continue;
    out.push({
      name,
      date: dateToISO(p.date),
      amount: parseUnits(String(p.amount ?? 0)) ?? ZERO,
      receives: row.referenceType === 'PurchaseInvoice',
      note: row.referenceName,
    });
  }
  return out;
}

async function describeDraft(fyo: Fyo, schemaName: string, name: string) {
  const doc = await loadDoc(fyo, schemaName, name, 'line');
  return schemaName === PAYMENT
    ? await draftResult(fyo, doc)
    : await serializeJournalEntry(fyo, doc);
}

export const createDraftFromBankLineTool: WriteTool = {
  name: 'create_draft_from_bank_line',
  kind: 'write',
  description:
    "For a bank line nothing matches: create a DRAFT Payment (type Payment, on account, for a party) or JournalEntry (type JournalEntry, bank against `account`, with `party` on a receivable or payable account, or on an untyped asset or liability account such as 141) for the line's date and amount. A line on a foreign-currency account takes type JournalEntry only (BANK_FOREIGN_LINE_NEEDS_JOURNAL), with the `exchangeRate` printed on the bank advice (BANK_EXCHANGE_RATE_REQUIRED; Pacioli never picks one; a line in VND on books kept in another currency takes `vndRate` instead) and a company-currency `account` (BANK_COUNTER_ACCOUNT_FOREIGN: book a transfer between foreign accounts with create_draft_journal_entry and reconcile the line to it); a company-currency line takes no rate (BANK_EXCHANGE_RATE_NOT_ALLOWED). Posts nothing; the line becomes Drafted. To finish: request_approval for the draft, the approver approves it, submit_document, then reconcile_bank_line { line, payment | journalEntry }. A line that already has a draft returns that draft (created: false); asking for a different kind of draft, or for another note than it names, is refused (CONFLICT, BANK_LINE_ALREADY_DRAFTED). Issue 317: when the line is the refund of a credit or debit note, give invoiceType and invoice (type Payment): the draft then settles the note. Without them, `warnings` say when the party has notes still to refund (NOTES_TO_REFUND), when a posted payment on a note is probably this line (LINE_MAY_BE_POSTED_REFUND), and which other refunds could be this one (MAYBE_REFUNDED_ALREADY, OTHER_REFUND_ON_ACCOUNT, OTHER_REFUND_NOT_POSTED, NOTE_REFUNDED_SAME_AMOUNT): ask the owner before request_approval. #96: a journal entry paying a claimant on an untyped liability (3388, a reimbursement payable) more than is owed to them there (posted, less other draft payments) comes with a MORE_THAN_OWED warning; it is still drafted.",
  input: draftInput,
  async run(ctx, args: DraftArgs, call) {
    const { fyo } = ctx;

    if (
      call.reference &&
      (await loadRaw(fyo, call.reference.schemaName, call.reference.name))
    ) {
      const line = await getBankLine(fyo, args.line);
      return {
        result: {
          line: serializeLine(fyo, line),
          created: false,
          draft: await describeDraft(
            fyo,
            call.reference.schemaName,
            call.reference.name
          ),
        },
        reference: call.reference,
      };
    }

    const stored = await loadRaw(fyo, BANK_LINE, args.line);
    const ledgerAccount = await checkDraftArgs(
      fyo,
      args,
      (stored?.counterAccount as string) || null,
      (stored?.currency as string) || null
    );
    const existing = await bankCall(() => getBankLine(fyo, args.line));
    let drafted = false;
    if (existing.status === 'Drafted') {
      const schemaName = existing.payment ? PAYMENT : JOURNAL_ENTRY;
      const name = (existing.payment ?? existing.journalEntry) as string;
      const raw = await loadRaw(fyo, schemaName, name);
      // A cancelled one isn't its draft any more, as the core has it
      // (createDraftFromBankLine): the line is drafted again.
      if (raw && !raw.cancelled) {
        drafted = true;
        // Issue 317: asked again with a note, the old draft isn't an answer.
        const names =
          args.invoice && schemaName === PAYMENT
            ? await noteNamedBy(fyo, name)
            : null;
        const mismatch =
          schemaName !== args.type
            ? `it is a ${schemaName}`
            : schemaName === PAYMENT && raw.party !== args.party
            ? `it is for party ${String(raw.party)}`
            : args.invoice && names !== args.invoice
            ? `it names ${names ?? 'no credit or debit note'}. ${
                raw.submitted
                  ? `It is posted: tie it to ${args.invoice} with create_draft_settlement { refund }`
                  : `To draft the line against ${args.invoice}, first discard_draft { schemaName: "${PAYMENT}", name: "${name}" }, then call this again`
              }`
            : null;
        if (mismatch) {
          throw conflict(
            `line: bank line ${existing.name} already has draft ${schemaName} ${name}; ${mismatch}. Nothing was created.`,
            {
              field: 'line',
              bankCode: 'BANK_LINE_ALREADY_DRAFTED',
              schemaName,
              name,
            }
          );
        }
      }
    }

    // Also for a line whose document was cancelled: it stays Drafted.
    if (
      args.type === JOURNAL_ENTRY &&
      existing.status !== 'Reconciled' &&
      !drafted &&
      ledgerAccount
    ) {
      await assertTransferNotDrafted(fyo, existing, ledgerAccount);
    }

    // Issue 276: a line in đồng on books kept in another currency takes the
    // bank's rate. A line that has its draft gets that draft back.
    const exchangeRate =
      args.type === JOURNAL_ENTRY && !drafted
        ? lineRate(fyo, existing, args)
        : args.exchangeRate;

    const note =
      drafted || existing.currency
        ? null
        : await noteOfLine(fyo, existing, args, ledgerAccount);
    const result = await bankCall(() =>
      createDraftFromBankLine(
        fyo,
        args.line,
        args.type === PAYMENT
          ? {
              type: 'Payment',
              party: args.party!,
              account: note?.account ?? ledgerAccount,
              paymentMethod: args.paymentMethod,
              ...(note
                ? { note: { schemaName: note.schemaName, name: note.name } }
                : {}),
            }
          : {
              type: 'JournalEntry',
              account: ledgerAccount!,
              entryType: args.entryType,
              party: args.party,
              exchangeRate,
            }
      )
    );
    // Before the call is noted: broken off here, it is done the next time.
    await linkLineDraft(fyo, result.line, {
      type: result.schemaName,
      name: result.name,
    });
    await call.attach(result.schemaName, result.name);
    const line = await getBankLine(fyo, result.line);
    const warnings =
      result.schemaName === JOURNAL_ENTRY && args.party
        ? await moreThanOwed(fyo, result.name, args.party)
        : [];
    // Issue 138 (task vn9): a household owner's own money booked as a cost.
    if (result.schemaName === JOURNAL_ENTRY)
      for (const message of await ownerMoneyDraftWarnings(
        fyo,
        await loadDoc(fyo, JOURNAL_ENTRY, result.name, 'line'),
        [line.description]
      ))
        warnings.push({ code: 'MAY_BE_OWNERS_MONEY', message });
    for (const w of await lineRefundWarnings(fyo, existing, args, result))
      warnings.push({ ...w });

    return {
      result: {
        line: serializeLine(fyo, line),
        created: result.created,
        draft: await describeDraft(fyo, result.schemaName, result.name),
        ...(warnings.length ? { warnings } : {}),
      },
      reference: { schemaName: result.schemaName, name: result.name },
    };
  },
};

/**
 * #92: a transfer between two Bank or Cash accounts (PayPal → bank) is one
 * journal entry, reconciled once on each account. Before drafting it from
 * one side, refuse when the other side already has it:
 * - a posted journal entry on both accounts for this line's amount, not
 *   cleared on this account (suggest_matches finds it): reconcile to it;
 * - a draft journal entry made from a line of the other account (that line
 *   is Drafted) that moves this line's amount between the two accounts:
 *   post it, then reconcile this line to it.
 * Nothing is created in either case (CONFLICT, bankCode
 * BANK_TRANSFER_ALREADY_DRAFTED).
 */
async function assertTransferNotDrafted(
  fyo: Fyo,
  line: BankLine,
  counterAccount: string
) {
  const type = (await fyo.db.get('Account', counterAccount, [
    'accountType',
  ])) as {
    accountType?: string;
  };
  if (!['Bank', 'Cash'].includes(type.accountType ?? '')) return;

  // This line's movement as a JE row on its account: debit − credit.
  const movesHere = async (je: string) => {
    const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['account', 'debit', 'credit', 'foreignDebit', 'foreignCredit'],
      filters: { parent: je },
    })) as Record<string, unknown>[];
    if (!rows.some((r) => r.account === counterAccount)) return false;
    const here = rows.filter((r) => r.account === line.account);
    if (!here.length) return false;
    const sum = here.reduce(
      (acc, r) =>
        line.currency
          ? acc
              .add(String(r.foreignDebit ?? 0))
              .sub(String(r.foreignCredit ?? 0))
          : acc.add((r.debit ?? 0) as string).sub((r.credit ?? 0) as string),
      fyo.pesa(0)
    );
    return sum.eq(
      line.currency ? line.foreignAmount ?? fyo.pesa(0) : line.amount
    );
  };

  const posted: MatchCandidate[] = await suggestMatches(fyo, line.name);
  for (const c of posted) {
    if (c.schemaName === 'JournalEntry' && (await movesHere(c.name))) {
      throw conflict(
        `line: the transfer is already posted as JournalEntry ${c.name} (between ${line.account} and ${counterAccount}); reconcile this line to it with reconcile_bank_line instead. Nothing was created.`,
        {
          field: 'line',
          bankCode: 'BANK_TRANSFER_ALREADY_DRAFTED',
          schemaName: JOURNAL_ENTRY,
          name: c.name,
          posted: true,
        }
      );
    }
  }

  const others = (await fyo.db.getAllRaw(BANK_LINE, {
    fields: ['name', 'date', 'journalEntry'],
    filters: { account: counterAccount, status: 'Drafted' },
  })) as { name: string; date: string; journalEntry?: string }[];
  for (const other of others) {
    if (!other.journalEntry) continue;
    const je = await loadRaw(fyo, JOURNAL_ENTRY, other.journalEntry);
    if (!je || je.cancelled) continue;
    const days = Math.abs(
      (Date.parse(String(other.date).slice(0, 10)) - Date.parse(line.date)) /
        86_400_000
    );
    if (days > MATCH_WINDOW_DAYS) continue;
    if (!(await movesHere(other.journalEntry))) continue;
    throw conflict(
      `line: this transfer is already drafted as JournalEntry ${
        other.journalEntry
      } from bank line ${other.name} on ${counterAccount}; ${
        je.submitted
          ? 'it is posted'
          : 'post it (request_approval, submit_document)'
      }, then reconcile this line to it with reconcile_bank_line. Nothing was created.`,
      {
        field: 'line',
        bankCode: 'BANK_TRANSFER_ALREADY_DRAFTED',
        schemaName: JOURNAL_ENTRY,
        name: other.journalEntry,
        line: other.name,
        posted: !!je.submitted,
      }
    );
  }
}

/** The bankCode for an account name or code that resolves to no leaf. */
function accountRefCode(reason: AccountRefReason): string {
  if (reason === 'ambiguous') return 'BANK_ACCOUNT_AMBIGUOUS';
  if (reason === 'group' || reason === 'disabled')
    return 'BANK_ACCOUNT_INVALID';
  return 'BANK_ACCOUNT_NOT_FOUND';
}

/**
 * The Bank or Cash account a statement is for, given by name or TT133 code
 * (`1121-01`), and its currency. Checked here, so dryRun refuses an account
 * that does not exist or cannot hold a statement, as the import does.
 */
export async function bankAccountOf(
  fyo: Fyo,
  value: string,
  options: { allowDisabled?: boolean } = {}
): Promise<{ name: string; currency: string }> {
  const res = await resolveAccountRef(fyo, value, undefined, options);
  if (!res.ok) {
    throw fieldError('account', res.message, 'VALIDATION_ERROR', {
      bankCode: accountRefCode(res.reason),
    });
  }
  const row = (await fyo.db.get('Account', res.name, [
    'accountType',
    'currency',
  ])) as {
    accountType?: string | null;
    currency?: string | null;
  };
  if (!['Bank', 'Cash'].includes(row.accountType ?? '')) {
    throw fieldError(
      'account',
      `account "${res.name}" is not a Bank or Cash ledger account`,
      'VALIDATION_ERROR',
      {
        bankCode: 'BANK_ACCOUNT_INVALID',
      }
    );
  }
  return { name: res.name, currency: row.currency || companyCurrency(fyo) };
}
