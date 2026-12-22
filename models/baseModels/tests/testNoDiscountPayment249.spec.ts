/**
 * Pacioli (task pd2, Refs #249): a discount account is needed only when a
 * discount posts to it.
 *
 * A payment re-saves the invoice it settles (its outstanding amount), and so
 * do the payment's cancel and the invoice's own cancel. A posted invoice
 * that carries no discount is read "with discounting on" (#167 piece 2, pd1:
 * on and off give the same figures), and Invoice.validate took that for "a
 * discount posts": in a file with no discount account every payment was
 * refused with "Discount Account is not set.", discounting on or off.
 *
 * Now the account is asked for only when the invoice's posted discount
 * (getPostedLineAmounts().discount, what the posting writes to it) is not
 * zero: the rule a Vietnam company already had. Synthetic US and Vietnamese
 * companies; their discount account cleared, as an imported or older file
 * has none.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { Payment } from 'models/baseModels/Payment/Payment';
import { contentHashOf, postingContent } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
const SIDES = [SI, PI] as const;
type Side = typeof SIDES[number];
const PARTY: Record<Side, string> = {
  [SI]: 'Synthetic Customer 249',
  [PI]: 'Synthetic Supplier 249',
};
const ITEM = 'Synthetic Service 249';
const REFUSED = /^Discount Account is not set: /;
/**
 * The approval content hashes of a posted no-discount and a posted 10%-off
 * invoice (the fixture below), as the base build c303db63 gives them: the
 * fix removes a refusal only, so what an approval signs doesn't move.
 */
const HASH: Record<string, string[]> = {
  SalesInvoice: [
    '27f84b036cc12b9e3bb790922d9a035c8e3985c5bf77c0f6b7ef4e367e97bff9',
    '77e46a613567bd6b6780af07adf5c785efbdf595a66e6b3da281149ef9c08f88',
  ],
  PurchaseInvoice: [
    'cb106591db4ace5cfbb22e255ea7968e173b1ee78725b142d04bec92f6dd963d',
    '480719e9205f81830b9f4551c7bb12640510bd9c1ace98c209c8f24d4ca8f629',
  ],
};

type Line = Record<string, unknown>;
type Shape = { lines?: Line[]; more?: Record<string, unknown> };

/** The books of one synthetic company, and what is done to them. */
function books(fyo: Fyo) {
  let discountAccount = '';
  let cash = '';
  let taxes: Record<Side, string> | undefined;

  const settings = async (values: Record<string, unknown>) => {
    const doc = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    await doc.setAndSync(values as DocValueMap);
  };

  /**
   * No discount account, as an imported or older file has: its stored row
   * removed too (a null single isn't stored, so a rolled-back save would
   * reload the old one).
   */
  const clearDiscountAccount = async () => {
    await settings({ discountAccount: null });
    const rows = (await fyo.db.getAllRaw('SingleValue', {
      fields: ['name'],
      filters: { parent: 'AccountingSettings', fieldname: 'discountAccount' },
    })) as { name: string }[];
    for (const { name } of rows) await fyo.db.delete('SingleValue', name);
  };
  const setDiscountAccount = () => settings({ discountAccount });
  /**
   * Discounting on or off, with no discount account. Switching discounting
   * on sets one (AccountingSettings.change), so it is cleared after.
   */
  const noAccount = async (on: boolean) => {
    await settings({ enableDiscounting: on });
    await clearDiscountAccount();
  };
  const withAccount = async (on: boolean) => {
    await settings({ enableDiscounting: on });
    await setDiscountAccount();
  };

  const setup = async (country: string, tax?: Record<Side, string>) => {
    if (country === 'Vietnam') await setupVietnam(fyo);
    else
      await setupInstance(
        ':memory:',
        {
          ...getTestSetupWizardOptions(),
          country,
          currency: 'USD',
          chartOfAccounts: 'Standard Chart of Accounts',
        },
        fyo
      );
    discountAccount = fyo.singles.AccountingSettings!.discountAccount as string;
    cash = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: 'Cash', isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
    // The first leaf income and expense accounts, for a chart (Vietnam's)
    // whose items don't get one by default.
    const leaf = async (rootType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false },
          orderBy: 'name',
          order: 'asc',
        })) as { name: string }[]
      )[0].name;
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: ITEM,
        rate: fyo.pesa(1000),
        unit: 'Unit',
        for: 'Both',
        itemType: 'Service',
        ...(country === 'Vietnam'
          ? {
              incomeAccount: await leaf('Income'),
              expenseAccount: await leaf('Expense'),
            }
          : {}),
      })
      .sync();
    for (const side of SIDES)
      await fyo.doc
        .getNewDoc(ModelNameEnum.Party, {
          name: PARTY[side],
          role: side === SI ? 'Customer' : 'Supplier',
        })
        .sync();
    await settings({ enablePartialPayment: true, enableInvoiceReturns: true });
    taxes = tax;
    if (country === 'Vietnam')
      for (const [side, accountType] of [
        [SI, 'Receivable'],
        [PI, 'Payable'],
      ] as const)
        partyAccounts[side] = (
          (await fyo.db.getAllRaw('Account', {
            fields: ['name'],
            filters: { accountType, isGroup: false },
            orderBy: 'name',
            order: 'asc',
          })) as { name: string }[]
        )[0].name;
  };
  const partyAccounts: Partial<Record<Side, string>> = {};

  const draft = (side: Side, day: string, shape: Shape = {}) =>
    fyo.doc.getNewDoc(side, {
      party: PARTY[side],
      ...(partyAccounts[side] ? { account: partyAccounts[side] } : {}),
      date: parseCalendarDate(day),
      items: (shape.lines ?? [{}]).map((line) => ({
        item: ITEM,
        rate: fyo.pesa(1000),
        quantity: 1,
        ...(taxes ? { tax: taxes[side] } : {}),
        ...line,
      })),
      ...(shape.more ?? {}),
    } as DocValueMap) as Invoice;

  const post = async (doc: Invoice) => {
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  };

  /** As the books hold it: nothing of it kept in memory. */
  const stored = async (side: Side, name: string) => {
    fyo.doc.removeFromCache(side, name);
    return (await fyo.doc.getDoc(side, name)) as Invoice;
  };

  const pay = async (
    inv: Invoice,
    amount: number,
    day: string,
    writeoff = 0
  ) => {
    const p = (await inv.getPayment()) as Payment;
    await p.set('date', parseCalendarDate(day));
    await p.set('paymentMethod', 'Cash');
    // The cash side: a receipt's paymentAccount, a payment's account.
    await p.set(inv.isSales ? 'paymentAccount' : 'account', cash);
    await (p.for ?? [])[0].set('amount', fyo.pesa(amount));
    await p.set('amount', fyo.pesa(amount));
    if (writeoff) await p.set('writeoff', fyo.pesa(writeoff));
    await p.sync();
    await p.submit();
    return p;
  };

  type Row = { account: string; debit: unknown; credit: unknown };
  /** Debit less credit by account, over every row (live and reverted). */
  const ledger = async (...names: string[]) => {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: ['in', names] },
    })) as Row[];
    const by: Record<string, number> = {};
    for (const { account, debit, credit } of rows)
      by[account] = fyo
        .pesa(by[account] ?? 0)
        .add(fyo.pesa(String(debit ?? 0)))
        .sub(fyo.pesa(String(credit ?? 0))).float;
    for (const k of Object.keys(by)) if (by[k] === 0) delete by[k];
    return by;
  };

  const field = async (side: Side, name: string, fieldname: string) =>
    (
      (await fyo.db.getAllRaw(side, {
        fields: [fieldname],
        filters: { name },
      })) as Record<string, unknown>[]
    )[0][fieldname] ?? null;
  const outstanding = async (side: Side, name: string) =>
    fyo.pesa(String(await field(side, name, 'outstandingAmount'))).float;

  /** The refusal's words, or undefined when the step goes through. */
  const refusal = async (step: () => Promise<unknown>) => {
    try {
      await step();
    } catch (error) {
      return String((error as Error).message);
    }
    return undefined;
  };

  return {
    settings,
    clearDiscountAccount,
    setDiscountAccount,
    noAccount,
    withAccount,
    setup,
    draft,
    post,
    stored,
    pay,
    ledger,
    field,
    outstanding,
    refusal,
    get cash() {
      return cash;
    },
    get discountAccount() {
      return discountAccount;
    },
  };
}

const partyAccount = (side: Side) => (side === SI ? 'Debtors' : 'Creditors');
/** A sale's party and cash rows go one way, a bill's the other. */
const sign = (side: Side) => (side === SI ? 1 : -1);
const went = (refused: string | undefined) =>
  refused ? `: refused, ${refused}` : '';

/* United States ------------------------------------------------------ */
{
  const fyo = getTestFyo();
  const b = books(fyo);

  test('US: setup, a company with no discount account', async (t) => {
    await b.setup('United States');
    t.equal(b.discountAccount, 'Discounts', 'it had one: Discounts');
    await b.noAccount(false);
    await b.clearDiscountAccount();
    t.notOk(fyo.singles.AccountingSettings!.discountAccount, 'none now');
  });

  for (const side of SIDES) {
    const party = partyAccount(side);
    const s = sign(side);

    test(`US ${side}: #249, no discount, discounting off: a payment, its cancel and the invoice's cancel go through`, async (t) => {
      await b.noAccount(false);
      const inv = await b.post(b.draft(side, '2026-12-01'));
      const kept = async () => ({
        discountAccount: await b.field(side, inv.name!, 'discountAccount'),
        postedDiscounting: await b.field(side, inv.name!, 'postedDiscounting'),
      });
      const before = await kept();
      const posted = await b.ledger(inv.name!);
      t.equal(posted[party], s * 1000, `${party} 1,000.00`);
      t.equal(Object.keys(posted).length, 2, 'two accounts, no discount row');

      let p: Payment | undefined;
      const refused = await b.refusal(async () => {
        p = await b.pay(await b.stored(side, inv.name!), 400, '2026-12-02');
      });
      t.equal(refused, undefined, `the payment posts${went(refused)}`);
      if (!p) return;
      t.deepEqual(
        await b.ledger(p.name!),
        { [b.cash]: s * 400, [party]: -s * 400 },
        'its rows: cash and the party, 400.00 each way'
      );
      t.equal(await b.outstanding(side, inv.name!), 600, 'outstanding 600.00');
      t.deepEqual(
        await kept(),
        before,
        'its stored discount account and postedDiscounting unchanged'
      );

      const payment = (await fyo.doc.getDoc(
        ModelNameEnum.Payment,
        p.name!
      )) as Payment;
      const cancelRefused = await b.refusal(() => payment.cancel());
      t.equal(
        cancelRefused,
        undefined,
        `the payment's cancel goes through${went(cancelRefused)}`
      );
      t.equal(
        await b.outstanding(side, inv.name!),
        1000,
        'outstanding back to 1,000.00'
      );
      t.deepEqual(await b.ledger(p.name!), {}, 'the payment nets to zero');

      const invoiceCancel = await b.refusal(async () =>
        (await b.stored(side, inv.name!)).cancel()
      );
      t.equal(
        invoiceCancel,
        undefined,
        `the invoice's cancel goes through${went(invoiceCancel)}`
      );
      t.deepEqual(await b.ledger(inv.name!), {}, 'the invoice nets to zero');
    });

    test(`US ${side}: discounting on, no account, no discount: the draft posts, and its payment too (L-1)`, async (t) => {
      await b.noAccount(true);
      const doc = b.draft(side, '2026-12-03');
      const refused = await b.refusal(() => b.post(doc));
      t.equal(refused, undefined, `it posts${went(refused)}`);
      if (!refused) {
        t.equal(
          await b.field(side, doc.name!, 'discountAccount'),
          null,
          'no discount account stored'
        );
        const paid = await b.refusal(async () =>
          b.pay(await b.stored(side, doc.name!), 1000, '2026-12-04')
        );
        t.equal(paid, undefined, `its payment posts${went(paid)}`);
        t.equal(await b.outstanding(side, doc.name!), 0, 'paid');
      }
      await b.noAccount(false);
    });

    test(`US ${side}: a payment with a write-off, no discount account`, async (t) => {
      await b.noAccount(false);
      const inv = await b.post(b.draft(side, '2026-12-05'));
      let p: Payment | undefined;
      const refused = await b.refusal(async () => {
        p = await b.pay(
          await b.stored(side, inv.name!),
          1000,
          '2026-12-06',
          29
        );
      });
      t.equal(refused, undefined, `it posts${went(refused)}`);
      if (!p) return;
      const writeOff = fyo.singles.AccountingSettings!
        .writeOffAccount as string;
      t.deepEqual(
        await b.ledger(p.name!),
        { [b.cash]: s * 971, [party]: -s * 1000, [writeOff]: s * 29 },
        'cash 971.00, the party 1,000.00, written off 29.00'
      );
      t.equal(await b.outstanding(side, inv.name!), 0, 'settled');
    });

    const DISCOUNTED: [string, Shape, number][] = [
      [
        'a line discount before tax',
        { lines: [{ itemDiscountPercent: 10 }] },
        100,
      ],
      [
        'a line discount after tax',
        {
          lines: [{ itemDiscountPercent: 10 }],
          more: { discountAfterTax: true },
        },
        100,
      ],
      [
        'an invoice discount before tax',
        { more: { setDiscountAmount: true, discountAmount: fyo.pesa(150) } },
        150,
      ],
      [
        'an invoice discount after tax',
        {
          more: {
            setDiscountAmount: true,
            discountAmount: fyo.pesa(150),
            discountAfterTax: true,
          },
        },
        150,
      ],
    ];
    for (const [label, shape, amount] of DISCOUNTED)
      test(`US ${side}: ${label}, no account: refused at save, naming the discount`, async (t) => {
        await b.noAccount(true);
        const doc = b.draft(side, '2026-12-07', shape);
        const refused = (await b.refusal(() => b.post(doc))) ?? '';
        t.match(refused, REFUSED, `refused: ${refused}`);
        t.match(
          refused,
          new RegExp(
            `^Discount Account is not set: This invoice takes a discount of \\$ ?${amount}\\.00, `
          ),
          'it names the discount and its amount (a draft not saved yet: "This invoice")'
        );
        t.match(
          refused,
          /Ask your agent to set the discount account, or take the discount off\.$/,
          'and the way out'
        );
        t.notOk(doc.submitted, 'nothing posted');
        await b.noAccount(false);
      });

    test(`US ${side}: returns, no account`, async (t) => {
      await b.noAccount(true);
      // A no-discount invoice: its note posts.
      const plain = await b.post(b.draft(side, '2026-12-08'));
      const note = withReturnReason(
        await (await b.stored(side, plain.name!)).getReturnDoc()
      ) as Invoice;
      note.date = parseCalendarDate('2026-12-09');
      const refused = await b.refusal(() => b.post(note));
      t.equal(refused, undefined, `its note posts${went(refused)}`);
      t.deepEqual(
        await b.ledger(plain.name!, note.name!),
        {},
        'the invoice and its note net to zero'
      );

      // A discounted invoice, posted with the account, cleared since.
      await b.setDiscountAccount();
      const discounted = await b.post(
        b.draft(side, '2026-12-08', { lines: [{ itemDiscountPercent: 10 }] })
      );
      t.equal(
        (await b.ledger(discounted.name!)).Discounts,
        s * 100,
        'posted 100.00 on Discounts'
      );
      await b.clearDiscountAccount();
      const dnote = withReturnReason(
        await (await b.stored(side, discounted.name!)).getReturnDoc()
      ) as Invoice;
      dnote.date = parseCalendarDate('2026-12-09');
      const dRefused = (await b.refusal(() => b.post(dnote))) ?? '';
      t.match(dRefused, REFUSED, `its note is refused: ${dRefused}`);
      t.match(
        dRefused,
        /takes a discount of \$ ?100\.00, /,
        'naming the discount it takes back'
      );
      await b.noAccount(false);
    });

    for (const value of ['On', 'Off', 'Unknown', null] as const)
      test(`US ${side}: no discount, stored postedDiscounting ${String(
        value
      )}: a payment and its cancel`, async (t) => {
        await b.noAccount(value === 'On');
        const inv = await b.post(b.draft(side, '2026-12-10'));
        await fyo.db.update(side, {
          name: inv.name!,
          postedDiscounting: value,
        } as DocValueMap);
        let p: Payment | undefined;
        const refused = await b.refusal(async () => {
          p = await b.pay(await b.stored(side, inv.name!), 250, '2026-12-11');
        });
        t.equal(refused, undefined, `the payment posts${went(refused)}`);
        if (p) {
          t.equal(
            await b.outstanding(side, inv.name!),
            750,
            'outstanding 750.00'
          );
          t.equal(
            await b.field(side, inv.name!, 'postedDiscounting'),
            value,
            'its stored value kept'
          );
          const cancelled = await b.refusal(async () =>
            (
              (await fyo.doc.getDoc(ModelNameEnum.Payment, p!.name!)) as Payment
            ).cancel()
          );
          t.equal(
            cancelled,
            undefined,
            `its cancel goes through${went(cancelled)}`
          );
          t.equal(
            await b.outstanding(side, inv.name!),
            1000,
            'outstanding 1,000.00 again'
          );
        }
        await b.noAccount(false);
      });

    test(`US ${side}: a discount entered with discounting off (stored Off): its payment needs no account`, async (t) => {
      await b.noAccount(false);
      const inv = await b.post(
        b.draft(side, '2026-12-12', { lines: [{ itemDiscountPercent: 10 }] })
      );
      t.equal(
        await b.field(side, inv.name!, 'postedDiscounting'),
        'Off',
        'stored Off'
      );
      t.equal(inv.grandTotal!.float, 1000, 'its 10% not taken');
      await b.noAccount(true);
      const paid = await b.refusal(async () =>
        b.pay(await b.stored(side, inv.name!), 1000, '2026-12-13')
      );
      t.equal(paid, undefined, `the payment posts${went(paid)}`);
      await b.noAccount(false);
    });

    /** Each ledger row of a document, live or reverted, in stored order. */
    const rows = async (name: string, reverted: boolean) =>
      (
        (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['account', 'debit', 'credit'],
          filters: { referenceName: name, reverted },
          orderBy: 'name',
          order: 'asc',
        })) as { account: string; debit: unknown; credit: unknown }[]
      ).map((r) => ({
        account: r.account,
        debit: fyo.pesa(String(r.debit ?? 0)).float,
        credit: fyo.pesa(String(r.credit ?? 0)).float,
      }));

    test(`US ${side}: a discount posted with the account, cleared since: a payment, its cancel and the invoice's cancel go through (L-2)`, async (t) => {
      await b.withAccount(true);
      const inv = await b.post(
        b.draft(side, '2026-12-14', { lines: [{ itemDiscountPercent: 10 }] })
      );
      t.equal(
        await b.field(side, inv.name!, 'postedDiscounting'),
        'On',
        'stored On'
      );
      t.equal(
        await b.field(side, inv.name!, 'discountAccount'),
        'Discounts',
        'it kept the account it posted to'
      );
      const stored = await rows(inv.name!, false);
      t.equal(
        (await b.ledger(inv.name!)).Discounts,
        s * 100,
        'posted 100.00 on Discounts'
      );
      await b.clearDiscountAccount();

      let p: Payment | undefined;
      const refused = await b.refusal(async () => {
        p = await b.pay(await b.stored(side, inv.name!), 400, '2026-12-15');
      });
      t.equal(refused, undefined, `the payment posts${went(refused)}`);
      if (!p) return;
      t.deepEqual(
        await b.ledger(p.name!),
        { [b.cash]: s * 400, [party]: -s * 400 },
        'its rows: cash and the party, 400.00 each way, nothing else'
      );
      t.equal(await b.outstanding(side, inv.name!), 500, 'outstanding 500.00');
      const payRows = await rows(p.name!, false);

      const cancelRefused = await b.refusal(async () =>
        (
          (await fyo.doc.getDoc(ModelNameEnum.Payment, p!.name!)) as Payment
        ).cancel()
      );
      t.equal(
        cancelRefused,
        undefined,
        `the payment's cancel goes through${went(cancelRefused)}`
      );
      t.equal(
        await b.outstanding(side, inv.name!),
        900,
        'outstanding 900.00 again'
      );
      t.deepEqual(
        (await rows(p.name!, true)).length,
        payRows.length * 2,
        'the payment: each of its rows and its reversal'
      );
      t.deepEqual(await b.ledger(p.name!), {}, 'the payment nets to zero');

      const invoiceCancel = await b.refusal(async () =>
        (await b.stored(side, inv.name!)).cancel()
      );
      t.equal(
        invoiceCancel,
        undefined,
        `the invoice's cancel goes through${went(invoiceCancel)}`
      );
      t.deepEqual(await rows(inv.name!, false), [], 'no live row left');
      const reverted = await rows(inv.name!, true);
      t.equal(
        reverted.length,
        stored.length * 2,
        'its stored rows and one reversal each, no new row'
      );
      t.deepEqual(
        reverted
          .filter(
            (r) => !stored.some((x) => JSON.stringify(x) === JSON.stringify(r))
          )
          .map((r) => JSON.stringify(r))
          .sort(),
        stored
          .map((r) =>
            JSON.stringify({
              account: r.account,
              debit: r.credit,
              credit: r.debit,
            })
          )
          .sort(),
        'each reversal mirrors a stored row exactly'
      );
      const roundOff = fyo.singles.AccountingSettings!
        .roundOffAccount as string;
      t.notOk(
        reverted.some((r) => r.account === roundOff),
        'nothing on the round-off account'
      );
      t.deepEqual(await b.ledger(inv.name!), {}, 'the invoice nets to zero');
      await b.noAccount(false);
    });

    test(`US ${side}: a discounted draft saved with the account, cleared before its submit: the submit is refused`, async (t) => {
      await b.withAccount(true);
      const doc = b.draft(side, '2026-12-14', {
        lines: [{ itemDiscountPercent: 10 }],
      });
      await doc.runFormulas();
      await doc.sync();
      await b.clearDiscountAccount();
      const draft = await b.stored(side, doc.name!);
      const refused = (await b.refusal(() => draft.submit())) ?? '';
      t.match(refused, REFUSED, `refused: ${refused}`);
      t.match(
        refused,
        new RegExp(
          `^Discount Account is not set: ${doc.name!} takes a discount of \\$ ?100\\.00, `
        ),
        'naming the invoice and its discount'
      );
      t.notOk(await b.field(side, doc.name!, 'submitted'), 'still a draft');
      t.deepEqual(await b.ledger(doc.name!), {}, 'nothing posted');
      await b.noAccount(false);
    });

    test(`US ${side}: what a no-discount invoice posts is the same with and without a discount account`, async (t) => {
      await b.noAccount(true);
      const entries = async () => {
        const doc = b.draft(side, '2026-12-16');
        await doc.runFormulas();
        const posting = await doc.getPosting();
        return {
          discountAccount: doc.discountAccount ?? null,
          rows: posting!.entries.map((e) => ({
            account: e.account,
            debit: e.debit!.store,
            credit: e.credit!.store,
          })),
        };
      };
      const without = await entries();
      await b.setDiscountAccount();
      const withIt = await entries();
      await b.clearDiscountAccount();
      t.deepEqual(without, withIt, 'the same rows, amount for amount');
      t.equal(without.discountAccount, null, 'no discount account kept');
      t.equal(without.rows.length, 2, 'two rows');
      await b.noAccount(false);
    });
  }

  test('US: a EUR sale with 10% off, no account: refused, in its own currency', async (t) => {
    await b.noAccount(true);
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: 'Synthetic EUR Customer 249',
        role: 'Customer',
        currency: 'EUR',
      })
      .sync();
    const doc = fyo.doc.getNewDoc(SI, {
      party: 'Synthetic EUR Customer 249',
      date: parseCalendarDate('2026-12-18'),
      exchangeRate: 1.1,
      items: [
        {
          item: ITEM,
          rate: fyo.pesa(1000),
          quantity: 1,
          itemDiscountPercent: 10,
        },
      ],
    } as DocValueMap) as Invoice;
    const refused = (await b.refusal(() => b.post(doc))) ?? '';
    t.equal(doc.currency, 'EUR', 'a EUR invoice');
    t.match(refused, REFUSED, `refused: ${refused}`);
    t.match(
      refused,
      /takes a discount of €\s?100\.00, /,
      'its discount in euros'
    );
    t.notOk(doc.submitted, 'nothing posted');
    await b.noAccount(false);
  });

  test('US: a negative invoice discount (a surcharge), no account: refused, nothing posted', async (t) => {
    await b.noAccount(true);
    const doc = b.draft(SI, '2026-12-18', {
      more: { setDiscountAmount: true, discountAmount: fyo.pesa(-150) },
    });
    const refused = (await b.refusal(() => b.post(doc))) ?? '';
    t.match(refused, REFUSED, `refused: ${refused}`);
    t.match(
      refused,
      /takes a discount of \$ ?-150\.00, /,
      'a surcharge keeps its sign'
    );
    t.notOk(doc.submitted, 'nothing posted');
    await b.noAccount(false);
  });

  closeTestFyo(fyo, `${__filename}-us`);
}

/* Approval content, against the base build ------------------------- */
{
  const fyo = getTestFyo();
  const b = books(fyo);

  test('US: setup, for approval content', async () => {
    await b.setup('United States');
  });

  for (const side of SIDES) {
    test(`US ${side}: approval content and posting of posted invoices: the same with and without the account`, async (t) => {
      await b.withAccount(true);
      const plain = await b.post(b.draft(side, '2026-12-17'));
      const discounted = await b.post(
        b.draft(side, '2026-12-17', { lines: [{ itemDiscountPercent: 10 }] })
      );
      const read = async () => {
        const out: Record<string, unknown> = {};
        for (const name of [plain.name!, discounted.name!]) {
          const doc = await b.stored(side, name);
          const posting = await doc.getPosting();
          out[name] = {
            hash: contentHashOf(postingContent(doc)),
            rows: posting!.entries.map((e) => [
              e.account,
              e.debit!.store,
              e.credit!.store,
            ]),
          };
        }
        return out;
      };
      const before = await read();
      t.comment(
        `hashes ${JSON.stringify(
          Object.values(before).map((v) => (v as { hash: string }).hash)
        )}`
      );
      await b.clearDiscountAccount();
      const after = await read();
      t.deepEqual(
        after[plain.name!],
        before[plain.name!],
        'no discount: the same content hash and rows'
      );
      t.equal(
        (after[discounted.name!] as { hash: string }).hash,
        (before[discounted.name!] as { hash: string }).hash,
        'discounted: the same content hash (its stored account signed)'
      );
      t.deepEqual(
        [plain.name!, discounted.name!].map(
          (n) => (before[n] as { hash: string }).hash
        ),
        HASH[side],
        'both as on the base build (c303db63)'
      );
      await b.noAccount(false);
    });
  }

  closeTestFyo(fyo, `${__filename}-content`);
}

/* Vietnam ------------------------------------------------------------ */
{
  const fyo = getTestFyo();
  const b = books(fyo);
  const VAT: Record<Side, string> = { [SI]: 'VAT-10-OUT', [PI]: 'VAT-10-IN' };

  test('Vietnam: setup, discounting on, no discount account', async (t) => {
    await b.setup('Vietnam', VAT);
    await b.noAccount(true);
    await b.clearDiscountAccount();
    t.notOk(fyo.singles.AccountingSettings!.discountAccount, 'none');
  });

  for (const side of SIDES) {
    const CASES: [string, Shape][] = [
      ['no discount', {}],
      [
        '10% off before tax (in the lines)',
        { lines: [{ itemDiscountPercent: 10 }] },
      ],
    ];
    for (const [label, shape] of CASES)
      test(`Vietnam ${side}: ${label}: posts, and its payment too`, async (t) => {
        const inv = b.draft(side, '2026-12-01', shape);
        const refused = await b.refusal(() => b.post(inv));
        t.equal(refused, undefined, `it posts${went(refused)}`);
        if (refused) return;
        const paid = await b.refusal(async () =>
          b.pay(await b.stored(side, inv.name!), 100, '2026-12-02')
        );
        t.equal(paid, undefined, `its payment posts${went(paid)}`);
      });

    test(`Vietnam ${side}: 10% off after tax: refused at save`, async (t) => {
      const doc = b.draft(side, '2026-12-03', {
        lines: [{ itemDiscountPercent: 10 }],
        more: { discountAfterTax: true },
      });
      const refused = (await b.refusal(() => b.post(doc))) ?? '';
      t.match(refused, REFUSED, `refused: ${refused}`);
      t.notOk(doc.submitted, 'nothing posted');
    });
  }

  closeTestFyo(fyo, `${__filename}-vn`);
}
