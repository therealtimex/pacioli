/**
 * Task pw1 (sg lane 12-12): a foreign-currency invoice's print, every
 * country but a Singapore tax invoice (SG6 has its own). The outstanding
 * amount is in the company currency (the core sets it from baseGrandTotal),
 * so under a USD total an unlabelled "Outstanding 146.70" read as a
 * mismatch. It is now labelled with its currency, in that currency's
 * format, and drawn apart from the totals, last.
 *
 * Synthetic models only (rule 9). The models a real company gives (a United
 * States invoice in EUR and its credit note, and the plain prints that
 * don't move) are pinned in testSgTaxInvoice120.spec.ts.
 */
import test from 'tape';
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { getPdfEngine } from '../print/pdfEngine';
import { printModel } from '../print/printModel';
import type { PrintModel, PrintParty } from '../print/printModel';

const party: PrintParty = {
  name: 'Sample Buyer (synthetic)',
  taxId: null,
  email: null,
  phone: null,
  address: null,
  addressSource: null,
};

function invoice(more: Partial<PrintModel> = {}): PrintModel {
  return {
    schemaName: 'SalesInvoice',
    name: 'SINV-0001',
    title: 'Sales Invoice',
    language: 'en',
    status: 'submitted',
    watermark: null,
    date: '2026-03-04',
    dueDate: null,
    currency: 'USD',
    exchangeRate: 25000,
    company: { ...party, name: 'Sample Co (synthetic)' },
    party,
    lines: [
      {
        item: 'Sample Service (synthetic)',
        description: null,
        quantity: 1,
        unit: null,
        rate: '100.00',
        entered: null,
        discount: null,
        amount: '100.00',
        tax: null,
      },
    ],
    taxes: [],
    totals: {
      netTotal: '100.00',
      discount: null,
      grandTotal: '100.00',
      outstanding: '2500000',
      outstandingCurrency: 'VND',
    },
    vatInvoice: null,
    returnAgainst: null,
    order: null,
    payment: null,
    terms: null,
    contentHash: 'pw1',
    numberStyle: { locale: 'vi-VN', decimals: 2 },
    ...more,
  };
}

async function texts(m: PrintModel) {
  return (await getPdfEngine().render(m, { fontDirs: [] })).texts;
}

test('a stored Vietnamese USD invoice prints its outstanding in the books currency', async (t) => {
  const fyo = getTestFyo();
  try {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Sample VND Books (synthetic)',
      currency: 'VND',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const partyDoc = fyo.doc.getNewDoc('Party', {
      name: 'Sample Buyer (synthetic)', role: 'Customer', currency: 'USD',
    });
    await partyDoc.sync();
    await partyDoc.setAndSync({
      defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    });
    const leaf = async (rootType: string) => {
      const [account] = await fyo.db.getAllRaw('Account', {
        fields: ['name'], filters: { rootType, isGroup: false },
        orderBy: 'name', order: 'asc',
      });
      return String(account.name);
    };
    await fyo.doc.getNewDoc('Item', {
      name: 'Sample Service (synthetic)', itemType: 'Service', for: 'Sales',
      incomeAccount: await leaf('Income'),
      expenseAccount: await leaf('Expense'),
    }).sync();
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Sample Buyer (synthetic)',
      date: parseCalendarDate('2026-03-04'),
      currency: 'USD',
      exchangeRate: 25000,
      items: [{ item: 'Sample Service (synthetic)', quantity: 1, rate: fyo.pesa(100) }],
    });
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    const model = await printModel(fyo, 'SalesInvoice', doc.name!);
    t.deepEqual(
      [model.currency, model.totals?.outstandingCurrency],
      ['USD', 'VND'],
      'the stored document supplies the outstanding currency, independent of the hand-built model'
    );
  } finally {
    closeTestFyo(fyo, __filename);
  }
  t.end();
});

test('pw1 1: a foreign-currency invoice: Outstanding in the company currency, last', async (t) => {
  for (const [language, grand, label] of [
    ['en', 'Grand total (USD)', 'Outstanding (VND)'],
    ['vi', 'Tổng cộng (USD)', 'Còn lại (VND)'],
    ['pl', 'Razem brutto (USD)', 'Pozostało do zapłaty (VND)'],
  ] as const) {
    const out = await texts(invoice({ language }));
    const at = out.indexOf(label);
    t.ok(at > 0, `${language}: "${label}"`);
    t.deepEqual(
      out.slice(out.indexOf(grand)),
      [grand, '100,00', label, '2.500.000'],
      `${language}: after the USD total, apart, in đồng (no decimals)`
    );
    const bare = {
      en: 'Outstanding',
      vi: 'Còn lại',
      pl: 'Pozostało do zapłaty',
    };
    t.notOk(out.includes(bare[language]), `${language}: no unlabelled one`);
  }
  t.end();
});

test('pw1 2: in the company currency, or a Singapore tax invoice: as before', async (t) => {
  const plain = invoice({
    currency: 'VND',
    exchangeRate: null,
    numberStyle: { locale: 'vi-VN', decimals: 0 },
    totals: {
      netTotal: '100',
      discount: null,
      grandTotal: '100',
      outstanding: '100',
    },
  });
  const out = await texts(plain);
  t.deepEqual(
    out.slice(-4),
    ['Grand total (VND)', '100', 'Outstanding', '100'],
    'company currency: Outstanding unlabelled, under the total, as on master'
  );
  const draft = await texts(
    invoice({
      status: 'draft',
      watermark: 'DRAFT',
      totals: {
        netTotal: '100.00',
        discount: null,
        grandTotal: '100.00',
        outstanding: null,
      },
    })
  );
  t.notOk(
    draft.some((x) => x.startsWith('Outstanding')),
    'a draft: no outstanding at all'
  );
  t.end();
});
