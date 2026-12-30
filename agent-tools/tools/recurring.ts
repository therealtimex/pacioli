/**
 * #41 recurring documents: the tools (see agent-tools/recurring/recurring.ts
 * and README "Recurring documents").
 */
import { companyTodaySync } from 'models/companyTimeZone';
import { parseCalendarDate } from 'utils/dates';
import { FILE_BUSY } from 'utils/sqlError';
import { withDbTransaction } from 'models/dbTransaction';
import { recordConfigAudit } from '../auditLog';
import {
  AgentToolError,
  FieldIssue,
  toAgentToolError,
  validationError,
} from '../errors';
import {
  bodyFromDocument,
  checkBody,
  DOCUMENT_TYPES,
  draftPeriod,
  duePeriods,
  isFilesTrouble,
  isScheduled,
  lastRuns,
  bodyAmounts,
  listTemplates,
  loadTemplate,
  lockDateOf,
  MAX_PER_CALL,
  PeriodOutcome,
  periodsLeftOut,
  RECURRING_TEMPLATE,
  RecurringType,
  staysDue,
  Template,
  templateView,
} from '../recurring/recurring';
import { nextAfter, Schedule } from '../recurring/schedule';
import { InferShape, s, Spec, TypedAmount, writeFields } from '../spec';
import { ReadTool, ToolContext, WriteTool } from '../types';

/** Issue 224: today in the company's zone, not the server's. */
const today = (ctx: ToolContext) => companyTodaySync(ctx.fyo);
/** A template name as an idempotency key part (letters, digits, . _ : - /). */
const keyPart = (name: string) => name.replace(/[^A-Za-z0-9._:/-]+/g, '-');

/** A JSON object, parsed later by the document type's own draft tool. */
class BodySpec implements Spec<Record<string, unknown>> {
  readonly optional = false;
  parse(value: unknown, path: string, issues: FieldIssue[]) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      issues.push({ field: path, message: 'must be an object' });
      return undefined;
    }
    return value as Record<string, unknown>;
  }
  amounts(value: unknown, path: string, out: TypedAmount[]) {
    bodyAmounts(value, path, out);
  }
  schema() {
    return {
      type: 'object',
      description:
        "The document as its draft tool takes it, without date and the call fields: create_draft_sales_invoice / create_draft_purchase_invoice (party, items, …) or create_draft_journal_entry (lines, …). Checked by that tool's own rules.",
    };
  }
}

const scheduleFields = {
  frequency: s.enum(
    ['weekly', 'monthly', 'quarterly', 'yearly'] as const,
    'How often.'
  ),
  interval: s.optional(
    s.int({
      min: 1,
      max: 52,
      description: 'Every n weeks / months / quarters / years. Default 1.',
    })
  ),
  dayOfMonth: s.optional(
    s.int({
      min: -1,
      max: 31,
      description:
        "Monthly, quarterly, yearly: the day, 1 to 31 (clamped to a shorter month's last day: 31 → 30 Apr, 28/29 Feb, back to 31 in March), or -1 for the last day. Default: the start date's day.",
    })
  ),
  startDate: s.date('The first scheduled date (or the schedule starts here).'),
  endDate: s.optional(s.date('No period after this date (inclusive).')),
  count: s.optional(
    s.int({ min: 1, max: 1000, description: 'At most this many periods.' })
  ),
};

const createInput = s.object({
  ...writeFields,
  name: s.string({
    max: 140,
    description: 'The template\'s name, e.g. "Office rent".',
  }),
  documentType: s.enum(DOCUMENT_TYPES, 'What it drafts.'),
  body: s.optional(new BodySpec()),
  fromDocument: s.optional(
    s.object({
      name: s.string({
        max: 200,
        description: 'A document of documentType to copy (posted or draft).',
      }),
    })
  ),
  ...scheduleFields,
});

function scheduleOf(input: {
  frequency: Schedule['frequency'];
  interval?: number;
  dayOfMonth?: number;
  startDate: string;
  endDate?: string;
  count?: number;
}): Schedule {
  return {
    frequency: input.frequency,
    interval: input.interval ?? 1,
    dayOfMonth: input.dayOfMonth ?? null,
    startDate: input.startDate,
    endDate: input.endDate ?? null,
    count: input.count ?? null,
  };
}

function scheduleIssues(s: Schedule): FieldIssue[] {
  const issues: FieldIssue[] = [];
  if (s.frequency === 'weekly' && s.dayOfMonth !== null)
    issues.push({ field: 'dayOfMonth', message: 'not for a weekly schedule' });
  if (s.dayOfMonth === 0)
    issues.push({ field: 'dayOfMonth', message: 'must be 1 to 31, or -1' });
  if (s.endDate && s.endDate < s.startDate)
    issues.push({ field: 'endDate', message: 'is before startDate' });
  if (!nextAfter(s, null))
    issues.push({ field: 'startDate', message: 'the schedule has no period' });
  return issues;
}

/**
 * lead r66 (verifier-2 r63 note 2): what a template's change records hold,
 * before and after: its body, schedule and whether it's disabled.
 */
function auditSnapshot(t: {
  documentType: string;
  body: unknown;
  frequency: string;
  interval: number;
  dayOfMonth: number | null;
  startDate: string;
  endDate: string | null;
  count: number | null;
  disabled: boolean;
}) {
  return {
    documentType: t.documentType,
    body: t.body,
    schedule: {
      frequency: t.frequency,
      interval: t.interval,
      dayOfMonth: t.dayOfMonth,
      startDate: t.startDate,
      endDate: t.endDate,
      count: t.count,
    },
    disabled: t.disabled,
  };
}

/** JSON with object keys sorted, to compare two snapshots. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0
          )
        )
      : v
  );
}

/** One RecurringTemplateChanged record, in the caller's transaction. */
function auditTemplate(
  ctx: ToolContext,
  tool: string,
  name: string,
  input: { agentId: string; reason: string },
  key: string,
  before: unknown,
  after: unknown
) {
  return recordConfigAudit(ctx.fyo, {
    tool,
    kind: 'RecurringTemplateChanged',
    key,
    agentId: input.agentId,
    reason: input.reason,
    targetType: RECURRING_TEMPLATE,
    targetName: name,
    before,
    after,
  });
}

async function viewOf(ctx: ToolContext, name: string, withRuns = true) {
  const t = (await loadTemplate(ctx.fyo, name))!;
  return templateView(ctx.fyo, t, today(ctx), withRuns);
}

async function mustLoad(
  ctx: ToolContext,
  name: string,
  field = 'name'
): Promise<Template> {
  const t = await loadTemplate(ctx.fyo, name);
  if (!t)
    throw new AgentToolError(
      'NOT_FOUND',
      `Recurring template "${name}" does not exist`,
      {
        field,
      }
    );
  return t;
}

export const createRecurringTemplateTool: WriteTool = {
  name: 'create_recurring_template',
  kind: 'write',
  description:
    "#41: a recurring template: what to draft (documentType SalesInvoice, PurchaseInvoice or JournalEntry; `body` as that draft tool takes it, without date, or `fromDocument` to copy one), and when (weekly; monthly, quarterly or yearly on dayOfMonth, clamped to month end, -1 for the last day; from startDate, to endDate or for count periods). The body is checked by the draft tool's own rules on save (a draft made and rolled back) and again on every draft. Refused: a foreign-currency document (\"recurring documents in a foreign currency aren't supported yet; each needs the day's exchange rate\"), coupons, loyalty redemption, a journal line settling a named invoice; and fromDocument when one of its lines posts to an account other than its item's (LINE_ACCOUNT_NOT_COPIED: ask the Human which account is meant, then give `body` with an item that posts there), except a fixed asset account, which is copied (issue 381). Nothing is drafted here: draft_due_recurring drafts what is due.",
  input: createInput,
  async run(ctx, input: InferShape<typeof createInput.shape>, call) {
    const { fyo } = ctx;
    const type = input.documentType;
    const schedule = scheduleOf(input);
    const issues = scheduleIssues(schedule);
    if (!input.body === !input.fromDocument)
      issues.push({
        field: 'body',
        message: 'give body or fromDocument (one of them)',
      });
    if (issues.length) throw validationError(issues);
    if (await fyo.db.exists(RECURRING_TEMPLATE, input.name))
      throw new AgentToolError(
        'CONFLICT',
        `Recurring template "${input.name}" exists; change it with update_recurring_template`,
        { field: 'name' }
      );
    const body =
      input.body ??
      (await bodyFromDocument(fyo, type, input.fromDocument!.name));
    await checkBody(ctx, type, body, nextAfter(schedule, null)!, {
      agentId: input.agentId,
      reason: input.reason,
      key: `${call.key}:check`,
    });
    const doc = fyo.doc.getNewDoc(RECURRING_TEMPLATE, {
      name: input.name,
      documentType: type,
      body: JSON.stringify(body),
      frequency: schedule.frequency,
      interval: schedule.interval,
      dayOfMonth: schedule.dayOfMonth,
      startDate: parseCalendarDate(schedule.startDate),
      endDate: schedule.endDate ? parseCalendarDate(schedule.endDate) : null,
      count: schedule.count,
      disabled: false,
      agentId: input.agentId,
    });
    await withDbTransaction(fyo, async () => {
      await doc.sync();
      await auditTemplate(
        ctx,
        'create_recurring_template',
        input.name,
        input,
        call.key,
        null,
        auditSnapshot({
          documentType: type,
          body,
          ...schedule,
          dayOfMonth: schedule.dayOfMonth ?? null,
          endDate: schedule.endDate ?? null,
          count: schedule.count ?? null,
          disabled: false,
        })
      );
    });
    return {
      result: { template: await viewOf(ctx, input.name) },
      reference: { schemaName: RECURRING_TEMPLATE, name: input.name },
    };
  },
};

const updateInput = s.object({
  ...writeFields,
  name: s.string({ max: 140 }),
  body: s.optional(new BodySpec()),
  endDate: s.optional(
    s.nullable(s.date(), 'A new end date, or null for none.')
  ),
  count: s.optional(
    s.nullable(s.int({ min: 1, max: 1000 }), 'A new count, or null for none.')
  ),
});

export const updateRecurringTemplateTool: WriteTool = {
  name: 'update_recurring_template',
  kind: 'write',
  description:
    "#41: change a template's body, endDate or count, for the periods not drafted yet (runs made stay). With an earlier endDate or a lower count, Home tells the Human that you ended it earlier, with your `reason`, and still lists its periods that nobody billed or booked. The body is checked again as on create. The schedule itself (frequency, interval, day, start) is not changed: disable this template and create another.",
  input: updateInput,
  async run(ctx, input: InferShape<typeof updateInput.shape>, call) {
    const { fyo } = ctx;
    const t = await mustLoad(ctx, input.name);
    const next: Schedule = {
      ...t,
      endDate: input.endDate === undefined ? t.endDate : input.endDate,
      count: input.count === undefined ? t.count : input.count,
    };
    const issues = scheduleIssues(next);
    if (issues.length) throw validationError(issues);
    const body = input.body ?? t.body;
    if (input.body) {
      const at =
        nextAfter(next, [...lastRuns(t).keys()].sort().at(-1) ?? null) ??
        t.startDate;
      await checkBody(ctx, t.documentType, body, at, {
        agentId: input.agentId,
        reason: input.reason,
        key: `${input.idempotencyKey}:check`,
      });
    }
    const doc = await fyo.doc.getDoc(RECURRING_TEMPLATE, input.name, {
      skipDocumentCache: true,
    });
    const before = auditSnapshot(t);
    const after = auditSnapshot({
      ...t,
      body,
      endDate: next.endDate ?? null,
      count: next.count ?? null,
    });
    // lead r70 (verifier-2 r75 note 1): an update that changes nothing
    // writes no record (and no save), as a no-op disable and update_item.
    if (stableJson(before) !== stableJson(after))
      await withDbTransaction(fyo, async () => {
        await doc.setAndSync({
          body: JSON.stringify(body),
          endDate: next.endDate ? parseCalendarDate(next.endDate) : null,
          count: next.count,
        });
        await auditTemplate(
          ctx,
          'update_recurring_template',
          input.name,
          input,
          call.key,
          before,
          after
        );
      });
    return {
      result: { template: await viewOf(ctx, input.name) },
      reference: { schemaName: RECURRING_TEMPLATE, name: input.name },
    };
  },
};

const disableInput = s.object({
  ...writeFields,
  name: s.string({ max: 140 }),
  disabled: s.boolean('true: draft nothing from it; false: draft again.'),
});

export const setRecurringTemplateDisabledTool: WriteTool = {
  name: 'set_recurring_template_disabled',
  kind: 'write',
  description:
    '#41: stop (or resume) drafting from a template. Its runs stay. Home tells the Human that you stopped it, with your `reason`, and still lists its periods that nobody billed or booked. Resumed, the periods missed while disabled are due (draft_due_recurring drafts them, capped per call).',
  input: disableInput,
  async run(ctx, input: InferShape<typeof disableInput.shape>, call) {
    const t = await mustLoad(ctx, input.name);
    const doc = await ctx.fyo.doc.getDoc(RECURRING_TEMPLATE, input.name, {
      skipDocumentCache: true,
    });
    if (t.disabled !== input.disabled)
      await withDbTransaction(ctx.fyo, async () => {
        await doc.setAndSync({ disabled: input.disabled });
        await auditTemplate(
          ctx,
          'set_recurring_template_disabled',
          input.name,
          input,
          call.key,
          auditSnapshot(t),
          auditSnapshot({ ...t, disabled: input.disabled })
        );
      });
    return {
      result: { template: await viewOf(ctx, input.name, false) },
      reference: { schemaName: RECURRING_TEMPLATE, name: input.name },
    };
  },
};

const dueInput = s.object({
  ...writeFields,
  asOf: s.date('Draft the periods scheduled on or before this date.'),
  templates: s.optional(
    s.array(s.string({ max: 140 }), {
      min: 1,
      max: 200,
      description: 'Only these templates.',
    })
  ),
});

export const draftDueRecurringTool: WriteTool = {
  name: 'draft_due_recurring',
  kind: 'write',
  description: `#41: draft every recurring document due as at asOf: for each enabled template, each scheduled date on or before asOf with no run yet, through the document type's own draft tool, dated on that date (oldest first, at most ${MAX_PER_CALL} per template per call: \`more\` gives the next date). Each period is drafted at most once: a period with a run (drafted, or skipped) is never drafted again here, even if its draft is discarded or its document cancelled (redraft_recurring_period redoes one), nor is one that a person answered as not needed or entered another way (\`answeredByPerson\`). A period the draft tool refuses (a disabled or group account, a disabled item, an unknown party: its code), or in a closed period (PERIOD_LOCKED), is skipped and recorded: tell the Human each one in \`skipped\` with its reason. Issue 308: Home lists every period that nobody billed or booked, at once if it was skipped or its draft discarded, else after three days, and only the Human can say there that one isn't needed or was entered another way. \`failed\` names a period where the database failed: nothing is recorded, it stays due, and its template's later periods wait; the other templates went on, unless \`stopped\` is ${FILE_BUSY} (another program is using the company file: call again once it is closed). Call again with a new idempotencyKey; if it fails again, tell the Human with its message. Two stay due and are tried again each call until drafted; change the template's tax: a sale skipped with VAT_CUT_ENDED (issue 258: 8% VAT ended before its date), and an invoice skipped with VAT_TEMPLATE_WRONG_SIDE (issue 261: a line on a sales tax in a bill, or the reverse). A period drafted by hand at 8% (deliveredOn) stays due too: before you change the tax, tell the Human to choose "Entered another way" for it on Home, and it isn't drafted again; if a second draft was made, discard it, and the Human still says so on Home (its \`warning\` and \`billedTwice\` name the sale made by hand; tell the Human, and never ask for both). A bill at 8% is drafted, with a \`warning\`. Issue 321, Vietnam: so is a sale with VAT in a company that pays it as a percentage of revenue: the \`warning\` then has its message and its steps (as vatOnDirectSale of create_draft_sales_invoice). Issue 308: and one that was due when the template had another customer or supplier: the \`warning\` names the earlier one; ask the Human whose it is before request_approval, and follow it. Nothing posts: \`documents\` is ready for request_batch_approval.`,
  input: dueInput,
  async run(ctx, input: InferShape<typeof dueInput.shape>, call) {
    const { fyo } = ctx;
    const names = input.templates ?? (await listTemplates(fyo));
    for (const [i, n] of names.entries())
      if (!(await fyo.db.exists(RECURRING_TEMPLATE, n)))
        throw new AgentToolError(
          'NOT_FOUND',
          `templates[${i}]: recurring template "${n}" does not exist`,
          {
            field: `templates[${i}]`,
          }
        );
    const lockDate = await lockDateOf(fyo);
    const drafted: PeriodOutcome[] = [];
    const skipped: PeriodOutcome[] = [];
    const more: { template: string; next: string; due: number }[] = [];
    const answered: { template: string; period: string }[] = [];
    const failed: { template: string; period: string; message: string }[] = [];
    let isBusy = false;
    for (const n of names) {
      // Another program has the file: each further one would only wait too.
      if (isBusy) break;
      const t = (await loadTemplate(fyo, n))!;
      if (t.disabled) continue;
      // Issue 258: a sale refused because 8 % VAT ended stays due and is
      // tried again, apart from the limit, so it never holds up the others.
      const runs = lastRuns(t);
      const scheduled = duePeriods(t, input.asOf);
      const left = new Set(await periodsLeftOut(fyo, n, scheduled));
      answered.push(...[...left].map((period) => ({ template: n, period })));
      const all = scheduled.filter((p) => !left.has(p));
      const due = all.filter((p) => !staysDue(runs.get(p)));
      const again = all.filter((p) => staysDue(runs.get(p)));
      const now = [
        ...due.slice(0, MAX_PER_CALL),
        ...again.slice(0, MAX_PER_CALL),
      ].sort();
      let retried = 0;
      for (const period of now) {
        let out: PeriodOutcome | null;
        try {
          out = await draftPeriod(
            ctx,
            t,
            period,
            {
              agentId: input.agentId,
              reason: input.reason,
              key: `${call.key}:${keyPart(n)}:${period}`,
            },
            { lockDate }
          );
        } catch (err) {
          // The database's error: the period stays due, and is said. The other
          // templates still get their drafts (lead, issue 308).
          const e = toAgentToolError(err);
          if (!isFilesTrouble(e)) throw err;
          isBusy = e.details?.coreCode === FILE_BUSY;
          if (isBusy && !drafted.length && !skipped.length) throw err;
          failed.push({ template: n, period, message: e.message });
          break;
        }
        if (!out) continue;
        (out.outcome === 'drafted' ? drafted : skipped).push(out);
        if (out.outcome === 'drafted' && staysDue(runs.get(period))) retried++;
      }
      if (failed.some((f) => f.template === n)) continue;
      if (retried && due.length <= MAX_PER_CALL)
        due.push(...again.slice(MAX_PER_CALL));
      const rest = due.filter((p) => !now.includes(p));
      if (rest.length)
        more.push({ template: n, next: rest[0], due: rest.length });
    }
    return {
      result: {
        asOf: input.asOf,
        drafted,
        skipped,
        more,
        ...(answered.length ? { answeredByPerson: answered } : {}),
        ...(failed.length ? { failed } : {}),
        ...(isBusy ? { stopped: FILE_BUSY } : {}),
        documents: drafted.map((d) => ({
          schemaName: d.schemaName,
          name: d.name,
        })),
      },
      reference: null,
    };
  },
};

const redraftInput = s.object({
  ...writeFields,
  template: s.string({ max: 140 }),
  period: s.date('The scheduled date to draft again.'),
});

export const redraftRecurringPeriodTool: WriteTool = {
  name: 'redraft_recurring_period',
  kind: 'write',
  description:
    "#41: draft one period again: one that was skipped, or whose draft was discarded or document cancelled. Refused while the period's document still exists as a draft or posted, or once a person said that the period isn't needed or was entered another way (both CONFLICT; that person can take it back on Home), and for a period never drafted (draft_due_recurring drafts it). A `warning` in the answer is as in draft_due_recurring. The period's one run is updated with who (agentId) and why (reason), its reason keeping what it was.",
  input: redraftInput,
  async run(ctx, input: InferShape<typeof redraftInput.shape>, call) {
    const { fyo } = ctx;
    const t = await mustLoad(ctx, input.template, 'template');
    if (!isScheduled(t, input.period))
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `period: ${input.period} is not one of ${t.name}'s scheduled dates`,
        {
          field: 'period',
        }
      );
    const run = lastRuns(t).get(input.period);
    if (!run)
      throw new AgentToolError(
        'CONFLICT',
        `period: ${input.period} has not been drafted yet; draft_due_recurring drafts it`,
        { field: 'period', reason: 'NOT_DRAFTED' }
      );
    if (run.outcome === 'drafted' && run.schemaName && run.document) {
      const row = (await fyo.db.exists(run.schemaName, run.document))
        ? ((await fyo.db.get(run.schemaName, run.document)) as Record<
            string,
            unknown
          >)
        : null;
      if (row && !Number(row.cancelled))
        throw new AgentToolError(
          'CONFLICT',
          `period: ${input.period}'s ${run.schemaName} ${
            run.document
          } is still ${
            Number(row.submitted) ? 'posted' : 'a draft'
          }; discard (or cancel) it first`,
          {
            field: 'period',
            reason: 'PERIOD_DOCUMENT_EXISTS',
            schemaName: run.schemaName,
            name: run.document,
          }
        );
    }
    const out = await draftPeriod(
      ctx,
      t,
      input.period,
      {
        agentId: input.agentId,
        reason: input.reason,
        key: `${call.key}:redraft`,
      },
      { again: true, lockDate: await lockDateOf(fyo) }
    );
    return {
      result: {
        ...out,
        documents:
          out?.outcome === 'drafted'
            ? [{ schemaName: out.schemaName, name: out.name }]
            : [],
      },
      reference:
        out?.outcome === 'drafted'
          ? { schemaName: out.schemaName!, name: out.name! }
          : null,
    };
  },
};

const listInput = s.object({
  asOf: s.optional(s.date('Due as at this date. Default today.')),
  includeDisabled: s.optional(
    s.boolean('Include disabled templates. Default true.')
  ),
});

export const listRecurringTemplatesTool: ReadTool = {
  name: 'list_recurring_templates',
  kind: 'read',
  description:
    "#41: the recurring templates by name: type, party or first account, schedule (and in words), disabled, ended, next due date, the periods due as at asOf, and the last drafted period with its document's status (draft, posted, cancelled, discarded).",
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const asOf = input.asOf ?? today(ctx);
    const out = [];
    for (const n of await listTemplates(ctx.fyo)) {
      const t = (await loadTemplate(ctx.fyo, n))!;
      if (t.disabled && input.includeDisabled === false) continue;
      out.push(await templateView(ctx.fyo, t, asOf, false));
    }
    return { asOf, templates: out };
  },
};

const getInput = s.object({
  name: s.string({ max: 140 }),
  asOf: s.optional(s.date('Due as at this date. Default today.')),
});

export const getRecurringTemplateTool: ReadTool = {
  name: 'get_recurring_template',
  kind: 'read',
  description:
    '#41: one recurring template, as list_recurring_templates gives it, plus its body and every run (period, drafted or skipped, the document and its status, the code, who, why).',
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    const t = await mustLoad(ctx, input.name);
    return {
      template: await templateView(ctx.fyo, t, input.asOf ?? today(ctx), true),
    };
  },
};
