/**
 * Issue 432: v0.4.78 and v0.4.79 left invoices with a payment from Frappe Books
 * out of year-end rates, so an accountant may have booked their gain or loss by
 * hand. Rates that name such an invoice for the first time would count it
 * twice. This finds the entries that can be one, for a person to look at: a
 * line on the invoice's own account and party (or an entry linked to the
 * invoice), since its date, whose other side is only income, expense or an
 * account of exchange gains and losses.
 *
 * Judged by the day of the rates (finance-architect, 28 December 2026):
 * - taken back on or before that day: nothing to say;
 * - `before`: dated before it and not taken back by then;
 * - `sameDay`: dated on it, also when it is taken back later, as the gain of
 *   that day is in the books already.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { dateToISO } from './money';

type Row = Record<string, unknown>;
type Ref = { schemaName: string; name: string };

export interface RateByHand {
  name: string;
  date: string;
  when: 'before' | 'sameDay';
  /** The entry that takes it back after the day of the rates. */
  takenBackBy?: { name: string; date: string };
  /** The invoices it can be for: linked ones, else all of its party. */
  invoices: Ref[];
  linked: boolean;
  /** Its other side is an account of exchange gains and losses. */
  onExchange: boolean;
}

interface Candidate {
  name: string;
  date: string;
  /** Per account and party, debit positive. */
  moves: Map<string, Money>;
  linked: Ref[];
  onExchange: boolean;
}

const at = (account: unknown, party: unknown) =>
  `${String(account)}\u0000${String(party ?? '')}`;

/** Whether `b` is the opposite of `a` on every account and party. */
const takesBack = (a: Candidate, b: Candidate) =>
  a.moves.size === b.moves.size &&
  [...a.moves].every(([key, sum]) => b.moves.get(key)?.eq(sum.neg()));

export async function ratesByHand(
  fyo: Fyo,
  invoices: Ref[],
  date: string
): Promise<RateByHand[]> {
  if (!invoices.length) return [];
  const known: (Ref & { key: string; date: string })[] = [];
  for (const { schemaName, name } of invoices) {
    const [row] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['account', 'party', 'date'],
      filters: { name },
    })) as Row[];
    if (row)
      known.push({
        schemaName,
        name,
        key: at(row.account, row.party),
        date: dateToISO(row.date) ?? '',
      });
  }
  const all = await candidates(fyo, new Set(known.map((i) => i.key)));

  // Each entry takes back one, the next one that does; so a gain booked again
  // for the next year isn't paired with the first.
  const backOf = new Map<Candidate, Candidate>();
  const used = new Set<Candidate>();
  for (const one of all) {
    if (used.has(one)) continue;
    const back = all.find(
      (x) =>
        x !== one && !used.has(x) && x.date >= one.date && takesBack(one, x)
    );
    if (!back) continue;
    backOf.set(one, back);
    used.add(one);
    used.add(back);
  }
  const backs = new Set(backOf.values());

  const found: RateByHand[] = [];
  for (const one of all) {
    if (one.date > date || backs.has(one)) continue;
    const back = backOf.get(one);
    if (back && back.date <= date) continue;
    const linked = known.filter((i) =>
      one.linked.some((l) => l.schemaName === i.schemaName && l.name === i.name)
    );
    // Linked to other invoices only: it is about those.
    if (!linked.length && one.linked.length) continue;
    const of = linked.length
      ? linked
      : known.filter((i) => one.moves.has(i.key) && i.date <= one.date);
    if (!of.length) continue;
    found.push({
      name: one.name,
      date: one.date,
      when: one.date === date ? 'sameDay' : 'before',
      ...(back ? { takenBackBy: { name: back.name, date: back.date } } : {}),
      invoices: of.map(({ schemaName, name }) => ({ schemaName, name })),
      linked: linked.length > 0,
      onExchange: one.onExchange,
    });
  }
  const first = (x: RateByHand) => Number(x.linked) * 2 + Number(x.onExchange);
  return found.sort((a, b) => first(b) - first(a));
}

/**
 * The posted entries, by date, that can be a rate booked by hand: they move
 * one of these accounts and parties, and income or expense, and nothing else.
 */
async function candidates(fyo: Fyo, keys: Set<string>): Promise<Candidate[]> {
  const accounts = new Set([...keys].map((key) => key.split('\u0000')[0]));
  const touching = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'party', 'referenceName', 'heldTaxOf'],
    filters: { account: ['in', [...accounts]] },
  })) as Row[];
  // A line that names an invoice pays it, or is Pacioli's own rate.
  const parents = [
    ...new Set(
      touching
        .filter((l) => !l.referenceName && !l.heldTaxOf)
        .filter((l) => !l.party || keys.has(at(l.account, l.party)))
        .map((l) => String(l.parent))
    ),
  ];
  if (!parents.length) return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'revaluationBasis'],
    filters: { name: ['in', parents], submitted: true, cancelled: false },
  })) as Row[];
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'party', 'debit', 'credit', 'referenceName'],
    filters: { parent: ['in', parents] },
  })) as Row[];
  const links = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryLink, {
    fields: ['parent', 'linkedType', 'linkedName'],
    filters: { parent: ['in', parents] },
  })) as Row[];
  const results = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { rootType: ['in', ['Income', 'Expense']] },
      })) as Row[]
    ).map((a) => String(a.name))
  );
  // The accounts Pacioli's own rates and settlements use, whatever their type:
  // in Vietnam the one for rates is equity (413).
  const settings = fyo.singles.AccountingSettings;
  const exchange = new Set(
    [
      settings?.exchangeRevaluationAccount,
      settings?.exchangeGainAccount,
      settings?.exchangeLossAccount,
    ]
      .filter(Boolean)
      .map(String)
  );
  const money = (v: unknown) => fyo.pesa(String(v || 0));
  const out: Candidate[] = [];
  for (const entry of entries) {
    if (entry.revaluationBasis) continue;
    const linked = links
      .filter(
        (l) => l.parent === entry.name && /Invoice$/.test(String(l.linkedType))
      )
      .map((l) => ({
        schemaName: String(l.linkedType),
        name: String(l.linkedName),
      }));
    const moves = new Map<string, Money>();
    let fits = true;
    let result = false;
    let onExchange = false;
    for (const l of lines.filter((x) => x.parent === entry.name)) {
      if (exchange.has(String(l.account)) || results.has(String(l.account))) {
        result = true;
        if (exchange.has(String(l.account))) onExchange = true;
        continue;
      }
      if (l.referenceName || !accounts.has(String(l.account))) {
        fits = false;
        break;
      }
      const key = at(l.account, l.party);
      const sum = moves.get(key) ?? money(0);
      moves.set(key, sum.add(money(l.debit)).sub(money(l.credit)));
    }
    if (!fits || !result || [...moves.values()].every((m) => m.isZero()))
      continue;
    out.push({
      name: String(entry.name),
      date: dateToISO(entry.date) ?? '',
      moves,
      linked,
      onExchange,
    });
  }
  return out.sort((a, b) => (a.date + a.name < b.date + b.name ? -1 : 1));
}
