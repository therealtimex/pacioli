import { Fyo } from 'fyo';
import { inOneRequest } from 'models/requestReads';
import { companyCopy, refuseReadOnlyCopy } from './companyCopy';
import { currentCompanyId } from './companyContext';
import {
  AgentToolError,
  FieldIssue,
  toAgentToolError,
  validationError,
} from './errors';
import { AGENT_TOOLS, OWNER_ONLY_ACTIONS, RETIRED_TOOLS } from './registry';
import { ensureRedactionKey, hashedInput, loggedRequest } from './secretInputs';
import { AgentCallStore, hashRequest } from './store';
import { typedAmountIssues } from './typedAmounts';
import { AgentTool, ToolContext } from './types';
import { serialized } from './writeQueue';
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

export * from './writeQueue';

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

/**
 * `isRead`: a page sends numbers that it has read, and asked about, itself
 * (issue 471). What comes from an agent is checked here.
 */
export async function invokeAgentTool(
  fyo: Fyo,
  toolName: string,
  rawInput: unknown,
  { isRead = false }: { isRead?: boolean } = {}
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

  if (!isRead) await refuseGroups(fyo, tool, rawInput);
  return invokeKnownTool(fyo, tool, rawInput);
}

/**
 * Issue 471: "500.000" as a text isn't guessed. Before the call is recorded, so
 * the same key can be used with the right amount. A call that is done already
 * (before this version) is answered again, never made a second time.
 */
async function refuseGroups(fyo: Fyo, tool: AgentTool, rawInput: unknown) {
  const issues = typedAmountIssues(fyo, tool.input, rawInput);
  if (!issues.length) return;
  const key = (rawInput as { idempotencyKey?: unknown }).idempotencyKey;
  if (tool.kind === 'write' && typeof key === 'string') {
    // In the queue, so not in the middle of another call.
    const done = await serialized(() => contextFor(fyo).store.get(key));
    if (done?.status === 'completed') return;
  }
  throw validationError(issues);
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

async function invokeKnownTool(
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
  // It would read the books, and the tool then writes in the copy.
  if (tool.scope === 'whatif' && tool.kind === 'write' && tool.readFirst)
    throw new Error(`${tool.name}: a what-if tool can't have readFirst`);
  const before =
    tool.kind === 'write' && tool.readFirst
      ? await tool.readFirst(contextFor(fyo), input)
      : undefined;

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
    return inOneRequest(fyo, () => invokeParsed(fyo, tool, input, before));
  });
}

/** The call log, replay and resume all belong to the Fyo being acted on. */
async function invokeParsed(
  fyo: Fyo,
  tool: AgentTool,
  input: Record<string, unknown>,
  before?: unknown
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
  // A call that is done is answered from its record, whatever was changed since.
  if (tool.askFirst && (await ctx.store.get(key))?.status !== 'completed') {
    let issues: FieldIssue[];
    try {
      issues = await tool.askFirst(ctx, input);
    } catch (err) {
      throw toAgentToolError(err);
    }
    if (issues.length) throw validationError(issues);
  }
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
    const outcome = await tool.run(ctx, input, begun.handle, before);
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
