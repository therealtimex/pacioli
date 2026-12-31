/**
 * Pacioli (#128, task v128, a preview): the VND rate of each document, for
 * the Vietnamese returns of a company keeping its books in another currency
 * (models/regionalModels/vn/vndFigures.ts).
 * - `set_vnd_rates` records rates. Master data, no approval (the lead's
 *   L-128-2): it posts nothing, it feeds previews. Never overwrites: a new
 *   rate is a new VndRate row, and the answer names the rate it replaces.
 *   An agent's tool (a viewer never reaches agent tools, http.ts).
 * - `get_vnd_rates` reads documents' VND figures: how each was found, its
 *   rate and source, any rate changed since first recorded, and the
 *   documents that have none.
 */
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import {
  booksCurrency,
  booksInVnd,
  DocRef,
  refKey,
  vndFiguresFor,
  vndRateHistory,
  VndRateRow,
  VND_RATE,
  VND_RATE_DOCUMENTS,
  VND_RATE_PATTERN,
} from 'models/regionalModels/vn/vndFigures';
import { fieldError } from '../errors';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { ratesFiled } from './vatReturn';

const documentSpec = {
  referenceType: s.enum(
    VND_RATE_DOCUMENTS,
    'The document type: SalesInvoice, PurchaseInvoice, JournalEntry, Payment, Shipment, PurchaseReceipt or StockMovement.'
  ),
  referenceName: s.string({
    min: 1,
    max: 140,
    description: 'The document, by its exact name (e.g. "SINV-1001").',
  }),
};

const setInput = s.object({
  ...writeFields,
  rates: s.array(
    s.object({
      ...documentSpec,
      rate: s.string({
        max: 19,
        isAmount: true,
        pattern: VND_RATE_PATTERN,
        patternHint:
          'must be the đồng for one unit of the document\'s currency, a decimal string such as "25432.5" (at most 9 decimals)',
        description:
          'Đồng for one unit of the document\'s currency (a USD invoice: the đồng for one dollar), as a decimal string, e.g. "25432.5". The rate of the transaction\'s day from the bank the company uses, as the owner or accountant chooses: Pacioli never picks one.',
      }),
      source: s.string({
        min: 1,
        max: 200,
        description:
          'Where the rate comes from, in words, e.g. "Vietcombank buying rate, 2026-08-03". Shown with every figure that uses it.',
      }),
    }),
    { min: 1, max: 500 }
  ),
});
type SetArgs = InferShape<typeof setInput.shape>;

const view = (r: VndRateRow | null) =>
  r && {
    rate: r.rate,
    source: r.source,
    recordedBy: r.recordedBy,
    recordedAt: r.recordedAt,
  };

export function requireForeignBooks(fyo: Parameters<typeof booksInVnd>[0]) {
  if (
    fyo.singles.SystemSettings?.countryCode !== 'vn' ||
    !fyo.schemaMap[VND_RATE]
  )
    throw fieldError(
      'rates',
      'VND rates are for a company in Vietnam keeping its books in another currency.',
      'BUSINESS_RULE_VIOLATION'
    );
  if (booksInVnd(fyo))
    throw fieldError(
      'rates',
      'This company keeps its books in VND, so its documents need no VND rate.',
      'BUSINESS_RULE_VIOLATION'
    );
}

export const setVndRates: WriteTool = {
  name: 'set_vnd_rates',
  kind: 'write',
  description:
    "Vietnam (#128, preview): record the VND rate of documents, for a company in Vietnam keeping its books in another currency (e.g. USD). Its Vietnamese returns are in VND, read from each document: a document in VND as entered, any other at its own VND rate, which this records: the đồng for one unit of the document's currency, and where it comes from (`source`). Up to 500 at a time. Never overwrites: a document given a new rate keeps the earlier one in its history, and the answer names it (`replaced`); the same rate and source again changes nothing. Refused (VALIDATION_ERROR, in words, nothing saved): a document that doesn't exist, is cancelled or is in VND (it needs no rate), a rate that isn't positive, an empty source; on books kept in VND or outside Vietnam (BUSINESS_RULE_VIOLATION). Posts nothing; no approval. Returns each document with its rate, the rate it replaced (or null), and `words`; `filedReturns`, only if the VAT of a return recorded as filed changes: which, and what to check.",
  input: setInput,
  async run(ctx, args: SetArgs, call) {
    const { fyo } = ctx;
    requireForeignBooks(fyo);
    const seen = new Set<string>();
    args.rates.forEach((r, i) => {
      const key = refKey(r);
      if (seen.has(key))
        throw fieldError(
          `rates[${i}]`,
          `${r.referenceType} ${r.referenceName} is given twice: give each document once.`
        );
      seen.add(key);
    });

    // A call that already wrote (a resumed call): its rows are the answer.
    const done = (await fyo.db.getAllRaw(VND_RATE, {
      fields: ['name'],
      filters: { callKey: call.key },
    })) as { name: string | number }[];
    const before = await vndRateHistory(fyo, args.rates);
    const resumed = done.length > 0;
    // Resumed: answer as the first attempt would have, from the rates
    // recorded before its own (v128 S4-1). Names are numbers, in order.
    const own = resumed ? Math.min(...done.map((d) => Number(d.name))) : 0;

    const results: Record<string, unknown>[] = [];
    await withDbTransaction(fyo, async () => {
      for (const [i, r] of args.rates.entries()) {
        const list = (before.get(refKey(r)) ?? []).filter(
          (x) => !resumed || Number(x.name) < own
        );
        const latest = list.length ? list[list.length - 1] : null;
        const same =
          latest &&
          Number(latest.rate) === Number(r.rate) &&
          latest.source === r.source.trim();
        if (!same && !resumed) {
          try {
            await fyo.doc
              .getNewDoc(VND_RATE, {
                referenceType: r.referenceType,
                referenceName: r.referenceName,
                rate: r.rate.trim(),
                source: r.source.trim(),
                recordedBy: args.agentId || 'agent',
                recordedAt: new Date(),
                reason: args.reason || null,
                callKey: call.key,
              })
              .sync();
          } catch (err) {
            if (!(err instanceof ValidationError)) throw err;
            throw fieldError(`rates[${i}]`, err.message);
          }
        }
        const label = `${r.referenceType} ${r.referenceName}`;
        const replaced = same ? null : latest;
        results.push({
          referenceType: r.referenceType,
          referenceName: r.referenceName,
          rate: r.rate.trim(),
          source: r.source.trim(),
          changed: !same,
          replaced: view(replaced),
          words: same
            ? `${label}: nothing changed; its VND rate is already ${latest.rate} (${latest.source}).`
            : replaced
            ? `${label}: the VND rate was ${replaced.rate} (${
                replaced.source
              }); it is now ${r.rate.trim()} (${r.source.trim()}).`
            : `${label}: VND rate ${r.rate.trim()} recorded (${r.source.trim()}).`,
        });
      }
      if (!resumed) await call.attach(VND_RATE, args.rates[0].referenceName);
    });
    // Issue 470: the VAT of a return that is recorded as filed changes.
    const onReturn = await ratesFiled(fyo, '', '9999-12-31', args.rates);
    const filed = args.rates.flatMap((r) => {
      const its = onReturn.get(refKey(r));
      return its && Number(its.rate) !== Number(r.rate) ? [its.period] : [];
    });
    const periods = [...new Set(filed)].sort();
    return {
      result: {
        booksCurrency: booksCurrency(fyo),
        documents: results,
        ...(periods.length
          ? {
              filedReturns: {
                periods,
                words: `Pacioli's VAT figure for ${periods.join(
                  ', '
                )} is now another than when the return was recorded as filed; the recorded return stays as it is. Check the rate on each document's e-invoice. Do only some have the new rate? Then record the rate of each document by itself. If an e-invoice has the old rate, record that rate again.`,
              },
            }
          : {}),
        recorded: results.filter((r) => r.changed).length,
        replaced: results.filter((r) => r.replaced).length,
        ...(resumed ? { resumed: true } : {}),
      },
      reference: null,
    };
  },
};

const getInput = s.object({
  documents: s.array(s.object(documentSpec), { min: 1, max: 500 }),
});
type GetArgs = InferShape<typeof getInput.shape>;

export const getVndRates: ReadTool = {
  name: 'get_vnd_rates',
  kind: 'read',
  description:
    "Vietnam (#128, preview): the VND figures of documents, for a company in Vietnam keeping its books in another currency. Per document: `basis` (asEntered: a document in VND, its amounts as entered; recorded: at the rate set_vnd_rates recorded; lineRate: a journal entry at its VND lines' own rate), `rate` (đồng for one unit of `currency`), `source`, `history` (every rate recorded, oldest first) and `changed` (true when a rate was replaced since it was first recorded), `notUsed` (only when the document is now in VND, so its recorded rate isn't used), `byAccount` (VND by account, debit positive, whole đồng) and `exchange` (exchange-difference rows, shown apart: H-128-3). `missing`: the documents with no VND figure (in another currency and no rate), each with its date, currency and amount; record a rate for each with set_vnd_rates. Refused on books kept in VND or outside Vietnam (BUSINESS_RULE_VIOLATION).",
  input: getInput,
  async run(ctx, args: GetArgs) {
    const { fyo } = ctx;
    requireForeignBooks(fyo);
    const refs: DocRef[] = args.documents;
    const { documents, missing } = await vndFiguresFor(fyo, refs);
    return {
      booksCurrency: booksCurrency(fyo),
      documents: [...documents.values()].map((d) => ({
        ...d,
        history: d.history.map(view),
        changed: d.history.length > 1,
        // v128 S4-2: recorded while the document was in another currency.
        ...(d.basis === 'asEntered' && d.history.length
          ? {
              notUsed:
                "The document is in VND, so its amounts are as entered and the recorded rate isn't used.",
            }
          : {}),
      })),
      missing,
      ...(missing.length
        ? {
            words: `${missing.length} document${
              missing.length === 1 ? ' has' : 's have'
            } no VND rate yet: ${missing
              .slice(0, 50)
              .map((m) => `${m.referenceType} ${m.referenceName}`)
              .join(', ')}${
              missing.length > 50 ? ` and ${missing.length - 50} more` : ''
            }. Record each one's rate (the đồng for one unit of its currency) with set_vnd_rates.`,
          }
        : {}),
    };
  },
};
