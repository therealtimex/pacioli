/**
 * Pacioli (#116 round 116-5, agent r193): a micro-enterprise's agent tools.
 *
 * 1. print_accounting_book refuses a Circular 58 book over a fiscal year
 *    still on Circular 132 (begun before 2026-07-01, Q-116-2);
 *    get_accounting_book shows it with the note; a TT58 year prints.
 * 2. get_micro_status {asOf}: the type, the regime, the group and its
 *    books, the returns its tax methods lead to (and whether Pacioli gives
 *    them), the eligibility note (Decree 80, never a refusal) and Decree
 *    141's exemption note, on last fiscal year's figures.
 * 3. create_draft_opening_from_tt132: drafts only, through
 *    create_draft_journal_entry; unmapped TT132 accounts refused, listed.
 *
 * Company A: micro on a calendar fiscal year, so 2026 is a TT132 year and
 * 2027 is on TT58; group 4 from 2026-06-01; 500 million of 2026 revenue.
 * Synthetic companies and figures (shared rule 9).
 */
import { spawnSync } from 'child_process';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import {
  handleStatutoryFormPdfRequest,
  handleViewRequest,
} from 'agent-tools/viewHttp';
import { invokeAgentTool } from 'agent-tools/invoke';
import { openingDay } from 'agent-tools/tools/trialBalanceImports';
import { renderForm } from 'agent-tools/print/formPdf';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-micro-agent116-0123456';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
delete process.env.PACIOLI_AGENT_TOOL_TOKEN;

const opened: Fyo[] = [];
let seq = 0;

async function company(organizationType = 'micro'): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'DN Siêu Nhỏ Công Cụ Mẫu (synthetic)',
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const setGroup = (fyo: Fyo, vat: string, cit: string, effectiveFrom: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        microTaxGroup: { vat, cit, effectiveFrom },
        approverId: 'Chủ DN Mẫu',
        approverKind: 'human',
        reason: `group ${vat}/${cit} from ${effectiveFrom}`,
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
  let name = rows[0].name;
  for (;;) {
    if (!(await fyo.getValue(ModelNameEnum.Account, name, 'isGroup')))
      return name;
    const kids = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { parentAccount: name },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    name = kids[0].name;
  }
}

/** A posted journal entry; lines are [code, + debit / − credit, đồng]. */
async function journal(fyo: Fyo, date: string, lines: [string, number][]) {
  const accounts = [];
  for (const [code, v] of lines)
    accounts.push({
      account: await leaf(fyo, code),
      debit: fyo.pesa(v > 0 ? v : 0),
      credit: fyo.pesa(v < 0 ? -v : 0),
    });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    userRemark: `synthetic ${date}`,
    accounts,
  });
  await je.sync();
  await je.submit();
}

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;

const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `micro-agent-${tool}-${++seq}`,
    agentId: 'micro-agent',
    reason: 'micro agent tools test',
    ...input,
  });

async function refusal(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
  } catch (e) {
    const x = e as Any;
    return {
      code: x.code,
      reason: x.details?.reason ?? null,
      question: x.details?.question ?? null,
      field: x.details?.field ?? null,
      documentDate: x.details?.documentDate ?? null,
      fields: (x.details?.fields ?? x.details?.issues ?? []).map(
        (i: Any) => i.field
      ),
      message: String(x.message),
    };
  }
  return null;
}

let A: Fyo;

test('setup: company A, micro, group 4 from 2026-06-01, 500 million of 2026 revenue', async (t) => {
  A = await company();
  const g = await setGroup(A, 'deduction', 'taxableIncome', '2027-01-01');
  t.equal(g.status, 200, `group 4 set (${String(g.payload?.error ?? '')})`);
  await journal(A, '2026-06-15', [
    ['1111', 500_000_000],
    ['5111', -500_000_000],
  ]);
  t.end();
});

test('1. print_accounting_book: no Circular 58 book for a TT132 day (no group there since tools r147c); a TT58 year prints', async (t) => {
  // tools r147c: a tax group never starts in a Circular 132 year (A's
  // group 4 is from 2027-01-01), so a Circular 58 book has no span there:
  // no TT58 book is read or printed for a TT132 day. The fix for r147c
  // (fix/micro-agent-tt58) moved the group from 2026-06-01; the meaning of
  // these pins (no Circular 58 book printed over a Circular 132 day) holds.
  const got = await refusal(
    read(A, 'get_accounting_book', {
      book: 'VN-S2d-DNSN',
      fromDate: '2026-06-01',
      toDate: '2026-06-30',
    })
  );
  const r = await refusal(
    read(A, 'print_accounting_book', {
      book: 'VN-S2d-DNSN',
      fromDate: '2026-06-01',
      toDate: '2026-06-30',
    })
  );
  t.deepEqual(
    [got?.code, got?.reason, r?.code, r?.reason],
    [
      'BUSINESS_RULE_VIOLATION',
      'BOOK_NOT_KEPT',
      'BUSINESS_RULE_VIOLATION',
      'TT132_YEAR_NOT_PRINTED',
    ],
    'a TT132 year (2026-06): no group there, so the book is not read; its print gives the TT132 reason, as the forms do (tools r150, ui r152), not BOOK_NOT_KEPT'
  );
  // tools r151 (agent r198's rule): no question id in the words.
  t.deepEqual(
    [
      /Q-\d/.test(r?.message ?? ''),
      /a question for your accountant/.test(r?.message ?? ''),
      r?.question,
    ],
    [false, true, 'Q-116-2'],
    'the book print refusal names no question id (details.question keeps Q-116-2)'
  );
  // tools r150: the print's refusal names the TT132 days the company is
  // micro on; a book the group doesn't keep (S1-DNSN, group 1's; A is group
  // 4 from 2027) is refused for the TT132 year when the period has one, and
  // only as not kept when it has none.
  const spansOf = async (book: string, fromDate: string, toDate: string) => {
    try {
      await read(A, 'print_accounting_book', { book, fromDate, toDate });
    } catch (e) {
      const d = (e as Any).details;
      return [
        d?.reason,
        (d?.spans ?? []).map((x: Any) => `${x.fromDate}..${x.toDate}`),
      ];
    }
    return 'printed';
  };
  // verifier-2 r150 S4-1: only "not kept" becomes the TT132 reason; any
  // other refusal of the read over a TT132 micro day stands as it is.
  const noParty = await refusal(
    read(A, 'print_accounting_book', {
      book: 'VN-S2d-DNSN',
      fromDate: '2026-06-01',
      toDate: '2026-06-30',
      party: 'Không Có Đối Tác (synthetic)',
    })
  );
  t.deepEqual(
    [noParty?.code, noParty?.reason],
    ['NOT_FOUND', null],
    'an unknown party over a TT132 micro month: NOT_FOUND, not the TT132 reason'
  );
  t.deepEqual(
    [
      await spansOf('VN-S2d-DNSN', '2026-06-01', '2026-06-30'),
      await spansOf('VN-S1-DNSN', '2026-11-01', '2027-01-31'),
      await spansOf('VN-S1-DNSN', '2027-01-01', '2027-01-31'),
    ],
    [
      ['TT132_YEAR_NOT_PRINTED', ['2026-06-01..2026-06-30']],
      ['TT132_YEAR_NOT_PRINTED', ['2026-11-01..2026-12-31']],
      ['BOOK_NOT_KEPT', ['2027-01-01..2027-01-31']],
    ],
    "the print: June 2026 refused for its TT132 days; S1 (not group 4's) across the year end refused for 2026's TT132 days; S1 in 2027 not kept"
  );
  const acrossGot = await read(A, 'get_accounting_book', {
    book: 'VN-S2d-DNSN',
    fromDate: '2026-12-01',
    toDate: '2027-01-31',
  });
  const across = await read(A, 'print_accounting_book', {
    book: 'VN-S2d-DNSN',
    fromDate: '2026-12-01',
    toDate: '2027-01-31',
  });
  t.deepEqual(
    [
      acrossGot.micro.spans.map((x: Any) => [x.fromDate, x.toDate, x.regime]),
      across.pages >= 1,
    ],
    [[['2027-01-01', '2027-01-31', 'TT58']], true],
    'a period across the year end: only the TT58 span from 2027-01-01 is the book; no TT132 day in it'
  );
  // tools r150 (lead): the lead keeps this print (a book records entries;
  // its TT58 days are real), on condition that it says on its face which
  // days it holds and why the others are out: the PDF and the CSV.
  const acrossCsv = String(
    (
      await read(A, 'get_accounting_book', {
        book: 'VN-S2d-DNSN',
        fromDate: '2026-12-01',
        toDate: '2027-01-31',
        format: 'csv',
      })
    ).csv
  );
  const tt132 = acrossGot.micro.tt132;
  const said = (lines: string[]) =>
    lines.filter((l) => /Circular 132|Thông tư 132/.test(l));
  t.deepEqual(
    [
      tt132?.days,
      tt132?.note?.en,
      tt132?.note?.vi,
      tt132?.note?.pl,
      said(across.model.notes ?? []),
      said(acrossCsv.split('\n')).length,
    ],
    [
      [{ fromDate: '2026-12-01', toDate: '2026-12-31' }],
      'This book starts on 2027-01-01. The days before it (2026-12-01 – 2026-12-31) are in a fiscal year still on Circular 132 (it began before 2026-07-01), so they are not in this book.',
      'Sổ này bắt đầu từ ngày 2027-01-01. Những ngày trước đó (2026-12-01 – 2026-12-31) thuộc năm tài chính vẫn áp dụng Thông tư 132 (bắt đầu trước ngày 2026-07-01), nên không có trong sổ này.',
      'Ta księga zaczyna się 2027-01-01. Dni wcześniejsze (2026-12-01 – 2026-12-31) należą do roku obrotowego wciąż objętego okólnikiem 132 (rozpoczętego przed 2026-07-01), więc nie ma ich w tej księdze.',
      [`${tt132?.note?.vi} / ${tt132?.note?.en}`],
      1,
    ],
    'across the year end: the TT132 days left out, in en/vi/pl (tools r151: its own sentence, ISO dates only); the PDF and the CSV say it (vi / en, as the banner) under the period'
  );
  t.ok(
    (across.model.notes ?? []).some((l: string) =>
      l.includes('2027-01-01 – 2027-01-31')
    ) &&
      acrossCsv.split('\n').some((l) => l.includes('2027-01-01 – 2027-01-31')),
    'and the days the group keeps it (the part-period note), on both'
  );
  const drawn = (await renderForm(across.model)).texts.join(' ');
  t.ok(
    drawn.includes('Thông tư 132') && drawn.includes('Circular 132'),
    'the PDF draws them (not only the model)'
  );
  const whole = await read(A, 'print_accounting_book', {
    book: 'VN-S2d-DNSN',
    fromDate: '2027-01-01',
    toDate: '2027-01-31',
  });
  t.deepEqual(
    whole.model.notes,
    [],
    'a period wholly kept, with no TT132 day: no lines under the period'
  );
  // The TT132 span the refusal TT132_YEAR_NOT_PRINTED guards can't arise
  // now: a group in a Circular 132 year is refused (verifier-2 r126 S3 4's
  // mixed-span case, which needed one, can't be built).
  const P = await company();
  const g26 = await setGroup(P, 'deduction', 'taxableIncome', '2026-06-01');
  t.deepEqual(
    [g26.status, g26.payload?.details?.reason],
    [422, 'TT132_YEAR'],
    'a group in a Circular 132 year (2026-06-01): refused, TT132_YEAR'
  );
  const pdf = await read(A, 'print_accounting_book', {
    book: 'VN-S2d-DNSN',
    fromDate: '2027-01-01',
    toDate: '2027-01-31',
  });
  t.ok(
    pdf.pages >= 1 && String(pdf.pdfBase64).length > 100,
    'a TT58 period (2027): printed'
  );
});

test('1c. tools r150: the print’s TT132 reason counts only the days the company is micro on', async (t) => {
  // A tt133 company with a posting this year: the change into micro waits
  // for the next fiscal year's start (E), group 4 from then. Before E it
  // isn't micro, so a book group 4 doesn't keep (S1-DNSN) over a period
  // across E is refused as not kept, not for a Circular 132 year it was
  // never micro in; group 4's S2d prints (its kept days are E's year, TT58).
  const B = await company('tt133');
  await journal(B, '2026-02-10', [
    ['1111', 1_000_000],
    ['5111', -1_000_000],
  ]);
  const type = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        organizationType: 'micro',
        approverId: 'Chủ DN Mẫu',
        approverKind: 'human',
        reason: 'into micro',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => B }
  )) as { status: number; payload: Any };
  const E: string = type.payload?.organizationTypeRequest?.effectiveFrom;
  const g = await setGroup(B, 'deduction', 'taxableIncome', E);
  const shift = (d: string, n: number) =>
    new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const period = { fromDate: shift(E, -31), toDate: shift(E, 30) };
  const s1 = await refusal(
    read(B, 'print_accounting_book', { book: 'VN-S1-DNSN', ...period })
  );
  const s2d = await read(B, 'print_accounting_book', {
    book: 'VN-S2d-DNSN',
    ...period,
  });
  t.deepEqual(
    [type.status, /^\d{4}-01-01$/.test(E ?? ''), g.status, s1?.reason],
    [200, true, 200, 'BOOK_NOT_KEPT'],
    `micro and group 4 from ${E}: S1-DNSN across it is not kept (tt133 before it, so no TT132 reason)`
  );
  t.ok(s2d.pages >= 1, 'S2d-DNSN across the change: printed (its TT58 days)');
  t.deepEqual(
    [
      (s2d.model.notes ?? []).filter((l: string) => /Circular 132/.test(l)),
      (s2d.model.notes ?? []).length,
    ],
    [[], 1],
    'it says the days its group keeps it, and nothing of Circular 132 (not micro then)'
  );
  t.end();
});

test('1b. B01/B02-DNSN: no PDF or CSV for a Circular 132 year (agent r195, Product/UX r149 S2); the read answers with the note', async (t) => {
  const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
  const june = {
    form: 'VN-B02-DNSN',
    fromDate: '2026-06-01',
    toDate: '2026-06-30',
  };
  const got = await read(A, 'get_statutory_form', june);
  t.deepEqual(
    [
      got.form.id,
      got.regime?.tt132?.map((x: Any) => x.fiscalYearStart),
      /Circular 132/.test(got.regime?.note?.en ?? ''),
    ],
    ['VN-B02-DNSN', ['2026-01-01'], true],
    'get_statutory_form (json): answers, with the TT132 year and its note'
  );
  const csv = await refusal(
    read(A, 'get_statutory_form', { ...june, format: 'csv' })
  );
  const pdf = await refusal(read(A, 'print_statutory_form', june));
  const b01 = await refusal(
    read(A, 'print_statutory_form', { form: 'VN-B01-DNSN', asOf: '2026-12-31' })
  );
  const across = await refusal(
    read(A, 'print_statutory_form', {
      form: 'VN-B02-DNSN',
      fromDate: '2026-12-01',
      toDate: '2027-01-31',
    })
  );
  t.deepEqual(
    [csv, pdf, b01, across].map((r) => [r?.code, r?.reason]),
    Array(4).fill(['BUSINESS_RULE_VIOLATION', 'TT132_YEAR_NOT_PRINTED']),
    'CSV, PDF (B02 and B01) and a period across the year end: refused'
  );
  // tools r151 (agent r198's rule): the words name no question id;
  // details.question keeps the code.
  t.deepEqual(
    [
      /Q-\d/.test(pdf?.message ?? ''),
      /a question for your accountant/.test(pdf?.message ?? ''),
      pdf?.question,
      /Q-\d/.test(csv?.message ?? ''),
    ],
    [false, true, 'Q-116-2', false],
    'the refusal names no question id (details.question keeps Q-116-2)'
  );

  // The /api routes: the PDF route and the CSV view.
  const routePdf = await handleStatutoryFormPdfRequest(
    {
      method: 'GET',
      query: { form: 'VN-B01-DNSN', asOf: '2026-12-31' },
      headers: auth,
    },
    { getFyo: () => A }
  );
  const routeCsv = (await handleViewRequest(
    {
      method: 'GET',
      route: 'statutory-form',
      query: {
        form: 'VN-B02-DNSN',
        from: '2026-06-01',
        to: '2026-06-30',
        format: 'csv',
      },
      headers: auth,
    },
    { getFyo: () => A }
  )) as { status: number; payload: Any };
  t.deepEqual(
    [
      routePdf.status >= 400,
      JSON.parse(routePdf.body.toString()).details?.reason,
      routeCsv.status >= 400,
      routeCsv.payload?.details?.reason,
    ],
    [true, 'TT132_YEAR_NOT_PRINTED', true, 'TT132_YEAR_NOT_PRINTED'],
    'GET /api/view/statutory-form.pdf and ?format=csv: refused'
  );

  // A TT58 year prints; B01's comparative column (2026-12-31, a TT132 year
  // end) doesn't stop it.
  const ok02 = await read(A, 'print_statutory_form', {
    form: 'VN-B02-DNSN',
    fromDate: '2027-01-01',
    toDate: '2027-03-31',
  });
  const ok01 = await read(A, 'print_statutory_form', {
    form: 'VN-B01-DNSN',
    asOf: '2027-03-31',
  });
  const okCsv = await read(A, 'get_statutory_form', {
    form: 'VN-B01-DNSN',
    asOf: '2027-03-31',
    format: 'csv',
  });
  t.ok(
    ok02.pages >= 1 && ok01.pages >= 1 && String(okCsv.csv).length > 50,
    'a TT58 year: B02 and B01 print, the CSV is given'
  );
  t.equal(ok01.form.id, 'VN-B01-DNSN');
});

test('2. get_micro_status: regime, group, books, returns, eligibility and exemption notes', async (t) => {
  const s27 = await read(A, 'get_micro_status', {
    asOf: '2027-02-10',
    sector: 'tradeServices',
    insuredHeadcount: 5,
  });
  t.deepEqual(
    [
      s27.organizationType,
      s27.micro,
      s27.regime,
      s27.fiscalYearStart,
      s27.group,
      s27.vat,
      s27.cit,
      s27.books,
    ],
    [
      'micro',
      true,
      'TT58',
      '2027-01-01',
      4,
      'deduction',
      'taxableIncome',
      ['VN-S2b-DNSN', 'VN-S2c-DNSN', 'VN-S2d-DNSN', 'VN-S3b-DNSN'],
    ],
    '2027-02-10: micro, TT58, group 4 and its books'
  );
  t.deepEqual(
    s27.returns.map((x: Any) => [x.tax, x.form, x.available, x.tools]),
    [
      ['VAT', '01/GTGT', true, ['get_vat_return', 'get_vat_invoice_list']],
      ['CIT', '03/TNDN', true, ['get_cit_return', 'get_cit_quarters']],
    ],
    'group 4: 01/GTGT given; 03/TNDN not yet (B02-DNSN), the quarters given'
  );
  t.deepEqual(
    [
      s27.lastFiscalYear.fromDate,
      s27.lastFiscalYear.toDate,
      s27.lastFiscalYear.posted,
      s27.lastFiscalYear.fullYear,
      s27.lastFiscalYear.fullYearBasis,
      s27.lastFiscalYear.question?.id,
      Number(s27.lastFiscalYear.revenue),
      s27.eligibility.inputs.revenue,
      Number(s27.eligibility.inputs.capital),
      s27.eligibility.inputs.capitalAsOf,
      s27.eligibility.verdict,
      s27.eligibility.status,
      s27.citExemption.atMostByFigures,
    ],
    [
      '2026-01-01',
      '2026-12-31',
      true,
      false,
      null,
      'OPERATED_ALL_YEAR',
      500_000_000,
      null,
      500_000_000,
      '2026-12-31',
      'meets',
      'preview',
      true,
    ],
    'A, set up on 2026-01-01, first posting 2026-06-15 (founded mid-year, as far as Pacioli knows): not a full year (agent r196 item 4: by the first posting, not setup); capital alone at the last quarter end; meets; the owner may still say it operated all year'
  );
  t.ok(
    /founded|operat/i.test(s27.lastFiscalYear.question?.ask?.en ?? '') &&
      /operatedAllYear/.test(s27.lastFiscalYear.question?.answerWith ?? ''),
    'the question asks whether it operated from 2026-01-01, and how to answer'
  );
  const yes = await read(A, 'get_micro_status', {
    asOf: '2027-02-10',
    sector: 'tradeServices',
    insuredHeadcount: 5,
    operatedAllYear: true,
  });
  const no = await read(A, 'get_micro_status', {
    asOf: '2027-02-10',
    sector: 'tradeServices',
    insuredHeadcount: 5,
    operatedAllYear: false,
  });
  t.deepEqual(
    [
      [
        yes.lastFiscalYear.fullYear,
        yes.lastFiscalYear.fullYearBasis,
        'question' in yes.lastFiscalYear,
        Number(yes.eligibility.inputs.revenue),
        yes.eligibility.inputs.capitalAsOf,
        yes.eligibility.verdict,
      ],
      [
        no.lastFiscalYear.fullYear,
        no.lastFiscalYear.fullYearBasis,
        no.eligibility.inputs.revenue,
        Number(no.eligibility.inputs.capital),
        no.eligibility.inputs.capitalAsOf,
      ],
    ],
    [
      [true, 'owner', false, 500_000_000, '2026-12-31', 'meets'],
      [false, null, null, 500_000_000, '2026-12-31'],
    ],
    "the owner's answer: operated all year → a full year (basis owner); not → under a year, capital at the last quarter end"
  );
  t.deepEqual(
    [
      s27.statements.due,
      s27.statements.forms,
      s27.statements.dueDays,
      s27.statements.tool,
    ],
    [true, ['VN-B01-DNSN', 'VN-B02-DNSN'], 90, 'get_statutory_form'],
    'group 4: B01/B02-DNSN within 90 days, read with get_statutory_form (S3 5)'
  );
  // The owner's answer given (agent r195), so the figures are read.
  const over = await read(A, 'get_micro_status', {
    asOf: '2027-02-10',
    sector: 'tradeServices',
    insuredHeadcount: 11,
    operatedAllYear: true,
  });
  t.equal(
    over.eligibility.verdict,
    'doesNotMeet',
    '11 insured people: does not meet, a note only (the read still answers)'
  );
  const unknown = await read(A, 'get_micro_status', {
    asOf: '2027-02-10',
    operatedAllYear: true,
  });
  t.deepEqual(
    [unknown.eligibility.verdict, unknown.eligibility.reasons],
    ['unknown', ['missing: sector', 'missing: insuredHeadcount']],
    'no sector or headcount: unknown, the missing inputs named'
  );
  const may = await read(A, 'get_micro_status', {
    asOf: '2026-05-10',
    sector: 'tradeServices',
    insuredHeadcount: 5,
  });
  t.deepEqual(
    [may.regime, may.group, !!may.missing, may.returns, may.books],
    ['TT132', null, false, [], []],
    "2026-05-10: a TT132 year, no group yet, no returns; nothing asked for, since A's group 4 is already set from 2027-01-01, the first day one may apply (tools r147b)"
  );
  // agent r196 item 1: before the first day a group may apply, say when
  // it can (earliestFrom) and the group set from then (next), or what's
  // missing (tools r147b's microBooksOn).
  t.deepEqual(
    [may.earliestFrom, may.next?.group, may.next?.effectiveFrom],
    ['2027-01-01', 4, '2027-01-01'],
    '2026-05-10: groups may apply from 2027-01-01; group 4 is set from then'
  );
  const none = await company();
  const n0 = await read(none, 'get_micro_status', { asOf: '2026-05-10' });
  t.deepEqual(
    [
      n0.group,
      n0.earliestFrom,
      n0.next,
      !!n0.missing,
      /2027-01-01|01\/01\/2027/.test(JSON.stringify(n0.missing ?? '')),
    ],
    [null, '2027-01-01', null, true, true],
    'no group set: from when one may apply (2027-01-01), and the missing words say so'
  );
  t.deepEqual(
    [
      may.eligibility.inputs.capitalAsOf,
      may.eligibility.inputs.capital,
      may.eligibility.verdict,
    ],
    ['2026-03-31', null, 'unknown'],
    'books not started by the last quarter end (2026-03-31): no capital, unknown (tools-dev S3 b)'
  );
  const g1 = await setGroup(
    A,
    'revenuePercent',
    'revenuePercent',
    '2027-03-01'
  );
  t.equal(g1.status, 200, 'group 1 from 2027-03-01');
  const s1 = await read(A, 'get_micro_status', { asOf: '2027-03-05' });
  t.deepEqual(
    [s1.group, s1.returns.map((x: Any) => [x.tax, x.form, x.available])],
    [
      1,
      [
        ['VAT', null, false],
        ['CIT', null, false],
      ],
    ],
    'group 1: no return in Pacioli for a % of revenue method, and no form named'
  );
  t.deepEqual(
    [s1.statements.due, s1.statements.forms, may.statements.due],
    [false, [], null],
    'group 1: no statements to submit; no group: not said'
  );
  const other = await company('tt133');
  const o = await read(other, 'get_micro_status', {});
  t.deepEqual(
    [o.micro, 'regime' in o, 'returns' in o, typeof o.eligibility.verdict],
    [false, false, false, 'string'],
    'a tt133 company: not micro, no regime or returns; the eligibility note still given'
  );

  // A full year: the books start on 2026-01-01.
  const C = await company();
  await journal(C, '2026-01-01', [
    ['1111', 2_000_000_000],
    ['4111', -2_000_000_000],
  ]);
  const ask = {
    asOf: '2027-02-10',
    sector: 'tradeServices',
    insuredHeadcount: 5,
  };
  const c0 = await read(C, 'get_micro_status', ask);
  t.deepEqual(
    [
      c0.lastFiscalYear.fullYear,
      c0.eligibility.inputs.revenue,
      Number(c0.eligibility.inputs.capital),
      c0.eligibility.inputs.capitalAsOf,
      c0.eligibility.verdict,
      c0.eligibility.reasons.some((r: string) => /no revenue given/.test(r)),
    ],
    [true, null, 2_000_000_000, '2026-12-31', 'meets', true],
    'C, a full year with no 511 revenue: capital alone (tools-dev S3 a), 2 billion ≤ 3: meets'
  );
  await journal(C, '2026-03-01', [
    ['1111', 20_000_000_000],
    ['5111', -20_000_000_000],
  ]);
  const c1 = await read(C, 'get_micro_status', ask);
  t.deepEqual(
    [
      Number(c1.eligibility.inputs.revenue),
      Number(c1.eligibility.inputs.capital),
      c1.eligibility.verdict,
      c1.citExemption.atMostByFigures,
    ],
    [20_000_000_000, 22_000_000_000, 'doesNotMeet', false],
    'C with 20 billion of 511: revenue over 10 billion, capital over 3: does not meet; over 1 billion'
  );
  // Under a year: asked in 2026, set up on 2026-01-01, so 2025 isn't a year
  // it kept; capital at the last quarter end.
  const cUnder = await read(C, 'get_micro_status', {
    ...ask,
    asOf: '2026-11-15',
  });
  t.deepEqual(
    [
      cUnder.lastFiscalYear.fullYear,
      cUnder.lastFiscalYear.fullYearBasis,
      cUnder.eligibility.inputs.revenue,
      Number(cUnder.eligibility.inputs.capital),
      cUnder.eligibility.inputs.capitalAsOf,
    ],
    [false, null, null, 22_000_000_000, '2026-09-30'],
    'C asked on 2026-11-15: under a year, no revenue, capital at 2026-09-30'
  );

  // verifier-2 S3 3: Decree 141's base takes 515 and 711 too. E: 980
  // million of 511 (under 1 billion alone) and 50 million of 711.
  const E = await company();
  await journal(E, '2026-01-05', [
    ['1111', 1_030_000_000],
    ['5111', -980_000_000],
    ['711', -50_000_000],
  ]);
  const e = await read(E, 'get_micro_status', { asOf: '2027-02-10' });
  t.deepEqual(
    [
      Number(e.lastFiscalYear.revenue),
      Number(e.lastFiscalYear.totalRevenue),
      e.citExemption.atMostByFigures,
    ],
    [980_000_000, 1_030_000_000, false],
    'E: 511 alone is under 1 billion, with 711 over: not at most 1 billion'
  );
});

test('3. create_draft_opening_from_tt132: a draft through create_draft_journal_entry; refusals', async (t) => {
  // B: micro, nothing posted, so the opening starts the books.
  const B = await company();
  const draft = await write(B, 'create_draft_opening_from_tt132', {
    date: '2027-01-01',
    balances: [
      { tt132: '1111', amount: '100000000' },
      { tt132: '1521', amount: '30000000', tt133: '152' },
      { tt132: '1521', amount: '20000000', tt133: '153' },
      { tt132: '4111', amount: '150000000' },
    ],
  });
  t.deepEqual(
    [
      draft.entryType,
      draft.tt132.status,
      draft.tt132.question,
      draft.tt132.lines.map((l: Any) => [l.tt132, l.tt133, l.side, l.book]),
    ],
    [
      'Opening Entry',
      'preview',
      'Q-116-7',
      [
        ['1111', '1111', 'debit', 'VN-S2d-DNSN'],
        ['1521', '152', 'debit', 'VN-S2c-DNSN'],
        ['1521', '153', 'debit', 'VN-S2c-DNSN'],
        ['4111', '4111', 'credit', 'VN-S4d-DNSN'],
      ],
    ],
    'an Opening Entry draft, each line mapped, with the TT58 book it opens'
  );
  t.deepEqual(
    draft.tt132.lines.map((l: Any) =>
      l.alsoNeeds === null ? null : /stock ledger/.test(l.alsoNeeds)
    ),
    [null, true, true, null],
    'the 1521 lines say S2c also needs the opening stock (core-dev-2)'
  );
  // agent r194 (verifier-2 r126 S3 1): a second opening, the same day or
  // later, while this draft is live: two approved would double every
  // balance. The same call again (its idempotency key) is still the draft.
  const second = await refusal(
    write(B, 'create_draft_opening_from_tt132', {
      date: '2027-01-01',
      balances: [
        { tt132: '1111', amount: '5000' },
        { tt132: '4111', amount: '5000' },
      ],
    })
  );
  const laterDay = await refusal(
    write(B, 'create_draft_opening_from_tt132', {
      date: '2027-01-05',
      balances: [
        { tt132: '1111', amount: '5000' },
        { tt132: '4111', amount: '5000' },
      ],
    })
  );
  t.deepEqual(
    [second?.code, second?.reason, laterDay?.code, laterDay?.reason],
    ['CONFLICT', 'OPENING_EXISTS', 'CONFLICT', 'OPENING_EXISTS'],
    'a second opening the same day or later: refused, OPENING_EXISTS'
  );
  const same = {
    idempotencyKey: 'micro-agent-replay-1',
    agentId: 'micro-agent',
    reason: 'replay',
    date: '2027-01-01',
    balances: [
      { tt132: '1111', amount: '7000' },
      { tt132: '4111', amount: '7000' },
    ],
  };
  const C2 = await company();
  const first = await read(C2, 'create_draft_opening_from_tt132', same);
  const replay = await read(C2, 'create_draft_opening_from_tt132', same);
  t.equal(
    replay.name,
    first.name,
    'the same call again: the same draft, not refused'
  );
  // verifier-2 r127 S4 1 (agent r195): an interrupted attempt, the draft
  // attached, then run again: the tool runs with its own draft as the
  // reference, and that draft doesn't refuse it.
  await C2.db.update('AgentToolCall', {
    name: 'micro-agent-replay-1',
    status: 'pending',
    bootId: 'an-earlier-boot',
    response: null,
  });
  const resumed = await read(C2, 'create_draft_opening_from_tt132', same);
  t.equal(
    resumed.name,
    first.name,
    'an interrupted call run again: its own draft, not refused'
  );
  // verifier-2 r127 S3-1 (agent r195): an opening dated BEFORE a live one
  // is refused too, and the refusal names it with its date.
  const C3 = await company();
  const jan5 = await write(C3, 'create_draft_opening_from_tt132', {
    date: '2027-01-05',
    balances: [
      { tt132: '1111', amount: '9000' },
      { tt132: '4111', amount: '9000' },
    ],
  });
  const earlier = await refusal(
    write(C3, 'create_draft_opening_from_tt132', {
      date: '2027-01-01',
      balances: [
        { tt132: '1111', amount: '9000' },
        { tt132: '4111', amount: '9000' },
      ],
    })
  );
  t.deepEqual(
    [
      earlier?.code,
      earlier?.reason,
      earlier?.message.includes(jan5.name),
      /2027-01-05/.test(earlier?.message ?? ''),
    ],
    ['CONFLICT', 'OPENING_EXISTS', true, true],
    'an opening before a live one (2027-01-05): refused, naming it and its date'
  );
  // agent r196 item 3 (verifier agent-verify r142 S3 N8): the day is the
  // calendar day, east of UTC too. documentDate exactly; and a Date at
  // local midnight (as a loaded document holds it), which toISOString would
  // give as the day before in Ho Chi Minh City.
  t.equal(
    earlier?.documentDate,
    '2027-01-05',
    'documentDate: the calendar day'
  );
  t.deepEqual(
    [openingDay(new Date(2027, 0, 5)), openingDay('2027-01-05')],
    ['2027-01-05', '2027-01-05'],
    `a local-midnight Date and a day string: the same day (TZ ${String(
      process.env.TZ
    )})`
  );
  const started = await refusal(
    write(A, 'create_draft_opening_from_tt132', {
      date: '2027-01-01',
      balances: [
        { tt132: '1111', amount: '1000' },
        { tt132: '4111', amount: '1000' },
      ],
    })
  );
  t.deepEqual(
    [started?.code, started?.reason],
    ['BUSINESS_RULE_VIOLATION', 'BOOKS_ALREADY_STARTED'],
    'A, books started 2026-06-15: refused, it would add the balances twice (core-dev-2)'
  );
  const rows = await B.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: { referenceName: draft.name },
  });
  t.equal(
    rows.length,
    0,
    'drafted only: nothing posted (the approval gate is untouched)'
  );
  const je = await B.doc.getDoc(ModelNameEnum.JournalEntry, draft.name);
  t.equal(je.submitted, false, 'the journal entry is a draft');
  // agent r198 (Product/UX r152 S4): the remark the owner reads names no
  // internal question id; plain words.
  t.deepEqual(
    [je.userRemark, /Q-\d/.test(String(je.userRemark))],
    [
      // Task lr1: a Vietnamese company's remark is in vi.
      'Số dư đầu kỳ từ sổ theo Thông tư 132 (Thông tư 58, Điều 11 khoản 1). Bản xem trước: hãy hỏi kế toán của bạn nên ghi các số dư này vào tài khoản nào.',
      false,
    ],
    'the remark: plain words, no question id'
  );

  const unmapped = await refusal(
    write(B, 'create_draft_opening_from_tt132', {
      date: '2027-01-01',
      balances: [
        { tt132: '1111', amount: '1000' },
        { tt132: '1388', amount: '1000' },
        { tt132: '9999', amount: '1000' },
      ],
    })
  );
  t.ok(
    unmapped?.code === 'VALIDATION_ERROR' &&
      /1388, 9999/.test(unmapped.message),
    'unmapped TT132 accounts: refused, all listed'
  );
  const wrong = await refusal(
    write(B, 'create_draft_opening_from_tt132', {
      date: '2027-01-01',
      balances: [
        { tt132: '1111', amount: '1000', tt133: '153' },
        { tt132: '4111', amount: '1000' },
      ],
    })
  );
  t.ok(
    wrong?.code === 'VALIDATION_ERROR' &&
      /not in the map for TT132 1111/.test(wrong.message),
    'a tt133 not among the candidates: refused'
  );
  const unbalanced = await refusal(
    write(await company(), 'create_draft_opening_from_tt132', {
      date: '2027-01-01',
      balances: [{ tt132: '1111', amount: '1000' }],
    })
  );
  t.equal(
    unbalanced?.code,
    'VALIDATION_ERROR',
    'debits ≠ credits: refused by create_draft_journal_entry'
  );
  const tt132year = await refusal(
    write(B, 'create_draft_opening_from_tt132', {
      date: '2026-12-31',
      balances: [{ tt132: '1111', amount: '1000' }],
    })
  );
  t.deepEqual(
    [tt132year?.code, tt132year?.reason],
    ['BUSINESS_RULE_VIOLATION', 'TT132_YEAR'],
    'a date in a TT132 year: refused'
  );
  t.deepEqual(
    [
      /Q-\d/.test(tt132year?.message ?? ''),
      /a question for your accountant/.test(tt132year?.message ?? ''),
    ],
    [false, true],
    'agent r198: its message names no question id (details.question keeps the code)'
  );
  const other = await company('tt133');
  const notMicro = await refusal(
    write(other, 'create_draft_opening_from_tt132', {
      date: '2027-01-01',
      balances: [{ tt132: '1111', amount: '1000' }],
    })
  );
  t.equal(notMicro?.reason, 'NOT_MICRO', 'a tt133 company: NOT_MICRO');
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});

// agent r200 item 5 (verifier agent-verify r142 S3-2, N8): the opening's day
// under a pinned clock east of UTC at 00:30 local, in a child process with
// tests/clock.cjs (as testClock does), so this spec pins it in every run.
// At 2027-01-05T00:30+07:00 the instant is still 2027-01-04 in UTC: the
// day the refusal names (openingDay) is the local 2027-01-05.
test('N8: under a clock pinned at 00:30 in Ho Chi Minh City, openingDay is the local day', (t) => {
  const root = path.resolve(__dirname, '..', '..');
  const clean = { ...process.env };
  for (const k of [
    'PACIOLI_TEST_NOW',
    'PACIOLI_TEST_CLOCK_OFFSET',
    'NODE_OPTIONS',
  ])
    delete clean[k];
  const code = `
const { openingDay } = require('agent-tools/tools/trialBalanceImports');
const now = new Date();
const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
process.stdout.write(JSON.stringify({
  utc: now.toISOString().slice(0, 10),
  now: openingDay(now),
  midnight: openingDay(midnight),
}));`;
  const run = spawnSync(
    process.execPath,
    [
      '--require',
      path.join(root, 'tests', 'clock.cjs'),
      '--require',
      'ts-node/register',
      '--require',
      'tsconfig-paths/register',
      '-e',
      code,
    ],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...clean,
        TZ: 'Asia/Ho_Chi_Minh',
        PACIOLI_TEST_NOW: '2027-01-05T00:30:00+07:00',
        TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs"}',
        TS_NODE_TRANSPILE_ONLY: 'true',
      },
    }
  );
  let out: Record<string, string> | null = null;
  try {
    out = JSON.parse(run.stdout) as Record<string, string>;
  } catch {
    out = null;
  }
  t.deepEqual(
    out,
    { utc: '2027-01-04', now: '2027-01-05', midnight: '2027-01-05' },
    `at 00:30 local the UTC day is the 4th; openingDay gives the 5th (${String(
      run.stderr
    ).slice(0, 300)})`
  );
  t.end();
});
