/**
 * Issue 234 round 2: operate on a marked copy. These tools stay out of
 * AGENT_TOOLS until the lead releases VN-Q15; invokeAgentTool and the agent
 * HTTP route therefore cannot reach them yet.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { withWhatIfCall, WHATIF_TRACE_KIND } from 'models/whatif/trace';
import {
  FieldIssue,
  fieldError,
  toAgentToolError,
  validationError,
} from '../errors';
import { AgentCallStore, hashRequest } from '../store';
import { JOURNAL_ENTRY, loadDoc, serializeJournalEntry } from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import type { ReadTool, ToolContext, WriteTool } from '../types';
import { readMarker } from '../whatif/builder';
import { touchCopy } from '../whatif/session';
import { getBudgetVarianceTool } from './budgets';
import {
  getCashFlowStatementTool,
  getChangesInEquityTool,
} from './cashFlowEquity';
import {
  getCashBridgeTool,
  getCashForecastTool,
  getFinanceKpisTool,
} from './finance';
import { createDraftJournalEntryTool, journalDraftInput } from './journal';
import {
  getBalanceSheetTool,
  getGeneralLedgerTool,
  getProfitAndLossTool,
} from './statements';
import { getTrialBalance } from './trialBalance';

const copyId = s.string({
  min: 1,
  max: 40,
  description: 'The id from list_whatif.',
});

function markerOf(fyo: Fyo) {
  const file = fyo.db.dbPath;
  const marker = file ? readMarker(file) : null;
  if (!file || !marker)
    throw fieldError(
      'copyId',
      'This file is not a marked what-if copy.',
      'CONFLICT',
      {
        reason: 'WHATIF_MARKER_MISSING',
      }
    );
  return { file, marker };
}

function envelope(fyo: Fyo) {
  const { marker } = markerOf(fyo);
  return {
    copyId: marker.copyId,
    name: marker.name,
    basedOn: {
      company: marker.companyId,
      asOf: marker.asOf,
      sourceSha256: marker.sourceSha256,
    },
    simulated: true,
  };
}

async function ensureSeries(fyo: Fyo, id: string) {
  const prefix = `WHATIF-${id}-`;
  if (!(await fyo.db.exists(ModelNameEnum.NumberSeries, prefix))) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.NumberSeries, {
        name: prefix,
        referenceType: JOURNAL_ENTRY,
        start: 1,
        current: 0,
        padZeros: 4,
      })
      .sync();
  }
  return prefix;
}

const postInput = s.object({
  ...journalDraftInput.shape,
  copyId,
});

export const postWhatIfEntryTool: WriteTool = {
  name: 'post_whatif_entry',
  kind: 'write',
  scope: 'whatif',
  description:
    'Post one simulated journal entry in a what-if copy. It never posts in the company books. The copy’s own gate writes a trace with the entry. No approval is needed for a simulation.',
  input: postInput,
  async run(ctx, input: InferShape<typeof postInput.shape>, call) {
    const { fyo } = ctx;
    const { file } = markerOf(fyo);
    const result = await withDbTransaction(fyo, () =>
      withWhatIfCall(
        fyo,
        {
          action: 'post',
          input: input as Record<string, unknown>,
          callKey: call.key,
          agentId: input.agentId,
          reason: input.reason,
        },
        async () => {
          const prefix = await ensureSeries(fyo, input.copyId);
          const drafted = await createDraftJournalEntryTool.run(
            ctx,
            { ...input, numberSeries: prefix },
            call
          );
          const name = drafted.reference?.name;
          if (!name)
            throw new Error('the draft tool returned no journal entry');
          const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'name');
          await doc.submit();
          const [trace] = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
            fields: ['name'],
            filters: { kind: WHATIF_TRACE_KIND, referenceName: name },
          })) as { name: string }[];
          if (!trace) throw new Error('the copy gate left no posting trace');
          return {
            entry: await serializeJournalEntry(fyo, doc),
            trace: trace.name,
            whatIf: envelope(fyo),
          };
        }
      )
    );
    touchCopy(file);
    return {
      result,
      reference: {
        schemaName: JOURNAL_ENTRY,
        name: (result.entry as { name: string }).name,
      },
    };
  },
};

const cancelInput = s.object({
  ...writeFields,
  copyId,
  name: s.string({
    min: 1,
    max: 200,
    description: 'The simulated journal entry to cancel.',
  }),
});

export const cancelWhatIfEntryTool: WriteTool = {
  name: 'cancel_whatif_entry',
  kind: 'write',
  scope: 'whatif',
  description:
    'Cancel a journal entry posted in this copy. An entry copied from the books is refused (WHATIF_ACTUALS).',
  input: cancelInput,
  async run(ctx, input: InferShape<typeof cancelInput.shape>, call) {
    const { fyo } = ctx;
    const { file } = markerOf(fyo);
    const result = await withDbTransaction(fyo, () =>
      withWhatIfCall(
        fyo,
        {
          action: 'cancel',
          input: input as Record<string, unknown>,
          callKey: call.key,
          agentId: input.agentId,
          reason: input.reason,
        },
        async () => {
          const traces = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
            fields: ['after'],
            filters: {
              kind: WHATIF_TRACE_KIND,
              referenceType: JOURNAL_ENTRY,
              referenceName: input.name,
            },
          })) as { after: string }[];
          if (
            !traces.some(
              (row) =>
                (JSON.parse(row.after) as { action?: string }).action === 'post'
            )
          )
            throw fieldError(
              'name',
              'This entry is the company’s own, read from the books; a what-if copy only cancels what it posted (WHATIF_ACTUALS).',
              'CONFLICT',
              { reason: 'WHATIF_ACTUALS' }
            );
          const doc = await loadDoc(fyo, JOURNAL_ENTRY, input.name, 'name');
          await doc.cancel();
          return {
            entry: await serializeJournalEntry(fyo, doc),
            whatIf: envelope(fyo),
          };
        }
      )
    );
    touchCopy(file);
    return {
      result,
      reference: { schemaName: JOURNAL_ENTRY, name: input.name },
    };
  },
};

const reads = [
  getProfitAndLossTool,
  getBalanceSheetTool,
  getGeneralLedgerTool,
  getTrialBalance,
  getCashFlowStatementTool,
  getChangesInEquityTool,
  getFinanceKpisTool,
  getCashForecastTool,
  getCashBridgeTool,
  getBudgetVarianceTool,
] as const;

export const WHATIF_READ_NAMES = reads.map((tool) => tool.name);
const readByName = new Map<string, ReadTool>(
  reads.map((tool) => [tool.name, tool])
);
const readInput = s.object({
  copyId,
  tool: s.enum(
    WHATIF_READ_NAMES as [string, ...string[]],
    'A supported read tool.'
  ),
  input: s.jsonObject(
    'The chosen read tool’s input. It is validated by that tool.'
  ),
});

export const readWhatIfTool: ReadTool = {
  name: 'read_whatif',
  kind: 'read',
  scope: 'whatif',
  description:
    'Read a report from a what-if copy. The answer names the copy, its books snapshot and simulated status. Only the fixed read list is accepted.',
  input: readInput,
  async run(ctx: ToolContext, input: InferShape<typeof readInput.shape>) {
    const { file } = markerOf(ctx.fyo);
    const tool = readByName.get(input.tool);
    if (!tool)
      throw fieldError(
        'tool',
        `Choose one of ${WHATIF_READ_NAMES.join(', ')}.`,
        'VALIDATION_ERROR'
      );
    const issues: FieldIssue[] = [];
    const parsed = tool.input.parse(input.input, 'input', issues);
    if (issues.length || !parsed) throw validationError(issues);
    if (
      tool.name === 'get_general_ledger' &&
      (parsed as { format?: string }).format === 'csv'
    )
      throw fieldError(
        'input.format',
        'CSV is not available for a simulated ledger; read the marked JSON lines.',
        'VALIDATION_ERROR'
      );
    const result = await tool.run(ctx, parsed);
    const whatIf = envelope(ctx.fyo);
    if (
      tool.name === 'get_general_ledger' &&
      result &&
      typeof result === 'object'
    ) {
      const answer = result as {
        lines?: { referenceType: string; referenceName: string }[];
      };
      if (answer.lines) {
        const traces = (await ctx.fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
          fields: ['referenceName'],
          filters: { kind: WHATIF_TRACE_KIND, referenceType: JOURNAL_ENTRY },
        })) as { referenceName: string }[];
        const names = new Set(traces.map((row) => row.referenceName));
        answer.lines = answer.lines.map((line) => ({
          ...line,
          simulated:
            line.referenceType === JOURNAL_ENTRY &&
            names.has(line.referenceName),
        }));
      }
    }
    touchCopy(file);
    return { whatIf, result };
  },
};

/** Prepared for activation; intentionally absent from the agent registry. */
export const WHATIF_SESSION_TOOLS = [
  postWhatIfEntryTool,
  cancelWhatIfEntryTool,
  readWhatIfTool,
] as const;

/** Refresh replays a saved call on the already-open new copy. */
export async function replayWhatIfCall(
  fyo: Fyo,
  name: 'post_whatif_entry' | 'cancel_whatif_entry',
  rawInput: Record<string, unknown>
): Promise<unknown> {
  const tool =
    name === 'post_whatif_entry' ? postWhatIfEntryTool : cancelWhatIfEntryTool;
  if (tool.kind !== 'write') throw new Error('replay needs a write tool');
  const issues: FieldIssue[] = [];
  const input = tool.input.parse(rawInput, '', issues) as
    | Record<string, unknown>
    | undefined;
  if (!input || issues.length) throw validationError(issues);
  const store = new AgentCallStore(fyo);
  const key = input.idempotencyKey as string;
  const begun = await store.begin({
    key,
    tool: name,
    agentId: input.agentId as string,
    reason: input.reason as string,
    requestHash: hashRequest(name, input),
    request: input,
  });
  if (begun.kind === 'replay') return begun.record.response;
  try {
    const outcome = await tool.run({ fyo, store }, input, begun.handle);
    await store.complete(key, outcome.result, outcome.reference);
    return outcome.result;
  } catch (e) {
    await store.fail(key, toAgentToolError(e)).catch(() => undefined);
    throw e;
  }
}
