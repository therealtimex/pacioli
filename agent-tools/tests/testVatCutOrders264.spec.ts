/**
 * Issue 264: every order of events on one order line, up to six steps after
 * the first shipment: ship before and after 31/12/2026, goods back, invoices
 * from a shipment or from the order at 8 % or 10 %, their quantity changed,
 * posted and credited, discarded or cancelled. At each 8 % draft the check
 * agents meet (`assertSaleInCut`) is run on rows held in memory, and compared
 * with the count of units themselves:
 *
 * 1. units at 8 % are never more than left by 31/12 and stayed out. An invoice
 *    made from a shipment doesn't count the units that came back to it: they
 *    await its credit note. One made from the order counts all it bills until
 *    it is credited, since no link says which of its units came back;
 * 2. no draft that v0.4.40 took, and that is right by 1, is refused;
 * 3. so v0.4.40 took some that are refused until an invoice made from the
 *    order is credited. Each is told so, and once that is done it is taken.
 *
 * The whole space, no chance in it. Synthetic (shared rule 9).
 */
import { assertSaleInCut } from '../vatCut';
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const [DEC, JAN, LATE] = ['2026-12-30', '2027-01-03', '2027-01-05'];
/** The order line's quantity. */
const ORDERED = 4;
const STEPS = Number(process.env.VAT_CUT_STEPS ?? 6);

interface Shipment {
  dec: boolean;
  quantity: number;
  back: number;
}
interface Invoice {
  /** The shipment it is made from; null: the order. */
  from: number | null;
  at8: boolean;
  quantity: number;
  credited: number;
  posted: boolean;
}
/** Both in order of making; an invoice given up is taken out. */
interface State {
  shipments: Shipment[];
  invoices: Invoice[];
}

const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
const net = (i: Invoice) => i.quantity - i.credited;
const stayed = (s: Shipment) => s.quantity - s.back;

/* The truth, by the units themselves. */

/** December's units an invoice takes: not those back and still to credit. */
function takes(s: State, i: Invoice): number {
  if (i.from === null) return net(i);
  const { quantity } = s.shipments[i.from];
  const beyond = Math.max(0, net(i) - quantity);
  return Math.min(net(i), stayed(s.shipments[i.from])) + beyond;
}
const taken = (s: State) =>
  sum(s.invoices.filter((i) => i.at8).map((i) => takes(s, i)));
const supply = (s: State) =>
  sum(s.shipments.filter((x) => x.dec).map((x) => stayed(x)));
const right = (s: State) => taken(s) <= supply(s);

/* v0.4.40: all the line's other invoices first, and every return. */
function v0440Takes(s: State, at: number): boolean {
  const own = s.invoices[at];
  if (own.from !== null) return s.shipments[own.from].dec;
  const before =
    sum(s.shipments.map((x) => x.back)) +
    Math.max(0, sum(s.invoices.filter((i) => i !== own).map(net)));
  return (
    own.quantity + before <=
    sum(s.shipments.filter((x) => x.dec).map((x) => x.quantity))
  );
}

/* The check itself, on the state's rows. */
function rows(s: State): Record<string, Any[]> {
  const live = { submitted: 1, cancelled: 0 };
  const t: Record<string, Any[]> = {
    Shipment: [],
    ShipmentItem: [],
    SalesInvoice: [],
    SalesInvoiceItem: [],
  };
  s.shipments.forEach((x, n) => {
    const name = `S${n}`;
    t.Shipment.push({ name, date: x.dec ? DEC : JAN, ...live });
    t.ShipmentItem.push({ parent: name, quantity: x.quantity });
    if (!x.back) return;
    t.Shipment.push({ name: `R${n}`, date: JAN, returnAgainst: name, ...live });
    t.ShipmentItem.push({ parent: `R${n}`, quantity: -x.back });
  });
  s.invoices.forEach((i, n) => {
    const name = `I${n}`;
    const tax = i.at8 ? 'VAT-8-OUT' : 'VAT-10-OUT';
    t.SalesInvoice.push({
      name,
      date: LATE,
      created: new Date(Date.UTC(2027, 0, 5, 1, n)).toISOString(),
      submitted: i.posted ? 1 : 0,
      cancelled: 0,
      backReference: i.from === null ? null : `S${i.from}`,
    });
    t.SalesInvoiceItem.push({ parent: name, quantity: i.quantity, tax });
    if (!i.credited) return;
    t.SalesInvoice.push({
      name: `C${n}`,
      date: LATE,
      created: '2027-01-06T01:00:00.000Z',
      returnAgainst: name,
      ...live,
    });
    t.SalesInvoiceItem.push({ parent: `C${n}`, quantity: -i.credited, tax });
  });
  return t;
}
/** Whether a value passes a filter as the database would. */
const passes = (row: Any, [field, want]: [string, Any]) =>
  field === 'orderItem' ||
  (Array.isArray(want)
    ? want[1].includes(row[field])
    : typeof want === 'boolean'
    ? Boolean(row[field]) === want
    : row[field] === want);

/** Null: taken. Else the refusal's figures. */
async function refusal(s: State, at: number): Promise<Any | null> {
  const t = rows(s);
  const own = s.invoices[at];
  const fyo = {
    singles: { SystemSettings: { countryCode: 'vn' } },
    schemaMap: {},
    db: {
      // Nobody has said how the company pays VAT.
      getSingleValues: () => Promise.resolve([]),
      exists: () => Promise.resolve(true),
      getAllRaw: (schemaName: string, { filters }: Any) =>
        Promise.resolve(
          (t[schemaName] ?? []).filter((r) =>
            Object.entries(filters ?? {}).every((f) => passes(r, f as Any))
          )
        ),
    },
  };
  const doc = {
    fyo,
    schemaName: 'SalesInvoice',
    name: `I${at}`,
    date: LATE,
    backReference: own.from === null ? null : `S${own.from}`,
    items: [
      { item: 'Kệ', orderItem: 'L1', quantity: own.quantity, tax: 'VAT-8-OUT' },
    ],
  };
  try {
    await assertSaleInCut(doc as Any, { field: () => 'tax' });
    return null;
  } catch (e) {
    if ((e as Any).details?.reason !== 'VAT_CUT_ENDED') throw e;
    return (e as Any).details.issues[0].params;
  }
}
/** The state once `units` are credited on 8 % invoices made from the order. */
function creditedOnOrder(s: State, at: number, units: number): State {
  let rest = units;
  return {
    shipments: s.shipments,
    invoices: s.invoices.map((i, n) => {
      if (n === at || !i.at8 || i.from !== null) return i;
      const now = Math.min(rest, net(i));
      rest -= now;
      return { ...i, posted: true, credited: i.credited + now };
    }),
  };
}
/** Units back to shipments with no invoice, not credited on the order's. */
function uncredited(s: State): number {
  const alone = s.shipments.filter(
    (x, k) => x.dec && !s.invoices.some((i) => i.from === k)
  );
  const credits = s.invoices.filter((i) => i.at8 && i.from === null);
  return Math.max(
    0,
    sum(alone.map((x) => x.back)) - sum(credits.map((i) => i.credited))
  );
}

/* What can happen next. `at`: the 8 % draft being saved, to be checked. */
interface Next {
  what: string;
  state: State;
  at?: number;
}
function next(s: State): Next[] {
  const out: Next[] = [];
  const add = (what: string, change: (s: State) => number | void) => {
    const state: State = {
      shipments: s.shipments.map((x) => ({ ...x })),
      invoices: s.invoices.map((i) => ({ ...i })),
    };
    const at = change(state);
    const billed = sum(state.invoices.map(net));
    const sent = sum(state.shipments.map(stayed));
    // Goods back and still billed await a credit note.
    const due = sum(state.shipments.map((x) => x.back));
    if (sent > ORDERED || billed > ORDERED + due) return;
    out.push({ what, state, ...(typeof at === 'number' ? { at } : {}) });
  };
  for (const q of [1, 2]) {
    for (const dec of [true, false])
      add(`ship ${q} in ${dec ? 'December' : 'January'}`, (n) => {
        n.shipments.push({ dec, quantity: q, back: 0 });
      });
    s.shipments.forEach((x, k) => {
      if (stayed(x) >= q)
        add(`${q} of S${k} back`, (n) => {
          n.shipments[k].back += q;
        });
    });
    for (const at8 of [true, false])
      add(`invoice ${q} from the order at ${at8 ? 8 : 10}%`, (n) => {
        const i = { from: null, at8, quantity: q, credited: 0, posted: false };
        return at8 ? n.invoices.push(i) - 1 : void n.invoices.push(i);
      });
    s.invoices.forEach((i, k) => {
      if (net(i) >= q)
        add(`credit ${q} of I${k}`, (n) => {
          n.invoices[k].posted = true;
          n.invoices[k].credited += q;
        });
    });
  }
  s.shipments.forEach((x, k) => {
    // One live invoice to a shipment (ALREADY_LINKED).
    if (!s.invoices.some((i) => i.from === k))
      add(`invoice S${k} at ${x.dec ? 8 : 10}%`, (n) => {
        const at =
          n.invoices.push({
            from: k,
            at8: x.dec,
            quantity: x.quantity,
            credited: 0,
            posted: false,
          }) - 1;
        return x.dec ? at : undefined;
      });
  });
  s.invoices.forEach((i, k) => {
    // An invoice with a credit note can't be cancelled.
    if (!i.credited)
      add(`give up I${k}`, (n) => {
        n.invoices.splice(k, 1);
      });
    if (i.posted) return;
    for (const q of [1, 2, 3, 4])
      add(`save I${k} with ${q} at 8%`, (n) => {
        Object.assign(n.invoices[k], { quantity: q, at8: true });
        return k;
      });
  });
  return out;
}

test('every order of events: 8 % once, and no right draft refused', async (t) => {
  let level = new Map<string, { state: State; path: string[] }>();
  for (const quantity of [1, 2, 3]) {
    const state = {
      shipments: [{ dec: true, quantity, back: 0 }],
      invoices: [],
    };
    level.set(JSON.stringify(state), {
      state,
      path: [`ship ${quantity} in December`],
    });
  }
  const seen = new Set(level.keys());
  const twice: string[] = [];
  const refused: string[] = [];
  const untold: string[] = [];
  const untrue: string[] = [];
  const count = {
    saves: 0,
    taken: 0,
    asV0440: 0,
    refusedRight: 0,
    creditFirst: 0,
    told: 0,
  };
  for (let step = 1; step <= STEPS; step++) {
    const after: typeof level = new Map();
    for (const { state, path } of level.values())
      for (const n of next(state)) {
        const p = [...path, n.what];
        if (n.at !== undefined) {
          count.saves++;
          const no = await refusal(n.state, n.at);
          const ok = no === null;
          const fits = right(n.state);
          const before = v0440Takes(n.state, n.at);
          if (ok) count.taken++;
          if (before && fits) count.asV0440++;
          if (ok && !fits) twice.push(p.join('; '));
          if (!ok && fits && before) refused.push(p.join('; '));
          if (!ok && fits && !before) count.refusedRight++;
          const { quantity } = n.state.invoices[n.at];
          if (!ok && !fits && before) {
            const due = creditedOnOrder(n.state, n.at, uncredited(n.state));
            if (right(due)) {
              count.creditFirst++;
              if (!no.uncredited || quantity > no.afterCredit)
                untold.push(p.join('; '));
            }
          }
          // Told that a credit note is enough: do it, and save again.
          if (!ok && no.uncredited && quantity <= no.afterCredit) {
            count.told++;
            const done = creditedOnOrder(n.state, n.at, no.uncredited);
            if (!right(done) || (await refusal(done, n.at)))
              untrue.push(p.join('; '));
          }
          if (!ok) continue;
        }
        const key = JSON.stringify(n.state);
        if (seen.has(key) || step === STEPS) continue;
        seen.add(key);
        after.set(key, { state: n.state, path: p });
      }
    level = after;
  }
  t.comment(`${seen.size} states; ${JSON.stringify(count)}`);
  t.ok(
    Math.min(count.taken, count.asV0440) > 1000 &&
      Math.min(count.creditFirst, count.told) > 0,
    'the space isn’t empty'
  );
  for (const [what, found] of [
    ['8 % on more than left in time and stayed out', twice],
    ['a right draft v0.4.40 took is refused', refused],
    ['refused until a credit note, and not told so', untold],
    ['told a credit note is enough, and it isn’t', untrue],
  ] as const) {
    found.sort((a, b) => a.split(';').length - b.split(';').length);
    t.deepEqual(found.slice(0, 8), [], `none of ${count.saves}: ${what}`);
    if (found.length) t.comment(`${found.length} in all`);
  }
  t.end();
});
