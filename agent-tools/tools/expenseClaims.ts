/**
 * Employee expense claims and reimbursements (#44).
 *
 * Built from existing documents, with no schema of their own
 * (team/tools-dev/plan-44-expense-claims.md; lead tools-task r27, r28, r30):
 * - an advance: a Bank or Cash Entry, Dr 141 (party = the employee) / Cr bank;
 * - a claim: one journal entry, Dr each receipt's expense / Cr the advance
 *   (up to what is open) and the reimbursement payable (the rest), both with
 *   the employee as party. A Vietnamese receipt that is a VAT invoice in the
 *   company's name (its input VAT for the bảng kê) comes in a later round
 *   (lead tools-task r32): a purchase invoice through agent-dev's one-VAT-
 *   invoice function, settled by a second entry once posted;
 * - the return of what is left of an advance: cash, bank or salary;
 * - the reimbursement: Dr the payable (the employee) / Cr bank;
 * - get_expense_claims: per employee, from the ledger by (account, party).
 *
 * Everything is a draft; only the Human approves, and only approved drafts
 * post. The tool-call log keeps a receipt file as its SHA-256 and size,
 * never its content.
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import { listApprovalRecords, describeApproval } from '../approvals';
import {
  advanceAccount,
  CLAIM_SOURCE,
  claimAccount,
  claimAmount,
  claimKey,
  draftJournalLines,
  employeeParty,
  entryTypeFor,
  LONG_DIGITS,
  LONG_DIGITS_HINT,
  openAdvance,
  overLimit,
  owedToEmployee,
  payableAccount,
  postedBalance,
  REFERENCE,
  REFERENCE_HINT,
  salaryAccount,
  show,
} from '../claims/claims';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  validationError,
} from '../errors';
import {
  JOURNAL_ENTRY,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import {
  AGENT_IMPORT_RECORD,
  findImportRecord,
  writeImportRecord,
} from '../imports/records';
import { dateToISO, ledgerDateToISO, moneyToString } from '../money';
import {
  checkContent,
  checkExtension,
  checkFileName,
  getSourceLinks,
  MAX_SOURCE_BYTES,
  sha256Of,
  SourceLink,
  storeBytes,
} from '../sources/store';
import { canonical } from '../store';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { csvLine } from './vnReports';
import { createDraftJournalEntry, DraftLine } from './imports';

type Who = { agentId: string; reason: string };
type Ref = { schemaName: string; name: string };

/** A Money (pesa) value in Units. */
const unitsOf = (m: unknown) => parseUnits(moneyToString(m)) ?? ZERO;

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/* ------------------------------------------------------------------ */
/* Shared fields                                                       */
/* ------------------------------------------------------------------ */

const employeeField = s.string({
  min: 1,
  max: 140,
  description:
    'The employee: an existing party (create_party, role Supplier), by its exact name; a name or a staff code such as "NV001 Lan", the company’s choice.',
});
const referenceField = (what: string) =>
  s.string({
    min: 1,
    max: 40,
    pattern: REFERENCE,
    patternHint: REFERENCE_HINT,
    description: what,
  });
const remarkField = s.optional(
  s.string({
    max: 140,
    description:
      'A short note for the entry (no run of 9 or more digits: never an ID, card or bank account number).',
  })
);
const advanceField = s.optional(
  s.string({
    max: 200,
    description:
      'The advance account (an untyped asset leaf): default 141 in Vietnamese books; elsewhere name it (e.g. "Employee Advances", made with create_account).',
  })
);
const payableField = s.optional(
  s.string({
    max: 200,
    description:
      'The reimbursement payable (an untyped liability leaf): default 3388 in Vietnamese books (3348 only when given); elsewhere required (e.g. "Employee Reimbursements", made with create_account).',
  })
);

function checkRemark(value: string | undefined, field: string) {
  if (value && LONG_DIGITS.test(value))
    throw fieldError(field, LONG_DIGITS_HINT);
  return value?.trim() || null;
}

const docRef = (schemaName: string, name: string): Ref => ({
  schemaName,
  name,
});

async function liveDoc(fyo: Fyo, ref: Ref | null) {
  if (!ref) return null;
  const raw = await loadRaw(fyo, ref.schemaName, ref.name);
  if (!raw || raw.cancelled) return null;
  return raw;
}

/** The latest approval of a document, as get_approval describes it. */
async function approvalOf(fyo: Fyo, ref: Ref): Promise<string | null> {
  const [a] = await listApprovalRecords(fyo, {
    schemaName: ref.schemaName,
    name: ref.name,
    limit: 1,
  });
  if (!a) return null;
  return (await describeApproval(fyo, a, { checkPosting: false }))
    .effectiveStatus;
}

async function documentOut(fyo: Fyo, ref: Ref) {
  const raw = await loadRaw(fyo, ref.schemaName, ref.name);
  if (!raw) return { ...ref, status: 'Discarded', approval: null };
  const status = raw.cancelled
    ? 'Cancelled'
    : raw.submitted
    ? 'Submitted'
    : 'Draft';
  return {
    ...ref,
    status,
    approval: status === 'Draft' ? await approvalOf(fyo, ref) : null,
  };
}

async function entryOut(fyo: Fyo, name: string) {
  return serializeJournalEntry(
    fyo,
    await loadDoc(fyo, JOURNAL_ENTRY, name, 'name')
  );
}

/* ------------------------------------------------------------------ */
/* create_draft_employee_advance                                        */
/* ------------------------------------------------------------------ */

const advanceInput = s.object({
  ...writeFields,
  employee: employeeField,
  date: s.date('The date the advance is paid, YYYY-MM-DD.'),
  amount: s.money({ positive: true, description: 'The amount advanced.' }),
  bankAccount: s.string({
    max: 200,
    description:
      'The bank or cash account it is paid from (e.g. "1111", "1121-01").',
  }),
  advanceAccount: advanceField,
  reference: s.optional(referenceField('The voucher, e.g. "TU-2026-07".')),
  remark: remarkField,
});
type AdvanceArgs = InferShape<typeof advanceInput.shape> & Who;

export const createDraftEmployeeAdvanceTool: WriteTool = {
  name: 'create_draft_employee_advance',
  kind: 'write',
  description:
    '#44: DRAFT an advance to an employee (tạm ứng): a Bank or Cash Entry, Dr the advance account (VN 141; elsewhere name `advanceAccount`) with the employee as party / Cr the bank or cash account. The employee is an existing party (create_party, role Supplier). The advance is read back per employee from the ledger (get_expense_claims) and settled by their claims (create_draft_expense_claim) or returned (create_draft_advance_return). Posts nothing: request_approval (or request_batch_approval), then submit_document.',
  input: advanceInput,
  async run(ctx, input: AdvanceArgs, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    ) {
      const je = await entryOut(fyo, call.reference.name);
      return {
        result: {
          journalEntry: je,
          drafts: je.submitted ? [] : [docRef(JOURNAL_ENTRY, je.name)],
        },
        reference: call.reference,
      };
    }
    const employee = await employeeParty(fyo, input.employee);
    const amount = claimAmount(fyo, input.amount, 'amount');
    const advance = (await advanceAccount(
      fyo,
      input.advanceAccount,
      'advanceAccount',
      true
    )) as string;
    const bank = await claimAccount(
      fyo,
      input.bankAccount,
      'bankAccount',
      'bank'
    );
    const remark = checkRemark(input.remark, 'remark');
    const name = await withDbTransaction(fyo, async () => {
      const name = await createDraftJournalEntry(fyo, {
        date: input.date,
        entryType: entryTypeFor(bank),
        referenceNumber: input.reference ?? null,
        referenceDate: null,
        userRemark: `Advance to ${employee}${remark ? `: ${remark}` : ''}`,
        lines: [
          { account: advance, amount, party: employee },
          { account: bank.name, amount: -amount },
        ],
      });
      await call.attach(JOURNAL_ENTRY, name);
      return name;
    });
    return {
      result: {
        employee,
        advanceAccount: advance,
        journalEntry: await entryOut(fyo, name),
        drafts: [docRef(JOURNAL_ENTRY, name)],
      },
      reference: docRef(JOURNAL_ENTRY, name),
    };
  },
};

/* ------------------------------------------------------------------ */
/* create_draft_expense_claim                                           */
/* ------------------------------------------------------------------ */

const sourceSpec = s.object({
  fileName: s.string({
    max: 200,
    description:
      'The file name the approver sees, e.g. "taxi-0712.pdf". Unique within the claim.',
  }),
  mediaType: s.string({
    max: 100,
    description:
      'As attach_source: application/pdf, image/png, image/jpeg, image/webp, application/xml, text/xml, … Checked against the first bytes.',
  }),
  contentBase64: s.string({
    max: 14_000_000,
    description:
      'The file, base64. All the receipts of one call together at most 10 MB decoded; attach a larger one afterwards with attach_source.',
  }),
});

const receiptSpec = s.object({
  date: s.date('The receipt date, on or before the claim date.'),
  description: s.string({
    min: 1,
    max: 140,
    description: 'What it was for, in a few words, e.g. "taxi to client".',
  }),
  expenseAccount: s.string({
    max: 200,
    description:
      'The expense account (an enabled leaf), e.g. "6422" or "Travel".',
  }),
  amount: s.money({
    positive: true,
    description:
      'What the employee paid, tax included (in the US, sales tax is part of the cost).',
  }),
  source: s.optional(sourceSpec),
});

const claimInput = s.object({
  ...writeFields,
  employee: employeeField,
  date: s.date('The claim date: the entry is dated so.'),
  reference: referenceField(
    'The claim’s number, e.g. "CP-2026-07". With the employee, it identifies the claim: the same claim again creates nothing.'
  ),
  receipts: s.array(receiptSpec, { min: 1, max: 100 }),
  advanceAccount: advanceField,
  payableAccount: payableField,
  settleAdvance: s.optional(
    s.boolean(
      'Credit the employee’s open advance first (default true); false credits the payable only.'
    )
  ),
  remark: remarkField,
});
type ClaimArgs = InferShape<typeof claimInput.shape> & Who;

/** What the log keeps of a claim: the files as hash and size only. */
function logClaimRequest(input: Record<string, unknown>) {
  const receipts =
    (input.receipts as Record<string, unknown>[] | undefined) ?? [];
  return {
    ...input,
    receipts: receipts.map((r) => {
      const src = r?.source as Record<string, unknown> | undefined;
      if (!src) return r;
      const bytes = Buffer.from(
        String(src.contentBase64 ?? '').replace(/\s+/g, ''),
        'base64'
      );
      return {
        ...r,
        source: {
          fileName: src.fileName,
          mediaType: src.mediaType,
          sha256: sha256Of(bytes),
          bytes: bytes.length,
        },
      };
    }),
  };
}

interface Receipt {
  index: number;
  date: string;
  description: string;
  expenseAccount: string;
  amount: Units;
  source: (SourceLink & { content: Buffer }) | null;
}

/** Each receipt checked; every problem named by receipt and field. */
async function readReceipts(fyo: Fyo, input: ClaimArgs) {
  const issues: FieldIssue[] = [];
  const out: Receipt[] = [];
  const accounts = new Map<string, string>();
  const fileNames = new Map<string, number>();
  let sourceBytes = 0;
  /** Runs a check; its refusal becomes an issue at `field`. */
  const tryField = async <T>(
    field: string,
    f: () => T | Promise<T>
  ): Promise<{ ok: true; value: T } | { ok: false }> => {
    try {
      return { ok: true, value: await f() };
    } catch (e) {
      if (!(e instanceof AgentToolError)) throw e;
      const sub = (e.details?.issues as FieldIssue[] | undefined) ?? [
        { field, message: e.message },
      ];
      for (const i of sub)
        issues.push({
          field: i.field?.startsWith('receipts[') ? i.field : field,
          message: i.message,
        });
      return { ok: false };
    }
  };
  const valueOf = <T>(r: { ok: true; value: T } | { ok: false }) =>
    r.ok ? r.value : undefined;

  for (const [i, r] of input.receipts.entries()) {
    const at = `receipts[${i}]`;
    if (r.date > input.date)
      issues.push({
        field: `${at}.date`,
        message: `is after the claim date ${input.date}`,
      });
    if (LONG_DIGITS.test(r.description))
      issues.push({ field: `${at}.description`, message: LONG_DIGITS_HINT });
    let expense = accounts.get(r.expenseAccount.trim());
    if (!expense) {
      expense = valueOf(
        await tryField(`${at}.expenseAccount`, () =>
          claimAccount(fyo, r.expenseAccount, `${at}.expenseAccount`, 'expense')
        )
      )?.name;
      if (expense) accounts.set(r.expenseAccount.trim(), expense);
    }
    const amount = valueOf(
      await tryField(`${at}.amount`, () =>
        claimAmount(fyo, r.amount, `${at}.amount`)
      )
    );

    let source: Receipt['source'] = null;
    if (r.source) {
      const f = r.source;
      const fileName = valueOf(
        await tryField(`${at}.source.fileName`, () =>
          checkFileName(f.fileName, `${at}.source.fileName`)
        )
      );
      const b64 = f.contentBase64.replace(/\s+/g, '');
      if (!BASE64.test(b64) || b64.length % 4 !== 0) {
        issues.push({
          field: `${at}.source.contentBase64`,
          message: 'must be standard base64',
        });
      } else {
        const bytes = Buffer.from(b64, 'base64');
        sourceBytes += bytes.length;
        const mediaType = valueOf(
          await tryField(`${at}.source.mediaType`, () =>
            checkContent(f.mediaType, bytes, `${at}.source.mediaType`)
          )
        );
        if (fileName && mediaType) {
          const ext = await tryField(`${at}.source.fileName`, () =>
            checkExtension(fileName, mediaType)
          );
          if (ext.ok) {
            const first = fileNames.get(fileName);
            if (first !== undefined)
              issues.push({
                field: `${at}.source.fileName`,
                message: `is receipt ${first}'s file name too; give each receipt its own`,
              });
            fileNames.set(fileName, i);
            source = {
              fileName,
              mediaType,
              bytes: bytes.length,
              sha256: sha256Of(bytes),
              content: bytes,
            };
          }
        }
      }
    }
    out.push({
      index: i,
      date: r.date,
      description: r.description.trim(),
      expenseAccount: expense ?? '',
      amount: amount ?? ZERO,
      source,
    });
  }
  if (sourceBytes > MAX_SOURCE_BYTES)
    issues.push({
      field: 'receipts',
      message: `the files add up to ${sourceBytes} bytes; one call takes at most ${MAX_SOURCE_BYTES}. Leave the larger ones out and attach them afterwards with attach_source`,
    });
  if (issues.length) throw validationError(issues);
  return out;
}

/** The claim's identity: what it books, files by hash. */
function claimHash(input: ClaimArgs, receipts: Receipt[]) {
  return createHash('sha256')
    .update(
      canonical({
        date: input.date,
        receipts: receipts.map((r) => ({
          date: r.date,
          description: r.description,
          expenseAccount: r.expenseAccount,
          amount: formatUnits(r.amount),
          source: r.source ? r.source.sha256 : null,
        })),
      })
    )
    .digest('hex');
}

/** The import records of one source whose key starts with `prefix`. */
async function recordsOf(fyo: Fyo, source: string, prefix: string) {
  const rows = (await fyo.db.getAllRaw(AGENT_IMPORT_RECORD, {
    fields: ['sourceKey', 'referenceType', 'referenceName'],
    filters: { source },
  })) as { sourceKey: string; referenceType: string; referenceName: string }[];
  return rows.filter((r) => r.sourceKey.startsWith(prefix));
}

interface ClaimDocs {
  /** The claim's entry, while it exists (a discarded draft is gone). */
  entry: Ref | null;
  /**
   * The entry was cancelled (posted, then reversed to correct it): the
   * claim is gone, as a discarded draft is, and its reference can be filed
   * again (verifier-2 r34 item 1).
   */
  cancelled: boolean;
  /** The content hashes recorded for the claim's current entry. */
  hashes: string[];
}

async function claimDocs(fyo: Fyo, key: string): Promise<ClaimDocs> {
  const found = await findImportRecord(fyo, CLAIM_SOURCE.entry, key);
  const raw = found ? await loadRaw(fyo, found.schemaName, found.name) : null;
  const entry = raw ? docRef(found!.schemaName, found!.name) : null;
  const hashes = entry
    ? (await recordsOf(fyo, CLAIM_SOURCE.content, `${key}\u0000`))
        .filter((r) => r.referenceName === entry.name)
        .map((r) => r.sourceKey.slice(key.length + 1))
    : [];
  return { entry, cancelled: Boolean(raw?.cancelled), hashes };
}

/** Where a claim stands, from its entry. */
async function claimState(fyo: Fyo, entry: Ref) {
  const doc = await documentOut(fyo, entry);
  const state =
    doc.status === 'Submitted'
      ? 'posted'
      : doc.status === 'Cancelled'
      ? 'cancelled'
      : 'awaiting approval';
  return {
    state,
    documents: [doc],
    next:
      state === 'awaiting approval'
        ? 'request_approval (or request_batch_approval) for the draft, then submit_document'
        : null,
  };
}

async function putSource(fyo: Fyo, ref: Ref, src: Receipt['source']) {
  if (!src) return false;
  if (!getSourceLinks().available(fyo, ref.schemaName)) return false;
  storeBytes(fyo, src.content);
  await getSourceLinks().put(fyo, ref.schemaName, ref.name, {
    fileName: src.fileName,
    mediaType: src.mediaType,
    bytes: src.bytes,
    sha256: src.sha256,
  });
  return true;
}

/** The credits: the open advance first, then the payable. */
async function credits(
  fyo: Fyo,
  employee: string,
  total: Units,
  accounts: { advance: string | null; payable: () => Promise<string> }
): Promise<{ lines: DraftLine[]; advance: Units; payable: Units }> {
  const open = accounts.advance
    ? await openAdvance(fyo, accounts.advance, employee)
    : ZERO;
  const fromAdvance = open < total ? open : total;
  const rest = total - fromAdvance;
  const lines: DraftLine[] = [];
  if (fromAdvance > ZERO)
    lines.push({
      account: accounts.advance!,
      amount: -fromAdvance,
      party: employee,
    });
  if (rest > ZERO)
    lines.push({
      account: await accounts.payable(),
      amount: -rest,
      party: employee,
    });
  return { lines, advance: fromAdvance, payable: rest };
}

function remarkOf(
  employee: string,
  reference: string,
  receipts: Receipt[],
  remark: string | null
) {
  const what = receipts.map((r) => r.description).join('; ');
  const text = `Expense claim ${reference} (${employee}): ${what}${
    remark ? ` — ${remark}` : ''
  }`;
  return text.length > 2000 ? `${text.slice(0, 1999)}…` : text;
}

async function claimResult(
  fyo: Fyo,
  employee: string,
  reference: string,
  entry: Ref,
  extra: Record<string, unknown>
) {
  const state = await claimState(fyo, entry);
  return {
    employee,
    reference,
    ...state,
    journalEntry: await entryOut(fyo, entry.name),
    drafts: state.documents
      .filter((d) => d.status === 'Draft')
      .map((d) => docRef(d.schemaName, d.name)),
    ...extra,
  };
}

export const createDraftExpenseClaimTool: WriteTool = {
  name: 'create_draft_expense_claim',
  kind: 'write',
  logRequest: logClaimRequest,
  description:
    "#44: DRAFT an employee's expense claim from their receipts: one journal entry, Dr each receipt's expense account / Cr the employee's open advance (VN 141: posted, less what other drafts already credit, so two draft claims can't settle one advance twice) and, for the rest, the reimbursement payable (VN 3388; elsewhere `payableAccount` is required), both with the employee as party. A receipt's file (`source`, as attach_source: PDF, image or XML; all files at most 10 MB per call) is attached to the entry for the approver; the tool-call log keeps its hash and size only, and a receipt without one is named in `warnings` (SOURCE_MISSING: attach it with attach_source before requesting approval). Refused by receipt and field: an expense account that isn't an enabled expense leaf in the company currency, an amount below the minor unit, a date after the claim, a description with 9 or more digits in a row. The same employee and reference again: the same entry (duplicate true) and where the claim stands; a different claim under them is a CONFLICT while its entry stands (a draft or posted); once the entry is discarded or cancelled, the reference can be filed again. Receipts that are Vietnamese VAT invoices (their input VAT for the bảng kê) are not taken yet: book them as purchase invoices to the seller. Posts nothing: request_approval (or request_batch_approval), then submit_document.",
  input: claimInput,
  async run(ctx, input: ClaimArgs, call) {
    const { fyo } = ctx;
    const employee = await employeeParty(fyo, input.employee);
    const reference = input.reference.trim();
    const key = claimKey(employee, reference);
    const remark = checkRemark(input.remark, 'remark');
    const receipts = await readReceipts(fyo, input);
    const hash = claimHash(input, receipts);

    const before = await claimDocs(fyo, key);
    if (before.entry && !before.cancelled) {
      if (!before.hashes.includes(hash))
        throw new AgentToolError(
          'CONFLICT',
          `reference: ${employee} already has a different claim ${reference} (${before.entry.name}); discard its draft first, or give this claim another reference`,
          {
            field: 'reference',
            issues: [
              {
                field: 'reference',
                message: 'conflicts with an earlier claim',
              },
            ],
            existing: before.entry,
          }
        );
      return {
        result: await claimResult(fyo, employee, reference, before.entry, {
          created: false,
          duplicate: true,
        }),
        reference: before.entry,
      };
    }

    const advance =
      input.settleAdvance !== false
        ? await advanceAccount(fyo, input.advanceAccount)
        : null;
    let payable: string | null = null;
    const payableOf = async () =>
      (payable ??= await payableAccount(fyo, input.payableAccount));
    if (input.payableAccount) await payableOf();

    const done = await withDbTransaction(fyo, async () => {
      const total = receipts.reduce((a, r) => a + r.amount, ZERO);
      const c = await credits(fyo, employee, total, {
        advance,
        payable: payableOf,
      });
      const name = await createDraftJournalEntry(fyo, {
        date: input.date,
        referenceNumber: reference,
        referenceDate: null,
        userRemark: remarkOf(employee, reference, receipts, remark),
        lines: [
          ...receipts.map((r) => ({
            account: r.expenseAccount,
            amount: r.amount,
          })),
          ...c.lines,
        ],
      });
      const entry = docRef(JOURNAL_ENTRY, name);
      for (const r of receipts) await putSource(fyo, entry, r.source);
      for (const [source, sourceKey] of [
        [CLAIM_SOURCE.entry, key],
        [CLAIM_SOURCE.content, `${key}\u0000${hash}`],
      ])
        await writeImportRecord(fyo, {
          source,
          sourceKey,
          schemaName: JOURNAL_ENTRY,
          name,
          agentId: input.agentId,
          key: call.key,
        });
      await call.attach(JOURNAL_ENTRY, name);
      return { entry, advance: c.advance, payable: c.payable };
    });

    const warnings = receipts
      .filter((r) => !r.source)
      .map((r) => ({
        code: 'SOURCE_MISSING',
        receipt: r.index,
        message: `receipt ${r.index} (${r.description}) has no file; attach it with attach_source before requesting approval`,
      }));
    return {
      result: await claimResult(fyo, employee, reference, done.entry, {
        created: true,
        duplicate: false,
        settled: {
          advance: show(fyo, done.advance),
          payable: show(fyo, done.payable),
        },
        warnings,
      }),
      reference: done.entry,
    };
  },
};

/* ------------------------------------------------------------------ */
/* create_draft_advance_return                                          */
/* ------------------------------------------------------------------ */

const returnInput = s.object({
  ...writeFields,
  employee: employeeField,
  date: s.date('The date, YYYY-MM-DD.'),
  amount: s.money({
    positive: true,
    description: 'The amount returned; at most the open advance.',
  }),
  how: s.enum(
    ['cash', 'bank', 'salary'] as const,
    'cash or bank: the employee pays it back (Dr `account` / Cr the advance). salary: deducted from their pay (Dr the salary payable, 3341 or the chart’s 334 leaf / Cr the advance).'
  ),
  account: s.optional(
    s.string({
      max: 200,
      description:
        'cash and bank: the cash or bank account it is paid into (required).',
    })
  ),
  salaryAccount: s.optional(
    s.string({
      max: 200,
      description:
        'salary: the salary payable; default the chart’s 334 leaf (3341, else 334).',
    })
  ),
  advanceAccount: advanceField,
  reference: s.optional(referenceField('The voucher.')),
  remark: remarkField,
});
type ReturnArgs = InferShape<typeof returnInput.shape> & Who;

const reduceWarning = (
  fyo: Fyo,
  employee: string,
  amount: Units,
  account: string
) => ({
  code: 'REDUCE_NEXT_SALARY_PAYMENT',
  employee,
  amount: show(fyo, amount),
  salaryAccount: account,
  message: `Pay ${employee} ${show(
    fyo,
    amount
  )} less in the next salary payment: this deduction lowers ${account}, and payroll (per account, never per employee) doesn't know it. get_expense_claims lists it until a salary payment is posted after it.`,
});

export const createDraftAdvanceReturnTool: WriteTool = {
  name: 'create_draft_advance_return',
  kind: 'write',
  description:
    "#44: DRAFT the return of what is left of an employee's advance (at most the open advance: posted, less what other drafts already credit). how cash or bank: Dr `account` / Cr the advance (a Cash or Bank Entry). how salary: Dr the salary payable (the chart's 334 leaf: 3341, else 334; or `salaryAccount`) / Cr the advance, with the employee as party on the advance line only; the result warns REDUCE_NEXT_SALARY_PAYMENT with the amount, since payroll is per account and doesn't know the deduction: pay the employee that much less, and get_expense_claims lists it until a salary payment is posted after it. Posts nothing: request_approval, then submit_document.",
  input: returnInput,
  async run(ctx, input: ReturnArgs, call) {
    const { fyo } = ctx;
    const resumed =
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name));
    const employee = await employeeParty(fyo, input.employee);
    const amount = claimAmount(fyo, input.amount, 'amount');
    const advance = (await advanceAccount(
      fyo,
      input.advanceAccount,
      'advanceAccount',
      true
    )) as string;
    const remark = checkRemark(input.remark, 'remark');
    let debit: string;
    let entryType = 'Journal Entry';
    if (input.how === 'salary') {
      debit = await salaryAccount(fyo, input.salaryAccount);
    } else {
      if (!input.account)
        throw fieldError(
          'account',
          `is required: the ${input.how} account the advance is paid back into`
        );
      const a = await claimAccount(fyo, input.account, 'account', 'bank');
      debit = a.name;
      entryType = entryTypeFor(a);
    }
    if (resumed) {
      const je = await entryOut(fyo, call.reference.name);
      return {
        result: {
          journalEntry: je,
          drafts: je.submitted ? [] : [docRef(JOURNAL_ENTRY, je.name)],
          warnings:
            input.how === 'salary'
              ? [reduceWarning(fyo, employee, amount, debit)]
              : [],
        },
        reference: call.reference,
      };
    }
    const open = await openAdvance(fyo, advance, employee);
    if (amount > open)
      throw overLimit(
        'amount',
        `is more than ${employee}'s open advance on ${advance}, ${show(
          fyo,
          open
        )} (posted, less what drafts already credit)`,
        { openAdvance: show(fyo, open) }
      );
    const name = await withDbTransaction(fyo, async () => {
      const name = await createDraftJournalEntry(fyo, {
        date: input.date,
        entryType,
        referenceNumber: input.reference ?? null,
        referenceDate: null,
        userRemark: `Advance returned by ${employee} (${input.how})${
          remark ? `: ${remark}` : ''
        }`,
        lines: [
          { account: debit, amount },
          { account: advance, amount: -amount, party: employee },
        ],
      });
      if (input.how === 'salary')
        await writeImportRecord(fyo, {
          source: CLAIM_SOURCE.salaryReturn,
          sourceKey: name,
          schemaName: JOURNAL_ENTRY,
          name,
          agentId: input.agentId,
          key: call.key,
        });
      await call.attach(JOURNAL_ENTRY, name);
      return name;
    });
    return {
      result: {
        employee,
        how: input.how,
        openAdvanceBefore: show(fyo, open),
        journalEntry: await entryOut(fyo, name),
        drafts: [docRef(JOURNAL_ENTRY, name)],
        warnings:
          input.how === 'salary'
            ? [reduceWarning(fyo, employee, amount, debit)]
            : [],
      },
      reference: docRef(JOURNAL_ENTRY, name),
    };
  },
};

/* ------------------------------------------------------------------ */
/* create_draft_reimbursement                                           */
/* ------------------------------------------------------------------ */

const reimburseInput = s.object({
  ...writeFields,
  employee: employeeField,
  date: s.date('The payment date, YYYY-MM-DD.'),
  bankAccount: s.string({
    max: 200,
    description: 'The bank or cash account it is paid from.',
  }),
  amount: s.optional(
    s.money({
      positive: true,
      description:
        'Default: all that is owed (posted, less draft reimbursements).',
    })
  ),
  payableAccount: payableField,
  reference: s.optional(referenceField('The voucher.')),
  remark: remarkField,
});
type ReimburseArgs = InferShape<typeof reimburseInput.shape> & Who;

export const createDraftReimbursementTool: WriteTool = {
  name: 'create_draft_reimbursement',
  kind: 'write',
  description:
    '#44: DRAFT the payment of what the company owes an employee for their claims: a Bank or Cash Entry, Dr the reimbursement payable (VN 3388; elsewhere `payableAccount`) with the employee as party / Cr the bank or cash account. `amount` defaults to all that is owed (the posted balance, less draft reimbursements); more is refused. Posts nothing: request_approval, then submit_document.',
  input: reimburseInput,
  async run(ctx, input: ReimburseArgs, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    ) {
      const je = await entryOut(fyo, call.reference.name);
      return {
        result: {
          journalEntry: je,
          drafts: je.submitted ? [] : [docRef(JOURNAL_ENTRY, je.name)],
        },
        reference: call.reference,
      };
    }
    const employee = await employeeParty(fyo, input.employee);
    const payable = await payableAccount(fyo, input.payableAccount);
    const bank = await claimAccount(
      fyo,
      input.bankAccount,
      'bankAccount',
      'bank'
    );
    const remark = checkRemark(input.remark, 'remark');
    const owed = await owedToEmployee(fyo, payable, employee);
    if (owed === ZERO)
      throw overLimit(
        'employee',
        `the company owes ${employee} nothing on ${payable} (posted, less draft reimbursements)`,
        { owed: show(fyo, ZERO) }
      );
    const amount = input.amount
      ? claimAmount(fyo, input.amount, 'amount')
      : owed;
    if (amount > owed)
      throw overLimit(
        'amount',
        `is more than the company owes ${employee} on ${payable}, ${show(
          fyo,
          owed
        )}`,
        { owed: show(fyo, owed) }
      );
    const name = await withDbTransaction(fyo, async () => {
      const name = await createDraftJournalEntry(fyo, {
        date: input.date,
        entryType: entryTypeFor(bank),
        referenceNumber: input.reference ?? null,
        referenceDate: null,
        userRemark: `Reimbursement to ${employee}${
          remark ? `: ${remark}` : ''
        }`,
        lines: [
          { account: payable, amount, party: employee },
          { account: bank.name, amount: -amount },
        ],
      });
      await call.attach(JOURNAL_ENTRY, name);
      return name;
    });
    return {
      result: {
        employee,
        owedBefore: show(fyo, owed),
        journalEntry: await entryOut(fyo, name),
        drafts: [docRef(JOURNAL_ENTRY, name)],
      },
      reference: docRef(JOURNAL_ENTRY, name),
    };
  },
};

/* ------------------------------------------------------------------ */
/* get_expense_claims                                                   */
/* ------------------------------------------------------------------ */

export const claimsInput = s.object({
  employee: s.optional(
    s.string({ max: 140, description: 'One employee (party name).' })
  ),
  status: s.optional(
    s.enum(
      ['open', 'all'] as const,
      'open (default): employees with an open advance, an amount owed, a draft, a claim not yet posted or a salary deduction not yet paid; all: every employee with a claim, advance or reimbursement.'
    )
  ),
  asOf: s.optional(s.date('Balances as of this date (default: all posted).')),
  advanceAccount: advanceField,
  payableAccount: payableField,
  format: s.optional(
    s.enum(['json', 'csv'] as const, 'csv: one row per employee.')
  ),
});
export type ClaimsArgs = InferShape<typeof claimsInput.shape>;

/** A salary deduction is paid once a salary payment posts after it. */
async function salaryPaidAfter(
  fyo: Fyo,
  account: string,
  date: string,
  except: string
) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['referenceType', 'referenceName', 'date', 'debit'],
    filters: { account, reverted: false },
  })) as Record<string, unknown>[];
  const money = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: ['in', ['Bank', 'Cash']] } as never,
      })) as { name: string }[]
    ).map((r) => r.name)
  );
  for (const r of rows) {
    if (r.referenceName === except || !(Number(r.debit) > 0)) continue;
    if ((ledgerDateToISO(r.date) ?? '') < date) continue;
    const other = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'credit'],
      filters: {
        referenceType: r.referenceType as string,
        referenceName: r.referenceName as string,
        reverted: false,
      },
    })) as { account: string; credit: unknown }[];
    if (other.some((o) => money.has(o.account) && Number(o.credit) > 0))
      return true;
  }
  return false;
}

export const getExpenseClaimsTool: ReadTool = {
  name: 'get_expense_claims',
  kind: 'read',
  description:
    "#44: employee expense claims, per employee: the open advance (the advance account's posted balance for them, VN 141), what the company owes them (the reimbursement payable's, VN 3388), what drafts would change on each, their claims (reference, date, state: awaiting approval / posted / cancelled, each document with its status and latest approval) and the salary deductions still to be taken off a salary payment (REDUCE_NEXT_SALARY_PAYMENT). Read from the ledger by (account, party). status open (default) or all; asOf for balances; format csv: one row per employee. Amounts are exact decimal strings in the company currency.",
  input: claimsInput,
  async run(ctx, input: ClaimsArgs) {
    const { fyo } = ctx;
    const asOf = input.asOf;
    const advance = await advanceAccount(fyo, input.advanceAccount);
    let payable: string | null = null;
    try {
      payable = await payableAccount(fyo, input.payableAccount);
    } catch (e) {
      if (input.payableAccount) throw e;
    }
    // Claims, from the import records (key: employee \0 reference).
    const byEmployee = new Map<string, Record<string, unknown>[]>();
    for (const r of await recordsOf(fyo, CLAIM_SOURCE.entry, '')) {
      const [employee, reference] = r.sourceKey.split('\u0000');
      if (reference === undefined) continue;
      const { entry } = await claimDocs(fyo, r.sourceKey);
      if (!entry) continue;
      const st = await claimState(fyo, entry);
      // The receipts: the entry's expense debits (no party).
      const je = await loadDoc(fyo, JOURNAL_ENTRY, entry.name, 'name');
      let total = ZERO;
      let receipts = 0;
      for (const row of (je.accounts as Doc[]) ?? []) {
        const debit = unitsOf(row.debit);
        if (row.party || debit <= ZERO) continue;
        total += debit;
        receipts++;
      }
      const list = byEmployee.get(employee) ?? [];
      list.push({
        reference,
        date: dateToISO(je.date),
        receipts,
        total: show(fyo, total),
        state: st.state,
        next: st.next,
        documents: st.documents,
      });
      byEmployee.set(employee, list);
    }

    // Salary deductions not yet paid.
    const deductions = new Map<string, Record<string, unknown>[]>();
    for (const r of await recordsOf(fyo, CLAIM_SOURCE.salaryReturn, '')) {
      const raw = await liveDoc(fyo, docRef(r.referenceType, r.referenceName));
      if (!raw) continue;
      const je = await loadDoc(fyo, JOURNAL_ENTRY, r.referenceName, 'name');
      const rows = (je.accounts as Doc[]) ?? [];
      const salary = rows.find((x) => !x.party);
      const adv = rows.find((x) => x.party);
      if (!salary || !adv) continue;
      const date = dateToISO(je.date)!;
      const paid = raw.submitted
        ? await salaryPaidAfter(
            fyo,
            salary.account as string,
            date,
            r.referenceName
          )
        : false;
      if (paid) continue;
      const employee = adv.party as string;
      const list = deductions.get(employee) ?? [];
      list.push({
        code: 'REDUCE_NEXT_SALARY_PAYMENT',
        journalEntry: r.referenceName,
        status: raw.submitted ? 'Submitted' : 'Draft',
        date,
        amount: show(fyo, unitsOf(salary.debit)),
        salaryAccount: salary.account,
      });
      deductions.set(employee, list);
    }

    // Employees: anyone with a party line on the two accounts, a claim or a deduction.
    const accounts = [advance, payable].filter(Boolean) as string[];
    const names = new Set<string>([...byEmployee.keys(), ...deductions.keys()]);
    if (accounts.length) {
      const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['party'],
        filters: { account: ['in', accounts], reverted: false } as never,
      })) as { party: string | null }[];
      for (const r of rows) if (r.party) names.add(r.party);
      for (const l of await draftJournalLines(fyo, accounts))
        if (l.party) names.add(l.party);
    }
    const wanted = input.employee?.normalize('NFC').trim();
    const drafts = await draftJournalLines(fyo, accounts);
    const employees: Record<string, unknown>[] = [];
    for (const name of [...names].sort()) {
      if (wanted && name !== wanted) continue;
      const adv = advance
        ? await postedBalance(fyo, advance, name, asOf)
        : ZERO;
      const owed = payable
        ? -(await postedBalance(fyo, payable, name, asOf))
        : ZERO;
      let dAdv = ZERO;
      let dPay = ZERO;
      for (const l of drafts) {
        if (l.party !== name) continue;
        if (l.account === advance) dAdv += l.debit - l.credit;
        if (l.account === payable) dPay += l.credit - l.debit;
      }
      // Oldest first; a day's claims by reference.
      const cl = (byEmployee.get(name) ?? []).sort((x, y) =>
        `${x.date as string}\u0000${x.reference as string}` <
        `${y.date as string}\u0000${y.reference as string}`
          ? -1
          : 1
      );
      const ded = deductions.get(name) ?? [];
      const open =
        adv !== ZERO ||
        owed !== ZERO ||
        dAdv !== ZERO ||
        dPay !== ZERO ||
        ded.length > 0 ||
        cl.some((c) => c.state === 'awaiting approval');
      if (input.status !== 'all' && !open) continue;
      employees.push({
        employee: name,
        openAdvance: show(fyo, adv),
        owed: show(fyo, owed),
        inDraft: { advance: show(fyo, dAdv), owed: show(fyo, dPay) },
        claims: cl,
        salaryDeductions: ded,
      });
    }
    const result = {
      asOf: asOf ?? null,
      advanceAccount: advance,
      payableAccount: payable,
      employees,
      note: 'Balances are the ledger’s posted rows for each employee (party) on the two accounts; inDraft is what drafts not yet posted would add. A cancelled claim\u2019s reference can be filed again. Receipts that are Vietnamese VAT invoices are not taken yet.',
    };
    if (input.format !== 'csv') return result;
    const header = [
      'employee',
      'openAdvance',
      'owed',
      'draftAdvance',
      'draftOwed',
      'claimsNotPosted',
      'salaryDeductionPending',
    ];
    const lines = employees.map((e) => {
      const ded = (e.salaryDeductions as { amount: string }[]).reduce(
        (a, d) => a + (parseUnits(d.amount) ?? ZERO),
        ZERO
      );
      return csvLine([
        e.employee as string,
        e.openAdvance as string,
        e.owed as string,
        (e.inDraft as { advance: string }).advance,
        (e.inDraft as { owed: string }).owed,
        String(
          (e.claims as { state: string }[]).filter(
            (c) => c.state === 'awaiting approval'
          ).length
        ),
        show(fyo, ded),
      ]);
    });
    return { ...result, csv: `${[csvLine(header), ...lines].join('\n')}\n` };
  },
};

export const EXPENSE_CLAIM_TOOLS = [
  createDraftEmployeeAdvanceTool,
  createDraftExpenseClaimTool,
  createDraftAdvanceReturnTool,
  createDraftReimbursementTool,
  getExpenseClaimsTool,
];
