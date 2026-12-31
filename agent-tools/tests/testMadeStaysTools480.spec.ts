/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 480: the steps that the refusal names, followed with the agent's own
 * tools: what was cancelled is entered again as it was, and the books are those
 * of a company that never made the goods.
 */
import test from 'tape';
import { company } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { day, METHODS, VAT } from './vatGoods287';

type Any = any;
type Ref = { schemaName: string; name: string };
const RECEIPT = 'PurchaseReceipt';
const BILL = 'PurchaseInvoice';
const apart = () => new Promise((done) => setTimeout(done, 3));

async function start(method: Any, kind: string, discount?: string) {
  const c = (await company(method, kind)) as Any;
  const { g } = c;
  const { fyo, location } = g;
  const [item, made] = [await g.item(), await g.item()] as string[];
  const came = async (lines: Any[]) => {
    const name = await c.came(lines, '2026-11-01');
    await apart();
    return name as string;
  };
  const receipt = await came([
    [item, 5, 50],
    [item, 5, 200],
  ]);
  await came([[item, 3, 95]]);
  const { items } = await fyo.doc.getDoc(RECEIPT, receipt);
  const its = { bill: '', note: '' };
  const post = async (schemaName: string, name: string): Promise<Ref> => {
    await c.post(schemaName, name);
    await apart();
    return { schemaName, name };
  };
  const credit = async (quantity: number) => {
    const { name } = await g.write('create_draft_credit_note', {
      ...{ invoiceType: BILL, invoice: its.bill, date: '2026-11-04' },
      returnReason: 'trả lại',
      lines: [{ item, line: 1, quantity }],
    });
    its.note = name;
    return post(BILL, name);
  };
  const enter: Record<string, () => Promise<Ref>> = {
    make: async () => {
      const { name } = await g.post(
        'StockMovement',
        { movementType: 'Manufacture', date: day('2026-11-02') },
        [
          { item, fromLocation: location, quantity: 6, rate: 1 },
          { item: made, toLocation: location, quantity: 2, rate: 250000 },
        ]
      );
      await apart();
      return { schemaName: 'StockMovement', name };
    },
    back: async () => {
      const { name } = await g.write('draft_stock_return', {
        against: { schemaName: RECEIPT, name: receipt },
        lines: [{ line: items[0].name, quantity: 4 }],
        date: '2026-11-04',
      });
      return post(RECEIPT, name);
    },
    // The tool refuses it once the goods are billed.
    own: async () => {
      const { name } = await g.sendBack(
        await fyo.doc.getDoc(RECEIPT, receipt),
        item,
        '2026-11-04',
        4,
        items[0].rate.float
      );
      await apart();
      return { schemaName: RECEIPT, name };
    },
    bill: async () => {
      const { name } = await g.write('draft_invoice_from_receipt', {
        ...{ receipt, date: '2026-11-02' },
      });
      if (discount) {
        const draft = await fyo.doc.getDoc(BILL, name);
        await g.write('update_draft_invoice', {
          ...{ schemaName: BILL, name, party: 'NCC', date: '2026-11-02' },
          items: (draft.items as Any[]).map((l) => ({
            ...{ item: l.item, quantity: l.quantity, tax: VAT },
            rate: String(l.rate.float),
          })),
          discountPercent: discount,
        });
      }
      its.bill = name;
      return post(BILL, name);
    },
    note: () => credit(4),
    // For two of the units only.
    other: () => credit(2),
    noteBack: async () => {
      const { drafts } = await g.write('draft_stock_return_for_note', {
        ...{ invoiceType: BILL, note: its.note, date: '2026-11-04' },
      });
      return post(RECEIPT, drafts[0].name);
    },
  };
  const books = async () => {
    const out: Record<string, number> = {};
    const add = (key: string, n: unknown) => {
      out[key] = (out[key] ?? 0) + Number(n);
    };
    for (const e of (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['item', 'quantity', 'value'],
    })) as Any[]) {
      add(`${e.item === item ? 'item' : 'made'} units`, e.quantity);
      add(`${e.item === item ? 'item' : 'made'} value`, e.value);
    }
    for (const e of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { reverted: false },
    })) as Any[])
      add(String(e.account).split(' ')[0], Number(e.debit) - Number(e.credit));
    return Object.fromEntries(
      Object.entries(out)
        .map(([k, v]) => [k, Math.round(v)] as [string, number])
        .filter(([, v]) => v)
        .sort()
    );
  };
  const cancel = async ({ schemaName, name }: Ref): Promise<Any> => {
    try {
      await (await fyo.doc.getDoc(schemaName, name)).cancel();
      await apart();
      return null;
    } catch (error) {
      return error;
    }
  };
  return { enter, books, cancel, receipt };
}

test('480: each step can be entered again with the tools', async (t) => {
  // What is entered, what is cancelled first.
  const cases: [string, string, string, string?][] = [
    ['tt133', 'make back', 'back'],
    ['tt133', 'bill make note noteBack', 'noteBack'],
    ['household', 'make back', 'back'],
    ['household', 'bill make note noteBack', 'noteBack note'],
    ['household', 'make bill note noteBack', 'noteBack note bill'],
    ['household', 'make bill note noteBack', 'noteBack note bill', '10'],
  ];
  for (const method of METHODS)
    for (const [kind, flow, first, discount] of cases) {
      const label = `${method}, ${kind}, ${flow}${
        discount ? ', less 10 %' : ''
      }`;
      const never = await start(method, kind, discount);
      for (const step of flow.split(' '))
        if (step !== 'make') await never.enter[step]();
      const right = await never.books();
      await closeAll();
      const c = await start(method, kind, discount);
      const done = new Map<string, string>();
      let production!: Ref;
      for (const step of flow.split(' ')) {
        const ref = await c.enter[step]();
        done.set(ref.name, step);
        if (step === 'make') production = ref;
      }
      const why = await c.cancel(production);
      const steps = (why?.cancelFirst ?? []) as Ref[];
      // Each link is to what stands then, never to a cancelled document.
      const of = (step: string) =>
        [...done].find(([, its]) => its === step)?.[0] ?? '';
      const [bill, note] = [of('bill'), of('note')];
      const words: Record<string, string> = {
        back: `Re-enter only goods return ${of('back')} against receipt ${
          c.receipt
        }.`,
        noteBack: `Re-enter only goods return ${of(
          'noteBack'
        )} for debit note ${note}, against receipt ${c.receipt}.`,
        'noteBack note': `Re-enter debit note ${note} against bill ${bill}. Use that new debit note to draft the goods return replacing ${of(
          'noteBack'
        )} for receipt ${c.receipt}.`,
        'noteBack note bill': `Re-enter purchase invoice ${bill} against receipt ${
          c.receipt
        }. Re-create debit note ${note} against the bill you just entered. Use that new debit note to draft the goods return replacing ${of(
          'noteBack'
        )} for receipt ${c.receipt}.`,
      };
      t.ok(
        String(why?.message).includes(
          `Then cancel ${production.name}. ${words[first]} Use `
        ),
        `${label}: what to enter again, and its links`
      );
      t.equal(steps.map((s) => done.get(s.name)).join(' '), first, label);
      for (const step of [...steps, production])
        t.equal(await c.cancel(step), null, `${label}: ${step.name} can go`);
      for (const step of [...steps].reverse())
        await c.enter[done.get(step.name)!]();
      t.deepEqual(await c.books(), right, `${label}: as if never made`);
      await closeAll();
    }
  t.end();
});

test('485: billed goods go back again for their debit note', async (t) => {
  // What is entered; what is cancelled first; what is entered again.
  const cases = [
    ['household', 'bill make own note', 'note own', 'note noteBack'],
    ['tt133', 'bill make own note', 'own', 'noteBack'],
    ['tt133', 'bill make own', 'own', 'note noteBack'],
    ['household', 'bill make own', 'own', 'note noteBack'],
  ];
  for (const method of METHODS)
    for (const [kind, flow, first, then] of cases) {
      const label = `${method}, ${kind}, ${flow}`;
      const never = await start(method, kind);
      for (const step of ['bill', 'note', 'noteBack'])
        await never.enter[step]();
      const right = await never.books();
      await closeAll();
      const c = await start(method, kind);
      const at = new Map<string, Ref>();
      for (const step of flow.split(' ')) at.set(step, await c.enter[step]());
      const production = at.get('make')!;
      const why = await c.cancel(production);
      const [bill, note, own] = ['bill', 'note', 'own'].map(
        (step) => at.get(step)?.name
      );
      const words = first.includes('note')
        ? `Re-enter debit note ${note} against bill ${bill}. Use that new debit note to draft the goods return replacing ${own} for receipt ${c.receipt}.`
        : `Re-enter only goods return ${own} for the debit note that covers it, against receipt ${c.receipt}.`;
      t.ok(String(why?.message).includes(words), `${label}: ${why?.message}`);
      const steps = (why?.cancelFirst ?? []) as Ref[];
      t.deepEqual(
        steps.map((s) => s.name),
        first.split(' ').map((step) => at.get(step)?.name),
        `${label}: the steps`
      );
      for (const step of [...steps, production])
        t.equal(await c.cancel(step), null, `${label}: ${step.name} can go`);
      for (const step of then.split(' ')) await c.enter[step]();
      t.deepEqual(await c.books(), right, `${label}: as if never made`);
      await closeAll();
    }
  t.end();
});

test('485: a debit note for other goods is not the one for the return', async (t) => {
  for (const method of METHODS) {
    const c = await start(method, 'household');
    const at = new Map<string, Ref>();
    for (const step of ['bill', 'make', 'own', 'other'])
      at.set(step, await c.enter[step]());
    const why = await c.cancel(at.get('make')!);
    const names = ((why?.cancelFirst ?? []) as Ref[]).map((s) => s.name);
    const [own, other] = ['own', 'other'].map((step) => at.get(step)!.name);
    t.deepEqual(names, [other, own], `${method}: both are steps`);
    const message = String(why?.message);
    t.ok(
      message.includes('for the debit note that covers it'),
      `${method}: ${message}`
    );
    t.notOk(message.includes(`goods return replacing ${own}`), 'not that one');
    await closeAll();
  }
  t.end();
});
