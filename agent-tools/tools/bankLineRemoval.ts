/**
 * remove_bank_line (issue 497): takes out a bank statement line that was
 * imported wrongly and that nothing was made from or matched to. A line posts
 * nothing, so no ledger row and no document changes. Each line's audit record
 * keeps it whole, with the import it came by, and its month isn't ready to
 * close until a person closes it with a reason (removedBankLines.ts): a true
 * line could be taken out the same way.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { lineHash, lineNameOf } from 'models/bank/bankStatement';
import { getPeriodLock } from 'models/closing/periodLock';
import { withDbTransaction } from 'models/dbTransaction';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { Question, readQuestions } from '../asking/questions';
import { recordConfigAudit } from '../auditLog';
import { AgentToolError, fieldError } from '../errors';
import {
  BANK_LINE_REMOVED,
  RemovedAfter,
  RemovedBefore,
  removedBankLines,
  removedByCall,
  removedRowsByCall,
} from '../removedBankLines';
import type { RemovedBankLine } from '../removedBankLineTypes';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

const BANK_LINE = ModelNameEnum.BankStatementLine;
const BANK_STATEMENT = ModelNameEnum.BankStatement;
const MAX_LINES = 200;
const NEXT =
  "Tell the Human which lines were taken out, and why. If the bank's statement has them in another way, import the bank's own file again, read rightly (account, mapping, decimal sign), with a new idempotencyKey. Never type or change a row yourself. The month of each line stays not ready until a person closes it with a reason.";
type Row = Record<string, unknown>;

/** Logs of what was done with a line, which isn't something made from it. */
const LOGS = new Set<string>([
  ModelNameEnum.AuditRecord,
  'AgentToolCall',
  // Said on its own, and only while it is open.
  'AskQuestion',
]);

const removeInput = s.object({
  ...writeFields,
  lines: s.optional(
    s.array(s.string({ max: 200 }), {
      min: 1,
      max: MAX_LINES,
      description: `Names of the lines to take out, e.g. "BSL-…" (1-${MAX_LINES}). Give this or statement.`,
    })
  ),
  statement: s.optional(
    s.string({
      max: 200,
      description:
        'A bank statement name, e.g. "BST-…": every line that this import added. Lines it found in an earlier import stay. Give this or lines.',
    })
  ),
});

const no = (message: string, details: Row = {}) =>
  new AgentToolError('CONFLICT', `${message}. Nothing was taken out.`, {
    field: 'lines',
    ...details,
  });

async function rowsOf(fyo: Fyo, filters: Row): Promise<Row[]> {
  return (await fyo.db.getAllRaw(BANK_LINE, {
    fields: ['*'],
    filters: filters as never,
  })) as Row[];
}

async function chosen(
  fyo: Fyo,
  input: { lines?: string[]; statement?: string }
): Promise<Row[]> {
  if (!input.lines === !input.statement)
    throw fieldError('lines', 'give either lines or statement');
  if (input.statement) {
    if (!(await fyo.db.exists(BANK_STATEMENT, input.statement)))
      throw new AgentToolError(
        'NOT_FOUND',
        `statement: ${BANK_STATEMENT} "${input.statement}" does not exist`,
        { field: 'statement' }
      );
    return await rowsOf(fyo, { statement: input.statement });
  }
  const names = [...new Set(input.lines)];
  const rows = await rowsOf(fyo, { name: ['in', names] });
  const missing = names.find((name) => !rows.some((r) => r.name === name));
  if (missing !== undefined) {
    const [gone] = await removedBankLines(fyo, [missing]);
    throw new AgentToolError(
      'NOT_FOUND',
      gone
        ? `lines: ${missing} was taken out already, by ${gone.removedBy}: ${gone.reason}. Nothing was changed now.`
        : `lines: ${BANK_LINE} "${missing}" does not exist. Nothing was taken out.`,
      { field: 'lines', line: missing, ...(gone ? { removed: gone } : {}) }
    );
  }
  return rows;
}

/** All of them are in the records; the answer names the first ones. */
const listed = (removed: RemovedBankLine[]) => ({
  count: removed.length,
  removed: removed.slice(0, MAX_LINES),
  ...(removed.length > MAX_LINES
    ? { notListed: removed.length - MAX_LINES }
    : {}),
});

const told = (r: Row) =>
  `${String(r.name)} (${String(calendarDateString(r.date))})`;

/**
 * What names one of these lines, in every table that links a bank line or
 * names a record by its type and its name. Each table is asked once: an import
 * can have thousands of lines, and hardly anything names a bank line.
 */
async function whatNames(
  fyo: Fyo,
  going: Set<unknown>
): Promise<Map<string, string>> {
  const by = new Map<string, string>();
  for (const schema of Object.values(fyo.schemaMap)) {
    if (!schema || schema.isSingle || LOGS.has(schema.name)) continue;
    const fields = new Set(schema.fields.map((f) => f.fieldname));
    for (const field of schema.fields) {
      const isLink =
        field.fieldtype === 'Link' &&
        (field as { target?: string }).target === BANK_LINE;
      const type = /^(.*)Type$/.exec(field.fieldname)?.[1];
      const named = isLink
        ? field.fieldname
        : type === undefined
        ? undefined
        : [`${type}Name`, `${type}Id`].find((f) => fields.has(f));
      if (!named) continue;
      const rows = (await fyo.db.getAllRaw(schema.name, {
        fields: ['name', named, ...(schema.isChild ? ['parent'] : [])],
        filters: isLink
          ? { [named]: ['!=', ''] }
          : { [field.fieldname]: BANK_LINE },
      })) as Row[];
      for (const row of rows)
        if (going.has(row[named]))
          by.set(
            String(row[named]),
            `${schema.label} ${String(row.parent ?? row.name)}`
          );
    }
  }
  return by;
}

/** The calls that make an entry from a line; each keeps its line and entry. */
export const MAKERS = [
  'create_draft_from_bank_line',
  'create_draft_household_owner_money',
  'draft_card_payout',
];
interface Tied {
  line: string;
  schemaName: string;
  name: string;
  /** Made from this line, not only matched to it. */
  made: boolean;
  posted: boolean;
  /** The other line on this bank account that it is matched to now. */
  matchedTo: string | null;
}

/**
 * The documents that were made from these lines or matched to them, also
 * those that a line doesn't name any more: taking a match out, or cancelling,
 * leaves no trace on the line. Without those that are cancelled or deleted.
 */
async function tiedTo(fyo: Fyo, rows: Row[]): Promise<Tied[]> {
  const byName = new Map(rows.map((r) => [String(r.name), r]));
  const found = new Map<string, Tied>();
  const add = (line: unknown, type: unknown, name: unknown, made: boolean) => {
    if (!byName.has(String(line)) || !type || !name) return;
    const key = JSON.stringify([line, type, name]);
    const was = found.get(key);
    found.set(key, {
      line: String(line),
      schemaName: String(type),
      name: String(name),
      made: made || !!was?.made,
      posted: false,
      matchedTo: null,
    });
  };
  const calls = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['request', 'referenceType', 'referenceName'],
    filters: { tool: ['in', MAKERS] },
  })) as Row[];
  for (const c of calls) {
    const request = JSON.parse(String(c.request ?? '{}')) as Row;
    add(
      request.line ?? request.bankLine,
      c.referenceType,
      c.referenceName,
      true
    );
  }
  const undone = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['targetName', 'referenceType', 'referenceName'],
    filters: { kind: 'BankLineUnreconciled' },
  })) as Row[];
  for (const u of undone)
    add(u.targetName, u.referenceType, u.referenceName, false);
  for (const r of rows) {
    const isDrafted = r.status === 'Drafted';
    add(r.name, 'Payment', r.payment, isDrafted);
    add(r.name, 'JournalEntry', r.journalEntry, isDrafted);
  }

  const out: Tied[] = [];
  for (const schemaName of ['Payment', 'JournalEntry']) {
    const of = [...found.values()].filter((d) => d.schemaName === schemaName);
    const field = schemaName === 'Payment' ? 'payment' : 'journalEntry';
    const names = [...new Set(of.map((d) => d.name))];
    for (let i = 0; i < names.length; i += 500) {
      const some = ['in', names.slice(i, i + 500)];
      const docs = (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'submitted', 'cancelled'],
        filters: { name: some } as never,
      })) as Row[];
      const matched = await rowsOf(fyo, {
        status: 'Reconciled',
        [field]: some,
      });
      for (const doc of docs) {
        if (doc.cancelled) continue;
        for (const d of of) {
          if (d.name !== doc.name) continue;
          const other = matched.find(
            (m) =>
              m[field] === d.name &&
              !byName.has(String(m.name)) &&
              m.account === byName.get(d.line)!.account
          );
          out.push({
            ...d,
            posted: !!doc.submitted,
            matchedTo: other ? String(other.name) : null,
          });
        }
      }
    }
  }
  return out;
}

/** A payment app's lines by account and transaction, for those accounts. */
async function appLines(fyo: Fyo, rows: Row[]): Promise<Map<string, Row[]>> {
  const out = new Map<string, Row[]>();
  const accounts = new Set(
    rows.filter((r) => r.externalId).map((r) => String(r.account))
  );
  for (const account of accounts)
    for (const r of await rowsOf(fyo, { account })) {
      if (!r.externalId) continue;
      const key = appKey(r);
      out.set(key, [...(out.get(key) ?? []), r]);
    }
  return out;
}
const appKey = (r: Row) => JSON.stringify([r.account, r.externalId]);

/**
 * Equal lines are counted by an import, so the last goes first. The last of
 * those after this one that isn't going too, or null.
 */
async function lastEqual(
  fyo: Fyo,
  r: Row,
  going: Set<unknown>
): Promise<Row | null> {
  const currency = (r.currency as string) || null;
  let last: Row | null = null;
  for (let occurrence = Number(r.occurrence) + 1; ; occurrence++) {
    const name = lineNameOf(
      lineHash(fyo, {
        account: String(r.account),
        date: calendarDateString(r.date)!,
        amount: fyo.pesa(String(r.amount ?? 0) || '0'),
        currency,
        foreignAmount: currency ? fyo.pesa(String(r.foreignAmount)) : null,
        description: String(r.description ?? ''),
        reference: String(r.reference ?? ''),
        occurrence,
      })
    );
    const [row] = await rowsOf(fyo, { name });
    if (!row) return last;
    if (!going.has(row.name)) last = row;
  }
}

async function assertMayGo(
  fyo: Fyo,
  rows: Row[],
  isWholeImport: boolean
): Promise<void> {
  const orLeave = isWholeImport
    ? '. Or leave this line, and give only the wrong ones as lines'
    : '';
  const going = new Set(rows.map((r) => r.name));
  const { lockDate } = await getPeriodLock(fyo);
  const isClosed = (r: Row) =>
    !!lockDate && calendarDateString(r.date)! <= lockDate;
  const closed = rows.filter(isClosed);
  if (closed.length) {
    const others = rows.filter((r) => !isClosed(r)).map((r) => String(r.name));
    throw no(
      `The books are closed up to ${lockDate!}, and ${told(
        closed[0]
      )} is dated in it${
        closed.length > 1 ? `, like ${closed.length - 1} more` : ''
      }. Only a person can open the month again${
        others.length
          ? '. Those dated after it can go by themselves: give openLines as lines'
          : ''
      }`,
      { lockDate, ...(others.length ? { openLines: others } : {}) }
    );
  }
  const named = await whatNames(fyo, going);
  const tied = await tiedTo(fyo, rows);
  const questions = await questionsAbout(fyo, going);
  const ofApps = await appLines(fyo, rows);
  // One that was sent stays `asked` for good, answered or not: it can't hold a
  // line for ever. The result names it.
  const unsettled = new Map(
    questions
      .filter((q) => q.state === 'open' || q.state === 'givenOut')
      .map((q) => [q.about.name, q])
  );
  // An entry that is matched to its right line on this account is right, and
  // doesn't hold the wrong one.
  const holds = new Map<string, Tied>(
    tied.filter((d) => d.made && !d.matchedTo).map((d) => [d.line, d])
  );
  for (const r of rows) {
    const name = String(r.name);
    const made = (r.payment ?? r.journalEntry) as string | null;
    if (r.status === 'Reconciled') {
      const isMade = tied.some((d) => d.line === name && d.made);
      throw no(
        `${told(
          r
        )} is matched to ${made!}, which is posted. If the line is right, leave both. If it is wrong, ask first: was ${made!} made from this line? ${
          isMade ? 'Pacioli has it that it was. ' : ''
        }Show the Human both. If it was, it has the same mistake and stays in the books when the line goes: undo the match (unreconcile_bank_line), then ask for approval to cancel ${made!} (request_approval, action "cancel") and cancel it, before you take the line out. If ${made!} is right and only matched to the wrong line, undo the match, and match it to its right line${orLeave}`,
        { line: name, document: made, madeFromLine: isMade }
      );
    }
    const own = holds.get(name);
    if (own)
      throw no(
        own.posted
          ? `${own.name} was made from ${told(
              r
            )} and is posted, but not matched to a right line. Show the Human both. If ${
              own.name
            } is wrong like the line, ask for approval to cancel it (request_approval, action "cancel") and cancel it first. If it is right, match it to its right line on this account first (reconcile_bank_line), and import that line if it isn't there${orLeave}`
          : `${own.name} was made from ${told(
              r
            )}. If the line is wrong, so is the draft: discard it first with discard_draft${orLeave}`,
        { line: name, document: own.name }
      );
    const question = unsettled.get(name);
    if (question)
      throw no(
        question.state === 'open'
          ? `There is a question to somebody about ${told(
              r
            )} that isn't sent yet (${
              question.id
            }). If nobody needs the answer any more, take it back first with withdraw_question${orLeave}`
          : `A message with a question about ${told(
              r
            )} was given out, and nobody has said whether it was sent (${
              question.id
            }). Report that first with report_question_message${orLeave}`,
        { line: name, question: question.id }
      );
    const by = named.get(name);
    if (by) throw no(`${by} names ${told(r)}${orLeave}`, { line: name });
    const last = await lastEqual(fyo, r, going);
    if (last)
      throw no(
        `There are more lines like ${told(
          r
        )}. Count them on the bank's own statement with the Human: if it has as many, leave them all. If one is too many, the last one goes: ${String(
          last.name
        )}${
          last.status === 'Unreconciled'
            ? ''
            : `, which is matched or has a draft. Undo that (unreconcile_bank_line or discard_draft), match the posted entry to ${name} instead, then take that one out`
        }`,
        { line: name, next: last.name }
      );
    if (r.externalId) {
      const others = (ofApps.get(appKey(r)) ?? []).filter(
        (x) => !going.has(x.name)
      );
      if (others.length)
        throw no(
          `${told(r)} is one line of the payment app's transaction ${String(
            r.externalId
          )}. Its lines go together: ${others
            .map((x) => String(x.name))
            .join(', ')} too`,
          { line: name, others: others.map((x) => x.name) }
        );
    }
  }
}

async function takeOut(fyo: Fyo, type: string, name: string): Promise<void> {
  const doc: Doc = await fyo.doc.getDoc(type, name, {
    skipDocumentCache: true,
  });
  await doc.delete();
  // A document may refuse without a word.
  if (await fyo.db.exists(type, name))
    throw new AgentToolError(
      'EXECUTION_ERROR',
      `lines: ${type} "${name}" was not taken out. Nothing was changed.`,
      { field: 'lines' }
    );
}

const questionsAbout = async (
  fyo: Fyo,
  lines: Set<unknown>
): Promise<Question[]> =>
  (await readQuestions(fyo)).filter(
    (q) => q.about.type === BANK_LINE && lines.has(q.about.name)
  );

/**
 * What a call took out, and what is to be looked after. From its records, so
 * that the same call gives it again when it was cut off at its answer.
 */
async function answer(fyo: Fyo, key: string) {
  const removed = await removedByCall(fyo, key);
  const before = await removedRowsByCall(fyo, key);
  const edges: string[] = [];
  const isThere = new Map<unknown, boolean>();
  for (const { line, statement } of before) {
    if (!statement) continue;
    const { name, fromDate, toDate } = statement;
    if (!isThere.has(name))
      isThere.set(name, await fyo.db.exists(BANK_STATEMENT, String(name)));
    const day = calendarDateString(line.date);
    const isEdge = [fromDate, toDate].some(
      (d) => calendarDateString(d) === day
    );
    if (isThere.get(name) && isEdge) edges.push(String(line.name));
  }
  const asked = (
    await questionsAbout(fyo, new Set(removed.map((r) => r.name)))
  ).filter((q) => q.state === 'asked');
  const stillPosted = (
    await tiedTo(
      fyo,
      before.map((b) => b.line)
    )
  ).filter((d) => d.posted);
  return {
    ...listed(removed),
    ...(edges.length
      ? {
          statementDates: `The statement keeps its first and last day, and ${edges.join(
            ', '
          )} had one of them. If the date was what was wrong, take out the whole import by statement and import it again: the comparison with the bank goes by these days.`,
        }
      : {}),
    ...(asked.length
      ? {
          asked: asked.map((q) => q.id),
          askedNote:
            'Somebody was asked about these lines, and the questions stay as they are. Tell the Human, with what was answered if it was.',
        }
      : {}),
    ...(stillPosted.length
      ? {
          stillPosted: stillPosted.map(
            ({ line, schemaName, name, matchedTo }) => ({
              ...{ line, schemaName, name, matchedTo },
            })
          ),
          stillPostedNote:
            'These were matched to a line that was taken out, and are still posted. matchedTo: the line they are matched to now. Ask the Human about each with null: match it to its right line, or ask for approval to cancel it if it is wrong too.',
        }
      : {}),
    next: NEXT,
    postedToLedger: false,
  };
}

export const removeBankLineTool: WriteTool = {
  name: 'remove_bank_line',
  kind: 'write',
  description:
    "Take out bank statement lines that were imported wrongly (a wrong amount, sign, date or account), by `lines`, or all that one import added by `statement`; all or none. Only for a line that isn't on the bank's own statement: check that with the Human first. Never use it for a true line whose payment or entry is missing: record that instead (create_draft_from_bank_line). A posted entry made from a wrong line is usually wrong too: it is cancelled, or matched to its right line, before the line goes. In `reason`, say what is wrong with the line and what the bank's own statement shows: the Human reads it at Month end. Posts nothing and changes no document. Refused (CONFLICT) for a line that is matched, has a draft, or whose own entry is still posted and not matched to its right line; for one that a question not sent yet or anything else names; in a closed month; for one of several equal lines while a later one stays; and for a part of a payment app's transaction. An AuditRecord (BankLineRemoved) keeps each line whole, who took it out and why. Its month stays not ready in get_period_close_check (`removedBankLines`) until a person closes it with a reason. Never type or change a row of a bank file yourself; importing the same file again brings the line back.",
  input: removeInput,
  async run(ctx, input: InferShape<typeof removeInput.shape>, call) {
    const { fyo } = ctx;
    // The same call again, after one that was cut off at its answer.
    if (call.reference?.schemaName === BANK_LINE)
      return {
        result: await answer(fyo, call.key),
        reference: call.reference,
      };
    const rows = await chosen(fyo, input);
    if (!rows.length)
      throw no('This import added no lines that are still there', {
        field: 'statement',
      });
    rows.sort(
      (a, b) =>
        String(calendarDateString(a.date)).localeCompare(
          String(calendarDateString(b.date))
        ) || String(a.name).localeCompare(String(b.name))
    );
    await assertMayGo(fyo, rows, !!input.statement);

    const names = rows.map((r) => String(r.name));
    const statements = [...new Set(rows.map((r) => String(r.statement)))];
    await withDbTransaction(fyo, async () => {
      const kept = new Map<string, Row | null>();
      for (const name of statements) {
        const [row] = (await fyo.db.getAllRaw(BANK_STATEMENT, {
          fields: ['*'],
          filters: { name },
        })) as Row[];
        kept.set(name, row ?? null);
      }
      for (const r of rows) {
        const name = String(r.name);
        const before: RemovedBefore = {
          line: r,
          statement: kept.get(String(r.statement)) ?? null,
        };
        const after: RemovedAfter = {
          removedBy: input.agentId,
          reason: input.reason,
        };
        await takeOut(fyo, BANK_LINE, name);
        await recordConfigAudit(fyo, {
          tool: 'remove_bank_line',
          kind: BANK_LINE_REMOVED,
          key: call.key,
          agentId: input.agentId,
          reason: input.reason,
          targetType: BANK_LINE,
          targetName: name,
          before,
          after,
        });
      }
      for (const [name, row] of kept) {
        if (!row) continue;
        const left = await rowsOf(fyo, { statement: name });
        if (!left.length) {
          await takeOut(fyo, BANK_STATEMENT, name);
          continue;
        }
        await fyo.db.update(BANK_STATEMENT, { name, lineCount: left.length });
      }
      await call.attach(BANK_LINE, names[0]);
    });
    return {
      result: await answer(fyo, call.key),
      reference: { schemaName: BANK_LINE, name: names[0] },
    };
  },
};
