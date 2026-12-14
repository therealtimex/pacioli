/**
 * Task st1 (c145 follow-up 8, #133): the line-discount refusals (rd1/rd2's
 * below zero, bg1's and c145's over the rate, and the notes' words) show
 * their amounts in the invoice's currency. They formatted with
 * `fyo.format(x, 'Currency')` and no document, so a foreign-currency
 * invoice showed the company's symbol beside the invoice's figures.
 *
 * A USD invoice in a VND company, and an SGD invoice in a USD company; a
 * company-currency invoice is unchanged. The words are unchanged: only the
 * symbol follows the invoice (the number keeps the company's format, as
 * the form shows it).
 *
 * Synthetic companies only (shared rule 9).
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const SI = ModelNameEnum.SalesInvoice;
const DATE = parseCalendarDate('2026-03-10');
const ITEM = 'Sample Service';

type Shows = { d1500: string; d1000: string; dNeg: string };
type Foreign = {
  currency: string;
  exchangeRate: number;
  party: string;
  /** The formatted amounts each refusal shows: 1,500, 1,000, −100. */
  shows: Shows;
  /**
   * The company's symbol, which must not appear; undefined when the
   * invoice currency's symbol is the company's own (SGD and USD are both
   * "$" in Pacioli's currency list).
   */
  notShown?: RegExp;
};

type Company = {
  label: string;
  setup: (fyo: Fyo) => Promise<void>;
  /** The receivable account, the item's income account. */
  accounts: (fyo: Fyo) => Promise<{ debtors: string; income?: string }>;
  foreign: Foreign[];
  /** The company-currency party (the control) and what it shows. */
  home: { party: string; shows: Shows };
};

const setWords = {
  neg: (a: string) => `Discount Amount (${a}) cannot be less than zero.`,
  over: (a: string, r: string) =>
    `Discount Amount (${a}) is taken off each unit, so it cannot be greater than the rate (${r}). Enter the discount for one unit, or use Discount Percent.`,
};
const saveWords = {
  over: (a: string, r: string) =>
    `Line 1 (${ITEM}): the discount amount (${a}) is taken off each unit, so it can't be more than the rate (${r}). Lower the discount to ${r} or less, raise the rate, or use Discount Percent.`,
  neg: (a: string) =>
    `Line 1 (${ITEM}): the discount amount (${a}) is below zero. A discount can't raise the price: set it to 0 or more, or raise the rate.`,
  noteOver: (a: string, r: string, inv: string) =>
    `Line 1 (${ITEM}): the discount amount (${a}) is more than the rate (${r}) on ${inv}, so that line was charged below zero. A note can't return it. Cancel ${inv} if nothing has been filed on it; otherwise make an adjusting entry with your accountant.`,
};

async function errorOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'no error';
  } catch (e) {
    return (e as Error).message;
  }
}

async function masters(fyo: Fyo, c: Company) {
  const { income } = await c.accounts(fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(1000),
      unit: 'Unit',
      for: 'Both',
      itemType: 'Service',
      ...(income ? { incomeAccount: income } : {}),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: c.home.party, role: 'Both' })
    .sync();
  for (const f of c.foreign) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: f.party,
        role: 'Both',
        currency: f.currency,
      })
      .sync();
  }
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  if (!settings.discountAccount) {
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { rootType: 'Expense', isGroup: false },
      limit: 1,
    })) as { name: string }[];
    await settings.setAndSync('discountAccount', row.name);
  }
}

function runCompany(c: Company) {
  const fyo = getTestFyo();
  let debtors = '';
  const built = (f: Foreign | undefined, discount: number): Invoice =>
    fyo.doc.getNewDoc(SI, {
      party: f ? f.party : c.home.party,
      account: debtors,
      date: DATE,
      ...(f ? { exchangeRate: f.exchangeRate } : {}),
      items: [
        {
          item: ITEM,
          rate: fyo.pesa(1000),
          quantity: 2,
          setItemDiscountAmount: true,
          itemDiscountAmount: fyo.pesa(discount),
        },
      ] as DocValueMap[],
    }) as Invoice;

  test(`${c.label}: setup`, async (t) => {
    await c.setup(fyo);
    debtors = (await c.accounts(fyo)).debtors;
    await masters(fyo, c);
    for (const f of c.foreign) {
      const doc = built(f, 0);
      await doc.runFormulas();
      t.equal(doc.currency, f.currency, `a ${f.currency} invoice`);
      t.equal(doc.exchangeRate, f.exchangeRate, 'at its exchange rate');
    }
  });

  const kinds: [string, Foreign | undefined][] = [
    ...c.foreign.map(
      (f) => [`a ${f.currency} invoice`, f] as [string, Foreign]
    ),
    ['a company-currency invoice (unchanged)', undefined],
  ];
  for (const [which, f] of kinds) {
    const shows = f ? f.shows : c.home.shows;
    const notShown = (t: test.Test, text: string) => {
      if (f?.notShown) {
        t.notOk(
          f.notShown.test(text),
          `not the company's symbol (${f.notShown})`
        );
      }
    };

    test(`${c.label}, ${which}: refused when the discount is set`, async (t) => {
      const doc = built(f, 0);
      await doc.runFormulas();
      const row = doc.items![0];
      const neg = await errorOf(() =>
        row.set('itemDiscountAmount', fyo.pesa(-100))
      );
      t.equal(neg, setWords.neg(shows.dNeg), `below zero: ${neg}`);
      const over = await errorOf(() =>
        row.set('itemDiscountAmount', fyo.pesa(1500))
      );
      t.equal(
        over,
        setWords.over(shows.d1500, shows.d1000),
        `over the rate: ${over}`
      );
      notShown(t, `${neg} ${over}`);
    });

    test(`${c.label}, ${which}: refused at save`, async (t) => {
      const overDoc = built(f, 1500);
      await overDoc.runFormulas();
      const over = await errorOf(() => overDoc.sync());
      t.equal(
        over,
        saveWords.over(shows.d1500, shows.d1000),
        `over the rate: ${over}`
      );
      const negDoc = built(f, -100);
      await negDoc.runFormulas();
      const neg = await errorOf(() => negDoc.sync());
      t.equal(neg, saveWords.neg(shows.dNeg), `below zero: ${neg}`);
      notShown(t, `${neg} ${over}`);
    });
  }

  const f = c.foreign[0];
  test(`${c.label}, a ${f.currency} note against an invoice posted over the rate`, async (t) => {
    // As if posted before bg1: the check is skipped for this one submit
    // (as c145's spec does), so the invoice posts 1,500 off each unit.
    const inv = built(f, 100);
    await inv.runFormulas();
    await inv.sync();
    inv.items![0].itemDiscountAmount = fyo.pesa(1500);
    const own = inv as unknown as { validateLineDiscountAmounts: () => void };
    own.validateLineDiscountAmounts = async () => undefined;
    await inv.runFormulas();
    await inv.submit();
    const posted = (await fyo.doc.getDoc(SI, inv.name, {
      skipDocumentCache: true,
    })) as Invoice;
    const note = withReturnReason(await posted.getReturnDoc())!;
    note.date = DATE;
    await note.runFormulas();
    t.equal(note.currency, f.currency, 'the note is in the invoice currency');
    const message = await errorOf(() => note.sync());
    t.equal(
      message,
      saveWords.noteOver(f.shows.d1500, f.shows.d1000, posted.name!),
      `the note's words: ${message}`
    );
    if (f.notShown)
      t.notOk(f.notShown.test(message), "not the company's symbol");
  });

  test(`${c.label}: cleanup`, async () => {
    await fyo.close();
  });
}

const byNumber = async (fyo: Fyo, accountNumber: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountNumber },
    })) as { name: string }[]
  )[0]?.name ?? '';

// The number keeps the company's format, as its forms show it; the
// symbol is the invoice's.
runCompany({
  label: 'VND company',
  setup: (fyo) => setupVietnam(fyo),
  accounts: async (fyo) => ({
    debtors: await byNumber(fyo, '131'),
    income: await byNumber(fyo, '5111'),
  }),
  foreign: [
    {
      currency: 'USD',
      exchangeRate: 25000,
      party: 'Sample US Customer',
      shows: { d1500: '$ 1.500,00', d1000: '$ 1.000,00', dNeg: '$ -100,00' },
      notShown: /₫/,
    },
  ],
  home: {
    party: 'Khách hàng Mẫu',
    shows: { d1500: '₫ 1.500,00', d1000: '₫ 1.000,00', dNeg: '₫ -100,00' },
  },
});

runCompany({
  label: 'USD company',
  setup: (fyo) =>
    setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        country: 'United States',
        currency: 'USD',
        chartOfAccounts: 'Standard Chart of Accounts',
      },
      fyo
    ),
  accounts: async () => ({ debtors: 'Debtors' }),
  foreign: [
    // SGD's symbol is "$" in Pacioli's currency list, as USD's: the words
    // read the same, now because they follow the invoice.
    {
      currency: 'SGD',
      exchangeRate: 0.75,
      party: 'Sample SG Customer',
      shows: { d1500: '$ 1,500.00', d1000: '$ 1,000.00', dNeg: '$ -100.00' },
    },
    // A symbol of its own shows the company path follows the invoice too.
    {
      currency: 'EUR',
      exchangeRate: 1.1,
      party: 'Sample EU Customer',
      shows: { d1500: '€ 1,500.00', d1000: '€ 1,000.00', dNeg: '€ -100.00' },
      notShown: /\$/,
    },
  ],
  home: {
    party: 'Sample Customer',
    shows: { d1500: '$ 1,500.00', d1000: '$ 1,000.00', dNeg: '$ -100.00' },
  },
});
