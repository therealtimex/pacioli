/**
 * Drafts started by a person in the approval UI (#11): the approver session
 * only. POST /api/ui/drafts/<kind> creates a DRAFT through the same agent
 * tool the agent would call (so validation, accounts, parties and balance
 * checks are the core's, word for word), and records who drafted it.
 *
 *   POST /api/ui/drafts/journal-entry     create_draft_journal_entry
 *   POST /api/ui/drafts/sales-invoice     create_draft_sales_invoice
 *   POST /api/ui/drafts/purchase-invoice  create_draft_purchase_invoice
 *   POST /api/ui/drafts/payment           create_draft_payment, only for what
 *        the form shows (issue 253: agent-tools/uiPayment.ts)
 *   POST /api/ui/drafts/restriction-release  create_draft_restriction_release
 *   POST /api/ui/drafts/fund-transfer     draft_fund_transfer (#104 P6)
 *   POST /api/ui/drafts/journal-entry-links  set_journal_links, on a journal
 *        entry this person drafted here (issue 231, Product/UX S2-3)
 *
 * Body: the tool's own input, plus `draftedBy` (the signed-in name) and
 * `idempotencyKey` (one per Save; a retry replays instead of drafting twice).
 * The route sets the tool's `agentId` to "human:<draftedBy>" and its reason,
 * so the action log says a person drafted it in the UI; a body's own
 * `agentId` or `reason` is not accepted.
 *
 * Auth: authorizeApproverWho, the approver surface's own check (#95: a
 * viewer is refused; a named approver drafts under their sign-in's name). No token: 401;
 * the agent token: 403 (FORBIDDEN); any other token: 401. No route here
 * approves or posts anything: a draft only.
 *
 * Asking for approval is the approval core's one route, POST
 * /api/approvals/request { draftedBy, reason, schemaName, name } (agent-tools/
 * approverPost.ts), which stores `draftedBy` and signs it (v3); then
 * /decide and /post. "human:<name>" in the action log is a label, not
 * proof: self-approval is judged on the draftedBy the core stores, never on
 * an action log's agentId (an agent can write any agentId on its own calls).
 */
import { authorizeApproverWho } from '../../agent-tools/approverHttp';
import { samePrincipal } from '../../agent-tools/selfApproval';
import {
  AgentToolError,
  httpStatusFor,
  toAgentToolError,
  validationError,
} from '../../agent-tools/errors';
import { invokeAgentTool } from '../../agent-tools/invoke';
import { onlyWhatTheFormShows } from '../../agent-tools/uiPayment';
import {
  companySetupPending,
  setupRequiredError,
  throwIfCompanyRefused,
} from '../companySetup';
import { companyFyo } from '../companies';
import type { Fyo } from 'fyo';
import { AGENT_TOOL_CALL } from '../../agent-tools/store';
import {
  isStored,
  MAX_SOURCE_BYTES,
  sha256Of,
  SOURCE_DOCUMENTS,
  sourceFilesFor,
  sourcesDir,
  storeBytes,
} from '../../agent-tools/sources/store';
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { RouteContext, Router, sendJson } from '../http';

export const UI_DRAFT_TOOLS = {
  'journal-entry': 'create_draft_journal_entry',
  'sales-invoice': 'create_draft_sales_invoice',
  'purchase-invoice': 'create_draft_purchase_invoice',
  // Issue 253: money received or paid on one posted invoice.
  payment: 'create_draft_payment',
  // #90: a release from a donor restriction (a journal entry on 4800).
  'restriction-release': 'create_draft_restriction_release',
  // core2 r182 (#104 P6, ui-dev): the owner moves money between an
  // association's funds (draft_fund_transfer: a 4-line journal entry).
  'fund-transfer': 'draft_fund_transfer',
} as const;
export type UiDraftKind = keyof typeof UI_DRAFT_TOOLS;

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:\-/]*$/;

/** The tool input for a UI draft: the form's fields, who drafted, the key. */
export function uiDraftInput(body: unknown): {
  input: Record<string, unknown>;
  draftedBy: string;
} {
  const b =
    body && typeof body === 'object' && !Array.isArray(body)
      ? { ...(body as Record<string, unknown>) }
      : null;
  if (!b)
    throw validationError([
      { field: 'body', message: 'must be a JSON object' },
    ]);
  const issues: { field: string; message: string }[] = [];
  const draftedBy = typeof b.draftedBy === 'string' ? b.draftedBy.trim() : '';
  if (!draftedBy || draftedBy.length > 200)
    issues.push({
      field: 'draftedBy',
      message: 'the signed-in name, 1 to 200 characters',
    });
  const key =
    typeof b.idempotencyKey === 'string' ? b.idempotencyKey.trim() : '';
  if (key.length < 8 || key.length > 190 || !KEY.test(key))
    issues.push({
      field: 'idempotencyKey',
      message:
        'one per Save: 8 to 190 characters, letters, digits and . _ : - /',
    });
  for (const own of ['agentId', 'reason'])
    if (own in b)
      issues.push({ field: own, message: 'set by the server for a UI draft' });
  if (issues.length) throw validationError(issues);
  delete b.draftedBy;
  delete b.idempotencyKey;
  return {
    draftedBy,
    input: {
      ...b,
      // Apart from the agent's keys, so the two can never replay each other.
      idempotencyKey: `ui:${key}`,
      agentId: `human:${draftedBy}`,
      reason: `Drafted in the approval UI by ${draftedBy}`,
    },
  };
}

/**
 * #95 (plan-95 §5): a named approver drafts as the person on their sign-in:
 * `draftedBy` is that name, or left out; any other name is refused.
 */
export function ownDraftedBy(body: unknown, fullName: string): unknown {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const b = { ...(body as Record<string, unknown>) };
  const given = b.draftedBy;
  if (
    given !== undefined &&
    given !== null &&
    given !== '' &&
    (typeof given !== 'string' || !samePrincipal(given, fullName))
  )
    throw validationError([
      {
        field: 'draftedBy',
        message: `must be ${fullName} (your sign-in's name), or left out`,
      },
    ]);
  b.draftedBy = fullName;
  return b;
}

function draftRoute(kind: UiDraftKind) {
  return async (ctx: RouteContext) => {
    try {
      const { who } = authorizeApproverWho(ctx.req.headers, `ui/drafts/${kind}`);
      if (companySetupPending()) throw setupRequiredError();
      throwIfCompanyRefused();
      const fyo = companyFyo();
      if (!fyo)
        throw new AgentToolError(
          'SERVICE_UNAVAILABLE',
          'No company database is open yet'
        );
      const { input, draftedBy } = uiDraftInput(
        who.kind === 'approver' ? ownDraftedBy(ctx.body, who.fullName) : ctx.body
      );
      if (kind === 'payment') await onlyWhatTheFormShows(fyo, input);
      const out = await invokeAgentTool(fyo, UI_DRAFT_TOOLS[kind], input, {
        isRead: true,
      });
      sendJson(ctx.res, 200, {
        success: true,
        kind,
        draftedBy,
        draft: out.result,
        replayed: Boolean(out.idempotency?.replayed),
      });
    } catch (err) {
      const e = toAgentToolError(err);
      sendJson(ctx.res, httpStatusFor(e.code), {
        success: false,
        error: e.message,
        code: e.code,
        details: e.details ?? null,
      });
    }
  };
}

/**
 * Issue 231 (Product/UX S2-3): who drafted a document, by the first call
 * that completed on it ("human:<name>" for a draft made here).
 */
export async function draftedByOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<string | null> {
  const [call] = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['agentId'],
    filters: { referenceType: schemaName, referenceName: name, status: 'completed' },
    orderBy: 'created',
    order: 'asc',
    limit: 1,
  })) as { agentId?: string }[];
  return call?.agentId ? String(call.agentId) : null;
}

/**
 * Issue 231: only who drafted a document here changes it here. A draft an
 * agent made, or one whose drafter isn't known (verdict v34 S4-1), is
 * FORBIDDEN (reason NOT_YOUR_DRAFT): the agent's tools change it.
 */
export async function requireOwnDraft(
  fyo: Fyo,
  schemaName: string,
  name: string,
  draftedBy: string,
  does: { agent: string; own: string }
): Promise<void> {
  const by = await draftedByOf(fyo, schemaName, name);
  if (!(by !== null && by.startsWith('human:') && samePrincipal(by.slice(6), draftedBy)))
    throw new AgentToolError(
      'FORBIDDEN',
      by === null
        ? `${name}: who drafted it isn't known, so ${does.agent}, not here.`
        : `${name} was drafted by ${by.startsWith('human:') ? by.slice(6) : by}: only who drafted it ${does.own} here.`,
      { reason: 'NOT_YOUR_DRAFT', draftedBy: by }
    );
}

/**
 * Issue 231: a person changes what a draft they made here relates to or
 * carries, through the agent's own tool (a draft only; a change after the
 * request makes it stale):
 * - the linked records of a journal entry (set_journal_links);
 * - its source files, on an invoice, payment or entry (attach_source,
 *   detach_source; part 2).
 */
function ownDraftRoute(
  route: string,
  tool: 'set_journal_links' | 'attach_source' | 'detach_source',
  does: { agent: string; own: string },
  prepare?: Prepare
) {
  return async (ctx: RouteContext) => {
    try {
      const { who } = authorizeApproverWho(ctx.req.headers, `ui/drafts/${route}`);
      if (companySetupPending()) throw setupRequiredError();
      throwIfCompanyRefused();
      const fyo = companyFyo();
      if (!fyo)
        throw new AgentToolError('SERVICE_UNAVAILABLE', 'No company database is open yet');
      const { input, draftedBy } = uiDraftInput(
        who.kind === 'approver' ? ownDraftedBy(ctx.body, who.fullName) : ctx.body
      );
      let schemaName = 'JournalEntry';
      if (tool !== 'set_journal_links') {
        // Files: any document that records them (the links: an entry).
        schemaName = typeof input.schemaName === 'string' ? input.schemaName : '';
        if (!(SOURCE_DOCUMENTS as readonly string[]).includes(schemaName))
          throw validationError([
            { field: 'schemaName', message: `one of ${SOURCE_DOCUMENTS.join(', ')}` },
          ]);
      }
      const name = typeof input.name === 'string' ? input.name : '';
      if (name) await requireOwnDraft(fyo, schemaName, name, draftedBy, does);
      const plan = prepare && name ? await prepare(fyo, schemaName, name, input) : {};
      if (plan.answer) {
        sendJson(ctx.res, 200, { success: true, draftedBy, result: plan.answer, replayed: false });
        return;
      }
      const out = await invokeAgentTool(fyo, tool, input, {
        isRead: true,
      });
      sendJson(ctx.res, 200, {
        success: true,
        draftedBy,
        result: { ...(out.result as Record<string, unknown>), ...(plan.extra ?? {}) },
        replayed: Boolean(out.idempotency?.replayed),
      });
    } catch (err) {
      const e = toAgentToolError(err);
      sendJson(ctx.res, httpStatusFor(e.code), {
        success: false,
        error: e.message,
        code: e.code,
        details: e.details ?? null,
      });
    }
  };
}

type Prepare = (
  fyo: Fyo,
  schemaName: string,
  name: string,
  input: Record<string, unknown>
) => Promise<{ answer?: Record<string, unknown>; extra?: Record<string, unknown> }>;

/** "scan.pdf" → "scan (2).pdf": the first name the draft doesn't have. */
export function freeName(fileName: string, taken: Set<string>): string {
  if (!taken.has(fileName)) return fileName;
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
}

const bytesOf = (input: Record<string, unknown>) =>
  typeof input.contentBase64 === 'string' ? Buffer.from(input.contentBase64, 'base64') : null;

/**
 * Issue 231 part 2 (Product/UX S2-3): a person never replaces a file by
 * its name (phones and scanners repeat names). The same bytes again are
 * "already attached" and nothing is stored, unless that file is missing,
 * when they put it back under its own name and type. A name the draft has,
 * with other bytes, is attached under the first free one ("scan (2).pdf").
 */
const attachOwn: Prepare = async (fyo, schemaName, name, input) => {
  const bytes = bytesOf(input);
  if (!bytes || !bytes.length) return {};
  const files = await sourceFilesFor(fyo, schemaName, name);
  const same = files.find((f) => f.sha256 === sha256Of(bytes));
  if (same && isStored(fyo, same.sha256))
    return { answer: { alreadyAttached: true, file: same, changed: false } };
  if (same) {
    input.fileName = same.fileName;
    input.mediaType = same.mediaType;
    return { extra: { putBack: true } };
  }
  // verifier v36: attach_source trims the name (checkFileName) and replaces
  // by it, so the free name is found for the trimmed one; renamedFrom says
  // the name as sent. A name the tool refuses is left to the tool.
  const asked = typeof input.fileName === 'string' ? input.fileName : '';
  const trimmed = asked.trim();
  const free = freeName(trimmed, new Set(files.map((f) => f.fileName)));
  if (free === trimmed) return {};
  input.fileName = free;
  return { extra: { renamedFrom: asked } };
};

/**
 * Issue 231 part 2 (Product/UX (d)): "Put the file back" on a missing file:
 * the bytes are taken only when they have the hash the draft names for that
 * file, under its own name and type, so nothing signed changes.
 */
const putBackOwn: Prepare = async (fyo, schemaName, name, input) => {
  const asked = typeof input.fileName === 'string' ? input.fileName : '';
  const link = (await sourceFilesFor(fyo, schemaName, name)).find((f) => f.fileName === asked.trim());
  if (!link)
    throw new AgentToolError('NOT_FOUND', `fileName: "${asked}" is not attached to ${schemaName} "${name}"`, {
      field: 'fileName',
      issues: [{ field: 'fileName', message: 'not attached to this draft' }],
    });
  const bytes = bytesOf(input);
  if (!bytes || sha256Of(bytes) !== link.sha256)
    throw new AgentToolError('VALIDATION_ERROR', `contentBase64: not the same file as "${asked}" (its SHA-256 differs)`, {
      field: 'contentBase64',
      issues: [{ field: 'contentBase64', message: 'not the same file: its SHA-256 differs' }],
      reason: 'NOT_THE_SAME_FILE',
      sha256: link.sha256,
    });
  input.mediaType = link.mediaType;
  return { extra: { putBack: true } };
};

/** A 10 MB file in base64 (4/3) plus the rest of the call, as the agent's route. */
const ATTACH_MAX_BODY = Math.ceil((MAX_SOURCE_BYTES * 4) / 3) + 64 * 1024;

export function register(router: Router) {
  for (const kind of Object.keys(UI_DRAFT_TOOLS) as UiDraftKind[])
    router.post(`/api/ui/drafts/${kind}`, draftRoute(kind));
  router.post(
    '/api/ui/drafts/journal-entry-links',
    ownDraftRoute('journal-entry-links', 'set_journal_links', {
      agent: 'its records are linked by the agent (set_journal_links)',
      own: 'links its records',
    })
  );
  router.post(
    '/api/ui/drafts/source-attach',
    ownDraftRoute('source-attach', 'attach_source', {
      agent: 'its files are attached by the agent (attach_source)',
      own: 'attaches its files',
    }, attachOwn),
    { maxBodyBytes: ATTACH_MAX_BODY }
  );
  router.post(
    '/api/ui/drafts/source-put-back',
    ownDraftRoute('source-put-back', 'attach_source', {
      agent: 'its files are attached by the agent (attach_source)',
      own: 'puts its files back',
    }, putBackOwn),
    { maxBodyBytes: ATTACH_MAX_BODY }
  );
  router.post(
    '/api/ui/drafts/source-detach',
    ownDraftRoute('source-detach', 'detach_source', {
      agent: 'its files are removed by the agent (detach_source)',
      own: 'removes its files',
    })
  );
  router.post('/api/ui/records/source-put-back', putBackPosted, {
    maxBodyBytes: ATTACH_MAX_BODY,
  });
}

/**
 * Issue 231 part 3 (lead, LEAD-OK-231.md, Product/UX's note): "Put the file
 * back" on a posted (or cancelled) record, for a file no backup kept. It
 * changes nothing signed: the record names the file by its SHA-256, and only
 * bytes with that exact hash are stored, under that hash; the record itself
 * isn't written. The owner or an approver signed in (a viewer is refused by
 * authorizeApproverWho, the agent key by the credential); never a different
 * file. Each put-back is an AuditRecord (SourcePutBack) on the record, by
 * who did it. A draft's files are put back by who drafted it (source-put-back
 * under /api/ui/drafts), or by the agent (attach_source).
 *
 * The record and the bytes go together (lead, sweep item 3 of issue 231): the
 * AuditRecord is written first, in a transaction, and the bytes stored last
 * inside it, so a store that fails rolls the record back. If the commit
 * fails after the bytes are stored, they are taken out again: a file is
 * never back without its record.
 */
async function putBackPosted(ctx: RouteContext) {
  try {
    const { who } = authorizeApproverWho(ctx.req.headers, 'ui/records/source-put-back');
    if (companySetupPending()) throw setupRequiredError();
    throwIfCompanyRefused();
    const fyo = companyFyo();
    if (!fyo) throw new AgentToolError('SERVICE_UNAVAILABLE', 'No company database is open yet');
    const input = (
      ctx.body && typeof ctx.body === 'object' && !Array.isArray(ctx.body) ? ctx.body : {}
    ) as Record<string, unknown>;
    const by = putBackByOf(input.putBackBy, who);
    const schemaName = typeof input.schemaName === 'string' ? input.schemaName : '';
    if (!(SOURCE_DOCUMENTS as readonly string[]).includes(schemaName))
      throw validationError([{ field: 'schemaName', message: `one of ${SOURCE_DOCUMENTS.join(', ')}` }]);
    const name = typeof input.name === 'string' ? input.name : '';
    if (!name) throw validationError([{ field: 'name', message: 'is required' }]);
    const [doc] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['submitted', 'cancelled'],
      filters: { name },
      limit: 1,
    })) as { submitted?: unknown; cancelled?: unknown }[];
    if (!doc)
      throw new AgentToolError('NOT_FOUND', `name: ${schemaName} "${name}" was not found`, {
        field: 'name',
        issues: [{ field: 'name', message: 'not found' }],
      });
    if (!Number(doc.submitted) && !Number(doc.cancelled))
      throw new AgentToolError(
        'CONFLICT',
        `${name} is a draft: who drafted it puts its files back, on its page (or the agent, with attach_source)`,
        { field: 'name', issues: [{ field: 'name', message: 'is a draft' }], reason: 'NOT_POSTED' }
      );
    const asked = typeof input.fileName === 'string' ? input.fileName.trim() : '';
    const link = (await sourceFilesFor(fyo, schemaName, name)).find((f) => f.fileName === asked);
    if (!link)
      throw new AgentToolError('NOT_FOUND', `fileName: "${asked}" is not a file of ${schemaName} "${name}"`, {
        field: 'fileName',
        issues: [{ field: 'fileName', message: 'not a file of this record' }],
      });
    const bytes = bytesOf(input);
    if (!bytes || sha256Of(bytes) !== link.sha256)
      throw new AgentToolError('VALIDATION_ERROR', `contentBase64: not the same file as "${asked}" (its SHA-256 differs)`, {
        field: 'contentBase64',
        issues: [{ field: 'contentBase64', message: 'not the same file: its SHA-256 differs' }],
        reason: 'NOT_THE_SAME_FILE',
        sha256: link.sha256,
      });
    if (isStored(fyo, link.sha256)) {
      sendJson(ctx.res, 200, {
        success: true,
        putBackBy: by,
        result: { file: link, alreadyThere: true, changed: false, auditRecord: null },
      });
      return;
    }
    const auditRecord = `put-back:${randomUUID()}#${name}`;
    let stored = false;
    try {
      await withDbTransaction(fyo, async () => {
        await fyo.doc
          .getNewDoc(ModelNameEnum.AuditRecord, {
            name: auditRecord,
            run: 'ui',
            source: 'put_back_source',
            kind: 'SourcePutBack',
            targetType: schemaName,
            targetName: name,
            before: JSON.stringify(link),
            after: JSON.stringify(link),
            note: `put_back_source by human:${by}: Put back on the posted record from a copy with the same SHA-256`,
          })
          .sync();
        storeBytes(fyo, bytes);
        stored = true;
      });
    } catch (err) {
      if (stored) unstorePutBack(fyo, link.sha256, `${schemaName} ${name}`);
      throw err;
    }
    sendJson(ctx.res, 200, {
      success: true,
      putBackBy: by,
      result: { file: link, putBack: true, changed: false, auditRecord },
    });
  } catch (err) {
    const e = toAgentToolError(err);
    sendJson(ctx.res, httpStatusFor(e.code), {
      success: false,
      error: e.message,
      code: e.code,
      details: e.details ?? null,
    });
  }
}

/**
 * Takes out the bytes a put-back stored when its record didn't commit. Only
 * for that: nothing was there under this hash that matched it (the route
 * checked), so the file is missing again, as before the put-back.
 */
function unstorePutBack(fyo: Fyo, sha: string, record: string) {
  try {
    fs.rmSync(path.join(sourcesDir(fyo), sha), { force: true });
  } catch (error) {
    console.error(
      `[sources] ${record}: the put-back of ${sha} wasn't recorded, and its bytes couldn't be taken out:`,
      error
    );
  }
}

/** Who puts the file back: a named approver is their sign-in; the owner's key names the person. */
function putBackByOf(given: unknown, who: { kind: 'owner' } | { kind: 'approver'; fullName: string }): string {
  const text = typeof given === 'string' ? given.trim() : '';
  if (who.kind === 'approver') {
    if (text && !samePrincipal(text, who.fullName))
      throw validationError([
        { field: 'putBackBy', message: `must be ${who.fullName} (your sign-in's name), or left out` },
      ]);
    return who.fullName;
  }
  if (!text || text.length > 140)
    throw validationError([{ field: 'putBackBy', message: 'who puts the file back: 1 to 140 characters' }]);
  return text;
}
