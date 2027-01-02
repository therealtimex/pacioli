import { Fyo } from 'fyo';
import type { FieldIssue } from './errors';
import { ObjectSpec } from './spec';
import { AgentCallStore, CallHandle } from './store';

export interface ToolContext {
  fyo: Fyo;
  store: AgentCallStore;
  /**
   * An import or a recurring document (issue 407): a line without tax wasn't
   * said for this sale, so an item's usual tax isn't left out for it.
   */
  taxesUnsaid?: true;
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

/**
 * Issue 310: a call whose answer the log may not keep whole, as it has
 * somebody's address in it. Both or neither: with less in the log, a call
 * repeated with its key can't be answered from there.
 */
type KeptAnswer =
  | { logResponse?: undefined; replay?: undefined }
  | {
      /** What the log keeps of the result. Refusals mustn't hold more. */
      logResponse(result: unknown): unknown;
      /** Answers a completed call again, from the books and as of now. */
      replay(
        ctx: ToolContext,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        input: any,
        reference: { schemaName: string; name: string } | null
      ): Promise<unknown>;
    };

export type WriteTool = WriteToolBase & KeptAnswer;

interface WriteToolBase extends BaseTool {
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
  /**
   * Issue 471: what has to be asked about the input before the call is
   * recorded, so that the same key can be used with the answer. A call that is
   * done already is answered again. It never writes.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  askFirst?(ctx: ToolContext, input: any): Promise<FieldIssue[]>;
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
  /**
   * Input fields of which the log keeps only the length (#310: what somebody
   * wrote, which the owner can remove). By name, so also beside secretInputs.
   */
  notLogged?: string[];
}

export type AgentTool = ReadTool | WriteTool;
