/**
 * The server's posting gate (Spike 03 / WP2.2), on the approval store.
 *
 * The core (models/posting/gate.ts) asks the gate registered on its Fyo
 * before it writes a document as submitted or cancelled, with the content it
 * is about to write. This gate is the only approval check in the server:
 * submit_document and cancel_document call `doc.submit()` / `doc.cancel()`
 * and the core asks here. There is no second check in the tools.
 *
 * It allows a posting only when the approval store holds an approval that is
 * - for this document and this action (`submit` or `cancel`),
 * - `approved`, with a decision signature that verifies against the approver
 *   token and a snapshot that hashes to its contentHash,
 * - for exactly the content being written (for `cancel`, the content is
 *   `{ action: 'cancel', document: <posting content> }`).
 * The decision's `ref` is the approval id; the tools mark it consumed after
 * the core has posted (`approvalRefFor`).
 *
 * Refused, whatever approvals exist:
 * - Derived postings (`derivedFrom` set: an invoice's automatic payment or
 *   stock transfer, or a payment the core cancels with its invoice). Each
 *   posting needs its own approval. To keep the core from writing half of
 *   such a chain, the parent is refused up front too: a submit whose content
 *   has `makeAutoPayment` or `makeAutoStockTransfer` on, and the cancel of an
 *   invoice that still has posted payments.
 * - Document types the approval store does not cover (Shipment,
 *   PurchaseReceipt): no agent tool creates them, so nothing can approve them.
 *
 * Where no gate is registered (the desktop app), the core refuses every
 * posting while AccountingSettings.requirePostingApproval is on (fail closed).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import {
  getPostingAuthorisation,
  PostingDecision,
  PostingGate,
  PostingRefusedError,
  PostingRequest,
} from 'models/posting/gate';
import {
  ApprovalAction,
  POSTABLE_SCHEMAS,
  approvalContentOf,
  contentHashOf,
  findCurrentApproval,
  bankLinesError,
  bankLinesOf,
  livePaymentsError,
  livePaymentsOf,
} from './approvals';
import { AgentToolError } from './errors';

export const APPROVALS_GATE_ID = 'agent-approvals';

/**
 * The full AgentToolError (with details such as approvalId) behind the last
 * refusal of each document instance, so a tool can show the agent the same
 * error it would have raised itself. The core only carries code and message.
 */
const refusals = new WeakMap<Doc, AgentToolError>();

function deny(request: PostingRequest, error: AgentToolError): PostingDecision {
  refusals.set(request.doc, error);
  return { allow: false, code: error.code, message: error.message };
}

function refused(request: PostingRequest, message: string, details: Record<string, unknown> = {}) {
  return deny(
    request,
    new AgentToolError('POSTING_REFUSED', message, {
      field: 'name',
      schemaName: request.schemaName,
      documentName: request.name,
      action: request.action,
      ...details,
    })
  );
}

export const approvalsPostingGate: PostingGate = {
  id: APPROVALS_GATE_ID,
  async check(request: PostingRequest, fyo: Fyo): Promise<PostingDecision> {
    refusals.delete(request.doc);
    const label = `${request.schemaName} ${request.name}`;
    const action: ApprovalAction = request.action;

    if (request.derivedFrom) {
      const parent = request.derivedFrom;
      return refused(
        request,
        `${label} would be ${action === 'submit' ? 'posted' : 'cancelled'} automatically as part of ${parent.schemaName} ${parent.name}. Derived postings are not accepted: each document is posted and cancelled on its own approval. Nothing was posted.`,
        { derivedFrom: { schemaName: parent.schemaName, name: parent.name, action: parent.action } }
      );
    }

    if (!(POSTABLE_SCHEMAS as readonly string[]).includes(request.schemaName)) {
      return refused(
        request,
        `${label}: approvals cover ${POSTABLE_SCHEMAS.join(', ')} only, so a ${request.schemaName} cannot be ${action === 'submit' ? 'posted' : 'cancelled'} on this server. Nothing was posted.`
      );
    }

    if (action === 'submit') {
      const content = request.content as { makeAutoPayment?: unknown; makeAutoStockTransfer?: unknown };
      const auto = ['makeAutoPayment', 'makeAutoStockTransfer'].filter(
        (f) => content[f as keyof typeof content]
      );
      if (auto.length) {
        return refused(
          request,
          `${label} has ${auto.join(' and ')} on, which would post another document automatically without its own approval. Turn it off (draft payments with create_draft_payment). Nothing was posted.`,
          { fields: auto }
        );
      }
    } else {
      const payments = await livePaymentsOf(fyo, request.doc);
      if (payments.length) {
        return deny(request, livePaymentsError(request.schemaName, request.name, payments));
      }
      const lines = await bankLinesOf(fyo, request.schemaName, request.name);
      if (lines.length) {
        return deny(request, bankLinesError(request.schemaName, request.name, lines));
      }
    }

    try {
      const approval = await findCurrentApproval(fyo, {
        schemaName: request.schemaName,
        name: request.name,
        action,
        currentHash:
          action === 'submit'
            ? request.contentHash
            : contentHashOf(approvalContentOf(request.content, action)),
      });
      return { allow: true, ref: approval.id };
    } catch (error) {
      if (error instanceof AgentToolError) return deny(request, error);
      throw error;
    }
  },
};

/**
 * The approval id this gate allowed `doc`'s last posting with, or null (no
 * posting, or another gate allowed it).
 */
export function approvalRefFor(doc: Doc, action: ApprovalAction): string | null {
  const auth = getPostingAuthorisation(doc);
  if (!auth || auth.gateId !== APPROVALS_GATE_ID || auth.action !== action) return null;
  return auth.ref;
}

/**
 * The agent-facing error for a refused posting of `doc`: this gate's own
 * error when it refused (same code and details as before the gate existed),
 * otherwise the core's refusal mapped by toAgentToolError.
 */
export function refusalFor(doc: Doc, error: unknown): unknown {
  if (error instanceof PostingRefusedError && error.gateId === APPROVALS_GATE_ID) {
    const own = refusals.get(doc);
    refusals.delete(doc);
    if (own && own.code === error.code) return own;
  }
  return error;
}
