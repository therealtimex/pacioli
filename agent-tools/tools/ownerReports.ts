/**
 * Issue 308: the morning's report of new control findings, and that the owner
 * was given it. A scheduled run reads and tells, no more: it requests,
 * discards, cancels and dismisses nothing (plugin/templates HEARTBEAT.md).
 */
import type { Fyo } from 'fyo';
import { companyTodaySync } from 'models/companyTimeZone';
import {
  filingChoiceOf,
  filingPeriods,
  savedFiling,
} from 'models/taxFilingChoices';
import { ModelNameEnum } from 'models/types';
import { companyCopy } from '../companyCopy';
import { formatUnits, parseUnits, ZERO } from '../decimal';
import {
  isNew,
  LINE,
  PaidTogether,
  paidTogether,
  readFindings,
  stillOpen,
  Told,
  TellOwner,
  tellOwner,
  wasGiven,
  worseSince,
} from '../controls/morning';
import { Facts, messageOf, NOT_CHECKED, typed } from '../controls/morningWords';
import { whichCopy } from '../controls/whichCopy';
import {
  confirmTold,
  dayOf,
  giveOut,
  isGivenToday,
  lastReport,
  noticesOf,
  NoticePlace,
  NoticeThing,
} from '../ownerNotices';
import { openPeriods } from '../recurring/openPeriods';
import {
  newRecurring,
  recurringThings,
  recurringWords,
} from '../recurring/openWords';
import { InferShape, s, writeFields } from '../spec';
import type { WriteTool } from '../types';
import type { RecurringOpenTemplate } from '../viewTypes';
import { serialized } from '../writeQueue';
import { partyStatement } from './partyStatement';

const KIND = 'controlFinding' as const;
/** How many are named after the first, of those that may be paid twice. */
const NAMED = 3;
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

type Read =
  | { is: 'off' }
  | { is: 'failed'; tell: TellOwner; error: unknown }
  | {
      is: 'read';
      tell: TellOwner;
      found: Told[];
      /** Recurring documents that weren't entered: with `all` only. */
      recurring: RecurringOpenTemplate[];
    };

/** What the owner wants to hear of; null: nothing, or this is a copy. */
async function wanted(fyo: Fyo): Promise<TellOwner | null> {
  const copy = await companyCopy(fyo);
  return copy.mark || copy.undecided ? null : await tellOwner(fyo);
}

/** Before the write's turn, so that the queue isn't held for all of it. */
async function readFirst(fyo: Fyo): Promise<Read> {
  const tell = await serialized(() => wanted(fyo));
  if (!tell) return { is: 'off' };
  try {
    const found = await readFindings(fyo, tell.what);
    const recurring =
      tell.what === 'all' ? await serialized(() => openPeriods(fyo)) : [];
    return { is: 'read', tell, found, recurring };
  } catch (error) {
    return { is: 'failed', tell, error };
  }
}

/** The bill's number as its supplier gave it. */
async function numberOf(fyo: Fyo, bill: string): Promise<string> {
  const S = ModelNameEnum.PurchaseInvoice;
  const fields = ['supplierReference', 'invoiceSeries', 'invoiceNumber'].filter(
    (f) => fyo.schemaMap[S]?.fields.some((x) => x.fieldname === f)
  );
  const [r] = (await fyo.db.getAllRaw(S, {
    fields,
    filters: { name: bill },
  })) as Record<string, unknown>[];
  const eInvoice = [str(r?.invoiceSeries), str(r?.invoiceNumber)]
    .filter(Boolean)
    .join(' ');
  return typed(eInvoice || r?.supplierReference, 40);
}

/** The VAT or GST period of the day, once it is over; else null. */
async function periodOver(fyo: Fyo, day: string): Promise<Facts['taxReturn']> {
  const choice = filingChoiceOf(fyo);
  if (!choice) return null;
  const month = day.slice(0, 7);
  const { stretches } = await savedFiling(fyo);
  // Not saved yet: the month is the shortest it can be.
  const { from, to } = filingPeriods(stretches, month, month)[0] ?? {
    from: month,
    to: month,
  };
  return to < companyTodaySync(fyo).slice(0, 7)
    ? { name: choice === 'vatFrequency' ? 'VAT' : 'GST', from, to }
    : null;
}

/**
 * Money with the supplier for no bill, if it is as much as the copy and what
 * is still open on the bill that stays: less can be that bill's own payment.
 */
async function onAccountWith(
  fyo: Fyo,
  copy: { name: string; party: string },
  stays: string
): Promise<Facts['onAccount']> {
  const today = companyTodaySync(fyo);
  const { ageing, currency } = await partyStatement(fyo, {
    party: copy.party,
    fromDate: today,
    toDate: today,
    side: 'payable',
  });
  const unitsOf = (m?: { store: string }) => parseUnits(m?.store) ?? ZERO;
  // What the company owes is more than zero, what it paid ahead less.
  const held = -unitsOf(ageing.onAccount);
  const open = unitsOf(ageing.items.find((i) => i.name === stays)?.outstanding);
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['baseGrandTotal'],
    filters: { name: copy.name },
  })) as { baseGrandTotal: unknown }[];
  const its = parseUnits(row?.baseGrandTotal) ?? ZERO;
  return its > ZERO && held >= its + open
    ? { amount: formatUnits(held), currency }
    : null;
}

async function factsOf(fyo: Fyo, t: Told): Promise<Facts> {
  const f = t.finding;
  const live = f.subject.filter(
    (d) => d.state === 'draft' || d.state === 'posted'
  );
  if (t.line === LINE.paymentsAlike) {
    const lines = (await fyo.db.getAllRaw('BankStatementLine', {
      fields: ['payment'],
      filters: {
        payment: ['in', live.map((d) => d.name)],
        status: 'Reconciled',
      } as never,
    })) as { payment: string }[];
    const matched = new Set(lines.map((l) => l.payment)).size;
    return {
      number: '',
      which: null,
      bank: { matched, of: live.length },
      taxReturn: null,
      onAccount: null,
    };
  }
  const isSame =
    t.line === LINE.sameBillPosted || t.line === LINE.sameBillDraft;
  const which = isSame ? await whichCopy(fyo, f) : null;
  const copy = which?.copy && live.find((d) => d.name === which.copy);
  return {
    number:
      isSame || t.line === LINE.sameBillBothPaid
        ? await numberOf(fyo, which?.stays ?? live[0].name)
        : '',
    which,
    bank: null,
    taxReturn: copy ? await periodOver(fyo, copy.date) : null,
    onAccount:
      copy && which?.ask === null && !which.isDraft
        ? await onAccountWith(fyo, copy, which.stays)
        : null,
  };
}

/** Findings 8 and 9 of one entry are one thing to the owner. */
function once(told: Told[]): Told[] {
  const unsupported = new Set(
    told
      .filter((t) => t.line === LINE.noSupport)
      .map((t) => t.finding.subject[0].name)
  );
  return told.filter(
    (t) =>
      t.line !== LINE.unusualPair || !unsupported.has(t.finding.subject[0].name)
  );
}

export const takeNewFindingsTool: WriteTool = {
  name: 'take_new_findings',
  kind: 'write',
  description:
    'Issue 308: the control findings (get_control_findings) that the owner wasn’t told of yet, as one finished message, at most one report a day (a new `idempotencyKey` each day: yesterday’s gives yesterday’s report again). For the scheduled task each working morning; an owner who asks "anything new?" may get it too, and it is then that day’s report. Only the owner turns it on (Month end, Control findings). `status`: `report`, with `report` (its number), `message`, `findings` (how many), `recurring` (issue 308: how many recurring documents with a period that nobody billed or booked, or that an agent ended; only when the owner chose all) and `proposal` (`cancel` or `discard` with `schemaName` and `name`, or null: the message asks a question, or has only recurring documents, whose way out is on Home); `off`, the owner didn’t turn it on, or this file is a copy; `nothing`, there is nothing new; with `givenToday` (a number) it isn’t that: today’s report was given already, and what is new since then comes in the next one, so don’t say that nothing is new; `alreadyGiven`, today’s report was given to an agent and isn’t confirmed: it may be on its way, so say nothing; `notChecked`, the check failed: give the owner `message`, since silence means that nothing is new. For a report: call confirm_owner_told with its number, then answer with `message` exactly as it is, as your whole answer: nothing before or after it, not translated, not shortened. In a scheduled run answer HEARTBEAT_OK to `off`, `nothing` and `alreadyGiven`. A report that nobody confirms is given again the next day. This writes only what was given out. It requests, discards, cancels, approves and dismisses nothing, and neither do you in a scheduled run. After the owner’s yes to a proposal, read the finding again first (still open, and nothing new on the copy), then request_approval { action: "cancel" } or discard_draft as usual. After the owner’s answer to a question, do only what they then ask for, each step approved as usual. Money that went out twice is with the supplier: ask the owner how they want it back, and never cancel a payment on your own reading.',
  input: s.object({ ...writeFields }),
  readFirst: ({ fyo }) => readFirst(fyo),
  async run({ fyo }, input: { agentId: string }, _call, before) {
    const read = before as Read;
    const now = new Date();
    // Asked again: it can have been turned off, or changed, since the read.
    const tell = await wanted(fyo);
    if (read.is === 'off' || tell?.what !== read.tell.what)
      return { result: { status: 'off' } };
    const { language } = tell;
    const notices = await noticesOf(fyo, KIND);
    const last = lastReport(fyo, notices.values());
    if (isGivenToday(fyo, last, now))
      return {
        // Nothing was compared: "nothing is new" would be a claim.
        result: last!.confirmed
          ? { status: 'nothing', givenToday: last!.report }
          : { status: 'alreadyGiven' },
      };
    if (read.is === 'failed') {
      // eslint-disable-next-line no-console
      console.error('[pacioli] take_new_findings: not checked', read.error);
      return {
        result: { status: 'notChecked', message: NOT_CHECKED[language] },
      };
    }
    const fresh = read.found.filter((t) => isNew(t, notices));
    const byName = (told: Told[]) =>
      new Set(
        told
          .filter((t, i) => i === 0 || t.line <= LINE.billsAlikePosted)
          .slice(0, NAMED + 1)
      );
    const asked = byName(once(fresh));
    const open = await stillOpen(fyo, fresh, (t) => asked.has(t));
    // A period answered or drafted since the read is said once more, no harm.
    const recurring = newRecurring(read.recurring, notices);
    if (!open.length && !recurring.length)
      return { result: { status: 'nothing' } };

    const [first = null, ...others] = once(open);
    const named = others
      .filter((t) => t.line <= LINE.billsAlikePosted)
      .slice(0, NAMED);
    const counted = others.filter((t) => !named.includes(t));
    const facts = first && (await factsOf(fyo, first));
    const together = new Map<Told, PaidTogether | null>();
    for (const t of [...(first ? [first] : []), ...named]) {
      const paid = worseSince(t, notices)?.paid;
      if (paid?.length) together.set(t, await paidTogether(fyo, paid));
    }
    const message = messageOf(
      {
        first,
        facts,
        named,
        counted,
        recurring: recurringWords(
          recurring,
          notices,
          companyTodaySync(fyo),
          language
        ),
        last,
        isAgain:
          open.some((t) => wasGiven(t, notices)) ||
          recurringThings(recurring).some(
            ({ key }) => notices.get(key)?.state === 'given'
          ),
        since: (t) => {
          const worse = worseSince(t, notices);
          return (
            worse && {
              ...worse,
              together: together.get(t),
              day: dayOf(fyo, worse.givenAt),
            }
          );
        },
      },
      language
    );
    const report = await giveOut(
      fyo,
      KIND,
      notices,
      [
        ...open.map((t): NoticeThing & { place: NoticePlace } => ({
          ...t.thing,
          place:
            t === first
              ? 'first'
              : named.includes(t)
              ? 'named'
              : counted.includes(t)
              ? 'counted'
              : null,
        })),
        ...recurringThings(recurring),
      ],
      { agentId: input.agentId, now }
    );
    const which = facts?.which;
    return {
      result: {
        status: 'report',
        report,
        message,
        findings: (first ? 1 : 0) + others.length,
        ...(recurring.length ? { recurring: recurring.length } : {}),
        proposal:
          which?.ask === null
            ? {
                action: which.isDraft ? 'discard' : 'cancel',
                schemaName: ModelNameEnum.PurchaseInvoice,
                name: which.copy,
              }
            : null,
      },
    };
  },
};

const confirmInput = s.object({
  ...writeFields,
  report: s.string({
    max: 100,
    description: 'The number of the report, from take_new_findings.',
  }),
});

export const confirmOwnerToldTool: WriteTool = {
  name: 'confirm_owner_told',
  kind: 'write',
  description:
    'Issue 308: the owner is given this report (take_new_findings), so its findings aren’t told again. "Told" means handed to the owner: in a scheduled run, just before the message is your answer; while you work with the owner, after you showed it to them. Never confirm a report that you won’t give them, word for word, in this answer. `confirmed`: how many findings that settled; 0 changes nothing, and `why` says it: `confirmedAlready`, or `notTheLast` (`last`: the number of the one that counts, or null).',
  input: confirmInput,
  async run({ fyo }, input: InferShape<typeof confirmInput.shape>) {
    return { result: await confirmTold(fyo, input.report, new Date()) };
  },
};
