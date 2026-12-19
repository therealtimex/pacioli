/**
 * Pacioli (#111 C, task vn11): `get_vnd_statement_rates`, what a fiscal
 * year's statements in VND (B01-DN at the year's end, B02-DN and B03-DN over
 * the year) need, what the owner saved and what's still missing, read once
 * for the three forms (Product/UX PRODUCTUX-18 Q2: one ask per year).
 * The owner saves them (POST /api/approvals/settings vndStatementRates); an
 * agent never does (lead, C1 (a)): it tells the owner what's missing.
 */
import { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { booksCurrency, booksInVnd } from 'models/regionalModels/vn/vndFigures';
import { VND_STATEMENT_RATE } from 'models/regionalModels/vn/vndStatementRates';
import { AgentToolError, fieldError } from '../errors';
import { fiscalYearOf, previousFiscalYear } from '../forms/fiscalYear';
import { savedYearInput } from '../forms/savedRates';
import { TRANSLATABLE_FORMS, TranslationInput } from '../forms/translate';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { readStatutoryForm } from './forms';

const input = s.object({
  fiscalYear: s.date(
    'A day of the fiscal year (its first day, say): the year the statements are for.'
  ),
});
type Args = InferShape<typeof input.shape>;

interface Need {
  input: string;
  words: string;
  date?: string;
  account?: string;
  forms: string[];
}

/** At most this many reads per form: each fills the rates it was refused for. */
const PASSES = 8;

const needKey = (m: {
  input: string;
  date?: string;
  account?: string;
  words: string;
}) =>
  m.date || m.account
    ? `${m.input}|${m.date ?? m.account ?? ''}`
    : `${m.input}|${m.words}`;

/** Placeholders for what's missing, so the next read finds what else is. */
function fill(
  t: TranslationInput,
  m: { input: string; date?: string; account?: string }
) {
  if (m.input === 'spotRates' && m.date)
    t.spotRates = [...(t.spotRates ?? []), { date: m.date, rate: '1' }];
  else if (m.input === 'equityAtStart' && m.account)
    t.equityAtStart = [
      ...(t.equityAtStart ?? []).filter((e) => e.account !== m.account),
      { account: m.account, amount: '0' },
    ];
  else (t as Record<string, unknown>)[m.input] = '1';
}

/** At most this many ended years are listed, newest first. */
const YEARS_LISTED = 20;

/**
 * #111 C2 (Product/UX 18 S2-1): the fiscal years that have ended, from the
 * one holding the books' first entry, newest first; and, while none has,
 * the day the first one ends (that of today's year when nothing is posted).
 */
async function endedYears(
  fyo: Fyo,
  today: string
): Promise<{
  ended: { fromDate: string; toDate: string }[];
  firstEnds: string | null;
}> {
  const first = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date'],
    filters: { reverted: false },
    orderBy: 'date',
    order: 'asc',
    limit: 1,
  })) as { date: string | Date }[];
  const began = first[0] ? isoDay(first[0].date) : today;
  const ended: { fromDate: string; toDate: string }[] = [];
  let fy = await fiscalYearOf(fyo, today);
  while (ended.length < YEARS_LISTED) {
    fy = await previousFiscalYear(fyo, fy);
    if (fy.end < began) break;
    ended.push({ fromDate: fy.start, toDate: fy.end });
  }
  const firstEnds = ended.length ? null : (await fiscalYearOf(fyo, began)).end;
  return { ended, firstEnds };
}

const isoDay = (v: string | Date) =>
  typeof v === 'string' ? v.slice(0, 10) : v.toISOString().slice(0, 10);

export const getVndStatementRates: ReadTool = {
  name: 'get_vnd_statement_rates',
  kind: 'read',
  description:
    "Vietnam, Circular 99 (#111 C, preview): a fiscal year's statements in VND for a company keeping its books in another currency. Read once for the year's three statements (B01-DN at the year's end, B02-DN and B03-DN over the year): `needs`, everything they need (each with `input` as get_statutory_form's translation names it, `words`, a movement's `date` or an equity account's `account`, and the `forms` needing it); `missing`, the needs the owner hasn't saved; `saved`, the rates in use (`used`: each with savedOn, and fromYearBefore when this year's opening or comparative rate is the year before's), the day of the latest save (`savedOn`), when replaced rates were saved (`replacedOn`) and the `earlier` values. A movement needs a rate saved for its own day. Equity at the start saved against other books than now is missing again. C3: equity at the start the owner hasn't saved is worked out from the year before's B01-DN in VND (its equity at the year's end, account by account) when that year's rates are complete; it is never stored, and shows in `used` with `fromStatement` (that year). A saved figure that differs from it carries `workedOut` (the figure the year before's statement gives): mention it to the owner; nothing is refused. When a year's rates aren't complete the chain stops there: `chainStops` names it, and so does each equity item still missing. The owner saves them (POST /api/approvals/settings vndStatementRates); an agent never does: tell the owner what's missing. With nothing missing, get_statutory_form or print_statutory_form with translation {saved: true} gives each statement in VND. `complete`: nothing missing and no form refused (a form's `refused` says why). `ended`: whether the year has ended; `years`: the fiscal years that have ended, newest first, from the one holding the books' first entry (at most 20); `firstEnds`: while none has, the day the first one ends. Refused on books kept in VND or outside Vietnam (BUSINESS_RULE_VIOLATION).",
  input,
  async run(ctx, args: Args) {
    const { fyo } = ctx;
    if (
      fyo.singles.SystemSettings?.countryCode !== 'vn' ||
      !fyo.schemaMap[VND_STATEMENT_RATE]
    )
      throw fieldError(
        'fiscalYear',
        'Statements in VND are for a company in Vietnam keeping its books in another currency.',
        'BUSINESS_RULE_VIOLATION'
      );
    if (booksInVnd(fyo))
      throw fieldError(
        'fiscalYear',
        'This company keeps its books in VND, so its statements are in VND already.',
        'BUSINESS_RULE_VIOLATION'
      );
    const fy = await fiscalYearOf(fyo, args.fiscalYear);
    const saved = await savedYearInput(fyo, fy);
    const needs = new Map<string, Need>();
    const missing = new Map<string, Need>();
    const forms: Record<string, unknown>[] = [];
    // Pass 1 asks with nothing filled in: everything the forms read.
    // Pass 2 asks with the saved rates: what's missing of it.
    for (const [list, start] of [
      [needs, { exactSpotDays: true } as TranslationInput],
      [missing, saved.input],
    ] as const) {
      for (const form of TRANSLATABLE_FORMS) {
        const t = JSON.parse(JSON.stringify(start)) as TranslationInput;
        const dates =
          form === 'VN-B01-DN'
            ? { asOf: fy.end }
            : { fromDate: fy.start, toDate: fy.end };
        let refused: Record<string, unknown> | null = null;
        for (let pass = 0; pass < PASSES; pass++) {
          try {
            await readStatutoryForm(ctx, { form, ...dates, translation: t });
            break;
          } catch (e) {
            const d = (e instanceof AgentToolError ? e.details : null) as {
              reason?: string;
              missing?: {
                input: string;
                words: string;
                date?: string;
                account?: string;
              }[];
            } | null;
            if (d?.reason !== 'TRANSLATION_RATES_MISSING' || !d.missing) {
              refused = {
                code: (e as AgentToolError).code ?? 'ERROR',
                reason: d?.reason ?? null,
                message: (e as Error).message,
              };
              break;
            }
            for (const m of d.missing) {
              const k = needKey(m);
              const had = list.get(k);
              if (had) had.forms.includes(form) || had.forms.push(form);
              else list.set(k, { ...m, forms: [form] });
              fill(t, m);
            }
          }
        }
        if (list === missing)
          forms.push({ form, ...dates, ...(refused ? { refused } : {}) });
      }
    }
    const today = await companyToday(fyo);
    // C3 (LEAD-OK-C3): equity at the start not worked out names the year
    // whose rates stop it; only when an equity figure is missing (verifier
    // v39 S3-1: books starting this year have nothing to work out).
    const stops = [...missing.values()].some((m) => m.input === 'equityAtStart')
      ? saved.chainStops
      : null;
    const left = [...missing.values()].map((m) =>
      m.input === 'equityAtStart' && stops
        ? {
            ...m,
            words: `${m.words} (not worked out from a statement: the rates for ${stops.start} – ${stops.end} aren't complete)`,
            chainStops: { fromDate: stops.start, toDate: stops.end },
          }
        : m
    );
    // Verifier v35 S4: a form refused for another reason isn't complete.
    const refused = forms.some((f) => f.refused);
    const years = await endedYears(fyo, today);
    return {
      fiscalYear: { fromDate: fy.start, toDate: fy.end },
      ended: fy.end < today,
      years: years.ended,
      firstEnds: years.firstEnds,
      booksCurrency: booksCurrency(fyo),
      needs: [...needs.values()],
      missing: left,
      complete: left.length === 0 && !refused,
      chainStops: stops ? { fromDate: stops.start, toDate: stops.end } : null,
      forms,
      saved: {
        used: saved.used,
        savedOn: saved.savedOn,
        replacedOn: saved.replacedOn,
        earlier: saved.earlier.map((r) => ({
          input: r.input,
          key: r.key,
          value: r.value,
          savedOn: r.savedOn,
        })),
      },
    };
  },
};
