/**
 * Issue 231, the screens (Product/UX's answer, team/task/lp1/231/
 * PRODUCTUX-231.md): the Related records card's rows (lib/related.ts), the
 * card (RelatedRecords.vue), the picker (LinkPicker.vue) and the document
 * page's own-draft linking.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  batchRelatedRows,
  chipRefusal,
  drafterOf,
  linesRelate,
  ownDraft,
  readRelated,
  refusalText,
  relatedHint,
  relatedRows,
  signedLinks,
} from '../src/lib/related';
import type { RelatedRecord } from '../src/lib/related';
import { session } from '../src/lib/session';
import { samePrincipal } from '../src/lib/ownDraft';
import { mountPage, textOf, waitFor } from './sfc';
import en from '../src/locales/en';

const root = path.resolve(__dirname, '..', '..');
const components = path.join(root, 'ui/src/components');
const pages = path.join(root, 'ui/src/pages');
const tr = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);

const rec = (
  o: Partial<RelatedRecord> & Pick<RelatedRecord, 'how' | 'name'>
): RelatedRecord => ({
  schemaName: 'SalesInvoice',
  status: 'posted',
  date: '2026-06-10',
  party: 'Khách Hàng A',
  total: '5000.00',
  currency: 'VND',
  ...o,
});

/* ---- 1. the rows (lib/related.ts) ---- */

test('A, S4: money first, then context, then what points here; a cancelled record last within its relation', async (t) => {
  const rows = relatedRows(
    [
      rec({
        how: 'linkedHere',
        schemaName: 'JournalEntry',
        name: 'JV-9',
        remark: 'Hoàn nhập',
      }),
      rec({ how: 'bankLine', schemaName: 'BankStatementLine', name: 'BS-1-3' }),
      rec({ how: 'linked', name: 'SINV-2', status: 'cancelled' }),
      rec({ how: 'linked', name: 'SINV-3' }),
      rec({ how: 'corrects', schemaName: 'PurchaseInvoice', name: 'PINV-1' }),
      rec({ how: 'settles', name: 'SINV-1', line: 2, settled: '1000.00' }),
      rec({ how: 'revalues', name: 'SINV-4', line: 3 }),
      rec({ how: 'correctedBy', schemaName: 'JournalEntry', name: 'JV-8' }),
    ],
    { entryParty: 'Khách Hàng A', companyCurrency: 'VND' }
  );
  t.deepEqual(
    rows.map((r) => `${r.how} ${r.name}`),
    [
      'settles SINV-1',
      'revalues SINV-4',
      'corrects PINV-1',
      'linked SINV-3',
      'linked SINV-2',
      'bankLine BS-1-3',
      'linkedHere JV-9',
      'correctedBy JV-8',
    ],
    'settles, revalues, corrects, links (cancelled last), bank line, linked here, corrected by'
  );
});

test('S2-2: a settling row gives what it settles; any other row its total, said as a total; the party only when it differs, an entry its remark', async (t) => {
  const rows = relatedRows(
    [
      rec({ how: 'settles', name: 'SINV-1', line: 1, settled: '1000.00' }),
      rec({ how: 'linked', name: 'SINV-3', party: 'Khách Hàng B' }),
      rec({ how: 'linked', name: 'SINV-5', status: 'draft' }),
      rec({
        how: 'linked',
        schemaName: 'JournalEntry',
        name: 'JV-2',
        remark: 'Trích trước',
        party: 'X',
      }),
    ],
    { entryParty: ' Khách Hàng A', companyCurrency: 'VND' }
  );
  t.deepEqual(
    rows.map((r) => [r.name, r.amount, r.detail, r.badge]),
    [
      [
        'SINV-1',
        { kind: 'settled', value: '1000.00', currency: 'VND' },
        null,
        null,
      ],
      [
        'SINV-3',
        { kind: 'total', value: '5000.00', currency: 'VND' },
        'Khách Hàng B',
        null,
      ],
      [
        'SINV-5',
        { kind: 'total', value: '5000.00', currency: 'VND' },
        null,
        'draft',
      ],
      [
        'JV-2',
        { kind: 'total', value: '5000.00', currency: 'VND' },
        'Trích trước',
        null,
      ],
    ]
  );
});

test('S2-1, S3-4: on an approval only the signed rows are marked; links added or removed since are marked', async (t) => {
  const snapshot = {
    schemaName: 'JournalEntry',
    links: [
      { linkedType: 'SalesInvoice', linkedName: 'SINV-3' },
      { linkedType: 'Payment', linkedName: 'PAY-1' },
    ],
  };
  t.deepEqual(signedLinks(snapshot), [
    { schemaName: 'SalesInvoice', name: 'SINV-3' },
    { schemaName: 'Payment', name: 'PAY-1' },
  ]);
  t.equal(signedLinks({ schemaName: 'JournalEntry' }), null, 'none signed');
  t.deepEqual(
    signedLinks({ action: 'cancel', document: snapshot }),
    signedLinks(snapshot),
    "a cancel's snapshot wraps the document"
  );
  const rows = relatedRows(
    [
      rec({ how: 'settles', name: 'SINV-1', settled: '1.00' }),
      rec({ how: 'linked', name: 'SINV-3' }),
      rec({ how: 'linked', name: 'SINV-7' }),
      rec({ how: 'bankLine', schemaName: 'BankStatementLine', name: 'BS-1-3' }),
      rec({ how: 'corrects', schemaName: 'PurchaseInvoice', name: 'PINV-1' }),
    ],
    { approval: { signed: signedLinks(snapshot) } }
  );
  t.deepEqual(
    rows.map((r) => [r.how, r.name, r.signed, r.change]),
    [
      ['settles', 'SINV-1', true, null],
      ['corrects', 'PINV-1', false, null],
      ['linked', 'SINV-3', true, null],
      ['linked', 'SINV-7', false, 'added'],
      ['linked', 'PAY-1', true, 'removed'],
      ['bankLine', 'BS-1-3', false, null],
    ],
    'the bank line and the corrected invoice are not part of it'
  );
  t.deepEqual(
    relatedRows([rec({ how: 'linked', name: 'SINV-3' })], {
      approval: { signed: null },
    }).map((r) => [r.signed, r.change]),
    [[false, 'added']],
    'a snapshot that signed none: a live link was added since'
  );
});

test('S2-3, S3-3, D: the hint, only for a draft entry related to nothing; who links', async (t) => {
  const same = samePrincipal;
  const base = {
    schemaName: 'JournalEntry',
    draft: true,
    content: { schemaName: 'JournalEntry', accounts: [{ account: '6422' }] },
    records: [] as RelatedRecord[],
    drafter: drafterOf('human:Lan  Nguyen'),
    me: 'lan nguyen',
    same,
  };
  t.deepEqual(relatedHint(base), { kind: 'own' }, 'its drafter');
  t.deepEqual(relatedHint({ ...base, me: 'Minh' }), {
    kind: 'person',
    person: 'Lan  Nguyen',
  });
  t.deepEqual(relatedHint({ ...base, drafter: drafterOf('books-agent') }), {
    kind: 'agent',
    agent: 'books-agent',
  });
  t.deepEqual(relatedHint({ ...base, drafter: drafterOf(null) }), {
    kind: 'unknown',
  });
  t.equal(relatedHint({ ...base, draft: false }), null, 'posted: none');
  t.equal(
    relatedHint({ ...base, schemaName: 'SalesInvoice' }),
    null,
    'an invoice: none'
  );
  t.equal(
    relatedHint({ ...base, records: [rec({ how: 'linked', name: 'SINV-1' })] }),
    null,
    'linked: none'
  );
  t.equal(
    relatedHint({
      ...base,
      records: [rec({ how: 'corrects', name: 'PINV-1' })],
    }),
    null,
    'a correction names its invoice: none'
  );
  t.notEqual(
    relatedHint({
      ...base,
      records: [rec({ how: 'linkedHere', name: 'JV-1' })],
    }),
    null,
    'an incoming link alone still hints'
  );
  for (const line of [{ referenceName: 'SINV-1' }, { heldTaxOf: 'PINV-2' }]) {
    const content = {
      schemaName: 'JournalEntry',
      accounts: [{ account: '1' }, line],
    };
    t.ok(linesRelate(content), `${JSON.stringify(line)} relates it`);
    t.equal(relatedHint({ ...base, content }), null, 'no hint then');
  }
  t.ok(
    ownDraft(drafterOf('human:Lan Nguyen'), 'LAN NGUYEN', same),
    'own: any case'
  );
  t.notOk(
    ownDraft(drafterOf('books-agent'), 'books-agent', same),
    "an agent's never"
  );
  t.notOk(ownDraft(drafterOf('human:Lan'), null, same), 'nobody signed in');
});

test('S3-2: a refusal names its chip; its words', async (t) => {
  t.deepEqual(
    chipRefusal({ field: 'links[2]', linkCode: 'JOURNAL_LINK_TWICE' }),
    {
      index: 2,
      code: 'JOURNAL_LINK_TWICE',
    }
  );
  t.equal(chipRefusal({ field: 'links' }), null, 'the whole list: no chip');
  t.equal(chipRefusal(null), null);
  t.equal(
    refusalText(tr, 'JOURNAL_LINK_CORRECTS', 'x'),
    tr('linkedRecords.refused.JOURNAL_LINK_CORRECTS')
  );
  t.equal(refusalText(tr, 'SOMETHING', 'it broke'), 'Not linked: it broke');
});

test('S3-5: a batch item, compact, from what the batch stored', async (t) => {
  const rows = batchRelatedRows(
    [
      {
        invoice: { schemaName: 'SalesInvoice', name: 'SINV-1' },
        party: 'Khách Hàng B',
        amount: '300.00',
      },
    ],
    {
      schemaName: 'JournalEntry',
      links: [{ linkedType: 'Payment', linkedName: 'PAY-1' }],
    },
    'Khách Hàng A',
    'VND'
  );
  t.deepEqual(
    rows.map((r) => [r.how, r.name, r.detail, r.amount?.kind ?? null]),
    [
      ['settles', 'SINV-1', 'Khách Hàng B', 'settled'],
      ['linked', 'PAY-1', null, null],
    ]
  );
});

test('readRelated keeps only rows it understands', async (t) => {
  t.deepEqual(
    readRelated([
      { how: 'nope', schemaName: 'SalesInvoice', name: 'A' },
      { how: 'linked', schemaName: '', name: 'B' },
      null,
      {
        how: 'linked',
        schemaName: 'Payment',
        name: 'PAY-1',
        status: 'weird',
        line: 'x',
      },
    ]).map((r) => [r.name, r.status, r.line]),
    [['PAY-1', 'missing', undefined]]
  );
  t.deepEqual(readRelated('x'), []);
});

/* ---- 2. the card ---- */

test('A, S2-1: the card: relation words, the total said, a badge, links unless a viewer, the signed column on an approval', async (t) => {
  const rows = relatedRows(
    [
      rec({ how: 'settles', name: 'SINV-1', line: 2, settled: '1000.00' }),
      rec({ how: 'linked', name: 'SINV-3', status: 'cancelled' }),
      rec({ how: 'bankLine', schemaName: 'BankStatementLine', name: 'BS-1-3' }),
    ],
    {
      approval: { signed: [{ schemaName: 'SalesInvoice', name: 'SINV-3' }] },
      companyCurrency: 'VND',
    }
  );
  const card = await mountPage(path.join(components, 'RelatedRecords.vue'), {
    props: { rows, approval: true },
  });
  t.deepEqual(
    card.byTest('related-how').map((n) => textOf(n).trim()),
    [
      tr('linkedRecords.how.settlesLine', { line: 2 }),
      tr('linkedRecords.how.linked'),
      tr('linkedRecords.how.bankLine'),
    ]
  );
  const amounts = card
    .byTest('related-amount')
    .map((n) => textOf(n).replace(/\s+/g, ' ').trim());
  t.ok(
    !amounts[0].includes(tr('linkedRecords.totalWord')),
    `settled: a bare figure (${amounts[0]})`
  );
  t.ok(
    amounts[1].startsWith(tr('linkedRecords.totalWord')),
    `linked: its total, said (${amounts[1]})`
  );
  t.deepEqual(
    card.byTest('related-badge').map((n) => textOf(n).trim()),
    [tr('linkedRecords.status.cancelled')]
  );
  t.deepEqual(
    card.byTest('related-signed').map((n) => textOf(n).trim()),
    [
      tr('linkedRecords.signed'),
      tr('linkedRecords.signed'),
      tr('linkedRecords.notSigned'),
    ]
  );
  const tags = card.byTest('related-record').map((n) => n.props.href ?? null);
  t.ok(tags[0] && tags[1], 'invoices are links');
  t.equal(tags[2], null, 'a bank line has no page: text');
  card.unmount();

  const viewer = await mountPage(path.join(components, 'RelatedRecords.vue'), {
    props: { rows, reader: true },
  });
  t.deepEqual(
    viewer.byTest('related-record').map((n) => n.props.href ?? null),
    [null, null, null],
    'a viewer: plain text'
  );
  t.equal(
    viewer.byTest('related-signed').length,
    0,
    'not on an approval: no signed column'
  );
  viewer.unmount();

  const hinted = await mountPage(path.join(components, 'RelatedRecords.vue'), {
    props: { rows: [], hint: 'Nothing is linked.' },
  });
  t.deepEqual(
    [hinted.text('related-hint'), hinted.byTest('related-rows').length],
    ['Nothing is linked.', 0],
    'D: the hint is the only line'
  );
  hinted.unmount();
});

/* ---- 3. the picker ---- */

test('S3-1, S3-2: the picker searches posted records, adds a chip; a chip names its remove button and shows its refusal', async (t) => {
  const asked: { route: string; q?: string; lang?: string }[] = [];
  let picked: RelatedRecord[] | null = null;
  const api = {
    view: async (_tk: string, route: string, q?: Record<string, string>) => {
      asked.push({ route, q: q?.q, lang: q?.lang });
      return {
        records: [
          {
            how: 'linked',
            schemaName: 'SalesInvoice',
            name: 'SINV-1001',
            status: 'posted',
            date: '2026-06-10',
            party: 'Khách Hàng A',
            total: '1000.00',
            currency: 'VND',
          },
        ],
      };
    },
  };
  const picker = await mountPage(path.join(components, 'LinkPicker.vue'), {
    props: {
      modelValue: [],
      'onUpdate:modelValue': (v: RelatedRecord[]) => (picked = v),
    },
    mocks: { 'lib/useApi': { api, token: () => 'tk', handleError: String } },
  });
  // The search field's focus asks once.
  const search = picker.byTest('link-search')[0];
  const langBefore = session.lang;
  session.lang = 'vi';
  try {
    await (search.props.onFocus as () => unknown)();
    await waitFor(() => picker.byTest('link-result').length > 0);
  } finally {
    session.lang = langBefore;
  }
  await waitFor(() => picker.text('link-result').includes('SINV-1001'));
  await new Promise((r) => setTimeout(r, 0));
  t.equal(asked[0]?.route, 'link-candidates/SalesInvoice', 'the chosen type');
  t.equal(
    asked[0]?.lang,
    'vi',
    'sweep 12-19 item 39: with the page language, so "1.000" reads as it writes numbers'
  );
  t.ok(
    picker.text('link-result').includes('Khách Hàng A'),
    'with its party, date and amount'
  );
  t.equal(
    picker.byTest('link-add')[0].props['aria-label'],
    tr('linkedRecords.pick.add', { name: 'SINV-1001' })
  );
  await picker.click('link-add');
  t.deepEqual(
    (picked as RelatedRecord[] | null)?.map((r) => [r.how, r.name]),
    [['linked', 'SINV-1001']],
    'added as a link'
  );
  picker.unmount();

  const chips = await mountPage(path.join(components, 'LinkPicker.vue'), {
    props: {
      modelValue: [
        rec({ how: 'linked', name: 'SINV-1001' }),
        rec({ how: 'linked', name: 'SINV-1002' }),
      ],
      refusal: { index: 1, text: 'Linked already.' },
    },
    mocks: { 'lib/useApi': { api, token: () => 'tk', handleError: String } },
  });
  t.deepEqual(
    chips.byTest('link-chip-remove').map((n) => n.props['aria-label']),
    [
      tr('linkedRecords.pick.remove', { name: 'SINV-1001' }),
      tr('linkedRecords.pick.remove', { name: 'SINV-1002' }),
    ],
    'each remove button names its record'
  );
  t.equal(
    chips.text('link-chip-refusal'),
    'Linked already.',
    'the refusal at its chip'
  );
  t.equal(chips.byTest('link-chip-refusal').length, 1, 'that chip only');
  chips.unmount();
});

/* ---- 4. the document page ---- */

function draftView(by: string, related: unknown[] = []) {
  return {
    document: {
      schemaName: 'JournalEntry',
      name: 'JV-1001',
      status: 'Draft',
      date: '2026-06-30',
      userRemark: 'Điều chỉnh',
      accounts: [
        { account: '6422', debit: '5.00', credit: '0' },
        { account: '1111', debit: '0', credit: '5.00' },
      ],
      related,
    },
    ledgerEntries: [],
    approvals: [],
    batches: [],
    history: [
      { at: '2026-06-30T01:00:00.000Z', event: 'drafted', by, ref: null },
    ],
  };
}

async function docPage(view: unknown, extra: Record<string, unknown> = {}) {
  return mountPage(path.join(pages, 'DocumentPage.vue'), {
    route: '/doc/JournalEntry/JV-1001',
    props: { schemaName: 'JournalEntry', name: 'JV-1001' },
    mocks: {
      'lib/useApi': {
        api: {
          view: async (_tk: string, route: string) =>
            route.startsWith('document/') ? view : { records: [] },
          ...extra,
        },
        token: () => 'tk',
        handleError: String,
      },
    },
  });
}

test("S2-3, D: an agent's draft: the hint names the agent, no picker; its drafter's own draft: the hint and the picker, saved through the route", async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    const agents = await docPage(draftView('books-agent'));
    await waitFor(() => agents.byTest('related').length > 0);
    t.equal(
      agents.text('related-hint'),
      tr('linkedRecords.hint.agent', { agent: 'books-agent' }),
      'the fact, and who links'
    );
    t.equal(
      agents.byTest('link-picker').length,
      0,
      'no picker on an agent’s draft'
    );
    agents.unmount();

    // Verdict v34 S3: another person's UI draft: who drafted it is named;
    // no picker (the route would refuse it too).
    const others = await docPage(draftView('human:Minh Tran'));
    await waitFor(() => others.byTest('related').length > 0);
    t.deepEqual(
      [
        others.text('related-hint'),
        others.byTest('link-picker').length,
        others.byTest('related-edit').length,
      ],
      [tr('linkedRecords.hint.person', { person: 'Minh Tran' }), 0, 0],
      "another person's draft: named, no picker"
    );
    others.unmount();

    const sent: unknown[] = [];
    let refuse = false;
    const own = await docPage(draftView('human:lan nguyen'), {
      setDraftLinks: async (_tk: string, body: unknown) => {
        sent.push(body);
        if (refuse)
          throw new ApiError(
            400,
            'VALIDATION_ERROR',
            'JournalEntry JV-1001, link 1: SINV-1 is linked already.',
            {
              field: 'links[0]',
              linkCode: 'JOURNAL_LINK_TWICE',
            }
          );
        return { draftedBy: 'Lan Nguyen', result: { changed: true } };
      },
    });
    await waitFor(() => own.byTest('link-picker').length > 0);
    t.equal(
      own.text('related-hint'),
      tr('linkedRecords.hint.own'),
      'the hint for its drafter'
    );
    t.ok(own.before('related-hint', 'link-picker'), 'then the picker');
    t.equal(
      own.byTest('related-save')[0].props.disabled,
      true,
      'nothing to save yet'
    );
    own.unmount();

    // With one chosen (a saved link removed, here): Save sends the list.
    const linked = await docPage(
      draftView('human:Lan Nguyen', [
        {
          how: 'linked',
          schemaName: 'SalesInvoice',
          name: 'SINV-1',
          status: 'posted',
          date: '2026-06-10',
          party: null,
          total: '10.00',
          currency: 'VND',
        },
      ]),
      {
        setDraftLinks: async (_tk: string, body: unknown) => {
          sent.push(body);
          if (refuse)
            throw new ApiError(400, 'VALIDATION_ERROR', 'no', {
              field: 'links[0]',
              linkCode: 'JOURNAL_LINK_TWICE',
            });
          return { draftedBy: 'Lan Nguyen', result: { changed: true } };
        },
      }
    );
    await waitFor(() => linked.byTest('link-chip').length > 0);
    t.equal(linked.byTest('related-hint').length, 0, 'linked: no hint');
    refuse = true;
    // Unchanged list: Save stays off; a removed chip turns it on.
    await linked.click('link-chip-remove');
    await linked.click('related-save');
    t.deepEqual(
      (sent[0] as { name: string; links: unknown[]; draftedBy: string }).links,
      [],
      'the list as chosen'
    );
    t.equal(
      (sent[0] as { draftedBy: string }).draftedBy,
      'Lan Nguyen',
      'as its drafter'
    );
    t.ok(
      linked.text('related-error').length > 0 &&
        linked.byTest('link-chip-refusal').length === 0,
      'a refusal naming no chip shown is said under the picker, not lost'
    );
    linked.unmount();

    // A refusal at a chip still shown: at that chip.
    sent.length = 0;
    const chipped = await docPage(
      draftView('human:Lan Nguyen', [
        {
          how: 'linked',
          schemaName: 'SalesInvoice',
          name: 'SINV-1',
          status: 'posted',
          date: null,
          party: null,
          total: null,
          currency: null,
        },
        {
          how: 'linked',
          schemaName: 'SalesInvoice',
          name: 'SINV-2',
          status: 'posted',
          date: null,
          party: null,
          total: null,
          currency: null,
        },
      ]),
      {
        setDraftLinks: async () => {
          throw new ApiError(400, 'VALIDATION_ERROR', 'no', {
            field: 'links[0]',
            linkCode: 'JOURNAL_LINK_TWICE',
          });
        },
      }
    );
    await waitFor(() => chipped.byTest('link-chip').length === 2);
    await chipped.click('link-chip-remove');
    await chipped.click('related-save');
    t.deepEqual(
      [
        chipped.text('link-chip-refusal'),
        chipped.byTest('related-error').length,
      ],
      [tr('linkedRecords.refused.JOURNAL_LINK_TWICE'), 0],
      'at its chip, in words'
    );
    chipped.unmount();
  } finally {
    session.name = before.name;
    session.role = before.role;
  }
});

test('the new words: en, vi and pl each have their own; no plural-category key', async (t) => {
  const keys = Object.keys(en.messages).filter((k) =>
    k.startsWith('linkedRecords.')
  );
  t.ok(keys.length >= 50, `${keys.length} keys`);
  for (const k of keys) {
    t.notOk(
      /\.(zero|one|two|few|many|other)$/.test(k),
      `${k}: not a plural key`
    );
    const en = translate('en', k);
    for (const lang of ['vi', 'pl'] as Lang[])
      if (translate(lang, k) === k || translate(lang, k) === en)
        t.fail(`${k}: ${lang} has its own`);
  }
});
