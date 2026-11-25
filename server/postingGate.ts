/**
 * Interim posting gate for the server (core-dev, Spike 03 / WP1.4).
 *
 * The core refuses every posting when no gate is registered
 * (models/posting/gate.ts). Until agent-dev's WP2.2 gate replaces this file,
 * the server registers this one: it allows a submit only when the existing
 * approval store holds a current, signed, approved approval for exactly the
 * content being written (agent-tools/approvals.ts `requireCurrentApproval`).
 * Everything else is refused: cancellations, schemas the approval store does
 * not cover, and derived postings (the agent tools refuse makeAutoPayment /
 * makeAutoStockTransfer anyway).
 *
 * agent-dev owns the replacement (team/core-dev/notes.md, "Posting gate").
 */
import type { Fyo } from 'fyo';
import { AgentToolError } from 'agent-tools/errors';
import {
  POSTABLE_SCHEMAS,
  requireCurrentApproval,
} from 'agent-tools/approvals';
import type {
  PostingDecision,
  PostingGate,
  PostingRequest,
} from 'models/posting/gate';

export const interimApprovalsGate: PostingGate = {
  id: 'interim-agent-approvals',
  async check(request: PostingRequest, fyo: Fyo): Promise<PostingDecision> {
    if (request.action !== 'submit') {
      return {
        allow: false,
        code: 'APPROVAL_REQUIRED',
        message: `${request.schemaName} ${request.name}: cancelling a posted document needs an approval, and this server cannot approve cancellations yet. Nothing was posted.`,
      };
    }

    if (!(POSTABLE_SCHEMAS as readonly string[]).includes(request.schemaName)) {
      return {
        allow: false,
        code: 'APPROVAL_REQUIRED',
        message: `${request.schemaName} ${
          request.name
        }: this server can only approve ${POSTABLE_SCHEMAS.join(
          ', '
        )}. Nothing was posted.`,
      };
    }

    try {
      const approval = await requireCurrentApproval(fyo, request.doc);
      return { allow: true, ref: approval.id };
    } catch (error) {
      if (error instanceof AgentToolError) {
        return { allow: false, code: error.code, message: error.message };
      }
      throw error;
    }
  },
};
