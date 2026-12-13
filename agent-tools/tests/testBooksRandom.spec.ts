/**
 * Pacioli (#54, lead core2-task r27; plan §5 item 3): seeded random
 * sequences through the agent tools, with the books-sound check after every
 * step.
 *
 * Two synthetic US companies, one FIFO, one moving average (lead r56: a
 * moving-average leg, after core-dev's r40 finding hid from FIFO-only
 * runs). Each step draws one operation, at a random date in 2026 (so stock
 * and payments are often back-dated): a sale, a purchase, a payment of part
 * of an invoice still open, a credit note of a sold line, a cancel of a
 * posted payment, a stock receipt, a shipment, a journal entry, or a period
 * lock.
 *
 * Every document goes the agents' way: draft, request_approval, the Human's
 * decision, submit_document. A step may be refused only by the rule it can
 * meet (agent-dev r93 §3, narrowed per operation): a shipment for stock at
 * its date (`items[0].quantity`) or for stock later outflows hold (#63
 * (c), FIFO), a credit note for more than is returnable
 * (`lines[0].quantity`), a payment's cancel in a closed period. A refused
 * step writes no ledger or stock ledger row. Anything else, or books that
 * aren't sound after a step (tests/booksSound.ts R1–R5), fails, naming the
 * method, the seed, the step and the operations so far.
 *
 * - The suite runs fixed seeds, the same everywhere: FIFO seed 10 for 120
 *   steps, moving average seed 2 for 70 (about 20 s). Each posts every
 *   operation at least once, and the FIFO run meets (c): both asserted.
 * - `BOOKS_SEED=random` draws a seed (printed); `BOOKS_SEED=<n>` replays;
 *   `BOOKS_RANDOM_STEPS=<n>` sets the length; `BOOKS_METHOD=FIFO` or
 *   `MovingAverage` runs one. Coverage is then printed, not asserted.
 * - On a failure the message carries the operations so far and the stock
 *   item's ledger.
 *
 * All names and figures are made up (shared rule 9).
 */
import { randomInt } from 'crypto';
import { setPeriodLock } from 'models/closing/periodLock';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { assertBooksSound } from 'tests/booksSound';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-books-random-01';

/**
 * The suite runs fixed seeds (the same runs on every host), one company per
 * valuation method (lead r56). Chosen so each run posts every operation and
 * the FIFO run meets (c) (agent-dev r93 §3), in about 30 s together.
 * `BOOKS_SEED=random` draws a seed (printed); `BOOKS_SEED=<n>` replays it;
 * `BOOKS_RANDOM_STEPS=<n>` sets the length; `BOOKS_METHOD=FIFO` or
 * `MovingAverage` runs one method only.
 */
const SUITE = {
  FIFO: { seed: 10, steps: 120 },
  MovingAverage: { seed: 2, steps: 70 },
};
const SEED_ENV = process.env.BOOKS_SEED?.trim() ?? '';
const STEPS_ENV = Number(process.env.BOOKS_RANDOM_STEPS ?? '') || 0;
const METHOD_ENV = process.env.BOOKS_METHOD?.trim() ?? '';
/** The suite's own runs: coverage is asserted, not only printed. */
const SUITE_RUN = !SEED_ENV && !STEPS_ENV;

/**
 * The refusals a step may meet, per operation (agent-dev r93 §3: narrow,
 * so a wrong input can't pass as "refused"): the core's rules only.
 */
const ALLOWED: Record<
  string,
  (code: string, field: string, message: string) => boolean
> = {
  shipment: (code, field, message) =>
    (code === 'VALIDATION_ERROR' && field === 'items[0].quantity') ||
    (code === 'BUSINESS_RULE_VIOLATION' &&
      /already used by later outflows/.test(message)),
  'credit note': (code, field) =>
    code === 'VALIDATION_ERROR' && field === 'lines[0].quantity',
  'cancel payment': (code) => code === 'PERIOD_LOCKED',
};

type Op = { name: string; run: () => Promise<string | null> };

function sequence(method: 'FIFO' | 'MovingAverage') {
  const seed =
    SEED_ENV === 'random'
      ? randomInt(1, 2 ** 31 - 1)
      : Number(SEED_ENV) || SUITE[method].seed;
  const steps = STEPS_ENV || SUITE[method].steps;
  const label = `${method}, seed ${seed}`;

  // mulberry32, as tests/invariants/rounding-company.ts: deterministic.
  let state = seed;
  function rand() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const between = (lo: number, hi: number) =>
    lo + Math.floor(rand() * (hi - lo + 1));
  const money = (max: number) => (between(100, max * 100) / 100).toFixed(2);

  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const who = { agentId: 'random-agent', reason: 'books random test' };
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown> = {}) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `random-${method}-${tool}-${++seq}`,
      ...who,
      ...input,
    });

  let lockDate: string | null = null;
  /** A day of 2026 after the lock (the lock moves forward only). */
  function day(): string {
    const first = lockDate
      ? new Date(`${lockDate}T00:00:00Z`).getTime() + 86400000
      : Date.UTC(2026, 0, 1);
    const last = Date.UTC(2026, 11, 31);
    if (first > last) return '2026-12-31';
    const n = between(0, Math.floor((last - first) / 86400000));
    return new Date(first + n * 86400000).toISOString().slice(0, 10);
  }

  /** Request, the Human's decision, submit. */
  async function post(schemaName: string, name: string, action = 'submit') {
    const req = await write('request_approval', { schemaName, name, action });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
    await write(action === 'cancel' ? 'cancel_document' : 'submit_document', {
      schemaName,
      name,
    });
  }

  /** Posted, not cancelled; for invoices, not returns (returnAgainst unset). */
  const posted = async (schemaName: string) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: [
          'name',
          'date',
          ...(schemaName === 'Payment'
            ? []
            : ['outstandingAmount', 'returnAgainst']),
        ],
        filters: { submitted: true, cancelled: false },
      })) as Any[]
    ).filter((r) => !r.returnAgainst);
  const later = (a: string, b: string) => (a > b ? a : b);
  const dateOf = (v: unknown) =>
    (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

  /** Rows in the general ledger and the stock ledger. */
  const ledgerRows = async () =>
    (await fyo.db.getAllRaw('AccountingLedgerEntry', { fields: ['name'] }))
      .length +
    (await fyo.db.getAllRaw('StockLedgerEntry', { fields: ['name'] })).length;

  /** The stock item's ledger, for a failure's message. */
  async function stockLedger() {
    const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['date', 'referenceName', 'quantity', 'rate', 'value'],
      filters: { item: 'Rnd Gear' },
      orderBy: 'date',
      order: 'asc',
    })) as Any[];
    return [
      'stock ledger of Rnd Gear (date, document, quantity, rate, value):',
      ...rows.map(
        (r) =>
          `  ${dateOf(r.date)} ${String(r.referenceName)} ${String(
            r.quantity
          )} ${String(r.rate)} ${String(r.value)}`
      ),
    ].join('\n');
  }

  const ops: [number, Op][] = [
    [
      4,
      {
        name: 'sale',
        run: async () => {
          const inv = await write('create_draft_sales_invoice', {
            party: 'Rnd Customer',
            date: day(),
            items: [
              {
                item: 'Rnd Service',
                quantity: between(1, 5),
                rate: money(500),
                tax: null,
              },
            ],
          });
          await post('SalesInvoice', inv.name);
          return inv.name;
        },
      },
    ],
    [
      3,
      {
        name: 'purchase',
        run: async () => {
          const bill = await write('create_draft_purchase_invoice', {
            party: 'Rnd Supplier',
            date: day(),
            items: [
              {
                item: 'Rnd Service',
                quantity: between(1, 3),
                rate: money(300),
                tax: null,
              },
            ],
          });
          await post('PurchaseInvoice', bill.name);
          return bill.name;
        },
      },
    ],
    [
      4,
      {
        name: 'payment',
        run: async () => {
          const invoiceType = rand() < 0.6 ? 'SalesInvoice' : 'PurchaseInvoice';
          const open = (await posted(invoiceType)).filter(
            (r) => Number(r.outstandingAmount) > 0
          );
          if (!open.length) return null;
          const inv = open[between(0, open.length - 1)];
          const outstanding = Number(inv.outstandingAmount);
          const amount = (
            Math.max(1, Math.floor(rand() * outstanding * 100)) / 100
          ).toFixed(2);
          const out = await write('create_draft_payment', {
            invoiceType,
            invoice: inv.name,
            amount,
            date: later(day(), dateOf(inv.date)),
            cashAccount: 'Cash',
            paymentMethod: 'Cash',
          });
          await post('Payment', out.payment.name);
          return `${out.payment.name} ${amount} on ${inv.name}`;
        },
      },
    ],
    [
      2,
      {
        name: 'credit note',
        run: async () => {
          const sold = await posted('SalesInvoice');
          if (!sold.length) return null;
          const inv = sold[between(0, sold.length - 1)];
          const note = await write('create_draft_credit_note', {
            returnReason: 'Goods returned (test)',
            invoiceType: 'SalesInvoice',
            invoice: inv.name,
            date: later(day(), dateOf(inv.date)),
            lines: [{ item: 'Rnd Service', quantity: 1 }],
          });
          await post('SalesInvoice', note.name);
          return `${note.name} of ${inv.name}`;
        },
      },
    ],
    [
      1,
      {
        name: 'cancel payment',
        run: async () => {
          const payments = await posted('Payment');
          if (!payments.length) return null;
          const p = payments[between(0, payments.length - 1)];
          await post('Payment', p.name, 'cancel');
          return p.name;
        },
      },
    ],
    [
      3,
      {
        name: 'receipt',
        run: async () => {
          const pr = await write('create_draft_purchase_receipt', {
            party: 'Rnd Supplier',
            date: day(),
            items: [
              {
                item: 'Rnd Gear',
                quantity: between(1, 6),
                location: 'Stores',
                rate: money(80),
              },
            ],
          });
          await post('PurchaseReceipt', pr.name);
          return pr.name;
        },
      },
    ],
    [
      3,
      {
        name: 'shipment',
        run: async () => {
          const sh = await write('create_draft_shipment', {
            party: 'Rnd Customer',
            date: day(),
            items: [
              { item: 'Rnd Gear', quantity: between(1, 3), location: 'Stores' },
            ],
          });
          await post('Shipment', sh.name);
          return sh.name;
        },
      },
    ],
    [
      2,
      {
        name: 'journal',
        run: async () => {
          const amount = money(400);
          const je = await write('create_draft_journal_entry', {
            date: day(),
            userRemark: 'random journal',
            lines: [
              { account: 'Cost of Goods Sold', debit: amount },
              { account: 'Cash', credit: amount },
            ],
          });
          await post('JournalEntry', je.name);
          return je.name;
        },
      },
    ],
    [
      1,
      {
        name: 'period lock',
        run: async () => {
          const to = day();
          if (to >= '2026-12-01') return null; // leave room to work
          await setPeriodLock(fyo, {
            lockDate: to,
            approverId: 'human-1',
            approverKind: 'human',
            reason: 'random close',
          });
          lockDate = to;
          return `to ${to}`;
        },
      },
    ],
  ];

  const totalWeight = ops.reduce((s, [w]) => s + w, 0);
  function draw(): Op {
    let x = rand() * totalWeight;
    for (const [w, op] of ops) {
      if ((x -= w) < 0) return op;
    }
    return ops[ops.length - 1][1];
  }

  test(`setup (${method}): a US company, a customer, a supplier, a service and a stock item`, async (t) => {
    t.comment(
      `testBooksRandom: ${label}, ${steps} steps (replay: BOOKS_METHOD=${method} BOOKS_SEED=${seed} BOOKS_RANDOM_STEPS=${steps})`
    );
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: `Random Books ${method} Co`,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const settings = await fyo.doc.getDoc('InventorySettings');
    await settings.set('valuationMethod', method);
    await settings.sync();
    await write('create_party', { name: 'Rnd Customer', role: 'Customer' });
    await write('create_party', { name: 'Rnd Supplier', role: 'Supplier' });
    await write('create_item', {
      name: 'Rnd Service',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
    });
    await write('create_item', {
      name: 'Rnd Gear',
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      tax: null,
      trackItem: true,
    });
    await write('update_accounting_settings', { enablePartialPayment: true });
    await assertBooksSound(fyo, 'testBooksRandom setup');
    t.pass('ready');
  });

  test(`random steps (${method}): each posts or is refused for its rule; the books are sound after every one`, async (t) => {
    const log: string[] = [];
    const wroteOnRefusal: number[] = [];
    const outcomes: Record<string, number> = {};
    const postedBy: Record<string, number> = {};
    let metC = 0;
    for (let i = 1; i <= steps; i++) {
      const op = draw();
      let outcome: string;
      const rowsBefore = await ledgerRows();
      try {
        const what = await op.run();
        outcome = what === null ? 'nothing to do' : `posted ${what}`;
        if (what !== null) postedBy[op.name] = (postedBy[op.name] ?? 0) + 1;
      } catch (e) {
        const code =
          e instanceof AgentToolError
            ? e.code
            : String((e as { code?: string })?.code ?? '');
        const message = String((e as Error)?.message ?? '');
        const field = String(
          (e as Any)?.details?.field ?? /^([\w.[\]]+):/.exec(message)?.[1] ?? ''
        );
        if (!ALLOWED[op.name]?.(code, field, message)) {
          log.push(`${i} ${op.name}: ${code} ${message}`);
          t.fail(
            `${label}, step ${i} (${
              op.name
            }): not a refusal this step can meet: ${String(
              (e as Error)?.stack ?? e
            )}\n${log.join('\n')}`
          );
          return;
        }
        if (/already used by later outflows/.test(message)) metC++;
        outcome = `refused ${code}: ${message.slice(0, 160)}`;
        // Lead r52: a refused step writes no ledger or stock ledger row.
        if ((await ledgerRows()) !== rowsBefore) wroteOnRefusal.push(i);
      }
      log.push(`${i} ${op.name}: ${outcome}`);
      const kind = outcome.split(' ')[0];
      outcomes[kind] = (outcomes[kind] ?? 0) + 1;
      try {
        await assertBooksSound(fyo, `testBooksRandom ${label} step ${i}`);
      } catch (e) {
        t.fail(
          `${label}, after step ${i} (${op.name}): ${String(
            (e as Error)?.message ?? e
          )}\n${log.join('\n')}\n${await stockLedger()}`
        );
        return;
      }
    }
    t.comment(log.join('\n'));
    t.pass(
      `${label}: ${steps} steps, sound after each (${Object.entries(outcomes)
        .map(([k, n]) => `${k} ${n}`)
        .join(', ')}; (c) ${metC})`
    );
    t.deepEqual(
      wroteOnRefusal,
      [],
      `every refused step (${
        outcomes.refused ?? 0
      }) wrote no ledger or stock ledger row`
    );
    t.ok(
      (outcomes.posted ?? 0) >= Math.ceil(steps / 3),
      'at least a third of the steps posted (the run is not vacuous)'
    );
    t.comment(
      `posted per operation: ${ops
        .map(([, op]) => `${op.name} ${postedBy[op.name] ?? 0}`)
        .join(', ')}`
    );
    if (SUITE_RUN) {
      // agent-dev r93 §3: every operation goes through the tools.
      for (const [, op] of ops) {
        t.ok(
          (postedBy[op.name] ?? 0) > 0,
          `${method}: ${op.name} posted at least once`
        );
      }
      if (method === 'FIFO') t.ok(metC > 0, 'FIFO: (c) met at least once');
    }
    // verifier-2 r66: (c) is FIFO only (lead r54's gate); under moving
    // average nothing is held, so no outflow is refused for it. Asserted on
    // every run, replays included: it's a rule, not coverage.
    if (method === 'MovingAverage') {
      t.equal(metC, 0, 'moving average: (c) never met (the FIFO gate)');
    }
  });

  closeTestFyo(fyo, `${__filename}-${method}`);
}

for (const method of ['FIFO', 'MovingAverage'] as const) {
  if (!METHOD_ENV || METHOD_ENV === method) sequence(method);
}
