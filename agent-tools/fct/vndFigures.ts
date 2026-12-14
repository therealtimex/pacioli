/** Issue128: source-document VND rows for the read-only contractor return. */
import type { Fyo } from 'fyo';
import {
  DocumentVnd,
  refKey,
  toVnd,
  vndFiguresFor,
} from 'models/regionalModels/vn/vndFigures';
import { AgentToolError } from '../errors';
import { parseUnits, formatUnits, ZERO } from '../decimal';

export interface FctRow {
  account: string;
  party: string | null;
  debit: unknown;
  credit: unknown;
  foreignDebit?: unknown;
  foreignCredit?: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}
export type FctDocument = { date: string; rows: FctRow[] };
const u = (v: unknown) => parseUnits(String(v ?? 0)) ?? ZERO;

/** Ignore unrelated domestic payments; every source used by the return is checked together. */
export async function fctVndDocuments(
  fyo: Fyo,
  documents: Map<string, FctDocument>,
  accounts: {
    named: Set<string>;
    payable: Set<string>;
    cit: Set<string>;
    citExpense: Set<string>;
  }
) {
  const relevant = new Map<string, FctDocument>();
  const foreignParties = new Map<string, boolean>();
  for (const [key, doc] of [...documents].sort(
    ([ka, a], [kb, b]) => a.date.localeCompare(b.date) || ka.localeCompare(kb)
  )) {
    const parties = [
      ...new Set(
        doc.rows
          .filter(
            (r) =>
              r.party &&
              accounts.payable.has(r.account) &&
              u(r.debit) > u(r.credit)
          )
          .map((r) => r.party!)
      ),
    ];
    let uses = false;
    for (const party of parties) {
      if (!foreignParties.has(party))
        foreignParties.set(
          party,
          (await fyo.getValue('Party', party, 'currency')) !== 'VND'
        );
      if (accounts.named.has(party) || foreignParties.get(party)) uses = true;
    }
    const unattributed =
      !parties.length &&
      doc.rows.some(
        (r) => accounts.cit.has(r.account) && u(r.credit) > u(r.debit)
      ) &&
      !doc.rows.some((r) => accounts.citExpense.has(r.account));
    if (uses || unattributed) relevant.set(key, doc);
  }
  const figures = await vndFiguresFor(
    fyo,
    [...relevant.values()].map((d) => ({
      referenceType: d.rows[0].referenceType,
      referenceName: d.rows[0].referenceName,
    }))
  );
  if (figures.missing.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `These contractor payment documents have no VND rate: ${figures.missing
        .map((d) => d.referenceName)
        .join(
          ', '
        )}. Record each rate and source with set_vnd_rates, then open the return again.`,
      {
        reason: 'VND_RATE_MISSING',
        documents: figures.missing,
        count: figures.missing.length,
      }
    );
  const out = new Map<string, { rows: FctRow[]; source: DocumentVnd }>();
  for (const [key, doc] of relevant) {
    const ref = {
      referenceType: doc.rows[0].referenceType,
      referenceName: doc.rows[0].referenceName,
    };
    const source = figures.documents.get(refKey(ref));
    if (!source)
      throw new Error(
        `Missing checked VND contractor document ${ref.referenceName}`
      );
    const wanted = new Set(doc.rows.map((r) => r.account));
    let rows: FctRow[];
    if (ref.referenceType === 'JournalEntry') {
      // Read each source line, retaining its party. Account aggregates alone
      // would lose attribution when several contractors share account331.
      const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
        fields: [
          'account',
          'party',
          'debit',
          'credit',
          'currency',
          'foreignDebit',
          'foreignCredit',
          'fxAdjustment',
          'isExchangeDifference',
        ],
        filters: { parent: ref.referenceName },
      })) as Record<string, unknown>[];
      rows = lines
        .filter(
          (l) =>
            wanted.has(String(l.account)) &&
            !l.fxAdjustment &&
            !l.isExchangeDifference &&
            !(String(l.account) in source.exchange)
        )
        .map((l) => {
          const v =
            l.currency === 'VND'
              ? fyo
                  .pesa(String(l.foreignDebit ?? 0))
                  .sub(fyo.pesa(String(l.foreignCredit ?? 0)))
              : toVnd(
                  fyo,
                  fyo
                    .pesa(String(l.debit ?? 0))
                    .sub(fyo.pesa(String(l.credit ?? 0))),
                  source.rate
                );
          const net = u(String(v));
          return {
            ...ref,
            account: String(l.account),
            party: l.party ? String(l.party) : null,
            date: doc.date,
            debit: net > ZERO ? String(v) : '0',
            credit: net < ZERO ? formatUnits(-net) : '0',
          };
        });
    } else {
      // A Payment settles one party. Rebuild source account totals once;
      // never translate a ledger balance or use a period average rate.
      const seen = new Set<string>();
      rows = doc.rows
        .filter((r) => !seen.has(r.account) && !!seen.add(r.account))
        .map((r) => {
          const net = u(source.byAccount[r.account]);
          return {
            ...r,
            debit: net > ZERO ? source.byAccount[r.account] : '0',
            credit: net < ZERO ? formatUnits(-net) : '0',
          };
        });
    }
    out.set(key, { rows, source });
  }
  return out;
}
