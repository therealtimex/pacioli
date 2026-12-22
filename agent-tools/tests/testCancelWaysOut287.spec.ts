/**
 * Issue 287 with issue 281: as testCancelWaysOut281, with suppliers' bills
 * whose VAT is in the cost of the goods. Random histories: every document's
 * cancel is tried, and every way out a refusal names is carried out: each
 * step in its order, then the document itself. After each the stock still
 * agrees with the ledger. Where a refusal says to leave the document as it is,
 * cancelling all the others that can be must not help (`proved`). `hidden`: no
 * steps were found, though there are some; its words claim no more than that.
 *
 * FROM and SEEDS ask others, and SAME=1 with about three documents a day. All names and figures are made up (shared rule
 * 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { LaterDocumentsError } from 'models/inventory/stockWorth';
import { withReturnReason } from 'tests/helpers';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

const { FROM, SEEDS, SAME } = process.env;
const HISTORIES = SEEDS
  ? [...Array(Number(SEEDS)).keys()].map((i) => i + Number(FROM ?? 1))
  : // In the last four a returned sale's return was among the steps; in 8 a
    // bill can't be cancelled for its own goods.
    [1, 2, 3, 4, 5, 6, 8, 16, 47, 50, 96];
type Kind =
  | 'receive'
  | 'bill'
  | 'note'
  | 'ship'
  | 'invoiced'
  | 'move'
  | 'issue'
  | 'back';
interface Op {
  kind: Kind;
  date: string;
  /** From 0 to 1: which document it is about, and how many. */
  which: number;
  share: number;
  there: boolean;
  rate: number;
}

/** Numbers from 0 to 1, the same ones for the same seed. */
function numbers(seed: number) {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function history(seed: number): Op[] {
  const next = numbers(seed);
  const pick = <T>(l: T[]) => l[Math.floor(next() * l.length)];
  const n = 8 + Math.floor(next() * 4);
  return [...Array(n).keys()].map((i) => {
    // Every other history has documents dated before those recorded earlier.
    const back = seed % 2 && i > 2 && next() < 0.3 ? 3 : 0;
    return {
      kind:
        i < 2
          ? 'receive'
          : pick<Kind>([
              'receive',
              'bill',
              'bill',
              'bill',
              'note',
              'ship',
              'ship',
              'ship',
              'invoiced',
              'move',
              'issue',
              'back',
            ]),
      date: `2026-08-${String(
        4 + (SAME === '1' ? Math.floor(i / 3) : i - back)
      ).padStart(2, '0')}`,
      which: next(),
      share: next(),
      there: next() < 0.25,
      rate: pick([40000, 100000, 260000]),
    };
  });
}

for (const method of METHODS)
  test(`${method}: every way out that a refusal names works`, async (t) => {
    const g = await goods(method);
    const count = {
      free: 0,
      done: 0,
      steps: 0,
      bills: 0,
      kept: 0,
      refused: 0,
      proved: 0,
      hidden: 0,
    };
    const refusals = new Map<string, number>();
    const get = (schemaName: string, name: string) =>
      g.fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
    const cancel = async (schemaName: string, name: string) =>
      (await get(schemaName, name)).cancel().then(
        () => null,
        (e: Error) => e
      );

    const play = async (ops: Op[]) => {
      const a = await g.item();
      const docs: (Doc | null)[] = [];
      const of = (kinds: Kind[]) =>
        docs.filter((d, i): d is Doc => !!d && kinds.includes(ops[i].kind));
      const billed = new Set<string>();
      const noted = new Set<string>();
      for (const op of ops) {
        const { kind, date, there, rate } = op;
        const units = 1 + Math.floor(op.share * 8);
        const at = there ? 'Kho 2' : g.location;
        const choose = (l: Doc[]) => l[Math.floor(op.which * l.length)];
        const make = async (): Promise<Doc | null> => {
          switch (kind) {
            case 'receive':
              return g.receive([{ item: a, quantity: units + 4, rate }], date);
            case 'move':
              return g.move(a, date, units);
            case 'issue':
              return g.issue(a, date, units, at);
            case 'ship':
              return g.ship(a, date, units, at);
            case 'invoiced': {
              const sold = await g.ship(a, date, units, at);
              const invoice = (await (
                (await get('Shipment', sold.name!)) as Any
              ).getInvoice()) as Doc;
              await invoice.sync();
              await invoice.submit();
              return sold;
            }
            case 'bill': {
              const r = choose(
                of(['receive']).filter((d) => !billed.has(d.name!))
              );
              if (!r) return null;
              billed.add(r.name!);
              return g.billOf(r, date, {
                [a]: op.share < 0.2 ? { itemDiscountPercent: 20 } : {},
              });
            }
            case 'note': {
              const b = choose(of(['bill']).filter((d) => !noted.has(d.name!)));
              if (!b) return null;
              noted.add(b.name!);
              const bill = (await get('PurchaseInvoice', b.name!)) as Invoice;
              const all = Number(bill.items![0].quantity);
              return g.noteOf(bill, date, { [a]: Math.min(units, all) });
            }
            case 'back': {
              const s = choose(of(['ship']));
              if (!s) return null;
              const back = (await (
                (await get('Shipment', s.name!)) as Any
              ).getReturnDoc()) as Doc;
              withReturnReason(back as Invoice);
              await back.set('date', day(date));
              await back.sync();
              await back.submit();
              return back;
            }
          }
        };
        // What the stock doesn't allow isn't part of the history.
        docs.push(await make().catch(() => null));
      }
      return docs;
    };

    for (const seed of HISTORIES) {
      const ops = history(seed);
      // Each document's cancel is asked of the same history made anew.
      for (const asked of ops.keys()) {
        const docs = await play(ops);
        const doc = docs[asked];
        if (!doc) continue;
        const said = await cancel(doc.schemaName, doc.name!);
        if (!said) {
          count.free++;
          continue;
        }
        const text = `seed ${seed}, document ${asked} of ${ops
          .map((o, i) =>
            docs[i] ? `${o.kind} ${docs[i]!.name!} ${o.date.slice(8)}` : '-'
          )
          .join(', ')}`;
        if (!(said instanceof LaterDocumentsError)) {
          count.refused++;
          const kind = said.message
            .replace(/[A-Z]+-\d+/g, '#')
            .replace(/Hàng \d+/g, 'X')
            .slice(0, 160);
          refusals.set(kind, (refusals.get(kind) ?? 0) + 1);
          const leave = said.message.includes('Leave this document as it is');
          if (!leave && !said.message.includes('found no steps')) continue;
          // An invoiced sale stays, as in the tools.
          let left = docs.filter(
            (d, i): d is Doc => !!d && d !== doc && ops[i].kind !== 'invoiced'
          );
          for (let before = -1; before !== left.length; ) {
            before = left.length;
            const still: Doc[] = [];
            for (const d of [...left].reverse())
              if (await cancel(d.schemaName, d.name!)) still.unshift(d);
            left = still;
          }
          const no = await cancel(doc.schemaName, doc.name!);
          if (leave) count.proved++;
          else if (!no) count.hidden++;
          if (leave && !no)
            t.fail(`all others first: ${said.message}; ${text}`);
          continue;
        }
        const steps = [
          ...said.cancelFirst.map((d) => [d.referenceType, d.referenceName]),
          [doc.schemaName, doc.name!],
        ];
        let e: Error | null = null;
        for (const [schemaName, name] of steps) {
          e = await cancel(schemaName, name);
          if (!e) continue;
          t.fail(`${name} of ${said.message}: ${e.message}; ${text}`);
          break;
        }
        if (e) continue;
        count.done++;
        count.steps += said.cancelFirst.length;
        if (steps.slice(0, -1).some((s) => s[0] === 'PurchaseInvoice'))
          count.bills++;
        if (said.keeps.length) count.kept++;
      }
      const tie = await g.tie();
      if (!tie.ties) t.fail(`seed ${seed}: the stock and the ledger are apart`);
    }
    t.comment(`${method}: ${JSON.stringify(count)}`);
    for (const [k, n] of refusals) t.comment(`${n} × ${k}`);
    t.ok(count.done > 0, `${count.done} ways out carried out`);
    // A few histories picked by hand don't have to hold every kind.
    if (!SEEDS) {
      t.ok(count.done >= 10, 'enough of them');
      t.ok(count.bills > 0, `${count.bills} with a bill among the steps`);
      t.ok(count.kept > 0, `${count.kept} with a document that stays`);
    }
    t.end();
  });

test('close', closeAll);
