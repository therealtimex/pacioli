/**
 * Task lp1 (follow-ups 28 and 29): a payment or a journal line that would
 * take more than its invoice still owes is refused at the request and at the
 * decision, not only at posting (settledSince.ts).
 *
 * - Refused: the invoice was settled, or cancelled, since the draft was
 *   made; more than is left by a cent; a second one in the same batch. The
 *   refusal at the decision leaves the approval pending.
 * - Still goes through, to the end: two part payments that fit, an invoice
 *   and its payment in one batch, a payment before a credit note, what is
 *   owed exactly, and a part payment waiting for its credit note.
 * - Posting keeps its own check for what is settled after the approval.
 *
 * Synthetic companies, US and Vietnam (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import type { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval, getApproval } from '../approvals';
import { decideBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { approvedEarlier } from './approvedEarlier';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-settled-since-0001';
const S = 'SalesInvoice';
const P = 'Payment';
const J = 'JournalEntry';
const yes = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const refusal = async (fn: () => Promise<unknown>): Promise<Any> => {
  try {
    await fn();
  } catch (e) {
    return e;
  }
  return null;
};

for (const c of [
  {
    country: 'United States',
    k: 1,
    cash: 'Cash',
    debtors: 'Debtors',
    income: 'Sales',
    expense: 'Cost of Goods Sold',
  },
  {
    country: 'Vietnam',
    k: 1000,
    cash: '1111 - Tiền Việt Nam',
    debtors: '131 - Phải thu của khách hàng',
    income: '5111 - Doanh thu bán hàng hóa',
    expense: '632 - Giá vốn hàng bán',
  },
]) {
  let fyo: Fyo;
  let seq = 0;
  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `settled-since-${c.k}-${++seq}`,
        agentId: 'agent',
        reason: 'settled since test',
        ...input,
      })
    ).result as Any;
  const amount = (n: number) => String(Number((n * c.k).toFixed(2)));
  const ask = async (schemaName: string, name: string) =>
    (await write('request_approval', { schemaName, name })).approval
      .id as string;
  const askAll = async (docs: [string, string][]) =>
    (
      await write('request_batch_approval', {
        documents: docs.map(([schemaName, name]) => ({ schemaName, name })),
      })
    ).batch.id as string;
  const approve = (id: string) =>
    id.startsWith('APB')
      ? decideBatch(fyo, id, yes, TOKEN)
      : decideApproval(fyo, id, yes, TOKEN);
  const reject = (id: string) =>
    id.startsWith('APB')
      ? decideBatch(fyo, id, { ...yes, decision: 'reject' }, TOKEN)
      : decideApproval(fyo, id, { ...yes, decision: 'reject' }, TOKEN);
  const statusOf = async (id: string) =>
    (id.startsWith('APB')
      ? await getBatch(fyo, id)
      : await getApproval(fyo, id)
    )?.status;
  const post = async (schemaName: string, name: string) => {
    await approve(await ask(schemaName, name));
    await write('submit_document', { schemaName, name });
  };
  const postAll = async (t: Test, docs: [string, string][], what: string) => {
    const id = await askAll(docs);
    await approve(id);
    const out = await write('submit_batch', { batchId: id });
    t.ok(out.complete, `${what}: ${JSON.stringify(out.stoppedAt ?? 'posted')}`);
  };
  const cancel = async (schemaName: string, name: string) => {
    const asked = await write('request_approval', {
      schemaName,
      name,
      action: 'cancel',
    });
    await approve(asked.approval.id);
    await write('cancel_document', { schemaName, name });
  };
  const sale = async (n: number, extra: Any = {}) =>
    (
      await write('create_draft_sales_invoice', {
        party: 'Alder',
        date: '2026-03-01',
        items: [{ item: 'Svc', quantity: 1, rate: amount(n), tax: null }],
        ...extra,
      })
    ).name as string;
  const sold = async (n: number, extra: Any = {}) => {
    const name = await sale(n, extra);
    await post(S, name);
    return name;
  };
  const pay = async (invoice: string, n: number) =>
    (
      await write('create_draft_payment', {
        invoiceType: S,
        invoice,
        date: '2026-03-05',
        amount: amount(n),
        cashAccount: c.cash,
        paymentMethod: 'Cash',
      })
    ).payment.name as string;
  /** A payment the tools don't draft: a refund, or one on a draft invoice. */
  const direct = async (invoice: string, n: number, type = 'Receive') => {
    const [from, to] = [c.debtors, c.cash];
    const doc = fyo.doc.getNewDoc(P, {
      party: 'Alder',
      date: new Date('2026-03-15'),
      paymentType: type,
      paymentMethod: 'Cash',
      account: type === 'Pay' ? to : from,
      paymentAccount: type === 'Pay' ? from : to,
      amount: fyo.pesa(n * c.k),
      for: [
        {
          referenceType: S,
          referenceName: invoice,
          amount: fyo.pesa(n * c.k),
        },
      ],
    } as Any);
    await doc.sync();
    return String(doc.name);
  };
  const line = async (invoice: string, n: number) =>
    (
      await write('create_draft_journal_entry', {
        date: '2026-03-12',
        lines: [
          { account: c.cash, debit: amount(n) },
          {
            account: c.debtors,
            credit: amount(n),
            party: 'Alder',
            against: { schemaName: S, name: invoice },
          },
        ],
      })
    ).name as string;
  const note = async (invoice: string, quantity: number) =>
    (
      await write('create_draft_credit_note', {
        returnReason: 'sent back (test)',
        invoiceType: S,
        invoice,
        date: '2026-03-10',
        lines: [{ item: 'Svc', quantity }],
      })
    ).name as string;
  const owes = async (invoice: string) =>
    ((await fyo.getValue(S, invoice, 'outstandingAmount')) as Any).float / c.k;
  const refused = (
    t: Test,
    e: Any,
    invoice: string,
    words: RegExp,
    w: string
  ) =>
    t.deepEqual(
      [
        e?.details?.reason ?? (e?.details?.issues ? 'SETTLED_SINCE' : e?.code),
        String(e?.message).includes(invoice),
        words.test(String(e?.message)),
      ],
      ['SETTLED_SINCE', true, true],
      `${w}: ${String(e?.message)}`
    );

  test(`${c.country}: setup`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    fyo = getTestFyo({ postingGate: approvalsPostingGate });
    await setupInstance(
      ':memory:',
      await resolveSetupWizardOptions(fyo, {
        country: c.country,
        companyName: 'Settled Co',
        fiscalYearStart: '2026-01-01',
      } as Any),
      fyo
    );
    const leaf = async (rootType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { isGroup: false, rootType },
          limit: 1,
        })) as Any[]
      )[0].name as string;
    await write('update_accounting_settings', {
      enablePartialPayment: true,
      exchangeGainAccount: await leaf('Income'),
      exchangeLossAccount: await leaf('Expense'),
    });
    await write('create_party', { name: 'Alder', role: 'Customer' });
    await write('create_party', {
      name: 'Euro',
      role: 'Customer',
      currency: 'EUR',
    });
    await (
      await fyo.doc.getDoc('Party', 'Euro')
    ).setAndSync('defaultAccount', c.debtors);
    await write('create_item', {
      name: 'Svc',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: c.income,
      expenseAccount: c.expense,
      tax: null,
    });
    t.pass('ready');
  });

  for (const [what, schemaName, make] of [
    ['a payment', P, pay],
    ['a journal line', J, line],
  ] as const)
    test(`${c.country}: ${what}, its invoice settled since`, async (t) => {
      const inv = await sold(100);
      const [late, single, batched] = [
        await make(inv, 100),
        await make(inv, 100),
        await make(inv, 100),
      ];
      const waiting = await ask(schemaName, single);
      const batch = await askAll([[schemaName, batched]]);
      await post(P, await pay(inv, 100));
      const none = /owes nothing more/;
      refused(
        t,
        await refusal(() => ask(schemaName, late)),
        inv,
        none,
        'asked'
      );
      refused(
        t,
        await refusal(() => askAll([[schemaName, late]])),
        inv,
        none,
        'asked in a batch'
      );
      for (const id of [waiting, batch]) {
        const e = await refusal(() => approve(id));
        refused(t, e, inv, /Nothing was approved\. Reject/, 'decided');
        t.equal(
          e?.code,
          'BUSINESS_RULE_VIOLATION',
          'the code whose sentence the page shows as it is'
        );
        // What the page words it from, in the approver's language.
        const { currency, takes, left, ...page } = e?.details ?? {};
        const inBatch = id.startsWith('APB');
        t.deepEqual(
          [
            currency,
            Number(takes),
            Number(left),
            page.at,
            page.documents,
            page.nothingLeft,
            page.part,
            page.paymentType,
          ],
          [
            c.k === 1 ? 'USD' : 'VND',
            100 * c.k,
            0,
            inBatch ? 'batch' : 'single',
            inBatch ? 1 : undefined,
            true,
            false,
            schemaName === P ? 'Receive' : undefined,
          ],
          'the details the page needs'
        );
        t.equal(await statusOf(id), 'pending', 'nothing was decided');
        await reject(id);
      }
      await write('discard_draft', { schemaName, name: single });
      t.equal(await owes(inv), 0, 'rejected and discarded, as it says');
    });

  test(`${c.country}: a document that settles more than one invoice`, async (t) => {
    const [a, b] = [await sold(100), await sold(100)];
    const both = async () => {
      const doc = fyo.doc.getNewDoc(P, {
        party: 'Alder',
        date: new Date('2026-03-15'),
        paymentType: 'Receive',
        paymentMethod: 'Cash',
        account: c.debtors,
        paymentAccount: c.cash,
        amount: fyo.pesa(200 * c.k),
        for: [a, b].map((referenceName) => ({
          referenceType: S,
          referenceName,
          amount: fyo.pesa(100 * c.k),
        })),
      } as Any);
      await doc.sync();
      return String(doc.name);
    };
    // One invoice, with a bank fee beside it.
    const withFee = async () =>
      (
        await write('create_draft_journal_entry', {
          date: '2026-03-12',
          lines: [
            { account: c.cash, debit: amount(99) },
            { account: c.expense, debit: amount(1) },
            {
              account: c.debtors,
              credit: amount(100),
              party: 'Alder',
              against: { schemaName: S, name: b },
            },
          ],
        })
      ).name as string;
    const docs: [string, string, string][] = [
      [P, await both(), await both()],
      [J, await withFee(), await withFee()],
    ];
    const waiting: [string, string][] = [];
    for (const [schemaName, , asked] of docs)
      waiting.push([asked, await ask(schemaName, asked)]);
    const says = async (how: RegExp, what: string) => {
      for (const [i, [schemaName, late]] of docs.entries()) {
        const again = new RegExp(`raft it again ${how.source}\\.$`);
        refused(
          t,
          await refusal(() => ask(schemaName, late)),
          b,
          again,
          `${what}, asked`
        );
        const [name, id] = waiting[i];
        const e = await refusal(() => approve(id));
        refused(
          t,
          e,
          b,
          new RegExp(`${name} is drafted again ${how.source}\\.$`),
          `${what}, decided`
        );
        t.equal(await statusOf(id), 'pending', 'nothing was decided');
      }
    };
    await post(P, await pay(b, 60));
    await says(new RegExp(`with .*40.* or less for ${b}`), 'a part is left');
    await post(P, await pay(b, 40));
    await says(new RegExp(`without ${b}`), 'nothing is left');
  });

  test(`${c.country}: the limit, to the smallest unit`, async (t) => {
    const unit = c.k === 1 ? 0.01 : 0.001;
    const inv = await sold(100);
    const [over, exact] = [
      await pay(inv, 33.34 + unit),
      await line(inv, 33.34),
    ];
    await post(P, await pay(inv, 66.66));
    refused(
      t,
      await refusal(() => ask(P, over)),
      inv,
      /draft it again for .* or less/,
      'one unit too many'
    );
    await post(J, exact);
    t.equal(await owes(inv), 0, 'exactly what is owed posts');
  });

  test(`${c.country}: a batch, each after the ones before it`, async (t) => {
    const a = await sold(100);
    const parts: [string, string][] = [
      [P, await pay(a, 40)],
      [J, await line(a, 60)],
    ];
    await postAll(t, parts, 'a payment and a journal line that fit');
    t.equal(await owes(a), 0);

    const b = await sold(100);
    const first = await pay(b, 70);
    const entry = await line(b, 70);
    for (const [one, schemaName, second] of [
      [[P, first], P, await pay(b, 70)],
      [[P, first], J, entry],
      [[J, entry], P, first],
    ] as [[string, string], string, string][]) {
      const e = await refusal(() => askAll([one, [schemaName, second]]));
      refused(
        t,
        e,
        b,
        /owes only .* after the documents before it in this batch/,
        'together too much'
      );
      t.ok(String(e?.message).includes(second), 'it names the second');
    }
    // One waiting that fitted when it was asked for.
    const waiting = await askAll([
      [P, first],
      [P, await pay(b, 30)],
    ]);
    await post(P, await pay(b, 10));
    refused(
      t,
      await refusal(() => approve(waiting)),
      b,
      /owes only .*Reject the batch/,
      'decided'
    );
    t.equal(
      (await refusal(() => approve(waiting)))?.details?.afterOthers,
      true,
      'the page is told it is after the ones before it'
    );
    t.equal(await statusOf(waiting), 'pending', 'nothing was decided');
  });

  test(`${c.country}: credit notes`, async (t) => {
    const two = {
      items: [{ item: 'Svc', quantity: 2, rate: amount(50), tax: null }],
    };
    // Paid first, then returned: the note is owed back.
    const a = await sold(100, two);
    const [paid, back] = [await pay(a, 100), await note(a, 1)];
    refused(
      t,
      await refusal(() =>
        askAll([
          [S, back],
          [P, paid],
        ])
      ),
      a,
      /owes only .* after the documents before it/,
      'the note first leaves less to pay'
    );
    await postAll(
      t,
      [
        [P, paid],
        [S, back],
      ],
      'the payment first'
    );
    t.equal(await owes(back), -50, 'owed back');
    const refund = () => direct(back, 50, 'Pay');
    // A note and its refund together: only what the note leaves owed back.
    for (const stillPaid of [true, false]) {
      const inv = await sold(100, two);
      const payment = await pay(inv, 100);
      await post(P, payment);
      const cn = await note(inv, 1);
      const docs: [string, string][] = [
        [S, cn],
        [P, await direct(cn, 50, 'Pay')],
      ];
      if (stillPaid) await postAll(t, docs, 'a paid sale, its note and refund');
      else {
        await cancel(P, payment);
        refused(
          t,
          await refusal(() => askAll(docs)),
          cn,
          /has nothing left to refund after/,
          'its payment cancelled since, the note only lowers the sale'
        );
      }
    }
    const [r1, r2] = [await refund(), await refund()];
    refused(
      t,
      await refusal(() =>
        askAll([
          [P, r1],
          [P, r2],
        ])
      ),
      back,
      /has nothing left to refund/,
      'two refunds of one note'
    );
    await post(P, r1);
    refused(t, await refusal(() => ask(P, r2)), back, /nothing left/, 'refund');
    t.equal(await owes(back), 0, 'refunded once');
  });

  test(`${c.country}: an invoice and its payment in one batch`, async (t) => {
    const inv = await sale(100);
    const paid = await direct(inv, 100);
    const single = await refusal(() => ask(P, paid));
    t.match(
      String((single as Any)?.message),
      /posting would refuse Payment/,
      'alone: refused while its invoice is a draft (issue 259)'
    );
    const twice = await direct(inv, 100);
    refused(
      t,
      await refusal(() =>
        askAll([
          [S, inv],
          [P, paid],
          [P, twice],
        ])
      ),
      inv,
      /owes nothing more after/,
      'and not twice'
    );
    await postAll(
      t,
      [
        [S, inv],
        [P, paid],
      ],
      'the invoice, then its payment'
    );
    t.equal(await owes(inv), 0);
  });

  test(`${c.country}: a cancelled invoice; settled after the approval`, async (t) => {
    const gone = await sold(100);
    const [p, j] = [await pay(gone, 100), await line(gone, 100)];
    const asked = await ask(P, await pay(gone, 100));
    await cancel(S, gone);
    for (const [schemaName, name] of [
      [P, p],
      [J, j],
    ])
      refused(
        t,
        await refusal(() => ask(schemaName, name)),
        gone,
        /which was cancelled/,
        schemaName
      );

    const e = await refusal(() => approve(asked));
    refused(t, e, gone, /which was cancelled.*discarded/, 'decided');
    t.equal(e?.details?.cancelled, true, 'the page is told so');

    const inv = await sold(100);
    const [one, other] = [await pay(inv, 100), await pay(inv, 100)];
    await approve(await ask(P, one));
    await approve(await ask(P, other));
    await write('submit_document', { schemaName: P, name: one });
    const late = await refusal(() =>
      write('submit_document', { schemaName: P, name: other })
    );
    t.ok(
      /more than its outstanding/.test(String(late?.message)),
      `posting still refuses: ${String(late?.message)}`
    );
    t.equal(await owes(inv), 0, 'and nothing more was taken');
  });

  test(`${c.country}: an invoice in euros`, async (t) => {
    const rate = c.k === 1 ? '1.2' : '28000';
    const euro = {
      party: 'Euro',
      exchangeRate: rate,
      items: [{ item: 'Svc', quantity: 1, rate: '100', tax: null }],
    };
    const inv = await sold(1, euro);
    const settle = async (euros: string, invoice = inv) =>
      (
        await write('create_draft_journal_entry', {
          date: '2026-03-12',
          lines: [
            {
              account: c.cash,
              debit: String(Number(euros) * Number(rate)),
            },
            {
              account: c.debtors,
              party: 'Euro',
              foreignCredit: euros,
              exchangeRate: rate,
              against: { schemaName: S, name: invoice },
            },
          ],
        })
      ).name as string;
    const [a, b, d] = [
      await settle('60'),
      await settle('60'),
      await settle('40'),
    ];
    refused(
      t,
      await refusal(() =>
        askAll([
          [J, a],
          [J, b],
        ])
      ),
      inv,
      /EUR 60\.00 of .*owes only EUR 40\.00/,
      'two of 60'
    );
    // Fitted when asked for; 10 is paid before the decision.
    const other = await sold(1, euro);
    const waiting = await askAll([
      [J, await settle('60', other)],
      [J, await settle('40', other)],
    ]);
    await post(J, await settle('10', other));
    refused(
      t,
      await refusal(() => approve(waiting)),
      other,
      /owes only EUR 30\.00/,
      'decided'
    );
    const { currency, left } = (await refusal(() => approve(waiting))).details;
    t.deepEqual([currency, Number(left)], ['EUR', 30], 'in euros for the page');
    await postAll(
      t,
      [
        [J, a],
        [J, d],
      ],
      '60 and 40'
    );
    refused(t, await refusal(() => ask(J, b)), inv, /nothing more/, 'settled');
  });

  test(`${c.country}: part payments off: a part that waits for its note is left to posting`, async (t) => {
    const inv = await sold(100, {
      items: [{ item: 'Svc', quantity: 2, rate: amount(50), tax: null }],
    });
    const [back, rest] = [await note(inv, 1), await pay(inv, 50)];
    await write('update_accounting_settings', { enablePartialPayment: false });
    t.match(
      String(((await refusal(() => ask(P, rest))) as Any)?.message),
      /partial payments are off/,
      'alone: refused while its note is a draft (issue 259)'
    );
    // Asked for and approved before that: posting decides, as it did.
    const id = await approvedEarlier(async () => {
      const asked = await ask(P, rest);
      await approve(asked);
      return asked;
    });
    t.ok(id, 'approved before');
    await post(S, back);
    await write('submit_document', { schemaName: P, name: rest });
    t.equal(await owes(inv), 0, 'the note first, then the rest');
  });

  test(`${c.country}: close`, async (t) => {
    await fyo.close();
    t.end();
  });
}
