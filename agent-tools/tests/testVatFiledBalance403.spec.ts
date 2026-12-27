/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: nothing is lost and nothing counts twice. Over made-up companies,
 * whatever is entered, cancelled, corrected or filed, with a part in [37] or
 * [38], supplementary returns, corrected typing and months without a record:
 *
 *   the credit there is by the documents = the filed [43] + all still named.
 *
 * The left side is added up here from the documents, not by Pacioli. Amounts
 * in million đồng.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { vatFiledPage } from '../vat/setVatFiled';
import { company, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';
import { again as slipAgain, imported } from './customsPapers403';
import { Company, customs, file, save } from './vatFiled403';

const M = 1e6;
const n = (x: unknown) => Math.round(Number(x ?? 0)) / M;
const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
/** More of them: SEEDS=7,8,9 KINDS=gaps. */
const SEEDS = (process.env.SEEDS ?? '1,2,3,4,5').split(',').map(Number);
const KINDS = (
  process.env.KINDS ??
  'all,gaps,only43,customs,gapcus,contractors,declared,reenter,papers'
).split(',') as Kind[];
const STEPS = 22;

/** The same numbers for the same seed (mulberry32). */
function dice(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return {
    below: (k: number) => Math.floor(next() * k),
    one: <T>(all: T[]): T => all[Math.floor(next() * all.length)],
  };
}

interface Paper {
  month: string;
  /** VAT to pay, below zero to deduct. */
  vat: number;
  doc: Any;
  more: Any;
}
interface Filed {
  first43: number;
  last40: number;
  /** The numbers of the first record and the last. */
  first: number;
  last: number;
}

/**
 * - `all`: every month is recorded from the first on, with tax to pay or not;
 * - `gaps`: always a credit, and some months have no record;
 * - `only43`: it starts with June's [43] alone;
 * - `customs`: as `all`, with VAT paid at customs, which Pacioli's own return
 *   leaves out and the filed [24a] has, or a part of it, or not;
 * - `gapcus`: as `gaps`, with VAT paid at customs: what a return without a
 *   record had of it isn't known, so it is asked, and never said as a fact.
 *   Its entries aren't cancelled, and no return claims one twice: after a [22]
 *   from the books Pacioli can't follow that (docs/known-limits.md);
 * - `declared`: as `customs`, but each import has its customs papers, and its
 *   slip is of the same month, a later one, or not there;
 * - `reenter`: as `declared`, and slips are cancelled and entered again, some
 *   with another number, or only the entry that paid them is cancelled;
 * - `papers`: both kinds of import side by side;
 * - `contractors`: as `all`, with payments to a foreign contractor, whose VAT
 *   withheld is in [24], though it is on no bill; and bills of theirs, whose
 *   own VAT is on no return.
 */
type Kind =
  | 'all'
  | 'gaps'
  | 'only43'
  | 'customs'
  | 'gapcus'
  | 'contractors'
  | 'declared'
  | 'reenter'
  | 'papers';

/** A contractor on the owner's list; services, the price with their taxes. */
async function withContractor(c: Company) {
  const add = async (schemaName: string, values: Any) =>
    (c.fyo.doc.getNewDoc(schemaName, values) as Any).sync();
  await add('Party', {
    name: 'Contractor',
    role: 'Supplier',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
  });
  await add('FctReturnChoice', {
    choice: 'fctContractors',
    year: '2026',
    value: JSON.stringify(['Contractor']),
    approverId: 'Owner',
    reason: 'test',
    actionId: 'z',
  });
}
/** Paid to the contractor, so that the VAT withheld, 5%, is this much. */
async function payContractor(c: Company, date: string, vat: number) {
  const amount = c.fyo.pesa(vat * 20 * M);
  const doc = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
    accounts: [
      { account: c.acc('331'), party: 'Contractor', debit: amount },
      { account: c.acc('1121'), credit: amount },
    ],
  } as Any) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
}

/** How often a slip was entered again, so that the spec shows that it was. */
const entered = { same: 0, number: 0, unpaid: 0 };

/** How often the two were compared, the same each time. */
async function play(t: test.Test, kind: Kind, seed: number): Promise<number> {
  const { below, one } = dice(seed * 7919);
  const c: Company = await company(MONTHLY);
  const gaps = kind === 'gaps' || kind === 'gapcus';
  if (kind === 'contractors') await withContractor(c);
  const log: string[] = [];
  const papers: Paper[] = [];
  const filed = new Map<string, Filed>();
  /** Declared imports, by the month of the entry and of the slip. */
  const declared: {
    month: string;
    slip: string | null;
    vat: number;
    doc?: Any;
  }[] = [];
  const isDeclared = kind === 'declared' || kind === 'reenter';
  const slips = (test: (month: string) => boolean) =>
    declared
      .filter((x) => x.slip && test(x.slip))
      .reduce((n, x) => n + x.vat, 0);
  let number = 0;
  let printed = 0;
  /** June and before, as far as June's [43] doesn't have it. */
  let start = 0;

  const enter = async (month: string, vat: number, more: Any = {}) => {
    const day = `${month}-${String(1 + below(28)).padStart(2, '0')}`;
    const doc = more.customs
      ? await customs(c, day, -vat)
      : more.party
      ? await c.buy([[more.own, 1, '6422']], day, { party: more.party })
      : more.contractor
      ? await payContractor(c, day, -vat)
      : vat > 0
      ? await c.sell(vat, day)
      : await c.buy([[-vat * 10, 1, '6422']], day, more);
    papers.push({ month, vat, doc, more });
    log.push(`${vat} on ${day} ${Object.keys(more).join()}`);
  };
  const withPapers = async (month: string, vat: number) => {
    const at = MONTHS.concat('2026-12');
    const slip = one([month, month, at[at.indexOf(month) + 1], null]);
    const day = (m: string) => `${m}-${String(1 + below(28)).padStart(2, '0')}`;
    const [booked, paid] = [day(month), slip && day(slip)];
    const its: typeof declared[number] = { month, slip, vat };
    declared.push(its);
    its.doc = await imported(
      c,
      declared.length,
      booked,
      vat,
      slip === month && paid && paid < booked ? booked : paid
    );
    log.push(`import ${vat} on ${booked}, its slip ${String(slip)}`);
  };
  const correct = async (past: string[]) => {
    const live = declared.filter((x) => x.slip);
    if (live.length < 2) return withPapers(one(past), one([4, 6, 10]));
    const x = one(live);
    type More = { slipNo?: string } | null;
    const other = { slipNo: `B${(printed += 1)}` };
    const more = one<More>([{}, {}, other, other, null]);
    await slipAgain(c, x.doc, more);
    if (!more) x.slip = null;
    entered[more ? (more.slipNo ? 'number' : 'same') : 'unpaid'] += 1;
    log.push(`slip of ${x.vat} again: ${JSON.stringify(more)}`);
  };
  const net = (page: Any, f: Record<string, number>) =>
    Math.round(n(page.net) * M + ((f['37'] ?? 0) - (f['38'] ?? 0)) * M) / M;
  /** All, a part or nothing of what is asked for. */
  const typed = (asks: Any) =>
    Object.fromEntries(
      (['37', '38'] as const)
        .filter((x) => asks[x])
        .map((x) => {
          const all = n(asks[x]);
          return [x, one([all, all, Math.floor(all / 2), 0])];
        })
    );
  const figures = (of: Any, month: string) => {
    const more: Record<string, number> = typed(of.asks);
    let v = net(of, more);
    if (of.asks['24a']) {
      let own = papers
        .filter((x) => x.more.customs && x.month === month)
        .reduce(
          (x, p) => x - p.vat,
          slips((m) => m === month)
        );
      if (kind === 'gapcus' && [...filed.keys()].some((x) => x > month))
        own = 0;
      // Of two kinds in one figure nobody can tell a part, nor of a slip that
      // a later return can have in its [38].
      const mixed =
        kind === 'papers' ||
        (isDeclared && [...filed.keys()].some((x) => x > month));
      const part = mixed ? own : Math.floor(own / 2);
      more['24a'] = one([own, own, part, 0]);
      v -= more['24a'] - n(of.own24a);
    }
    return { ...more, '40': Math.max(v, 0), '43': Math.max(-v, 0) };
  };
  const good = (x: Any) => {
    if (x.status !== 200)
      throw new Error(`${String(x.payload.error)}\n${log.join('\n')}`);
    number += 1;
  };

  const fileNext = async (month: string) => {
    const f = figures(((await vatFiledPage(c.fyo, month)) as Any).now, month);
    good(await file(c, month, f));
    filed.set(month, {
      first43: f['43'],
      last40: f['40'],
      first: number,
      last: number,
    });
    log.push(`filed ${month} ${JSON.stringify(f)}`);
  };
  /** Sent again by the last day: it takes the place of the first. */
  const again = async (month: string) => {
    const its = filed.get(month) as Filed;
    const f = figures(((await vatFiledPage(c.fyo, month)) as Any).now, month);
    const more = {
      kind: 'resent',
      record: its.last,
      filedOn: c.today,
      dueDayMoved: true,
    };
    good(await file(c, month, f, more));
    Object.assign(its, {
      first43: f['43'],
      last40: f['40'],
      first: number,
      last: number,
    });
    log.push(`resent ${month} ${JSON.stringify(f)}`);
  };
  const supplement = async (month: string) => {
    const its = filed.get(month) as Filed;
    const f = figures(((await vatFiledPage(c.fyo, month)) as Any).now, month);
    const more = {
      kind: 'supplementary',
      record: its.last,
      filedOn: c.today,
    };
    good(await file(c, month, f, more));
    Object.assign(its, { last40: f['40'], last: number });
    log.push(`supplementary ${month} ${JSON.stringify(f)}`);
  };
  /** Another part in [37] or [38], typed wrongly before. */
  const mistyped = async (month: string) => {
    const its = filed.get(month) as Filed;
    const { then } = (await vatFiledPage(c.fyo, month)) as Any;
    const f = figures(then, month);
    const v = net(then, f);
    good(
      await save(c, {
        period: month,
        kind: 'corrected',
        record: its.last,
        filedOn: c.today,
        figures: Object.fromEntries(
          Object.entries(f).map(([k, x]) => [k, String(Math.round(x * M))])
        ),
        shown: {
          '40': String(Math.round(Math.max(v, 0) * M)),
          '43': String(Math.round(Math.max(-v, 0) * M)),
        },
      })
    );
    if (its.last === its.first)
      Object.assign(its, { first: number, first43: f['43'] });
    Object.assign(its, { last40: f['40'], last: number });
    log.push(`corrected ${month} ${JSON.stringify(f)}`);
  };

  if (gaps) for (const month of MONTHS) await enter(month, -(300 + below(9)));
  else for (const month of MONTHS) await enter(month, one([40, -35, 8, -12]));
  if (kind === 'only43') {
    start = -20;
    good(await file(c, '2026-06', { '43': 20 }));
  }

  let ok = 0;
  for (let step = 0; step < STEPS; step += 1) {
    const last = [...filed.keys()].sort().pop();
    const after = MONTHS.filter((m) => !last || m > last);
    const open = after[0];
    const roll = below(20);
    const past = MONTHS.filter((m) => m <= (last ?? MONTHS[0]));
    if (step < 2 || roll < 7)
      await enter(
        kind === 'only43' && !below(4)
          ? '2026-06'
          : one(gaps ? past.concat(past) : past),
        one([1, 2, 3, 5, 8, 13]) * one([1, -1]),
        below(2) ? { invoiceNumber: `N${(printed += 1)}` } : {}
      );
    else if ((kind === 'customs' || kind === 'gapcus') && roll > 17)
      await enter(one(past), -one([4, 6, 10]), { customs: true });
    else if (kind === 'reenter' && below(2)) await correct(past);
    else if (isDeclared && roll > 17)
      await withPapers(one(past), one([4, 6, 10]));
    else if (kind === 'papers' && roll > 17)
      await (below(2)
        ? withPapers(one(past), one([4, 6, 10]))
        : enter(one(past), -one([4, 6, 10]), { customs: true }));
    else if (kind === 'contractors' && roll > 17)
      await (below(2)
        ? enter(one(past), -one([4, 6, 10]), { contractor: true })
        : enter(one(past), 0, { party: 'Contractor', own: one([30, 70]) }));
    else if (roll < 10) {
      // Cancelled, and mostly entered again with another amount.
      const live = papers.filter(
        (x) => Math.abs(x.vat) < 100 && !(kind === 'gapcus' && x.more.customs)
      );
      if (!live.length) continue;
      const x = one(live);
      await x.doc.cancel();
      papers.splice(papers.indexOf(x), 1);
      log.push(`cancelled ${x.vat} of ${x.month}`);
      if (below(3))
        await enter(x.month, x.vat + Math.sign(x.vat) * (1 + below(4)), x.more);
    } else if (roll < 15 && open && (open !== '2026-11' || step > 12))
      await fileNext(gaps && after[1] && !below(3) ? after[1] : open);
    else if (roll === 15 && past.some((m) => m < String(last) && !filed.has(m)))
      await fileNext(one(past.filter((m) => !filed.has(m))));
    else if (
      roll === 16 &&
      last &&
      filed.get(last)?.last === filed.get(last)?.first
    )
      await again(last);
    else if (roll < 18 && filed.size) await supplement(one([...filed.keys()]));
    else if (last) {
      const its = filed.get(last) as Filed;
      const month = one([...filed.keys()]);
      const other = filed.get(month) as Filed;
      if (other.last !== other.first) await mistyped(month);
      else if (its.last === its.first) await mistyped(last);
    }

    const now = [...filed.keys()].sort().pop();
    if (!now && kind !== 'only43') continue;
    const next = MONTHS.concat('2026-12').find((m) => !now || m > now);
    const r = (await invokeAgentTool(c.fyo, 'get_vat_return', { period: next }))
      .result as Any;
    const later = (r.issues.find((i: Any) => i.code === 'FILED_LATER')
      ?.periods ?? []) as Any[];
    const imports = r.issues.find((i: Any) => i.code === 'IMPORT_VAT_IN_22');
    const named = later.reduce(
      (x, p) => x + n(p.favour) - n(p.against),
      n(imports?.in38) - n(imports?.over)
    );
    // Declared imports: each slip on one return, or named as on none.
    const issues = (code: string, test = (_: Any) => true) =>
      r.issues
        .filter((i: Any) => i.code === code && test(i))
        .reduce((x: number, i: Any) => x + n(i.amount), 0) as number;
    const which =
      issues('IMPORT_VAT_WHICH_RETURN') + issues('IMPORT_VAT_NOT_SAID');
    const ofPapers = ['IMPORT_RETURN_NOT_RECORDED', 'IMPORT_VAT_LEFT_OUT']
      .map((code) => issues(code, (i) => i.period !== next))
      .reduce((x, y) => x + y, 0);
    const here =
      n(r.indicators.find((i: Any) => i.id === '24a')?.value) +
      issues('IMPORT_RETURN_NOT_RECORDED', (i) => i.period === next);
    const noSlip = declared
      .filter((x) => !x.slip && x.month <= String(next))
      .reduce((x, d) => x + d.vat, 0);
    if (
      here !== slips((m) => m === next) ||
      issues('IMPORT_WAITS_FOR_SLIP') !== noSlip
    ) {
      t.fail(
        `${kind} ${seed}, step ${step}: ${here} here, ${issues(
          'IMPORT_WAITS_FOR_SLIP'
        )} without a slip\n${log.join('\n')}`
      );
      return ok;
    }
    const without = papers.some((x) =>
      MONTHS.some(
        (m) =>
          x.more.customs && m >= x.month && m < String(next) && !filed.has(m)
      )
    );
    if (without && (imports?.in38 || imports?.over)) {
      t.fail(
        `${kind} ${seed}, step ${step}: said as a fact\n${log.join('\n')}`
      );
      return ok;
    }
    const paid = [...filed.values()].reduce((x, f) => x + f.last40, 0);
    const taxed = papers
      .filter((x) => x.month < String(next))
      .reduce((x, p) => x + p.vat, start - slips((m) => m < String(next)));
    const v43 = now ? (filed.get(now) as Filed).first43 : -start;
    // And a document explains every change.
    const want = [v43, Math.round((paid - taxed - v43) * M) / M, 0];
    const got = [
      n(r.indicators.find((i: Any) => i.id === '22').value),
      Math.round((named + ofPapers) * M) / M,
      later.reduce((x, p) => x + Math.abs(n(p.other)), 0),
    ];
    // Asked: it can be all of that, a part of it or nothing.
    const asked = want[1] - got[1];
    const most = [-n(imports?.overAtMost), n(imports?.in38AtMost)];
    if (asked >= most[0] && asked <= most[1] + which) got[1] = want[1];
    if (JSON.stringify(got) === JSON.stringify(want)) ok += 1;
    else {
      t.deepEqual(
        got,
        want,
        `${kind} ${seed}, step ${step}: [22] and what is named\n${log.join(
          '\n'
        )}\n${JSON.stringify(later)}\n${JSON.stringify(imports ?? {})}`
      );
      return ok;
    }
  }
  return ok;
}

for (const kind of KINDS)
  test(`403: the credit is the filed [43] and what is named: ${kind}`, async (t) => {
    let same = 0;
    for (const seed of SEEDS) {
      same += await play(t, kind, seed);
      await closeAll();
    }
    t.ok(same > SEEDS.length * 5, `${same} times the same`);
    if (kind === 'reenter')
      t.ok(
        Object.values(entered).every((x) => x > 0),
        `entered again: ${JSON.stringify(entered)}`
      );
    t.end();
  });
