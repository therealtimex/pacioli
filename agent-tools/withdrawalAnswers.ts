/**
 * Issue 268, head 3: what a person says later of the money of a payment whose
 * approval was withdrawn. The withdrawal keeps what was said with it; each
 * answer is a signed act of its own, and the last one stands.
 *
 * It posts, approves and revives nothing. Nothing that decides on posting may
 * read it; it is for the warnings and the lists alone (the Lead's conditions,
 * gate-268/ANSWER-lead-head3.md). As it can take a warning away, one that
 * today's key didn't sign counts only where it adds one (`moneyNow`).
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { inOneRequest, keptInRequest } from 'models/requestReads';
import {
  assertApproverCompany,
  documentContentOf,
  getApproval,
  requireApproverToken,
} from './approvals';
import { getBatch, getBatchItems } from './batches';
import { formatUnits, parseUnits } from './decimal';
import { AgentToolError } from './errors';
import type { PasskeyColumns } from './passkeyDecision';
import { NO_PASSKEY_COLUMNS, passkeySigned } from './passkeyDecision';
import { bankAccounts, moneyMoved } from './ruleMoney';
import {
  ACTION_SIGNED_FIELDS,
  actionRowVerifies,
  APPROVER_ACTION,
  assertDeciderName,
  nextActionId,
  recordApproverAction,
} from './selfApproval';
import { assertCredentialLive, keyOf as approverKeyOf } from './signInEnd';
import type { MoneyAnswer, Withdrawal } from './withdrawals';
import { numberOf, OWNER, placeOf, withdrawalsIn } from './withdrawals';

/** The act's name in the approver's log. */
export const WITHDRAWAL_ANSWERED = 'withdrawal_answered';

/** `sent`: to this payee and in this amount, as it had been approved. */
export type LaterMoney = 'notSent' | 'sent' | 'sentOther';

interface Named {
  schemaName: string;
  name: string;
}

interface AnswerDetail {
  /** The number of the withdrawal it answers. */
  withdrawal: string;
  document: Named;
  money: LaterMoney;
  /** Of `sent`: the day on the bank's document. */
  on?: string;
  /**
   * What was posted for it. Of `sentOther`, none: not in the books yet. Of
   * `sent`: only one that is in the books on another day.
   */
  payments?: Named[];
  /** The sign-in it was answered with. */
  by: string;
}

export interface WithdrawalAnswer extends AnswerDetail {
  id: string;
  approverId: string;
  at: string | null;
  /** By today's key; another one can have been replaced, or never been. */
  isSigned: boolean;
}

export interface AnswerInput {
  approverId: string;
  approverKind: 'human' | 'delegate';
  /** The withdrawn approval on whose page it is said. */
  approval: string;
  document: Named;
  money: LaterMoney;
  on?: string;
  payments?: Named[];
}

const SAID: Record<LaterMoney, string> = {
  notSent: 'The money of the withdrawn payment was not sent.',
  sent: 'The money of the withdrawn payment was sent, as it had been approved.',
  sentOther:
    'The money of the withdrawn payment was sent in another amount or to another payee.',
};

const isSame = (a: Named, b: Named) =>
  a.schemaName === b.schemaName && a.name === b.name;

type Row = Record<string, unknown>;

function detailOf(json: unknown): AnswerDetail | null {
  try {
    const d = JSON.parse(String(json)) as AnswerDetail;
    return d.document && d.withdrawal && d.money in SAID ? d : null;
  } catch {
    return null;
  }
}

/** Every answer of the company, the newest first. */
export function withdrawalAnswersIn(fyo: Fyo): Promise<WithdrawalAnswer[]> {
  return keptInRequest(fyo, 'withdrawalAnswers', async () => {
    const rows = (await fyo.db.getAllRaw(APPROVER_ACTION, {
      fields: [...ACTION_SIGNED_FIELDS, 'created'],
      filters: { action: WITHDRAWAL_ANSWERED },
    })) as Row[];
    const key = approverKeyOf(fyo);
    return rows
      .flatMap((r): WithdrawalAnswer[] => {
        const detail = detailOf(r.detail);
        if (!detail) return [];
        const at = new Date(r.created as string);
        return [
          {
            ...detail,
            id: String(r.name),
            approverId: String(r.approverId),
            at: Number.isNaN(at.getTime()) ? null : at.toISOString(),
            isSigned: !!key && actionRowVerifies(key, r),
          },
        ];
      })
      .sort((a, b) => placeOf(b.id) - placeOf(a.id));
  });
}

/** The later answers to one document of a withdrawal, the newest first. */
export async function answersTo(
  fyo: Fyo,
  w: Withdrawal,
  of: Named
): Promise<WithdrawalAnswer[]> {
  const number = numberOf(w);
  if (!number) return [];
  return (await withdrawalAnswersIn(fyo)).filter(
    (a) => a.withdrawal === number && isSame(a.document, of)
  );
}

export interface MoneyNow {
  money: MoneyAnswer | 'sent';
  /** None: what was said with the withdrawal still stands. */
  answer?: WithdrawalAnswer;
}

/**
 * What stands of its money now; null: nobody was asked, none goes out. The last
 * signed answer, else the first one. Where that is "not sent", an unsigned one
 * after it that says otherwise counts: it adds a warning and takes none away.
 */
export async function moneyNow(
  fyo: Fyo,
  w: Withdrawal,
  of: Named
): Promise<MoneyNow | null> {
  const first = w.documents.find((d) => isSame(d, of))?.money;
  if (!first) return null;
  const all = await answersTo(fyo, w, of);
  const last = all.findIndex((a) => a.isSigned);
  const answer = all[last];
  const now = answer ? { money: answer.money, answer } : { money: first };
  if (now.money !== 'notSent') return now;
  const other = (last < 0 ? all : all.slice(0, last)).find(
    (a) => a.money !== 'notSent'
  );
  return other ? { money: other.money, answer: other } : now;
}

const refused = (field: string, reason: string, why: string) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', `${why} Nothing was saved.`, {
    field,
    reason,
  });
const invalid = (field: string, why: string) =>
  new AgentToolError(
    'VALIDATION_ERROR',
    `${field}: ${why} Nothing was saved.`,
    {
      field,
    }
  );

/** One answer. The same one again, by the same person, writes nothing. */
export function answerWithdrawal(
  ...args: Parameters<typeof answerNow>
): ReturnType<typeof answerNow> {
  return inOneRequest(args[0], () => answerNow(...args));
}

/**
 * What this call would record, with every check and nothing written; or the
 * answer that said the same before. `needsPasskey`: a passkey approved it.
 */
export async function meantAnswer(
  fyo: Fyo,
  /** The withdrawal's number, `APA-…`. */
  id: string,
  input: AnswerInput,
  /** `owner`, or the named approver's APC id, as for a decision. */
  credential: string
): Promise<
  { same: WithdrawalAnswer } | { detail: AnswerDetail; needsPasskey: boolean }
> {
  const w = (await withdrawalsIn(fyo)).find(
    (x) => numberOf(x) === id && x.approval === input.approval
  );
  if (!w)
    throw new AgentToolError(
      'NOT_FOUND',
      `Withdrawal "${id}" of approval "${input.approval}" does not exist`,
      { field: 'withdrawal' }
    );
  if (credential !== OWNER && !(w.isSigned && w.by === credential))
    throw refused(
      'withdrawal',
      'NOT_YOUR_WITHDRAWAL',
      `${w.approverId} withdrew it: only they or the owner can answer.`
    );
  const document = w.documents.find((d) => isSame(d, input.document));
  if (!document) throw invalid('document', `it isn't one that ${id} withdrew.`);
  if (!document.money)
    throw invalid('document', 'no money of yours goes out by it.');

  const { schemaName, name } = document;
  const detail: AnswerDetail = {
    withdrawal: id,
    document: { schemaName, name },
    money: input.money,
    ...(await restOf(fyo, w, input)),
    by: credential,
  };
  const last = (await answersTo(fyo, w, document)).find((a) => a.isSigned);
  if (last && last.approverId === input.approverId && saysSame(last, detail))
    return { same: last };
  const of = w.isBatch
    ? await getBatch(fyo, w.approval)
    : await getApproval(fyo, w.approval);
  return { detail, needsPasskey: !!of?.passkey };
}

async function answerNow(
  fyo: Fyo,
  id: string,
  input: AnswerInput,
  credential: string,
  passkey: PasskeyColumns = NO_PASSKEY_COLUMNS,
  device: string | null = null
): Promise<{ answer: WithdrawalAnswer; replayed: boolean }> {
  assertApproverCompany(fyo);
  await assertCredentialLive(fyo, credential, device);
  if (input.approverKind !== 'human')
    throw refused(
      'approverKind',
      'NEEDS_PERSON',
      'Only a person says whether money was sent, not a Delegate.'
    );
  await assertDeciderName(fyo, credential, input);
  const token = requireApproverToken(fyo);

  return await withDbTransaction(fyo, async () => {
    const meant = await meantAnswer(fyo, id, input, credential);
    if ('same' in meant) return { answer: meant.same, replayed: true };
    if (meant.needsPasskey && !passkey.passkey)
      throw new AgentToolError(
        'PASSKEY_REQUIRED',
        `Approval ${input.approval} was approved with a passkey, so this answer needs a passkey too. Nothing was saved.`,
        { field: 'passkey', approvalId: input.approval }
      );
    const actionId = await nextActionId(fyo);
    await recordApproverAction(
      fyo,
      {
        action: WITHDRAWAL_ANSWERED,
        approverId: input.approverId,
        approverKind: 'human',
        // Nobody types one: the answer is what the log shows beside the name.
        reason: SAID[input.money],
        detail: { ...meant.detail, ...passkeySigned(passkey) },
      },
      { id: actionId, token, rulesVersion: null, rulesHash: null },
      [],
      passkey
    );
    const answer = (await withdrawalAnswersIn(fyo)).find(
      (a) => a.id === actionId
    )!;
    return { answer, replayed: false };
  });
}

const saysSame = (a: AnswerDetail, b: AnswerDetail) =>
  a.by === b.by &&
  a.money === b.money &&
  a.on === b.on &&
  JSON.stringify(a.payments) === JSON.stringify(b.payments);

async function restOf(
  fyo: Fyo,
  w: Withdrawal,
  { document, money, on, payments }: AnswerInput
): Promise<Pick<AnswerDetail, 'on' | 'payments'>> {
  if (on !== undefined && money !== 'sent')
    throw invalid('on', 'only for money that was sent as approved.');
  if (payments && money === 'notSent')
    throw invalid('payments', 'only for money that was sent.');
  if (money === 'sent') {
    if (!on || !isValidDay(on))
      throw invalid('on', "say on which day it left, by the bank's document.");
    const today = await companyToday(fyo);
    const first = await firstDayOf(fyo, w, document);
    if (on > today || (first && on < first))
      throw invalid(
        'on',
        `it can't be after today (${today}) or more than a year before the payment's own date.`
      );
  }
  if (money === 'notSent') return {};
  const named = (payments ?? []).map(({ schemaName, name }) => ({
    schemaName,
    name,
  }));
  if (named.some((x, i) => named.findIndex((y) => isSame(x, y)) !== i))
    throw invalid('payments', 'name each one once.');
  const elsewhere = await namedElsewhere(fyo, w, document);
  for (const p of named) {
    const what = `${p.schemaName} ${p.name}`;
    if (elsewhere.some((x) => isSame(x, p)))
      throw refused(
        'payments',
        'NAMED_ALREADY',
        `${what} is named for another withdrawn payment already.`
      );
    if (!(await takesMoneyOut(fyo, p)))
      throw refused(
        'payments',
        'NOT_A_PAYMENT_OUT',
        `${what} isn't posted, or takes no money out of a bank or cash account.`
      );
  }
  return {
    ...(money === 'sent' ? { on } : {}),
    ...(money === 'sentOther' || named.length ? { payments: named } : {}),
  };
}

/** A year before the date that was approved; null when that isn't known. */
async function firstDayOf(
  fyo: Fyo,
  w: Withdrawal,
  of: Named
): Promise<string | null> {
  const its = w.isBatch
    ? (await getBatchItems(fyo, w.approval)).find((i) => isSame(i, of))
    : await getApproval(fyo, w.approval);
  const date = String(documentContentOf(its?.snapshot ?? {})?.date ?? '');
  const day = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return null;
  day.setUTCFullYear(day.getUTCFullYear() - 1);
  return day.toISOString().slice(0, 10);
}

const isValidDay = (v: string) => {
  const day = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === v;
};

/** By the answers that stand for other withdrawn payments. */
async function namedElsewhere(
  fyo: Fyo,
  w: Withdrawal,
  of: Named
): Promise<Named[]> {
  const out: Named[] = [];
  for (const x of await withdrawalsIn(fyo))
    for (const d of x.documents)
      if (
        d.money &&
        !(x.id === w.id && x.approval === w.approval && isSame(d, of))
      )
        out.push(...((await moneyNow(fyo, x, d))?.answer?.payments ?? []));
  return out;
}

/** At most so many are offered; any other can be named by its number. */
const OFFERED = 20;
/** So long before the withdrawn payment's own day one can be the same money. */
const DAYS_BEFORE = 31;

/**
 * What was posted from about the day of the withdrawn payment on, took money
 * out of a bank or cash account, and isn't named for another withdrawal: those
 * of the same payee first, then the newest. The person says which it was.
 */
export async function paymentsLike(
  fyo: Fyo,
  w: Withdrawal,
  of: Named & { posting: { party?: string | null }[] | null; date: string }
): Promise<(Named & { date: string; amount: string; party: string | null })[]> {
  const from = new Date(`${of.date}T00:00:00Z`).getTime();
  const banks = await bankAccounts(fyo);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: [
      ...['referenceType', 'referenceName', 'account', 'party', 'date'],
      ...['debit', 'credit'],
    ],
    filters: {
      reverted: false,
      referenceType: ['in', ['Payment', 'JournalEntry']],
      ...(Number.isNaN(from)
        ? {}
        : {
            date: [
              '>=',
              new Date(from - DAYS_BEFORE * 86_400_000)
                .toISOString()
                .slice(0, 10),
            ],
          }),
    },
  })) as Record<string, unknown>[];
  const elsewhere = await namedElsewhere(fyo, w, of);
  const parties = new Set((of.posting ?? []).flatMap((r) => r.party ?? []));
  const byDocument = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const key = JSON.stringify([r.referenceType, r.referenceName]);
    byDocument.set(key, [...(byDocument.get(key) ?? []), r]);
  }
  return [...byDocument]
    .flatMap(([key, its]) => {
      const [schemaName, name] = JSON.parse(key) as [string, string];
      const { out } = moneyMoved(its as { account: unknown }[], banks);
      if (
        !out ||
        out <= 0n ||
        elsewhere.some((x) => isSame(x, { schemaName, name }))
      )
        return [];
      const party = its.map((r) => r.party).find(Boolean);
      return [
        {
          ...{ schemaName, name, amount: formatUnits(out) },
          date: String(its[0].date).slice(0, 10),
          party: party ? String(party) : null,
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(parties.has(b.party ?? '')) -
          Number(parties.has(a.party ?? '')) || b.date.localeCompare(a.date)
    )
    .slice(0, OFFERED);
}

/** Posted, not cancelled, and out of any bank or cash account. */
export async function takesMoneyOut(fyo: Fyo, of: Named): Promise<boolean> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: {
      referenceType: of.schemaName,
      referenceName: of.name,
      reverted: false,
    },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const { out } = moneyMoved(rows, await bankAccounts(fyo));
  return out !== null && out > 0n;
}

/**
 * Whether the bank statement in Pacioli shows this payment, posted, exactly
 * once: one line matched to it, of its whole amount, and no other line of that
 * account with the same amount that isn't matched to something else.
 */
async function onStatementOnce(fyo: Fyo, of: Named): Promise<boolean> {
  if (!(await takesMoneyOut(fyo, of))) return false;
  const field = of.schemaName === 'Payment' ? 'payment' : 'journalEntry';
  const fields = ['account', 'amount', 'status', 'payment', 'journalEntry'];
  const its = (await fyo.db.getAllRaw('BankStatementLine', {
    fields,
    filters: { [field]: of.name, status: 'Reconciled' },
  })) as Row[];
  if (its.length !== 1) return false;
  const [{ account, amount }] = its;
  const units = parseUnits(String(amount));
  const posted = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: {
      ...{ referenceType: of.schemaName, referenceName: of.name },
      reverted: false,
    },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const { out } = moneyMoved(posted, await bankAccounts(fyo));
  if (units === null || out === null || units !== -out) return false;
  const like = (
    (await fyo.db.getAllRaw('BankStatementLine', {
      fields,
      filters: { account: account as string },
    })) as Row[]
  ).filter((r) => parseUnits(String(r.amount)) === units);
  return like.every(
    (r) => r.status === 'Reconciled' && (r.payment || r.journalEntry)
  );
}

/**
 * Whether money that may have been sent, or was in another way, still has to be
 * looked into. Of `sent` it says nothing: withdrawnMoney.ts knows the books.
 */
export async function isStillAsked(
  fyo: Fyo,
  now: MoneyNow | null,
  of: Named
): Promise<boolean> {
  // Posted, it can have been sent twice: only the bank statement tells.
  if (now?.money === 'unknown') return !(await onStatementOnce(fyo, of));
  if (now?.money !== 'sentOther') return false;
  const named = now.answer?.payments ?? [];
  if (!named.length) return true;
  // One of them cancelled since: open again.
  for (const p of named) if (!(await takesMoneyOut(fyo, p))) return true;
  return false;
}
