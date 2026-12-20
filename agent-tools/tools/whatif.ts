/**
 * Issue 234, round 1 (RFC research/advisory/10, option D; lead's OK in
 * team/task/tz1/234/LEAD-OK-234-r1.md): `create_whatif`, `list_whatif`,
 * `refresh_whatif` and `delete_whatif`.
 *
 * A what-if copy is a copy of the company's books in the company's own
 * folder (agent-tools/whatif/registry.ts). It is never a company and never
 * opens as books (agent-tools/whatif/check.ts). In this round nothing reads
 * or posts in a copy: the simulation gate and the reads come in round 2.
 * Each write leaves an AuditRecord in the books (WhatIfCreated,
 * WhatIfRefreshed, WhatIfRemoved).
 */
import { createHash } from 'crypto';
import { sqlite } from '../whatif/check';
import { assertNotHeld, heldCopies } from '../whatif/holds';
import { whatIfOpener } from '../whatif/session';
import { replayWhatIfCall } from './whatifSession';
import {
  configAuditName,
  ConfigAuditKind,
  recordConfigAudit,
} from '../auditLog';
import { currentCompanyId } from '../companyContext';
import { AgentToolError, toAgentToolError } from '../errors';
import { ModelNameEnum } from 'models/types';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import type { Fyo } from 'fyo';
import type { CallHandle } from '../store';
import {
  assertCopyId,
  copyBefore,
  copyEntry,
  createCopy,
  expireCopies,
  listCopies,
  notFound,
  refreshCopy,
  removeCopyFolder,
  WHATIF_TARGET_TYPE,
} from '../whatif/registry';

type Who = { agentId: string; reason: string };

const ROUND_NOTE =
  'A what-if copy is simulated, never the books: it opens as no company and is never backed up. Posting and reports from a copy are still being checked before they are offered to agents.';

type SavedAssumption = {
  referenceName: string;
  after: {
    action: 'post' | 'cancel';
    input: Record<string, unknown>;
    callKey: string;
    seq: number;
  };
};

/** The copy's ordered traces, read without opening it as books. */
function savedAssumptions(file: string): SavedAssumption[] {
  const db = new (sqlite())(file, { readonly: true, fileMustExist: true });
  try {
    const rows = db
      .prepare(
        "SELECT referenceName, after FROM AuditRecord WHERE kind = 'WhatIfPosted'"
      )
      .all() as { referenceName: string; after: string }[];
    return rows
      .map((row) => ({
        referenceName: row.referenceName,
        after: JSON.parse(row.after) as SavedAssumption['after'],
      }))
      .sort((a, b) => a.after.seq - b.after.seq);
  } finally {
    db.close();
  }
}

async function replayAssumptions(file: string, assumptions: SavedAssumption[]) {
  const copy = await whatIfOpener()(file);
  const names = new Map<string, string>();
  const replayed: { seq: number; from: string; to: string }[] = [];
  const skipped: {
    seq: number;
    name: string;
    code: string;
    message: string;
  }[] = [];
  try {
    for (const saved of assumptions) {
      const { action, input, seq } = saved.after;
      if (action !== 'post' && action !== 'cancel')
        throw new Error(`unknown what-if trace action at seq ${seq}`);
      if (action === 'cancel' && !names.has(saved.referenceName)) {
        skipped.push({
          seq,
          name: saved.referenceName,
          code: 'WHATIF_POST_SKIPPED',
          message: 'The entry this cancelled was not replayed.',
        });
        continue;
      }
      try {
        const result = (await replayWhatIfCall(
          copy,
          action === 'post' ? 'post_whatif_entry' : 'cancel_whatif_entry',
          action === 'post'
            ? input
            : { ...input, name: names.get(saved.referenceName) }
        )) as { entry: { name: string } };
        const next = result.entry.name;
        if (action === 'post') names.set(saved.referenceName, next);
        replayed.push({ seq, from: saved.referenceName, to: next });
      } catch (error) {
        const e = toAgentToolError(error);
        if (e.code === 'EXECUTION_ERROR' || e.code === 'SERVICE_UNAVAILABLE')
          throw error;
        skipped.push({
          seq,
          name: saved.referenceName,
          code: e.code,
          message: e.message,
        });
      }
    }
  } finally {
    await copy.close();
  }
  return { replayed, skipped };
}

const copyIdInput = s.string({
  min: 1,
  max: 40,
  description:
    'The copy, by id (list_whatif): lowercase letters, digits and hyphens.',
});

/** The audit record of this call for the copy, written once. */
async function audit(
  fyo: Fyo,
  tool: string,
  kind: ConfigAuditKind,
  call: CallHandle,
  who: Who,
  id: string,
  before: unknown,
  after: unknown
): Promise<string> {
  const name = configAuditName(call.key, id);
  if (await fyo.db.exists(ModelNameEnum.AuditRecord, name)) return name;
  return recordConfigAudit(fyo, {
    tool,
    kind,
    key: call.key,
    agentId: who.agentId,
    reason: who.reason,
    targetType: WHATIF_TARGET_TYPE,
    targetName: id,
    before,
    after,
  });
}

/** A copy id from its name, the same for every attempt of one call. */
export function copyIdFor(name: string, callKey: string, draw = 0): string {
  const slug = name
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 33)
    .replace(/-+$/, '');
  const tail = createHash('sha256')
    .update(draw ? `${callKey}#${draw}` : callKey)
    .digest('hex')
    .slice(0, 6);
  return `${slug || 'copy'}-${tail}`;
}

/**
 * RFC 10 §5 (lead, after verify v1): a copy's entries will be named from
 * the series `WHATIF-<copyId>-` (round 2). When the books already hold a
 * series under that prefix, a drawn id is drawn again and a given one is
 * refused (CONFLICT, WHATIF_SERIES_TAKEN), so a copy's names never meet
 * the books' own.
 */
async function copyIdOf(
  fyo: Fyo,
  name: string,
  given: string | undefined,
  callKey: string
): Promise<string> {
  const series = (
    (await fyo.db.getAll(ModelNameEnum.NumberSeries, {
      fields: ['name'],
    })) as { name: string }[]
  ).map((r) => r.name);
  const taken = (id: string) =>
    series.some((p) => p.startsWith(`WHATIF-${id}-`));
  if (given) {
    if (taken(given))
      throw new AgentToolError(
        'CONFLICT',
        `The books already have a number series under WHATIF-${given}-, the prefix a copy named "${given}" would use: choose another id, or leave id out to have one drawn.`,
        { reason: 'WHATIF_SERIES_TAKEN', field: 'id' }
      );
    return given;
  }
  for (let draw = 0; draw < 100; draw++) {
    const id = copyIdFor(name, callKey, draw);
    if (!taken(id)) return id;
  }
  throw new AgentToolError(
    'CONFLICT',
    'No free copy id: the books hold a number series for every id drawn. Give an id.',
    { reason: 'WHATIF_SERIES_TAKEN', field: 'id' }
  );
}

/* create_whatif */

const createInput = s.object({
  ...writeFields,
  name: s.string({
    min: 1,
    max: 80,
    description:
      'What the copy is for, in the owner\'s words, e.g. "Hire two in March".',
  }),
  id: s.optional(
    s.string({
      min: 1,
      max: 40,
      description:
        'The copy id: lowercase letters, digits and hyphens, at most 40. Made from the name when left out.',
    })
  ),
});

export const createWhatIfTool: WriteTool = {
  name: 'create_whatif',
  kind: 'write',
  description:
    'Issue 234: make a what-if copy of the company\'s books, to try a plan on. The copy lives in the company\'s own folder (whatif/<id>/whatif.db), is marked as a copy, and never opens as the books or as a company; it is never backed up. Made from the books as they are now, then cleared of what could act for the company: sign-ins revoked, e-invoicing off, open approvals lapsed (WHATIF_COPY), and its company name starts with "What-if: ". At most PACIOLI_WHATIF_MAX copies (5) per company (WHATIF_LIMIT); free disk space of twice the books plus 100 MB is needed (WHATIF_DISK); a copy not used for 30 days is removed. Posting and reports are not yet offered to agents. Recorded as AuditRecord WhatIfCreated.',
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape> & Who, call) {
    const { fyo } = ctx;
    const company = currentCompanyId();
    if (input.id) assertCopyId(input.id);
    const id = await copyIdOf(fyo, input.name, input.id, call.key);
    assertCopyId(id);
    await expireCopies(fyo, company);
    const made = await createCopy(fyo, company, {
      id,
      name: input.name,
      createdBy: input.agentId,
      reason: input.reason,
      callKey: call.key,
    });
    const auditRecord = await audit(
      fyo,
      'create_whatif',
      'WhatIfCreated',
      call,
      input,
      id,
      null,
      made.copy
    );
    return {
      result: {
        copy: made.copy,
        scrubbed: made.scrubbed,
        auditRecord,
        note: ROUND_NOTE,
      },
      reference: null,
    };
  },
};

/* list_whatif */

export const listWhatIfTool: ReadTool = {
  name: 'list_whatif',
  kind: 'read',
  description:
    "Issue 234: the company's what-if copies (id, name, when the books were read, last used, when it expires, size, the books' sha256 it was made from; each simulated: true), the folders under whatif/ that aren't a readable copy (broken, with why), the most copies kept (max) and the days an unused copy is kept (ttlDays). A copy a draft budget was promoted from shows heldBy (the drafts) and expiresAt null: it is kept, unchanged, as their evidence until each is approved or discarded.",
  input: s.object({}),
  async run(ctx) {
    const listed = listCopies(ctx.fyo, currentCompanyId());
    // Issue 234 round 3: a copy a draft budget holds never expires.
    const held = await heldCopies(ctx.fyo);
    return {
      ...listed,
      copies: listed.copies.map((c) =>
        held.has(c.id) ? { ...c, expiresAt: null, heldBy: held.get(c.id) } : c
      ),
      note: ROUND_NOTE,
    };
  },
};

/* refresh_whatif */

const refreshInput = s.object({ ...writeFields, copyId: copyIdInput });

export const refreshWhatIfTool: WriteTool = {
  name: 'refresh_whatif',
  kind: 'write',
  description:
    'Issue 234: make a what-if copy again from the books as they are now, then replay its simulated entries in order before replacing the old copy. A posting that no longer passes the books’ rules is listed as skipped; nothing is posted back to the books. Recorded as AuditRecord WhatIfRefreshed. NOT_FOUND when there is no such copy; CONFLICT (WHATIF_BROKEN) for a folder that is not a readable copy.',
  input: refreshInput,
  async run(ctx, input: InferShape<typeof refreshInput.shape> & Who, call) {
    const { fyo } = ctx;
    const beforeFile = copyEntry(fyo, currentCompanyId(), input.copyId).file;
    // Issue 234 round 3: a copy a draft budget holds is its evidence.
    await assertNotHeld(fyo, input.copyId, 'refreshed');
    const assumptions = savedAssumptions(beforeFile);
    const done = await refreshCopy(
      fyo,
      currentCompanyId(),
      input.copyId,
      call.key,
      assumptions.length
        ? (fresh) => replayAssumptions(fresh, assumptions)
        : undefined
    );
    const replay = done.replay ?? { replayed: [], skipped: [] };
    const auditRecord = await audit(
      fyo,
      'refresh_whatif',
      'WhatIfRefreshed',
      call,
      input,
      input.copyId,
      done.before,
      {
        ...done.copy,
        replayed: replay.replayed.length,
        skipped: replay.skipped.length,
      }
    );
    return {
      result: {
        copy: done.copy,
        before: {
          asOf: done.before.asOf,
          sourceSha256: done.before.basedOn.sourceSha256,
        },
        scrubbed: done.scrubbed,
        replayed: replay.replayed,
        skipped: replay.skipped,
        auditRecord,
        note: ROUND_NOTE,
      },
      reference: null,
    };
  },
};

/* delete_whatif */

const deleteInput = s.object({ ...writeFields, copyId: copyIdInput });

export const deleteWhatIfTool: WriteTool = {
  name: 'delete_whatif',
  kind: 'write',
  description:
    "Issue 234: delete a what-if copy (its folder whatif/<id>/). The books are not touched. Recorded as AuditRecord WhatIfRemoved with what the copy was. NOT_FOUND when there is none. A folder there that isn't this company's copy (list_whatif's broken: no copy file, no marker, another copy's marker, unreadable) is never removed (CONFLICT, WHATIF_BROKEN): a person checks it and removes it by hand.",
  input: deleteInput,
  async run(ctx, input: InferShape<typeof deleteInput.shape> & Who, call) {
    const { fyo } = ctx;
    assertCopyId(input.copyId, 'copyId');
    const name = configAuditName(call.key, input.copyId);
    const before = copyBefore(fyo, currentCompanyId(), input.copyId);
    if (!before) {
      // A call resumed after the folder went: its record says what it was.
      if (await fyo.db.exists(ModelNameEnum.AuditRecord, name))
        return {
          result: { deleted: input.copyId, auditRecord: name },
          reference: null,
        };
      throw notFound(input.copyId);
    }
    // Lead (RFC 10, after verify v1): a folder goes only when its file's
    // marker is this copy's.
    // Issue 234 round 3: a copy a draft budget holds is its evidence.
    await assertNotHeld(fyo, input.copyId, 'deleted');
    if (!('simulated' in before))
      throw new AgentToolError(
        'CONFLICT',
        `whatif/${input.copyId}/ is not a readable copy of this company (${before.reason}): left in place. A person checks what it holds and removes it by hand.`,
        { reason: 'WHATIF_BROKEN', broken: before.reason }
      );
    const auditRecord = await audit(
      fyo,
      'delete_whatif',
      'WhatIfRemoved',
      call,
      input,
      input.copyId,
      before,
      null
    );
    removeCopyFolder(fyo, input.copyId);
    return {
      result: { deleted: input.copyId, copy: before, auditRecord },
      reference: null,
    };
  },
};

export const WHATIF_TOOLS = [
  createWhatIfTool,
  listWhatIfTool,
  refreshWhatIfTool,
  deleteWhatIfTool,
];
