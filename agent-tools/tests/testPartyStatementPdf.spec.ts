/**
 * #45, lead tools-task r12: a party's statement as an A4 PDF, from
 * agent-dev's partyStatement() unchanged. A US customer (en, USD, several
 * pages) and a Vietnamese one (vi, VND), with the raw route.
 *
 * The PDFs are kept in PACIOLI_RECEIPT_OUT when it is set (read back with
 * pypdf outside the suite). Names and figures are made up (shared rule 9).
 */
import fs from 'fs';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { renderStatement, STATEMENT_LABELS } from '../print/statementPdf';
import { handlePartyStatementPdfRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-statement-pdf-0123';

function keep(name: string, base64: string) {
  const dir = process.env.PACIOLI_RECEIPT_OUT;
  if (dir)
    fs.writeFileSync(path.join(dir, name), Buffer.from(base64, 'base64'));
}
const reader =
  (fyo: Fyo) => async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;

async function sale(
  fyo: Fyo,
  party: string,
  item: string,
  date: string,
  rate: number,
  account: string
) {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party,
    date: dateFromISO(date),
    account,
  }) as Invoice;
  await doc.append('items', { item, quantity: 1, rate: fyo.pesa(rate) });
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}
async function receive(
  fyo: Fyo,
  party: string,
  date: string,
  amount: number,
  account: string,
  cash: string,
  against?: Doc
) {
  const doc = fyo.doc.getNewDoc('Payment', {
    party,
    paymentType: 'Receive',
    date: dateFromISO(date),
    account,
    paymentAccount: cash,
    paymentMethod: 'Cash',
    amount: fyo.pesa(amount),
  });
  if (against)
    await doc.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: against.name,
      amount: fyo.pesa(amount),
    });
  await doc.sync();
  await doc.submit();
  return doc;
}

/* ------------------------------------------------------------------ */
/* United States                                                       */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo();
  const read = reader(fyo);

  test('US: a customer with invoices, payments and enough lines for two pages', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Statement PDF Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.singles.AccountingSettings?.setAndSync({
      enablePartialPayment: true,
    });
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Widget',
        rate: 100,
        for: 'Both',
        itemType: 'Service',
        incomeAccount: 'Sales',
        expenseAccount: 'Cost of Goods Sold',
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', { name: 'Acme Test', role: 'Customer' })
      .sync();
    const first = await sale(
      fyo,
      'Acme Test',
      'Widget',
      '2026-01-10',
      1000,
      'Debtors'
    );
    await receive(
      fyo,
      'Acme Test',
      '2026-02-15',
      600,
      'Debtors',
      'Cash',
      first
    );
    for (let d = 1; d <= 60; d++)
      await sale(
        fyo,
        'Acme Test',
        'Widget',
        `2026-03-${String(((d - 1) % 28) + 1).padStart(2, '0')}`,
        1234.5,
        'Debtors'
      );
    await receive(fyo, 'Acme Test', '2026-03-29', 200, 'Debtors', 'Cash');
    t.pass('posted');
  });

  test('US: print_party_statement draws the statement as get_party_statement gives it', async (t) => {
    const input = {
      party: 'Acme Test',
      fromDate: '2026-02-01',
      toDate: '2026-03-31',
    };
    const st = await read('get_party_statement', input);
    const out = await read('print_party_statement', input);
    keep('statement-us.pdf', out.pdfBase64);
    const m = out.statement;
    t.deepEqual(
      [m.opening, m.closing, m.lines.length],
      [st.opening, st.closing, st.lines.length],
      'the same opening, closing and lines'
    );
    t.deepEqual(
      m.lines.map((l: Any) => [l.date, l.document, l.amount, l.balance]),
      st.lines.map((l: Any) => [l.date, l.name, l.amount, l.balance]),
      'line by line, unchanged'
    );
    t.equal(m.ageing.total, st.ageing.total, 'the ageing total');
    t.equal(m.language, 'en');
    t.ok(out.pages >= 2, `${out.pages} pages`);
    const pdf = await PDFDocument.load(Buffer.from(out.pdfBase64, 'base64'));
    t.deepEqual(
      pdf.getPage(0).getSize(),
      { width: 595.28, height: 841.89 },
      'A4'
    );
    t.equal(pdf.getPageCount(), out.pages);

    const texts = (await renderStatement(m)).texts;
    t.ok(texts.includes('Statement of account'), 'the title');
    t.ok(
      texts.includes('Acme Test') && texts.includes('Statement PDF Co'),
      'the company and the party'
    );
    t.ok(texts.includes('Customer'), 'the party as customer');
    t.ok(
      texts.includes('Opening balance') && texts.includes('1,000.00'),
      'the opening, 1,000.00'
    );
    t.ok(
      texts.includes('Payment received') && texts.includes('-600.00'),
      'a payment'
    );
    t.ok(texts.includes('Closing balance'), 'the closing');
    t.ok(
      texts.includes(
        Number(st.closing).toLocaleString('en-US', { minimumFractionDigits: 2 })
      ),
      'the closing amount in US grouping'
    );
    t.equal(
      texts.filter((x) => x === 'Balance').length,
      out.pages,
      'the column header on every page'
    );
    t.ok(texts.includes('Page 2'), 'pages numbered');
    for (const b of [
      'Not due',
      '1–30 days',
      'Over 90 days',
      'On account',
      'Total',
    ])
      t.ok(texts.includes(b), `ageing: ${b}`);
  });

  test('US: GET /api/view/party-statement.pdf, approver token only', async (t) => {
    const get = (token: string | null, query: Record<string, string>) =>
      handlePartyStatementPdfRequest(
        {
          method: 'GET',
          query,
          headers: token ? { authorization: `Bearer ${token}` } : {},
        },
        { getFyo: () => fyo }
      );
    const q = { party: 'Acme Test', from: '2026-02-01', to: '2026-03-31' };
    const ok = await get(TOKEN, q);
    t.equal(ok.status, 200);
    t.equal(ok.headers['content-type'], 'application/pdf');
    t.equal(
      ok.body.subarray(0, 5).toString('latin1'),
      '%PDF-',
      'the bytes are a PDF'
    );
    t.ok(
      /^inline; filename="statement-Acme-Test-2026-02-01-2026-03-31\.pdf"$/.test(
        ok.headers['content-disposition']
      )
    );
    t.deepEqual(
      [ok.headers['x-content-type-options'], ok.headers['cache-control']],
      ['nosniff', 'no-store']
    );
    t.equal((await get(null, q)).status, 401, 'no token: 401');
    const backwards = await get(TOKEN, { ...q, from: '2026-04-01' });
    t.equal(backwards.status, 400, 'to before from: 400');
    t.equal(
      JSON.parse(backwards.body.toString()).code,
      'VALIDATION_ERROR',
      'the JSON envelope'
    );
    t.equal(
      (await get(TOKEN, { ...q, party: 'Nobody' })).status,
      404,
      'an unknown party: 404'
    );
    const pl = await get(TOKEN, { ...q, language: 'pl' });
    t.equal(pl.status, 200, 'Polish');
  });

  test('US: the Polish wording', async (t) => {
    const out = await read('print_party_statement', {
      party: 'Acme Test',
      fromDate: '2026-02-01',
      toDate: '2026-03-31',
      language: 'pl',
    });
    const texts = (await renderStatement(out.statement)).texts;
    t.ok(texts.includes(STATEMENT_LABELS.pl.title), 'Zestawienie rozrachunków');
    t.ok(
      texts.includes('Saldo początkowe') && texts.includes('Wpłata'),
      'the opening and a payment'
    );
  });

  closeTestFyo(fyo, `${__filename}-US`);
}

/* ------------------------------------------------------------------ */
/* Vietnam                                                             */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo();
  setupVnTestFyo(fyo, `${__filename}-VN`, { fiscalYear: 2026 });
  const read = reader(fyo);

  test('VN: a customer statement in vi, VND', async (t) => {
    await fyo.singles.AccountingSettings?.setAndSync({
      enablePartialPayment: true,
    });
    await fyo.doc
      .getNewDoc('Party', { name: 'Khách Hàng Thử PDF', role: 'Customer' })
      .sync();
    const leaf = async (rootType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { isGroup: false, rootType },
          orderBy: 'name',
          order: 'asc',
        })) as Any[]
      )[0].name as string;
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Dịch Vụ Thử PDF',
        for: 'Both',
        itemType: 'Service',
        incomeAccount: await leaf('Income'),
        expenseAccount: await leaf('Expense'),
      })
      .sync();
    const a = await sale(
      fyo,
      'Khách Hàng Thử PDF',
      'Dịch Vụ Thử PDF',
      '2026-04-03',
      1234567,
      accountName('131')
    );
    await sale(
      fyo,
      'Khách Hàng Thử PDF',
      'Dịch Vụ Thử PDF',
      '2026-05-17',
      765433,
      accountName('131')
    );
    await receive(
      fyo,
      'Khách Hàng Thử PDF',
      '2026-05-20',
      987654,
      accountName('131'),
      accountName('1111'),
      a
    );

    const out = await read('print_party_statement', {
      party: 'Khách Hàng Thử PDF',
      fromDate: '2026-05-01',
      toDate: '2026-06-30',
    });
    keep('statement-vn.pdf', out.pdfBase64);
    t.equal(out.statement.language, 'vi', 'the company country: vi');
    const texts = (await renderStatement(out.statement)).texts;
    t.ok(texts.includes('Bảng kê công nợ'), 'the title');
    t.ok(
      texts.includes('Số dư đầu kỳ') && texts.includes('1.234.567'),
      'the opening, 1.234.567'
    );
    t.ok(texts.includes('Hóa đơn') && texts.includes('765.433'), 'an invoice');
    t.ok(texts.includes('Thu tiền') && texts.includes('-987.654'), 'a payment');
    t.ok(
      texts.includes('Số dư cuối kỳ') && texts.includes('1.012.346'),
      'the closing, 1.012.346'
    );
    t.ok(texts.includes('Tuổi nợ tại ngày 2026-06-30'), 'the ageing date');
  });

  closeTestFyo(fyo, `${__filename}-VN`);
}
