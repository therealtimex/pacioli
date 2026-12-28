/**
 * Issue 403 (Vietnam): VAT on imports on the pages: what the VAT return's
 * sheet says of it, in each language and without account numbers for an owner
 * who sees none, and a bill whose tax template puts it on what the supplier is
 * owed. Synthetic (shared rule 9).
 */
import path from 'path';
import test from 'tape';
import { onSupplierWords } from 'models/baseModels/Tax/importVat';
import {
  VAT_RETURN_FILED_HIGHER,
  VAT_RETURN_FILED_LATER,
  VAT_RETURN_IMPORTS,
} from '../gallery/sample/vatReturn';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  vatSideOwnerWords,
  vatSideRefusalWords,
  vatSideSentence,
} from '../src/lib/vatSide';
import { mountPage, textOf } from './sfc';

const SHEET = path.resolve(__dirname, '../src/components/VatReturnSheet.vue');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const T = (lang: Lang) => (k: string, p?: Record<string, string | number>) =>
  translate(lang, k, p);
const flat = (s: string) =>
  s
    .replace(/\u2060/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ');

/** Each paragraph of the notices last shown. */
let lines: string[] = [];
async function sheet(
  lang: Lang,
  organizationType: string,
  ret = VAT_RETURN_IMPORTS
) {
  const ses = await import('../src/lib/session');
  const was = { ...ses.session };
  Object.assign(ses.session, {
    lang,
    role: 'approver',
    company: {
      id: 'sample',
      name: 'Sample (sample)',
      currency: 'VND',
      country: 'Vietnam',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
    companyView: { country: 'Vietnam', organizationType },
  });
  const p = await mountPage(SHEET, { props: { ret } });
  const text = flat(textOf(p.one('vat-return-issues')));
  lines = p.byTest('vat-return-issue-line').map((n) => flat(textOf(n)));
  p.unmount();
  Object.assign(ses.session, was);
  return text;
}

test('403: the return’s sheet says it in the reader’s language', async (t) => {
  for (const [lang, words] of [
    [
      'en',
      [
        '3,000,000 of VAT paid at customs (33312) is in the books and not on this return',
        'have your accountant add it to [24] and [24a], what of it can be deducted to [25]',
        '[22] has VAT paid at customs',
        'Give your agent [43] of the return you filed for the period before, also when it is 0',
        'PINV-1031 has 30,000,000 of VAT on imports (33312) in what you owe the supplier',
        'debit 1331, credit 33312',
      ],
    ],
    ['vi', ['thuế GTGT đã nộp ở khâu nhập khẩu (33312)', 'Nợ 1331, Có 33312']],
    ['pl', ['VAT zapłaconego przy imporcie (33312)', 'Wn 1331, Ma 33312']],
  ] as [Lang, string[]][]) {
    const text = await sheet(lang, 'tt133');
    for (const w of words) t.ok(text.includes(w), `${lang}: ${w}`);
    t.notOk(/\{\w+\}/.test(text), `${lang}: every amount is filled in`);
    for (const link of ['JV-1031', 'JV-1019', 'PINV-1031'])
      t.ok(text.includes(link), `${lang}: ${link} is linked`);
  }
  const owner = await sheet('en', 'micro');
  t.ok(owner.includes('3,000,000 of VAT paid at customs is in the books'));
  t.notOk(/\b(133\d?|33312)\b/.test(owner), 'an owner’s: no account numbers');
  t.end();
});

test('403: what no filed return has, each month and reason by itself', async (t) => {
  for (const lang of LANGS) {
    const text = await sheet(lang, 'tt133', VAT_RETURN_FILED_LATER);
    t.notOk(/\{\w+\}/.test(text), `${lang}: every amount is filled in`);
    t.deepEqual(
      lines.map((x) => /PINV-1007|PINV-1012|\D4[,.\s]000|^4|33/.exec(x)?.[0]),
      ['PINV-1007', '4', '33', 'PINV-1012'],
      `${lang}: four paragraphs`
    );
  }
  for (const lang of LANGS) {
    const text = await sheet(lang, 'tt133', VAT_RETURN_FILED_HIGHER);
    t.notOk(/\{\w+\}/.test(text), `${lang}: every amount is filled in`);
    t.equal(lines.length, 2, `${lang}: the question, then the notice`);
    t.ok(/PINV-1007/.test(lines[0]) && /\D4[,.\s]000[,.\s]000/.test(lines[1]));
  }
  await sheet('en', 'tt133', VAT_RETURN_FILED_LATER);
  t.ok(
    /^4,000,000 .* deducted twice: .* The credit on that return/.test(lines[1]),
    'what to do stands beside its reason'
  );
  t.ok(/5,000,000 of it is VAT withheld .* the voucher/.test(lines[2]));
  await sheet('en', 'tt133');
  t.equal(lines.length, 3, 'one for each other notice, as before');
  t.end();
});

test('403: what the approver reads of such a bill', (t) => {
  for (const effect of ['adds', 'off'] as const) {
    const mark = {
      kind: 'importVat' as const,
      line: 2,
      tax: 'Old',
      takes: null,
      fits: [],
      effect,
    };
    const words = vatSideSentence(mark, 'PurchaseInvoice', T('en'));
    t.equal(
      words.replace(/’/g, "'"),
      `Line 2's tax, Old, ${onSupplierWords(effect)}`,
      `${effect}: as the core says it`
    );
    for (const lang of LANGS) {
      const tt = T(lang);
      const all = vatSideOwnerWords(mark, 'PurchaseInvoice', 'pending', tt);
      t.ok(/1331.*33312/.test(all), `${lang}: with the entry`);
      t.notOk(/\{|vatSide\./.test(all), `${lang}: whole`);
      const approved = vatSideOwnerWords(
        mark,
        'PurchaseInvoice',
        'approved',
        tt
      );
      t.notEqual(approved, all, `${lang}: another way out once approved`);
      const cost = vatSideOwnerWords(
        { ...mark, noDeduction: true },
        'PurchaseInvoice',
        'pending',
        tt
      );
      t.notOk(cost.includes('1331'), `${lang}: not 1331 without a deduction`);
      const refused = new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'server', {
        reason: 'IMPORT_VAT_ON_SUPPLIER',
        schemaName: 'PurchaseInvoice',
        ...mark,
      });
      t.equal(
        vatSideRefusalWords(refused, tt),
        all,
        `${lang}: and when approving is refused`
      );
    }
  }
  t.end();
});
