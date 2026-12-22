/**
 * Employee expense claims and reimbursements (#44).
 *
 * Built from existing documents, with no schema of their own
 * (team/tools-dev/plan-44-expense-claims.md; lead tools-task r27, r28, r30):
 * - an advance: a Bank or Cash Entry, Dr 141 (party = the employee) / Cr bank;
 * - a claim: one journal entry, Dr each receipt's expense / Cr the advance
 *   (up to what is open) and the reimbursement payable (the rest), both with
 *   the employee as party;
 * - in Vietnam, a receipt that is a VAT invoice in the company's name (its
 *   input VAT belongs in the bảng kê) becomes a purchase invoice to the
 *   seller instead, through agent-dev's draftPurchaseVatInvoice (once only,
 *   shared with import_purchase_invoices). A journal entry can't settle a
 *   draft invoice, so such a claim takes two batches (lead r32, r38): the
 *   invoices (and the entry for the other receipts), then, once they are
 *   posted, settle_expense_claim: Dr 331 (the seller, against each invoice)
 *   / Cr the advance and the payable;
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
import { companyToday } from 'models/companyTimeZone';
import { VAT_CATEGORIES } from 'regional/vn';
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
  isVietnam,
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
  importRecordId,
  writeImportRecord,
} from '../imports/records';
import { normalizeNumber, seriesKey } from '../imports/vatInvoices';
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
import { vatNotDeductedNote } from '../vatNotDeducted';
import { csvLine } from './vnReports';
import { createDraftJournalEntry, DraftLine } from './imports';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { RemarkLanguage, remarkAmount, remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
import { draftPurchaseVatInvoice } from './vatInvoiceImports';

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
/** #96: a volunteer instead of an employee (the claim tools). */
const volunteerField = s.optional(
  s.string({
    min: 1,
    max: 140,
    description:
      '#96: a volunteer instead of an employee: an existing party of any role (create_party), by its exact name. Give `employee` or `volunteer`, not both. A volunteer’s claim credits no advance unless `advanceAccount` is given.',
  })
);
type ClaimantKind = 'employee' | 'volunteer';

/** #96: the claimant, an employee or a volunteer: exactly one is given. */
async function claimantOf(
  fyo: Fyo,
  input: { employee?: string; volunteer?: string }
): Promise<{ party: string; kind: ClaimantKind }> {
  if (input.employee !== undefined && input.volunteer !== undefined)
    throw validationError([
      { field: 'volunteer', message: 'give employee or volunteer, not both' },
    ]);
  if (input.volunteer !== undefined)
    return {
      party: await employeeParty(fyo, input.volunteer, 'volunteer'),
      kind: 'volunteer',
    };
  if (input.employee === undefined)
    throw validationError([
      {
        field: 'employee',
        message: 'is required: the employee, or `volunteer` for a volunteer',
      },
    ]);
  return { party: await employeeParty(fyo, input.employee), kind: 'employee' };
}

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
        // Task lr1: the remark in the company's language; en1: and its
        // English copy (the employee's remark in it as written).
        ...remarkPair(fyo, (language) =>
          language === 'en'
            ? `Advance to ${employee}${remark ? `: ${remark}` : ''}`
            : REMARK_WORDS.advance[language](employee, remark)
        ),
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

const vatLineSpec = s.object({
  rate: s.enum(
    VAT_CATEGORIES,
    'The VAT rate printed: "10", "8", "5", "0", or "KCT" / "KKKNT".'
  ),
  net: s.money({ description: 'The amount before VAT, as printed.' }),
  vat: s.money({ description: 'The VAT printed (0 for 0, KCT, KKKNT).' }),
});

const vatInvoiceSpec = s.object({
  sellerTaxId: s.string({
    min: 1,
    max: 20,
    description: "The seller's tax code (MST), as printed.",
  }),
  sellerName: s.optional(
    s.string({
      max: 140,
      description:
        'The seller as printed: used only to create the party when none has that tax code yet.',
    })
  ),
  series: s.string({
    min: 1,
    max: 20,
    description: 'Ký hiệu (form and series) as printed, e.g. "1C26TAA".',
  }),
  number: s.string({
    min: 1,
    max: 20,
    description: 'Số hóa đơn, as printed.',
  }),
  lines: s.array(vatLineSpec, {
    min: 1,
    max: 10,
    description:
      'One per printed rate (or per printed line): net and VAT as printed. Net + VAT over the lines is the receipt amount.',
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
  vatInvoice: s.optional(vatInvoiceSpec),
  noReceipt: s.optional(
    s.boolean(
      '#96: true when there is no receipt for this line (e.g. cash at a market stall). Allowed, but marked: the approver sees how many lines have none. Needs `noReceiptReason`; not with `source` or `vatInvoice`.'
    )
  ),
  noReceiptReason: s.optional(
    s.string({
      max: 200,
      description:
        '#96: why there is no receipt, in a few words (with `noReceipt` only; no run of 9 or more digits).',
    })
  ),
});

const collectedSpec = s.object({
  description: s.string({
    min: 1,
    max: 140,
    description:
      'What it is, in a few words, e.g. "raffle sales" or "change float back".',
  }),
  amount: s.money({ positive: true, description: 'The cash collected.' }),
  account: s.string({
    max: 200,
    description:
      'Where it goes: an income account (e.g. "Raffle income") or an asset handed back (e.g. "Cash float"); an enabled leaf in the company currency, not the payable or advance.',
  }),
});

const claimInput = s.object({
  ...writeFields,
  employee: s.optional(employeeField),
  volunteer: volunteerField,
  date: s.date('The claim date: the entry is dated so.'),
  reference: referenceField(
    'The claim’s number, e.g. "CP-2026-07". With the employee, it identifies the claim: the same claim again creates nothing.'
  ),
  receipts: s.array(receiptSpec, { min: 1, max: 100 }),
  collected: s.optional(
    s.array(collectedSpec, {
      max: 20,
      description:
        '#96: cash the claimant collected for the organisation (raffle sales, a change float), netted against the claim: one credit line each, so only the difference is owed. At most the receipts. Refused on a claim with a VAT-invoice receipt: file two claims (the VAT invoices in one, `collected` with the other receipts), or leave it out and record the cash with its own entry.',
    })
  ),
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
  /** #96: why there is no receipt (`noReceipt`), or null. */
  noReceipt: string | null;
  /** A Vietnamese VAT invoice in the company's name (#44 VAT step). */
  vat: {
    sellerTaxId: string;
    sellerName: string | null;
    series: string;
    number: string;
    lines: { rate: string; net: Units; vat: Units }[];
  } | null;
}

/** Each receipt checked; every problem named by receipt and field. */
async function readReceipts(fyo: Fyo, input: ClaimArgs) {
  const issues: FieldIssue[] = [];
  const out: Receipt[] = [];
  const vietnam = await isVietnam(fyo);
  const invoicesSeen = new Map<string, number>();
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
    // #96: a line without a receipt, marked, with why.
    let noReceipt: string | null = null;
    const why = r.noReceiptReason?.trim() || null;
    if (r.noReceipt === true) {
      if (r.source)
        issues.push({
          field: `${at}.noReceipt`,
          message: 'the line has a file (`source`): leave noReceipt out',
        });
      else if (r.vatInvoice)
        issues.push({
          field: `${at}.noReceipt`,
          message: 'a VAT invoice is its receipt: leave noReceipt out',
        });
      if (!why)
        issues.push({
          field: `${at}.noReceiptReason`,
          message:
            'is required with noReceipt: why there is none, in a few words (e.g. "cash at a market stall")',
        });
      else if (LONG_DIGITS.test(why))
        issues.push({
          field: `${at}.noReceiptReason`,
          message: LONG_DIGITS_HINT,
        });
      else noReceipt = why;
    } else if (r.noReceiptReason !== undefined) {
      issues.push({
        field: `${at}.noReceiptReason`,
        message: 'goes with noReceipt: true only',
      });
    }
    let vat: Receipt['vat'] = null;
    if (r.vatInvoice && !vietnam) {
      issues.push({
        field: `${at}.vatInvoice`,
        message:
          'only Vietnamese books take VAT invoices (their input VAT for the bảng kê); give the receipt without it, its amount tax included',
      });
    } else if (r.vatInvoice) {
      const v = r.vatInvoice;
      const lines: NonNullable<Receipt['vat']>['lines'] = [];
      for (const [j, l] of v.lines.entries()) {
        const net = valueOf(
          await tryField(`${at}.vatInvoice.lines[${j}].net`, () =>
            claimAmount(fyo, l.net, `${at}.vatInvoice.lines[${j}].net`, true)
          )
        );
        const tax = valueOf(
          await tryField(`${at}.vatInvoice.lines[${j}].vat`, () =>
            claimAmount(fyo, l.vat, `${at}.vatInvoice.lines[${j}].vat`, true)
          )
        );
        if (net !== undefined && tax !== undefined)
          lines.push({ rate: l.rate, net, vat: tax });
      }
      const sum = lines.reduce((a, l) => a + l.net + l.vat, ZERO);
      if (
        amount !== undefined &&
        lines.length === v.lines.length &&
        sum !== amount
      )
        issues.push({
          field: `${at}.amount`,
          message: `is not the VAT invoice's net + VAT (${show(fyo, sum)})`,
        });
      // As the import's once-only compares them (issue 240): 1C26TAA and
      // c26taa are one invoice's.
      const id = [
        v.sellerTaxId.replace(/\s/g, ''),
        seriesKey(v.series),
        normalizeNumber(v.number),
      ].join('\u0000');
      const first = invoicesSeen.get(id);
      if (first !== undefined)
        issues.push({
          field: `${at}.vatInvoice`,
          message: `is receipt ${first}'s VAT invoice too: an invoice is claimed once`,
        });
      invoicesSeen.set(id, i);
      vat = {
        sellerTaxId: v.sellerTaxId.trim(),
        sellerName: v.sellerName?.trim() || null,
        series: v.series.trim(),
        number: v.number.trim(),
        lines,
      };
    }
    out.push({
      index: i,
      date: r.date,
      description: r.description.trim(),
      expenseAccount: expense ?? '',
      amount: amount ?? ZERO,
      source,
      noReceipt,
      vat,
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

/** #96: cash the claimant collected, netted against the claim. */
interface Collected {
  index: number;
  description: string;
  account: string;
  amount: Units;
}

/**
 * #96: the cash collected, each item checked and named by field. Refused
 * with a VAT-invoice receipt (lead r179, Q3a: it stays refused; the design
 * for when it's needed is team/agent-dev/plan-q3.md), the words naming
 * the two ways round it; on the payable or advance account, and
 * above the receipts (overLimit, details.reason OVER_LIMIT: the surplus is
 * income with its own entry).
 */
async function readCollected(
  fyo: Fyo,
  input: ClaimArgs,
  receipts: Receipt[]
): Promise<Collected[]> {
  const given = input.collected ?? [];
  if (!given.length) return [];
  const vat = receipts.filter((r) => r.vat).map((r) => r.index);
  if (vat.length)
    throw fieldError(
      'collected',
      `can't be netted on a claim with a VAT-invoice receipt (receipt${
        vat.length > 1 ? 's' : ''
      } ${vat.join(
        ', '
      )}): file it as two claims, the VAT invoices in one and the other receipts with \`collected\` in the other; or leave \`collected\` out and record the cash with its own entry (create_draft_journal_entry)`,
      'BUSINESS_RULE_VIOLATION',
      { receipts: vat }
    );
  const issues: FieldIssue[] = [];
  const out: Collected[] = [];
  for (const [i, c] of given.entries()) {
    const at = `collected[${i}]`;
    if (LONG_DIGITS.test(c.description))
      issues.push({ field: `${at}.description`, message: LONG_DIGITS_HINT });
    let account: string | null = null;
    try {
      account = (
        await claimAccount(fyo, c.account, `${at}.account`, 'collected')
      ).name;
    } catch (e) {
      if (!(e instanceof AgentToolError)) throw e;
      issues.push({ field: `${at}.account`, message: e.message });
    }
    let amount: Units | null = null;
    try {
      amount = claimAmount(fyo, c.amount, `${at}.amount`);
    } catch (e) {
      if (!(e instanceof AgentToolError)) throw e;
      issues.push({ field: `${at}.amount`, message: e.message });
    }
    out.push({
      index: i,
      description: c.description.trim(),
      account: account ?? '',
      amount: amount ?? ZERO,
    });
  }
  if (issues.length) throw validationError(issues);
  const spent = receipts.reduce((a, r) => a + r.amount, ZERO);
  const netted = out.reduce((a, c) => a + c.amount, ZERO);
  if (netted > spent)
    throw overLimit(
      'collected',
      `adds up to ${show(fyo, netted)}, more than the receipts (${show(
        fyo,
        spent
      )}): net only up to the receipts, and record the rest with its own income entry (create_draft_journal_entry)`,
      {
        reason: 'OVER_LIMIT',
        receipts: show(fyo, spent),
        collected: show(fyo, netted),
      }
    );
  return out;
}

/** #96: cash collected never goes to the payable or the advance. */
function checkCollectedAccounts(
  collected: Collected[],
  accounts: { advance: string | null; payable: string | null }
) {
  const issues: FieldIssue[] = [];
  for (const c of collected) {
    const field = `collected[${c.index}].account`;
    if (c.account === accounts.payable)
      issues.push({
        field,
        message:
          'is the reimbursement payable: cash collected goes to income or back to an asset, and the payable takes only the difference',
      });
    else if (c.account === accounts.advance)
      issues.push({
        field,
        message:
          'is the advance account: cash collected goes to income or back to an asset',
      });
  }
  if (issues.length) throw validationError(issues);
}

/**
 * The claim's identity: what it books, files by hash. #96's parts (a
 * volunteer, a line without a receipt, cash collected) are in it only when
 * given, so an employee's claim filed before #96 keeps its hash.
 */
function claimHash(
  input: ClaimArgs,
  receipts: Receipt[],
  kind: ClaimantKind,
  collected: Collected[]
) {
  return createHash('sha256')
    .update(
      canonical({
        date: input.date,
        ...(kind === 'volunteer' ? { claimant: kind } : {}),
        ...(collected.length
          ? {
              collected: collected.map((c) => ({
                description: c.description,
                account: c.account,
                amount: formatUnits(c.amount),
              })),
            }
          : {}),
        receipts: receipts.map((r) => ({
          ...(r.noReceipt ? { noReceipt: r.noReceipt } : {}),
          date: r.date,
          description: r.description,
          expenseAccount: r.expenseAccount,
          amount: formatUnits(r.amount),
          source: r.source ? r.source.sha256 : null,
          vat: r.vat
            ? {
                ...r.vat,
                lines: r.vat.lines.map((l) => ({
                  rate: l.rate,
                  net: formatUnits(l.net),
                  vat: formatUnits(l.vat),
                })),
              }
            : null,
        })),
      })
    )
    .digest('hex');
}

/** The import records of one source whose key starts with `prefix`. */
async function recordsOf(fyo: Fyo, source: string, prefix: string) {
  const rows = (await fyo.db.getAllRaw(AGENT_IMPORT_RECORD, {
    fields: ['sourceKey', 'referenceType', 'referenceName', 'importKey'],
    filters: { source },
  })) as {
    sourceKey: string;
    referenceType: string;
    referenceName: string;
    importKey: string;
  }[];
  return rows.filter((r) => r.sourceKey.startsWith(prefix));
}

interface ClaimDocs {
  /** The current filing (the call that filed it), or null: no claim. */
  filing: string | null;
  /** Its entry for the receipts that aren't VAT invoices, if any. */
  entry: Ref | null;
  /** Its receipts' VAT purchase invoices, by receipt index. */
  invoices: { index: number; ref: Ref }[];
  /** The entry settling its invoices, while it stands (not cancelled). */
  settlement: Ref | null;
  /** Some of its documents are gone (a draft discarded). */
  incomplete: boolean;
  /** None of its documents is left: the claim is gone. */
  gone: boolean;
  /**
   * Its entry or an invoice was cancelled (posted, then reversed to correct
   * it): the claim is gone and its reference can be filed again (verifier-2
   * r34 item 1). A cancelled VAT invoice can't be drafted again yet
   * (draftPurchaseVatInvoice refuses it, details.cancelled).
   */
  cancelled: boolean;
  /** The content hashes recorded for the current filing. */
  hashes: string[];
}

async function claimDocs(fyo: Fyo, key: string): Promise<ClaimDocs> {
  const none: ClaimDocs = {
    filing: null,
    entry: null,
    invoices: [],
    settlement: null,
    incomplete: false,
    gone: true,
    cancelled: false,
    hashes: [],
  };
  const claimId = importRecordId(CLAIM_SOURCE.claim, key);
  if (!(await fyo.db.exists(AGENT_IMPORT_RECORD, claimId))) return none;
  const filing = (
    (await fyo.db.get(AGENT_IMPORT_RECORD, claimId)) as { importKey: string }
  ).importKey;
  const ours = async (source: string, prefix: string) =>
    (await recordsOf(fyo, source, prefix)).filter(
      (r) => r.importKey === filing
    );
  const parts: { ref: Ref; raw: Record<string, unknown> | null }[] = [];
  const part = async (r: { referenceType: string; referenceName: string }) => {
    const ref = docRef(r.referenceType, r.referenceName);
    const raw = await loadRaw(fyo, ref.schemaName, ref.name);
    parts.push({ ref, raw });
    return raw ? ref : null;
  };
  const [e] = (await ours(CLAIM_SOURCE.entry, key)).filter(
    (r) => r.sourceKey === key
  );
  const entry = e ? await part(e) : null;
  const invoices: ClaimDocs['invoices'] = [];
  for (const r of await ours(CLAIM_SOURCE.invoice, `${key}\u0000`)) {
    const ref = await part(r);
    if (ref)
      invoices.push({ index: Number(r.sourceKey.slice(key.length + 1)), ref });
  }
  invoices.sort((a, b) => a.index - b.index);
  const s = await findImportRecord(
    fyo,
    CLAIM_SOURCE.settlement,
    `${key}\u0000${filing}`
  );
  const sRaw = s ? await loadRaw(fyo, s.schemaName, s.name) : null;
  const settlement =
    s && sRaw && !sRaw.cancelled ? docRef(s.schemaName, s.name) : null;
  const left = parts.filter((p) => p.raw);
  const hashes = (await ours(CLAIM_SOURCE.content, `${key}\u0000`)).map((r) =>
    r.sourceKey.slice(key.length + 1)
  );
  return {
    filing,
    entry,
    invoices,
    settlement,
    incomplete: left.length > 0 && left.length < parts.length,
    gone: left.length === 0,
    cancelled: left.some((p) => p.raw!.cancelled),
    hashes,
  };
}

/** The claim's documents, in order: invoices, entry, settlement. */
const claimRefs = (d: ClaimDocs): Ref[] => [
  ...d.invoices.map((i) => i.ref),
  ...(d.entry ? [d.entry] : []),
  ...(d.settlement ? [d.settlement] : []),
];

/* ------------------------------------------------------------------ */
/* #96: who claims, and the lines without a receipt                     */
/* ------------------------------------------------------------------ */

/** The claim's current filing (its claim record's import key), or null. */
async function filingOf(fyo: Fyo, key: string): Promise<string | null> {
  const id = importRecordId(CLAIM_SOURCE.claim, key);
  if (!(await fyo.db.exists(AGENT_IMPORT_RECORD, id))) return null;
  return ((await fyo.db.get(AGENT_IMPORT_RECORD, id)) as { importKey: string })
    .importKey;
}

/**
 * #96: a filing's claimant and its receipt lines: how many, and how many
 * marked as having no receipt. Read from the current filing's records only,
 * so a claim discarded and filed again counts its new lines. A claim filed
 * before #96 has no line records: 0 and 0.
 */
async function claimFacts(fyo: Fyo, key: string, filing: string | null) {
  const mine = async (source: string, prefix: string) =>
    filing === null
      ? []
      : (await recordsOf(fyo, source, prefix)).filter(
          (r) => r.importKey === filing
        );
  const volunteer = (await mine(CLAIM_SOURCE.volunteer, key)).some(
    (r) => r.sourceKey === key
  );
  return {
    claimant: (volunteer ? 'volunteer' : 'employee') as ClaimantKind,
    lines: (await mine(CLAIM_SOURCE.receipt, `${key}\u0000`)).length,
    withoutReceipt: (await mine(CLAIM_SOURCE.noReceipt, `${key}\u0000`)).length,
  };
}

/**
 * #96, for the approval card and the batch page: a claim document's
 * receipt lines and how many have no receipt, from the current filing's
 * records; null for a document no claim filed lines on. Read-only, outside
 * the signed content.
 */
export async function claimReceiptsOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<{
  claimant: ClaimantKind;
  party: string;
  reference: string;
  lines: number;
  withoutReceipt: number;
} | null> {
  const rows = (await fyo.db.getAllRaw(AGENT_IMPORT_RECORD, {
    fields: ['source', 'sourceKey', 'importKey'],
    filters: {
      source: ['in', [CLAIM_SOURCE.receipt, CLAIM_SOURCE.noReceipt]],
      referenceType: schemaName,
      referenceName: name,
    } as never,
  })) as { source: string; sourceKey: string; importKey: string }[];
  const keys = new Set(
    rows.map((r) => r.sourceKey.slice(0, r.sourceKey.lastIndexOf('\u0000')))
  );
  for (const key of [...keys].sort()) {
    const filing = await filingOf(fyo, key);
    const ours = rows.filter(
      (r) =>
        r.importKey === filing &&
        r.sourceKey.slice(0, r.sourceKey.lastIndexOf('\u0000')) === key
    );
    const lines = ours.filter((r) => r.source === CLAIM_SOURCE.receipt).length;
    if (!lines) continue;
    const [party, reference] = key.split('\u0000');
    return {
      claimant: (await claimFacts(fyo, key, filing)).claimant,
      party,
      reference,
      lines,
      withoutReceipt: ours.filter((r) => r.source === CLAIM_SOURCE.noReceipt)
        .length,
    };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* lead r40: an advance cancelled under a drafted claim                 */
/* ------------------------------------------------------------------ */

interface AdvanceFlag {
  code: 'ADVANCE_CANCELLED';
  reference: string | null;
  journalEntry: string | null;
  /** The employee's advances that were cancelled. */
  advances: string[];
  /** What the claim credits to the advance beyond what is open. */
  beyond: string;
  message: string;
}

/** The employee's advance entries (a debit to the account) cancelled. */
async function cancelledAdvances(fyo: Fyo, advance: string, employee: string) {
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'debit'],
    filters: { account: advance, party: employee },
  })) as { parent: string; debit: unknown }[];
  const out: string[] = [];
  for (const name of new Set(
    rows
      .filter((r) => (parseUnits(String(r.debit ?? 0)) ?? ZERO) > ZERO)
      .map((r) => r.parent)
  )) {
    const raw = await loadRaw(fyo, JOURNAL_ENTRY, name);
    if (raw?.cancelled) out.push(name);
  }
  return out.sort();
}

/**
 * Lead r40 (a, made strong): a claim drafted while an advance was open
 * credits that advance; if the advance is then cancelled, the claim's
 * credit to it is wrong (the employee paid out of pocket: it belongs on
 * the payable). The drafts crediting the advance are taken in date order
 * against what is posted; a claim's entry or settlement whose credit goes
 * beyond it is flagged ADVANCE_CANCELLED, by claim key.
 */
async function advanceFlags(
  fyo: Fyo,
  advance: string | null,
  employee: string
): Promise<Map<string, AdvanceFlag>> {
  const flags = new Map<string, AdvanceFlag>();
  if (!advance) return flags;
  const advances = await cancelledAdvances(fyo, advance, employee);
  if (!advances.length) return flags;
  const posted = await postedBalance(fyo, advance, employee);
  let left = posted > ZERO ? posted : ZERO;
  const credit = new Map<string, Units>();
  for (const l of await draftJournalLines(fyo, [advance]))
    if (l.party === employee && l.credit > ZERO)
      credit.set(l.entry, (credit.get(l.entry) ?? ZERO) + l.credit);
  const claimOf = new Map<string, string>();
  for (const r of await recordsOf(
    fyo,
    CLAIM_SOURCE.claim,
    `${employee}\u0000`
  )) {
    const d = await claimDocs(fyo, r.sourceKey);
    for (const ref of [d.entry, d.settlement])
      if (ref) claimOf.set(ref.name, r.sourceKey);
  }
  const dated = await Promise.all(
    [...credit.keys()].map(async (name) => ({
      name,
      date:
        dateToISO((await loadRaw(fyo, JOURNAL_ENTRY, name))?.date as never) ??
        '',
    }))
  );
  dated.sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.name < b.name ? -1 : 1
  );
  for (const { name } of dated) {
    const c = credit.get(name)!;
    const beyond = c - left;
    left = left > c ? left - c : ZERO;
    const key = claimOf.get(name);
    if (beyond <= ZERO || !key || flags.has(key)) continue;
    const reference = key.split('\u0000')[1];
    flags.set(key, {
      code: 'ADVANCE_CANCELLED',
      reference,
      journalEntry: name,
      advances,
      beyond: show(fyo, beyond),
      message: `claim ${reference} (${name}) credits ${show(
        fyo,
        beyond
      )} to the advance beyond what is open: the advance ${advances.join(
        ', '
      )} was cancelled. Discard the claim's drafts and draft it again: it will credit the payable`,
    });
  }
  return flags;
}

/** The advance account a claim's documents credit (for its flag). */
async function claimAdvanceAccount(
  fyo: Fyo,
  d: ClaimDocs,
  employee: string
): Promise<string | null> {
  for (const ref of [d.entry, d.settlement]) {
    if (!ref) continue;
    for (const row of ((await loadDoc(fyo, JOURNAL_ENTRY, ref.name, 'name'))
      .accounts as Doc[]) ?? []) {
      if (row.party !== employee || unitsOf(row.credit) <= ZERO) continue;
      const acc = (await loadRaw(fyo, 'Account', row.account as string)) as {
        rootType?: string;
      } | null;
      if (acc?.rootType === 'Asset') return row.account as string;
    }
  }
  return null;
}

async function claimFlag(fyo: Fyo, key: string, d: ClaimDocs) {
  const employee = key.split('\u0000')[0];
  const advance = await claimAdvanceAccount(fyo, d, employee);
  return (await advanceFlags(fyo, advance, employee)).get(key) ?? null;
}

/** Where a claim stands, from its documents. */
async function claimState(
  fyo: Fyo,
  d: ClaimDocs,
  flag: AdvanceFlag | null = null
) {
  const documents = await Promise.all(
    claimRefs(d).map((r) => documentOut(fyo, r))
  );
  const drafts = documents.filter((x) => x.status === 'Draft');
  const state = d.cancelled
    ? 'cancelled'
    : d.incomplete || flag
    ? 'incomplete'
    : drafts.length
    ? 'awaiting approval'
    : d.invoices.length && !d.settlement
    ? 'awaiting settlement'
    : 'posted';
  const next =
    state === 'awaiting approval'
      ? d.settlement
        ? 'request_approval (or request_batch_approval) for the settlement, then submit it'
        : d.invoices.length
        ? 'request_batch_approval for the drafts (the VAT invoices first), then submit_batch; then settle_expense_claim'
        : 'request_approval (or request_batch_approval) for the draft, then submit_document'
      : state === 'awaiting settlement'
      ? 'settle_expense_claim: its VAT invoices are posted; draft the entry that settles them'
      : state === 'incomplete' && flag
      ? "its advance was cancelled: discard the claim's drafts and draft it again; it will credit the payable"
      : state === 'incomplete'
      ? 'a draft of this claim was discarded: discard its other drafts too, then file the claim again'
      : null;
  return { state, documents, next, flags: flag ? [flag] : [] };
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
  fyo: Fyo,
  employee: string,
  reference: string,
  receipts: Receipt[],
  remark: string | null,
  more: {
    kind: ClaimantKind;
    collected: Collected[];
    /** What the advance and the payable take (the netting closes on it). */
    credited?: { advance: Units; payable: Units };
  } = {
    kind: 'employee',
    collected: [],
  },
  language: RemarkLanguage = 'en'
) {
  if (language !== 'en') {
    // Task lr1: vi or pl, amounts in its format.
    const amount = (u: Units) =>
      remarkAmount(language, show(fyo, u), companyCurrency(fyo));
    const w = REMARK_WORDS;
    const items = receipts
      .map(
        (r) =>
          `${r.description}${
            r.noReceipt ? w.noReceipt[language](r.noReceipt) : ''
          }`
      )
      .join('; ');
    const collected = more.collected.length
      ? w.claimCollected[language](
          more.collected
            .map((c) => `${c.description} ${amount(c.amount)}`)
            .join('; '),
          more.credited && more.credited.advance > ZERO
            ? amount(more.credited.advance)
            : null,
          amount(more.credited?.payable ?? ZERO)
        )
      : '';
    const local = `${w.claimHead[language](
      more.kind === 'volunteer',
      reference,
      employee
    )}: ${items}${collected}${remark ? ` — ${remark}` : ''}`;
    return local.length > 2000 ? `${local.slice(0, 1999)}…` : local;
  }
  // #96: a line without a receipt says so; the cash collected is listed.
  const what = receipts
    .map(
      (r) =>
        `${r.description}${r.noReceipt ? ` (no receipt: ${r.noReceipt})` : ''}`
    )
    .join('; ');
  const less = more.collected.length
    ? `; less collected: ${more.collected
        .map((c) => `${c.description} ${show(fyo, c.amount)}`)
        .join('; ')}${
        // Product/UX r175 S4: the sum closes on what is left to pay.
        more.credited && more.credited.advance > ZERO
          ? `; from the advance ${show(fyo, more.credited.advance)}`
          : ''
      }; to pay ${show(fyo, more.credited?.payable ?? ZERO)}`
    : '';
  const text = `${
    more.kind === 'volunteer' ? 'Volunteer expense claim' : 'Expense claim'
  } ${reference} (${employee}): ${what}${less}${remark ? ` — ${remark}` : ''}`;
  return text.length > 2000 ? `${text.slice(0, 1999)}…` : text;
}

async function invoiceOut(fyo: Fyo, ref: Ref) {
  const raw = await loadRaw(fyo, ref.schemaName, ref.name);
  return {
    ...ref,
    seller: (raw?.party as string) ?? null,
    series: (raw?.invoiceSeries as string) ?? null,
    number: (raw?.invoiceNumber as string) ?? null,
    date: raw ? dateToISO(raw.date as never) : null,
    grandTotal: raw ? show(fyo, unitsOf(raw.baseGrandTotal)) : null,
  };
}

async function claimResult(
  fyo: Fyo,
  employee: string,
  reference: string,
  d: ClaimDocs,
  extra: Record<string, unknown>
) {
  const state = await claimState(
    fyo,
    d,
    await claimFlag(fyo, claimKey(employee, reference), d)
  );
  const facts = await claimFacts(fyo, claimKey(employee, reference), d.filing);
  return {
    employee,
    reference,
    claimant: facts.claimant,
    receiptLines: facts.lines,
    withoutReceipt: facts.withoutReceipt,
    ...state,
    journalEntry: d.entry ? await entryOut(fyo, d.entry.name) : null,
    invoices: await Promise.all(d.invoices.map((i) => invoiceOut(fyo, i.ref))),
    settlement: d.settlement ? await entryOut(fyo, d.settlement.name) : null,
    drafts: state.documents
      .filter((x) => x.status === 'Draft')
      .map((x) => docRef(x.schemaName, x.name)),
    ...extra,
  };
}

/** A refusal of draftPurchaseVatInvoice, named at the receipt's field. */
function atReceipt(e: unknown, at: string): unknown {
  if (!(e instanceof AgentToolError)) return e;
  const map = (f: string | undefined) =>
    !f
      ? `${at}.vatInvoice`
      : f.startsWith('vendor')
      ? `${at}.vatInvoice.sellerTaxId`
      : f === 'series' || f === 'number' || f.startsWith('lines')
      ? `${at}.vatInvoice.${f}`
      : f === 'date'
      ? `${at}.date`
      : f === 'account'
      ? `${at}.expenseAccount`
      : `${at}.vatInvoice`;
  const field = map(e.details?.field as string | undefined);
  const issues = (
    (e.details?.issues as FieldIssue[] | undefined) ?? [
      { field: e.details?.field as string, message: e.message },
    ]
  ).map((i) => ({ field: map(i.field), message: i.message }));
  return new AgentToolError(e.code, `${field}: ${e.message}`, {
    ...e.details,
    field,
    issues,
  });
}

/** Issue 287: the claim's draft bills whose VAT this company can't deduct. */
async function vatNotDeductedWarnings(
  fyo: Fyo,
  invoices: { index: number; ref: Ref }[]
) {
  const out = [];
  for (const { index, ref } of invoices) {
    const note = await vatNotDeductedNote(
      await fyo.doc.getDoc(ref.schemaName, ref.name)
    );
    if (note)
      out.push({
        code: 'VAT_NOT_DEDUCTED',
        receipt: index,
        invoice: ref,
        message: note.message,
      });
  }
  return out;
}

/** The other claim (still standing) that has this invoice, if any. */
async function claimOfInvoice(fyo: Fyo, invoice: string, key: string) {
  for (const r of await recordsOf(fyo, CLAIM_SOURCE.invoice, '')) {
    if (r.referenceName !== invoice) continue;
    const other = r.sourceKey.slice(0, r.sourceKey.lastIndexOf('\u0000'));
    if (other === key) continue;
    const d = await claimDocs(fyo, other);
    if (
      !d.gone &&
      !d.cancelled &&
      d.invoices.some((i) => i.ref.name === invoice)
    )
      return other.split('\u0000');
  }
  return null;
}

/**
 * An invoice a claim settles: the employee paid it in full, so nothing of
 * it may be settled already (posted) or about to be (another draft entry or
 * payment naming it). The same VAT invoice can't settle twice (lead r38).
 */
async function settleable(fyo: Fyo, ref: Ref, except: string | null) {
  const raw = (await loadRaw(fyo, ref.schemaName, ref.name))!;
  const grand = unitsOf(raw.baseGrandTotal);
  const open = unitsOf(raw.outstandingAmount);
  if (raw.submitted && open !== grand)
    return `${ref.name} is already ${
      open === ZERO ? '' : 'partly '
    }settled (outstanding ${show(fyo, open)} of ${show(
      fyo,
      grand
    )}): a claim settles an invoice the employee paid in full`;
  const naming = [
    ...(
      (await fyo.db.getAllRaw('JournalEntryAccount', {
        fields: ['parent'],
        filters: { referenceName: ref.name },
      })) as { parent: string }[]
    ).map((r) => [JOURNAL_ENTRY, r.parent]),
    ...(
      (await fyo.db.getAllRaw('PaymentFor', {
        fields: ['parent'],
        filters: { referenceName: ref.name },
      })) as { parent: string }[]
    ).map((r) => ['Payment', r.parent]),
  ];
  for (const [schema, name] of naming) {
    if (name === except) continue;
    const doc = await loadRaw(fyo, schema, name);
    if (doc && !doc.submitted && !doc.cancelled)
      return `${ref.name} is named by the draft ${schema} ${name}, which would settle it too; discard that draft first`;
  }
  return null;
}

export const createDraftExpenseClaimTool: WriteTool = {
  name: 'create_draft_expense_claim',
  kind: 'write',
  logRequest: logClaimRequest,
  description:
    "#44: DRAFT an employee's expense claim from their receipts: one journal entry, Dr each receipt's expense account / Cr the employee's open advance (VN 141: posted, less what other drafts already credit, so two draft claims can't settle one advance twice) and, for the rest, the reimbursement payable (VN 3388; elsewhere `payableAccount` is required), both with the employee as party. In Vietnam a receipt that is a VAT invoice in the company's name (`vatInvoice`: the seller's tax code, series, number, and net and VAT per rate as printed; their sum is the amount) becomes a DRAFT purchase invoice to the seller instead, on the receipt's expense account, its input VAT as printed (so it is in the bảng kê). An invoice already in the books (from another claim, or import_purchase_invoices) is used, not drafted twice; one another claim already has, or one already settled, is refused. A journal entry can't settle a draft invoice, so such a claim takes two batches: first the invoices (and the entry for the other receipts), then, once they are posted, settle_expense_claim drafts the entry settling them. A receipt's file (`source`, as attach_source: PDF, image or XML; all files at most 10 MB per call) is attached to its document for the approver; the tool-call log keeps its hash and size only, and a receipt without one is named in `warnings` (SOURCE_MISSING: attach it with attach_source before requesting approval). Refused by receipt and field: an expense account that isn't an enabled expense leaf in the company currency, an amount below the minor unit, a date after the claim, a description with 9 or more digits in a row, a VAT invoice outside Vietnam or whose net + VAT is not the amount. The same employee and reference again: the same documents (duplicate true) and where the claim stands; a different claim under them is a CONFLICT while its documents stand (drafts or posted); once they are discarded or cancelled, the reference can be filed again. #96, volunteers: `volunteer` instead of `employee` (any party; no advance unless `advanceAccount` is given; the payable as the company names it). A line may have no receipt (`noReceipt` with `noReceiptReason`): allowed, marked in the entry's remark and counted for the approver (`withoutReceipt`), no SOURCE_MISSING. Cash the claimant collected for the organisation (`collected`: raffle sales to income, a change float back to its asset) is netted, one credit line each, so the payable takes only the difference; refused above the receipts (details.reason OVER_LIMIT: record the surplus with its own income entry), on the payable or advance, or with a VAT-invoice receipt (file two claims: the VAT invoices in one, `collected` with the other receipts; or leave `collected` out and record the cash with its own entry, create_draft_journal_entry). The payment drafted from the bank line (create_draft_from_bank_line, type JournalEntry, the payable as `account`, the claimant as `party`) settles it: get_expense_claims says paid once it is posted. Posts nothing: request_batch_approval for `drafts`, then submit_batch.",
  input: claimInput,
  async run(ctx, input: ClaimArgs, call) {
    const { fyo } = ctx;
    const { party: employee, kind } = await claimantOf(fyo, input);
    const reference = input.reference.trim();
    const key = claimKey(employee, reference);
    const remark = checkRemark(input.remark, 'remark');
    const receipts = await readReceipts(fyo, input);
    const collected = await readCollected(fyo, input, receipts);
    const hash = claimHash(input, receipts, kind, collected);

    const before = await claimDocs(fyo, key);
    if (!before.gone && !before.cancelled) {
      const head = claimRefs(before)[0];
      if (before.incomplete || !before.hashes.includes(hash))
        throw new AgentToolError(
          'CONFLICT',
          `reference: ${employee} already has ${
            before.incomplete ? 'an incomplete' : 'a different'
          } claim ${reference} (${
            head.name
          }); discard its drafts first, or give this claim another reference`,
          {
            field: 'reference',
            issues: [
              {
                field: 'reference',
                message: 'conflicts with an earlier claim',
              },
            ],
            existing: head,
          }
        );
      return {
        result: await claimResult(fyo, employee, reference, before, {
          created: false,
          duplicate: true,
        }),
        reference: head,
      };
    }

    // #96: a volunteer's claim credits an advance only when one is named.
    const advance =
      input.settleAdvance !== false &&
      (kind === 'employee' || input.advanceAccount?.trim())
        ? await advanceAccount(fyo, input.advanceAccount)
        : null;
    let payable: string | null = null;
    const payableOf = async () =>
      (payable ??= await payableAccount(fyo, input.payableAccount));
    if (input.payableAccount) await payableOf();
    if (collected.length)
      checkCollectedAccounts(collected, {
        advance,
        payable: await payableOf().catch(() => null),
      });

    const plain = receipts.filter((r) => !r.vat);
    const done = await withDbTransaction(fyo, async () => {
      const record = (source: string, sourceKey: string, ref: Ref) =>
        writeImportRecord(fyo, {
          source,
          sourceKey,
          schemaName: ref.schemaName,
          name: ref.name,
          agentId: input.agentId,
          key: call.key,
        });

      // The VAT invoices first: their refusals name the receipt.
      const invoices: {
        index: number;
        ref: Ref;
        created: boolean;
        duplicate: boolean;
      }[] = [];
      for (const r of receipts) {
        if (!r.vat) continue;
        const at = `receipts[${r.index}]`;
        let out;
        try {
          out = await draftPurchaseVatInvoice(
            fyo,
            {
              vendor: {
                taxId: r.vat.sellerTaxId,
                ...(r.vat.sellerName ? { name: r.vat.sellerName } : {}),
              },
              series: r.vat.series,
              number: r.vat.number,
              date: r.date,
              account: r.expenseAccount,
              lines: r.vat.lines.map((l) => ({
                rate: l.rate,
                net: formatUnits(l.net),
                vat: formatUnits(l.vat),
              })),
              description: r.description,
            },
            { agentId: input.agentId, key: call.key }
          );
        } catch (e) {
          throw atReceipt(e, at);
        }
        const ref = docRef(out.draft.schemaName, out.draft.name);
        if (out.duplicate) {
          // Already in the books: an expense line, not yet claimed or settled.
          for (const a of out.lineAccounts) {
            const acc = (await loadRaw(fyo, 'Account', a)) as {
              rootType?: string;
            } | null;
            if (acc?.rootType !== 'Expense')
              throw fieldError(
                `${at}.vatInvoice`,
                `${ref.name} is in the books on ${a}, not an expense account: a claim takes expense receipts only`,
                'CONFLICT',
                { invoice: ref }
              );
          }
          const other = await claimOfInvoice(fyo, ref.name, key);
          if (other)
            throw fieldError(
              `${at}.vatInvoice`,
              `${ref.name} is already claimed by ${other[0]} (${other[1]}): the same VAT invoice can't be claimed twice`,
              'CONFLICT',
              {
                invoice: ref,
                claim: { employee: other[0], reference: other[1] },
              }
            );
          const why = await settleable(fyo, ref, null);
          if (why)
            throw fieldError(`${at}.vatInvoice`, why, 'CONFLICT', {
              invoice: ref,
            });
        }
        if (out.created) await putSource(fyo, ref, r.source);
        await record(CLAIM_SOURCE.invoice, `${key}\u0000${r.index}`, ref);
        if (out.created) await call.attach(ref.schemaName, ref.name);
        invoices.push({
          index: r.index,
          ref,
          created: out.created,
          duplicate: out.duplicate,
        });
      }

      // The other receipts: one entry, as before.
      let entry: Ref | null = null;
      let settled = { advance: ZERO, payable: ZERO };
      if (plain.length) {
        const total = plain.reduce((a, r) => a + r.amount, ZERO);
        // #96: the cash collected is netted: the credits take the rest.
        const netted = collected.reduce((a, c) => a + c.amount, ZERO);
        const c = await credits(fyo, employee, total - netted, {
          advance,
          payable: payableOf,
        });
        const name = await createDraftJournalEntry(fyo, {
          date: input.date,
          referenceNumber: reference,
          referenceDate: null,
          // Task en1: with its English copy.
          ...remarkPair(fyo, (language) =>
            remarkOf(
              fyo,
              employee,
              reference,
              plain,
              remark,
              {
                kind,
                collected,
                credited: { advance: c.advance, payable: c.payable },
              },
              language
            )
          ),
          lines: [
            ...plain.map((r) => ({
              account: r.expenseAccount,
              amount: r.amount,
            })),
            ...collected.map((x) => ({
              account: x.account,
              amount: -x.amount,
            })),
            ...c.lines,
          ],
        });
        entry = docRef(JOURNAL_ENTRY, name);
        for (const r of plain) await putSource(fyo, entry, r.source);
        await record(CLAIM_SOURCE.entry, key, entry);
        await call.attach(JOURNAL_ENTRY, name);
        settled = { advance: c.advance, payable: c.payable };
      }
      const head = entry ?? invoices[0].ref;
      await record(CLAIM_SOURCE.claim, key, head);
      await record(CLAIM_SOURCE.content, `${key}\u0000${hash}`, head);
      // #96: each line on its document, and those marked as having no
      // receipt; the filing's claimant when a volunteer.
      for (const r of receipts) {
        const on = r.vat
          ? invoices.find((i) => i.index === r.index)!.ref
          : entry!;
        await record(CLAIM_SOURCE.receipt, `${key}\u0000${r.index}`, on);
        if (r.noReceipt)
          await record(CLAIM_SOURCE.noReceipt, `${key}\u0000${r.index}`, on);
      }
      if (kind === 'volunteer') await record(CLAIM_SOURCE.volunteer, key, head);
      return { head, invoices, settled };
    });

    const warnings = [
      ...receipts
        .filter((r) => !r.source && !r.noReceipt)
        .map((r) => ({
          code: 'SOURCE_MISSING',
          receipt: r.index,
          message: `receipt ${r.index} (${r.description}) has no file; attach it with attach_source before requesting approval`,
        })),
      ...done.invoices
        .filter((i) => i.duplicate)
        .map((i) => ({
          code: 'VAT_INVOICE_IN_BOOKS',
          receipt: i.index,
          invoice: i.ref,
          message: `receipt ${i.index}'s VAT invoice is already in the books as ${i.ref.name}: used, not drafted again`,
        })),
      ...(await vatNotDeductedWarnings(fyo, done.invoices)),
    ];
    const d = await claimDocs(fyo, key);
    return {
      result: await claimResult(fyo, employee, reference, d, {
        created: true,
        duplicate: false,
        settled: {
          advance: show(fyo, done.settled.advance),
          payable: show(fyo, done.settled.payable),
        },
        ...(collected.length
          ? {
              collected: collected.map((c) => ({
                description: c.description,
                account: c.account,
                amount: show(fyo, c.amount),
              })),
            }
          : {}),
        warnings,
      }),
      reference: done.head,
    };
  },
};

/* ------------------------------------------------------------------ */
/* settle_expense_claim                                                 */
/* ------------------------------------------------------------------ */

const settleInput = s.object({
  ...writeFields,
  employee: s.optional(employeeField),
  volunteer: volunteerField,
  reference: referenceField('The claim’s reference, as filed.'),
  date: s.date(
    'The settlement date: on or after the invoices’ dates, e.g. the day they were approved.'
  ),
  advanceAccount: advanceField,
  payableAccount: payableField,
  settleAdvance: s.optional(
    s.boolean(
      'Credit the employee’s open advance first (default true); false credits the payable only.'
    )
  ),
  remark: remarkField,
});
type SettleArgs = InferShape<typeof settleInput.shape> & Who;

export const settleExpenseClaimTool: WriteTool = {
  name: 'settle_expense_claim',
  kind: 'write',
  description:
    "#44: the second batch of a claim with VAT invoices. Once its purchase invoices are posted, DRAFT the entry that settles them: Dr each invoice's payable (331, the seller as party, against the invoice) / Cr the employee's open advance first (VN 141) and the reimbursement payable for the rest (VN 3388), as create_draft_expense_claim credits. Refused: a claim with no VAT invoices, invoices not yet posted (named), an invoice already settled in part or whole or named by another draft entry or payment (it can't settle twice), a date before an invoice. Once only per claim: the same call again gives the same entry (duplicate true). Posts nothing: request_approval, then submit_document.",
  input: settleInput,
  async run(ctx, input: SettleArgs, call) {
    const { fyo } = ctx;
    const { party: employee } = await claimantOf(fyo, input);
    const reference = input.reference.trim();
    const key = claimKey(employee, reference);
    const remark = checkRemark(input.remark, 'remark');
    const d = await claimDocs(fyo, key);
    if (d.gone)
      throw fieldError(
        'reference',
        `${employee} has no claim ${reference} (create_draft_expense_claim)`,
        'NOT_FOUND'
      );
    if (d.cancelled || d.incomplete)
      throw fieldError(
        'reference',
        `claim ${reference} is ${
          d.cancelled ? 'cancelled' : 'incomplete (a draft was discarded)'
        }: file it again`,
        'CONFLICT'
      );
    if (!d.invoices.length)
      throw fieldError(
        'reference',
        `claim ${reference} has no VAT invoices: its entry settles it already`,
        'BUSINESS_RULE_VIOLATION'
      );
    const flag = await claimFlag(fyo, key, d);
    if (flag) throw fieldError('reference', flag.message, 'CONFLICT', { flag });
    if (d.settlement)
      return {
        result: await claimResult(fyo, employee, reference, d, {
          created: false,
          duplicate: true,
        }),
        reference: d.settlement,
      };
    const drafts: Ref[] = [];
    for (const i of d.invoices) {
      const raw = (await loadRaw(fyo, i.ref.schemaName, i.ref.name))!;
      if (!raw.submitted) drafts.push(i.ref);
      const day = dateToISO(raw.date as never) ?? '';
      if (input.date < day)
        throw fieldError(
          'date',
          `is before ${i.ref.name}'s date ${day}`,
          'VALIDATION_ERROR'
        );
    }
    if (drafts.length)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `reference: the claim's invoices ${drafts
          .map((x) => x.name)
          .join(
            ', '
          )} aren't posted yet: request_batch_approval, submit_batch, then settle`,
        { field: 'reference', drafts }
      );

    // #96: a volunteer's claim (as filed) credits an advance only when named.
    const { claimant } = await claimFacts(fyo, key, d.filing);
    const advance =
      input.settleAdvance !== false &&
      (claimant === 'employee' || input.advanceAccount?.trim())
        ? await advanceAccount(fyo, input.advanceAccount)
        : null;
    let payable: string | null = null;
    const payableOf = async () =>
      (payable ??= await payableAccount(fyo, input.payableAccount));
    if (input.payableAccount) await payableOf();

    const done = await withDbTransaction(fyo, async () => {
      const lines: DraftLine[] = [];
      let total = ZERO;
      for (const i of d.invoices) {
        const why = await settleable(fyo, i.ref, null);
        if (why)
          throw new AgentToolError('CONFLICT', `reference: ${why}`, {
            field: 'reference',
            invoice: i.ref,
          });
        const raw = (await loadRaw(fyo, i.ref.schemaName, i.ref.name))!;
        const grand = unitsOf(raw.baseGrandTotal);
        lines.push({
          account: raw.account as string,
          amount: grand,
          party: raw.party as string,
          against: i.ref,
        });
        total += grand;
      }
      const c = await credits(fyo, employee, total, {
        advance,
        payable: payableOf,
      });
      const names = d.invoices.map((i) => i.ref.name).join(', ');
      // Task en1: with its English copy.
      const cut = (text: string) =>
        text.length > 2000 ? `${text.slice(0, 1999)}…` : text;
      const pair = remarkPair(fyo, (language) =>
        cut(
          language === 'en'
            ? `${
                claimant === 'volunteer'
                  ? 'Volunteer expense claim'
                  : 'Expense claim'
              } ${reference} (${employee}): settles VAT invoices ${names}${
                remark ? ` — ${remark}` : ''
              }`
            : `${REMARK_WORDS.claimHead[language](
                claimant === 'volunteer',
                reference,
                employee
              )}: ${REMARK_WORDS.claimSettlesVat[language](names)}${
                remark ? ` — ${remark}` : ''
              }`
        )
      );
      const name = await createDraftJournalEntry(fyo, {
        date: input.date,
        referenceNumber: reference,
        referenceDate: null,
        ...pair,
        lines: [...lines, ...c.lines],
      });
      const ref = docRef(JOURNAL_ENTRY, name);
      await writeImportRecord(fyo, {
        source: CLAIM_SOURCE.settlement,
        sourceKey: `${key}\u0000${d.filing ?? ''}`,
        schemaName: JOURNAL_ENTRY,
        name,
        agentId: input.agentId,
        key: call.key,
      });
      await call.attach(JOURNAL_ENTRY, name);
      return { ref, advance: c.advance, payable: c.payable };
    });
    return {
      result: await claimResult(
        fyo,
        employee,
        reference,
        await claimDocs(fyo, key),
        {
          created: true,
          duplicate: false,
          settled: {
            advance: show(fyo, done.advance),
            payable: show(fyo, done.payable),
          },
        }
      ),
      reference: done.ref,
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
        // Task lr1: the remark in the company's language; en1: and its
        // English copy.
        ...remarkPair(fyo, (language) =>
          language === 'en'
            ? `Advance returned by ${employee} (${input.how})${
                remark ? `: ${remark}` : ''
              }`
            : REMARK_WORDS.advanceReturned[language](
                employee,
                input.how,
                remark
              )
        ),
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
  employee: s.optional(employeeField),
  volunteer: volunteerField,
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
    '#44: DRAFT the payment of what the company owes an employee (#96: or a `volunteer`) for their claims: a Bank or Cash Entry, Dr the reimbursement payable (VN 3388; elsewhere `payableAccount`) with the employee as party / Cr the bank or cash account. `amount` defaults to all that is owed (the posted balance, less draft reimbursements); more is refused. Posts nothing: request_approval, then submit_document.',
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
    const { party: employee, kind } = await claimantOf(fyo, input);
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
        // Task lr1: the remark in the company's language; en1: and its
        // English copy.
        ...remarkPair(fyo, (language) =>
          language === 'en'
            ? `Reimbursement to ${employee}${remark ? `: ${remark}` : ''}`
            : REMARK_WORDS.reimbursement[language](employee, remark)
        ),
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
        claimant: kind,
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
  volunteer: s.optional(
    s.string({
      max: 140,
      description: '#96: one volunteer (party name), as `employee` does.',
    })
  ),
  status: s.optional(
    s.enum(
      ['open', 'all'] as const,
      'open (default): employees with an open advance, an amount owed, a draft, a claim not yet posted or a salary deduction not yet paid, and (r180) employees with a claim paid on or after paidFrom (the paid claims of everyone else are counted in paidClaimsHidden and the note); all: every employee with a claim, advance or reimbursement.'
    )
  ),
  paidFrom: s.optional(
    s.date(
      "r180: with status open, also list employees with a claim paid on or after this date (paidOn). Default: the first day of asOf's month, or of the company's today's month without asOf."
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
    "#44: employee expense claims, per employee: the open advance (the advance account's posted balance for them, VN 141), what the company owes them (the reimbursement payable's, VN 3388), what drafts would change on each, their claims (reference, claimant employee or volunteer (#96), date, receipts and how many have none (withoutReceipt), the cash collected netted, state: awaiting approval / awaiting settlement (its VAT invoices posted: settle_expense_claim) / posted / paid (#96: posted, and the payments posted to the payable for them cover it, oldest claim first; drafts never count) / cancelled / incomplete, each document with its status and latest approval) and the salary deductions still to be taken off a salary payment (REDUCE_NEXT_SALARY_PAYMENT). Read from the ledger by (account, party). status open (default: what is still open, and the claims paid this month, see paidFrom) or all; each paid claim gives paidOn, the day its payments covered it; asOf for balances; format csv: one row per employee. Amounts are exact decimal strings in the company currency.",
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
    const flagsByEmployee = new Map<string, Map<string, AdvanceFlag>>();
    for (const r of await recordsOf(fyo, CLAIM_SOURCE.claim, '')) {
      const [employee, reference] = r.sourceKey.split('\u0000');
      if (reference === undefined) continue;
      const d = await claimDocs(fyo, r.sourceKey);
      if (d.gone) continue;
      if (!flagsByEmployee.has(employee))
        flagsByEmployee.set(
          employee,
          await advanceFlags(fyo, advance, employee)
        );
      const st = await claimState(
        fyo,
        d,
        flagsByEmployee.get(employee)!.get(r.sourceKey) ?? null
      );
      // The receipts: the entry's expense debits (no party), and the VAT
      // invoices at their grand total.
      let total = ZERO;
      let receipts = 0;
      let date: string | null = null;
      // #96: the cash collected netted (the entry's credits with no party),
      // and what its posted documents put on the payable (for `paid`).
      let collected = ZERO;
      let onPayable = ZERO;
      if (d.entry) {
        const je = await loadDoc(fyo, JOURNAL_ENTRY, d.entry.name, 'name');
        date = dateToISO(je.date);
        for (const row of (je.accounts as Doc[]) ?? []) {
          const debit = unitsOf(row.debit);
          if (!row.party && unitsOf(row.credit) > ZERO)
            collected += unitsOf(row.credit);
          if (row.party || debit <= ZERO) continue;
          total += debit;
          receipts++;
        }
      }
      for (const ref of [d.entry, d.settlement]) {
        if (!ref || !payable) continue;
        const je = await loadDoc(fyo, JOURNAL_ENTRY, ref.name, 'name');
        if (!je.submitted || je.cancelled) continue;
        for (const row of (je.accounts as Doc[]) ?? [])
          if (row.account === payable && row.party === employee)
            onPayable += unitsOf(row.credit) - unitsOf(row.debit);
      }
      const facts = await claimFacts(fyo, r.sourceKey, d.filing);
      for (const i of d.invoices) {
        const raw = await loadRaw(fyo, i.ref.schemaName, i.ref.name);
        if (!raw) continue;
        total += unitsOf(raw.baseGrandTotal);
        receipts++;
        const day = dateToISO(raw.date as never);
        if (!d.entry && day && (!date || day > date)) date = day;
      }
      const list = byEmployee.get(employee) ?? [];
      list.push({
        reference,
        claimant: facts.claimant,
        date,
        receipts,
        withoutReceipt: facts.withoutReceipt,
        total: show(fyo, total),
        collected: show(fyo, collected),
        onPayable,
        state: st.state,
        next: st.next,
        flags: st.flags,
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
    const wanted = (input.employee ?? input.volunteer)?.normalize('NFC').trim();
    const drafts = await draftJournalLines(fyo, accounts);
    const employees: Record<string, unknown>[] = [];
    let paidHidden = 0;
    // r180: the period whose paid claims the default answer still lists.
    const paidFrom =
      input.paidFrom ?? `${(asOf ?? (await companyToday(fyo))).slice(0, 7)}-01`;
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
      // #96: a posted claim is paid once the payments posted to the payable
      // for this claimant cover it, the oldest claim first. Posted rows
      // only: a draft payment never makes a claim paid.
      if (payable) {
        // r180: by date, so each paid claim gets the day it was covered.
        const payments: { date: string; amount: Units }[] = [];
        for (const row of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['date', 'debit'],
          filters: { account: payable, party: name, reverted: false },
        })) as { date: unknown; debit: unknown }[]) {
          const date = ledgerDateToISO(row.date) ?? '';
          if (asOf && date > asOf) continue;
          const amount = parseUnits(String(row.debit ?? 0)) ?? ZERO;
          if (amount > ZERO) payments.push({ date, amount });
        }
        payments.sort((x, y) =>
          x.date < y.date ? -1 : x.date > y.date ? 1 : 0
        );
        const paidOut = payments.reduce((a, p) => a + p.amount, ZERO);
        let covered = ZERO;
        for (const c of cl) {
          const owes = c.onPayable as Units;
          if (c.state !== 'posted' || owes <= ZERO) continue;
          covered += owes;
          if (covered <= paidOut) {
            c.state = 'paid';
            c.next = null;
            let sum = ZERO;
            for (const p of payments) {
              sum += p.amount;
              if (sum >= covered) {
                c.paidOn = p.date;
                break;
              }
            }
          }
        }
      }
      for (const c of cl) delete c.onPayable;
      const ded = deductions.get(name) ?? [];
      // Lead r40: the claims flagged, and a posted advance below zero (a
      // flagged claim posted anyway) as a flag, never a bare negative.
      const flags: AdvanceFlag[] = cl.flatMap((c) => c.flags as AdvanceFlag[]);
      if (adv < ZERO) {
        const advances = advance
          ? await cancelledAdvances(fyo, advance, name)
          : [];
        flags.push({
          code: 'ADVANCE_CANCELLED',
          reference: null,
          journalEntry: null,
          advances,
          beyond: show(fyo, -adv),
          message: `${show(
            fyo,
            -adv
          )} more was credited to the advance than was paid out${
            advances.length
              ? ` (the advance ${advances.join(', ')} was cancelled)`
              : ''
          }: that part belongs on the payable; move it with a journal entry (Dr the advance / Cr the payable)`,
        });
      }
      const open =
        adv !== ZERO ||
        owed !== ZERO ||
        dAdv !== ZERO ||
        dPay !== ZERO ||
        ded.length > 0 ||
        flags.length > 0 ||
        cl.some(
          (c) => c.state === 'awaiting approval' || c.state === 'incomplete'
        );
      // r180 (bookkeeper v0.4.6): a claim paid in the period still shows.
      const paidInPeriod = cl.some(
        (c) => c.state === 'paid' && (c.paidOn as string) >= paidFrom
      );
      if (input.status !== 'all' && !open && !paidInPeriod) {
        paidHidden += cl.filter((c) => c.state === 'paid').length;
        continue;
      }
      employees.push({
        employee: name,
        openAdvance: show(fyo, adv < ZERO ? ZERO : adv),
        flags,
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
      paidFrom: input.status === 'all' ? null : paidFrom,
      paidClaimsHidden: paidHidden,
      note: `Balances are the ledger’s posted rows for each employee (party) on the two accounts; inDraft is what drafts not yet posted would add. A cancelled claim’s reference can be filed again. A claim with VAT invoices is “awaiting settlement” once they are posted: settle_expense_claim drafts its second entry.${
        paidHidden
          ? ` (${paidHidden} claim${
              paidHidden === 1 ? '' : 's'
            } paid before ${paidFrom} hidden: status all, or an earlier paidFrom)`
          : ''
      }`,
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
      'advanceCancelled',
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
            (c) => c.state === 'awaiting approval' || c.state === 'incomplete'
          ).length
        ),
        show(fyo, ded),
        show(
          fyo,
          (e.flags as AdvanceFlag[]).reduce(
            (a, f) => a + (parseUnits(f.beyond) ?? ZERO),
            ZERO
          )
        ),
      ]);
    });
    return { ...result, csv: `${[csvLine(header), ...lines].join('\n')}\n` };
  },
};

export const EXPENSE_CLAIM_TOOLS = [
  createDraftEmployeeAdvanceTool,
  createDraftExpenseClaimTool,
  settleExpenseClaimTool,
  createDraftAdvanceReturnTool,
  createDraftReimbursementTool,
  getExpenseClaimsTool,
];
