/**
 * Issue 432: an approved payment on a foreign invoice that Frappe Books
 * recorded a payment on, when less is left than the approver was shown.
 *
 * Such a payment may take more than about what is left, as that is only an
 * estimate: the page warns, and a person who knows better approves. But one who
 * approved before the update to v0.4.78 saw all of the invoice as open, and one
 * who approved before another payment was posted saw more than there is now. So
 * posting asks once more when the payment takes more than is left and the
 * approval is older than the last thing that made it less: the update, or an
 * entry on the invoice. What was approved together in a batch was shown
 * together, so its own entries don't count.
 *
 * The new request's page says what is left, and once it is approved it posts.
 * Nothing here is stored or signed, and it lets nothing through. Every other
 * document, and an entry on an invoice without such a payment, is as before.
 */
import type { Fyo } from 'fyo';
import {
  foreignInvoicePosition,
  isForeignCurrencyDoc,
} from 'models/baseModels/Invoice/foreignInvoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { documentContentOf } from './approvals';
import { AgentToolError } from './errors';
import { moneyToString } from './money';
import { StaleWhy, whyFields, whyWords } from './staleCause';
import { canonical } from './store';

/** The patch that ran with the update to v0.4.78 (backend/patches). */
const WARNS_SINCE = 'returnsWorked426';

type Row = Record<string, unknown>;

/** A request, alone or in a batch (`id`: the batch's). */
export interface AskedToPay {
  id: string;
  status: string;
  action: string;
  schemaName: string;
  name: string;
  snapshot: Record<string, unknown>;
  decidedAt: string | null;
}

/** What the entry pays of each foreign invoice, by its signed content. */
function paysOf(fyo: Fyo, snapshot: Record<string, unknown>) {
  const money = (v: unknown) => fyo.pesa(String(v || 0));
  const pays = new Map<string, { type: string; of: string; sum: Money }>();
  for (const line of (documentContentOf(snapshot)?.accounts ?? []) as Row[]) {
    if (
      !line.referenceName ||
      line.fxAdjustment ||
      !isForeignCurrencyDoc(fyo, line.currency)
    )
      continue;
    const [type, of] = [String(line.referenceType), String(line.referenceName)];
    const net = money(line.foreignCredit).sub(money(line.foreignDebit));
    const key = `${type}:${of}`;
    pays.set(key, {
      type,
      of,
      sum: (pays.get(key)?.sum ?? money(0)).add(
        type === ModelNameEnum.SalesInvoice ? net : net.neg()
      ),
    });
  }
  return [...pays.values()].filter(({ sum }) => sum.isPositive());
}

/**
 * Whether something came after the approval. One dated after now is from a
 * clock that was ahead: every new approval would be before it, so the owner
 * would be asked again and again. It is no reason.
 */
export const isLater = (at: unknown, than: string) => {
  const time = Date.parse(String(at ?? ''));
  return time > Date.parse(than) && time <= Date.now();
};

/** The live entries posted since that paid some of the invoice, and how much. */
async function paidSince(
  fyo: Fyo,
  { id, name, decidedAt }: AskedToPay,
  invoice: { type: string; of: string }
): Promise<{ entries: string[]; sum: Money }> {
  const money = (v: unknown) => fyo.pesa(String(v || 0));
  const none = { entries: [], sum: money(0) };
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'foreignDebit', 'foreignCredit'],
    filters: {
      referenceType: invoice.type,
      referenceName: invoice.of,
      fxAdjustment: false,
    },
  })) as Row[];
  const parents = [...new Set(lines.map((line) => String(line.parent)))].filter(
    (parent) => parent !== name
  );
  if (!parents.length) return none;
  const together = new Set(
    id.startsWith('APB-')
      ? (
          (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
            fields: ['referenceName', 'referenceType'],
            filters: { batch: id },
          })) as Row[]
        )
          .filter((i) => i.referenceType === ModelNameEnum.JournalEntry)
          .map((i) => String(i.referenceName))
      : []
  );
  const live = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name'],
    filters: {
      name: ['in', parents],
      submitted: true,
      cancelled: false,
    } as never,
  })) as { name: string }[];
  const posted = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'created'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', live.map((entry) => entry.name)],
    } as never,
  })) as Row[];
  const since = new Set(
    posted
      .filter((row) => isLater(row.created, decidedAt!))
      .map((row) => String(row.referenceName))
      .filter((entry) => !together.has(entry))
  );
  const sum = lines
    .filter((line) => since.has(String(line.parent)))
    .reduce(
      (all, line) =>
        all.add(money(line.foreignCredit)).sub(money(line.foreignDebit)),
      money(0)
    );
  return {
    entries: [...since].sort(),
    sum: invoice.type === ModelNameEnum.SalesInvoice ? sum : sum.neg(),
  };
}

/** What it takes more than is left of, as that is less than at `asked.at`. */
async function lessLeft(
  fyo: Fyo,
  asked: AskedToPay & { at: string }
): Promise<StaleWhy | null> {
  for (const { type, of, sum } of paysOf(fyo, asked.snapshot)) {
    const position = await foreignInvoicePosition(fyo, type, of, asked.name);
    const old = position?.old;
    if (!position || !old) continue;
    const zero = sum.sub(sum);
    const rest = old.before.foreign.sub(old.paidForeign);
    const now = rest.isPositive() ? rest : zero;
    if (!sum.gt(now)) continue;
    const [update] = (await fyo.db.getAllRaw(ModelNameEnum.PatchRun, {
      fields: ['created'],
      filters: { name: WARNS_SINCE },
    })) as Row[];
    const uncounted = isLater(update?.created, asked.at);
    const since = await paidSince(fyo, asked, { type, of });
    if (!uncounted && !since.sum.isPositive()) continue;
    const then = (uncounted ? old.before.foreign : rest).add(since.sum);
    return {
      cause: uncounted ? 'LESS_LEFT_COUNTED' : 'LESS_LEFT_POSTED',
      left: {
        schemaName: type,
        name: of,
        currency: position.currency,
        before: moneyToString(then.isPositive() ? then : zero),
        now: moneyToString(now),
        pays: moneyToString(sum),
        by: uncounted ? old.payments : since.entries,
      },
    };
  }
  return null;
}

/**
 * Why an approved payment has to be asked for again though it posts what was
 * approved, or null. The page of one that waits says what is left.
 */
export async function lessLeftStop(
  fyo: Fyo,
  asked: AskedToPay
): Promise<StaleWhy | null> {
  const { status, action, schemaName, decidedAt } = asked;
  return status === 'approved' &&
    action === 'submit' &&
    schemaName === ModelNameEnum.JournalEntry &&
    decidedAt
    ? lessLeft(fyo, { ...asked, at: decidedAt })
    : null;
}

/** An entry's content without the amounts that Pacioli works out. */
function asEntered(content: Record<string, unknown>) {
  const inner = documentContentOf(content);
  return canonical({
    ...inner,
    accounts: ((inner?.accounts ?? []) as Row[])
      .filter((l) => !l.isExchangeDifference && !l.heldTaxOf)
      .map((l) => {
        if (!l.currency) return l;
        const rest = { ...l };
        delete rest.debit;
        delete rest.credit;
        return rest;
      }),
  });
}

/**
 * Why an entry that nobody edited posts other amounts than were asked for, when
 * only the book value differs that it takes of an invoice with such a payment:
 * this version counts the payment, or an entry on the invoice was posted or
 * cancelled since. Words only.
 */
export async function leftCause(
  fyo: Fyo,
  asked: Omit<AskedToPay, 'action'> & { requestedAt: string | null },
  current: Record<string, unknown>
): Promise<StaleWhy | null> {
  const at = asked.decidedAt ?? asked.requestedAt;
  if (
    asked.schemaName !== ModelNameEnum.JournalEntry ||
    !at ||
    asEntered(asked.snapshot) !== asEntered(current)
  )
    return null;
  const less = await lessLeft(fyo, { ...asked, action: 'submit', at });
  if (less) return less;
  for (const { type, of, sum } of paysOf(fyo, asked.snapshot)) {
    const position = await foreignInvoicePosition(fyo, type, of, asked.name);
    if (!position?.old) continue;
    const { before, paidForeign, payments } = position.old;
    const rest = before.foreign.sub(paidForeign);
    const now = moneyToString(rest.isPositive() ? rest : sum.sub(sum));
    return {
      cause: 'LEFT_COUNTED_ANEW',
      left: {
        ...{ schemaName: type, name: of, currency: position.currency },
        ...{ now, pays: moneyToString(sum), by: payments },
      },
    };
  }
  return null;
}

/** The posting's refusal. */
export const lessLeftError = (
  why: StaleWhy,
  of: { schemaName: string; name: string },
  /** "Approval APR-0001". */
  what: string,
  posting: {
    by: 'agent' | 'person' | { till: string };
    details: Record<string, unknown>;
  }
) =>
  new AgentToolError(
    'APPROVAL_STALE',
    `Nothing was posted. ${of.schemaName} ${of.name} (${what}): ${whyWords(
      why
    )}. ${
      posting.by === 'agent'
        ? 'Ask for approval again (request_approval)'
        : 'Ask for approval again'
    }: the page says what is left now, and once it is approved it posts.`,
    { ...posting.details, ...whyFields(why) }
  );
