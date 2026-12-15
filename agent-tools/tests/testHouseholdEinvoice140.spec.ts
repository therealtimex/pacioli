/**
 * Pacioli (#140, task hh6): Vietnam households VN-7, the e-invoice
 * registration date. Pure: no company.
 *
 * Decree 141/2026 Art. 1(2) (Decree 68/2026's new Art. 8(5)(c)): a
 * household under 1 billion last year that passes it this year registers
 * "trong thời gian 30 ngày kể từ ngày cuối cùng của kỳ tính thuế có doanh
 * thu lũy kế trên 01 tỷ đồng"; the period is the quarter (Decree 68 Art.
 * 10(1)). Counted from the day after the quarter's last day (Pacioli's
 * reading), calendar days.
 */
import test from 'tape';
import {
  HOUSEHOLD_EINVOICE_DUTY,
  HOUSEHOLD_EINVOICE_OTHER_TRIGGERS,
  HOUSEHOLD_GAZETTE,
  HOUSEHOLD_THRESHOLDS,
  householdEinvoiceRegistration,
  householdQuarterWords,
} from 'regional/vnHousehold';
import {
  VN_S1A_HKD,
  VN_S2A_HKD,
  VN_S2B_HKD,
  VN_S2C_HKD,
  VN_S2D_HKD,
  VN_S2E_HKD,
  VN_S3A_HKD,
} from 'regional/books/vnTT152';
import {
  HOUSEHOLD_INCOME_SOURCES,
  HOUSEHOLD_INCOME_READING,
  HOUSEHOLD_TAX_SOURCES,
} from 'regional/vnHouseholdTax';
import {
  HOUSEHOLD_RETURN_READING,
  HOUSEHOLD_RETURN_SOURCES,
} from 'regional/vnHouseholdReturns';
import {
  HOUSEHOLD_OPENING_LIST_READING,
  HOUSEHOLD_OPENING_LIST_SOURCES,
} from 'regional/vnHouseholdOpeningList';

test('the registration date: 30 days after the end of the quarter the year crossed in', (t) => {
  const cases: [string, string, string, string, string][] = [
    // crossedOn, quarter, its first day, its last day, register by
    ['2026-01-01', '2026-Q1', '2026-01-01', '2026-03-31', '2026-04-30'],
    ['2026-03-31', '2026-Q1', '2026-01-01', '2026-03-31', '2026-04-30'],
    ['2026-04-01', '2026-Q2', '2026-04-01', '2026-06-30', '2026-07-30'],
    ['2026-06-30', '2026-Q2', '2026-04-01', '2026-06-30', '2026-07-30'],
    ['2026-07-01', '2026-Q3', '2026-07-01', '2026-09-30', '2026-10-30'],
    ['2026-09-15', '2026-Q3', '2026-07-01', '2026-09-30', '2026-10-30'],
    ['2026-10-01', '2026-Q4', '2026-10-01', '2026-12-31', '2027-01-30'],
    ['2026-11-15', '2026-Q4', '2026-10-01', '2026-12-31', '2027-01-30'],
    ['2026-12-31', '2026-Q4', '2026-10-01', '2026-12-31', '2027-01-30'],
  ];
  for (const [crossed, key, from, to, by] of cases) {
    const r = householdEinvoiceRegistration(crossed);
    t.deepEqual(
      [r.period.kind, r.period.key, r.period.from, r.period.to, r.by],
      ['quarter', key, from, to, by],
      `crossed ${crossed}: ${key} (${from}..${to}), register by ${by}`
    );
  }
  // A leap year's Q1 ends on 31 March all the same; Q1 2028 → 30 April.
  t.equal(householdEinvoiceRegistration('2028-02-29').by, '2028-04-30');
  const r = householdEinvoiceRegistration('2026-08-10');
  t.ok(
    /Decree 141\/2026\/NĐ-CP Art\. 1\(2\)/.test(r.basis) &&
      /Decree 68\/2026 Art\. 10\(1\)/.test(r.basis),
    `the basis names both texts: ${r.basis}`
  );
  t.equal(r.url, HOUSEHOLD_GAZETTE.nd141, 'the signed Decree 141 is cited');
  t.end();
});

test('the quarter in words', (t) => {
  t.deepEqual(householdQuarterWords(2026, 4), {
    en: 'Q4 2026',
    vi: 'quý IV/2026',
    pl: 'IV kwartał 2026',
  });
  t.deepEqual(
    [1, 2, 3].map((q) => householdQuarterWords(2026, q).vi),
    ['quý I/2026', 'quý II/2026', 'quý III/2026']
  );
  t.end();
});

test('the duty: no "not yet read"; Decree 254 named; the signed texts cited', (t) => {
  for (const l of ['en', 'vi', 'pl'] as const) {
    t.notOk(
      /not yet read|chưa được đọc|nieprzeczytan/i.test(
        HOUSEHOLD_EINVOICE_DUTY[l]
      ),
      `${l}: the "not yet read" sentence is gone`
    );
    t.ok(
      /254\/2026/.test(HOUSEHOLD_EINVOICE_OTHER_TRIGGERS[l]) &&
        /6/.test(HOUSEHOLD_EINVOICE_OTHER_TRIGGERS[l]),
      `${l}: the other triggers cite Decree 254 Art. 6`
    );
  }
  t.ok(
    /\(d\)/.test(HOUSEHOLD_EINVOICE_OTHER_TRIGGERS.en) &&
      /\(c\)/.test(HOUSEHOLD_EINVOICE_OTHER_TRIGGERS.en),
    'both points, (c) and (d)'
  );
  t.ok(
    HOUSEHOLD_THRESHOLDS.every(
      (r) =>
        r.url.startsWith('https://congbaocdn.chinhphu.vn/') &&
        /Official Gazette/.test(r.note) &&
        !/private legal host/.test(r.note)
    ),
    'both threshold rows cite the Gazette PDF'
  );
  t.end();
});

test("Circular 152's books: the signed text in the Official Gazette, primary", (t) => {
  const books = [
    VN_S1A_HKD,
    VN_S2A_HKD,
    VN_S2B_HKD,
    VN_S2C_HKD,
    VN_S2D_HKD,
    VN_S2E_HKD,
    VN_S3A_HKD,
  ];
  for (const b of books) {
    t.deepEqual(
      [b.source.kind, b.source.url],
      ['primary', HOUSEHOLD_GAZETTE.tt152],
      `${b.id}: primary, the Gazette PDF`
    );
    t.ok(
      /Official Gazette \(Công báo No\. 51, 23\/01\/2026\)/.test(
        b.statusNote ?? ''
      ) && !/secondary|private legal host/.test(b.statusNote ?? ''),
      `${b.id}: its note says where the layout was read`
    );
  }
  // The form's S2a-HKD column B is "Ngày, tháng", as S2b to S2e.
  t.equal(
    VN_S2A_HKD.columns.find((c) => c.code === 'B')?.label.local,
    'Ngày, tháng'
  );
  t.end();
});

test('task hh6 item 2: the household lists read on the signed texts, the unfound ones said', (t) => {
  type Entry = { text: string; url: string; kind: string; note?: string };
  const lists: [string, Record<string, unknown>, string[]][] = [
    ['tax', HOUSEHOLD_TAX_SOURCES, ['vat']],
    ['income', HOUSEHOLD_INCOME_SOURCES, ['form', 'resolution']],
    ['returns', HOUSEHOLD_RETURN_SOURCES, ['tkn']],
    ['opening list', HOUSEHOLD_OPENING_LIST_SOURCES, []],
  ];
  for (const [name, list, unfound] of lists) {
    const entries = Object.entries(list).filter(
      ([, v]) => v && typeof v === 'object'
    ) as [string, Entry][];
    t.deepEqual(
      entries.filter(([, e]) => e.kind === 'secondary').map(([k]) => k),
      unfound,
      `${name}: secondary only where the signed text wasn't found`
    );
    t.ok(
      entries
        .filter(([, e]) => e.kind === 'primary')
        .every(
          ([, e]) =>
            /^https:\/\/congbaocdn\.chinhphu\.vn\/.+\.pdf$/.test(e.url) &&
            /Công báo No\. /.test(e.text)
        ),
      `${name}: every primary entry is the Gazette's PDF, with its issue`
    );
    t.equal(list.readOn, '2026-12-15', `${name}: checked on 2026-12-15`);
    t.equal(
      list.kind,
      unfound.length ? 'mixed' : 'primary',
      `${name}: the list's kind`
    );
    const nf = String(list.notFound ?? '');
    t.ok(
      unfound.length
        ? /wasn’t found on the Official Gazette .* as of 2026-12-15/.test(nf)
        : !list.notFound,
      `${name}: the not-found line (${nf.slice(0, 60)})`
    );
  }
  t.ok(
    /Law 48\/2024/.test(String(HOUSEHOLD_TAX_SOURCES.notFound)) &&
      /Circular 89\/2026.*Resolution 43\/2026/.test(
        String(HOUSEHOLD_INCOME_SOURCES.notFound)
      ) &&
      /Circular 89\/2026/.test(String(HOUSEHOLD_RETURN_SOURCES.notFound)),
    'each not-found line names its texts'
  );
  t.ok(
    /Law 09\/2026\/QH16/.test(HOUSEHOLD_TAX_SOURCES.threshold.text) &&
      /Decree 141\/2026.*1 billion/.test(HOUSEHOLD_TAX_SOURCES.amendment.text),
    'the 1 billion: Law 09/2026 and Decree 141/2026'
  );
  t.ok(
    /Circular 18\/2026.*\[16\].*one lower/.test(
      HOUSEHOLD_INCOME_SOURCES.form.note
    ),
    "02/CNKD-TNCN-QTT: TT89's numbering, and TT18's said (the lead, 12-15)"
  );
  for (const w of [
    HOUSEHOLD_RETURN_READING,
    HOUSEHOLD_OPENING_LIST_READING,
    HOUSEHOLD_INCOME_READING,
  ])
    t.ok(
      /signed texts? in the Official Gazette/.test(w.en) &&
        /chữ ký số/.test(w.vi) &&
        /podpisan/.test(w.pl),
      `the reading says signed: ${w.en.slice(0, 40)}…`
    );
  t.end();
});
