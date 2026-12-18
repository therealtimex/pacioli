/**
 * Task vn10 (issue 211, the lead after verifier v2): random histories of one
 * buyer on the Vietnamese cash flow forms (B03-DNN, B03-DN), seeded.
 *
 * Env: SEED (one seed; default the seeds below), E (events a history,
 * default 16), LOG=1 (each event as a comment).
 *
 * A company of each circular a seed, one buyer, who is a supplier too. A
 * stake bought for cash in January. Then, Feb to Dec 2026, in random order:
 * goods by invoice or by journal entry; a stake sold to the buyer on credit,
 * at a gain or a loss; receipts linked to the sale; payments for an invoice;
 * receipts by journal entry linked to an invoice or with a line against one;
 * unlinked receipts (an advance when nothing is owed); a deposit on 3388 and
 * its set-off against 131; a payable on 331 and its set-off against 131; a
 * credit note on goods, with its VAT or without; all the buyer owes
 * provided for and written off (verifier v3). Amounts in millions.
 *
 * The truth: what each settlement paid. A link says (an invoice's: goods; a
 * sale's: the sale); a credit note reduces goods; an unlinked one pays the
 * only debt when there is one, else a random split. An advance is taken in
 * by the next debt raised. Cash for a stake is what pays a sale in cash, an
 * advance a sale takes in, and what a deposit or a payable settles of a sale
 * (no cash in that month: named, never moved).
 *
 * Each month, the lead's three rules (verifier v2):
 * - 50 is the cash that moved, and the form ties;
 * - nothing reaches 24/26 unless linked to the sale, or from a buyer who
 *   owed only for the sale: at most what such receipts paid of it;
 * - what was settled for a sale in the month and isn't on 24/26 is named;
 * - and named as settled without cash only when it was: a set-off, or a
 *   sale taking in an advance (verifier v3: not a credit note's VAT, nor a
 *   write-off);
 * and the gains line is the sales' gains, no receipt tied to an invoice is
 * named as maybe for the sale, and the year is the sum of its months.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-vn-sale-credits-211-0123';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const env = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
const SEEDS = process.env.SEED ? [Number(process.env.SEED)] : [211, 2111, 1];
const EVENTS = Number(process.env.E ?? 16);
const LOG = process.env.LOG === '1';
const SALE_CODES = [
  'CASH_LINES_saleReceivedApart',
  'CASH_LINES_saleReceivedUnclear',
  'CASH_LINES_soldApart',
];

/** mulberry32. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

interface Debt {
  name: string;
  open: number;
}
interface Goods extends Debt {
  /** An invoice: what it still shows as outstanding (at least). */
  invoice?: { outstanding: number };
  /** By journal entry with VAT: 10 and 1 (verifier v3). */
  vat?: boolean;
}
interface Month {
  cash: number;
  /** What receipts linked to a sale, or from a buyer owing only for sales, paid of them. */
  allowed: number;
  /** What was settled for a sale in the month: cash, an advance, a set-off. */
  stake: number;
  gains: number;
}

for (const seed of SEEDS)
  for (const type of ['tt133', 'tt99'] as const)
    test(`seed ${seed}, ${type}: one buyer's random history`, async (t) => {
      const t99 = type === 'tt99';
      const form = t99 ? 'VN-B03-DN' : 'VN-B03-DNN';
      const stake = t99 ? '221' : '2281';
      const [gainsLine, sell] = t99 ? ['05', '26'] : ['06', '24'];
      const r = rng(seed * 2 + (t99 ? 1 : 0));
      const int = (lo: number, hi: number) =>
        lo + Math.floor(r() * (hi - lo + 1));
      const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];

      process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
      delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
      const fyo = getTestFyo({ postingGate: approvalsPostingGate });
      let seq = 0;
      const read = async (tool: string, input: Record<string, unknown>) =>
        (await invokeAgentTool(fyo, tool, input)).result as Any;
      const write = (tool: string, input: Record<string, unknown>) =>
        read(tool, {
          idempotencyKey: `vn-211-random-${++seq}`,
          agentId: 'sale-credits-agent',
          reason: 'one buyer on the cash flow statement',
          ...input,
        });
      const post = async (schemaName: string, name: string) => {
        const req = await write('request_batch_approval', {
          documents: [{ schemaName, name }],
        });
        await decideBatch(
          fyo,
          req.batch.id,
          {
            decision: 'approve',
            approverId: 'human-1',
            approverKind: 'human',
            reason: 'ok',
          },
          APPROVER_TOKEN
        );
        const out = await write('submit_batch', { batchId: req.batch.id });
        if (out.posted < 1) throw new Error(JSON.stringify(out.stoppedAt));
      };
      const je = async (
        date: string,
        lines: [string, number, Record<string, unknown>?][],
        links?: { schemaName: string; name: string }[]
      ) => {
        const { name } = await write('create_draft_journal_entry', {
          date,
          lines: lines.map(([account, m, more]) => ({
            account,
            [m > 0 ? 'debit' : 'credit']: String(Math.abs(m) * 1e6),
            ...more,
          })),
          ...(links ? { links } : {}),
        });
        await post('JournalEntry', name);
        return name as string;
      };

      await setupInstance(
        ':memory:',
        await resolveSetupWizardOptions(fyo, {
          country: 'Vietnam',
          companyName: 'Công ty Một Người Mua',
          currency: 'VND',
          organizationType: type,
          fiscalYearStart: '2026-01-01',
        }),
        fyo
      );
      const party = 'Khách Mua';
      const B = { party };
      await write('create_party', { name: party, role: 'Both' });
      const accounts = new Map<string, string>();
      for (const a of (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
      })) as Any[])
        if (a.accountNumber) accounts.set(String(a.accountNumber), a.name);
      await write('update_accounting_settings', { enablePartialPayment: true });
      await write('create_item', {
        name: 'Hàng',
        for: 'Both',
        itemType: 'Service',
        incomeAccount: accounts.get('5111'),
        expenseAccount: accounts.get('632'),
        tax: null,
      });
      await je('2026-01-02', [
        ['1111', 900],
        [t99 ? '41111' : '4111', -900],
      ]);
      await je('2026-01-05', [
        [stake, 60],
        ['1111', -60],
      ]);

      // The truth.
      const months: Month[] = Array.from({ length: 12 }, () => ({
        cash: 0,
        allowed: 0,
        stake: 0,
        gains: 0,
      }));
      months[0].cash = 840;
      const goods: Goods[] = [];
      const sales: Debt[] = [];
      const tied = new Set<string>();
      /** Entries that settled something without cash: a set-off, or a sale taking in an advance. */
      const apart = new Set<string>();
      let advance = 0;
      let deposit = 0;
      let payable = 0;
      let held = 60;
      const open = (xs: Debt[]) => xs.reduce((a, x) => a + x.open, 0);
      /** Pays debts oldest first; what is left. */
      const settle = (xs: Debt[], v: number) => {
        for (const x of xs) {
          const p = Math.min(x.open, v);
          x.open -= p;
          v -= p;
        }
        return v;
      };
      /** A new debt takes in the advance; what it took. */
      const raise = (v: number) => {
        const pre = Math.min(advance, v);
        advance -= pre;
        return pre;
      };
      /** An unlinked settlement of `v`: of it, what paid sales. */
      const unlinkedSplit = (v: number) => {
        const g = open(goods);
        const s = open(sales);
        const toSales = !s
          ? 0
          : !g
          ? Math.min(v, s)
          : int(Math.max(0, v - g), Math.min(v, s));
        settle(sales, toSales);
        const left = settle(goods, v - toSales);
        return { toSales, left, only: s > 0 && g === 0 };
      };
      const payable131 = () =>
        goods.filter(
          (g) => g.invoice && Math.min(g.open, g.invoice.outstanding) > 0
        );

      const days = new Set<number>();
      while (days.size < EVENTS) days.add(int(32, 361));
      for (const day of [...days].sort((x, y) => x - y)) {
        const d = new Date(Date.UTC(2026, 0, day));
        const date = d.toISOString().slice(0, 10);
        const mo = months[d.getUTCMonth()];
        const owes = open(goods) + open(sales);
        const kinds = [
          'goodsInvoice',
          'goodsJE',
          'goodsVat',
          'unlinked',
          'deposit',
          'payable',
          ...(held >= 5 ? ['sale', 'sale'] : []),
          ...(open(sales) ? ['linked', 'linked'] : []),
          ...(payable131().length
            ? ['payInvoice', 'jeLinkedInvoice', 'jeAgainstInvoice']
            : []),
          ...(deposit && owes ? ['depositSetOff'] : []),
          ...(payable && owes ? ['payableSetOff'] : []),
          ...(goods.some((g) => !g.invoice && g.open) ? ['creditNote'] : []),
          ...(goods.some((g) => g.vat && g.open === 11)
            ? ['creditNoteVat']
            : []),
          ...(owes && !advance ? ['writeOff'] : []),
        ];
        const kind = pick(kinds);
        let note = '';
        if (kind === 'goodsInvoice' || kind === 'goodsJE') {
          const v = int(2, 9);
          let name: string;
          if (kind === 'goodsInvoice') {
            const si = await write('create_draft_sales_invoice', {
              party,
              date,
              receivableAccount: accounts.get('131'),
              items: [
                { item: 'Hàng', quantity: 1, rate: String(v * 1e6), tax: null },
              ],
            });
            name = si.name;
            await post('SalesInvoice', name);
          } else
            name = await je(date, [
              ['131', v, B],
              ['5111', -v],
            ]);
          const pre = raise(v);
          goods.push({
            name,
            open: v - pre,
            ...(kind === 'goodsInvoice' ? { invoice: { outstanding: v } } : {}),
          });
          note = `${name} goods ${v}, ${pre} of an advance`;
        } else if (kind === 'sale') {
          const price = pick([4, 6, 7]);
          const gain = price - 5;
          const name = await je(date, [
            ['131', price, B],
            [stake, -5],
            gain > 0 ? ['515', -gain] : ['635', -gain],
          ]);
          held -= 5;
          const pre = raise(price);
          sales.push({ name, open: price - pre });
          if (pre) apart.add(name);
          mo.stake += pre;
          mo.gains += gain;
          note = `${name} stake sold for ${price}, ${pre} of an advance`;
        } else if (kind === 'linked') {
          const lot = pick(sales.filter((s) => s.open));
          const v = int(1, lot.open);
          const name = await je(
            date,
            [
              ['1111', v],
              ['131', -v, B],
            ],
            [{ schemaName: 'JournalEntry', name: lot.name }]
          );
          lot.open -= v;
          mo.cash += v;
          mo.allowed += v;
          mo.stake += v;
          note = `${name} receipt ${v} linked to ${lot.name}`;
        } else if (
          kind === 'payInvoice' ||
          kind === 'jeLinkedInvoice' ||
          kind === 'jeAgainstInvoice'
        ) {
          const g = pick(payable131());
          const v = int(1, Math.min(g.open, g.invoice!.outstanding));
          let name: string;
          if (kind === 'payInvoice') {
            const p = await write('create_draft_payment', {
              invoiceType: 'SalesInvoice',
              invoice: g.name,
              amount: String(v * 1e6),
              date,
              cashAccount: accounts.get('1111'),
              paymentMethod: 'Cash',
            });
            name = p.payment.name;
            await post('Payment', name);
          } else if (kind === 'jeLinkedInvoice')
            name = await je(
              date,
              [
                ['1111', v],
                ['131', -v, B],
              ],
              [{ schemaName: 'SalesInvoice', name: g.name }]
            );
          else
            name = await je(date, [
              ['1111', v],
              [
                '131',
                -v,
                { ...B, against: { schemaName: 'SalesInvoice', name: g.name } },
              ],
            ]);
          g.open -= v;
          g.invoice!.outstanding -= v;
          tied.add(name);
          mo.cash += v;
          note = `${name} ${kind} ${v} for ${g.name}`;
        } else if (kind === 'unlinked') {
          const v = int(1, 9);
          const name = await je(date, [
            ['1111', v],
            ['131', -v, B],
          ]);
          const { toSales, left, only } = unlinkedSplit(v);
          advance += left;
          mo.cash += v;
          mo.stake += toSales;
          if (only) mo.allowed += toSales;
          note = `${name} unlinked ${v}: sales ${toSales}, advance ${left}`;
        } else if (kind === 'deposit' || kind === 'payable') {
          const v = int(1, 9);
          const name = await je(
            date,
            kind === 'deposit'
              ? [
                  ['1111', v],
                  ['3388', -v, B],
                ]
              : [
                  ['6422', v],
                  ['331', -v, B],
                ]
          );
          if (kind === 'deposit') {
            deposit += v;
            mo.cash += v;
          } else payable += v;
          note = `${name} ${kind} ${v}`;
        } else if (kind === 'depositSetOff' || kind === 'payableSetOff') {
          const account = kind === 'depositSetOff' ? '3388' : '331';
          const has = kind === 'depositSetOff' ? deposit : payable;
          const lot =
            open(sales) && r() < 0.3
              ? pick(sales.filter((s) => s.open))
              : undefined;
          const v = int(1, Math.min(has, lot ? lot.open : owes));
          const name = await je(
            date,
            [
              [account, v, B],
              ['131', -v, B],
            ],
            lot ? [{ schemaName: 'JournalEntry', name: lot.name }] : undefined
          );
          apart.add(name);
          if (kind === 'depositSetOff') deposit -= v;
          else payable -= v;
          let toSales = v;
          if (lot) lot.open -= v;
          else toSales = unlinkedSplit(v).toSales;
          mo.stake += toSales;
          note = `${name} ${kind} ${v}${
            lot ? ` linked to ${lot.name}` : ''
          }: sales ${toSales}`;
        } else if (kind === 'goodsVat') {
          const name = await je(date, [
            ['131', 11, B],
            ['5111', -10],
            ['33311', -1],
          ]);
          const pre = raise(11);
          goods.push({ name, open: 11 - pre, vat: true });
          note = `${name} goods 10 and VAT 1, ${pre} of an advance`;
        } else if (kind === 'creditNoteVat') {
          // Verifier v3: the VAT a credit note takes back is no set-off.
          const g = pick(goods.filter((x) => x.vat && x.open === 11));
          const name = await je(date, [
            ['5111', 10],
            ['33311', 1],
            ['131', -11, B],
          ]);
          g.open = 0;
          note = `${name} credit note 10 and VAT 1 on ${g.name}`;
        } else if (kind === 'writeOff') {
          // Verifier v3: all the buyer owes provided for, then written off
          // against the provision: nothing paid, no set-off.
          const v = owes;
          await je(date, [
            ['6422', v],
            ['2293', -v],
          ]);
          const name = await je(date, [
            ['2293', v],
            ['131', -v, B],
          ]);
          for (const x of [...goods, ...sales]) x.open = 0;
          note = `${name} all ${v} written off`;
        } else {
          const g = pick(goods.filter((x) => !x.invoice && x.open));
          const v = int(1, g.open);
          const name = await je(date, [
            ['5111', v],
            ['131', -v, B],
          ]);
          g.open -= v;
          note = `${name} credit note ${v} on ${g.name}`;
        }
        if (LOG)
          t.comment(
            `${date} ${note} | goods ${open(goods)} sales ${open(
              sales
            )} advance ${advance}`
          );
      }

      const amounts = async (fromDate: string, toDate: string) => {
        const out = await read('get_statutory_form', {
          form,
          fromDate,
          toDate,
        });
        const line = (code: string) =>
          Number(
            out.lines.find((l: Any) => l.code === code)?.amounts.current ?? 0
          ) / 1e6;
        const warnings = (out.warnings as Any[]).filter(
          (w) => w.column === 'current'
        );
        return { out, line, warnings };
      };
      let year = 0;
      for (let m = 0; m < 12; m++) {
        const mm = String(m + 1).padStart(2, '0');
        const end = new Date(Date.UTC(2026, m + 1, 0)).getUTCDate();
        const { out, line, warnings } = await amounts(
          `2026-${mm}-01`,
          `2026-${mm}-${end}`
        );
        const want = months[m];
        const s = line(sell);
        year += s;
        const named = warnings.filter((w) => SALE_CODES.includes(w.code));
        if (LOG)
          t.comment(
            `${mm}: ${sell} ${s}, 50 ${line('50')}, named ${JSON.stringify(
              named.map((w) => [
                w.code,
                w.entries.map((e: Any) => e.referenceName),
              ])
            )}`
          );
        const failed = [
          out.checks.some((c: Any) => !c.ties) && 'the form does not tie',
          Math.abs(line('50') - want.cash) > 1e-6 &&
            `50 is ${line('50')}, the cash ${want.cash}`,
          (s < -1e-6 || s > want.allowed + 1e-6) &&
            `${sell} is ${s}, linked or only-debt receipts paid ${want.allowed}`,
          want.stake - s > 1e-6 &&
            !named.length &&
            `${want.stake - s} settled for a sale is off ${sell} and not named`,
          Math.abs(line(gainsLine) + want.gains) > 1e-6 &&
            `${gainsLine} is ${line(gainsLine)}, the gains ${want.gains}`,
          warnings
            .filter((w) => w.code === 'CASH_LINES_saleReceivedUnclear')
            .some((w) =>
              w.entries.some((e: Any) => tied.has(e.referenceName))
            ) && 'a receipt tied to an invoice is named for the sale',
          // Verifier v3: a credit note's VAT or a write-off is no set-off.
          warnings
            .filter((w) => w.code === 'CASH_LINES_saleReceivedApart')
            .flatMap((w) => w.entries.map((e: Any) => e.referenceName))
            .filter((n: string) => !apart.has(n))
            .map((n: string) => `${n} is named as settled without cash`)
            .join(', '),
        ].filter(Boolean);
        t.deepEqual(failed, [], `${mm}: cash, ${sell}, named, gains`);
      }
      const { line } = await amounts('2026-01-01', '2026-12-31');
      t.deepEqual(
        [line('50'), line(sell)],
        [months.reduce((a, m) => a + m.cash, 0), year],
        'the year: 50 is the cash, and 24/26 the sum of its months'
      );
      await fyo.close();
    });

test('restore env', (t) => {
  if (env.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = env.approver;
  if (env.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = env.agent;
  t.end();
});
