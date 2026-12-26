import { AsyncLocalStorage } from 'async_hooks';
import { Fyo } from 'fyo';
import { inOneRequest } from 'models/requestReads';
import { companyCopy, refuseReadOnlyCopy } from './companyCopy';
import {
  assertCompanyKnown,
  currentCompanyId,
  MAIN_COMPANY,
} from './companyContext';
import {
  AgentToolError,
  FieldIssue,
  toAgentToolError,
  validationError,
} from './errors';
import { AGENT_TOOLS, OWNER_ONLY_ACTIONS, RETIRED_TOOLS } from './registry';
import { ensureRedactionKey, hashedInput, loggedRequest } from './secretInputs';
import { AgentCallStore, hashRequest } from './store';
import { AgentTool, ToolContext } from './types';
import { withWhatIfFyo } from './whatif/session';
import { WHATIF_SESSION_TOOLS } from './tools/whatifSession';
import { WHATIF_PLAN_TOOLS } from './tools/whatifPlan';

export interface InvokeResult {
  tool: string;
  result: unknown;
  idempotency?: {
    key: string;
    replayed: boolean;
    resumed: boolean;
    completedAt?: string | null;
  };
}

/**
 * All tool executions run one at a time. fyo documents are read-modify-write
 * (e.g. an invoice's outstanding amount), so two interleaved writes could
 * both pass validation against the same stale value; reads are queued too so
 * they never observe a half-applied write.
 */
// #46 P1: one queue per company (the request's, `main` outside a request),
// so one company's writes never wait on another's; with one company there
// is one queue, as before.
const queues = new Map<string, Promise<unknown>>();

/** A place in a company's write queue, and the one that it was taken in. */
interface Place {
  company: string;
  open: boolean;
  within: Place | undefined;
  /** One that takes in what is queued within it (inOneTurn): the last. */
  last: Promise<unknown> | null;
}
const held = new AsyncLocalStorage<Place>();
/** The nearest place that this code still has in such a company. */
function placeHeld(is: (company: string) => boolean): Place | undefined {
  let p = held.getStore();
  while (p && !(p.open && is(p.company))) p = p.within;
  return p;
}
/** Whether this code has the company's write queue. */
export const hasWriteQueue = (company = currentCompanyId()): boolean =>
  !!placeHeld((c) => c === company);

/**
 * Issue 401: something that breaks the queue's rules, so a write could be
 * undone with another one or an act wait for ever. Tests refuse it
 * (tests/harness/isolate.ts); in use the log says so, and it goes on.
 */
export function againstTheQueue(what: string): void {
  const error = new Error(what);
  // eslint-disable-next-line no-console
  console.error('[pacioli]', error);
  const refuse = Symbol.for('pacioli.test.refuseUnqueuedWrites');
  if ((globalThis as Record<symbol, unknown>)[refuse]) throw error;
}

/**
 * Issue 360: runs `fn` in one place of the queue, together with everything
 * that it queues itself, in that order. A route's handler queues its own
 * writes; run again as part of a larger act, nothing else may come between.
 */
export function inOneTurn<T>(fn: () => Promise<T>): Promise<T> {
  return serialized(async () => {
    const place = held.getStore()!;
    place.last = Promise.resolve();
    try {
      return await fn();
    } finally {
      // What is queued while the last one ends is within it too.
      for (let last = null; last !== place.last; ) await (last = place.last);
      place.last = null;
    }
  });
}

export function serialized<T>(work: () => Promise<T>): Promise<T> {
  assertCompanyKnown('A queued write');
  return queued(work);
}

async function queued<T>(work: () => Promise<T>): Promise<T> {
  const company = currentCompanyId();
  const fn = async () => {
    const place: Place = {
      company,
      open: true,
      within: held.getStore(),
      last: null,
    };
    try {
      return await held.run(place, work);
    } finally {
      place.open = false;
    }
  };
  const mine = placeHeld((c) => c === company);
  if (mine?.last) {
    const next = mine.last.then(fn, fn);
    mine.last = next.catch(() => undefined);
    return await next;
  }
  if (mine) {
    // Behind itself it would wait for ever, and all that comes after it.
    againstTheQueue(`A place in ${company}'s write queue inside another one`);
    return await fn();
  }
  // Only main's requests act in other companies (the owner's list of them):
  // the other way round at the same time, both would wait for ever.
  const other = placeHeld((c) => c !== MAIN_COMPANY);
  if (other)
    againstTheQueue(
      `${other.company} has its write queue and waits for ${company}'s`
    );
  const run = (queues.get(company) ?? Promise.resolve()).then(fn, fn);
  queues.set(
    company,
    run.catch(() => undefined)
  );
  return await run;
}

const stores = new WeakMap<Fyo, AgentCallStore>();
function contextFor(fyo: Fyo): ToolContext {
  let store = stores.get(fyo);
  if (!store) {
    store = new AgentCallStore(fyo);
    stores.set(fyo, store);
  }
  return { fyo, store };
}

/**
 * Issue 239 round 4: an engine call a view makes past a tool's own caps
 * (explain_change's every driver, for the drivers page's CSV), run as a
 * read tool runs: in the company's queue, its errors the tools' own.
 */
export function runRead<T>(
  fyo: Fyo,
  f: (ctx: ToolContext) => Promise<T>
): Promise<T> {
  const ctx = contextFor(fyo);
  return serialized(async () => {
    try {
      return await f(ctx);
    } catch (err) {
      throw toAgentToolError(err);
    }
  });
}

export async function invokeAgentTool(
  fyo: Fyo,
  toolName: string,
  rawInput: unknown
): Promise<InvokeResult> {
  const tool = AGENT_TOOLS[toolName];
  if (!tool && RETIRED_TOOLS[toolName]) {
    throw new AgentToolError('TOOL_NOT_FOUND', RETIRED_TOOLS[toolName], {
      retired: true,
      available: Object.keys(AGENT_TOOLS),
    });
  }
  if (
    !tool &&
    Object.prototype.hasOwnProperty.call(OWNER_ONLY_ACTIONS, toolName)
  ) {
    throw new AgentToolError('FORBIDDEN', OWNER_ONLY_ACTIONS[toolName], {
      reason: 'OWNER_ONLY',
    });
  }
  if (!tool) {
    throw new AgentToolError('TOOL_NOT_FOUND', `Unknown tool "${toolName}"`, {
      available: Object.keys(AGENT_TOOLS),
    });
  }

  return invokeKnownTool(fyo, tool, rawInput);
}

/** Test seam: the R2 and R3 what-if tools are implemented but absent from the agent manifest. */
export function invokeWhatIfForTest(
  fyo: Fyo,
  toolName: string,
  rawInput: unknown
): Promise<InvokeResult> {
  const tool = [...WHATIF_SESSION_TOOLS, ...WHATIF_PLAN_TOOLS].find(
    (candidate) => candidate.name === toolName
  );
  if (!tool) throw new Error(`no hidden what-if tool ${toolName}`);
  return invokeKnownTool(fyo, tool, rawInput);
}

function invokeKnownTool(
  fyo: Fyo,
  tool: AgentTool,
  rawInput: unknown
): Promise<InvokeResult> {
  const issues: FieldIssue[] = [];
  const input = tool.input.parse(rawInput ?? {}, '', issues) as
    | Record<string, unknown>
    | undefined;
  if (!input || issues.length) {
    throw validationError(issues);
  }

  return serialized(async () => {
    if (tool.scope === 'whatif') {
      const copyId = input.copyId;
      if (typeof copyId !== 'string')
        throw new AgentToolError(
          'VALIDATION_ERROR',
          'A what-if call needs a copyId.',
          {
            field: 'copyId',
          }
        );
      return withWhatIfFyo(
        fyo,
        currentCompanyId(),
        copyId,
        async (copy) => invokeParsed(copy.fyo, tool, input),
        // Issue 234 round 3: a held copy takes no write (WHATIF_HELD).
        { write: tool.kind === 'write' }
      );
    }
    // Issue 376: nothing is written in a copy that is read only.
    if (tool.kind === 'write') refuseReadOnlyCopy(await companyCopy(fyo));
    // Issue 378: what the call reads is kept for the rest of it while
    // nothing is written (models/requestReads.ts).
    return inOneRequest(fyo, () => invokeParsed(fyo, tool, input));
  });
}

/** The call log, replay and resume all belong to the Fyo being acted on. */
async function invokeParsed(
  fyo: Fyo,
  tool: AgentTool,
  input: Record<string, unknown>
): Promise<InvokeResult> {
  const ctx = contextFor(fyo);
  if (tool.kind === 'read') {
    try {
      return { tool: tool.name, result: await tool.run(ctx, input) };
    } catch (err) {
      throw toAgentToolError(err);
    }
  }

  const key = input.idempotencyKey as string;
  // #31 (core-dev-2's note 2): a tool with secret inputs needs the
  // company's redaction key; it is made and committed here, in a step of
  // its own, before the call is recorded or runs.
  // The gate is the tool, not this input: a call without the secret
  // still makes the key, which is needed sooner or later (agent-dev's
  // r74 note 2).
  const redactionKey = tool.secretInputs?.length
    ? await ensureRedactionKey(fyo)
    : undefined;
  const begun = await ctx.store.begin({
    key,
    tool: tool.name,
    agentId: input.agentId as string,
    reason: input.reason as string,
    // #31: a tool's secretInputs are masked in the stored request and
    // keyed-hashed in requestHash (agent-tools/secretInputs.ts).
    requestHash: hashRequest(
      tool.name,
      await hashedInput(fyo, tool, input, redactionKey)
    ),
    request: loggedRequest(
      tool,
      tool.logRequest ? tool.logRequest(input) : input
    ),
  });

  if (begun.kind === 'replay') {
    const { referenceType: schemaName, referenceName: name } = begun.record;
    let result = begun.record.response;
    if (tool.replay)
      try {
        const reference = schemaName && name ? { schemaName, name } : null;
        result = await tool.replay(ctx, input, reference);
      } catch (err) {
        // The call itself stays done.
        throw toAgentToolError(err);
      }
    return {
      tool: tool.name,
      result,
      idempotency: {
        key,
        replayed: true,
        resumed: false,
        completedAt: begun.record.completedAt,
      },
    };
  }

  try {
    const outcome = await tool.run(ctx, input, begun.handle);
    const { result, reference } = outcome;
    const kept = tool.logResponse ? tool.logResponse(result) : result;
    await ctx.store.complete(key, kept, reference);
    return {
      tool: tool.name,
      result: outcome.result,
      idempotency: { key, replayed: false, resumed: begun.resumed },
    };
  } catch (err) {
    const agentError = toAgentToolError(err);
    try {
      await ctx.store.fail(key, agentError);
    } catch {
      // keep the original error; the row stays pending and is resumable
    }
    throw agentError;
  }
}
