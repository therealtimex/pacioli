/**
 * #11 (v0.2): what the approver surface does for a draft a person made in
 * the approval UI. Reached only through agent-tools/approverHttp.ts, which
 * requires the approver token and refuses the agent token.
 *
 * - requestFromUi: ask for approval of UI drafts, recording `draftedBy`. One
 *   document gives an APR, `documents` an APB, with the same checks the
 *   agent tools run (requestApproval, requestBatchApproval).
 * - postUiApproval / postUiBatch: post an approved request that was drafted
 *   in the UI, through the same posting gate as submit_document and
 *   submit_batch, under the `approver` origin (selfApproval.ts). A request an
 *   agent made is refused here; the agent posts it.
 */
import { randomUUID } from 'crypto';
import type { Fyo } from 'fyo';
import {
  POSTABLE_SCHEMAS,
  PostableSchema,
  describeApproval,
  getApproval,
} from './approvals';
import { withLoyaltyPoints } from './approvalPointsBack';
import { withBeforeItsBill } from './beforeItsBill';
import { withCostsNothing } from './costsNothing';
import { withReceiptDiscount } from './approvalReceiptDiscount';
import { withTaxChosen } from './taxChosen';
import { withTaxRates } from './approvalTaxRates';
import { withForeignLines } from './foreignLines';
import { withRateCheck } from './rateCheck';
import {
  BatchDocumentRef,
  consumeApprovalRef,
  describeBatch,
  getBatch,
  requestBatchApproval,
} from './batches';
import { AgentToolError, fieldError } from './errors';
import { loadDoc } from './helpers';
import { withNotesShown } from './notesShown';
import { runAsApprover } from './selfApproval';
import { submitChecked } from './tools/invoices';
import { postApprovedBatch } from './tools/batches';
import { requestApproval } from './approvals';

export async function requestFromUi(
  fyo: Fyo,
  input: {
    draftedBy: string;
    /** #87 (Product/UX r168): who pressed (default: draftedBy). */
    askedBy?: string;
    reason: string;
    schemaName?: PostableSchema;
    name?: string;
    documents?: BatchDocumentRef[];
  }
) {
  const draftedBy = input.draftedBy.trim();
  if (!draftedBy)
    throw fieldError('draftedBy', 'must name the person who drafted it');
  const key = `ui-${randomUUID()}`;
  const askedBy = input.askedBy?.trim() || draftedBy;

  if (input.documents) {
    if (input.schemaName || input.name) {
      throw fieldError(
        'documents',
        'give documents, or schemaName and name, not both'
      );
    }
    const out = await requestBatchApproval(fyo, {
      documents: input.documents,
      agentId: draftedBy,
      reason: input.reason,
      key,
      draftedBy,
    });
    return {
      kind: 'batch' as const,
      created: out.created,
      batch: await describeBatch(fyo, out.batch, { checkCurrent: false }),
    };
  }

  if (!input.schemaName || !input.name) {
    throw fieldError(
      'name',
      'give schemaName and name (one document), or documents (a batch)'
    );
  }
  if (!POSTABLE_SCHEMAS.includes(input.schemaName)) {
    throw fieldError(
      'schemaName',
      `must be one of ${POSTABLE_SCHEMAS.join(', ')}`
    );
  }
  const out = await requestApproval(fyo, {
    schemaName: input.schemaName,
    name: input.name,
    action: 'submit',
    agentId: draftedBy,
    reason: input.reason,
    key,
    draftedBy,
    askedBy,
  });
  return {
    kind: 'approval' as const,
    created: out.created,
    superseded: out.superseded,
    approval: {
      ...(await describeApproval(fyo, out.record)),
      // Task pr1: each rate in its tax rows; outside what is signed.
      ...(await withTaxRates(fyo, out.record)),
      ...withForeignLines(fyo, out.record),
      // Issue 378: its rate beside the books'; display only.
      ...(await withRateCheck(fyo, out.record)),
      // Issues 201, 197: what it does to loyalty points, likewise.
      ...(await withLoyaltyPoints(fyo, out.record)),
      ...(await withCostsNothing(fyo, out.record)),
      // Issue 326: a bill entered earlier and dated later; not signed.
      ...(await withBeforeItsBill(fyo, out.record)),
      // Issue 221: why a purchase invoice posts to stock and 632.
      ...(await withReceiptDiscount(fyo, out.record)),
      ...(await withTaxChosen(fyo, out.record)),
      // Task small75: `own` is empty while nothing stands beside it.
      ...(await withNotesShown(fyo, out.record.id)),
    },
  };
}

function agentsOwn(id: string, requestedBy: string): AgentToolError {
  return new AgentToolError(
    'FORBIDDEN',
    `${id} was requested by an agent (${requestedBy}); the agent posts it (submit_document or submit_batch). The approval UI posts only drafts a person made there. Nothing was posted.`,
    { field: 'id' }
  );
}

/** Post an approved APR that was drafted in the approval UI. */
export async function postUiApproval(fyo: Fyo, id: string, postedBy: string) {
  const approval = await getApproval(fyo, id);
  if (!approval)
    throw fieldError('id', `Approval "${id}" does not exist`, 'NOT_FOUND');
  if (!approval.draftedBy) throw agentsOwn(id, approval.requestedBy);
  if (approval.action !== 'submit') {
    throw fieldError(
      'id',
      `${id} is a ${approval.action} approval; only posting is done from here`,
      'CONFLICT'
    );
  }

  const doc = await loadDoc(fyo, approval.schemaName, approval.name, 'id');
  if (doc.submitted) {
    if (approval.consumedAt) {
      return {
        replayed: true,
        approval: await describeApproval(fyo, approval),
      };
    }
    throw fieldError(
      'id',
      `${approval.schemaName} ${approval.name} is already ${
        doc.cancelled ? 'cancelled' : 'posted'
      }; nothing was changed`,
      'CONFLICT'
    );
  }

  // The gate decides, under the approver origin: only an approved,
  // verifying UI request for exactly this content lets it post.
  // The checks before it are the agent's own paths' (submitChecked).
  const ref = await runAsApprover(() => submitChecked(fyo, doc));
  if (!ref) {
    throw new AgentToolError(
      'EXECUTION_ERROR',
      `${approval.schemaName} ${approval.name}: submit() returned without an approval from the posting gate. Investigate before continuing.`,
      { field: 'id' }
    );
  }
  await consumeApprovalRef(fyo, ref, {
    agentId: postedBy,
    key: `ui-post-${randomUUID()}`,
  });
  return {
    replayed: false,
    usedApproval: ref,
    approval: await describeApproval(fyo, (await getApproval(fyo, id))!),
  };
}

/** Post an approved APB that was requested from the approval UI. */
export async function postUiBatch(
  fyo: Fyo,
  id: string,
  postedBy: string,
  limit?: number
) {
  const batch = await getBatch(fyo, id);
  if (!batch)
    throw fieldError(
      'id',
      `Approval batch "${id}" does not exist`,
      'NOT_FOUND'
    );
  if (!batch.draftedBy) throw agentsOwn(id, batch.requestedBy);
  const result = await runAsApprover(() =>
    postApprovedBatch(
      fyo,
      { batchId: id, limit },
      { agentId: postedBy, key: `ui-post-${randomUUID()}` }
    )
  );
  return {
    result,
    batch: await describeBatch(fyo, (await getBatch(fyo, id))!, {
      checkCurrent: false,
    }),
  };
}
