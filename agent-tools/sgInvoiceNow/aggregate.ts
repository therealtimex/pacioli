/**
 * #120, InvoiceNow slice 4 step 4b: a period's POS and STI totals, as a
 * pure function. It reads nothing from the database: the loader
 * (aggregateData.ts) hands it the classified documents (route.ts), each
 * with the F5's own per-invoice, per-code figures, and the period's till
 * sessions. It builds no file and sends nothing (decision A: prepare
 * only); the mapper (4c) turns an aggregate into a UBL Invoice, or a
 * CreditNote for returns.
 *
 * The source: IRAS e-Tax Guide on the GST InvoiceNow Requirement (3rd
 * ed., 7 Dec 2026, S15): 7.10 to 7.13 and Example 13 (daily totals coded
 * "POS" or "STI"), 11.6 (a credit note whose original can't be named),
 * 11.11 (the last submission is the latest); the plan's section 5.
 *
 * The aggregates: one per date x route (pos, sti) x kind (sales, returns)
 * that has documents (plan 5.1: the documents' date in company time, as
 * the F5 reads it; across all tills, so two tills' sales of a day are one
 * total, and a session across midnight lands on two dates).
 * - `lines`: one per GST code and its rate (regional/sg.ts sgGstCodeRate),
 *   in the codes' order (SG_GST_SALES_CODES), the base and GST summed from
 *   the F5's parts, already rounded per invoice per code, exactly as the
 *   F5 sums them, so the totals tie to the F5's Boxes 1 to 3 and 6.
 * - An out-of-scope line of an in-scope document is kept as its own line,
 *   flagged `outOfScope` with slice 1's reason (readiness.ts
 *   invoiceNowLineScope), so 4c can leave it out without working scope
 *   out again: slice 1 puts the document in scope whole [S15 7.4], and
 *   whether the accountant wants such lines left out is slice 3's open
 *   A5, for 4c to apply to both ways of sending alike. Plan 5.2's default
 *   was to leave them out here. Of slice 1's out-of-scope codes for sales
 *   (OS, SRRC) only OS is a code Pacioli's sales take: SRRC, and EP, OP
 *   and NR (purchase codes), are uncoded on a sale as the F5 reads them,
 *   so such a document is UNCODED and in no aggregate. The flag doesn't
 *   depend on that.
 * - The sign: the F5 counts a credit note negative. Returns are their own
 *   aggregate (kind `returns`), never netted into sales (plan 5.4: IBT-112
 *   can't be negative, so a day whose returns exceed its sales still
 *   gives a non-negative sales total), and their lines are the F5's
 *   figures negated, so positive: the kind is what says "credit note" to
 *   4c, which writes a CreditNote (type 381) with these amounts as they
 *   stand.
 * - `number` and `uuid`, provisional until IRAS answers Q-IN-S4-5 (the
 *   lead's L-S4-2): the number is fixed per route, kind and date
 *   (POS-20270401, POS-R-20270401, STI-20270401, STI-R-20270401); the
 *   UUID is a name-based (version 5, RFC 4122) UUID of the company's
 *   identity (its UEN, else its name) and that number, so a re-export
 *   gives the same one and two companies never share one. Node's crypto
 *   makes it: the repo has no uuid package.
 * - `status`:
 *   - `ready`;
 *   - `waiting`: a till session holding sales or credit notes of that date
 *     isn't posted yet (plan 5.1: drafts are not invoice data), the
 *     sessions named; a waiting date holds back every aggregate of that
 *     date, since the session's documents may join any of them;
 *   - `blocked`: a document that would have joined this aggregate has an
 *     uncoded line (plan 5.2: an uncoded line holds back the day), the
 *     documents named. That is an UNCODED document, or a credit note
 *     whose original is UNCODED, and "would have joined" is the
 *     classifier's route with its uncoded rule skipped, on the note and its
 *     original (route.ts invoiceNowRouteIfCoded), which errs towards
 *     holding back: an uncoded till sale to the default customer blocks its
 *     date's POS total, an uncoded credit note of a POS sale its date's POS
 *     returns, a sale whose uncoded line's GST could bring it within
 *     S$1,000 its date's STI total; an uncoded sale that would go per
 *     document whatever its codes blocks nothing. Such a total is listed
 *     even when it has no other document.
 *   Blocked wins over waiting: posting the session clears waiting, while
 *   blocked needs a correction. Both lists are kept.
 *
 * Also in the answer:
 * - `perDocument`: everything routed `document`, with its reason; `out`:
 *   everything out of scope, with slice 1's reasons;
 * - `waiting`: every date with an unposted session, even one with no
 *   aggregate yet;
 * - `tieOut`: per code, the F5's own figures for the same documents (the
 *   in-scope ones) against the aggregates (sales less returns) plus the
 *   per-document documents; a difference is an issue (TIE_OUT_DIFFERS),
 *   never adjusted;
 * - `sessions`, the cross-check of plan 5.6: for a posted session whose
 *   documents all fall on one date (all its documents, not only the
 *   period's: `allDates`, so a session across midnight at the period's
 *   edge isn't checked against half its documents) and whose close totals
 *   the loader could
 *   read (the signed till section of its approval batch: sales and returns
 *   at their grand totals, and the loyalty points redeemed, which a grand
 *   total leaves out while Singapore's GST stays on the full lines), its
 *   sales less returns plus the points equals its documents' F5 figures
 *   (base plus GST): its part of the date's totals, its per-document sales
 *   and its out-of-scope ones. A difference is an issue
 *   (SESSION_TOTAL_DIFFERS); a session across dates, unposted, or with no
 *   readable totals is listed as not checked, with why. The spec runs it
 *   on a session closed through the real close and approval (its batch's
 *   till section read back, difference 0). It is advisory, never a figure
 *   or a route: a return of a sale that redeemed points (the till section
 *   counts points on sales only), a cash rounding in a grand total, or a
 *   document cancelled after the close can show a difference that isn't
 *   an error.
 */
import { createHash } from 'crypto';
import { SG_GST_SALES_CODES, sgGstCodeRate, SgGstCode } from 'regional/sg';
import { formatUnits, Units, ZERO } from '../decimal';
import { InvoiceNowOutReason, invoiceNowLineScope } from './readiness';
import {
  invoiceNowRouteIfCoded,
  InvoiceNowRouteInput,
  InvoiceNowRouteKind,
  InvoiceNowRouteOptions,
  InvoiceNowRouteReason,
  InvoiceNowRouteResult,
  InvoiceNowRoute,
} from './route';

/** The two routes that are totalled. */
export type InvoiceNowTotalRoute = 'pos' | 'sti';

/** One of the F5's parts of a document (sgGstF5.ts Part), as signed there. */
export interface InvoiceNowPart {
  /** The IRAS code; null for a line with no code or another template. */
  code: string | null;
  base: Units;
  gst: Units;
}

export interface InvoiceNowAggregateDocument {
  input: InvoiceNowRouteInput;
  route: InvoiceNowRouteResult;
  /** The F5's parts: a credit note's are negative, as the F5 counts them. */
  parts: InvoiceNowPart[];
}

/** What a posted session's signed close says, in company currency. */
export interface InvoiceNowSessionTotals {
  /** The sales' grand totals. */
  sales: Units;
  /** The returns' grand totals, positive. */
  returns: Units;
  /** The points redeemed on its sales, as posted. */
  loyaltyRedeemed: Units;
}

export interface InvoiceNowAggregateSession {
  name: string;
  till: string | null;
  /** TillSession.status: open, closingRequested, approved, posted, ... */
  status: string;
  /** The dates of its sales and credit notes in the period, drafts too. */
  dates: string[];
  /**
   * The dates of all its sales and credit notes, in the period or not
   * (drafts too, not cancelled): the cross-check's single-date test.
   */
  allDates: string[];
  /** Its close's totals, or null when none can be read. */
  totals: InvoiceNowSessionTotals | null;
}

export interface InvoiceNowAggregateArgs {
  /** The company's identity for the UUID: its UEN, else its name. */
  company: { uen: string | null; name: string };
  options: InvoiceNowRouteOptions;
  documents: InvoiceNowAggregateDocument[];
  sessions: InvoiceNowAggregateSession[];
}

export interface InvoiceNowAggregateLine {
  code: string;
  /** The code's rate, in percent. */
  rate: number;
  base: Units;
  gst: Units;
  /**
   * An out-of-scope code's reason (slice 1's: OS is OUT_OF_SCOPE_SUPPLY),
   * for 4c to leave the line out if A5 says so; null for an in-scope code.
   */
  outOfScope: InvoiceNowOutReason | null;
}

export type InvoiceNowAggregateStatus = 'ready' | 'waiting' | 'blocked';

export interface InvoiceNowAggregate {
  key: { date: string; route: InvoiceNowTotalRoute; kind: InvoiceNowRouteKind };
  /** Provisional (Q-IN-S4-5): fixed per route, kind and date. */
  number: string;
  /** Provisional (Q-IN-S4-5): a version 5 UUID of the company and number. */
  uuid: string;
  lines: InvoiceNowAggregateLine[];
  /** The documents it covers, by name. */
  documents: string[];
  status: InvoiceNowAggregateStatus;
  /** The unposted sessions holding documents of its date. */
  waitingOn: string[];
  /** The uncoded documents that would have joined it. */
  blockedBy: string[];
}

export interface InvoiceNowListedDocument {
  name: string;
  schemaName: string;
  date: string;
  kind: InvoiceNowRouteKind;
  tillSession: string | null;
  reason: InvoiceNowRouteReason;
  outReasons?: InvoiceNowOutReason[];
  original?: { route: InvoiceNowRoute; reason: InvoiceNowRouteReason };
}

export interface InvoiceNowAmounts {
  base: Units;
  gst: Units;
}

export interface InvoiceNowTieRow {
  /** The code; null for the uncoded parts. */
  code: string | null;
  f5: InvoiceNowAmounts;
  aggregated: InvoiceNowAmounts;
  perDocument: InvoiceNowAmounts;
  difference: InvoiceNowAmounts;
}

export type InvoiceNowSessionCheck =
  | {
      session: string;
      checked: true;
      date: string;
      /** Sales − returns + loyalty redeemed, from the close. */
      close: Units;
      /** Its documents' F5 base + GST, sales less returns. */
      books: Units;
      aggregated: Units;
      perDocument: Units;
      out: Units;
      difference: Units;
    }
  | {
      session: string;
      checked: false;
      why: 'NOT_POSTED' | 'ACROSS_DATES' | 'NO_TOTALS';
    };

export type InvoiceNowAggregateIssueCode =
  | 'TIE_OUT_DIFFERS'
  | 'SESSION_TOTAL_DIFFERS'
  | 'NEGATIVE_LINE';

export interface InvoiceNowAggregateIssue {
  code: InvoiceNowAggregateIssueCode;
  text: string;
}

export interface InvoiceNowAggregation {
  aggregates: InvoiceNowAggregate[];
  perDocument: InvoiceNowListedDocument[];
  out: InvoiceNowListedDocument[];
  waiting: { date: string; sessions: string[] }[];
  tieOut: { ties: boolean; byCode: InvoiceNowTieRow[] };
  sessions: InvoiceNowSessionCheck[];
  issues: InvoiceNowAggregateIssue[];
}

/* ------------------------------------------------------------------ */
/* Numbers and UUIDs (provisional, Q-IN-S4-5)                          */
/* ------------------------------------------------------------------ */

/** RFC 4122's URL namespace, under which the UUIDs are derived. */
const URL_NAMESPACE = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';

/** A name-based UUID (version 5, SHA-1), as RFC 4122 4.3 makes it. */
export function uuidV5(name: string, namespace = URL_NAMESPACE): string {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex');
  const b = createHash('sha1')
    .update(ns)
    .update(name, 'utf8')
    .digest()
    .subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    h.slice(12, 16),
    h.slice(16, 20),
    h.slice(20),
  ].join('-');
}

/** An aggregate's number: POS-20270401, POS-R-20270401, STI-... */
export function invoiceNowAggregateNumber(key: {
  date: string;
  route: InvoiceNowTotalRoute;
  kind: InvoiceNowRouteKind;
}): string {
  return `${key.route.toUpperCase()}${
    key.kind === 'returns' ? '-R' : ''
  }-${key.date.replace(/-/g, '')}`;
}

/** The company's identity for the UUID: its UEN, else its name. */
const identityOf = (company: { uen: string | null; name: string }) =>
  company.uen?.trim() ? `UEN ${company.uen.trim()}` : `name ${company.name}`;

/** An aggregate's UUID: the same company and number give the same one. */
export function invoiceNowAggregateUuid(
  company: { uen: string | null; name: string },
  number: string
): string {
  return uuidV5(
    `pacioli:sg:invoicenow:aggregate:${identityOf(company)}:${number}`
  );
}

/* ------------------------------------------------------------------ */
/* The aggregation                                                     */
/* ------------------------------------------------------------------ */

const ROUTE_ORDER: InvoiceNowTotalRoute[] = ['pos', 'sti'];
const KIND_ORDER: InvoiceNowRouteKind[] = ['sales', 'returns'];
const CODE_ORDER: readonly string[] = SG_GST_SALES_CODES;

const codeRank = (code: string | null) => {
  if (code === null) return CODE_ORDER.length + 1;
  const i = CODE_ORDER.indexOf(code);
  return i < 0 ? CODE_ORDER.length : i;
};
const byCode = <T extends { code: string | null }>(a: T, b: T) =>
  codeRank(a.code) - codeRank(b.code) ||
  String(a.code).localeCompare(String(b.code));

/** A line's out-of-scope reason, as slice 1 reads its code. */
const outReasonOf = (code: string): InvoiceNowOutReason | null => {
  const scope = invoiceNowLineScope('sales', code);
  return scope.kind === 'out' ? scope.reason : null;
};

const isTotal = (r: InvoiceNowRoute): r is InvoiceNowTotalRoute =>
  r === 'pos' || r === 'sti';

const money = (u: Units) => formatUnits(u, 2);

const listed = (d: InvoiceNowAggregateDocument): InvoiceNowListedDocument => ({
  name: d.input.name,
  schemaName: d.input.schemaName,
  date: d.input.date,
  kind: d.route.kind,
  tillSession: d.input.tillSession,
  reason: d.route.reason,
  ...(d.route.outReasons ? { outReasons: d.route.outReasons } : {}),
  ...(d.route.original ? { original: d.route.original } : {}),
});

const byDateThenName = (
  a: { date: string; name: string },
  b: { date: string; name: string }
) =>
  a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.name < b.name ? -1 : 1;

/** A document's F5 figure, base plus GST, as the F5 signs it. */
const grossOf = (d: InvoiceNowAggregateDocument) =>
  d.parts.reduce((a, p) => a + p.base + p.gst, ZERO);

/** The period's aggregates, per-document and out lists, and checks. */
export function invoiceNowAggregate(
  args: InvoiceNowAggregateArgs
): InvoiceNowAggregation {
  const issues: InvoiceNowAggregateIssue[] = [];

  // Every date with an unposted session holding documents of it.
  const waitingBy = new Map<string, Set<string>>();
  for (const s of args.sessions) {
    if (s.status === 'posted') continue;
    for (const date of s.dates) {
      const set = waitingBy.get(date) ?? new Set<string>();
      set.add(s.name);
      waitingBy.set(date, set);
    }
  }

  // The aggregates, keyed date|route|kind; each code's sum kept signed as
  // the F5's, negated for returns at the end.
  interface Building {
    key: InvoiceNowAggregate['key'];
    sums: Map<string, InvoiceNowAmounts>;
    documents: string[];
    blockedBy: string[];
  }
  const building = new Map<string, Building>();
  const at = (
    date: string,
    route: InvoiceNowTotalRoute,
    kind: InvoiceNowRouteKind
  ) => {
    const id = `${date}|${route}|${kind}`;
    let b = building.get(id);
    if (!b) {
      b = {
        key: { date, route, kind },
        sums: new Map(),
        documents: [],
        blockedBy: [],
      };
      building.set(id, b);
    }
    return b;
  };

  const perDocument: InvoiceNowAggregateDocument[] = [];
  const out: InvoiceNowAggregateDocument[] = [];
  for (const d of args.documents) {
    const { route, kind } = d.route;
    if (isTotal(route)) {
      const b = at(d.input.date, route, kind);
      b.documents.push(d.input.name);
      for (const p of d.parts) {
        // A totalled document has no uncoded part (route.ts rule 2).
        const code = p.code ?? '';
        const sum = b.sums.get(code) ?? { base: ZERO, gst: ZERO };
        sum.base += p.base;
        sum.gst += p.gst;
        b.sums.set(code, sum);
      }
    } else if (route === 'document') {
      perDocument.push(d);
      if (
        d.route.reason === 'UNCODED' ||
        d.route.original?.reason === 'UNCODED'
      ) {
        const would = invoiceNowRouteIfCoded(d.input, args.options);
        if (isTotal(would))
          at(d.input.date, would, kind).blockedBy.push(d.input.name);
      }
    } else out.push(d);
  }

  const aggregates: InvoiceNowAggregate[] = [...building.values()]
    .map((b) => {
      const sign = b.key.kind === 'returns' ? -1n : 1n;
      const lines = [...b.sums.entries()]
        .map(([code, s]) => ({
          code,
          rate: sgGstCodeRate(code as SgGstCode),
          base: s.base * sign,
          gst: s.gst * sign,
          outOfScope: outReasonOf(code),
        }))
        .sort(byCode);
      const number = invoiceNowAggregateNumber(b.key);
      const waitingOn = [...(waitingBy.get(b.key.date) ?? [])].sort();
      const blockedBy = [...b.blockedBy].sort();
      return {
        key: b.key,
        number,
        uuid: invoiceNowAggregateUuid(args.company, number),
        lines,
        documents: [...b.documents].sort(),
        status: (blockedBy.length
          ? 'blocked'
          : waitingOn.length
          ? 'waiting'
          : 'ready') as InvoiceNowAggregateStatus,
        waitingOn,
        blockedBy,
      };
    })
    .sort(
      (a, b) =>
        (a.key.date < b.key.date ? -1 : a.key.date > b.key.date ? 1 : 0) ||
        ROUTE_ORDER.indexOf(a.key.route) - ROUTE_ORDER.indexOf(b.key.route) ||
        KIND_ORDER.indexOf(a.key.kind) - KIND_ORDER.indexOf(b.key.kind)
    );

  for (const a of aggregates)
    for (const l of a.lines)
      if (l.base < ZERO || l.gst < ZERO)
        issues.push({
          code: 'NEGATIVE_LINE',
          text: `${a.number}: its ${l.code} line is negative (base ${money(
            l.base
          )}, GST ${money(
            l.gst
          )}), which IRAS's data can't carry. Nothing was adjusted.`,
        });

  // The tie-out: the F5's figures for the in-scope documents, per code,
  // against the aggregates (sales less returns) plus the per-document ones.
  const tie = new Map<string, InvoiceNowTieRow>();
  const row = (code: string | null) => {
    const id = code ?? '\u0000';
    let r = tie.get(id);
    if (!r) {
      const z = () => ({ base: ZERO, gst: ZERO });
      r = {
        code,
        f5: z(),
        aggregated: z(),
        perDocument: z(),
        difference: z(),
      };
      tie.set(id, r);
    }
    return r;
  };
  for (const d of args.documents) {
    if (d.route.route === 'out') continue;
    for (const p of d.parts) {
      const r = row(p.code);
      r.f5.base += p.base;
      r.f5.gst += p.gst;
      if (d.route.route === 'document') {
        r.perDocument.base += p.base;
        r.perDocument.gst += p.gst;
      }
    }
  }
  for (const a of aggregates) {
    const sign = a.key.kind === 'returns' ? -1n : 1n;
    for (const l of a.lines) {
      const r = row(l.code);
      r.aggregated.base += l.base * sign;
      r.aggregated.gst += l.gst * sign;
    }
  }
  const byCodeRows = [...tie.values()].sort(byCode);
  for (const r of byCodeRows) {
    r.difference.base = r.f5.base - r.aggregated.base - r.perDocument.base;
    r.difference.gst = r.f5.gst - r.aggregated.gst - r.perDocument.gst;
    if (r.difference.base !== ZERO || r.difference.gst !== ZERO)
      issues.push({
        code: 'TIE_OUT_DIFFERS',
        text: `${
          r.code ?? 'Uncoded lines'
        }: the F5's figures for these documents (base ${money(
          r.f5.base
        )}, GST ${money(
          r.f5.gst
        )}) differ from the totals plus the documents sent one by one by base ${money(
          r.difference.base
        )}, GST ${money(r.difference.gst)}. Nothing was adjusted.`,
      });
  }

  // The session cross-check (plan 5.6).
  const sessions: InvoiceNowSessionCheck[] = args.sessions
    .map((s): InvoiceNowSessionCheck => {
      if (s.status !== 'posted')
        return { session: s.name, checked: false, why: 'NOT_POSTED' };
      if (new Set(s.allDates).size !== 1 || !s.dates.length)
        return { session: s.name, checked: false, why: 'ACROSS_DATES' };
      if (!s.totals)
        return { session: s.name, checked: false, why: 'NO_TOTALS' };
      let aggregated = ZERO;
      let perDoc = ZERO;
      let outOf = ZERO;
      for (const d of args.documents) {
        if (d.input.tillSession !== s.name) continue;
        const g = grossOf(d);
        if (isTotal(d.route.route)) aggregated += g;
        else if (d.route.route === 'document') perDoc += g;
        else outOf += g;
      }
      const books = aggregated + perDoc + outOf;
      const close =
        s.totals.sales - s.totals.returns + s.totals.loyaltyRedeemed;
      return {
        session: s.name,
        checked: true,
        date: s.allDates[0],
        close,
        books,
        aggregated,
        perDocument: perDoc,
        out: outOf,
        difference: close - books,
      };
    })
    .sort((a, b) => (a.session < b.session ? -1 : 1));
  for (const c of sessions)
    if (c.checked && c.difference !== ZERO)
      issues.push({
        code: 'SESSION_TOTAL_DIFFERS',
        text: `Till session ${c.session} (${c.date}): its close says ${money(
          c.close
        )} (sales less returns, plus points redeemed), but its documents come to ${money(
          c.books
        )} (in the totals ${money(c.aggregated)}, sent one by one ${money(
          c.perDocument
        )}, out of scope ${money(c.out)}): a difference of ${money(
          c.difference
        )}. Nothing was adjusted.`,
      });

  return {
    aggregates,
    perDocument: perDocument.map(listed).sort(byDateThenName),
    out: out.map(listed).sort(byDateThenName),
    waiting: [...waitingBy.entries()]
      .map(([date, set]) => ({ date, sessions: [...set].sort() }))
      .sort((a, b) => (a.date < b.date ? -1 : 1)),
    tieOut: {
      ties: !issues.some((i) => i.code === 'TIE_OUT_DIFFERS'),
      byCode: byCodeRows,
    },
    sessions,
    issues,
  };
}
