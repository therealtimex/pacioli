/**
 * Issue 403: customs papers are approved by a person (Vietnam), and stand from
 * then on. As a budget's, the approval is a `confirm`, and it does what it says
 * in its own transaction: there is no step after it that could be forgotten.
 *
 * What it signs is in models/regionalModels/vn/customsPapers.ts. A declaration
 * takes the drafts that were entered for it along: its booking and its slips.
 * One that comes later is approved by itself.
 *
 * The figures count a record only if the approval that it was approved with is
 * there and has it (`approvedPapers`), so a row that was written or changed
 * outside Pacioli is on no return; and that is said.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { getPeriodLock } from 'models/closing/periodLock';
import {
  CUSTOMS_BOOKING,
  CUSTOMS_DECLARATION,
  CUSTOMS_SLIP,
  CustomsPaper,
} from 'models/regionalModels/vn/customs';
import {
  papersContent,
  PapersOf,
  PapersRead,
} from 'models/regionalModels/vn/customsPapers';
import { savedFiling } from 'models/taxFilingChoices';
import { ModelNameEnum } from 'models/types';
import { filingPeriodStart } from '../contractorTax';
import { AgentToolError, toAgentToolError } from '../errors';
import { ledgerDateToISO } from '../money';
import type { CustomsApprovalFacts, CustomsOfEntry } from '../viewTypes';
import { filedReturns } from './filedReturns';
import { monthOf } from './customsRecords';

type Raw = Record<string, unknown>;
type Step = 'request' | 'approve';
const text = (v: unknown) => String(v ?? '').trim();

export const CUSTOMS_PAPERS = [
  CUSTOMS_DECLARATION,
  CUSTOMS_BOOKING,
  CUSTOMS_SLIP,
] as const;
export const isCustomsPaper = (schemaName: string): schemaName is PapersOf =>
  (CUSTOMS_PAPERS as readonly string[]).includes(schemaName);

/**
 * To discard a draft: what goes with it. Of a declaration that isn't approved
 * the booking and slips are its own papers, and are changed with it.
 */
export async function customsDraftsWith(
  fyo: Fyo,
  schemaName: PapersOf,
  name: string
): Promise<{ schemaName: string; name: string }[]> {
  const { booking, slips, declaration } = papersOf(
    await load(fyo, schemaName, name)
  );
  if (declaration && !declaration.submitted && !declaration.cancelled)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `This belongs to customs declaration ${text(
        declaration.declarationNo
      )}, which is a draft too. To take it out, give the declaration again without it: draft_customs_declaration { declaration: "${text(
        declaration.name
      )}" }. Nothing was deleted.`,
      { field: 'name', reason: 'DECLARATION_IS_DRAFT' }
    );
  return [
    ...(booking
      ? [{ schemaName: CUSTOMS_BOOKING, name: text(booking.name) }]
      : []),
    ...(slips ?? []).map((x) => ({
      schemaName: CUSTOMS_SLIP,
      name: text(x.name),
    })),
  ];
}

/** The papers that a loaded record has with it (its model reads them). */
const papersOf = (doc: Doc) => (doc as Doc & { papers: PapersRead }).papers;
export const customsContent = (doc: Doc): Raw =>
  papersContent(papersOf(doc)) as Raw;

/** Why an action isn't for this record now; null if it is. */
export function customsMismatch(doc: Doc, action: string): string | null {
  if (action === 'submit')
    return 'a customs paper, which posts nothing (approved with action "confirm")';
  if (doc.cancelled) return 'cancelled';
  if (action === 'confirm') return doc.submitted ? 'approved already' : null;
  return doc.submitted ? null : 'a draft (not approved)';
}

const nameOf = (p: PapersRead) =>
  `customs declaration ${text((p.declaration ?? p.record).declarationNo)}`;

const NOTHING: Record<Step, string> = {
  request: 'No approval was requested.',
  approve: 'Nothing was approved; it can be rejected.',
};

function refusal(step: Step, reason: string, message: string, more: Raw = {}) {
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${message} ${NOTHING[step]}`,
    { field: step === 'request' ? 'name' : 'id', reason, ...more }
  );
}

/** The entries that the papers name have to be posted, and stand. */
async function assertEntriesPosted(fyo: Fyo, p: PapersRead, step: Step) {
  const names = [
    ...[p.booking, p.schemaName === CUSTOMS_BOOKING ? p.record : null].map(
      (b) => text(b?.entry)
    ),
    ...[...(p.slips ?? []), p.schemaName === CUSTOMS_SLIP ? p.record : {}].map(
      (s) => text(s.paidBy)
    ),
  ].filter(Boolean);
  if (!names.length) return;
  const posted = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: { name: ['in', names], submitted: true, cancelled: false },
      })) as { name: string }[]
    ).map((e) => e.name)
  );
  const entry = names.find((n) => !posted.has(n));
  if (entry)
    throw refusal(
      step,
      'CUSTOMS_ENTRY_NOT_POSTED',
      `${nameOf(
        p
      )}: ${entry} isn't posted, or was cancelled. The entries are approved and posted first, then the papers that name them.`,
      { entry }
    );
}

/** A later booking or slip is for a declaration that stands. */
function assertDeclarationStands(p: PapersRead, step: Step) {
  if (p.schemaName === CUSTOMS_DECLARATION) return;
  if (!p.declaration?.submitted || p.declaration.cancelled)
    throw refusal(
      step,
      'CUSTOMS_DECLARATION_NOT_APPROVED',
      `${nameOf(
        p
      )} isn't approved, or was cancelled. Its papers are approved with it, or after it.`
    );
}

/**
 * The days on whose returns the papers change something: a slip's own, and
 * without VAT the declaration's.
 */
async function daysOf(fyo: Fyo, p: PapersRead): Promise<string[]> {
  const of = p.declaration ?? p.record;
  const from = ledgerDateToISO(of.date) ?? '';
  const slips =
    p.schemaName === CUSTOMS_SLIP
      ? [p.record]
      : p.schemaName === CUSTOMS_DECLARATION
      ? p.slips ?? []
      : ((await fyo.db.getAllRaw(CUSTOMS_SLIP, {
          fields: ['date'],
          filters: {
            declaration: text(of.name),
            submitted: true,
            cancelled: false,
          },
        })) as Raw[]);
  const days = slips.map((s) => monthOf(ledgerDateToISO(s.date) ?? '', from));
  const free = (p.goods ?? []).every((g) => !Number(g.vat));
  return p.schemaName === CUSTOMS_DECLARATION && free ? [from] : days;
}

/**
 * They post nothing, but change a return. In a closed period they may do so
 * only if its return is recorded as filed: then that one stays as it was, and
 * what is late is named for one that is being made.
 */
async function assertPeriodAllows(fyo: Fyo, p: PapersRead, step: Step) {
  const { lockDate } = await getPeriodLock(fyo);
  if (!lockDate) return;
  const closed = (await daysOf(fyo, p)).filter((d) => d && d <= lockDate);
  if (!closed.length) return;
  const { all } = await filedReturns(fyo);
  const day = closed.find((d) => !all.some((f) => d >= f.from && d <= f.to));
  if (!day) return;
  const start = filingPeriodStart((await savedFiling(fyo)).stretches, 'month');
  throw refusal(
    step,
    'CUSTOMS_PERIOD_CLOSED',
    `${nameOf(
      p
    )} has VAT paid on ${day}, and the books are closed up to ${lockDate}. Ask the owner to record the VAT return of the period from ${start(
      day
    )} as filed, on the VAT return page (only they can): then it stays as it was filed, and this VAT is named for the return being made. Reopening the period is an approver's choice, with a reason; don't ask for it just for this.`,
    { day, lockDate }
  );
}

/** At the request, and again when it is decided: each of these can change. */
export async function assertCustomsAllowed(
  fyo: Fyo,
  doc: Doc,
  action: string,
  step: Step,
  approverKind?: string
): Promise<void> {
  const p = papersOf(doc);
  // The lead, 27 December: only a person.
  if (step === 'approve' && approverKind !== 'human')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${nameOf(
        p
      )}: customs papers are approved by a person, not a Delegate. Nothing was approved; a Delegate may reject it.`,
      { field: 'approverKind', reason: 'CUSTOMS_NEEDS_PERSON' }
    );
  await assertPeriodAllows(fyo, p, step);
  if (action !== 'confirm') return;
  assertDeclarationStands(p, step);
  await assertEntriesPosted(fyo, p, step);
}

const load = (fyo: Fyo, schemaName: string, name: unknown) =>
  fyo.doc.getDoc(schemaName, text(name), { skipDocumentCache: true });

/** What is approved together: the declaration first; a cancel takes it last. */
async function inOrder(
  fyo: Fyo,
  item: { schemaName: string; name: string; action: string }
): Promise<[schemaName: string, name: unknown][]> {
  const doc = await load(fyo, item.schemaName, item.name);
  const { booking, slips = [] } = papersOf(doc);
  const order: [string, unknown][] = [[item.schemaName, item.name]];
  if (item.schemaName === CUSTOMS_DECLARATION) {
    if (booking) order.push([CUSTOMS_BOOKING, booking.name]);
    for (const s of slips) order.push([CUSTOMS_SLIP, s.name]);
  }
  return item.action === 'cancel' ? order.reverse() : order;
}

async function carryOut(
  fyo: Fyo,
  item: { schemaName: string; name: string; action: string }
): Promise<{ schemaName: string; name: string }[]> {
  const done: { schemaName: string; name: string }[] = [];
  for (const [schemaName, name] of await inOrder(fyo, item)) {
    const d = await load(fyo, schemaName, name);
    await (item.action === 'cancel' ? d.cancel() : d.submit());
    done.push({ schemaName, name: text(name) });
  }
  return done;
}

/** What a record's own rules refuse, in their words. */
const refusedBy = (error: unknown, item: { name: string }, step: Step) => {
  const e = toAgentToolError(error);
  // No answer about the papers: something else went wrong.
  if (e.code === 'EXECUTION_ERROR') return e;
  return refusal(step, 'CUSTOMS_WOULD_REFUSE', `${item.name}: ${e.message}`);
};

/**
 * At the request, so that nobody signs in vain: each paper's own rules, in the
 * order of the approval. They only read. No agent's tool makes a paper stand,
 * not even to undo it (testPostingTools).
 */
export async function assertCustomsWorks(
  fyo: Fyo,
  item: { schemaName: string; name: string; action: string }
): Promise<void> {
  try {
    const along: Doc[] = [];
    for (const [schemaName, name] of await inOrder(fyo, item)) {
      const d = (await load(fyo, schemaName, name)) as CustomsPaper;
      if (item.action === 'cancel') await d.assertCanCancel(along);
      else {
        await d.validate();
        await d.assertCanStand(along);
      }
      along.push(d);
    }
  } catch (error) {
    throw refusedBy(error, item, 'request');
  }
}

/**
 * In the decision's transaction. What was asked can have changed since: the
 * papers, their entries, the closed period, the declaration. All is read again
 * here, and whatever is refused undoes the decision too.
 */
export async function carryOutCustoms(
  fyo: Fyo,
  approval: { schemaName: string; name: string; action: string },
  approverKind: string,
  isSigned: (doc: Doc) => boolean
): Promise<{
  records: { schemaName: string; name: string }[];
  declarationNo: string;
}> {
  const doc = await load(fyo, approval.schemaName, approval.name);
  if (customsMismatch(doc, approval.action) || !isSigned(doc))
    throw refusal(
      'approve',
      'CUSTOMS_CHANGED',
      `${nameOf(
        papersOf(doc)
      )}: the papers changed after the approval was requested. Ask the agent to request a new one.`
    );
  await assertCustomsAllowed(
    fyo,
    doc,
    approval.action,
    'approve',
    approverKind
  );
  try {
    const { record, declaration } = papersOf(doc);
    return {
      records: await carryOut(fyo, approval),
      declarationNo: text(record.declarationNo ?? declaration?.declarationNo),
    };
  } catch (error) {
    throw refusedBy(error, approval, 'approve');
  }
}

/**
 * For whoever decides on a journal entry: the customs papers that name it.
 * They are confirmed by a decision of their own, once it is posted.
 */
export async function customsOfEntry(
  fyo: Fyo,
  entry: string
): Promise<CustomsOfEntry[]> {
  if (!fyo.schemaMap[CUSTOMS_DECLARATION]) return [];
  const rows = async (schemaName: string, fields: string[], filters: Raw) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields,
      filters: filters as never,
    })) as Raw[];
  const found: CustomsOfEntry[] = [];
  for (const [schemaName, field, part] of [
    [CUSTOMS_BOOKING, 'entry', 'entry'],
    [CUSTOMS_SLIP, 'paidBy', 'payment'],
  ] as const) {
    const papers = await rows(schemaName, ['declaration'], {
      [field]: entry,
      cancelled: false,
    });
    if (!papers.length) continue;
    const names = [...new Set(papers.map((x) => text(x.declaration)))];
    for (const d of await rows(CUSTOMS_DECLARATION, ['declarationNo'], {
      name: ['in', names],
    }))
      found.push({ declarationNo: text(d.declarationNo), part });
  }
  return found;
}

/**
 * For whoever decides: the papers as they were signed, their VAT, and the
 * entries that they name, which are approved by themselves.
 */
export async function customsApprovalFacts(
  fyo: Fyo,
  signed: Raw,
  documentStatus: string | null
): Promise<CustomsApprovalFacts> {
  const slips = (signed.slips ?? (signed.slip ? [signed.slip] : [])) as Raw[];
  const vatOf = (rows: Raw[]) =>
    rows.reduce((sum, l) => sum + BigInt(text(l.vat) || 0), BigInt(0));
  const names = [
    ...new Set([text(signed.entry), ...slips.map((s) => text(s.paidBy))]),
  ].filter(Boolean);
  const stored = names.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'submitted', 'cancelled'],
        filters: { name: ['in', names] },
      })) as { name: string; submitted: unknown; cancelled: unknown }[])
    : [];
  const statusOf = (
    name: string
  ): CustomsApprovalFacts['entries'][number]['status'] => {
    const e = stored.find((x) => x.name === name);
    if (!e) return 'missing';
    return e.cancelled ? 'cancelled' : e.submitted ? 'posted' : 'draft';
  };
  return {
    // As customsPapers.ts makes it; a later version's may have more.
    ...(signed as unknown as Pick<CustomsApprovalFacts, 'declarationNo'>),
    status: documentStatus?.toLowerCase() ?? null,
    ...(signed.goods ? { vat: String(vatOf(signed.goods as Raw[])) } : {}),
    vatPaid: String(vatOf(slips)),
    entries: names.map((name) => ({ name, status: statusOf(name) })),
  };
}
