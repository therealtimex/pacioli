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
    // The movements' header on every page they run over, the open items'
    // on every page they run over (lead r36).
    const r = await renderStatement(m);
    const pagesOf = (f: (b: Any) => boolean) => [
      ...new Set(r.boxes.filter(f).map((b) => b.page)),
    ];
    const docs = new Set(m.lines.map((l: Any) => l.document));
    const openDocs = new Set(m.openItems.map((o: Any) => o.document));
    t.deepEqual(
      pagesOf((b) => b.text === 'Balance'),
      pagesOf((b) => b.x === 100 && docs.has(b.text)),
      'the column header on every page of the movements'
    );
    t.deepEqual(
      pagesOf((b) => b.text === 'Outstanding'),
      pagesOf((b) => b.x === 42 && openDocs.has(b.text)),
      'the open items header on every page of them'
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

  test('US: the open items (lead r36): by due date, their total the ageing total', async (t) => {
    const input = {
      party: 'Acme Test',
      fromDate: '2026-02-01',
      toDate: '2026-03-31',
    };
    const st = await read('get_party_statement', input);
    const m = (await read('print_party_statement', input)).statement;
    t.equal(m.openItems.length, st.ageing.items.length, 'every open item');
    const key = (o: Any) => `${o.due}|${o.date}|${o.document}`;
    t.deepEqual(
      m.openItems.map(key),
      [...m.openItems.map(key)].sort(),
      'in due-date order'
    );
    const cents = (v: string) => Math.round(Number(v) * 100);
    const sum = m.openItems.reduce(
      (a: number, o: Any) => a + cents(o.outstanding),
      0
    );
    t.deepEqual(
      [sum, cents(m.openTotal)],
      [cents(st.ageing.total), cents(st.ageing.total)],
      'the items add up to the ageing total, as the table says'
    );
    t.equal(
      ['notDue', '1-30', '31-60', '61-90', 'over90']
        .map((b) => cents(st.ageing.buckets[b]))
        .reduce((a, b) => a + b, cents(st.ageing.onAccount)),
      sum,
      'and to the buckets'
    );
    const first = m.openItems[0];
    t.deepEqual(
      [first.date, first.due, first.daysOverdue, cents(first.outstanding)],
      ['2026-01-10', '2026-01-10', 80, 40000],
      'the January invoice: due on its date (no terms), 80 days overdue, 400.00 left'
    );
    t.ok(
      m.openItems.some(
        (o: Any) => cents(o.outstanding) === -20000 && o.daysOverdue === 0
      ),
      'the payment on account: -200.00, 0 days'
    );
    const texts = (await renderStatement(m)).texts;
    for (const s of [
      'Open items as of 2026-03-31',
      'Due',
      'Days overdue',
      'Outstanding',
      '80',
    ])
      t.ok(texts.includes(s), `drawn: ${s}`);

    // Payment terms: the due date as stored, whatever the time zone (the
    // suite runs under UTC, Asia/Ho_Chi_Minh and America/Los_Angeles).
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Terms Test',
        role: 'Customer',
        paymentTermDays: 45,
      })
      .sync();
    await sale(fyo, 'Terms Test', 'Widget', '2026-03-20', 100, 'Debtors');
    // A payment on account after it: by date it comes second, by due date
    // first (it falls due on its date).
    await receive(fyo, 'Terms Test', '2026-03-25', 30, 'Debtors', 'Cash');
    const terms = (
      await read('print_party_statement', {
        party: 'Terms Test',
        fromDate: '2026-03-01',
        toDate: '2026-03-31',
      })
    ).statement;
    t.deepEqual(
      terms.openItems.map((o: Any) => [o.date, o.due, o.daysOverdue]),
      [
        ['2026-03-25', '2026-03-25', 0],
        ['2026-03-20', '2026-05-04', 0],
      ],
      '45 days: due 2026-05-04, not yet overdue; the payment, due on its date, first'
    );

    // Nothing open: no table.
    const none = (
      await read('print_party_statement', {
        party: 'Acme Test',
        fromDate: '2026-01-01',
        toDate: '2026-01-05',
      })
    ).statement;
    t.deepEqual(none.openItems, [], 'nothing open before the first invoice');
    t.notOk(
      (await renderStatement(none)).texts.some((x) =>
        x.startsWith('Open items')
      ),
      'and no open items table'
    );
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

  // 91b v3 (Product/UX S3): a US company's tax id is "EIN" in every
  // language, on the statement, the invoice and the payment receipt.
  test('91b v3/v4: US prints in vi and pl name the EIN in brackets', async (t) => {
    await fyo.singles.AccountingSettings?.setAndSync({ taxId: '12-3456789' });
    const { printModel } = await import('../print/printModel');
    const { pdfLibEngine } = await import('../print/pdfEngine');
    const invoice = (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name'],
        filters: { submitted: true },
        limit: 1,
      })) as Any[]
    )[0].name;
    const payment = (
      (await fyo.db.getAllRaw('Payment', {
        fields: ['name'],
        filters: { submitted: true },
        limit: 1,
      })) as Any[]
    )[0].name;
    // 91b v4: the rule, each country in each language.
    const { taxIdLabel } = await import('../print/language');
    t.deepEqual(
      (['United States', 'Vietnam', 'Poland', 'India'] as const).map((c) =>
        (['en', 'vi', 'pl'] as const).map((l) => taxIdLabel(c, l))
      ),
      [
        ['EIN', 'Mã số thuế (EIN)', 'Numer podatkowy (EIN)'],
        ['Tax code (MST)', 'MST', 'Numer podatkowy (MST)'],
        ['Tax ID (NIP)', 'Mã số thuế (NIP)', 'NIP'],
        ['Tax ID', 'MST', 'NIP'],
      ],
      'the local name alone in its own language, in brackets elsewhere'
    );
    // 91b v4: the print language's word, EIN in brackets.
    const label = { vi: 'Mã số thuế (EIN)', pl: 'Numer podatkowy (EIN)' };
    for (const language of ['vi', 'pl'] as const) {
      const ein = `${label[language]}: 12-3456789`;
      const out = await read('print_party_statement', {
        party: 'Acme Test',
        fromDate: '2026-02-01',
        toDate: '2026-03-31',
        language,
      });
      const texts = (await renderStatement(out.statement)).texts;
      t.ok(texts.includes(ein), `statement ${language}: ${ein}`);
      t.notOk(
        texts.some((x) => /^(Tax ID|MST|NIP):/.test(x)),
        `statement ${language}: no other label`
      );
      for (const [schemaName, name] of [
        ['SalesInvoice', invoice],
        ['Payment', payment],
      ]) {
        const m = await printModel(
          fyo,
          schemaName as Any,
          name,
          'name',
          language
        );
        t.equal(
          (m as Any).taxIdLabel,
          label[language],
          `${schemaName} ${language}: ${label[language]}`
        );
        const drawn = (await pdfLibEngine.render(m, { fontDirs: [] })).texts;
        t.ok(drawn.includes(ein), `${schemaName} ${language}: drawn ${ein}`);
      }
    }
    await fyo.singles.AccountingSettings?.setAndSync({ taxId: null });
  });

  // r178 (Product/UX S4 on task 91b v3): the customer's tax id is labelled
  // by the customer's country (its address), the company's by the
  // company's. No country: the print language's word.
  test("r178: the customer's tax id takes the customer's country's label", async (t) => {
    await fyo.singles.AccountingSettings?.setAndSync({ taxId: '12-3456789' });
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Abroad Test',
        role: 'Customer',
        taxId: 'BN-123-RT0001',
      })
      .sync();
    await sale(fyo, 'Abroad Test', 'Widget', '2026-03-10', 40, 'Debtors');
    const { printModel } = await import('../print/printModel');
    const { pdfLibEngine } = await import('../print/pdfEngine');
    const [invoice] = (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name'],
      filters: { party: 'Abroad Test', submitted: true },
    })) as Any[];
    let seq = 0;
    const setCountry = (country: string | null) =>
      invokeAgentTool(fyo, 'set_party_contact', {
        idempotencyKey: `r178-country-${++seq}`,
        agentId: 'print-test',
        reason: 'r178 party tax id label',
        party: 'Abroad Test',
        address: country
          ? { addressLine1: '1 Test Road', city: 'Test City', country }
          : null,
      });
    /** [the model's party label, the statement's line, the A4 print's line]. */
    const printed = async (language: 'en' | 'vi') => {
      const out = await read('print_party_statement', {
        party: 'Abroad Test',
        fromDate: '2026-03-01',
        toDate: '2026-03-31',
        language,
      });
      const st = (await renderStatement(out.statement)).texts;
      const m = await printModel(
        fyo,
        'SalesInvoice',
        invoice.name,
        'name',
        language
      );
      const a4 = (await pdfLibEngine.render(m, { fontDirs: [] })).texts;
      const line = (texts: string[], id: string) =>
        texts.filter((x) => x.endsWith(`: ${id}`));
      return [
        (m.party as Any)?.taxIdLabel,
        line(st, 'BN-123-RT0001'),
        line(a4, 'BN-123-RT0001'),
        // The company's own line keeps the company's label.
        line(st, '12-3456789'),
        line(a4, '12-3456789'),
      ];
    };
    const expect = (label: string, company = 'EIN') => [
      label,
      [`${label}: BN-123-RT0001`],
      [`${label}: BN-123-RT0001`],
      [`${company}: 12-3456789`],
      [`${company}: 12-3456789`],
    ];

    t.deepEqual(
      await printed('en'),
      expect('Tax ID'),
      'no country: the print language\'s word, "Tax ID", not the company\'s "EIN"'
    );
    await setCountry('Canada');
    t.deepEqual(
      await printed('en'),
      expect('Tax ID'),
      'a Canadian customer of a US company: "Tax ID", not "EIN"'
    );
    await setCountry('Poland');
    t.deepEqual(
      await printed('en'),
      expect('Tax ID (NIP)'),
      'a Polish customer, printed in en: the en word, NIP in brackets'
    );
    t.deepEqual(
      await printed('vi'),
      expect('Mã số thuế (NIP)', 'Mã số thuế (EIN)'),
      'printed in vi: "Mã số thuế (NIP)"; the company "Mã số thuế (EIN)"'
    );
    // agent r189 (verifier r133 note 1): an invoice posted while the
    // customer was in Poland keeps its address snapshot, and its label.
    await sale(fyo, 'Abroad Test', 'Widget', '2026-03-12', 40, 'Debtors');
    const [polish] = (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name'],
      filters: { party: 'Abroad Test', submitted: true },
      orderBy: 'name',
      order: 'desc',
      limit: 1,
    })) as Any[];
    t.notEqual(polish.name, invoice.name, 'a second invoice, posted in Poland');
    await setCountry('United States');
    t.deepEqual(
      await printed('en'),
      expect('EIN'),
      'a domestic customer: "EIN", as before'
    );
    const kept = await printModel(
      fyo,
      'SalesInvoice',
      polish.name,
      'name',
      'en'
    );
    const keptA4 = (await pdfLibEngine.render(kept, { fontDirs: [] })).texts;
    t.deepEqual(
      [
        (kept.party as Any)?.addressSource,
        (kept.party as Any)?.address?.country,
        (kept.party as Any)?.taxIdLabel,
        keptA4.filter((x) => x.endsWith(': BN-123-RT0001')),
      ],
      ['snapshot', 'Poland', 'Tax ID (NIP)', ['Tax ID (NIP): BN-123-RT0001']],
      'moved to the US: the invoice posted in Poland still reads "Tax ID (NIP)", from its snapshot'
    );
    await setCountry(null);
    await fyo.singles.AccountingSettings?.setAndSync({ taxId: null });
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
    t.ok(
      texts.includes('Chứng từ còn mở tại ngày 2026-06-30') &&
        texts.includes('Hạn thanh toán') &&
        texts.includes('Số ngày quá hạn'),
      'the open items, in Vietnamese'
    );
  });

  test('VN: long names and addresses wrap within their blocks; the file name folds diacritics', async (t) => {
    // verifier-2 r22: names and addresses of the length Vietnamese
    // companies have (synthetic).
    const out = await read('print_party_statement', {
      party: 'Khách Hàng Thử PDF',
      fromDate: '2026-05-01',
      toDate: '2026-06-30',
    });
    t.ok(
      /^statement-Khach-Hang-Thu-PDF-2026-05-01-2026-06-30\.pdf$/.test(
        out.fileName
      ),
      `diacritics folded: ${out.fileName}`
    );
    const company = {
      name: 'Công ty TNHH Thương mại và Dịch vụ Kỹ thuật Số Một Thử Nghiệm',
      address: [
        'Số 123 Đường Nguyễn Văn Linh, Phường Tân Phong, Quận 7, Thành phố Hồ Chí Minh',
      ],
      taxId: '0312345678',
    };
    const party = {
      name: 'Công ty Cổ phần Đầu tư Xây dựng và Phát triển Hạ tầng Thử Nghiệm',
      address: [
        'Lô A2, Khu công nghiệp Thử Nghiệm, Xã Tân Phú Trung, Huyện Củ Chi, TP. Hồ Chí Minh',
      ],
      taxId: '0398765432',
    };
    const r = await renderStatement({ ...out.statement, company, party });
    keep('statement-vn-long.pdf', Buffer.from(r.bytes).toString('base64'));
    const page1 = r.boxes.filter((b) => b.page === 1);
    const left = page1.filter((b) => b.x < 320 && b.y > 600);
    const right = page1.filter((b) => b.x >= 320 && b.y > 600);
    t.ok(
      r.boxes.every((b) => b.right <= 553.28 + 0.01),
      'nothing passes the right margin (553)'
    );
    const companyLines = left.filter(
      (b) =>
        company.name.includes(b.text) || company.address[0].includes(b.text)
    );
    t.ok(
      companyLines.length >= 3,
      `the company block wrapped (${companyLines.length} lines)`
    );
    t.ok(
      companyLines.every((b) => b.right <= 310 + 0.01),
      "the company block stays left of the party's (≤ 310)"
    );
    const partyLines = right.filter(
      (b) => party.name.includes(b.text) || party.address[0].includes(b.text)
    );
    t.ok(
      partyLines.length >= 3,
      `the party block wrapped (${partyLines.length} lines)`
    );
    t.equal(
      partyLines
        .filter((b) => party.name.includes(b.text))
        .map((b) => b.text)
        .join(' '),
      party.name,
      "the party's whole name, in order"
    );
    t.equal(
      partyLines
        .filter((b) => party.address[0].includes(b.text))
        .map((b) => b.text)
        .join(' '),
      party.address[0],
      "the party's whole address"
    );
    const headerBottom = Math.min(
      ...[...companyLines, ...partyLines].map((b) => b.y)
    );
    const tableTop = Math.max(
      ...page1
        .filter((b) => b.text === STATEMENT_LABELS.vi.date)
        .map((b) => b.y)
    );
    t.ok(tableTop < headerBottom, 'the table starts below the taller block');
  });

  test('VN: decomposed names print composed; the table starts under the taller block', async (t) => {
    const out = await read('print_party_statement', {
      party: 'Khách Hàng Thử PDF',
      fromDate: '2026-05-01',
      toDate: '2026-06-30',
    });
    // verifier-2 r24 note 2: NFD in, NFC drawn.
    const composed = 'Công ty Xây dựng Thử';
    const r = await renderStatement({
      ...out.statement,
      party: { ...out.statement.party, name: composed.normalize('NFD') },
    });
    t.ok(r.texts.includes(composed), 'drawn composed');
    t.notOk(
      r.texts.some((x) => x.includes(composed.normalize('NFD'))),
      'never decomposed'
    );
    // verifier-2 r24 note 1: blocks of different heights (the party's two
    // address lines and its tax ID make it taller); the table starts under
    // the taller one, the tax ID counted.
    const tall = await renderStatement({
      ...out.statement,
      company: {
        name: 'Short Test Co',
        address: ['1 Test Street'],
        taxId: null,
      },
      party: {
        name: 'Công ty Thử Cao',
        address: ['Lô 1, Khu Thử Nghiệm', 'Xã Thử, Huyện Thử'],
        taxId: '0300000009',
      },
    });
    const page1 = tall.boxes.filter((b) => b.page === 1);
    const partyTexts = [
      'Khách hàng',
      'Công ty Thử Cao',
      'Lô 1, Khu Thử Nghiệm',
      'Xã Thử, Huyện Thử',
      'MST: 0300000009',
    ];
    const lastPartyLine = Math.min(
      ...page1.filter((b) => partyTexts.includes(b.text)).map((b) => b.y)
    );
    t.ok(
      page1.some((b) => b.text === 'MST: 0300000009'),
      "the party's tax ID is drawn (and counted)"
    );
    const lastCompanyLine = Math.min(
      ...page1
        .filter(
          (b) =>
            b.x < 320 && ['Short Test Co', '1 Test Street'].includes(b.text)
        )
        .map((b) => b.y)
    );
    t.ok(lastPartyLine < lastCompanyLine, 'the party block is the taller');
    const tableTop = Math.max(
      ...page1
        .filter((b) => b.text === STATEMENT_LABELS.vi.date)
        .map((b) => b.y)
    );
    t.ok(
      tableTop < lastPartyLine,
      'the table starts below the taller (party) block, its tax ID counted'
    );
  });

  test('VN: the closing and the ageing never fall into the bottom margin (a sweep of lengths)', async (t) => {
    // verifier-2 r22 note 1: a statement whose closing row lands in the
    // last ~60 pt must move the ageing table to the next page.
    const out = await read('print_party_statement', {
      party: 'Khách Hàng Thử PDF',
      fromDate: '2026-05-01',
      toDate: '2026-06-30',
    });
    const line = out.statement.lines[0];
    // brief 10 H3a (agent r194): not all 120 lengths. The page count only
    // grows with the length, so each length where it steps up is found by
    // halving, and the lengths around it are rendered: the closing row
    // reaches the last ~60 pt only in the few lengths before a step (an
    // ageing table and closing are under 10 rows tall), and the step itself
    // is where the move to the next page shows.
    const rendered = new Map<
      number,
      Awaited<ReturnType<typeof renderStatement>>
    >();
    const render = async (n: number) => {
      if (!rendered.has(n))
        rendered.set(
          n,
          await renderStatement({
            ...out.statement,
            lines: Array.from({ length: n }, () => line),
          })
        );
      return rendered.get(n)!;
    };
    const steps: number[] = [];
    const stepsIn = async (from: number, to: number): Promise<void> => {
      // The steps between `from` and `to` (from < to), by halving.
      const [a, b] = [(await render(from)).pages, (await render(to)).pages];
      if (a === b) return;
      if (to - from === 1) return void steps.push(to);
      const mid = Math.floor((from + to) / 2);
      await stepsIn(from, mid);
      await stepsIn(mid, to);
    };
    await stepsIn(1, 120);
    const WINDOW = 12;
    const lengths = new Set<number>([1, 120]);
    for (const at of steps)
      for (let n = at - WINDOW; n <= at + 2; n++)
        if (n >= 1 && n <= 120) lengths.add(n);
    let low = 0;
    let pagesSeen = new Set<number>();
    for (const n of [...lengths].sort((x, y) => x - y)) {
      const r = await render(n);
      pagesSeen.add(r.pages);
      low += r.boxes.filter(
        (b) => !/^Trang \d+$/.test(b.text) && b.y < 42 - 0.01
      ).length;
    }
    t.ok(steps.length >= 2, `page steps found at ${steps.join(', ')}`);
    t.equal(
      low,
      0,
      `no string but the page number below the bottom margin, for 1, 120 and ${WINDOW} lengths before each page step (${lengths.size} lengths)`
    );
    t.ok(
      pagesSeen.has(1) && pagesSeen.has(2) && pagesSeen.has(3),
      `1, 2 and 3 pages reached (${[...pagesSeen].join(', ')})`
    );
    pagesSeen = new Set();
  });

  closeTestFyo(fyo, `${__filename}-VN`);
}
