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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run(ctx: ToolContext, input: any, call: CallHandle): Promise<WriteOutcome>;
}

export type AgentTool = ReadTool | WriteTool;
