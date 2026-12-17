/**
 * Issue 111 A (task vn11, verdicts v16 to v18; asked by the lead): entries
 * with several parties nobody thought of. 400 random ones, each checked by
 * adding up its own lines here, with none of the tool's code:
 * - what the year counts and what it lists as not counted add up to what the
 *   entry bought and sold, each way and never more (no cost or income twice);
 * - the one amount it may leave unsaid is another party's, by that party's
 *   own lines, in an entry that has nothing else;
 * - every loan and capital line of a related party, or of nobody, is listed;
 * - a related party any of it names never has "no transactions".
 * The seed is in each message. Synthetic data (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
const ME = 'Parent (sample)';
const SIS = 'Sister (sample)';
/** Related from July only: another party on these entries' day. */
const LATER = 'Later sister (sample)';
const SUP = 'Supplier (sample)';
/** Related, in one entry whose amounts are all listed, none counted. */
const COUSIN = 'Cousin (sample)';
/** Related, with only a loan. */
const LENDER = 'Lender (sample)';
const RELATED = [ME, SIS];
const PARTIES = [ME, SIS, LATER, SUP];

type Kind =
  | 'interestPaid'
  | 'interestEarned'
  | 'cost'
  | 'income'
  | 'vat'
  | 'owed'
  | 'cash'
  | 'loan'
  | 'capital';
/** The accounts, and what each is in words of the form. */
const ACCOUNTS: [string, Kind][] = [
  ['64227', 'cost'],
  ['242-05', 'cost'],
  ['2411', 'cost'],
  ['635-05', 'interestPaid'],
  ['515-05', 'interestEarned'],
  ['5113-05', 'income'],
  ['3387', 'income'],
  ['1331', 'vat'],
  ['33311', 'vat'],
  ['331', 'owed'],
  ['331', 'owed'],
  ['131', 'owed'],
  ['131', 'owed'],
  ['3388-05', 'owed'],
  ['1388', 'owed'],
  ['1121-02', 'cash'],
  ['1288', 'loan'],
  ['3411', 'loan'],
  ['4111', 'capital'],
  ['2281', 'capital'],
];
/** The accounts a journal entry's line can't name a party on. */
const NO_PARTY = [
  '64227',
  '635-05',
  '515-05',
  '5113-05',
  '1331',
  '33311',
  '1121-02',
  '4111',
];
/** Debit (+) or credit (−), in thousands of đồng. */
interface L {
  account: string;
  kind: Kind;
  net: number;
  party?: string;
}

/** The same numbers every run (mulberry32). */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
function randomEntry(seed: number): L[] {
  const next = random(seed);
  const of = <T>(list: T[]) => list[Math.floor(next() * list.length)];
  const lines: L[] = [];
  const add = (net: number) => {
    const [account, kind] = of(ACCOUNTS);
    const named = NO_PARTY.includes(account) ? 0 : kind === 'owed' ? 0.95 : 0.4;
    lines.push({
      account,
      kind,
      net,
      ...(next() < named ? { party: of(PARTIES) } : {}),
    });
  };
  // Few amounts, so that lines often match, cancel or add up.
  const n = 2 + Math.floor(next() * 5);
  for (let i = 0; i < n; i++)
    add((next() < 0.5 ? 1 : -1) * of([1000, 2000, 3000, 5000, 10_000]));
  const left = lines.reduce((a, l) => a + l.net, 0);
  if (left) add(-left);
  return lines;
}

const sum = (list: number[]) => list.reduce((a, v) => a + v, 0);
const plus = (v: number) => Math.max(v, 0);
const num = (v: string) => Number(v) / 1000;

test('setup: two related parties, one related later, and one who isn’t', async () => {
  for (const [name, relatedParty, relatedSince] of [
    [ME, 'a'],
    [SIS, 'b'],
    [LATER, 'b', '2026-07-01'],
    [SUP, ''],
    [COUSIN, 'g'],
    [LENDER, 'g'],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name,
        role: 'Both',
        ...(relatedParty ? { relatedParty } : {}),
        ...(relatedSince
          ? { relatedSince: parseCalendarDate(relatedSince) }
          : {}),
      })
      .sync();
});

test('400 random entries: every amount of a related party is counted, listed, or left out for a named reason', async (t) => {
  const entries = new Map<string, { seed: number; lines: L[] }>();
  for (let seed = 1; entries.size < 400; seed++) {
    const lines = randomEntry(seed);
    const parties = new Set(lines.map((l) => l.party).filter(Boolean));
    if (parties.size < 2 || !RELATED.some((p) => parties.has(p))) continue;
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: parseCalendarDate('2026-05-10'),
      accounts: lines.map((l) => ({
        account: accountName(l.account),
        debit: fyo.pesa(plus(l.net) * 1000),
        credit: fyo.pesa(plus(-l.net) * 1000),
        party: l.party,
      })),
    } as DocValueMap);
    await doc.sync();
    await doc.submit();
    entries.set(String(doc.name), { seed, lines });
  }
  // Another pays the cousin's bill in the same entry (v18 S2); a loan alone.
  for (const lines of [
    [
      ['64227', 10_000_000],
      ['331', -10_000_000, COUSIN],
      ['331', 10_000_000, COUSIN],
      ['3388-05', -10_000_000, SUP],
    ],
    [
      ['1121-02', 50_000_000],
      ['3411', -50_000_000, LENDER],
    ],
  ] as [string, number, string?][][]) {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: parseCalendarDate('2026-05-11'),
      accounts: lines.map(([account, v, party]) => ({
        account: accountName(account),
        debit: fyo.pesa(plus(v)),
        credit: fyo.pesa(plus(-v)),
        party,
      })),
    } as DocValueMap);
    await doc.sync();
    await doc.submit();
  }
  const r = (
    await invokeAgentTool(fyo, 'get_related_party_transactions', { year: 2026 })
  ).result as Any;

  const wrong: string[] = [];
  let counted = 0;
  let listed = 0;
  let others = 0;
  for (const [name, { seed, lines }] of entries) {
    const say = (what: string) =>
      wrong.push(
        `seed ${seed}: ${what} in ${lines
          .map((l) => `${l.account} ${l.party ?? '-'} ${l.net}`)
          .join(', ')}`
      );
    const net = (...kinds: Kind[]) =>
      sum(lines.filter((l) => kinds.includes(l.kind)).map((l) => l.net));
    // What it bought and sold, each with its sign; a cost given back beyond
    // the entry's costs is a sale, as everywhere on this page.
    const cost = net('cost');
    const bought = [net('interestPaid'), plus(cost)];
    const sold = [-net('interestEarned'), -net('income') + plus(-cost)];
    const vat = net('vat');

    const placed = r.notPlaced.lines.filter((l: Any) => l.name === name);
    const rest = r.severalParties.find((d: Any) => d.name === name);
    const got = (side: 'bought' | 'sold', sign: 1 | -1) => ({
      counted: sum(placed.map((l: Any) => plus(sign * num(l[side])))),
      listed: rest
        ? plus(sign * num(rest[side])) +
          plus(
            sign *
              num(side === 'bought' ? rest.interestPaid : rest.interestEarned)
          )
        : 0,
    });
    if (placed.some((l: Any) => !RELATED.includes(l.party)))
      say('counted for a party who isn’t related');

    // Owed to a party (−1): bought, or a sale given back. It owes (1): sold,
    // or a purchase given back.
    for (const way of [-1, 1] as const) {
      const [first, other] =
        way === -1
          ? ([bought, sold, 'bought', 'sold'] as const)
          : ([sold, bought, 'sold', 'bought'] as const);
      const has = sum(first.map(plus)) + sum(other.map((v) => plus(-v)));
      const a = got(first === bought ? 'bought' : 'sold', 1);
      const b = got(other === bought ? 'bought' : 'sold', -1);
      const isCounted = a.counted + b.counted;
      const isListed = a.listed + b.listed;
      counted += isCounted ? 1 : 0;
      listed += isListed ? 1 : 0;
      const withVat = has ? has + plus(-way * vat) : 0;
      if (isCounted + isListed > withVat)
        say(`${isCounted + isListed} said of ${withVat}`);
      if (isListed > has) say(`${isListed} listed of ${has}, before VAT`);
      if (isCounted + isListed >= has) continue;
      // Less than it has: only when the rest is another party's by name.
      const own = (who: (p: string) => boolean) =>
        sum(
          lines
            .filter((l) => l.kind === 'owed' && l.party && who(l.party))
            .map((l) => way * l.net)
        );
      const nothingElse = lines.every((l) =>
        l.party
          ? l.kind === 'vat' || (l.kind === 'owed' && way * l.net > 0)
          : !['owed', 'cash', 'loan', 'capital'].includes(l.kind)
      );
      const notTheirs = own((p) => !RELATED.includes(p));
      if (nothingElse && isCounted + notTheirs === withVat) others++;
      else say(`${has - isCounted - isListed} of ${has} on no list`);
    }

    // Loans and capital: each line of a related party, or of nobody.
    const kinds = (kind: 'loan' | 'capital', who: (p?: string) => boolean) =>
      lines
        .filter((l) => l.kind === kind && who(l.party))
        .map((l) => Math.abs(l.net))
        .sort((x, y) => x - y)
        .join();
    const amounts = (list: Any[]) =>
      list
        .map(
          (x) =>
            num(x.amount ?? '0') + num(x.debit ?? '0') + num(x.credit ?? '0')
        )
        .sort((x, y) => x - y)
        .join();
    const theirs = (list: Any[]) =>
      amounts(
        list.flatMap((x) => x.documents).filter((d: Any) => d.name === name)
      );
    const related = (p?: string) => !!p && RELATED.includes(p);
    if (theirs(r.notOnForm.loans) !== kinds('loan', related))
      say('a loan of a related party isn’t listed');
    if (theirs(r.notOnForm.capital) !== kinds('capital', related))
      say('capital of a related party isn’t listed');
    if (amounts(rest?.loans ?? []) !== kinds('loan', (p) => !p))
      say('a loan that names nobody isn’t listed');
    if (amounts(rest?.capital ?? []) !== kinds('capital', (p) => !p))
      say('capital that names nobody isn’t listed');
    if (rest) {
      const here = RELATED.filter((p) => lines.some((l) => l.party === p));
      if ([...rest.parties].sort().join() !== here.sort().join())
        say(`listed for ${rest.parties}`);
    }
  }
  t.deepEqual(
    wrong.slice(0, 10),
    [],
    `${wrong.length} of ${entries.size} entries wrong`
  );
  // The entries do what they are for: each outcome happens often.
  t.ok(counted > 40, `${counted} amounts counted`);
  t.ok(listed > 100, `${listed} listed as not counted`);
  t.ok(others > 0, `${others} another party’s by name`);
  t.deepEqual(
    r.parties.map((p: Any) => [p.party, p.hasTransactions]),
    [
      [COUSIN, true],
      [LATER, false],
      [LENDER, true],
      [ME, true],
      [SIS, true],
    ],
    'only listed, or only a loan: it has some; the one related later has none'
  );
});

closeTestFyo(fyo, __filename);
