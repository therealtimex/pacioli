/**
 * Pacioli (#116 piece 3, task vn12): the entries of a period that none of a
 * micro-enterprise's required books takes (#116's "done when": listed, not
 * dropped), with the optional book (S4a–S4d) that would hold each. They are
 * in the ledger all the same: most are entries the group's books don't ask
 * for (group 1 keeps a revenue book only), so this is a list to look
 * through, not a list of mistakes.
 */
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearStartOn, organizationTypeOn } from 'models/organizationType';
import { MICRO_OPTIONAL_BOOKS } from 'regional/vnMicro';
import { microBooksCoverage } from '../books/microSpans';
import { AgentToolError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { checkPeriod } from './statements';

const LIMIT = 50;

const input = s.object({
  fromDate: s.optional(
    s.date("First day (default: the first day of toDate's fiscal year).")
  ),
  toDate: s.optional(s.date('Last day (default: the company’s today).')),
  book: s.optional(
    s.enum(
      [...MICRO_OPTIONAL_BOOKS, 'none'] as const,
      'Only the entries this optional book would hold; none: those no DNSN book takes.'
    )
  ),
  limit: s.optional(
    s.int({ min: 1, max: 500, description: `Entries a page (${LIMIT}).` })
  ),
  offset: s.optional(s.int({ min: 0, description: 'Entries to skip (0).' })),
});
export type MicroCoverageInput = InferShape<typeof input.shape>;

/** Refused for a company that is micro on no day of the period. */
function notMicro(fromDate: string, toDate: string, type: string | null) {
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `From ${fromDate} to ${toDate} this company is not a micro-enterprise (organization type ${
      type ?? 'not set'
    }), so Circular 58/2026's books don't apply. Nothing was read.`,
    { reason: 'NOT_MICRO', organizationType: type, fromDate, toDate }
  );
}

export async function microUntaken(ctx: ToolContext, args: MicroCoverageInput) {
  const { fyo } = ctx;
  const toDate = args.toDate ?? (await companyToday(fyo));
  const fromDate = args.fromDate ?? (await fiscalYearStartOn(fyo, toDate));
  checkPeriod('fromDate', fromDate, 'toDate', toDate);
  const cov = await microBooksCoverage(ctx, { fromDate, toDate });
  if (!cov.spans.some((x) => x.group !== null || x.missing))
    throw notMicro(fromDate, toDate, await organizationTypeOn(fyo, toDate));
  const all = cov.spans.flatMap((x) =>
    x.untaken.map((u) => ({ ...u, group: x.group! }))
  );
  const held = (id: string) => all.filter((u) => u.optional.includes(id));
  const inNone = all.filter((u) => !u.optional.length);
  const chosen =
    args.book === undefined
      ? all
      : args.book === 'none'
      ? inNone
      : held(args.book);
  const offset = args.offset ?? 0;
  const page = chosen.slice(offset, offset + (args.limit ?? LIMIT));
  const next = offset + page.length;
  return {
    fromDate,
    toDate,
    preview: true as const,
    /** The days of one group each, with its required books. */
    spans: cov.spans.map((x) => ({
      fromDate: x.fromDate,
      toDate: x.toDate,
      group: x.group,
      ...(x.missing ? { missing: x.missing } : {}),
      books: x.books.map((b) => b.id),
      count: x.untaken.length,
    })),
    /** Entries none of the required books takes, in the period. */
    total: all.length,
    /** How many each optional book would hold (an entry may be in two). */
    byOptionalBook: MICRO_OPTIONAL_BOOKS.map((book) => ({
      book,
      count: held(book).length,
    })).filter((b) => b.count > 0),
    /** How many no DNSN book takes, the optional ones included. */
    inNoBook: inNone.length,
    book: args.book ?? null,
    count: chosen.length,
    entries: page,
    nextOffset: next < chosen.length ? next : null,
  };
}

export const getMicroUntakenEntriesTool: ReadTool = {
  name: 'get_micro_untaken_entries',
  kind: 'read',
  description:
    "Vietnam (#116, preview): the entries of a period (`fromDate`..`toDate`, default this fiscal year to today) that none of a micro-enterprise's required books takes (Circular 58/2026, by its tax group: `spans` gives each group's days, books and count). They are in the ledger all the same and usually aren't mistakes: a group's books ask only for some entries (group 1's S1-DNSN only for revenue). `total`; `byOptionalBook`: how many each optional book (S4a debts, S4b fixed assets, S4c other taxes, S4d equity; Art. 9, the company may keep them) would hold, an entry can be in two; `inNoBook`: how many no DNSN book takes, the ones to look through with an accountant. `entries`: date, document, party, accounts, `amount` (its debits) and `optional` (those books), by date, paged (`limit`, `offset`, `nextOffset`); `book` narrows to one optional book's or to `none`. An opening that starts the books and closing entries aren't listed. Days with no tax group set list nothing (`missing` says so). Refused when the company is micro on no day of the period.",
  input,
  async run(ctx, args: MicroCoverageInput) {
    return microUntaken(ctx, args);
  },
};
