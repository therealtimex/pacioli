/** Synthetic print contract and actual PDF right-edge checks (Refs #120). */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { printModel, Printable } from '../print/printModel';
import { getPdfEngine } from '../print/pdfEngine';
import { statementPrintModel, renderStatement } from '../print/statementPdf';
import { legalRegistrationLabel } from '../print/language';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { confirmInvoiceNowLegacyIdentity } from '../invoiceNowLegacy';
const fyo = getTestFyo();
const DATE = new Date(2026, 2, 10);
const UEN = '202612345A';
const GST = 'M91234567X';
const artifactDir = process.env.IN2A_PDF_DIR;
const writePdf = (name: string, bytes: Uint8Array) => {
  if (artifactDir) {
    fs.mkdirSync(artifactDir, { recursive: true });
    fs.writeFileSync(path.join(artifactDir, `${name}.pdf`), bytes);
  }
};
async function draft(schemaName: string = 'SalesInvoice') {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Synthetic Buyer',
    account: schemaName === 'PurchaseInvoice' ? 'Creditors' : 'Debtors',
    date: DATE,
    items: [
      {
        item: 'Synthetic service',
        quantity: 1,
        rate: fyo.pesa(100),
        tax: schemaName === 'PurchaseInvoice' ? 'TX' : 'SR',
      },
    ],
  });
  await doc.sync();
  return doc as Invoice;
}
async function render(
  name: string,
  schemaName: Printable,
  label: string,
  check: (m: Awaited<ReturnType<typeof printModel>>) => void
) {
  for (const language of ['en', 'vi', 'pl'] as const) {
    const model = await printModel(fyo, schemaName, name, 'name', language);
    check(model);
    const out = await getPdfEngine().render(model);
    writePdf(`${label}-${language}`, out.bytes);
  }
}
test('setup Singapore print identifiers', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Synthetic Print Pte Ltd',
      country: 'Singapore',
      currency: 'SGD',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc('Address', {
      name: 'Synthetic Address',
      addressLine1: '12 Synthetic Road',
      city: 'Singapore',
      country: 'Singapore',
      postalCode: '123456',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Synthetic Buyer',
      role: 'Both',
      address: 'Synthetic Address',
      taxId: GST,
      legalRegistrationNumber: UEN,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Synthetic service',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
    })
    .sync();
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({ taxId: '202698765B', gstRegistrationNumber: 'M99876543Y' });
  await (
    await fyo.doc.getDoc('PrintSettings')
  ).setAndSync('address', 'Synthetic Address');
  t.end();
});
test('registered and unregistered invoices, orders, purchases and both payment sides label each number truly', async (t) => {
  const invoice = await draft();
  await invoice.submit();
  await render(String(invoice.name), 'SalesInvoice', 'registered', (m) => {
    t.equal(m.party?.legalRegistrationNumber, UEN, 'stored UEN');
    t.equal(m.party?.legalRegistrationLabel, 'UEN');
    t.equal(m.party?.taxIdLabel, 'GST Reg. No.');
    t.equal(m.party?.taxId, GST);
  });
  for (const schemaName of ['SalesOrder', 'PurchaseInvoice'] as const) {
    const doc = await draft(schemaName);
    await render(String(doc.name), schemaName, schemaName, (m) => {
      t.equal(m.party?.legalRegistrationNumber, UEN);
      t.equal(m.party?.taxIdLabel, 'GST Reg. No.');
    });
  }
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Synthetic Supplier',
      role: 'Supplier',
      address: 'Synthetic Address',
      taxId: GST,
      legalRegistrationNumber: UEN,
    })
    .sync();
  for (const paymentType of ['Receive', 'Pay']) {
    const doc = fyo.doc.getNewDoc('Payment', {
      party: paymentType === 'Pay' ? 'Synthetic Supplier' : 'Synthetic Buyer',
      paymentType,
      date: DATE,
      account: paymentType === 'Receive' ? 'Debtors' : 'Petty Cash',
      paymentAccount: paymentType === 'Receive' ? 'Petty Cash' : 'Creditors',
      amount: fyo.pesa(10),
      paymentMethod: 'Cash',
    });
    await doc.sync();
    t.equal(
      doc.paymentType,
      paymentType,
      'saved evidence has the intended payment direction'
    );
    await render(String(doc.name), 'Payment', paymentType, (m) => {
      t.equal(m.payment?.paymentType, paymentType);
      t.equal(m.title, paymentType === 'Pay' ? 'Payment' : 'Receipt');
      t.equal(m.party?.legalRegistrationNumber, UEN);
      t.equal(m.party?.taxIdLabel, 'GST Reg. No.');
    });
  }
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync('gstRegistrationNumber', null);
  await fyo.db.delete('AccountingSettings', 'gstRegistrationNumber');
  await render(String(invoice.name), 'SalesInvoice', 'unregistered', (m) => {
    t.equal(m.party?.taxIdLabel, 'GST Reg. No.');
    t.equal(m.taxIdLabel, 'UEN');
    t.notOk(m.sgTaxInvoice, 'actually unregistered: no tax-invoice block');
  });
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync('gstRegistrationNumber', 'M99876543Y');
  const party = await fyo.doc.getDoc('Party', 'Synthetic Buyer');
  await party.setAndSync('legalRegistrationNumber', '202600001C');
  await render(
    String(invoice.name),
    'SalesInvoice',
    'posted-after-party-edit',
    (m) =>
      t.equal(
        m.party?.legalRegistrationNumber,
        UEN,
        'posted number does not follow party edit'
      )
  );
  t.end();
});
test('same number prints both roles; missing old identity requires confirmation, individual never prints NA', async (t) => {
  const party = await fyo.doc.getDoc('Party', 'Synthetic Buyer');
  await party.setAndSync('legalRegistrationNumber', GST);
  const same = await draft();
  await render(String(same.name), 'SalesInvoice', 'same-number', (m) => {
    t.equal(m.party?.legalRegistrationNumber, GST);
    t.equal(m.party?.taxId, GST);
  });
  for (const language of ['en', 'vi', 'pl'] as const) {
    const out = await getPdfEngine().render(
      await printModel(fyo, 'SalesInvoice', String(same.name), 'name', language)
    );
    t.ok(out.texts.includes(`UEN: ${GST}`), 'UEN row retained');
    t.ok(out.texts.includes(`GST Reg. No.: ${GST}`), 'GST row retained');
  }
  const older = await draft();
  await older.submit();
  await fyo.db.update('SalesInvoice', {
    name: older.name,
    partyLegalRegistrationSnapshot: null,
  });
  await older.load();
  await render(
    String(older.name),
    'SalesInvoice',
    'older-before-confirm',
    (m) => t.equal(m.party?.legalRegistrationNumber, null, 'no live fallback')
  );
  await confirmInvoiceNowLegacyIdentity(
    fyo,
    {
      party: 'Synthetic Buyer',
      legalRegistrationNumber: UEN,
      isIndividual: false,
      documents: [{ schemaName: 'SalesInvoice', name: String(older.name) }],
    },
    {
      approverId: 'synthetic-owner',
      approverKind: 'human',
      reason: 'Synthetic original paper checked',
    }
  );
  await render(String(older.name), 'SalesInvoice', 'older-after-confirm', (m) =>
    t.equal(m.party?.legalRegistrationNumber, UEN)
  );
  await party.setAndSync({ legalRegistrationNumber: null, isIndividual: true });
  const individual = await draft();
  await render(String(individual.name), 'SalesInvoice', 'individual', (m) =>
    t.equal(m.party?.legalRegistrationNumber, null)
  );
  t.end();
});
test('unknown country uses general label; long overseas identifiers fit all PDF blocks in every language', async (t) => {
  const party = await fyo.doc.getDoc('Party', 'Synthetic Buyer');
  await party.setAndSync({
    isIndividual: false,
    legalRegistrationNumber: UEN,
    address: null,
  });
  const noAddress = await draft();
  await render(String(noAddress.name), 'SalesInvoice', 'no-address', (m) =>
    t.equal(
      m.party?.legalRegistrationLabel,
      legalRegistrationLabel(null, m.language)
    )
  );
  await fyo.doc
    .getNewDoc('Address', {
      name: 'Synthetic Overseas Address',
      addressLine1: '12 Synthetic Lane',
      city: 'Berlin',
      country: 'Germany',
    })
    .sync();
  await party.setAndSync('address', 'Synthetic Overseas Address');
  const values = [
    'Amtsgericht Charlottenburg HRB 123456 B XX',
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.repeat(2),
  ];
  for (const [i, value] of values.entries()) {
    await party.setAndSync('legalRegistrationNumber', value);
    const invoice = await draft();
    for (const language of ['en', 'vi', 'pl'] as const) {
      const model = await printModel(
        fyo,
        'SalesInvoice',
        String(invoice.name),
        'name',
        language
      );
      const out = await getPdfEngine().render(model);
      const label = legalRegistrationLabel('Germany', language);
      t.equal(model.party?.legalRegistrationLabel, label);
      const runs = (out.runs ?? []).filter((r) => r.x >= 307 && r.y > 400);
      t.ok(
        runs.every((r) => r.x + r.width <= 553.31),
        `${language}: all buyer header text within right margin`
      );
      const compact = out.texts.join('').replace(/\s/g, '');
      t.ok(
        compact.includes(value.replace(/\s/g, '')),
        `${language}: complete number preserved`
      );
      t.ok(
        out.texts.includes(`${label}:`),
        'overlong row breaks between label and number'
      );
      if (i === 1)
        t.notOk(
          out.texts.includes(value),
          'long unbroken value actually splits by characters'
        );
      writePdf(`overseas-${i}-${language}`, out.bytes);
    }
  }
  for (const language of ['en', 'vi', 'pl'] as const) {
    const model = await statementPrintModel(fyo, {
      party: 'Synthetic Buyer',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      side: 'receivable',
      language,
    });
    t.equal(model.party.taxIdLabel, 'GST Reg. No.');
    t.equal(model.party.legalRegistrationNumber, values[1]);
    const out = await renderStatement(model);
    writePdf(`statement-${language}`, out.bytes);
    t.ok(out.texts.join('').includes('GST Reg. No.'));
  }
  t.end();
});
test('close Singapore print identifiers', async (t) => {
  await fyo.close();
  t.end();
});
