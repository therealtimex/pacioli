/**
 * Pacioli agent tools: error contract.
 *
 * Every failure an agent sees carries a stable `code`, a human/LLM readable
 * `message` and, where it applies, `details.field` (or `details.issues[]`)
 * naming the offending input path, e.g. `items[2].rate`.
 */
import { IndivisibleError } from 'models/cooperative/indivisible';
import { DistributionError } from 'models/cooperative/distribution';
import { OpeningStockError } from 'models/openings/openingStock';
import { MemberTransactionError } from 'models/cooperative/memberTransaction';
import {
  DATABASE_ERROR_MESSAGE,
  FILE_BUSY,
  FILE_BUSY_MESSAGE,
  isFileBusy,
  isRawDatabaseError,
  NotSavedError,
} from 'utils/sqlError';
import type { FieldRule } from './fieldRules';
import {
  BaseError,
  ConflictError,
  DuplicateEntryError,
  LinkValidationError,
  MandatoryError,
  NotFoundError,
  ValidationError,
  ValueError,
} from 'fyo/utils/errors';
import { ForeignCurrencyError } from 'models/baseModels/JournalEntry/foreignCurrency';
import { JournalPartyError } from 'models/baseModels/JournalEntry/journalParty';
import { JournalReferenceError } from 'models/baseModels/JournalEntry/journalReference';
import { RefundTiedError } from 'models/baseModels/JournalEntry/journalRefunds';
import { JournalLinkError } from 'models/baseModels/JournalEntry/journalLinks';
import { BankError } from 'models/bank/errors';
import { PostingRefusedError } from 'models/posting/gate';
import { PeriodLockError } from 'models/closing/periodLock';
import { ClosingError } from 'models/closing/yearEnd';
import { HouseholdOwnerMoneyError } from 'models/regionalModels/vn/householdOwnerMoney';
import { RemittanceError } from 'models/regionalModels/vn/profitRemittance';
import { DiscountAccountMissingError } from 'models/baseModels/Invoice/discountAccount';
import { GroupAccountError } from 'models/Transactional/groupAccounts';
import { ExportError } from 'models/regionalModels/in/exports';
import { DimensionError } from 'models/baseModels/CostCenter/dimensions';
import { HoaError } from 'models/hoa/errors';
import { GrantError } from 'models/foundation/errors';
import { SgGstError } from 'models/baseModels/Invoice/singaporeInvoice';
import { ImportVatTemplateError } from 'models/baseModels/Tax/importVat';
import { TaxSideError } from 'models/baseModels/Tax/wrongSide';
import { RestrictionError } from 'models/baseModels/DonorRestriction/restrictions';
import {
  EInvoiceAdjustError,
  EInvoiceCancelError,
} from 'models/einvoice/einvoiceBlock';

/**
 * #42 P4: `${table}[${line}].${field}` of a line's DimensionError, else
 * null. A journal entry's table (`accounts`) is named as every tool that
 * drafts one names it, `lines`, so a refusal at save, at the request and at
 * submit name the line alike (verifier-2 r90 note 1, r91 note).
 */
export function dimensionPath(err: DimensionError): string | null {
  if (!err.table || err.line === undefined || !err.field) return null;
  const table = err.table === 'accounts' ? 'lines' : err.table;
  return `${table}[${err.line}].${err.field}`;
}
import type { ExportCode } from 'models/regionalModels/in/exports';

/** #52: the input field each export refusal is about. */
export const EXPORT_FIELDS: Record<ExportCode, string> = {
  EXPORT_ADDRESS_NOT_FOREIGN: 'gstExport',
  EXPORT_TAX_MISMATCH: 'gstExport',
  EXPORT_LUT_MISSING: 'gstExport',
  EXPORT_RETURN_MISMATCH: 'gstExport',
  SHIPPING_BILL_EXISTS: 'salesInvoice',
  SHIPPING_BILL_INVOICE_INVALID: 'salesInvoice',
  SHIPPING_BILL_PORT_CODE_INVALID: 'portCode',
  SHIPPING_BILL_ON_INVOICE: 'name',
};

export type AgentToolErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'TOOL_NOT_FOUND'
  | 'NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'FORBIDDEN'
  | 'UNAUTHORIZED'
  // #65: a cashier's sign-in where it may not go, or one revoked/unknown.
  | 'CASHIER_NOT_ALLOWED'
  | 'CASHIER_TOKEN_INVALID'
  // #95: a viewer's or a named approver's sign-in where it may not go, or
  // one revoked/unknown; the owner key's name rule; a read not recorded.
  | 'VIEWER_NOT_ALLOWED'
  | 'VIEWER_TOKEN_INVALID'
  | 'APPROVER_TOKEN_INVALID'
  // Issue 414: an approver's browser before the owner said that it is them; and
  // at the post, what such a person approved before.
  | 'APPROVER_NOT_CONFIRMED'
  | 'APPROVAL_WAITS_FOR_OWNER'
  // Issue 365: a person's sign-in that the owner's key didn't sign.
  | 'SIGN_IN_UNVERIFIED'
  // Issue 414: a name and a password that don't fit, or too many tries; the
  // owner's browser that ended; what only the approver key itself does.
  | 'SIGN_IN_REFUSED'
  | 'SIGN_IN_WAIT'
  | 'OWNER_SIGN_IN_ENDED'
  | 'KEY_ITSELF'
  | 'PASSWORD_AGAIN'
  | 'OWNER_ONLY'
  | 'APPROVER_NAME_MISMATCH'
  | 'READ_NOT_RECORDED'
  | 'PAYLOAD_TOO_LARGE'
  | 'CONFLICT'
  // Issue 376: this company file is a copy (agent-tools/companyCopy.ts).
  | 'COMPANY_COPY_READ_ONLY'
  | 'COMPANY_COPY_SENDS_NOTHING'
  // Issue 310: whom the agent may ask.
  | 'CONTACT_NOT_APPROVED'
  | 'NOT_THEIR_TRANSACTION'
  | 'QUESTION_HAS_FORBIDDEN'
  | 'ASKING_STOPPED'
  | 'OUTSIDE_HOURS'
  | 'DAY_LIMIT'
  | 'NOT_YOUR_CHANNEL'
  | 'MESSAGE_EXPIRED'
  | 'OUTCOME_REPORTED'
  | 'REMINDER_REFUSED'
  | 'ANSWER_SINCE_APPROVAL'
  | 'OUTCOME_UNKNOWN'
  | 'STANDS_FOR_MANY'
  | 'COPY_ASKS_NOBODY'
  | 'RESTORED_ASKS_NOBODY'
  | 'COMPANY_COPY_PASSKEYS_IN_BOOKS'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'IDEMPOTENCY_IN_PROGRESS'
  | 'IDEMPOTENCY_INCOMPLETE'
  | 'BUSINESS_RULE_VIOLATION'
  | 'APPROVAL_REQUIRED'
  | 'APPROVAL_PENDING'
  | 'APPROVAL_REJECTED'
  /** Issue 268: a person withdrew it before it posted. */
  | 'APPROVAL_WITHDRAWN'
  | 'APPROVAL_STALE'
  | 'APPROVAL_INVALID'
  | 'APPROVAL_RULES_UNVERIFIED'
  | 'APPROVAL_RULES_NOT_MET'
  | 'RULE_NOT_MET'
  | 'PASSKEY_REQUIRED'
  | 'APPROVER_SURFACE_DISABLED'
  | 'SELF_APPROVAL_REFUSED'
  | 'SECOND_APPROVER_REQUIRED'
  | 'POSTING_REFUSED'
  | 'PERIOD_LOCKED'
  | 'ACCOUNT_DISABLED'
  | 'SERVICE_UNAVAILABLE'
  | 'EXECUTION_ERROR';

export interface FieldIssue {
  field: string;
  /** The agent's sentence. */
  message: string;
  /**
   * agent r222 (Product/UX on ui r175): a stable code a page words the
   * refusal from, in its own language, with `params`; the agent keeps
   * `message`. Only on the refusals that have one.
   */
  code?: string;
  params?: Record<string, string | number | null>;
  /** Issue 381: the kinds of account that may be named here. */
  allowed?: string[];
  /**
   * Task vf1 (issue 153): which input rule the value broke, for a page to
   * say it in the owner's language; its bounds are in `params`. Set by the
   * input check (spec.ts) and a few handwritten refusals; `message` stays
   * the agent's sentence.
   */
  rule?: FieldRule;
}

export { FIELD_RULES } from './fieldRules';
export type { FieldRule } from './fieldRules';

export class AgentToolError extends Error {
  constructor(
    public readonly code: AgentToolErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AgentToolError';
  }

  toJSON() {
    return { code: this.code, error: this.message, details: this.details };
  }
}

export function fieldError(
  field: string,
  message: string,
  code: AgentToolErrorCode = 'VALIDATION_ERROR',
  extra: Record<string, unknown> = {}
) {
  return new AgentToolError(code, `${field}: ${message}`, {
    field,
    issues: [{ field, message }],
    ...extra,
  });
}

export function validationError(issues: FieldIssue[]) {
  const message = issues.map((i) => `${i.field}: ${i.message}`).join('; ');
  return new AgentToolError('VALIDATION_ERROR', message, {
    field: issues[0]?.field,
    issues,
  });
}

const APPROVAL_CODES = [
  'APPROVAL_REQUIRED',
  'APPROVAL_PENDING',
  'APPROVAL_REJECTED',
  'APPROVAL_WITHDRAWN',
  'APPROVAL_STALE',
  'APPROVAL_INVALID',
  'APPROVAL_RULES_UNVERIFIED',
  'APPROVAL_RULES_NOT_MET',
  // Issue 414: approved, and it waits for the owner to confirm the approver.
  'APPROVAL_WAITS_FOR_OWNER',
  'PASSKEY_REQUIRED',
  'APPROVER_SURFACE_DISABLED',
  'SECOND_APPROVER_REQUIRED',
  'CONFLICT',
  'POSTING_REFUSED',
] as const;

export function httpStatusFor(code: AgentToolErrorCode): number {
  switch (code) {
    case 'BAD_REQUEST':
    case 'VALIDATION_ERROR':
      return 400;
    case 'UNAUTHORIZED':
    case 'CASHIER_TOKEN_INVALID':
    case 'VIEWER_TOKEN_INVALID':
    case 'APPROVER_TOKEN_INVALID':
    case 'SIGN_IN_UNVERIFIED':
    case 'SIGN_IN_REFUSED':
    case 'OWNER_SIGN_IN_ENDED':
      return 401;
    case 'SIGN_IN_WAIT':
      return 429;
    case 'FORBIDDEN':
    case 'CASHIER_NOT_ALLOWED':
    case 'VIEWER_NOT_ALLOWED':
    case 'OWNER_ONLY':
    case 'KEY_ITSELF':
    case 'PASSWORD_AGAIN':
    case 'APPROVER_NAME_MISMATCH':
    case 'APPROVER_NOT_CONFIRMED':
      return 403;
    case 'TOOL_NOT_FOUND':
    case 'NOT_FOUND':
      return 404;
    case 'METHOD_NOT_ALLOWED':
      return 405;
    case 'CONFLICT':
    case 'COMPANY_COPY_READ_ONLY':
    case 'COMPANY_COPY_SENDS_NOTHING':
    case 'CONTACT_NOT_APPROVED':
    case 'NOT_THEIR_TRANSACTION':
    case 'QUESTION_HAS_FORBIDDEN':
    case 'ASKING_STOPPED':
    case 'OUTSIDE_HOURS':
    case 'DAY_LIMIT':
    case 'NOT_YOUR_CHANNEL':
    case 'MESSAGE_EXPIRED':
    case 'OUTCOME_REPORTED':
    case 'REMINDER_REFUSED':
    case 'ANSWER_SINCE_APPROVAL':
    case 'OUTCOME_UNKNOWN':
    case 'STANDS_FOR_MANY':
    case 'COPY_ASKS_NOBODY':
    case 'RESTORED_ASKS_NOBODY':
    case 'COMPANY_COPY_PASSKEYS_IN_BOOKS':
    case 'IDEMPOTENCY_KEY_REUSED':
    case 'IDEMPOTENCY_IN_PROGRESS':
    case 'IDEMPOTENCY_INCOMPLETE':
    case 'APPROVAL_PENDING':
    case 'APPROVAL_WAITS_FOR_OWNER':
    case 'APPROVAL_REJECTED':
    case 'APPROVAL_WITHDRAWN':
    case 'APPROVAL_STALE':
    case 'APPROVAL_RULES_NOT_MET':
    case 'POSTING_REFUSED':
    case 'PERIOD_LOCKED':
    case 'ACCOUNT_DISABLED':
      return 409;
    case 'APPROVAL_REQUIRED':
      return 428;
    case 'APPROVAL_INVALID':
    case 'APPROVAL_RULES_UNVERIFIED':
    case 'RULE_NOT_MET':
    case 'PASSKEY_REQUIRED':
    case 'SELF_APPROVAL_REFUSED':
    case 'SECOND_APPROVER_REQUIRED':
      return 403;
    case 'PAYLOAD_TOO_LARGE':
      return 413;
    case 'BUSINESS_RULE_VIOLATION':
      return 422;
    case 'SERVICE_UNAVAILABLE':
    case 'APPROVER_SURFACE_DISABLED':
    case 'READ_NOT_RECORDED':
      return 503;
    default:
      return 500;
  }
}

/**
 * The core bank model's BankError codes (models/bank) and the agent error
 * they become; the core code stays in details.bankCode.
 */
export const BANK_CODES: Record<
  string,
  { code: AgentToolErrorCode; field: string }
> = {
  BANK_LINE_NOT_FOUND: { code: 'NOT_FOUND', field: 'line' },
  BANK_ACCOUNT_NOT_FOUND: { code: 'VALIDATION_ERROR', field: 'account' },
  BANK_ACCOUNT_INVALID: { code: 'VALIDATION_ERROR', field: 'account' },
  BANK_EMPTY_STATEMENT: { code: 'VALIDATION_ERROR', field: 'content' },
  BANK_TARGET_REQUIRED: { code: 'VALIDATION_ERROR', field: 'payment' },
  BANK_CALLER_REQUIRED: { code: 'VALIDATION_ERROR', field: 'reason' },
  BANK_LINE_ALREADY_RECONCILED: { code: 'CONFLICT', field: 'line' },
  BANK_DOCUMENT_ALREADY_RECONCILED: { code: 'CONFLICT', field: 'payment' },
  BANK_NO_MATCH: { code: 'BUSINESS_RULE_VIOLATION', field: 'payment' },
  // The same lines imported again with other balances.
  BANK_STATEMENT_CONFLICT: { code: 'CONFLICT', field: 'closingBalance' },
  // cancel of a Payment / JournalEntry that a reconciled line clears.
  BANK_DOCUMENT_RECONCILED: { code: 'CONFLICT', field: 'name' },
  // Spike 05 core WP1.1: foreign-currency statements and drafts.
  BANK_CURRENCY_MISMATCH: { code: 'VALIDATION_ERROR', field: 'currency' },
  BANK_EXCHANGE_RATE_REQUIRED: {
    code: 'VALIDATION_ERROR',
    field: 'exchangeRate',
  },
  BANK_EXCHANGE_RATE_INVALID: {
    code: 'VALIDATION_ERROR',
    field: 'exchangeRate',
  },
  BANK_EXCHANGE_RATE_NOT_ALLOWED: {
    code: 'VALIDATION_ERROR',
    field: 'exchangeRate',
  },
  BANK_FOREIGN_LINE_NEEDS_JOURNAL: {
    code: 'BUSINESS_RULE_VIOLATION',
    field: 'type',
  },
  BANK_COUNTER_ACCOUNT_FOREIGN: {
    code: 'BUSINESS_RULE_VIOLATION',
    field: 'account',
  },
  // Spike 05 core WP1.4: the party account of a draft payment.
  BANK_PARTY_ACCOUNT_INVALID: {
    code: 'VALIDATION_ERROR',
    field: 'partyAccount',
  },
  BANK_PARTY_ACCOUNT_NOT_FOUND: {
    code: 'VALIDATION_ERROR',
    field: 'partyAccount',
  },
  /** Several, and nothing says which is this party's. */
  BANK_PARTY_ACCOUNT_NEEDED: {
    code: 'VALIDATION_ERROR',
    field: 'partyAccount',
  },
  // Issue 271: a party that is both a customer and a supplier.
  BANK_PARTY_SIDE_NEEDED: { code: 'VALIDATION_ERROR', field: 'partyAccount' },
  PARTY_ROLE_MISMATCH: { code: 'BUSINESS_RULE_VIOLATION', field: 'party' },
  PARTY_NOT_FOUND: { code: 'VALIDATION_ERROR', field: 'party' },
};

export function bankToolError(error: BankError, fieldOverride?: string) {
  const known = BANK_CODES[error.code] ?? {
    code: 'BUSINESS_RULE_VIOLATION' as const,
    field: 'line',
  };
  const field = fieldOverride ?? known.field;
  const message = cleanMessage(error.message);
  return new AgentToolError(known.code, `${field}: ${message}`, {
    field,
    bankCode: error.code,
    issues: [{ field, message }],
  });
}

/** Issue 254: the agent's step for a missing discount account. */
export const SET_DISCOUNT_ACCOUNT =
  'Set one with update_accounting_settings { discountAccount }.';

/**
 * Translate errors thrown by fyo/models into the agent error contract. The
 * core's own message is kept verbatim: it is the business rule that refused
 * the operation.
 */
export function toAgentToolError(err: unknown): AgentToolError {
  if (err instanceof AgentToolError) {
    return err;
  }

  // Pacioli (Spike 04 r2): raw SQL text is logged, never returned.
  if (isRawDatabaseError(err)) {
    // eslint-disable-next-line no-console
    console.error('[pacioli] database error', err);
    const busy = isFileBusy(err);
    return new AgentToolError(
      'EXECUTION_ERROR',
      busy ? FILE_BUSY_MESSAGE : DATABASE_ERROR_MESSAGE,
      { coreError: 'DatabaseError', ...(busy ? { coreCode: FILE_BUSY } : {}) }
    );
  }

  const message = cleanMessage(
    err instanceof Error ? err.message : String(err)
  );
  // A core error's own code (e.g. STATED_VAT_OUT_OF_BOUNDS) goes in details.
  const coreCode = (err as { code?: unknown })?.code;
  const core = {
    coreError: (err as Error)?.name ?? typeof err,
    ...(typeof coreCode === 'string' ? { coreCode } : {}),
  };

  if (err instanceof PostingRefusedError) {
    // The posting gate refused (models/posting/gate.ts). Approval codes keep
    // their meaning; the core's own codes (POSTING_GATE_MISSING, ...) are
    // POSTING_REFUSED with the core code in details.
    const details = {
      ...core,
      ...err.extra,
      field: 'name',
      postingCode: err.code,
      schemaName: err.schemaName,
      documentName: err.documentName,
      action: err.action,
      contentHash: err.contentHash,
      gateId: err.gateId,
    };
    const code = (APPROVAL_CODES as readonly string[]).includes(err.code)
      ? (err.code as AgentToolErrorCode)
      : err.code === 'PERIOD_LOCKED'
      ? 'PERIOD_LOCKED'
      : err.code === 'ACCOUNT_DISABLED'
      ? 'ACCOUNT_DISABLED'
      : 'POSTING_REFUSED';
    return new AgentToolError(code, message, details);
  }

  if (err instanceof BankError) {
    return bankToolError(err);
  }

  // Spike 08 r3 (#35): the period lock and year-end closing.
  if (err instanceof PeriodLockError) {
    const code: AgentToolErrorCode =
      err.code === 'PERIOD_LOCKED' ? 'PERIOD_LOCKED' : 'VALIDATION_ERROR';
    return new AgentToolError(code, message, { ...core, periodCode: err.code });
  }

  // Task c113 items 4-5: an indivisible asset's account credited in an
  // entry naming a member (createDraftJournalEntry), with its row, assets,
  // words and next step.
  if (
    err instanceof IndivisibleError &&
    err.code === 'INDIVISIBLE_ACCOUNT_TO_MEMBER'
  ) {
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
      ...core,
      ...(err.more ?? {}),
    });
  }

  // #113 C4 (task i113): a cooperative's income distribution refused.
  if (err instanceof DistributionError) {
    return new AgentToolError(
      err.code === 'DISTRIBUTION_YEAR'
        ? 'VALIDATION_ERROR'
        : 'BUSINESS_RULE_VIOLATION',
      message,
      { ...core, ...(err.more ?? {}), reason: err.code }
    );
  }

  // Task vn12 (issue 116): the entry that takes opening stock out no longer
  // matches the opening.
  if (err instanceof OpeningStockError) {
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
      ...core,
      ...(err.more ?? {}),
      reason: err.code,
    });
  }

  // #113 C5 (task m113): a cooperative's invoice marked "with a member"
  // for a party who isn't an official member that day (C2's refusal), with
  // its code and params for a page to word it (as agent r222).
  if (err instanceof MemberTransactionError) {
    const more = err.more ?? {};
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
      ...core,
      ...more,
      field: 'memberTransaction',
      reason: err.code,
      params: {
        party: (more.party as string) ?? null,
        date: (more.date as string) ?? null,
        memberKind: (more.memberKind as string | null) ?? null,
      },
    });
  }

  // #111 P5 (core2 r185): a profit remittance held until its year allows it.
  if (err instanceof RemittanceError) {
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
      ...core,
      ...(err.more ?? {}),
      reason: err.code,
    });
  }

  // Issue 138 (task vn9): a household owner's own money: the kind is fixed,
  // the entry isn't what its kind says, or the account is closed or missing.
  if (err instanceof HouseholdOwnerMoneyError) {
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
      ...core,
      ...(err.more ?? {}),
      reason: err.code,
    });
  }

  if (err instanceof ClosingError) {
    const more: Record<string, unknown> = err.more ?? {};
    const code: AgentToolErrorCode =
      err.code === 'CLOSING_DRAFT_EXISTS' ||
      err.code === 'CLOSING_NOTHING_TO_CLOSE'
        ? 'CONFLICT'
        : err.code === 'CLOSING_ACCOUNT_NOT_MAPPED' ||
          // core r100: the VN year start's order, stale amount and lock.
          err.code.startsWith('CLOSING_YEAR_START_') ||
          // #100 P2: the partners missing or late, a stale split.
          err.code.startsWith('CLOSING_PARTNERS_') ||
          err.code === 'CLOSING_PARTNER_SPLIT_STALE' ||
          // core r124: a close drafted before the year changed.
          err.code === 'CLOSING_ENTRY_STALE'
        ? 'BUSINESS_RULE_VIOLATION'
        : 'VALIDATION_ERROR';
    return new AgentToolError(code, message, {
      ...core,
      ...more,
      closingCode: err.code,
    });
  }

  if (err instanceof ForeignCurrencyError) {
    return foreignCurrencyToolError(err, message, core);
  }

  if (err instanceof JournalPartyError) {
    return new AgentToolError(
      JOURNAL_PARTY_CODES[err.code] ?? 'BUSINESS_RULE_VIOLATION',
      message,
      { ...core, field: 'party', ...(err.reason ? { reason: err.reason } : {}) }
    );
  }

  if (err instanceof JournalReferenceError) {
    return new AgentToolError(
      JOURNAL_REFERENCE_CODES[err.code] ?? 'BUSINESS_RULE_VIOLATION',
      message,
      {
        ...core,
        field:
          err.code === 'INVOICE_SETTLED_BY_JOURNAL_ENTRY' ||
          err.code === 'INVOICE_HELD_TAX_CORRECTED'
            ? 'name'
            : 'lines',
      }
    );
  }

  // Issue 317: a refund cancelled before the entry that ties it to its note.
  if (err instanceof RefundTiedError) {
    return new AgentToolError('CONFLICT', message, {
      ...core,
      field: 'name',
      ties: err.ties,
    });
  }

  // Issue 231: a journal entry's linked records, on `links` (or the row).
  if (err instanceof JournalLinkError) {
    return new AgentToolError(
      JOURNAL_LINK_CODES[err.code] ?? 'BUSINESS_RULE_VIOLATION',
      message,
      {
        ...core,
        field: err.row === undefined ? 'links' : `links[${err.row}]`,
        linkCode: err.code,
      }
    );
  }

  // lead (core2 r9): a posting into a group account. The core names the
  // account and where the document took it (a line, a field, or a
  // setting); the agent is told how to point it at one of the group's
  // accounts.
  if (err instanceof GroupAccountError) {
    return new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${message} To fix it, point what names the group at one of its accounts: an item's account with update_item (incomeAccount / expenseAccount), then send the draft's lines again (update_draft_invoice / update_draft_stock_document re-derive each line's account from its item; the tools take no line account); a stock setting with update_inventory_settings; a movement line's own account in update_draft_stock_document. list_group_account_references lists every setting and master that names a group. The draft's approval named the group, so request approval again after the fix.`,
      { ...core, field: 'name', groupAccounts: err.accounts }
    );
  }

  // Issue 254: the core tells the owner to ask their agent; the agent is told
  // with which tool.
  if (err instanceof DiscountAccountMissingError) {
    return new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${message} ${SET_DISCOUNT_ACCOUNT}`,
      { ...core, discount: err.discount }
    );
  }

  // #52: an India export or shipping-bill refusal, on the field to fix.
  if (err instanceof ExportError) {
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
      ...core,
      field: EXPORT_FIELDS[err.code],
    });
  }

  // #120 SG4: a Singapore GST code refused on its line's tax field
  // (`items[0].tax`): the other side's code, or SR or TX with no GST
  // registration number. The code is in details.tax, for the page's words.
  // A field's refusal, like a cost centre's: VALIDATION_ERROR (400), which
  // the invoice page shows at the line.
  if (err instanceof SgGstError) {
    return new AgentToolError('VALIDATION_ERROR', message, {
      ...core,
      reason: err.code,
      field: err.field,
      tax: err.tax,
    });
  }

  // Issue 261: a line on the other side's tax, on its own field. The save's
  // refusal says no `reason`: the pages read that as a refused approval.
  if (err instanceof TaxSideError) {
    const { sentence: _, ...wrong } = err.wrong;
    return new AgentToolError('VALIDATION_ERROR', message, {
      ...core,
      ...wrong,
      field: err.field,
    });
  }

  // Issue 403: a template's rows that put the VAT on imports on a supplier.
  if (err instanceof ImportVatTemplateError)
    return new AgentToolError('VALIDATION_ERROR', message, {
      ...core,
      field: 'details',
    });

  // #105 105-2a: a grant's refusals.
  if (err instanceof GrantError) {
    return new AgentToolError(
      err.code === 'GRANT_STATUS_UNKNOWN' || err.code === 'GRANT_AMOUNT'
        ? 'VALIDATION_ERROR'
        : 'BUSINESS_RULE_VIOLATION',
      message,
      { ...core, reason: err.code, field: err.field }
    );
  }

  // #42 P4 (lead r116, core2 r82): a line's cost centre or project the
  // core refused, on the line it names (`items[1].costCenter`; a journal
  // entry's `lines[0].project`), whichever path refused it.
  // #104 P3a: a homeowners' association's unit refusal, by its code.
  if (err instanceof HoaError) {
    return new AgentToolError(
      err.code === 'SHARE_OUT_OF_RANGE' || err.code === 'OWNERS_OUT_OF_ORDER'
        ? 'VALIDATION_ERROR'
        : 'BUSINESS_RULE_VIOLATION',
      message,
      {
        ...core,
        reason: err.code,
        field: err.field,
        // Issue 331: what records a change of owner; the words are also a page's.
        ...(err.code === 'UNIT_OWNER_MISMATCH'
          ? { tool: 'record_unit_owner' }
          : {}),
      }
    );
  }

  if (err instanceof DimensionError) {
    // lead r120b item 7: a draft not yet saved has fyo's temporary name
    // ("SalesInvoice New Sales Invoice 02, line 1 (…)"), which names
    // nothing the caller has; the line it names is enough.
    const said = message.replace(/^\S+ New [^,]*, (line \d+)/, '$1');
    return new AgentToolError('VALIDATION_ERROR', said, {
      ...core,
      reason: err.code,
      ...(dimensionPath(err) ? { field: dimensionPath(err) } : {}),
    });
  }

  // #90: a journal line's donor restriction the core refused, on the line
  // it names (`lines[1].donorRestriction`, `lines[0].debit`); taking more
  // than is left is a business rule, an unknown one NOT_FOUND.
  if (err instanceof RestrictionError) {
    const said = message.replace(/^\S+ New [^,]*, (line \d+)/, '$1');
    const field =
      err.line !== undefined && err.field
        ? `lines[${err.line}].${err.field}`
        : undefined;
    const details = {
      ...core,
      reason: err.code,
      ...(field ? { field } : {}),
      ...(err.restriction ? { restriction: err.restriction } : {}),
      ...(err.left !== undefined ? { left: err.left } : {}),
      // core2 r172: a sales line off income names its account.
      ...(err.account !== undefined
        ? { account: err.account, accountNumber: err.accountNumber ?? null }
        : {}),
    };
    const code =
      err.code === 'RESTRICTION_EXCEEDED'
        ? 'BUSINESS_RULE_VIOLATION'
        : err.code === 'RESTRICTION_NOT_FOUND'
        ? 'NOT_FOUND'
        : 'VALIDATION_ERROR';
    return new AgentToolError(code, said, details);
  }

  // #114 round 2: a sales invoice whose e-invoice is issued, or may be, is
  // not cancelled (models/einvoice/einvoiceBlock.ts); `reason` says which.
  if (err instanceof EInvoiceCancelError) {
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
      ...core,
      field: 'name',
      reason: err.code,
      einvoice: err.einvoice,
    });
  }

  // #114 round 6a: a credit note whose original's e-invoice isn't issued
  // (pending, or refused) isn't posted (models/einvoice/einvoiceBlock.ts).
  // `invoice` is the original; `einvoice` its record, null before it has one.
  if (err instanceof EInvoiceAdjustError) {
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
      ...core,
      field: 'returnAgainst',
      reason: err.code,
      einvoice: err.einvoice,
      invoice: err.invoice,
    });
  }

  if (err instanceof NotFoundError) {
    return new AgentToolError('NOT_FOUND', message, core);
  }

  if (err instanceof DuplicateEntryError || err instanceof ConflictError) {
    return new AgentToolError('CONFLICT', message, core);
  }

  if (
    err instanceof ValidationError ||
    err instanceof MandatoryError ||
    err instanceof LinkValidationError ||
    err instanceof ValueError
  ) {
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, core);
  }

  if (err instanceof NotSavedError) {
    return new AgentToolError('EXECUTION_ERROR', message, core);
  }

  if (err instanceof BaseError) {
    return new AgentToolError('BUSINESS_RULE_VIOLATION', message, core);
  }

  return new AgentToolError('EXECUTION_ERROR', message, core);
}

/**
 * Core's foreign-currency refusals (models/baseModels/JournalEntry/
 * foreignCurrency.ts). Input the caller can fix is VALIDATION_ERROR; a rule
 * of the books is BUSINESS_RULE_VIOLATION. The core code stays in
 * details.fxCode.
 */
export const FX_CODES: Record<string, AgentToolErrorCode> = {
  FOREIGN_AMOUNT_REQUIRED: 'VALIDATION_ERROR',
  EXCHANGE_RATE_REQUIRED: 'VALIDATION_ERROR',
  FOREIGN_AMOUNT_ON_COMPANY_ACCOUNT: 'VALIDATION_ERROR',
  FOREIGN_AMOUNT_ON_ADJUSTMENT: 'VALIDATION_ERROR',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  ACCOUNT_NOT_FOUND: 'VALIDATION_ERROR',
  FOREIGN_ACCOUNT_NEEDS_JOURNAL: 'BUSINESS_RULE_VIOLATION',
  EXCHANGE_ACCOUNT_MISSING: 'BUSINESS_RULE_VIOLATION',
  FOREIGN_LINE_BACKDATED: 'BUSINESS_RULE_VIOLATION',
  // Issue 453: details.rates are to be cancelled first, in their order.
  FOREIGN_PAYMENT_BEFORE_RATES: 'BUSINESS_RULE_VIOLATION',
  // The books moved since the revaluation was drafted: draft it again.
  REVALUATION_STALE: 'BUSINESS_RULE_VIOLATION',
  // A document dated after the revaluation already took from the book
  // value: post the revaluation first (verifier-2 r11).
  REVALUATION_LATER_SETTLEMENT: 'BUSINESS_RULE_VIOLATION',
};

/**
 * Core's party-on-journal-line refusals (JournalEntry/journalParty.ts): a
 * party on another account or an unknown party is the caller's input; a
 * role that does not fit the account is a rule of the books. The core code
 * is in details.coreCode, and the field is `party`.
 */
export const JOURNAL_PARTY_CODES: Record<string, AgentToolErrorCode> = {
  JOURNAL_PARTY_NOT_ALLOWED: 'VALIDATION_ERROR',
  PARTY_NOT_FOUND: 'VALIDATION_ERROR',
  PARTY_ROLE_MISMATCH: 'BUSINESS_RULE_VIOLATION',
};

/**
 * Core's refusals of a journal line that settles an invoice
 * (JournalEntry/journalReference.ts, Spike 06 WP10). A reference the caller
 * got wrong is VALIDATION_ERROR; what the invoice's state or the books'
 * rules forbid is BUSINESS_RULE_VIOLATION; cancelling an invoice a live
 * entry settles is CONFLICT. The core code is in details.coreCode.
 */
/** Issue 231: journalLinks.ts's codes, as the agent's error codes. */
export const JOURNAL_LINK_CODES: Record<string, AgentToolErrorCode> = {
  JOURNAL_LINK_INCOMPLETE: 'VALIDATION_ERROR',
  JOURNAL_LINK_TYPE: 'VALIDATION_ERROR',
  JOURNAL_LINK_TOO_MANY: 'VALIDATION_ERROR',
  JOURNAL_LINK_SELF: 'VALIDATION_ERROR',
  JOURNAL_LINK_TWICE: 'VALIDATION_ERROR',
  JOURNAL_LINK_NOT_FOUND: 'NOT_FOUND',
  JOURNAL_LINK_DRAFT: 'BUSINESS_RULE_VIOLATION',
  JOURNAL_LINK_SETTLED_BY_LINE: 'BUSINESS_RULE_VIOLATION',
  JOURNAL_LINK_BANK_LINE: 'BUSINESS_RULE_VIOLATION',
  JOURNAL_LINK_CORRECTS: 'BUSINESS_RULE_VIOLATION',
  JOURNAL_LINKS_POSTED: 'CONFLICT',
};

export const JOURNAL_REFERENCE_CODES: Record<string, AgentToolErrorCode> = {
  JOURNAL_REFERENCE_INCOMPLETE: 'VALIDATION_ERROR',
  JOURNAL_REFERENCE_TYPE: 'VALIDATION_ERROR',
  JOURNAL_REFERENCE_NOT_FOUND: 'VALIDATION_ERROR',
  JOURNAL_REFERENCE_ACCOUNT: 'VALIDATION_ERROR',
  JOURNAL_REFERENCE_PARTY: 'VALIDATION_ERROR',
  JOURNAL_REFERENCE_SIDE: 'VALIDATION_ERROR',
  JOURNAL_REFERENCE_FOREIGN_CURRENCY: 'BUSINESS_RULE_VIOLATION',
  // Issue #5: a line against a foreign invoice without its amount or rate.
  JOURNAL_REFERENCE_FOREIGN_AMOUNT: 'VALIDATION_ERROR',
  JOURNAL_REFERENCE_NOT_POSTED: 'BUSINESS_RULE_VIOLATION',
  JOURNAL_REFERENCE_RETURN: 'BUSINESS_RULE_VIOLATION',
  JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING: 'BUSINESS_RULE_VIOLATION',
  JOURNAL_REFERENCE_PARTIAL: 'BUSINESS_RULE_VIOLATION',
  // Issue 317: the refund a tie names (all else about it is a rule's too).
  JOURNAL_REFUND_PARTY: 'VALIDATION_ERROR',
  JOURNAL_REFUND_ACCOUNT: 'VALIDATION_ERROR',
  JOURNAL_REFUND_DATE: 'VALIDATION_ERROR',
  INVOICE_SETTLED_BY_JOURNAL_ENTRY: 'CONFLICT',
  // Issue 353: an entry corrects its held tax, and still stands.
  INVOICE_HELD_TAX_CORRECTED: 'CONFLICT',
};

function foreignCurrencyToolError(
  err: ForeignCurrencyError,
  message: string,
  core: Record<string, unknown>
): AgentToolError {
  return new AgentToolError(
    FX_CODES[err.code] ?? 'BUSINESS_RULE_VIOLATION',
    message,
    {
      ...core,
      fxCode: err.code,
      ...(err.facts && 'rates' in err.facts ? err.facts : {}),
    }
  );
}

function cleanMessage(message: string) {
  return message.replace(/\s+/g, ' ').trim();
}
