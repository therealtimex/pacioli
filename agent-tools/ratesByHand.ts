/**
 * Issue 432: v0.4.78 to v0.4.81 left invoices with a payment from Frappe Books
 * out of year-end rates, so an accountant may have booked their gain or loss by
 * hand. Rates that name such an invoice for the first time would count it
 * twice. This finds the entries that can be one, for a person to look at: a
 * line on the invoice's own account and party (or an entry linked to the
 * invoice), since its date, against income, expense or an account of exchange
 * gains and losses. Accountants book the whole year end in one entry, so it can
 * also have lines on the bank, on loans and on other parties, unless it looks
 * like a payment.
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
import { companyCurrency } from './helpers';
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
  /** Money and loans it has a line on: those stay when it is taken back. */
  alsoOn: string[];
  /** Its other side is an account of exchange gains and losses. */
  onExchange: boolean;
}

interface Candidate {
  name: string;
  date: string;
  /** Per account and party, debit positive. */
  moves: Map<string, Money>;
  linked: Ref[];
  alsoOn: string[];
  onExchange: boolean;
}

const at = (account: unknown, party: unknown) =>
  `${String(account)}\u0000${String(party ?? '')}`;

/**
 * What takes back each line of each entry: per account and party the next
 * entry with the opposite, each used once; so a gain booked again for the next
 * year isn't paired with the first, and one entry can take back several.
 */
function pairs(all: Candidate[]) {
  const backOf = new Map<Candidate, Map<string, Candidate>>();
  const backs = new Map<Candidate, Set<string>>();
  for (const one of all) {
    backOf.set(one, new Map());
    backs.set(one, new Set());
  }
  all.forEach((one, n) => {
    for (const [key, sum] of one.moves) {
      if (sum.isZero() || backs.get(one)!.has(key)) continue;
      const back = all
        .slice(n + 1)
        .find(
          (x) => !backs.get(x)!.has(key) && x.moves.get(key)?.eq(sum.neg())
        );
      if (!back) continue;
      backOf.get(one)!.set(key, back);
      backs.get(back)!.add(key);
    }
  });
  return { backOf, backs };
}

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

  const { backOf, backs } = pairs(all);
  const found: RateByHand[] = [];
  for (const one of all) {
    if (one.date > date) continue;
    const linked = known.filter((i) =>
      one.linked.some((l) => l.schemaName === i.schemaName && l.name === i.name)
    );
    // Linked to other invoices only: it is about those.
    if (!linked.length && one.linked.length) continue;
    // Only what is not taken back by the day of the rates, nor takes back.
    const takenBack: Candidate[] = [];
    const of = (
      linked.length ? linked : known.filter((i) => i.date <= one.date)
    ).filter((i) => {
      const moved = [...one.moves].filter(([, sum]) => !sum.isZero());
      const own = moved.filter(([key]) => key === i.key);
      if (!own.length && !linked.length) return false;
      const open = (own.length ? own : moved).filter(([key]) => {
        const back = backOf.get(one)!.get(key);
        return !backs.get(one)!.has(key) && !(back && back.date <= date);
      });
      for (const [key] of open) {
        const back = backOf.get(one)!.get(key);
        if (back) takenBack.push(back);
      }
      return open.length > 0;
    });
    if (!of.length) continue;
    const [back] = takenBack;
    found.push({
      name: one.name,
      date: one.date,
      when: one.date === date ? 'sameDay' : 'before',
      ...(back ? { takenBackBy: { name: back.name, date: back.date } } : {}),
      invoices: of.map(({ schemaName, name }) => ({ schemaName, name })),
      linked: linked.length > 0,
      alsoOn: one.alsoOn,
      onExchange: one.onExchange,
    });
  }
  const first = (x: RateByHand) => Number(x.linked) * 2 + Number(x.onExchange);
  return found.sort((a, b) => first(b) - first(a));
}

/**
 * The posted entries, by date, that can be a rate booked by hand: they move
 * one of these accounts and parties, and income or expense, and else only what
 * year-end rates move too.
 */
async function candidates(fyo: Fyo, keys: Set<string>): Promise<Candidate[]> {
  const accounts = new Set([...keys].map((key) => key.split('\u0000')[0]));
  const others = await otherAccounts(fyo);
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
    fields: [
      ...['parent', 'account', 'party', 'debit', 'credit', 'referenceName'],
      ...['foreignDebit', 'foreignCredit'],
    ],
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
    const own = lines.filter((x) => x.parent === entry.name);
    for (const l of own) {
      if (exchange.has(String(l.account)) || results.has(String(l.account))) {
        result = true;
        if (exchange.has(String(l.account))) onExchange = true;
        continue;
      }
      if (
        l.referenceName ||
        !(accounts.has(String(l.account)) || others.has(String(l.account)))
      ) {
        fits = false;
        break;
      }
      const key = at(l.account, l.party);
      const sum = moves.get(key) ?? money(0);
      moves.set(key, sum.add(money(l.debit)).sub(money(l.credit)));
    }
    if (!fits || !result || [...moves.values()].every((m) => m.isZero()))
      continue;
    // Payments use the accounts for gain and loss, never the one for rates.
    const onRates = own.some(
      (l) => l.account === settings?.exchangeRevaluationAccount
    );
    if (isPayment(fyo, own, moves, others, onRates)) continue;
    out.push({
      name: String(entry.name),
      date: dateToISO(entry.date) ?? '',
      moves,
      linked,
      alsoOn: [
        ...new Set(
          own
            .map((l) => String(l.account))
            .filter((name) => (others.get(name) ?? 'party') !== 'party')
        ),
      ].sort(),
      onExchange,
    });
  }
  return out.sort((a, b) => (a.date + a.name < b.date + b.name ? -1 : 1));
}

type Other = 'party' | 'money' | 'loan';

/** What year-end rates move besides an invoice, by the account's name. */
async function otherAccounts(fyo: Fyo): Promise<Map<string, Other>> {
  const base = companyCurrency(fyo);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'currency', 'rootType'],
    filters: { isGroup: false },
  })) as Row[];
  const out = new Map<string, Other>();
  for (const { name, accountType, currency, rootType } of rows) {
    const isParty = /^(Receivable|Payable)$/.test(String(accountType));
    const isMoney = /^(Bank|Cash)$/.test(String(accountType));
    if (isParty || isMoney || (currency && currency !== base))
      out.set(
        String(name),
        isParty ? 'party' : isMoney || rootType === 'Asset' ? 'money' : 'loan'
      );
  }
  return out;
}

/**
 * Whether an entry with a line on money is a payment, with its exchange
 * difference or a fee: an amount in the other currency moves, or what the bank
 * gets and what the parties owe less are the same but for a small rest. Rates
 * move each by its own difference; those of the bank and of a supplier can be
 * nearly the same by chance, so the rest isn't asked for `onRates`.
 */
function isPayment(
  fyo: Fyo,
  lines: Row[],
  moves: Map<string, Money>,
  others: Map<string, Other>,
  onRates: boolean
): boolean {
  if (!lines.some((l) => others.get(String(l.account)) === 'money'))
    return false;
  if (lines.some((l) => Number(l.foreignDebit) || Number(l.foreignCredit)))
    return true;
  if (onRates) return false;
  let [money, rest] = [fyo.pesa(0), fyo.pesa(0)];
  for (const [key, move] of moves)
    if (others.get(key.split('\u0000')[0]) === 'money') money = money.add(move);
    else rest = rest.add(move);
  return !rest.isZero() && money.add(rest).abs().mul(5).lte(rest.abs());
}
