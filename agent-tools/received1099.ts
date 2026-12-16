/**
 * Pacioli (#174, task us6): the 1099-NEC and 1099-K forms a US sole
 * proprietor received, saved per tax year as on the forms (payer, form,
 * amount, an optional note), and matched against Schedule C line 1 by
 * get_schedule_c_summary. Never booked: line 1 never moves for them (US-Q6).
 *
 * - The owner adds, changes and removes them on the Schedule C page
 *   (POST /api/approvals/settings `received1099`, one approver action a
 *   POST that changes something).
 * - The agent records them with record_1099_received: a recorded
 *   configuration change (a config AuditRecord with before and after), no
 *   approval, as set_party_1099. It posts nothing and moves no figure on any
 *   line; what it records is a copy of a paper form. It changes or removes
 *   only the entries it recorded itself (RECEIVED_1099_OWNERS_ENTRY).
 *
 * Append-only (Received1099): each form has an entry id (R1099-0001); the
 * latest row for an entry is in force, and one with `removed` takes it out.
 * Nothing is rewritten, so the history stays.
 */
import type { Fyo } from 'fyo';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyCountryCode,
  storedOrganizationType,
} from 'models/organizationType';
import { scheduleCYear, SCHEDULE_C_YEARS } from 'regional/forms/usScheduleC';
import { configAuditName, recordConfigAudit } from './auditLog';
import { AgentToolError, fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
import { typeWords } from './shareholding';

export const RECEIVED_1099 = 'Received1099';
export const RECEIVED_FORMS = ['1099-NEC', '1099-K'] as const;
export type ReceivedForm = typeof RECEIVED_FORMS[number];
export const PAYER_MAX = 200;
export const NOTE_MAX = 300;
export const FORMS_MAX = 50;
const SOLE_PROPRIETOR = 'sole-proprietor';
const NOTHING = 'Nothing was saved.';
const AMOUNT = /^\d{1,13}(\.\d{1,2})?$/;

type RecordedBy = 'owner' | 'agent';

interface Row {
  name: number;
  entry: string;
  taxYear: string;
  form: string;
  payer: string;
  amount: string;
  note: string;
  removed: boolean;
  recordedBy: RecordedBy;
  actionId: string | null;
  created: unknown;
}

/** A form in force: the latest row of its entry, not removed. */
export interface SavedForm {
  entry: string;
  form: ReceivedForm;
  payer: string;
  amount: string;
  note: string | null;
  recordedBy: RecordedBy;
  savedOn: string | null;
  actionId: string | null;
}

async function rowsInOrder(fyo: Fyo): Promise<Row[]> {
  if (!fyo.schemaMap[RECEIVED_1099]) return [];
  const rows = (await fyo.db.getAllRaw(RECEIVED_1099, {
    fields: [
      'name',
      'entry',
      'taxYear',
      'form',
      'payer',
      'amount',
      'note',
      'removed',
      'recordedBy',
      'actionId',
      'created',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: Number(r.name),
      entry: String(r.entry ?? ''),
      taxYear: String(r.taxYear ?? ''),
      form: String(r.form ?? ''),
      payer: String(r.payer ?? ''),
      amount: String(r.amount ?? ''),
      note: String(r.note ?? '').trim(),
      removed: Boolean(Number(r.removed ?? 0)),
      recordedBy: (r.recordedBy === 'agent' ? 'agent' : 'owner') as RecordedBy,
      actionId: (r.actionId as string) || null,
      created: r.created,
    }))
    .sort((a, b) => a.name - b.name);
}

const dayOf = (v: unknown, timeZone: string): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : dateIn(d, timeZone);
};

const entryNumber = (entry: string) =>
  Number(/^R1099-(\d+)$/.exec(entry)?.[1] ?? 0);

/** The forms in force for `year`, by entry. */
export async function savedReceived1099(
  fyo: Fyo,
  year: string | number
): Promise<SavedForm[]> {
  const y = String(year);
  const rows = (await rowsInOrder(fyo)).filter((r) => r.taxYear === y);
  if (!rows.length) return [];
  const zone = (await companyTimeZone(fyo)).timeZone;
  const latest = new Map<string, Row>();
  for (const r of rows) latest.set(r.entry, r);
  return [...latest.values()]
    .filter((r) => !r.removed)
    .sort((a, b) => entryNumber(a.entry) - entryNumber(b.entry))
    .map((r) => ({
      entry: r.entry,
      form: r.form as ReceivedForm,
      payer: r.payer,
      amount: r.amount,
      note: r.note || null,
      recordedBy: r.recordedBy,
      savedOn: dayOf(r.created, zone),
      actionId: r.actionId,
    }));
}

/* ------------------------------------------------------------------ */
/* The save: the owner's and the agent's                               */
/* ------------------------------------------------------------------ */

export interface Received1099Input {
  year: string;
  add?: {
    form: string;
    payer: string;
    amount: string | number;
    note?: string | null;
  }[];
  change?: {
    entry: string;
    form?: string;
    payer?: string;
    amount?: string | number;
    note?: string | null;
  }[];
  remove?: string[];
}

export type Received1099Who =
  | {
      kind: 'owner';
      approverId: string;
      approverKind: 'human' | 'delegate';
      reason: string;
    }
  | { kind: 'agent'; agentId: string; reason: string; key: string };

type Fields = Pick<SavedForm, 'form' | 'payer' | 'amount' | 'note'>;

export interface Received1099Change {
  entry: string;
  before: Fields | null;
  after: Fields | null;
}

export interface Received1099Result {
  taxYear: string;
  changed: boolean;
  /** The entry ids given to the forms added, in the order given. */
  entries: string[];
  changes: Received1099Change[];
  /** The owner's approver action, or the agent's config audit record. */
  actionId: string | null;
  words: string;
}

/** The two callers name a field differently: the owner's is nested. */
function refuser(who: Received1099Who) {
  const at = (field: string) =>
    who.kind === 'owner' ? `received1099.${field}` : field;
  return (field: string, words: string, reason: string) =>
    fieldError(at(field), `${words} ${NOTHING}`, 'VALIDATION_ERROR', {
      reason,
    });
}

/** The summary's own test: a US company whose type is sole-proprietor. */
async function assertSoleProprietor(fyo: Fyo, who: Received1099Who) {
  const country = await companyCountryCode(fyo);
  const type = await storedOrganizationType(fyo);
  if (country === 'us' && type === SOLE_PROPRIETOR) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `The 1099 forms received are saved for a US sole proprietor or single-member LLC only; this company is ${
      country === 'us' ? typeWords(type) : 'not a US company'
    }. ${NOTHING}`,
    {
      field: who.kind === 'owner' ? 'received1099' : 'year',
      reason: 'RECEIVED_1099_NOT_A_SOLE_PROPRIETOR',
      organizationType: type,
      countryCode: country,
    }
  );
}

/** "5000" → "5000.00"; null when it isn't an amount above 0. */
export function amountOf(value: unknown): string | null {
  const t = String(value ?? '').trim();
  if (!AMOUNT.test(t)) return null;
  const [whole, part = ''] = t.split('.');
  const out = `${BigInt(whole)}.${part.padEnd(2, '0')}`;
  return /^0\.00$/.test(out) ? null : out;
}

const same = (a: Fields, b: Fields) =>
  a.form === b.form &&
  a.payer === b.payer &&
  a.amount === b.amount &&
  (a.note ?? null) === (b.note ?? null);

const fieldsOf = (f: SavedForm): Fields => ({
  form: f.form,
  payer: f.payer,
  amount: f.amount,
  note: f.note,
});

const formWords = (f: Fields) => `${f.form} from ${f.payer}, ${f.amount}`;

/**
 * Add, change and remove the forms received for a year. Only what is
 * given changes. One record (the owner's approver action or the agent's
 * config audit) and one row per changed form, in one transaction; a save
 * that changes nothing records nothing.
 */
export async function saveReceived1099(
  fyo: Fyo,
  input: Received1099Input,
  who: Received1099Who
): Promise<Received1099Result> {
  const refuse = refuser(who);
  await assertSoleProprietor(fyo, who);

  const y = String(input.year ?? '').trim();
  if (!(/^\d{4}$/.test(y) && scheduleCYear(Number(y)))) {
    const have = SCHEDULE_C_YEARS.map((x) => x.year).join(', ');
    throw refuse(
      'year',
      `Pacioli has Schedule C for ${have} only; "${y}" isn't in its table.`,
      'RECEIVED_1099_BAD_YEAR'
    );
  }
  const adds = input.add ?? [];
  const edits = input.change ?? [];
  const removes = input.remove ?? [];
  if (!adds.length && !edits.length && !removes.length)
    throw refuse(
      'year',
      'Give add, change or remove with the year.',
      'RECEIVED_1099_NOTHING'
    );

  const formOf = (field: string, v: unknown): ReceivedForm => {
    const f = String(v ?? '').trim();
    if ((RECEIVED_FORMS as readonly string[]).includes(f))
      return f as ReceivedForm;
    throw refuse(
      field,
      `The form is 1099-NEC or 1099-K; "${f}" isn't one of them.`,
      'RECEIVED_1099_BAD_FORM'
    );
  };
  const payerOf = (field: string, v: unknown): string => {
    const p = String(v ?? '').trim();
    if (!p)
      throw refuse(field, 'Type who sent the form.', 'RECEIVED_1099_NO_PAYER');
    if (p.length > PAYER_MAX)
      throw refuse(
        field,
        `Keep the payer to ${PAYER_MAX} characters.`,
        'RECEIVED_1099_PAYER_LONG'
      );
    return p;
  };
  const moneyOf = (field: string, v: unknown): string => {
    const a = amountOf(v);
    if (a) return a;
    throw refuse(
      field,
      'Give the amount as on the form, above 0, with at most two decimals, e.g. 5000.00.',
      'RECEIVED_1099_BAD_AMOUNT'
    );
  };
  const noteOf = (field: string, v: unknown): string | null => {
    const n = String(v ?? '').trim();
    if (n.length > NOTE_MAX)
      throw refuse(
        field,
        `Keep the note to ${NOTE_MAX} characters.`,
        'RECEIVED_1099_NOTE'
      );
    return n || null;
  };

  const now = await savedReceived1099(fyo, y);
  const byEntry = new Map(now.map((f) => [f.entry, f]));
  const seen = new Set<string>();
  const existing = (field: string, v: unknown): SavedForm => {
    const entry = String(v ?? '').trim();
    const f = byEntry.get(entry);
    if (!f)
      throw refuse(
        field,
        `No form ${entry || '(none given)'} is saved for ${y}.`,
        'RECEIVED_1099_NO_ENTRY'
      );
    if (seen.has(entry))
      throw refuse(
        field,
        `${entry} is given twice; give each form once.`,
        'RECEIVED_1099_TWICE'
      );
    seen.add(entry);
    if (who.kind === 'agent' && f.recordedBy === 'owner')
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${entry} was entered by the owner; only the owner changes it, on the Schedule C page. ${NOTHING}`,
        { field, reason: 'RECEIVED_1099_OWNERS_ENTRY', entry }
      );
    return f;
  };

  const changes: Received1099Change[] = [];
  const added: Fields[] = adds.map((a, i) => ({
    form: formOf(`add.${i}.form`, a.form),
    payer: payerOf(`add.${i}.payer`, a.payer),
    amount: moneyOf(`add.${i}.amount`, a.amount),
    note: noteOf(`add.${i}.note`, a.note),
  }));
  edits.forEach((c, i) => {
    const f = existing(`change.${i}.entry`, c.entry);
    const before = fieldsOf(f);
    const after: Fields = {
      form:
        c.form === undefined ? before.form : formOf(`change.${i}.form`, c.form),
      payer:
        c.payer === undefined
          ? before.payer
          : payerOf(`change.${i}.payer`, c.payer),
      amount:
        c.amount === undefined
          ? before.amount
          : moneyOf(`change.${i}.amount`, c.amount),
      note:
        c.note === undefined ? before.note : noteOf(`change.${i}.note`, c.note),
    };
    if (!same(before, after)) changes.push({ entry: f.entry, before, after });
  });
  removes.forEach((e, i) => {
    const f = existing(`remove.${i}`, e);
    changes.push({ entry: f.entry, before: fieldsOf(f), after: null });
  });
  const count = now.length + added.length - removes.length;
  if (count > FORMS_MAX)
    throw refuse(
      'add',
      `${y} would have ${count} forms; Pacioli keeps up to ${FORMS_MAX} a year.`,
      'RECEIVED_1099_TOO_MANY'
    );

  if (!added.length && !changes.length)
    return {
      taxYear: y,
      changed: false,
      entries: [],
      changes: [],
      actionId: null,
      words: `Nothing changed: the forms received for ${y} are already as given.`,
    };

  const { actionId, entries, all } = await withDbTransaction(fyo, async () => {
    // The next entry ids, after every entry of every year.
    let next = (await rowsInOrder(fyo)).reduce(
      (m, r) => Math.max(m, entryNumber(r.entry)),
      0
    );
    const newEntries = added.map(
      () => `R1099-${String(++next).padStart(4, '0')}`
    );
    const allChanges: Received1099Change[] = [
      ...added.map((a, i) => ({
        entry: newEntries[i],
        before: null,
        after: a,
      })),
      ...changes,
    ];
    const id =
      who.kind === 'owner'
        ? await recordApproverAction(fyo, {
            action: 'set_received_1099',
            approverId: who.approverId,
            approverKind: who.approverKind,
            reason: who.reason,
            detail: {
              taxYear: y,
              changes: Object.fromEntries(
                allChanges.map((c) => [
                  c.entry,
                  { before: c.before, after: c.after },
                ])
              ),
            },
          })
        : await recordConfigAudit(fyo, {
            tool: 'record_1099_received',
            kind: 'Received1099Changed',
            key: who.key,
            agentId: who.agentId,
            reason: who.reason,
            targetType: RECEIVED_1099,
            targetName: y,
            before: Object.fromEntries(
              allChanges.map((c) => [c.entry, c.before])
            ),
            after: Object.fromEntries(
              allChanges.map((c) => [c.entry, c.after])
            ),
          });
    for (const c of allChanges) {
      const f = c.after ?? c.before!;
      // Whoever saved the row: an entry the owner changes becomes the
      // owner's, so the agent can't change it after that.
      await fyo.doc
        .getNewDoc(RECEIVED_1099, {
          entry: c.entry,
          taxYear: y,
          form: f.form,
          payer: f.payer,
          amount: f.amount,
          note: f.note ?? '',
          removed: c.after === null,
          recordedBy: who.kind,
          approverId: who.kind === 'owner' ? who.approverId : null,
          agentId: who.kind === 'agent' ? who.agentId : null,
          reason: who.reason,
          actionId: id,
        })
        .sync();
    }
    return { actionId: id, entries: newEntries, all: allChanges };
  });

  const said = all.map((c) =>
    !c.before
      ? `added ${c.entry} (${formWords(c.after!)})`
      : !c.after
      ? `removed ${c.entry} (${formWords(c.before)})`
      : `changed ${c.entry} (${formWords(c.after)})`
  );
  return {
    taxYear: y,
    changed: true,
    entries,
    changes: all,
    actionId,
    words: `Saved for ${y}: ${said.join('; ')}. Recorded as ${actionId}.`,
  };
}

/** The agent's record for a call already done (an interrupted call's resume). */
export async function resumedAgentRecord(
  fyo: Fyo,
  key: string,
  year: string
): Promise<string | null> {
  const name = configAuditName(key, year);
  return (await fyo.db.exists('AuditRecord', name)) ? name : null;
}
