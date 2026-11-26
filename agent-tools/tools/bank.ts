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
 * Every write takes agentId and reason; reconcile_bank_line stores them on the
 * line (reconciledBy, reconcileReason) as the core requires.
 */
import { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import {
  BankError,
  BankLine,
  createDraftFromBankLine,
  getBankLine,
  getBankReconciliation,
  importBankStatementCsv,
  listUnreconciledBankLines,
  reconcileBankLine,
  suggestMatches,
  unreconcileBankLine,
  MATCH_WINDOW_DAYS,
} from 'models/bank/bankStatement';
import { BankCsvMapping, parseBankCsv, parseCsv } from 'models/bank/csv';
import { getCurrencyMinorUnit } from 'utils/currency';
import { resolveAccountRef } from '../imports/accounts';
import {
  BANK_LAYOUTS,
  NormalizedStatement,
  normalizeStatement,
} from '../imports/bankLayouts';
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
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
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
async function bankCall<T>(run: () => Promise<T>, target?: 'payment' | 'journalEntry'): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof BankError) {
      const field = BANK_CODES[error.code]?.field;
      throw bankToolError(error, target && field === 'payment' ? target : undefined);
    }

    if (error instanceof ValidationError && /^CSV/.test(error.message)) {
      const field = /^CSV mapping/.test(error.message) ? 'mapping' : 'content';
      throw new AgentToolError('VALIDATION_ERROR', `${field}: ${error.message}`, {
        field,
        issues: [{ field, message: error.message }],
      });
    }

    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Serialization                                                       */
/* ------------------------------------------------------------------ */

function serializeLine(line: BankLine) {
  return {
    name: line.name,
    statement: line.statement,
    account: line.account,
    date: line.date,
    amount: moneyToString(line.amount),
    direction: line.amount.isNegative() ? 'out' : 'in',
    description: line.description,
    reference: line.reference || null,
    status: line.status,
    payment: line.payment,
    journalEntry: line.journalEntry,
  };
}

/* ------------------------------------------------------------------ */
/* import_bank_statement                                               */
/* ------------------------------------------------------------------ */

const DATE_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD.MM.YYYY'] as const;

const mappingSpec = s.object(
  {
    date: s.column('Column with the line date.'),
    amount: s.optional(
      s.column('One signed amount column: + money in, - money out. Give this, or moneyIn and/or moneyOut.')
    ),
    moneyIn: s.optional(s.column('Unsigned money-in column (used when there is no signed amount column).')),
    moneyOut: s.optional(s.column('Unsigned money-out column (used when there is no signed amount column).')),
    description: s.optional(s.column('Description / narrative column.')),
    reference: s.optional(s.column('Bank reference column (matched against payment referenceId / journal entry referenceNumber).')),
    dateFormat: s.optional(s.enum(DATE_FORMATS, 'Default YYYY-MM-DD.')),
    decimalSeparator: s.optional(
      s.enum(['.', ','] as const, 'Default ".". Thousands separators (space, apostrophe, the other separator) are ignored.')
    ),
    delimiter: s.optional(s.enum([',', ';', '\t', '|'] as const, 'Field delimiter. Default ",".')),
    hasHeader: s.optional(s.boolean('Whether the first row is a header. Default true. Without a header, columns are 0-based indexes.')),
    invertSign: s.optional(s.boolean('Negate the signed amount column (for banks that show withdrawals as positive). Default false.')),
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
    max: 900_000,
    description: 'The statement as CSV text (RFC 4180: quoted fields, "" inside quotes, CRLF or LF).',
  }),
  mapping: s.optional(mappingSpec),
  layout: s.optional(
    s.enum(
      BANK_LAYOUTS,
      '"vcb": a Vietcombank account statement (sao kê) as exported, converted with `yarn xlsx:csv` if it is .xlsx or .xls (the DigiBiz export, Excel 97–2003: read as is, the same lines as when saved as .xlsx). The header, balances and currency are found in the file; give no mapping.'
    )
  ),
  dryRun: s.optional(s.boolean('Read and check the statement, import nothing; returns the lines read (default false).')),
  source: s.optional(s.string({ max: 200, description: 'Where the file came from, e.g. the file name. Stored on the statement.' })),
  openingBalance: s.optional(s.money({ signed: true, description: 'Statement opening balance, decimal string, may be negative.' })),
  closingBalance: s.optional(
    s.money({
      signed: true,
      description:
        'Statement closing balance, decimal string, may be negative. Stored on the statement for the reconciliation check.',
    })
  ),
});

type ImportArgs = InferShape<typeof importInput.shape>;

function mappingOf(args: ImportArgs): BankCsvMapping {
  const m = args.mapping;
  if (!m) throw fieldError('mapping', 'give a mapping, or a layout');
  const issues: FieldIssue[] = [];
  if (m.amount === undefined && m.moneyIn === undefined && m.moneyOut === undefined) {
    issues.push({ field: 'mapping.amount', message: 'give an amount column, or moneyIn and/or moneyOut columns' });
  }
  if (m.amount !== undefined && (m.moneyIn !== undefined || m.moneyOut !== undefined)) {
    issues.push({ field: 'mapping.amount', message: 'give either amount, or moneyIn/moneyOut, not both' });
  }
  if (m.hasHeader === false) {
    for (const key of ['date', 'amount', 'moneyIn', 'moneyOut', 'description', 'reference'] as const) {
      if (typeof m[key] === 'string') {
        issues.push({ field: `mapping.${key}`, message: 'without a header row, columns must be 0-based indexes' });
      }
    }
  }
  if (m.invertSign && m.amount === undefined) {
    issues.push({ field: 'mapping.invertSign', message: 'applies only to a signed amount column' });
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
    'Import a bank statement from CSV text into a Bank or Cash account, with a column mapping (date; a signed amount column or moneyIn/moneyOut; optional description and reference). Every row is checked first; if any row is invalid nothing is imported and the error lists the bad rows. Each line is identified by its account, date, amount, description, reference and how many identical lines precede it in the file, so importing the same lines again creates nothing: they are returned as duplicates (a new statement is created only for new lines). Posts nothing to the ledger. Then: list_unreconciled_bank_lines, suggest_matches, reconcile_bank_line.',
  input: importInput,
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
    if (args.layout) {
      if (args.mapping)
        throw fieldError('mapping', 'give a mapping or a layout, not both');
      const normalized = normalizeStatement(
        args.layout,
        parseCsv(args.content),
        (currency) =>
          getCurrencyMinorUnit(currency ?? accountCurrency)?.decimals ?? 2
      );
      if ('error' in normalized) throw fieldError('content', normalized.error);
      layout = normalized;
      if (normalized.currency && normalized.currency !== accountCurrency) {
        throw fieldError(
          'account',
          `the statement is in ${normalized.currency}; account ${account} is in ${accountCurrency}`
        );
      }
      content = normalized.content;
      mapping = normalized.mapping;
      openingBalance ??= normalized.openingBalance ?? undefined;
      closingBalance ??= normalized.closingBalance ?? undefined;
    } else {
      mapping = mappingOf(args);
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

    if (args.dryRun) {
      const lines = await bankCall(() =>
        Promise.resolve(parseBankCsv(content, mapping))
      );
      return {
        result: {
          dryRun: true,
          account,
          currency: accountCurrency,
          ...layoutInfo,
          linesInFile: lines.length,
          lines,
        },
        reference: null,
      };
    }
    // Core's bank statements are in the company currency (amounts rounded
    // to its minor unit), so a USD or EUR statement cannot be stored
    // faithfully yet.
    if (accountCurrency !== companyCurrency(fyo)) {
      throw fieldError(
        'account',
        `account ${account} is in ${accountCurrency}; bank lines are kept in ${companyCurrency(
          fyo
        )} only (models/bank/bankStatement.ts), so a ${accountCurrency} statement is not imported and the account is not reconciled here yet. Read its lines with dryRun and book each one with create_draft_journal_entry (the ${accountCurrency} amount and the rate printed on the bank advice).`,
        'BUSINESS_RULE_VIOLATION',
        {
          bankCode: 'BANK_FOREIGN_CURRENCY_STATEMENT',
          currency: accountCurrency,
        }
      );
    }

    const result = await bankCall(() =>
      importBankStatementCsv(fyo, {
        account,
        content,
        mapping,
        source: args.source,
        openingBalance,
        closingBalance,
      })
    );

    return {
      result: {
        statement: result.statement,
        account,
        linesInFile: result.lines,
        created: result.created.length,
        duplicates: result.duplicates.length,
        createdLines: result.created,
        duplicateLines: result.duplicates,
        ...layoutInfo,
        postedToLedger: false,
      },
      reference: result.statement ? { schemaName: BANK_STATEMENT, name: result.statement } : null,
    };
  },
};

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

const listInput = s.object({
  account: s.optional(s.string({ max: 200, description: 'Bank or Cash account.' })),
  statement: s.optional(s.string({ max: 200, description: 'Statement name from import_bank_statement, e.g. "BST-…".' })),
  limit: s.optional(s.int({ min: 1, max: 5000, description: 'Default 500.' })),
});

export const listUnreconciledBankLinesTool: ReadTool = {
  name: 'list_unreconciled_bank_lines',
  kind: 'read',
  description:
    'Bank statement lines not reconciled yet, oldest first: status Unreconciled (nothing tied to it) or Drafted (a draft Payment/JournalEntry was made from it with create_draft_from_bank_line; post that draft, then reconcile the line to it). Amounts are signed: + money in, - money out.',
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const filters: { account?: string; statement?: string } = {};
    if (input.account) filters.account = input.account;
    if (input.statement) filters.statement = input.statement;
    const lines = await listUnreconciledBankLines(ctx.fyo, filters);
    const limit = input.limit ?? 500;
    const total = lines.reduce((sum, l) => sum.add(l.amount), ctx.fyo.pesa(0));
    return {
      count: lines.length,
      truncated: lines.length > limit,
      netAmount: moneyToString(total),
      lines: lines.slice(0, limit).map(serializeLine),
    };
  },
};

const suggestInput = s.object({
  line: s.string({ max: 200, description: 'Bank line name, e.g. "BSL-…".' }),
  windowDays: s.optional(
    s.int({ min: 0, max: 31, description: `Days either side of the line date to search. Default ${MATCH_WINDOW_DAYS}.` })
  ),
});

export const suggestMatchesTool: ReadTool = {
  name: 'suggest_matches',
  kind: 'read',
  description: `Posted Payments and JournalEntries a bank line can be reconciled to: same bank account, same signed amount, dated within windowDays (default ${MATCH_WINDOW_DAYS}) of the line, not cleared by another line. Best first: reference matches, then nearest date. A document dated earlier (e.g. a cheque cleared weeks later) can still be reconciled: look wider with windowDays. Empty: post the missing payment (create_draft_payment against the invoice, or create_draft_from_bank_line), then reconcile.`,
  input: suggestInput,
  async run(ctx, input: InferShape<typeof suggestInput.shape>) {
    const line = await bankCall(() => getBankLine(ctx.fyo, input.line));
    const windowDays = input.windowDays ?? MATCH_WINDOW_DAYS;
    const candidates = await bankCall(() => suggestMatches(ctx.fyo, line.name, windowDays));
    return {
      line: serializeLine(line),
      windowDays,
      candidates: candidates.map((c) => ({
        schemaName: c.schemaName,
        name: c.name,
        date: c.date,
        amount: moneyToString(c.amount),
        party: c.party,
        reference: c.reference,
        dayDistance: c.dayDistance,
        referenceMatches: c.referenceMatches,
        withinReconcileWindow: c.dayDistance <= MATCH_WINDOW_DAYS,
      })),
    };
  },
};

const reconciliationInput = s.object({
  statement: s.string({ max: 200, description: 'Statement name from import_bank_statement, e.g. "BST-…".' }),
});

export const getBankReconciliationTool: ReadTool = {
  name: 'get_bank_reconciliation',
  kind: 'read',
  description:
    "The bank account's ledger balance at the statement's last date against the statement's closing balance, with the reconciling items: statement lines not reconciled yet (on the statement, not in the books) and posted bank movements no line clears (in the books, not on the statement) from the first imported line on. difference = ledgerBalance - (statementBalance - unreconciled lines + uncleared documents); 0 when the books and the bank agree. reconciled is true only when difference is 0. openingDifference explains a difference from before the account's first imported line (e.g. a cheque written before the first statement and not yet reconciled; candidates lists the likely documents); it is not added into difference. statementBalance, difference and reconciled are null when the statement was imported without balances.",
  input: reconciliationInput,
  async run(ctx, input: InferShape<typeof reconciliationInput.shape>) {
    const { fyo } = ctx;
    if (!(await loadRaw(fyo, BANK_STATEMENT, input.statement))) {
      throw new AgentToolError('NOT_FOUND', `statement: ${BANK_STATEMENT} "${input.statement}" does not exist`, {
        field: 'statement',
      });
    }
    const r = await getBankReconciliation(fyo, input.statement);
    return {
      statement: input.statement,
      account: r.account,
      date: r.date,
      ledgerBalance: moneyToString(r.ledgerBalance),
      statementBalance: r.statementBalance ? moneyToString(r.statementBalance) : null,
      difference: r.difference ? moneyToString(r.difference) : null,
      reconciled: r.difference ? r.difference.isZero() : null,
      openingDifference: r.openingDifference
        ? {
            date: r.openingDifference.date,
            ledgerBefore: moneyToString(r.openingDifference.ledgerBefore),
            statementOpening: moneyToString(r.openingDifference.statementOpening),
            clearedSince: moneyToString(r.openingDifference.clearedSince),
            amount: moneyToString(r.openingDifference.amount),
            candidates: r.openingDifference.candidates.map((d) => ({ ...d, amount: moneyToString(d.amount) })),
          }
        : null,
      unreconciledLines: r.unreconciledLines.map((l) => ({ ...l, amount: moneyToString(l.amount) })),
      unclearedDocuments: r.unclearedDocuments.map((d) => ({ ...d, amount: moneyToString(d.amount) })),
    };
  },
};

/* ------------------------------------------------------------------ */
/* reconcile_bank_line                                                 */
/* ------------------------------------------------------------------ */

const reconcileInput = s.object({
  ...writeFields,
  line: s.string({ max: 200, description: 'Bank line name, e.g. "BSL-…".' }),
  payment: s.optional(s.string({ max: 200, description: 'A posted Payment to reconcile the line to. Give payment or journalEntry, not both.' })),
  journalEntry: s.optional(s.string({ max: 200, description: 'A posted JournalEntry to reconcile the line to.' })),
});

export const reconcileBankLineTool: WriteTool = {
  name: 'reconcile_bank_line',
  kind: 'write',
  description: `Reconcile a bank line to one posted Payment or JournalEntry (see suggest_matches): same bank account, same signed amount, dated any time before the line or up to ${MATCH_WINDOW_DAYS} days after it, and not cleared by another line. Posts nothing and writes nothing to the document: the line is the record (clearedOn = the line date, the day the bank cleared it; who = agentId; why = reason). Reconciling the line to the same document again changes nothing (changed: false); to another document is refused (CONFLICT). To undo it, unreconcile_bank_line.`,
  input: reconcileInput,
  async run(ctx, input: InferShape<typeof reconcileInput.shape>) {
    const { fyo } = ctx;
    if (!!input.payment === !!input.journalEntry) {
      throw validationError([{ field: 'payment', message: 'give exactly one of payment or journalEntry' }]);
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
        line: serializeLine(line),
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
  line: s.string({ max: 200, description: 'A Reconciled bank line name, e.g. "BSL-…".' }),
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
      unreconcileBankLine(fyo, input.line, { by: input.agentId, reason: input.reason })
    );
    const line = await getBankLine(fyo, result.line);
    return {
      result: {
        line: serializeLine(line),
        unreconciledFrom: result.schemaName ? { schemaName: result.schemaName, name: result.name } : null,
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
  line: s.string({ max: 200, description: 'An Unreconciled bank line name, e.g. "BSL-…".' }),
  type: s.enum(
    [PAYMENT, JOURNAL_ENTRY] as const,
    'Payment: money from a customer / to a supplier, on account (not against an invoice; to pay an invoice use create_draft_payment instead). JournalEntry: any other movement (bank charges, interest, transfers), against `account`.'
  ),
  party: s.optional(s.string({ max: 200, description: 'type Payment: the customer (money in) or supplier (money out). Required for Payment.' })),
  partyAccount: s.optional(
    s.string({ max: 200, description: "type Payment: the Receivable/Payable account. Default: the party's default." })
  ),
  paymentMethod: s.optional(s.string({ max: 200, description: 'type Payment: e.g. "Bank", "Transfer".' })),
  account: s.optional(
    s.string({
      max: 200,
      description: 'type JournalEntry: the other side of the bank movement (an expense, income, or another bank account). Required for JournalEntry.',
    })
  ),
  entryType: s.optional(s.string({ max: 100, description: 'type JournalEntry: default "Bank Entry".' })),
});

type DraftArgs = InferShape<typeof draftInput.shape>;

async function checkDraftArgs(fyo: Fyo, args: DraftArgs) {
  const issues: FieldIssue[] = [];
  const onlyFor = (field: keyof DraftArgs, type: string) => {
    if (args[field] !== undefined && args.type !== type) {
      issues.push({ field, message: `applies only to type ${type}` });
    }
  };
  onlyFor('party', PAYMENT);
  onlyFor('partyAccount', PAYMENT);
  onlyFor('paymentMethod', PAYMENT);
  onlyFor('account', JOURNAL_ENTRY);
  onlyFor('entryType', JOURNAL_ENTRY);

  if (args.type === PAYMENT) {
    if (!args.party) {
      issues.push({ field: 'party', message: 'required for type Payment' });
    } else {
      const party = await loadRaw(fyo, 'Party', args.party);
      if (!party) issues.push({ field: 'party', message: `Party "${args.party}" does not exist` });
      else assertCompanyCurrency(fyo, party.currency, 'party');
    }
    if (args.paymentMethod && !(await loadRaw(fyo, 'PaymentMethod', args.paymentMethod))) {
      issues.push({ field: 'paymentMethod', message: `PaymentMethod "${args.paymentMethod}" does not exist` });
    }
  }

  const ledgerAccount = args.type === PAYMENT ? args.partyAccount : args.account;
  const ledgerField = args.type === PAYMENT ? 'partyAccount' : 'account';
  if (args.type === JOURNAL_ENTRY && !args.account) {
    issues.push({ field: 'account', message: 'required for type JournalEntry' });
  }
  if (ledgerAccount) {
    const account = await loadRaw(fyo, 'Account', ledgerAccount);
    if (!account) issues.push({ field: ledgerField, message: `Account "${ledgerAccount}" does not exist` });
    else if (account.isGroup) issues.push({ field: ledgerField, message: `Account "${ledgerAccount}" is a group account` });
  }

  if (issues.length) throw validationError(issues);
}

async function describeDraft(fyo: Fyo, schemaName: string, name: string) {
  const doc = await loadDoc(fyo, schemaName, name, 'line');
  return schemaName === PAYMENT ? await draftResult(fyo, doc) : await serializeJournalEntry(fyo, doc);
}

export const createDraftFromBankLineTool: WriteTool = {
  name: 'create_draft_from_bank_line',
  kind: 'write',
  description:
    'For a bank line nothing matches: create a DRAFT Payment (type Payment, on account, for a party) or JournalEntry (type JournalEntry, bank against `account`) for the line\'s date and amount. Posts nothing; the line becomes Drafted. To finish: request_approval for the draft, the approver approves it, submit_document, then reconcile_bank_line { line, payment | journalEntry }. A line that already has a draft returns that draft (created: false); asking for a different kind of draft is refused (CONFLICT).',
  input: draftInput,
  async run(ctx, args: DraftArgs, call) {
    const { fyo } = ctx;

    if (call.reference && (await loadRaw(fyo, call.reference.schemaName, call.reference.name))) {
      const line = await getBankLine(fyo, args.line);
      return {
        result: {
          line: serializeLine(line),
          created: false,
          draft: await describeDraft(fyo, call.reference.schemaName, call.reference.name),
        },
        reference: call.reference,
      };
    }

    await checkDraftArgs(fyo, args);
    const existing = await bankCall(() => getBankLine(fyo, args.line));
    if (existing.status === 'Drafted') {
      const schemaName = existing.payment ? PAYMENT : JOURNAL_ENTRY;
      const name = (existing.payment ?? existing.journalEntry) as string;
      const raw = await loadRaw(fyo, schemaName, name);
      if (raw) {
        const mismatch =
          schemaName !== args.type
            ? `it is a ${schemaName}`
            : schemaName === PAYMENT && raw.party !== args.party
            ? `it is for party ${String(raw.party)}`
            : null;
        if (mismatch) {
          throw conflict(
            `line: bank line ${existing.name} already has draft ${schemaName} ${name}; ${mismatch}. Nothing was created.`,
            { field: 'line', bankCode: 'BANK_LINE_ALREADY_DRAFTED', schemaName, name }
          );
        }
      }
    }

    const result = await bankCall(() =>
      createDraftFromBankLine(
        fyo,
        args.line,
        args.type === PAYMENT
          ? { type: 'Payment', party: args.party!, account: args.partyAccount, paymentMethod: args.paymentMethod }
          : { type: 'JournalEntry', account: args.account!, entryType: args.entryType }
      )
    );
    await call.attach(result.schemaName, result.name);
    const line = await getBankLine(fyo, result.line);

    return {
      result: {
        line: serializeLine(line),
        created: result.created,
        draft: await describeDraft(fyo, result.schemaName, result.name),
      },
      reference: { schemaName: result.schemaName, name: result.name },
    };
  },
};

/**
 * The Bank or Cash account a statement is for, given by name or TT133 code
 * (`1121-01`), and its currency. Checked here, so dryRun refuses an account
 * that does not exist or cannot hold a statement, as the import does.
 */
async function bankAccountOf(
  fyo: Fyo,
  value: string
): Promise<{ name: string; currency: string }> {
  const res = await resolveAccountRef(fyo, value);
  if (!res.ok) {
    const bankCode = /is a group/.test(res.message)
      ? 'BANK_ACCOUNT_INVALID'
      : 'BANK_ACCOUNT_NOT_FOUND';
    throw fieldError('account', res.message, 'VALIDATION_ERROR', { bankCode });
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
