/**
 * Issue 384: the owner puts the lines of posted invoices back to what they
 * were approved and posted with (POST /api/approvals/put-lines-back). The
 * owner's key, as a Human: not a Delegate, a named approver or the agent.
 *
 * - Only from the approval that the invoice posted with, if its signature
 *   verifies, and only if all else is as approved: amounts, tax rows, totals
 *   and the ledger. Afterwards the invoice has the approved content again, by
 *   its hash. Anything else is undone.
 * - Nothing posts: the ledger, the amounts and the totals aren't written.
 * - Each invoice by itself: one that can't be put back doesn't stop the rest.
 */
import type { Fyo } from 'fyo';
import {
  approvedRows,
  discountKinds,
  LINES_PUT_BACK,
  movedInvoice,
  movedLinesSeen,
  pricesFit,
  PostedWith,
  writeApprovedLines,
} from 'models/baseModels/Invoice/approvedLines';
import type { MovedInvoice } from 'models/baseModels/Invoice/approvedLines';
import {
  clearPostedReadingCaches,
  Invoice,
} from 'models/baseModels/Invoice/Invoice';
import { waitsForTill } from 'models/baseModels/Invoice/returnOfMoved';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  approvalSignatureCheck,
  approverToken,
  postedContentMatches,
  getApproval,
  postingContent,
  snapshotValid,
} from './approvals';
import type { ApprovalRecord, SignatureCheck } from './approvals';
import {
  batchProblem,
  batchSignatureCheck,
  getBatch,
  getBatchItem,
  getBatchItems,
} from './batches';
import type { BatchRecord } from './batches';
import { AgentToolError } from './errors';
import { passkeyOfDecision } from './passkeyDecision';
import { damageOf, readPasskeysAgain } from './passkeys';
import { whatWasApproved } from './ruleJudgement';
import {
  APPROVER_ACTION,
  assertDeciderName,
  recordApproverAction,
} from './selfApproval';

export const PUT_LINES_BACK = 'put_lines_back';

/**
 * Signed since v0.4.49 (issue 340), v0.4.69 (issue 258) and v0.4.71 (issue
 * 407), only when set.
 */
const SIGNED_LATER = [
  'invoiceSeries',
  'invoiceNumber',
  'invoiceDate',
  'customerTaxExempt',
  'exemptionCertificate',
];

/**
 * A posted invoice's content without the VAT invoice's number and date and the
 * customer's exemption when the version that approved it didn't sign them
 * yet. Putting lines back writes none of them, so its proof is about what was signed.
 */
function asSignedThen(
  content: Record<string, unknown>,
  signed: Record<string, unknown>
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(content).filter(
      ([field]) => !SIGNED_LATER.includes(field) || field in signed
    )
  );
}

/** Why an invoice's lines can't be put back. */
export type CantPutBack =
  /** It posted without an approval, or more than one says that it did. */
  | 'noApproval'
  /** What the approval holds isn't what was signed. */
  | 'notGenuine'
  /** It can't be checked any more: another key signed it, or none is named. */
  | 'keyReplaced'
  /** Its passkey can't be looked up until the passkeys are repaired. */
  | 'passkeysDamaged'
  /** Other lines, amounts, taxes, totals or ledger rows than approved. */
  | 'otherAmounts'
  /** Whether a discount was an amount or a percentage can't be told. */
  | 'discountUnclear'
  /** Not yet: a return of it that the till paid out hasn't posted. */
  | 'tillOpen';

/** Whether the owner can, if need be after something else (the till's session, the passkeys). */
export const canPutBack = (why: PutBack['why']) =>
  why === null || why === 'tillOpen' || why === 'passkeysDamaged';

export interface PutBack {
  schemaName: string;
  name: string;
  /** Null: put back now. 'nothingMoved': its lines are as approved. */
  why: CantPutBack | 'nothingMoved' | null;
  actionId?: string;
}

/**
 * Issue 360: today's key signs which passkey signed a decision, and what. That
 * it really did is in the passkey's own signature.
 */
async function passkeyHeld(fyo: Fyo, decided: ApprovalRecord | BatchRecord) {
  if (!decided.passkey && !decided.passkeyStatement) return 'valid';
  const chain = await readPasskeysAgain(fyo);
  const what = await whatWasApproved(fyo, decided);
  if (passkeyOfDecision(chain, decided, what, { posted: true }).ok)
    return 'valid';
  const itsRowIsDamaged =
    chain.changed.length > 0 && !chain.passkeys.has(decided.passkey ?? '');
  const { damaged } = await damageOf(fyo, chain);
  return damaged || itsRowIsDamaged ? 'passkeysDamaged' : 'notGenuine';
}

/**
 * What today's key says of the approval's signature. Only a `valid` one is
 * relied on, as for a posting: which key signed isn't itself signed, so
 * "another key" is what any edited approval can say (`keyReplaced`).
 */
export async function signedBy(
  fyo: Fyo,
  its: PostedWith
): Promise<'valid' | 'keyReplaced' | 'passkeysDamaged' | 'notGenuine'> {
  const token = approverToken();
  if (!token) return 'notGenuine';
  let check: SignatureCheck | null;
  let decided: ApprovalRecord | BatchRecord;
  if (its.batch) {
    const [item, batch] = [
      await getBatchItem(fyo, its.ref),
      await getBatch(fyo, its.batch),
    ];
    if (!item || batch?.status !== 'approved' || !batch.decidedAt)
      return 'notGenuine';
    const items = await getBatchItems(fyo, batch.id);
    if (await batchProblem(batch, items)) return 'notGenuine';
    check = batchSignatureCheck(token, batch);
    decided = batch;
  } else {
    const a = await getApproval(fyo, its.ref);
    if (a?.status !== 'approved' || !a.decidedAt || !snapshotValid(a))
      return 'notGenuine';
    check = approvalSignatureCheck(token, a);
    decided = a;
  }
  if (check === 'valid') return passkeyHeld(fyo, decided);
  return check === 'earlierKey' || check === 'noKey'
    ? 'keyReplaced'
    : 'notGenuine';
}

const read = async (fyo: Fyo, schemaName: string, name: string) =>
  (await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  })) as Invoice;

type Ledger = { account: string; debit: string; credit: string }[];
const ledgerOf = async (invoice: Invoice) =>
  (await invoice.fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      referenceType: invoice.schemaName,
      referenceName: invoice.name!,
      reverted: false,
    },
  })) as Ledger;

/** What posted on the invoice's own account, as a magnitude. */
const owedOf = (invoice: Invoice, rows: Ledger) =>
  rows
    .filter(({ account }) => account === invoice.account)
    .reduce(
      (sum, { debit, credit }) => sum.add(debit).sub(credit),
      invoice.fyo.pesa(0)
    )
    .abs();

/**
 * Whether the lines can be put back, and what to write. `why` else. Reads
 * only: the owner's list and the refusal of a return ask it as well.
 */
export async function wayBack(invoice: Invoice): Promise<
  | { why: CantPutBack | 'nothingMoved' }
  | {
      why: null;
      moved: MovedInvoice;
      rows: ReturnType<typeof approvedRows>;
    }
> {
  const { fyo } = invoice;
  const moved = await movedInvoice(invoice);
  if (!moved) return { why: 'nothingMoved' };
  if (moved === 'no approval') return { why: 'noApproval' };
  if (moved === 'unlike') return { why: 'otherAmounts' };
  const its = moved.postedWith;
  const signature = await signedBy(fyo, its);
  if (signature !== 'valid') return { why: signature };
  const now = postingContent(invoice);
  const same = (field: string) =>
    JSON.stringify(now[field] ?? null) ===
    JSON.stringify(its.snapshot[field] ?? null);
  if (!['taxes', 'netTotal', 'grandTotal', 'baseGrandTotal'].every(same))
    return { why: 'otherAmounts' };
  const owed = owedOf(invoice, await ledgerOf(invoice));
  if (!owed.eq(invoice.baseGrandTotal?.abs() ?? 0))
    return { why: 'otherAmounts' };
  if (!pricesFit(invoice, its.snapshot)) return { why: 'otherAmounts' };
  const kinds = await discountKinds(invoice, its.snapshot);
  if (!kinds) return { why: 'discountUnclear' };
  // The till's return is matched to the invoice's line by its price when it
  // posts, so the line keeps that price until then.
  if (await waitsForTill(invoice)) return { why: 'tillOpen' };
  const rows = approvedRows(invoice, moved, kinds);
  return { why: null, moved, rows };
}

/** Its returns that have posted, or were paid back at the till. */
async function returnsBefore(invoice: Invoice): Promise<string[]> {
  const rows = (await invoice.fyo.db.getAllRaw(invoice.schemaName, {
    fields: [
      ...['name', 'submitted'],
      // A bill has no till.
      ...(invoice.isSales ? ['tillSession'] : []),
    ],
    filters: { returnAgainst: invoice.name!, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; submitted: unknown; tillSession?: string | null }[];
  return rows
    .filter((r) => Number(r.submitted) || r.tillSession)
    .map((r) => r.name);
}

class NotProven extends Error {}

async function putOneBack(
  fyo: Fyo,
  { schemaName, name }: { schemaName: string; name: string },
  who: { approverId: string; approverKind: 'human'; reason: string }
): Promise<PutBack> {
  const of = { schemaName, name };
  const invoice = await read(fyo, schemaName, name);
  if (!invoice.submitted || invoice.cancelled)
    return { ...of, why: 'nothingMoved' };
  const way = await wayBack(invoice);
  if (way.why) return { ...of, why: way.why };
  const { moved, rows } = way;
  const posted = await invoice.goodsTotal();
  const ledger = JSON.stringify(await ledgerOf(invoice));
  try {
    return await withDbTransaction(fyo, async () => {
      await writeApprovedLines(invoice, rows);
      clearPostedReadingCaches();
      const after = await read(fyo, schemaName, name);
      if (
        !postedContentMatches(
          moved.postedWith,
          asSignedThen(postingContent(after), moved.postedWith.snapshot)
        ) ||
        !(await after.goodsTotal()).eq(posted) ||
        JSON.stringify(await ledgerOf(after)) !== ledger
      )
        throw new NotProven();
      const notes = await returnsBefore(invoice);
      const detail = {
        ...of,
        approval: moved.postedWith.ref,
        signature: 'valid',
        lines: moved.lines,
        ...(moved.coupons ? { coupons: moved.coupons } : {}),
        // Returns from before go by what they gave (returnLimit.ts).
        ...(notes.length ? { notes } : {}),
      };
      const actionId = await recordApproverAction(fyo, {
        action: PUT_LINES_BACK,
        ...who,
        detail,
      });
      const side = (key: 'approved' | 'now') =>
        JSON.stringify({
          lines: moved.lines.map(({ at, item, field, [key]: value }) => ({
            at,
            item,
            field,
            value,
          })),
          ...(moved.coupons ? { coupons: moved.coupons[key] } : {}),
          ...(notes.length ? { notes } : {}),
          signature: 'valid',
        });
      await fyo.doc
        .getNewDoc(ModelNameEnum.AuditRecord, {
          name: `approver-action:${actionId}#${name}`,
          run: `approver-action:${actionId}`,
          source: PUT_LINES_BACK,
          kind: LINES_PUT_BACK,
          referenceType: APPROVER_ACTION,
          referenceName: actionId,
          targetType: schemaName,
          targetName: name,
          before: side('now'),
          after: side('approved'),
          note: `${PUT_LINES_BACK} by ${who.approverId} (owner): ${who.reason}`,
        })
        .sync();
      return { ...of, why: null, actionId };
    });
  } catch (error) {
    clearPostedReadingCaches();
    if (error instanceof NotProven) return { ...of, why: 'otherAmounts' };
    throw error;
  }
}

export async function putLinesBack(
  fyo: Fyo,
  input: {
    invoices: { schemaName: string; name: string }[];
    reason: string;
    approverId: string;
    approverKind: 'human' | 'delegate';
  }
): Promise<PutBack[]> {
  if (input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "Only the owner puts an invoice's lines back, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'put-lines-back' }
    );
  await assertDeciderName(fyo, 'owner', input);
  const reason = input.reason.trim();
  if (!reason)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      'reason: say why. Nothing was changed.',
      {
        field: 'reason',
        issues: [{ field: 'reason', message: 'must not be empty' }],
      }
    );
  const { approverId } = input;
  const out: PutBack[] = [];
  for (const invoice of input.invoices)
    out.push(
      await putOneBack(fyo, invoice, {
        approverId,
        approverKind: 'human',
        reason,
      })
    );
  return out;
}

export interface MovedListed {
  schemaName: string;
  name: string;
  date: string;
  party: string;
  /** Line, field, as approved, as it is now. */
  lines: MovedInvoice['lines'];
  /** Null: they can be put back. */
  why: CantPutBack | null;
  /** Returns that posted since: they may have given back a wrong amount. */
  notes: string[];
}

/** Every posted invoice of which a return would go wrong. Read-only. */
export async function listMovedInvoices(fyo: Fyo): Promise<MovedListed[]> {
  const out: MovedListed[] = [];
  for (const { schemaName, name } of await movedLinesSeen(fyo)) {
    const invoice = await read(fyo, schemaName, name);
    const moved = await movedInvoice(invoice);
    if (!moved || moved === 'no approval') continue;
    if (moved !== 'unlike' && !moved.money) continue;
    const way = await wayBack(invoice);
    if (way.why === 'nothingMoved') continue;
    out.push({
      schemaName,
      name,
      date: String(postingContent(invoice).date),
      party: invoice.party!,
      lines: moved === 'unlike' ? [] : moved.lines,
      why: way.why,
      notes: await returnsBefore(invoice),
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/** For a posted invoice's own page: whether its lines were changed since. */
export async function withLinesChanged(
  invoice: Invoice
): Promise<{ linesChanged?: { canPutBack: boolean } }> {
  if (!invoice.submitted || invoice.cancelled) return {};
  const moved = await movedInvoice(invoice);
  if (!moved || moved === 'no approval') return {};
  if (moved !== 'unlike' && !moved.money) return {};
  const { why } = await wayBack(invoice);
  return { linesChanged: { canPutBack: canPutBack(why) } };
}
