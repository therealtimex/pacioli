import { Fyo } from 'fyo';
import { ObjectSpec } from './spec';
import { AgentCallStore, CallHandle } from './store';

export interface ToolContext {
  fyo: Fyo;
  store: AgentCallStore;
}

export interface WriteOutcome<R = unknown> {
  result: R;
  /** Main document this write created or acted on (recorded on the call). */
  reference?: { schemaName: string; name: string } | null;
}

interface BaseTool {
  name: string;
  description: string;
  /** Issue 234: run against the named copy and keep its call log there. */
  scope?: 'whatif';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  input: ObjectSpec<any>;
}

export interface ReadTool extends BaseTool {
  kind: 'read';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run(ctx: ToolContext, input: any): Promise<unknown>;
}

export interface WriteTool extends BaseTool {
  kind: 'write';
  /**
   * Issue 308: a long read for this write. It runs before the write has its
   * turn of the company's queue and takes its own turns (`serialized`), so that
   * others get theirs in between. What it gives can be old by then: `run` gets
   * it as `before`, and asks again what it relies on. It never writes: a repeated
   * call reads again before the log answers it. Not for a what-if tool.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readFirst?(ctx: ToolContext, input: any): Promise<unknown>;
  run(
    ctx: ToolContext,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    input: any,
    call: CallHandle,
    before?: unknown
  ): Promise<WriteOutcome>;
  /**
   * What the tool-call log keeps of the request, when not all of it
   * (import_payroll_run, #39: a payroll sheet is kept as its hash, so
   * nothing in it reaches the log). The request hash, which an idempotent
   * replay compares, is still taken over the whole input.
   */
  logRequest?(input: Record<string, unknown>): Record<string, unknown>;
  /**
   * Input fields that are secrets (#31, lead r28: a 1099 payee's TIN). The
   * tool-call log keeps each masked to its last four, and the request hash
   * takes it as an HMAC keyed by the company's redaction key, so neither
   * reveals it (agent-tools/secretInputs.ts). The tool's own result and
   * errors must not return it either.
   */
  secretInputs?: string[];
}

export type AgentTool = ReadTool | WriteTool;
