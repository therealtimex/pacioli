/**
 * Pacioli (issue 237 round 3, spec 04 §4.9–4.11): a person's answers on
 * control findings, and a period's sign-off.
 *
 * - **Answers.** A person (the owner's key or a named approver, never the
 *   agent, never a Delegate) dismisses a finding with a category and a note,
 *   or takes a dismissal back (`undone`). Each answer is one ApproverAction
 *   plus one `ControlFindingAnswer` row, in one transaction. The latest
 *   answer on a fingerprint counts. Rows are named `<fingerprint>-<0001>`,
 *   so the primary key is the fingerprint index.
 * - **The canonical list** (§4.11): every finding of the period, of every
 *   status, sorted by fingerprint, with only fingerprint, rule, strength,
 *   subject documents, status and its latest answer's id; plus the counts
 *   and the rule-set version. Its digest is the sha256 of its canonical
 *   JSON (keys sorted), so two people reading through different filters
 *   see one digest for the same books.
 * - **A sign-off** stores the list itself and its digest (one
 *   ApproverAction plus one `ControlSignOff` row, one transaction). The
 *   person sends the digest they saw; the list is computed again inside the
 *   write's transaction and a different digest is `CONFLICT`.
 *
 * Nothing here changes the books, an approval or a document, and the
 * posting gate, approvals and period close never read it (§4.12).
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { withDbTransaction } from 'models/dbTransaction';
import { AgentToolError } from '../errors';
import { assertDeciderName, recordApproverAction } from '../selfApproval';
import type { Finding } from './duplicates';

export const CONTROL_FINDING_ANSWER = 'ControlFindingAnswer';
export const CONTROL_SIGN_OFF = 'ControlSignOff';
export const ANSWERS = ['dismissed', 'undone'] as const;
export type Answer = typeof ANSWERS[number];
export const CATEGORIES = [
  'notDuplicate',
  'expectedPrice',
  'supportElsewhere',
  'correctAsBooked',
  'other',
] as const;
export type Category = typeof CATEGORIES[number];
/** An exact duplicate is dismissed only as one of these (§4.9). */
export const EXACT_CATEGORIES: readonly Category[] = ['notDuplicate', 'other'];
export const MIN_NOTE = 10;

export type SamePersonAs = 'approver' | 'drafter';

export interface AnswerRow {
  id: string;
  rule: string;
  answer: Answer;
  category: Category | null;
  note: string;
  answeredBy: string;
  approverKind: string;
  credential: string;
  answeredAt: string | null;
  ruleVersion: string;
  samePerson: boolean;
  samePersonAs: SamePersonAs[];
  actionId: string;
  /** The documents as they were answered. */
  subject: string[];
}

export interface CanonicalEntry {
  fingerprint: string;
  rule: string;
  strength: string | null;
  subject: { schemaName: string; name: string }[];
  status: string;
  latestAnswer: string | null;
}

export interface CanonicalList {
  ruleVersion: string;
  counts: Record<string, Record<string, number>>;
  findings: CanonicalEntry[];
}

export interface ListChanges {
  /** Findings not in the signed list. */
  added: { fingerprint: string; rule: string; documents: string[] }[];
  /** Findings in the signed list that the period no longer has. */
  removed: { fingerprint: string; rule: string; documents: string[] }[];
  /** Findings whose status or latest answer moved. */
  changed: {
    fingerprint: string;
    rule: string;
    documents: string[];
    from: string;
    to: string;
  }[];
}

export interface SignOff {
  id: string;
  fromDate: string;
  toDate: string;
  note: string;
  signedBy: string;
  approverKind: string;
  credential: string;
  signedAt: string | null;
  ruleVersion: string;
  actionId: string;
  digest: string;
  list: CanonicalList;
  /** True when today's list differs from the one signed. */
  changedSince: boolean;
  changes?: ListChanges;
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const json = <T>(v: unknown, empty: T): T => {
  try {
    return v ? (JSON.parse(String(v)) as T) : empty;
  } catch {
    return empty;
  }
};

/** Every answer, by fingerprint, oldest first. */
export async function answersByFingerprint(
  fyo: Fyo
): Promise<Map<string, AnswerRow[]>> {
  const out = new Map<string, AnswerRow[]>();
  if (!fyo.schemaMap[CONTROL_FINDING_ANSWER]) return out;
  const rows = (await fyo.db.getAllRaw(CONTROL_FINDING_ANSWER, {
    fields: [
      'name',
      'fingerprint',
      'rule',
      'subject',
      'answer',
      'category',
      'note',
      'answeredBy',
      'approverKind',
      'credential',
      'ruleVersion',
      'samePerson',
      'samePersonAs',
      'actionId',
      'created',
    ],
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  for (const r of rows) {
    const fp = str(r.fingerprint);
    const list = out.get(fp) ?? [];
    list.push({
      id: str(r.name),
      rule: str(r.rule),
      answer: str(r.answer) as Answer,
      category: (str(r.category) || null) as Category | null,
      note: str(r.note),
      answeredBy: str(r.answeredBy),
      approverKind: str(r.approverKind),
      credential: str(r.credential),
      answeredAt: iso(r.created),
      ruleVersion: str(r.ruleVersion),
      samePerson: !!Number(r.samePerson),
      samePersonAs: json<SamePersonAs[]>(r.samePersonAs, []),
      actionId: str(r.actionId),
      subject: json<string[]>(r.subject, []),
    });
    out.set(fp, list);
  }
  return out;
}

export interface EarlierDismissal {
  fingerprint: string;
  answer: string;
  by: string;
  at: string | null;
  documents: string[];
}

/**
 * Status `dismissed` when the latest answer is a dismissal (an open
 * finding only: a resolved one stays resolved, the books having changed);
 * each finding's answer history; and, for a finding with no answer of its
 * own whose documents include a dismissed finding's documents of the same
 * rule, `facts.earlierDismissal` naming that dismissal (check 2: PINV-0118
 * joins {0110, 0113}, so the group's fingerprint is new and it is open).
 */
export function withAnswers<F extends Finding>(
  findings: F[],
  answers: Map<string, AnswerRow[]>
): (F & { answers: AnswerRow[] })[] {
  const dismissedByRule = new Map<string, EarlierDismissal[]>();
  for (const [fingerprint, list] of answers) {
    const last = list[list.length - 1];
    if (last?.answer !== 'dismissed') continue;
    const was = dismissedByRule.get(last.rule) ?? [];
    was.push({
      fingerprint,
      answer: last.id,
      by: last.answeredBy,
      at: last.answeredAt,
      documents: last.subject,
    });
    dismissedByRule.set(last.rule, was);
  }
  const earlier = (f: F): EarlierDismissal | undefined => {
    const names = new Set(f.subject.map((s) => s.name));
    return (dismissedByRule.get(f.rule) ?? [])
      .filter(
        (d) =>
          d.fingerprint !== f.fingerprint &&
          d.documents.length > 0 &&
          d.documents.every((n) => names.has(n))
      )
      // The latest dismissal by its time (verifier 237 r3a S4-1); answer ids
      // begin with the fingerprint, so they only break a tie.
      .sort(
        (a, b) =>
          (b.at ?? '').localeCompare(a.at ?? '') ||
          (a.answer < b.answer ? 1 : -1)
      )[0];
  };
  return findings.map((f) => {
    const own = answers.get(f.fingerprint) ?? [];
    const last = own[own.length - 1];
    const status =
      f.status === 'open' && last?.answer === 'dismissed'
        ? 'dismissed'
        : f.status;
    const e = own.length ? undefined : earlier(f);
    return {
      ...f,
      status,
      facts: e ? { ...f.facts, earlierDismissal: e } : f.facts,
      answers: own,
    } as F & { answers: AnswerRow[] };
  });
}

/** Keys sorted at every level: one encoding for one value. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v as Record<string, unknown>)
      .sort()
      .map(
        (k) =>
          `${JSON.stringify(k)}:${canonicalJson(
            (v as Record<string, unknown>)[k]
          )}`
      )
      .join(',')}}`;
  return JSON.stringify(v ?? null);
}

export function canonicalList(
  findings: (Finding & { answers?: AnswerRow[] })[],
  counts: Record<string, Record<string, number>>,
  ruleVersion: string
): CanonicalList {
  return {
    ruleVersion,
    counts,
    findings: [...findings]
      .sort((a, b) =>
        a.fingerprint < b.fingerprint
          ? -1
          : a.fingerprint > b.fingerprint
          ? 1
          : 0
      )
      .map((f) => ({
        fingerprint: f.fingerprint,
        rule: f.rule,
        strength: f.strength ?? null,
        subject: f.subject.map((s) => ({
          schemaName: s.schemaName,
          name: s.name,
        })),
        status: f.status,
        latestAnswer: f.answers?.length
          ? f.answers[f.answers.length - 1].id
          : null,
      })),
  };
}

export const digestOf = (list: CanonicalList): string =>
  createHash('sha256').update(canonicalJson(list)).digest('hex');

/** What moved between a signed list and today's. */
export function changesBetween(
  signed: CanonicalList,
  now: CanonicalList
): ListChanges {
  const docs = (e: CanonicalEntry) => e.subject.map((s) => s.name);
  const was = new Map(signed.findings.map((e) => [e.fingerprint, e]));
  const is = new Map(now.findings.map((e) => [e.fingerprint, e]));
  const brief = (e: CanonicalEntry) => ({
    fingerprint: e.fingerprint,
    rule: e.rule,
    documents: docs(e),
  });
  return {
    added: now.findings.filter((e) => !was.has(e.fingerprint)).map(brief),
    removed: signed.findings.filter((e) => !is.has(e.fingerprint)).map(brief),
    changed: now.findings
      .filter((e) => {
        const w = was.get(e.fingerprint);
        return (
          w && (w.status !== e.status || w.latestAnswer !== e.latestAnswer)
        );
      })
      .map((e) => ({
        ...brief(e),
        from: was.get(e.fingerprint)!.status,
        to: e.status,
      })),
  };
}

/** The period's sign-offs (exactly this from and to), newest first. */
export async function signOffsFor(
  fyo: Fyo,
  fromDate: string,
  toDate: string,
  now: CanonicalList,
  digest: string
): Promise<SignOff[]> {
  if (!fyo.schemaMap[CONTROL_SIGN_OFF]) return [];
  const rows = (await fyo.db.getAllRaw(CONTROL_SIGN_OFF, {
    fields: [
      'name',
      'fromDate',
      'toDate',
      'note',
      'digest',
      'list',
      'signedBy',
      'approverKind',
      'credential',
      'ruleVersion',
      'actionId',
      'created',
    ],
    filters: { fromDate, toDate },
  })) as Record<string, unknown>[];
  rows.sort((a, b) => Number(b.name) - Number(a.name));
  return rows.map((r) => {
    const list = json<CanonicalList>(r.list, {
      ruleVersion: '',
      counts: {},
      findings: [],
    });
    const changedSince = str(r.digest) !== digest;
    return {
      id: str(r.name),
      fromDate: str(r.fromDate),
      toDate: str(r.toDate),
      note: str(r.note),
      signedBy: str(r.signedBy),
      approverKind: str(r.approverKind),
      credential: str(r.credential),
      signedAt: iso(r.created),
      ruleVersion: str(r.ruleVersion),
      actionId: str(r.actionId),
      digest: str(r.digest),
      list,
      changedSince,
      ...(changedSince ? { changes: changesBetween(list, now) } : {}),
    };
  });
}

// ------------------------------------------------------------ the writes

export interface Who {
  approverId: string;
  approverKind: 'human' | 'delegate';
  /** `owner`, or the named approver's credential id. */
  credential: string;
}

export function refuseDelegate(who: Who, what: string) {
  if (who.approverKind === 'delegate')
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${what} is a person's, not a Delegate's. Nothing was recorded.`,
      { field: 'approverKind', reason: 'NEEDS_PERSON' }
    );
}

/**
 * Who approved or drafted (as a person) each subject document: approvers by
 * name and, for a person's approval, by the credential that decided it
 * (`owner` when none is stored), so the same key is the same person whatever
 * name it gave (verifier 237 r3a S2-1).
 */
async function signersOf(
  fyo: Fyo,
  subject: { schemaName: string; name: string }[]
): Promise<{
  approvers: Set<string>;
  approverCredentials: Set<string>;
  drafters: Set<string>;
}> {
  const approvers = new Set<string>();
  const approverCredentials = new Set<string>();
  const drafters = new Set<string>();
  for (const d of subject) {
    const singles = (await fyo.db.getAllRaw('AgentApproval', {
      fields: [
        'status',
        'approverId',
        'approverKind',
        'approverCredential',
        'draftedBy',
      ],
      filters: { referenceType: d.schemaName, referenceName: d.name },
    })) as Record<string, unknown>[];
    const items = fyo.schemaMap.AgentApprovalBatchItem
      ? ((await fyo.db.getAllRaw('AgentApprovalBatchItem', {
          fields: ['batch'],
          filters: { referenceType: d.schemaName, referenceName: d.name },
        })) as Record<string, unknown>[])
      : [];
    const batches: Record<string, unknown>[] = [];
    for (const i of items)
      batches.push(
        ...((await fyo.db.getAllRaw('AgentApprovalBatch', {
          fields: [
            'status',
            'approverId',
            'approverKind',
            'approverCredential',
            'draftedBy',
          ],
          filters: { name: str(i.batch) },
        })) as Record<string, unknown>[])
      );
    for (const a of [...singles, ...batches]) {
      if (str(a.status) === 'approved' && str(a.approverId)) {
        approvers.add(str(a.approverId));
        if (str(a.approverKind) === 'human')
          approverCredentials.add(str(a.approverCredential) || 'owner');
      }
      // A person's draft carries their name; an agent's leaves it empty.
      if (str(a.draftedBy)) drafters.add(str(a.draftedBy));
    }
  }
  return { approvers, approverCredentials, drafters };
}

export async function nextAnswerName(fyo: Fyo, fingerprint: string) {
  const rows = (await fyo.db.getAllRaw(CONTROL_FINDING_ANSWER, {
    fields: ['name'],
    filters: { fingerprint },
  })) as Record<string, unknown>[];
  return `${fingerprint}-${String(rows.length + 1).padStart(4, '0')}`;
}

export interface FindingRead {
  findings: (Finding & { answers: AnswerRow[] })[];
  list: CanonicalList;
  digest: string;
  ruleVersion: string;
}

/**
 * Dismiss a finding, or take a dismissal back. `read` gives the period's
 * findings with their answers (the log's own read), so the fingerprint is
 * checked against the books as they are now.
 */
export async function answerFinding(
  fyo: Fyo,
  input: {
    fromDate: string;
    toDate: string;
    fingerprint: string;
    answer: Answer;
    category?: Category | null;
    note: string;
  } & Who,
  read: () => Promise<FindingRead>
): Promise<{
  fingerprint: string;
  status: string;
  answer: AnswerRow;
}> {
  refuseDelegate(input, 'Dismissing a control finding');
  // #95 (lead r93 answer 5): the owner key answers in the owner's name only
  // (verifier 237 r3a S2-1).
  await assertDeciderName(fyo, input.credential, input);
  const note = input.note.trim();
  if (note.length < MIN_NOTE)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `note: say why, in at least ${MIN_NOTE} characters. Nothing was recorded.`,
      {
        field: 'note',
        issues: [{ field: 'note', message: `at least ${MIN_NOTE} characters` }],
      }
    );
  return await withDbTransaction(fyo, async () => {
    const { findings, ruleVersion } = await read();
    const f = findings.find((x) => x.fingerprint === input.fingerprint);
    if (!f)
      throw new AgentToolError(
        'NOT_FOUND',
        `No control finding ${input.fingerprint} from ${input.fromDate} to ${input.toDate}: the books may have changed. Read the findings again. Nothing was recorded.`,
        { field: 'fingerprint', reason: 'FINDING_NOT_FOUND' }
      );
    const category =
      input.answer === 'dismissed' ? input.category ?? null : null;
    if (input.answer === 'dismissed') {
      if (f.status !== 'open')
        throw new AgentToolError(
          'BUSINESS_RULE_VIOLATION',
          `This finding is ${f.status}, not open: only an open finding is dismissed. Nothing was recorded.`,
          { field: 'answer', reason: 'NOT_OPEN', status: f.status }
        );
      if (!category)
        throw new AgentToolError(
          'VALIDATION_ERROR',
          `category: say what kind of answer it is (${CATEGORIES.join(
            ', '
          )}). Nothing was recorded.`,
          {
            field: 'category',
            issues: [{ field: 'category', message: 'required' }],
          }
        );
      if (f.strength === 'exact' && !EXACT_CATEGORIES.includes(category))
        throw new AgentToolError(
          'BUSINESS_RULE_VIOLATION',
          `An exact duplicate is dismissed as ${EXACT_CATEGORIES.join(
            ' or '
          )} only. Nothing was recorded.`,
          {
            field: 'category',
            reason: 'CATEGORY_NOT_ALLOWED',
            allowed: [...EXACT_CATEGORIES],
          }
        );
    } else if (f.status !== 'dismissed')
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `This finding isn't dismissed, so there is nothing to take back. Nothing was recorded.`,
        { field: 'answer', reason: 'NOTHING_TO_UNDO', status: f.status }
      );
    const { approvers, approverCredentials, drafters } = await signersOf(
      fyo,
      f.subject
    );
    const samePersonAs: SamePersonAs[] = [
      ...(approvers.has(input.approverId) ||
      approverCredentials.has(input.credential)
        ? (['approver'] as const)
        : []),
      ...(drafters.has(input.approverId) ? (['drafter'] as const) : []),
    ];
    const documents = f.subject.map((s) => s.name);
    const actionId = await recordApproverAction(fyo, {
      action: 'answer_control_finding',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: note,
      detail: {
        fingerprint: f.fingerprint,
        rule: f.rule,
        documents,
        answer: input.answer,
        category,
        fromDate: input.fromDate,
        toDate: input.toDate,
        samePersonAs,
        credential: input.credential,
      },
    });
    const name = await nextAnswerName(fyo, f.fingerprint);
    const doc = fyo.doc.getNewDoc(
      CONTROL_FINDING_ANSWER,
      {
        name,
        fingerprint: f.fingerprint,
        rule: f.rule,
        subject: JSON.stringify(documents),
        answer: input.answer,
        category,
        note,
        fromDate: input.fromDate,
        toDate: input.toDate,
        answeredBy: input.approverId,
        approverKind: input.approverKind,
        credential: input.credential,
        ruleVersion,
        samePerson: samePersonAs.length > 0,
        samePersonAs: JSON.stringify(samePersonAs),
        actionId,
      } as DocValueMap,
      false
    );
    await doc.sync();
    return {
      fingerprint: f.fingerprint,
      status: input.answer === 'dismissed' ? 'dismissed' : 'open',
      answer: {
        id: name,
        rule: f.rule,
        answer: input.answer,
        category,
        note,
        answeredBy: input.approverId,
        approverKind: input.approverKind,
        credential: input.credential,
        answeredAt: iso(doc.created),
        ruleVersion,
        samePerson: samePersonAs.length > 0,
        samePersonAs,
        actionId,
        subject: documents,
      },
    };
  });
}

/** Sign off a period's review: what the person saw, as its digest. */
export async function signOffPeriod(
  fyo: Fyo,
  input: {
    fromDate: string;
    toDate: string;
    note: string;
    digest: string;
  } & Who,
  read: () => Promise<FindingRead>
): Promise<{ signOff: Omit<SignOff, 'changedSince' | 'changes'> }> {
  refuseDelegate(input, 'Signing off a review');
  await assertDeciderName(fyo, input.credential, input);
  const note = input.note.trim();
  if (!note)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      'note: say what you reviewed. Nothing was recorded.',
      { field: 'note', issues: [{ field: 'note', message: 'required' }] }
    );
  return await withDbTransaction(fyo, async () => {
    const { list, digest, ruleVersion } = await read();
    if (digest !== input.digest)
      throw new AgentToolError(
        'CONFLICT',
        'The findings changed since you looked: read them again, then sign off. Nothing was recorded.',
        { field: 'digest', reason: 'FINDINGS_CHANGED', digest }
      );
    const actionId = await recordApproverAction(fyo, {
      action: 'sign_off_control_findings',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: note,
      detail: {
        fromDate: input.fromDate,
        toDate: input.toDate,
        digest,
        counts: list.counts,
        credential: input.credential,
      },
    });
    const doc = fyo.doc.getNewDoc(
      CONTROL_SIGN_OFF,
      {
        fromDate: input.fromDate,
        toDate: input.toDate,
        note,
        digest,
        list: canonicalJson(list),
        signedBy: input.approverId,
        approverKind: input.approverKind,
        credential: input.credential,
        ruleVersion,
        actionId,
      } as DocValueMap,
      false
    );
    await doc.sync();
    return {
      signOff: {
        id: str(doc.name),
        fromDate: input.fromDate,
        toDate: input.toDate,
        note,
        signedBy: input.approverId,
        approverKind: input.approverKind,
        credential: input.credential,
        signedAt: iso(doc.created),
        ruleVersion,
        actionId,
        digest,
        list,
      },
    };
  });
}
