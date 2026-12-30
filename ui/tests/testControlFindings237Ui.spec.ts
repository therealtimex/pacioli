/**
 * Issue 237 round 1: open control findings on the approval pages.
 *
 * - controlFindingLine: one sentence per finding, naming the other
 *   documents: an exact bill (by what matched), a likely bill, a payment.
 * - The note (ControlFindingsNote.vue) is an attention notice: its title,
 *   a line per finding, and that it is a warning only.
 * - The approval page shows it beside the document, the batch page beside
 *   each item, with the batch's count above; only when there is one.
 * - Its words exist in en, vi and pl, with the same placeholders.
 *
 * Synthetic values only (rule 9).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  controlFindingLine,
  controlFindingParts,
  isShownType,
  shownFindings,
  shownUnavailable,
} from '../src/lib/controlFindings';
import { translate, translateCount } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import type { ControlFinding } from '../src/lib/view';
import { loadSfc } from './sfc';

const reason = { en: '', vi: '' };
const exact: ControlFinding = {
  rule: 'DUPLICATE_BILL',
  strength: 'exact',
  fingerprint: 'f1',
  others: ['PINV-1001'],
  matchedBy: ['billNumber'],
  reason,
};
const likely: ControlFinding = {
  rule: 'DUPLICATE_BILL',
  strength: 'likely',
  fingerprint: 'f2',
  others: ['PINV-1007', 'PINV-1009'],
  reason,
};
const payment: ControlFinding = {
  rule: 'DUPLICATE_PAYMENT',
  fingerprint: 'f3',
  others: ['PAY-1001'],
  reason,
};
const words =
  (lang: Lang) => (key: string, params?: Record<string, string | number>) =>
    translate(lang, key, params);

test('465: bills that can be parts of one VAT invoice', (t) => {
  const maybeParts = {
    rest: 'PINV-1002',
    together: '1100000',
    currency: 'VND',
    both: [] as string[],
  };
  const of = { ...exact, matchedBy: ['einvoice'], maybeParts };
  t.match(
    controlFindingLine(of, words('en')),
    /^The same VAT invoice is on PINV-1001\. That is right if they are parts of it: together they come to .*1,100,000/
  );
  const same = { ...of, maybeParts: { ...maybeParts, both: ['Ghế Mẫu'] } };
  t.match(
    controlFindingLine(same, words('en')),
    /They have Ghế Mẫu in common, .*VAT included.*PINV-1002 has too much: have your agent correct it\.$/
  );
  for (const lang of ['vi', 'pl'] as Lang[])
    for (const f of [of, same])
      t.notOk(/\{|controlFindings/.test(controlFindingLine(f, words(lang))));
  t.match(
    controlFindingLine(
      { ...of, maybeParts: { ...maybeParts, together: null } },
      words('en')
    ),
    /It looks like the same bill/,
    'two currencies: no sum to compare'
  );
  t.end();
});

test('one sentence per finding, naming the others', (t) => {
  const en = words('en');
  t.equal(
    controlFindingLine(exact, en),
    'It looks like the same bill as PINV-1001: the same supplier’s bill number.',
    'exact, by the bill number'
  );
  t.equal(
    controlFindingLine({ ...exact, matchedBy: ['einvoice', 'peppol'] }, en),
    'It looks like the same bill as PINV-1001: the same e-invoice (the seller’s tax code, series and number) and the same Peppol document.',
    'exact by two keys: both said'
  );
  t.equal(
    controlFindingLine(likely, en),
    'It may be the same bill as PINV-1007, PINV-1009: the same supplier and total, dated no more than a week apart.',
    'likely, two others'
  );
  t.equal(
    controlFindingLine(payment, en),
    'It may be the same payment as PAY-1001: the same supplier and amount, paid no more than 3 days apart, with money left on account.',
    'a payment'
  );
  t.equal(
    controlFindingLine({ ...exact, matchedBy: ['einvoice'] }, words('vi')),
    'Có vẻ là cùng một hóa đơn với PINV-1001: cùng hóa đơn điện tử (mã số thuế người bán, ký hiệu và số hóa đơn).',
    'in Vietnamese'
  );
  t.equal(
    controlFindingLine(payment, words('pl')),
    'Może to być ta sama płatność co PAY-1001: ten sam dostawca i ta sama kwota, zapłacone najwyżej 3 dni od siebie, a część pieniędzy nie jest przypisana do faktury.',
    'in Polish'
  );
  t.equal(
    controlFindingLine(
      { ...exact, suppliers: ['Oak Flour Co', 'Oak Flour Company'] },
      en
    ),
    'It looks like the same bill as PINV-1001: the same supplier’s bill number. They are under different supplier records with the same tax ID (Oak Flour Co, Oak Flour Company): the supplier may have been entered twice.',
    'two supplier records: said'
  );
  t.end();
});

test('the note: attention, its title, a line per finding, a warning only', async (t) => {
  const Note = loadSfc(
    path.resolve(__dirname, '../src/components/ControlFindingsNote.vue')
  ) as DefineComponent;
  const render = async (props: Record<string, unknown>) => {
    const { createMemoryHistory, createRouter } = await import('vue-router');
    const { APP_ROUTES } = await import('../gallery/routes');
    const router = createRouter({
      history: createMemoryHistory(),
      routes: APP_ROUTES.map(([p, name]) => ({
        path: p,
        name,
        component: { template: '<i />' },
      })),
    });
    const app = createSSRApp({ render: () => h(Note, props) });
    app.use(router);
    return renderToString(app);
  };
  const out = await render({ findings: [exact, payment] });
  const text = out.replace(/<[^>]+>/g, '');
  t.ok(/data-level="attention"/.test(out), 'an attention notice');
  t.ok(out.includes('This may be a duplicate'), 'its title');
  t.equal(
    (out.match(/data-test="control-finding"/g) ?? []).length,
    2,
    'a line per finding'
  );
  t.ok(
    text.includes('It looks like the same bill as PINV-1001:') &&
      text.includes('It may be the same payment as PAY-1001:'),
    'each sentence'
  );
  t.ok(
    out.includes('A warning only: it changes nothing you approve.'),
    'it says it is a warning only'
  );
  t.ok(
    out.includes('href="/doc/PurchaseInvoice/PINV-1001"') &&
      out.includes('href="/doc/Payment/PAY-1001"'),
    'S3-1: each other document is a link to its page'
  );
  const inBatch = await render({ findings: [exact], inBatch: true });
  t.ok(
    inBatch.includes('Reject sends the whole batch back') &&
      !inBatch.includes('reject the draft'),
    'S3-3: in a batch it says Reject sends the whole batch back'
  );
  // 237 r1 S4-2 (the lead): the check could not run.
  const off = await render({
    unavailable: 'control findings unavailable: TEST_FAULT',
  });
  t.ok(
    /data-test="control-findings-unavailable"/.test(off) &&
      /data-level="note"/.test(off) &&
      !/data-level="attention"/.test(off),
    'unavailable, with no finding: one quiet note, no warning'
  );
  t.ok(
    off.includes(
      'This document couldn’t be checked for duplicates, so no warning here doesn’t mean all is well.'
    ) && !off.includes('TEST_FAULT'),
    'it says the checks did not run, without the code (Product/UX r2 Q3)'
  );
  t.notOk(
    off.includes('control-findings-statement'),
    'no statement link unless the page gives one'
  );
  const hand = await render({
    unavailable: 'control findings unavailable: TEST_FAULT',
    statement: { party: 'Oak Flour Co', date: '2026-03-20' },
  });
  t.ok(
    hand.includes(
      'href="/statement?party=Oak+Flour+Co&amp;from=2026-02-18&amp;to=2026-04-19"'
    ) && hand.includes('See Oak Flour Co’s statement around this date'),
    'S4-3: a link to the supplier’s statement, 30 days either side'
  );
  const both = await render({
    findings: [exact],
    unavailable: 'control findings unavailable: X',
  });
  t.ok(
    both.includes('data-test="control-findings"') &&
      !both.includes('control-findings-unavailable'),
    'findings win: the warning, not the note'
  );
  t.equal(
    (await render({})).replace(/<!--[^>]*-->/g, ''),
    '',
    'neither: nothing'
  );
  t.end();
});

test('S3-1: the sentence in pieces, punctuation kept with its link', (t) => {
  t.deepEqual(
    controlFindingParts(likely, (k, p) => translate('en', k, p)),
    [
      { text: 'It may be the same bill as ' },
      { doc: 'PINV-1007', schemaName: 'PurchaseInvoice', glued: ',' },
      { text: ' ' },
      { doc: 'PINV-1009', schemaName: 'PurchaseInvoice', glued: ':' },
      {
        text: ' the same supplier and total, dated no more than a week apart.',
      },
    ],
    'two links, each with its comma or colon'
  );
  t.end();
});

test('the pages show it only when there is one; the batch counts them', (t) => {
  const page = (f: string) =>
    fs.readFileSync(path.resolve(__dirname, '../src/pages', f), 'utf8');
  const single = page('ApprovalDetail.vue');
  t.ok(
    /<ControlFindingsNote\s+v-if="\s*\(approval\.controlFindings \?\? \[\]\)\.length \|\|\s+\(approval\.controlFindingsDismissed \?\? \[\]\)\.length \|\|\s+unavailableHere\s*"\s+:findings="shownFindings\(approval\.controlFindings\)"\s+:others="otherFindings\(approval\.controlFindings\)"\s+:dismissed="approval\.controlFindingsDismissed \?\? \[\]"\s+:findings-link="findingsLink"\s+:unavailable="unavailableHere"\s+:statement="statementLink"/.test(
      single
    ) &&
      /const unavailableHere = computed\(\(\) =>\s+shownUnavailable\(\s*approval\.value\?\.schemaName,\s*approval\.value\?\.controlFindingsUnavailable\s*\)/.test(
        single
      ),
    'the approval page: beside the document, when it has findings or the check could not run'
  );
  t.ok(
    /const statementLink = computed\(\(\) =>\s+unavailableHere\.value &&\s+facts\.value\?\.party &&\s+facts\.value\.date &&\s+!redirectFor\(session\.role, isNamedApprover\(\), 'party-statement'\)/.test(
      single
    ),
    'S4-3: the statement link only when the checks could not run and this sign-in may open it'
  );
  const batch = page('BatchDetail.vue');
  t.ok(
    /<ControlFindingsNote\s+v-if="\s*\(item\.controlFindings \?\? \[\]\)\.length \|\|\s+\(item\.controlFindingsDismissed \?\? \[\]\)\.length \|\|\s+shownUnavailable\(\s*item\.schemaName,\s*item\.controlFindingsUnavailable\s*\)\s*"\s+:findings="shownFindings\(item\.controlFindings\)"\s+:others="otherFindings\(item\.controlFindings\)"\s+:dismissed="item\.controlFindingsDismissed \?\? \[\]"\s+:findings-link="\s*findingsLinkFor\(item\.date, session\.lang, mayOpenFindings\)\s*"\s+:unavailable="\s*allUnchecked\s+\? undefined\s+: shownUnavailable\(\s*item\.schemaName,\s*item\.controlFindingsUnavailable\s*\)\s*"\s+in-batch/.test(
      batch
    ),
    'the batch page: beside each item with findings (or not checked), with the batch’s Reject words'
  );
  t.ok(
    /v-if="uncheckedItems\.length"\s+level="note"\s+data-test="batch-control-findings-unavailable"\s*>\s*<template v-if="allUnchecked">\{\{\s*t\('controlFindings\.unavailableBatchAll'\)[\s\S]{0,120}t\('controlFindings\.unavailableBatchSome'\)[\s\S]{0,120}v-for="\(name, i\) in uncheckedItems"[\s\S]{0,200}data-test="batch-control-findings-unchecked-jump"\s+@click="jumpToItem\(name\)"/.test(
      batch
    ),
    'on the batch, a quiet note: every checked document (the line alone, per-item lines hidden) or some, named as jumps (Product/UX r2 Q2, S4-2)'
  );
  t.ok(
    /v-if="duplicateItems\.length"[\s\S]{0,120}data-test="batch-control-findings"[\s\S]{0,200}t\('controlFindings\.batch', \{\s*count: duplicateItems\.length/.test(
      batch
    ),
    'and the count above, when there is one (the documents the page shows a duplicate on)'
  );
  t.ok(
    /const duplicateItems = computed\(\(\) =>\s+\(batch\.value\?\.items \?\? \[\]\)\s+\.filter\(\(i\) => shownFindings\(i\.controlFindings\)\.length\)/.test(
      batch
    ) &&
      /v-for="\(name, i\) in duplicateItems"[\s\S]{0,200}data-test="batch-control-findings-jump"\s+@click="jumpToItem\(name\)"/.test(
        batch
      ),
    'S4: each document named, a jump to its item'
  );
  t.ok(
    /v-if="duplicateItems\.length"\s+class="block text-status-warn-fg"\s+data-test="batch-control-findings-summary"[\s\S]{0,120}tn\(\s*'controlFindings\.batchSummary',\s*duplicateItems\.length/.test(
      batch
    ),
    'S3-2: the count in the summary above the decision'
  );
  t.equal(
    translate('en', 'controlFindings.batch', { count: 2 }),
    'Documents in this batch that may be duplicates (2), each marked below:',
    'the count in words'
  );
  t.deepEqual(
    [1, 2].map((n) => translateCount('en', 'controlFindings.batchSummary', n)),
    [
      '1 document may be a duplicate (see the documents below).',
      '2 documents may be duplicates (see the documents below).',
    ],
    'the summary, one and more'
  );
  t.deepEqual(
    [1, 3, 5].map((n) =>
      translateCount('pl', 'controlFindings.batchSummary', n)
    ),
    [
      '1 dokument może być duplikatem (zobacz dokumenty poniżej).',
      '3 dokumenty mogą być duplikatami (zobacz dokumenty poniżej).',
      '5 dokumentów może być duplikatami (zobacz dokumenty poniżej).',
    ],
    'and in Polish'
  );
  t.end();
});

test('verifier 237 r2 S3-3: "couldn’t be checked" names duplicates only, and only where the page reads duplicates', (t) => {
  t.deepEqual(
    [
      'PurchaseInvoice',
      'Payment',
      'JournalEntry',
      'SalesInvoice',
      undefined,
    ].map((s) => [
      s,
      isShownType(s),
      shownUnavailable(s, 'control findings unavailable: X'),
    ]),
    [
      ['PurchaseInvoice', true, 'control findings unavailable: X'],
      ['Payment', true, 'control findings unavailable: X'],
      ['JournalEntry', false, undefined],
      ['SalesInvoice', false, undefined],
      [undefined, false, undefined],
    ],
    'bills and payments only: a journal entry’s page promises no check'
  );
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const key of [
      'controlFindings.unavailable',
      'controlFindings.unavailableBatchAll',
      'controlFindings.unavailableBatchSome',
    ]) {
      const words = translate(lang, key, {});
      t.notOk(
        /unusual|price|bất thường|giá|nietypow|cen\b/i.test(words),
        `${lang} ${key}: no rule the page doesn’t show (${words})`
      );
    }
  const batch = fs.readFileSync(
    path.resolve(__dirname, '../src/pages/BatchDetail.vue'),
    'utf8'
  );
  t.ok(
    /const uncheckedItems = computed\(\(\) =>\s+\(batch\.value\?\.items \?\? \[\]\)\s+\.filter\(\(i\) =>\s*shownUnavailable\(i\.schemaName, i\.controlFindingsUnavailable\)\s*\)/.test(
      batch
    ) &&
      /const allUnchecked = computed\(\(\) => \{\s+const read = \(batch\.value\?\.items \?\? \[\]\)\.filter\(\(i\) =>\s+isShownType\(i\.schemaName\)\s+\);\s+return read\.length > 0 && uncheckedItems\.value\.length === read\.length;/.test(
        batch
      ),
    'the batch: unchecked bills and payments named; "all" when every one of them is'
  );
  t.end();
});

test('its words exist in en, vi and pl, with the same placeholders', (t) => {
  const keys = [
    'title',
    'billExact',
    'billLikely',
    'payment',
    'by.einvoice',
    'by.peppol',
    'by.billNumber',
    'andSeparator',
    'afterBatch',
    'suppliers',
    'after',
    'batch',
    'unavailable',
    'unavailableBatchAll',
    'unavailableBatchSome',
    'checkByHand',
  ].map((k) => `controlFindings.${k}`);
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const key of keys)
    for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
      const raw = translate(lang, key);
      t.notEqual(raw, key, `${lang} ${key}`);
      t.equal(
        holes(raw),
        holes(translate('en', key)),
        `${lang} ${key}: placeholders`
      );
    }
  t.end();
});

test('round 2: the pages show the duplicate rules only (the others reach the agent)', (t) => {
  const f = (rule: string) =>
    ({
      rule,
      fingerprint: rule,
      others: [],
      reason: { en: '', vi: '' },
    } as never);
  t.deepEqual(
    shownFindings([
      f('PRICE_CREEP'),
      f('DUPLICATE_BILL'),
      f('UNSUPPORTED_MANUAL_JE'),
      f('UNUSUAL_PAIR'),
      f('DUPLICATE_PAYMENT'),
    ]).map((x) => x.rule),
    ['DUPLICATE_BILL', 'DUPLICATE_PAYMENT'],
    'a price rise or a manual entry is not shown as "This may be a duplicate"'
  );
  t.deepEqual(shownFindings(undefined), [], 'none: none');
  t.end();
});
