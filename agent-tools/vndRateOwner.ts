/**
 * Pacioli (#111, task vn11, a preview): the owner records documents' VND
 * rates on the VND rates page, for a company in Vietnam keeping its books in
 * another currency (models/regionalModels/vn/vndFigures.ts).
 *
 * `POST /api/approvals/settings` with `vndRates {method, sources?, rates}`,
 * the settings' owner gate. It writes the rows set_vnd_rates writes: a new
 * rate is a new VndRate row, nothing is overwritten, nothing is posted.
 *
 * - `method`: one rate for both directions, or one for money in and one for
 *   money out (Circular 133 Art. 52 and Circular 99 account 413 allow one).
 *   The owner's choice, never ours: kept in the save's AuditRecord, and the
 *   page offers it again next time. With two, a document that has no side of
 *   its own (a journal entry) needs the owner's `side`. A change of
 *   recorded rates gives no method, and leaves the choice as it was.
 * - `seen`: the rate the page showed for the document (a VndRate name, null
 *   for none). One recorded meanwhile refuses the whole save and names it.
 * - One approver action and one VndRatesRecorded AuditRecord per save; the
 *   rows name the action. Nothing changed records nothing.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import {
  booksCurrency,
  documentAmount,
  DocRef,
  refKey,
  VND_RATE,
  VND_RATE_DOCUMENTS,
  VND_RATE_PATTERN,
  vndFiguresFor,
  vndRateHistory,
  VndRateRow,
} from 'models/regionalModels/vn/vndFigures';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { AgentToolError, fieldError } from './errors';
import { NO_REASON_GIVEN } from './fctTermsOwner';
import { APPROVER_ACTION, recordApproverAction } from './selfApproval';
import { InferShape, s } from './spec';
import { ratesFiled } from './tools/vatReturn';
import { requireForeignBooks } from './tools/vndRates';

export const RECORD_VND_RATES_ACTION = 'record_vnd_rates';
/** Documents in one save, as set_vnd_rates takes. */
export const VND_RATES_PER_SAVE = 500;
const METHODS = ['one', 'two'] as const;
const SIDES = ['in', 'out'] as const;
export type VndRateMethod = typeof METHODS[number];
export type VndRateSide = typeof SIDES[number];

const sourceText = () => s.optional(s.string({ min: 1, max: 200 }));
export const vndRatesSpec = s.object({
  // Left out when recorded rates are changed: the choice stays as it was.
  method: s.optional(s.enum(METHODS, 'one rate for both directions, or two.')),
  // The sources typed above the list, without a date: offered next time.
  sources: s.optional(
    s.object({ both: sourceText(), in: sourceText(), out: sourceText() })
  ),
  rates: s.array(
    s.object({
      referenceType: s.enum(VND_RATE_DOCUMENTS, 'The document type.'),
      referenceName: s.string({ min: 1, max: 140 }),
      rate: s.string({
        max: 19,
        pattern: VND_RATE_PATTERN,
        patternHint: 'must be a decimal string such as "25432.5"',
      }),
      source: s.string({ min: 1, max: 200 }),
      seen: s.nullable(s.string({ max: 40 })),
      side: s.optional(s.enum(SIDES, 'Money in or out; two rates only.')),
    }),
    { min: 1, max: VND_RATES_PER_SAVE }
  ),
});
export type VndRatesInput = InferShape<typeof vndRatesSpec.shape>;

type Row = Record<string, unknown>;

/** Money in or out, where the document itself says; else the owner does. */
export function ownSide(
  referenceType: string,
  paymentType?: unknown
): VndRateSide | null {
  switch (referenceType) {
    case ModelNameEnum.SalesInvoice:
      return 'in';
    case ModelNameEnum.PurchaseInvoice:
    case ModelNameEnum.PurchaseReceipt:
      return 'out';
    case ModelNameEnum.Payment:
      return paymentType === 'Receive'
        ? 'in'
        : paymentType === 'Pay'
        ? 'out'
        : null;
    default:
      return null;
  }
}

export interface VndRatesResult {
  recorded: number;
  replaced: number;
  changed: boolean;
  actionId: string | null;
  auditRecord: string | null;
}

export async function recordVndRatesByOwner(
  fyo: Fyo,
  input: VndRatesInput,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<VndRatesResult> {
  requireForeignBooks(fyo);
  const { method, rates } = input;
  const keys = new Set<string>();
  for (const [i, r] of rates.entries()) {
    if (keys.has(refKey(r)))
      throw fieldError(
        `vndRates.rates[${i}]`,
        `${r.referenceType} ${r.referenceName} is given twice. Nothing was saved.`
      );
    keys.add(refKey(r));
    if (
      method === 'two' &&
      !r.side &&
      r.referenceType !== ModelNameEnum.Payment &&
      !ownSide(r.referenceType)
    )
      throw fieldError(
        `vndRates.rates[${i}].side`,
        `Say whether ${r.referenceType} ${r.referenceName} is money in or money out: with two rates, that decides which one it takes. Nothing was saved.`
      );
  }

  return await withDbTransaction(fyo, async () => {
    const history = await vndRateHistory(fyo, rates);
    const todo: { i: number; before: VndRateRow | null }[] = [];
    const meanwhile: Row[] = [];
    rates.forEach((r, i) => {
      const before = history.get(refKey(r))?.slice(-1)[0] ?? null;
      if (
        before &&
        Number(before.rate) === Number(r.rate) &&
        before.source === r.source.trim()
      )
        return;
      if ((before?.name ?? null) !== r.seen)
        meanwhile.push({
          referenceType: r.referenceType,
          referenceName: r.referenceName,
          rate: before?.rate ?? null,
          source: before?.source ?? null,
          recordedBy: before?.recordedBy ?? null,
          name: before?.name ?? null,
        });
      todo.push({ i, before });
    });
    if (meanwhile.length) {
      const m = meanwhile[0];
      throw new AgentToolError(
        'CONFLICT',
        `${String(m.referenceType)} ${String(
          m.referenceName
        )} got a VND rate after this page was opened: ${String(
          m.rate
        )} (${String(m.source)}), recorded by ${String(m.recordedBy)}.${
          meanwhile.length > 1
            ? ` So did ${meanwhile.length - 1} more of these documents.`
            : ''
        } Nothing was saved.`,
        {
          field: 'vndRates.rates',
          reason: 'VND_RATE_RECORDED_MEANWHILE',
          documents: meanwhile,
        }
      );
    }
    if (!todo.length)
      return {
        recorded: 0,
        replaced: 0,
        changed: false,
        actionId: null,
        auditRecord: null,
      };

    const replaced = todo.filter((x) => x.before).length;
    const after = {
      ...(method ? { method, sources: input.sources ?? {} } : {}),
      recorded: todo.length,
      replaced,
    };
    const actionId = await recordApproverAction(fyo, {
      action: RECORD_VND_RATES_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: after,
    });
    for (const { i } of todo) {
      const r = rates[i];
      try {
        await fyo.doc
          .getNewDoc(VND_RATE, {
            referenceType: r.referenceType,
            referenceName: r.referenceName,
            rate: r.rate,
            source: r.source.trim(),
            recordedBy: who.approverId,
            recordedAt: new Date(),
            reason: who.reason === NO_REASON_GIVEN ? null : who.reason,
            actionId,
          })
          .sync();
      } catch (err) {
        if (!(err instanceof ValidationError)) throw err;
        throw fieldError(`vndRates.rates[${i}]`, err.message);
      }
    }
    const auditRecord = `approver-action:${actionId}#vnd-rates`;
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: auditRecord,
        run: `approver-action:${actionId}`,
        source: RECORD_VND_RATES_ACTION,
        kind: 'VndRatesRecorded',
        referenceType: APPROVER_ACTION,
        referenceName: actionId,
        targetType: VND_RATE,
        targetName: actionId,
        after: JSON.stringify(after),
        note: `${RECORD_VND_RATES_ACTION} by ${who.approverId} (owner): ${who.reason}`,
      })
      .sync();
    return {
      recorded: todo.length,
      replaced,
      changed: true,
      actionId,
      auditRecord,
    };
  });
}

/* ------------------------------------------------------------------ */
/* The page's read (the owner and an approver; not a viewer)            */
/* ------------------------------------------------------------------ */

export type VndRateDocument = DocRef & {
  date: string;
  party: string | null;
  currency: string;
  /** In its currency: an invoice's total, otherwise its debits. */
  amount: string;
  /** null: the document doesn't say (a journal entry, a stock document). */
  side: VndRateSide | null;
  /** A journal entry not posted yet: the PIT return reads one by name. */
  draft?: true;
  /**
   * An invoice's payments dated before it. That part keeps the rate of the
   * day it was paid (Circular 133 Art. 52(1.4.1)(a)), which one rate per
   * document can't give: the page says so. Amounts in the books' currency.
   */
  advances?: { payment: string; date: string; amount: string }[];
};
export type RecordedVndRate = VndRateDocument & {
  /** The row's name: what a change sends back as `seen`. */
  name: string;
  rate: string;
  source: string;
  recordedBy: string;
  recordedAt: string;
  /** Rates it had before this one. */
  earlier: number;
  /** Issue 470: the recorded VAT return that it is on, and its rate then. */
  filed?: { period: string; rate: string };
};
export interface VndRatesView {
  booksCurrency: string;
  from: string;
  to: string;
  perSave: number;
  /** The owner's last save; null: never chosen. */
  choice: {
    method: VndRateMethod;
    sources: { both?: string; in?: string; out?: string };
  } | null;
  /** In the period with no VND figure, by date: posted, or `draft`. */
  missing: VndRateDocument[];
  recorded: RecordedVndRate[];
  /** The latest rate before the period, by currency and side. */
  last: {
    currency: string;
    side: VndRateSide | null;
    rate: string;
    date: string;
  }[];
}

const FIELDS: Record<string, string[]> = {
  SalesInvoice: ['party', 'currency', 'grandTotal'],
  PurchaseInvoice: ['party', 'currency', 'grandTotal'],
  Payment: ['party', 'paymentType'],
  Shipment: ['party'],
  PurchaseReceipt: ['party'],
};

export async function vndRatesView(
  fyo: Fyo,
  from: string,
  to: string
): Promise<VndRatesView> {
  requireForeignBooks(fyo);
  const books = booksCurrency(fyo);
  type Head = DocRef & {
    date: string;
    party: string | null;
    currency: string;
    total: unknown;
    side: VndRateSide | null;
    draft: boolean;
  };
  const heads = new Map<string, Head>();
  for (const referenceType of VND_RATE_DOCUMENTS) {
    if (!fyo.schemaMap[referenceType]) continue;
    const rows = (await fyo.db.getAllRaw(referenceType, {
      fields: [
        'name',
        'date',
        'submitted',
        'cancelled',
        ...(FIELDS[referenceType] ?? []),
      ],
      // The PIT return takes a payroll entry before it is posted, and
      // refuses one without a rate: drafts of journal entries are listed.
      ...(referenceType === ModelNameEnum.JournalEntry
        ? {}
        : { filters: { submitted: true, cancelled: false } }),
    })) as Row[];
    for (const r of rows) {
      if (r.cancelled) continue;
      const currency = String(r.currency || books);
      const date = storedCalendarDate(r.date as string) ?? '';
      if (currency === 'VND' || !date || date > to) continue;
      const ref = { referenceType, referenceName: String(r.name) };
      heads.set(refKey(ref), {
        ...ref,
        date,
        party: r.party ? String(r.party) : null,
        currency,
        total: r.grandTotal,
        side: ownSide(referenceType, r.paymentType),
        draft: !r.submitted,
      });
    }
  }
  const history = await vndRateHistory(fyo, [...heads.values()]);
  const inPeriod = [...heads.values()].filter((h) => h.date >= from);
  const bare = inPeriod.filter((h) => !history.has(refKey(h)));
  // A journal entry with VND lines has its own rate: the returns' reader
  // says which have none.
  const none = new Set(
    (await vndFiguresFor(fyo, bare)).missing.map((m) => refKey(m))
  );

  const advances = await advancesOf(fyo);
  const shown = async (h: Head): Promise<VndRateDocument> => {
    const paid = (advances.get(refKey(h)) ?? []).filter((a) => a.date < h.date);
    return {
      referenceType: h.referenceType,
      referenceName: h.referenceName,
      date: h.date,
      party: h.party,
      currency: h.currency,
      amount:
        h.total === undefined
          ? await (h.draft ? draftDebits : documentAmount)(fyo, h)
          : fyo.pesa(String(h.total || 0)).round(2),
      side: h.side,
      ...(h.draft ? { draft: true as const } : {}),
      ...(paid.length ? { advances: paid } : {}),
    };
  };
  const onReturn = await ratesFiled(fyo, from, to);
  const missing: VndRateDocument[] = [];
  const recorded: RecordedVndRate[] = [];
  for (const h of inPeriod.sort(byDate)) {
    const rows = history.get(refKey(h));
    if (rows) {
      const { name, rate, source, recordedBy, recordedAt } =
        rows[rows.length - 1];
      recorded.push({
        ...(await shown(h)),
        name,
        rate,
        source,
        recordedBy,
        recordedAt,
        earlier: rows.length - 1,
        ...(onReturn.has(refKey(h)) ? { filed: onReturn.get(refKey(h)) } : {}),
      });
    } else if (none.has(refKey(h))) missing.push(await shown(h));
  }

  const last = new Map<string, VndRatesView['last'][number]>();
  for (const h of [...heads.values()].sort(byDate)) {
    const rows = h.date < from ? history.get(refKey(h)) : undefined;
    if (rows)
      last.set(`${h.currency} ${String(h.side)}`, {
        currency: h.currency,
        side: h.side,
        rate: rows[rows.length - 1].rate,
        date: h.date,
      });
  }
  return {
    booksCurrency: books,
    from,
    to,
    perSave: VND_RATES_PER_SAVE,
    choice: await lastChoice(fyo),
    missing,
    recorded,
    last: [...last.values()],
  };
}

const byDate = (a: DocRef & { date: string }, b: DocRef & { date: string }) => {
  const [x, y] = [a, b].map(
    (d) => `${d.date} ${d.referenceType} ${d.referenceName}`
  );
  return x < y ? -1 : x > y ? 1 : 0;
};

/** A draft has no ledger rows: its own lines' debits. */
async function draftDebits(fyo: Fyo, ref: DocRef) {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['debit'],
    filters: { parent: ref.referenceName },
  })) as Row[];
  return lines
    .reduce((n, l) => n.add(fyo.pesa(String(l.debit || 0))), fyo.pesa(0))
    .round(2);
}

/**
 * What a journal entry set against an invoice, by invoice: a receipt for an
 * invoice in a third currency posts as one. In the books' currency, as a
 * Payment's amount is.
 */
async function entryAdvances(fyo: Fyo) {
  const entries = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'date'],
        filters: { submitted: true, cancelled: false },
      })) as Row[]
    ).map((e) => [String(e.name), storedCalendarDate(e.date as string) ?? ''])
  );
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'referenceType', 'referenceName', 'debit', 'credit'],
    filters: { referenceType: ['in', ['SalesInvoice', 'PurchaseInvoice']] },
  })) as Row[];
  const sums = new Map<
    string,
    { invoice: string; payment: string; date: string; amount: Money }
  >();
  for (const l of lines) {
    const date = entries.get(String(l.parent));
    if (!date) continue;
    const invoice = refKey({
      referenceType: String(l.referenceType),
      referenceName: String(l.referenceName),
    });
    const [plus, minus] =
      l.referenceType === 'SalesInvoice'
        ? [l.credit, l.debit]
        : [l.debit, l.credit];
    const key = `${invoice}|${String(l.parent)}`;
    const was = sums.get(key)?.amount ?? fyo.pesa(0);
    sums.set(key, {
      invoice,
      payment: String(l.parent),
      date,
      amount: was
        .add(fyo.pesa(String(plus || 0)))
        .sub(fyo.pesa(String(minus || 0))),
    });
  }
  return [...sums.values()].filter((s) => s.amount.isPositive());
}

/** Every live payment set against an invoice, by invoice. */
async function advancesOf(fyo: Fyo) {
  const out = new Map<
    string,
    { payment: string; date: string; amount: string }[]
  >();
  const payments = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
        fields: ['name', 'date'],
        filters: { submitted: true, cancelled: false },
      })) as Row[]
    ).map((p) => [String(p.name), storedCalendarDate(p.date as string) ?? ''])
  );
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent', 'referenceType', 'referenceName', 'amount'],
  })) as Row[];
  for (const r of rows) {
    const date = payments.get(String(r.parent));
    if (!date) continue;
    const key = refKey({
      referenceType: String(r.referenceType),
      referenceName: String(r.referenceName),
    });
    out.set(key, [
      ...(out.get(key) ?? []),
      {
        payment: String(r.parent),
        date,
        amount: fyo.pesa(String(r.amount || 0)).round(2),
      },
    ]);
  }
  for (const e of await entryAdvances(fyo))
    out.set(e.invoice, [
      ...(out.get(e.invoice) ?? []),
      { payment: e.payment, date: e.date, amount: e.amount.round(2) },
    ]);
  for (const list of out.values())
    list.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

async function lastChoice(fyo: Fyo): Promise<VndRatesView['choice']> {
  const saves = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['after'],
    filters: { kind: 'VndRatesRecorded' },
    orderBy: 'created',
    order: 'desc',
  })) as Row[];
  for (const row of saves) {
    const { method, sources } = JSON.parse(String(row.after || '{}')) as {
      method?: VndRateMethod;
      sources?: { both?: string; in?: string; out?: string };
    };
    if (method) return { method, sources: sources ?? {} };
  }
  return null;
}
