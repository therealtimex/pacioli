/**
 * Idempotency + audit store for agent write tools.
 *
 * One `AgentToolCall` row per idempotency key, persisted in the company
 * database through fyo (schemas/app/AgentToolCall.json). The row is written
 * *before* the tool touches any business document, so:
 *
 * - a repeat of a completed call replays the stored response, creating nothing;
 * - a repeat with a different payload is refused (IDEMPOTENCY_KEY_REUSED);
 * - a concurrent repeat while the first is running is refused
 *   (IDEMPOTENCY_IN_PROGRESS);
 * - a call that failed without creating anything may be retried with the
 *   same key (the row keeps the attempt count and last error);
 * - a call interrupted by a server crash after attaching a document is
 *   resumed by the tool from that document (see `CallHandle.reference`).
 *
 * Every row records the caller (`agentId`) and free-text `reason`.
 */
import { createHash, randomUUID } from 'crypto';
import { Fyo } from 'fyo';
import { DuplicateEntryError } from 'fyo/utils/errors';
import { AgentToolError } from './errors';

export const AGENT_TOOL_CALL = 'AgentToolCall';
export const BOOT_ID = randomUUID();

export type CallStatus = 'pending' | 'completed' | 'failed';

export interface CallRecord {
  idempotencyKey: string;
  tool: string;
  status: CallStatus;
  agentId: string;
  reason: string;
  requestHash: string;
  request: unknown;
  response: unknown;
  error: unknown;
  referenceType: string | null;
  referenceName: string | null;
  attempts: number;
  bootId: string | null;
  created: string | null;
  completedAt: string | null;
}

export interface CallHandle {
  readonly key: string;
  /** Document attached by an earlier, interrupted attempt of this call. */
  readonly reference: { schemaName: string; name: string } | null;
  /** Persist the document this call created/acted on, before further steps. */
  attach(schemaName: string, name: string): Promise<void>;
  detach(): Promise<void>;
  /**
   * What an earlier, interrupted attempt of this call saved with
   * `checkpoint` (null if none): for a step that cannot be repeated.
   */
  readonly checkpointed: unknown;
  /** Persist part of the result before a step that cannot be repeated. */
  checkpoint(data: unknown): Promise<void>;
  /** Drop a checkpoint whose step did not happen after all. */
  clearCheckpoint(): Promise<void>;
}

export type BeginResult =
  | { kind: 'replay'; record: CallRecord }
  | { kind: 'run'; handle: CallHandle; resumed: boolean };

export function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value);
}

export function hashRequest(tool: string, input: Record<string, unknown>) {
  const { idempotencyKey: _ignored, ...rest } = input;
  return createHash('sha256')
    .update(canonical({ tool, input: rest }))
    .digest('hex');
}

function parseJSON(value: unknown) {
  if (typeof value !== 'string' || !value) {
    return null;
  }

  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function toISO(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value as string);
  return Number.isNaN(+d) ? null : d.toISOString();
}

export function rowToRecord(row: Record<string, unknown>): CallRecord {
  return {
    idempotencyKey: row.name as string,
    tool: row.tool as string,
    status: row.status as CallStatus,
    agentId: row.agentId as string,
    reason: row.reason as string,
    requestHash: row.requestHash as string,
    request: parseJSON(row.request),
    response: parseJSON(row.response),
    error: parseJSON(row.error),
    referenceType: (row.referenceType as string) || null,
    referenceName: (row.referenceName as string) || null,
    attempts: Number(row.attempts ?? 0),
    bootId: (row.bootId as string) || null,
    created: toISO(row.created),
    completedAt: toISO(row.completedAt),
  };
}

/** An opaque page cursor: the last call's raw `created` and its name. */
function encodeCursor(created: string, name: string): string {
  return Buffer.from(JSON.stringify([created, name])).toString('base64url');
}

function decodeCursor(cursor: string): { created: string; name: string } {
  try {
    const [created, name] = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8')
    ) as unknown[];
    if (typeof created === 'string' && typeof name === 'string')
      return { created, name };
  } catch {
    // fall through
  }
  throw new AgentToolError(
    'VALIDATION_ERROR',
    'before: not a cursor from a previous page (nextBefore)',
    { field: 'before' }
  );
}

/**
 * Issue 401: how calls ended whose row couldn't be written (say, the company
 * file was in use). Written when the key comes again: a call that did its work
 * is replayed, never run twice, and one that failed runs. Kept until the server
 * stops, also for a key that never comes again: one entry per refused row.
 */
const untold = new WeakMap<Fyo, Map<string, Record<string, unknown>>>();

export class AgentCallStore {
  constructor(private fyo: Fyo) {}

  async get(key: string): Promise<CallRecord | null> {
    const exists = await this.fyo.db.exists(AGENT_TOOL_CALL, key);
    if (!exists) {
      return null;
    }

    const row = await this.fyo.db.get(AGENT_TOOL_CALL, key);
    return rowToRecord(row as Record<string, unknown>);
  }

  async begin(args: {
    key: string;
    tool: string;
    agentId: string;
    reason: string;
    requestHash: string;
    request: unknown;
  }): Promise<BeginResult> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const existing = await this.get(args.key);
      if (!existing) {
        try {
          await this.fyo.doc
            .getNewDoc(
              AGENT_TOOL_CALL,
              {
                name: args.key,
                tool: args.tool,
                status: 'pending',
                agentId: args.agentId,
                reason: args.reason,
                requestHash: args.requestHash,
                request: JSON.stringify(args.request),
                attempts: 1,
                bootId: BOOT_ID,
              },
              false
            )
            .sync();
        } catch (err) {
          if (err instanceof DuplicateEntryError) {
            continue; // lost a race with an identical key; re-read it
          }
          throw err;
        }

        // An earlier run's row may have been undone with a larger act.
        this.untold.delete(args.key);
        return { kind: 'run', handle: this.handle(args.key, null), resumed: false };
      }

      if (existing.requestHash !== args.requestHash) {
        throw new AgentToolError(
          'IDEMPOTENCY_KEY_REUSED',
          `idempotencyKey "${args.key}" was already used for a different request (tool ${existing.tool}, ${existing.created ?? 'unknown time'}). Use a new key for a new write, or resend the original request unchanged to get its original result.`,
          {
            field: 'idempotencyKey',
            idempotencyKey: args.key,
            originalTool: existing.tool,
            originalStatus: existing.status,
            originalCreated: existing.created,
          }
        );
      }

      if (existing.status === 'completed') {
        return { kind: 'replay', record: existing };
      }

      if (existing.status === 'pending' && existing.bootId === BOOT_ID) {
        const ended = this.untold.get(args.key);
        if (ended) {
          await this.update(args.key, ended);
          this.untold.delete(args.key);
          continue;
        }
        throw new AgentToolError(
          'IDEMPOTENCY_IN_PROGRESS',
          `A call with idempotencyKey "${args.key}" is still running. Retry shortly with the same key to receive its result.`,
          { field: 'idempotencyKey', idempotencyKey: args.key }
        );
      }

      // Either a failed call (nothing kept) or a pending call left by a
      // previous server process: run again, resuming from any attached doc.
      await this.update(args.key, {
        status: 'pending',
        bootId: BOOT_ID,
        attempts: existing.attempts + 1,
        error: null,
      });

      const reference =
        existing.referenceType && existing.referenceName
          ? { schemaName: existing.referenceType, name: existing.referenceName }
          : null;
      const saved = existing.response as { checkpoint?: unknown } | null;
      return {
        kind: 'run',
        handle: this.handle(
          args.key,
          reference,
          saved && typeof saved === 'object' && 'checkpoint' in saved
            ? saved.checkpoint
            : null
        ),
        resumed: existing.status === 'pending',
      };
    }

    throw new AgentToolError(
      'IDEMPOTENCY_IN_PROGRESS',
      `Could not claim idempotencyKey "${args.key}"; retry with the same key.`,
      { field: 'idempotencyKey', idempotencyKey: args.key }
    );
  }

  async complete(
    key: string,
    response: unknown,
    reference?: { schemaName: string; name: string } | null
  ) {
    const values: Record<string, unknown> = {
      status: 'completed',
      response: JSON.stringify(response),
      completedAt: new Date(),
      error: null,
    };

    if (reference) {
      values.referenceType = reference.schemaName;
      values.referenceName = reference.name;
    }

    await this.end(key, values);
  }

  private get untold() {
    const calls = untold.get(this.fyo) ?? new Map<string, Record<string, unknown>>();
    untold.set(this.fyo, calls);
    return calls;
  }

  private async end(key: string, values: Record<string, unknown>) {
    // The work was done, only its row couldn't be told: that isn't a failure.
    if (this.untold.has(key)) return;
    try {
      await this.update(key, values);
    } catch (error) {
      this.untold.set(key, values);
      throw error;
    }
  }

  /**
   * Mark a call failed. Any document still attached (the tool did not clean
   * it up) stays recorded so a retry with the same key resumes from it
   * instead of creating a duplicate.
   */
  async fail(key: string, error: AgentToolError) {
    await this.end(key, {
      status: 'failed',
      error: JSON.stringify(error.toJSON()),
    });
  }

  async list(filters: {
    agentId?: string;
    tool?: string;
    referenceType?: string;
    referenceName?: string;
    idempotencyKey?: string;
    status?: string;
    limit: number;
  }) {
    const where: Record<string, string> = {};
    if (filters.agentId) where.agentId = filters.agentId;
    if (filters.tool) where.tool = filters.tool;
    if (filters.referenceType) where.referenceType = filters.referenceType;
    if (filters.referenceName) where.referenceName = filters.referenceName;
    if (filters.idempotencyKey) where.name = filters.idempotencyKey;
    if (filters.status) where.status = filters.status;

    const rows = await this.fyo.db.getAllRaw(AGENT_TOOL_CALL, {
      fields: ['*'],
      filters: where,
      orderBy: 'created',
      order: 'desc',
      limit: filters.limit,
    });

    return rows.map((r) => rowToRecord(r as Record<string, unknown>));
  }

  /**
   * One page of calls, newest first (by `created`, then name, both
   * descending), and the cursor for the next page (null on the last). The
   * cursor names the last call returned, so calls created in the same
   * millisecond are neither skipped nor repeated.
   */
  async page(filters: {
    agentId?: string;
    tool?: string;
    referenceType?: string;
    referenceName?: string;
    idempotencyKey?: string;
    status?: string;
    limit: number;
    before?: string;
  }): Promise<{ records: CallRecord[]; nextBefore: string | null }> {
    const where: Record<string, unknown> = {};
    if (filters.agentId) where.agentId = filters.agentId;
    if (filters.tool) where.tool = filters.tool;
    if (filters.referenceType) where.referenceType = filters.referenceType;
    if (filters.referenceName) where.referenceName = filters.referenceName;
    if (filters.idempotencyKey) where.name = filters.idempotencyKey;
    if (filters.status) where.status = filters.status;
    const after = filters.before ? decodeCursor(filters.before) : null;

    const get = (extra: Record<string, unknown>, limit?: number) =>
      this.fyo.db.getAllRaw(AGENT_TOOL_CALL, {
        fields: ['*'],
        filters: { ...where, ...extra } as never,
        orderBy: 'created',
        order: 'desc',
        ...(limit ? { limit } : {}),
      }) as Promise<Record<string, unknown>[]>;

    // The rest of the cursor's own millisecond, then older calls (one more
    // than a page, to tell whether there is a next page); and the whole
    // millisecond the fetch ends in, so a tie is never cut in two.
    const older = await get(
      after ? { created: ['<', after.created] } : {},
      filters.limit + 1
    );
    const rows = [
      ...(after
        ? await get({ created: after.created, name: ['<', after.name] })
        : []),
      ...older,
    ];
    const last = older[older.length - 1];
    if (last && older.length > filters.limit) {
      const tie = await get({
        created: last.created,
      });
      rows.push(...tie);
    }

    // Descending in code-unit order, as SQLite's BINARY collation compares
    // `name < cursor` above (not localeCompare, where a < B < b), so a page
    // boundary inside a millisecond neither skips nor repeats a call.
    const desc = (x: unknown, y: unknown) => {
      const [p, q] = [String(x), String(y)];
      return p < q ? 1 : p > q ? -1 : 0;
    };
    const seen = new Set<string>();
    const sorted = rows
      .filter((r) => !seen.has(r.name as string) && seen.add(r.name as string))
      .sort((a, b) => desc(a.created, b.created) || desc(a.name, b.name));
    const records = sorted.slice(0, filters.limit);
    const more = sorted.length > filters.limit;
    const end = records[records.length - 1];
    return {
      records: records.map(rowToRecord),
      nextBefore:
        more && end
          ? encodeCursor(String(end.created), String(end.name))
          : null,
    };
  }

  private async update(key: string, values: Record<string, unknown>) {
    const doc = await this.fyo.doc.getDoc(AGENT_TOOL_CALL, key, {
      skipDocumentCache: true,
    });
    await doc.setAndSync(values as never);
  }

  private handle(
    key: string,
    reference: { schemaName: string; name: string } | null,
    checkpointed: unknown = null
  ): CallHandle {
    return {
      key,
      reference,
      checkpointed,
      attach: async (schemaName: string, name: string) => {
        await this.update(key, { referenceType: schemaName, referenceName: name });
      },
      detach: async () => {
        await this.update(key, { referenceType: null, referenceName: null });
      },
      // Kept in `response` while the call is pending; `complete` replaces it.
      checkpoint: async (data: unknown) => {
        await this.update(key, {
          response: JSON.stringify({ checkpoint: data }),
        });
      },
      clearCheckpoint: async () => {
        await this.update(key, { response: null });
      },
    };
  }
}
