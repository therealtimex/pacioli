/**
 * Issue 231 part 2, the screens (Product/UX answer PRODUCTUX-231-p2.md):
 * a person attaches, removes and puts back the source files of their own
 * draft; a missing file is shown as missing; their own draft's page asks
 * for approval again after a change (S2-1); the form sends its files after
 * Save, and asks only once each has its result (S2-2); a name the draft has
 * never replaces its file (S2-3). Synthetic names and figures (rule 9).
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import {
  addChips,
  freeFileName,
  MAX_ATTACH_BYTES,
  ownFileRefusal,
  pickCheck,
  toBase64,
} from '../src/lib/sources';
import { requestState } from '../src/lib/ownDraft';
import { session } from '../src/lib/session';
import {
  allNodes,
  mountedNodes,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const root = path.resolve(__dirname, '..', '..');
const components = path.join(root, 'ui/src/components');
const pages = path.join(root, 'ui/src/pages');
const tr = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);

/** A picked file, as the browser gives it. */
const file = (name: string, bytes: Uint8Array | number, lastModified = 1) => {
  const b = typeof bytes === 'number' ? new Uint8Array(bytes) : bytes;
  return {
    name,
    size: b.length,
    lastModified,
    arrayBuffer: async () =>
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
  };
};
const PDF = new TextEncoder().encode('%PDF-1.4 synthetic 231');
const hex = (c: string) => c.repeat(64);

/** Picks files on a hidden file input (its change event). */
async function pickOn(input: TestNode | undefined, files: unknown[]) {
  const h = input?.props.onChange;
  if (typeof h !== 'function') throw new Error('no file input');
  await (h as (e: unknown) => unknown)({ target: { files, value: 'x' } });
  await settle();
}

/* ---- 1. the rules (lib) ---- */

test('the picked file: its type by extension, its size; a free name; the chips', async (t) => {
  t.deepEqual(
    [
      pickCheck({ name: 'Scan.PDF', size: 10 }),
      pickCheck({ name: 'anh.jpeg', size: 10 }),
      pickCheck({ name: 'bang.xlsx', size: 10 }),
      pickCheck({ name: 'ghi-chu.txt', size: 10 }),
      pickCheck({ name: 'noname', size: 10 }),
      pickCheck({ name: 'lon.pdf', size: MAX_ATTACH_BYTES + 1 }),
      pickCheck({ name: 'vua.pdf', size: MAX_ATTACH_BYTES }),
      pickCheck({ name: 'rong.pdf', size: 0 }),
    ],
    [
      { mediaType: 'application/pdf' },
      { mediaType: 'image/jpeg' },
      {
        mediaType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      },
      { refused: 'type' },
      { refused: 'type' },
      { refused: 'size' },
      { mediaType: 'application/pdf' },
      { refused: 'empty' },
    ],
    'type by extension (any case), 10 MB at most, not empty'
  );
  const taken = new Set(['scan.pdf', 'scan (2).pdf', 'ghi-chu']);
  t.deepEqual(
    [
      freeFileName('scan.pdf', taken),
      freeFileName('khac.pdf', taken),
      freeFileName('ghi-chu', taken),
      freeFileName('.hidden', new Set(['.hidden'])),
    ],
    ['scan (3).pdf', 'khac.pdf', 'ghi-chu (2)', '.hidden (2)'],
    'the first free name, as the server'
  );

  const a = file('scan.pdf', PDF, 1);
  const b = file('scan.pdf', 50, 2);
  const out = addChips([], [a, b, a, file('x.txt', 5)]);
  t.deepEqual(
    out.chips.map((c) => [c.fileName, c.renamedFrom ?? null]),
    [
      ['scan.pdf', null],
      ['scan (2).pdf', 'scan.pdf'],
    ],
    'a name taken among the chips: the next free one'
  );
  t.deepEqual(out.again, ['scan.pdf'], 'the same file again: left out, said');
  t.deepEqual(out.refused, [{ name: 'x.txt', reason: 'type' }], 'refused');
});

test('base64 in pieces; refusals in words; where the requests stand', async (t) => {
  const big = new Uint8Array(70_000).map((_, i) => i % 256);
  t.equal(
    toBase64(big),
    Buffer.from(big).toString('base64'),
    'the bytes, past one piece'
  );
  t.deepEqual(
    [
      ownFileRefusal({ reason: 'NOT_YOUR_DRAFT' }),
      ownFileRefusal({ reason: 'NOT_THE_SAME_FILE' }),
      ownFileRefusal({ sourceCode: 'TYPE_REFUSED' }),
      ownFileRefusal({ sourceCode: 'TYPE_MISMATCH' }),
      ownFileRefusal({ sourceCode: 'TOO_LARGE' }),
      ownFileRefusal({ sourceCode: 'NOT_A_DRAFT' }),
      ownFileRefusal({}),
      ownFileRefusal(null),
    ],
    [
      'ownFiles.refused.notYours',
      'ownFiles.refused.notSame',
      'ownFiles.refused.type',
      'ownFiles.refused.mismatch',
      'ownFiles.refused.size',
      'ownFiles.refused.notDraft',
      null,
      null,
    ],
    'each in words; anything else the general text'
  );
  t.ok(
    tr('ownFiles.refused.type').includes('PDF'),
    'a type refused says to make it a PDF (L-3)'
  );
  const a = (o: Record<string, unknown>) =>
    ({ action: 'submit', status: 'pending', ...o } as Any);
  t.deepEqual(
    [
      requestState([]),
      requestState([a({ effectiveStatus: 'pending' })]),
      requestState([a({ status: 'approved', effectiveStatus: 'approved' })]),
      requestState([
        a({ status: 'approved', effectiveStatus: 'approved', posted: {} }),
      ]),
      requestState([a({ effectiveStatus: 'stale' })]),
      requestState([
        a({ effectiveStatus: 'stale' }),
        a({ effectiveStatus: 'pending' }),
      ]),
      requestState([a({ status: 'rejected', effectiveStatus: 'rejected' })]),
      requestState([a({ action: 'cancel', effectiveStatus: 'pending' })]),
      requestState([], [{ status: 'pending', effectiveStatus: 'pending' }]),
      requestState([], [{ status: 'pending', effectiveStatus: 'stale' }]),
      requestState([a({ effectiveStatus: 'unverifiable' })]),
    ],
    [
      'none',
      'waiting',
      'waiting',
      'none',
      'stale',
      'waiting',
      'none',
      'none',
      'waiting',
      'stale',
      'none',
    ],
    'waiting while one can still post it; stale when out of date'
  );
});

test('Product/UX S3-2 (as built): a person’s own attach is said in words', async (t) => {
  const { attachNote, attachedPerson } = await import('../src/lib/sources');
  const mine =
    'attach_source by human:Lan Nguyen (owner): Drafted in the approval UI by Lan Nguyen (owner)';
  t.deepEqual(
    [attachedPerson(mine), attachNote(mine)],
    ['Lan Nguyen (owner)', null],
    'a person’s: the name only; no tool, no prefix, no server English'
  );
  t.deepEqual(
    [
      attachedPerson('attach_source by books-agent: the supplier’s invoice'),
      attachNote('attach_source by books-agent: the supplier’s invoice'),
    ],
    [null, { who: 'books-agent', reason: 'the supplier’s invoice' }],
    'an agent’s, as before'
  );
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    const card = await mountPage(path.join(components, 'SourceFiles.vue'), {
      props: { schemaName: 'JournalEntry', name: 'JV-1001', boxed: true },
      mocks: {
        'lib/useApi': {
          api: {
            view: async () => ({
              sources: [row('phieu.pdf', hex('f'))],
              history: [
                {
                  auditRecord: 'AUD-1',
                  tool: 'attach_source',
                  kind: 'SourceAttached',
                  before: null,
                  after: row('phieu.pdf', hex('f')),
                  note: 'attach_source by human:Lan Nguyen: Drafted in the approval UI by Lan Nguyen',
                },
              ],
            }),
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    });
    await waitFor(() => card.byTest('source-hash').length > 0);
    const text = card.text('sources');
    t.ok(
      text.includes(tr('ownFiles.attachedBy', { who: 'Lan Nguyen' })) &&
        !text.includes('human:') &&
        !text.includes('attach_source'),
      'on the card'
    );
    card.unmount();
  } finally {
    Object.assign(session, before);
  }
});

/* ---- 2. the Source files card on your own draft ---- */

function sourcesMocks(state: {
  files: Any[];
  calls: { what: string; body: Any }[];
  attach?: (body: Any) => Any;
  putBack?: (body: Any) => Any;
}) {
  return {
    'lib/useApi': {
      api: {
        view: async () => ({ sources: state.files, history: [] }),
        attachOwnSource: async (_tk: string, body: Any) => {
          state.calls.push({ what: 'attach', body });
          return { draftedBy: body.draftedBy, result: state.attach!(body) };
        },
        detachOwnSource: async (_tk: string, body: Any) => {
          state.calls.push({ what: 'detach', body });
          state.files = state.files.filter((f) => f.fileName !== body.fileName);
          return {
            draftedBy: body.draftedBy,
            result: { removed: body.fileName },
          };
        },
        putBackOwnSource: async (_tk: string, body: Any) => {
          state.calls.push({ what: 'putBack', body });
          return { draftedBy: body.draftedBy, result: state.putBack!(body) };
        },
      },
      token: () => 'tk',
      handleError: String,
    },
  };
}
const row = (
  fileName: string,
  sha: string,
  o: Record<string, unknown> = {}
) => ({
  fileName,
  mediaType: 'application/pdf',
  bytes: 2048,
  sha256: sha,
  ...o,
});

test('own draft: Attach, each file in turn, what was not attached in one alert; never by a taken name', async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    const state = {
      files: [] as Any[],
      calls: [] as { what: string; body: Any }[],
      attach: (body: Any) => {
        if (body.fileName === 'anh.png')
          throw new ApiError(400, 'VALIDATION_ERROR', 'not png', {
            field: 'contentBase64',
            sourceCode: 'TYPE_MISMATCH',
          });
        if (body.fileName === 'lai.pdf')
          return {
            alreadyAttached: true,
            changed: false,
            file: row('phieu.pdf', hex('a')),
          };
        state.files.push(row('phieu (2).pdf', hex('b')));
        return {
          changed: true,
          renamedFrom: 'phieu.pdf',
          file: row('phieu (2).pdf', hex('b')),
        };
      },
    };
    const card = await mountPage(path.join(components, 'SourceFiles.vue'), {
      props: {
        schemaName: 'JournalEntry',
        name: 'JV-1001',
        own: true,
        boxed: true,
      },
      mocks: sourcesMocks(state),
    });
    await waitFor(() => card.byTest('own-attach').length > 0);
    t.deepEqual(
      [card.text('own-none'), card.text('own-types')],
      [tr('ownFiles.none'), tr('ownFiles.types')],
      'no files yet: one line, Attach, the types and limit'
    );
    const input = card.one('own-picker')!;
    t.ok(
      String(input.props.accept).includes('.pdf') &&
        input.props.multiple !== undefined &&
        input.props.multiple !== false,
      'several files; the allowed types offered (S3-2)'
    );
    await pickOn(input, [
      file('phieu.pdf', PDF),
      file('ghi-chu.txt', 4),
      file('anh.png', PDF),
      file('lai.pdf', PDF),
    ]);
    await waitFor(() => card.byTest('own-not-attached').length > 0);
    t.deepEqual(
      state.calls.map((c) => [c.what, c.body.fileName]),
      [
        ['attach', 'phieu.pdf'],
        ['attach', 'anh.png'],
        ['attach', 'lai.pdf'],
      ],
      'checked here first: the .txt never sent; the rest in turn'
    );
    const sent = state.calls[0].body;
    t.deepEqual(
      [
        sent.draftedBy,
        sent.schemaName,
        sent.name,
        sent.mediaType,
        sent.contentBase64,
      ],
      [
        'Lan Nguyen',
        'JournalEntry',
        'JV-1001',
        'application/pdf',
        Buffer.from(PDF).toString('base64'),
      ],
      'as its drafter, the type by extension, the bytes'
    );
    t.notEqual(
      state.calls[0].body.idempotencyKey,
      state.calls[1].body.idempotencyKey,
      'one key per file'
    );
    const alert = card.text('own-not-attached');
    t.ok(
      alert.includes('ghi-chu.txt') &&
        alert.includes(tr('ownFiles.pick.type')) &&
        alert.includes('anh.png') &&
        alert.includes(tr('ownFiles.refused.mismatch')),
      'one alert: each file not attached and why'
    );
    t.equal(
      card.one('own-not-attached')!.props.tabindex,
      '-1',
      'it takes focus'
    );
    t.equal(
      card.text('own-status'),
      [
        tr('ownFiles.attached', { count: 1 }),
        tr('ownFiles.renamed', { file: 'phieu.pdf', as: 'phieu (2).pdf' }),
        tr('ownFiles.already', { file: 'lai.pdf', as: 'phieu.pdf' }),
      ].join(' '),
      'one status line: attached, renamed, already attached'
    );
    t.equal(card.one('own-status')!.props.role, 'status', 'a status line');
    t.deepEqual(
      card.byTest('source-remove').map((n) => n.props['aria-label']),
      [tr('ownFiles.removeNamed', { file: 'phieu (2).pdf' })],
      'the attached file joins the list, Remove naming it'
    );
    t.equal(card.byTest('source-missing').length, 0, 'nothing missing');
    await card.click('source-remove');
    t.deepEqual(
      state.calls.at(-1),
      {
        what: 'detach',
        body: {
          draftedBy: 'Lan Nguyen',
          schemaName: 'JournalEntry',
          name: 'JV-1001',
          fileName: 'phieu (2).pdf',
          idempotencyKey: state.calls.at(-1)!.body.idempotencyKey,
        },
      },
      'Remove takes it off the draft'
    );
    await waitFor(() => card.byTest('source-remove').length === 0);
    t.equal(
      card.text('own-status'),
      tr('ownFiles.removed', { file: 'phieu (2).pdf' }),
      'said'
    );
    card.unmount();
  } finally {
    Object.assign(session, before);
  }
});

test('a missing file: warn badge, no View; on your own draft Put the file back, only the same file', async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    let same = false;
    const state = {
      files: [
        row('hoa-don.pdf', hex('c'), { missing: true }),
        row('bang.pdf', hex('d')),
      ] as Any[],
      calls: [] as { what: string; body: Any }[],
      putBack: (body: Any) => {
        if (!same)
          throw new ApiError(400, 'VALIDATION_ERROR', 'not the same', {
            reason: 'NOT_THE_SAME_FILE',
            sha256: hex('c'),
          });
        state.files = state.files.map((f) =>
          f.fileName === body.fileName ? row(f.fileName, f.sha256) : f
        );
        return { putBack: true, changed: false };
      },
    };
    const card = await mountPage(path.join(components, 'SourceFiles.vue'), {
      props: {
        schemaName: 'JournalEntry',
        name: 'JV-1001',
        own: true,
        boxed: true,
      },
      mocks: sourcesMocks(state),
    });
    await waitFor(() => card.byTest('source-missing').length > 0);
    const missing = card.where('data-source', 'hoa-don.pdf')[0];
    const inMissing = (test: string) =>
      allNodes(missing).filter((n) => n.props['data-test'] === test).length;
    t.deepEqual(
      [
        inMissing('source-missing'),
        inMissing('source-view'),
        inMissing('source-save'),
        inMissing('source-put-back'),
        inMissing('source-remove'),
        inMissing('source-hash'),
      ],
      [1, 0, 0, 1, 1, 1],
      'Missing, its hash kept; no View or Save; Put the file back and Remove'
    );
    t.equal(
      card.text('source-missing-line'),
      tr('ownFiles.missingOwn'),
      'how it comes back'
    );
    t.equal(card.byTest('source-view').length, 1, 'the other file: View');

    const back = card.one('own-put-back-picker')!;
    // The browser's input opens its dialog on click(); here, nothing.
    Object.defineProperty(back, 'click', { value: () => undefined });
    await card.click('source-put-back');
    await pickOn(back, [file('hoa-don-khac.pdf', PDF)]);
    t.deepEqual(
      [
        state.calls[0].what,
        state.calls[0].body.fileName,
        state.calls[0].body.contentBase64,
      ],
      ['putBack', 'hoa-don.pdf', Buffer.from(PDF).toString('base64')],
      'sent under the row’s own name'
    );
    t.equal(
      card.text('source-error'),
      tr('ownFiles.refused.notSame'),
      'other bytes: not the same file, at the row'
    );
    same = true;
    await card.click('source-put-back');
    await pickOn(back, [file('hoa-don.pdf', PDF)]);
    await waitFor(() => card.byTest('source-missing').length === 0);
    t.equal(
      card.text('own-status'),
      tr('ownFiles.putBackAs', { file: 'hoa-don.pdf' }),
      'put back: nothing approved changes'
    );
    card.unmount();

    // Not your draft: the row says so; no action.
    state.files = [row('hoa-don.pdf', hex('c'), { missing: true })];
    const other = await mountPage(path.join(components, 'SourceFiles.vue'), {
      props: { schemaName: 'JournalEntry', name: 'JV-1001', boxed: true },
      mocks: sourcesMocks(state),
    });
    await waitFor(() => other.byTest('source-missing').length > 0);
    t.deepEqual(
      [
        other.text('source-missing-line'),
        other.byTest('source-put-back').length,
        other.byTest('source-remove').length,
        other.byTest('own-attach').length,
      ],
      [tr('ownFiles.missingOther'), 0, 0, 0],
      'not your draft: only from a copy with this hash; no action'
    );
    other.unmount();

    // On an approval: a signed file that is missing is called out.
    const approval = await mountPage(path.join(components, 'SourceFiles.vue'), {
      props: {
        schemaName: 'JournalEntry',
        name: 'JV-1001',
        onApproval: true,
        own: true,
        signed: [row('hoa-don.pdf', hex('c'))],
      },
      mocks: sourcesMocks(state),
    });
    await waitFor(() => approval.byTest('sources-missing').length > 0);
    t.deepEqual(
      [
        approval.text('sources-missing'),
        approval.byTest('source-missing').length,
        approval.byTest('own-attach').length,
      ],
      [tr('ownFiles.signedMissing'), 1, 0],
      'the callout and the row; no controls on an approval'
    );
    approval.unmount();
  } finally {
    Object.assign(session, before);
  }
});

/* ---- 3. the draft's page (S2-1) ---- */

function draftView(
  by: string,
  approvals: unknown[] = [],
  schemaName = 'JournalEntry'
) {
  return {
    document: {
      schemaName,
      name: schemaName === 'JournalEntry' ? 'JV-1001' : 'PINV-1001',
      status: 'Draft',
      date: '2026-06-30',
      userRemark: 'Phân bổ chi phí',
      party: schemaName === 'JournalEntry' ? null : 'Nhà cung cấp A',
      accounts: [
        { account: '6422', debit: '5.00', credit: '0' },
        { account: '1111', debit: '0', credit: '5.00' },
      ],
      items: [],
      related: [],
    },
    ledgerEntries: [],
    approvals,
    batches: [],
    history: [
      { at: '2026-06-30T01:00:00.000Z', event: 'drafted', by, ref: null },
    ],
  };
}
const approvalRow = (o: Record<string, unknown>) => ({
  id: 'APR-0001',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  request: { requestedAt: '2026-06-30T02:00:00.000Z' },
  decision: null,
  posted: null,
  ...o,
});

async function docPage(
  view: Any,
  calls: string[] = [],
  extra: Record<string, unknown> = {}
) {
  const schemaName = view.document.schemaName;
  const name = view.document.name;
  return mountPage(path.join(pages, 'DocumentPage.vue'), {
    route: `/doc/${schemaName}/${name}`,
    props: { schemaName, name },
    mocks: {
      'lib/useApi': {
        api: {
          view: async (_tk: string, route: string) => {
            calls.push(route);
            if (route.startsWith('document/')) return view;
            if (route.startsWith('sources/'))
              return { sources: [], history: [] };
            return { records: [] };
          },
          approvalSettings: async () => ({
            settings: { requireSecondApprover: false },
          }),
          ...extra,
        },
        token: () => 'tk',
        handleError: String,
      },
    },
  });
}

test('S2-1: your own draft’s page asks for approval when no request can post it; one line while one waits; any type that keeps files', async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    const calls: string[] = [];
    const fresh = await docPage(draftView('human:Lan Nguyen'), calls, {
      requestApproval: async (_tk: string, body: Any) => ({
        approval: {
          id: 'APR-0002',
          status: 'pending',
          schemaName: 'JournalEntry',
          name: body.name,
          contentHash: 'c'.repeat(64),
        },
      }),
      attachOwnSource: async (_tk: string, body: Any) => ({
        draftedBy: body.draftedBy,
        result: { changed: true, file: row(body.fileName, hex('e')) },
      }),
    });
    await waitFor(() => fresh.byTest('own-attach').length > 0);
    t.deepEqual(
      [
        fresh.byTest('own-ask-here').length,
        fresh.byTest('own-draft').length,
        fresh.byTest('own-waiting').length,
        fresh.byTest('own-ask-stale').length,
      ],
      [1, 1, 0, 0],
      'never asked: Attach, and the approval buttons under the cards'
    );
    t.ok(fresh.before('sources', 'own-ask-here'), 'under the cards');
    const reads = calls.filter((c) => c.startsWith('document/')).length;
    await pickOn(fresh.one('own-picker')!, [file('phieu.pdf', PDF)]);
    const reread = await waitFor(
      () => calls.filter((c) => c.startsWith('document/')).length > reads
    );
    t.ok(reread, 'after a file change the page reads the document again');
    // Product/UX S3-1 (as built): and after asking from its card.
    const asked = calls.filter((c) => c.startsWith('document/')).length;
    await fresh.click('own-ask');
    const rereadAsked = await waitFor(
      () => calls.filter((c) => c.startsWith('document/')).length > asked
    );
    t.ok(rereadAsked, 'after asking, it reads the draft again');
    fresh.unmount();

    const waiting = await docPage(
      draftView('human:Lan Nguyen', [approvalRow({})])
    );
    await waitFor(() => waiting.byTest('own-attach').length > 0);
    t.deepEqual(
      [waiting.text('own-waiting'), waiting.byTest('own-ask-here').length],
      [tr('ownFiles.waiting'), 0],
      'a request waits: the line, before any change; no second request'
    );
    t.ok(waiting.before('own-waiting', 'sources'), 'by the cards, above them');
    waiting.unmount();

    const approved = await docPage(
      draftView('human:Lan Nguyen', [
        approvalRow({ status: 'approved', effectiveStatus: 'approved' }),
      ])
    );
    await waitFor(() => approved.byTest('own-attach').length > 0);
    t.equal(
      approved.byTest('own-waiting').length,
      1,
      'approved, not posted: the line too'
    );
    approved.unmount();

    const stale = await docPage(
      draftView('human:Lan Nguyen', [approvalRow({ effectiveStatus: 'stale' })])
    );
    await waitFor(() => stale.byTest('own-ask-here').length > 0);
    t.deepEqual(
      [
        stale.text('own-ask-stale'),
        stale.byTest('own-draft').length,
        stale.byTest('own-waiting').length,
      ],
      [tr('ownFiles.ask.stale'), 1, 0],
      'stale: said, and asked again from here'
    );
    stale.unmount();

    const invoice = await docPage(
      draftView('human:Lan Nguyen', [], 'PurchaseInvoice')
    );
    await waitFor(() => invoice.byTest('own-attach').length > 0);
    t.equal(
      invoice.byTest('own-ask-here').length,
      1,
      'your own purchase invoice too (S3-4)'
    );
    invoice.unmount();

    for (const by of ['books-agent', 'human:Minh Tran']) {
      const other = await docPage(draftView(by, []));
      // Loaded: its card says who links it.
      await waitFor(() => other.byTest('related-hint').length > 0);
      t.deepEqual(
        [
          other.byTest('own-attach').length,
          other.byTest('own-ask-here').length,
          other.byTest('own-waiting').length,
        ],
        [0, 0, 0],
        `${by}'s draft: no controls here`
      );
      other.unmount();
    }
  } finally {
    Object.assign(session, before);
  }
});

/* ---- 4. the form (S2-2, (c)) ---- */

const setValue = async (n: TestNode | undefined, v: string) => {
  for (const key of ['onInput', 'onChange']) {
    const h = n?.props[key];
    const fs = (Array.isArray(h) ? h : [h]).filter(
      (f) => typeof f === 'function'
    );
    for (const f of fs)
      (f as (x: unknown) => unknown)({ target: { value: v } });
    if (fs.length) break;
  }
  await settle();
};

test('S2-2: the form keeps its files as chips until Save, sends them after it, and asks for approval only once each has its result', async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    const order: string[] = [];
    const listed: Any[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    const page = await mountPage(path.join(pages, 'NewJournalEntry.vue'), {
      route: '/new/journal-entry',
      mocks: {
        'lib/build': { checkBuild: async () => undefined },
        'lib/useApi': {
          api: {
            view: async (_tk: string, route: string) =>
              route.startsWith('sources/')
                ? { sources: listed, history: [] }
                : {},
            requestApproval: async (_tk: string, body: Any) => {
              order.push(`request:${body.name}`);
              return {
                approval: {
                  id: 'APR-0001',
                  status: 'pending',
                  schemaName: 'JournalEntry',
                  name: body.name,
                  contentHash: 'c'.repeat(64),
                },
              };
            },
            createDraft: async (_tk: string, kind: string) => {
              order.push(`draft:${kind}`);
              return {
                kind,
                draftedBy: 'Lan Nguyen',
                replayed: false,
                draft: { name: 'JV-2011', journalEntry: { name: 'JV-2011' } },
              };
            },
            attachOwnSource: async (_tk: string, body: Any) => {
              order.push(`attach:${body.fileName}:${body.name}`);
              if (body.fileName === 'phieu (2).pdf') {
                await held;
                throw new ApiError(400, 'VALIDATION_ERROR', 'mismatch', {
                  sourceCode: 'TYPE_MISMATCH',
                });
              }
              listed.push(row(body.fileName, hex(String(listed.length))));
              return { draftedBy: 'Lan Nguyen', result: { changed: true } };
            },
            approvalSettings: async () => ({
              settings: { requireSecondApprover: false },
            }),
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    });
    t.ok(page.before('je-related', 'je-files'), 'after Linked records');
    t.ok(page.before('je-files', 'je-save'), 'before Save');
    await pickOn(page.one('picks-input')!, [
      file('phieu.pdf', PDF, 1),
      file('phieu.pdf', PDF.slice(1), 2),
      file('ghi-chu.txt', 3),
    ]);
    t.equal(page.byTest('pick-chip').length, 2, 'two chips; the .txt refused');
    t.ok(page.text('picks-refused').includes('ghi-chu.txt'), 'said at once');
    t.equal(
      page.text('pick-renamed'),
      tr('ownFiles.chipRenamed', { file: 'phieu.pdf', as: 'phieu (2).pdf' }),
      'a taken name: the free one, said on its chip'
    );
    t.deepEqual(order, [], 'nothing sent before Save');

    const lines = page.byTest('je-line');
    const inLine = (i: number, test: string) =>
      allNodes(lines[i]).find((n) => n.props['data-test'] === test);
    await setValue(inLine(0, 'je-account'), '6422');
    await setValue(inLine(1, 'je-account'), '1111');
    await setValue(inLine(0, 'je-debit'), '5.00');
    await setValue(inLine(1, 'je-credit'), '5.00');
    const form = allNodes(page.root).find((n) => n.tag === 'form')!;
    const saving = (form.props.onSubmit as (e: unknown) => Promise<void>)({
      preventDefault() {},
    });
    await waitFor(() => order.length >= 3);
    t.deepEqual(
      order,
      [
        'draft:journal-entry',
        'attach:phieu.pdf:JV-2011',
        'attach:phieu (2).pdf:JV-2011',
      ],
      'the draft, then each file, to it'
    );
    t.deepEqual(
      [page.byTest('own-draft').length, page.byTest('own-attach').length],
      [0, 0],
      'while a file is still going: no approval buttons, no card yet'
    );
    release();
    await saving;
    await waitFor(() => page.byTest('own-draft').length > 0);
    t.ok(
      page.text('je-files-refused').includes('phieu (2).pdf') &&
        page.text('je-files-refused').includes(tr('ownFiles.refused.mismatch')),
      'the refused one, said'
    );
    t.equal(
      page.text('je-files-status'),
      tr('ownFiles.attached', { count: 1 }),
      'the attached one, counted'
    );
    t.ok(
      page.byTest('own-attach').length === 1 &&
        page.before('own-attach', 'own-draft'),
      'then the saved draft’s card, live, before the approval buttons'
    );

    // Product/UX S4-1 (as built): a later attach in the card: one status
    // line, the card's.
    await pickOn(page.one('own-picker')!, [file('them.pdf', PDF, 3)]);
    t.ok(
      (await waitFor(() => page.byTest('own-status').length > 0)) &&
        page.text('own-status').includes(tr('ownFiles.attached', { count: 1 })),
      'the card says it'
    );
    t.equal(
      page.byTest('je-files-status').length,
      0,
      'the form’s line is gone'
    );

    // Product/UX S2 (as built): once a request exists, the card is
    // read-only here: changes are made on the draft's page.
    await page.click('own-ask');
    await waitFor(() => page.byTest('je-files-on-draft').length > 0);
    t.deepEqual(
      [
        order.at(-1),
        page.byTest('own-attach').length,
        page.byTest('source-remove').length,
        page.byTest('source-view').length > 0,
      ],
      ['request:JV-2011', 0, 0, true],
      'asked: the files listed, no Attach or Remove'
    );
    t.ok(
      page.text('je-files-on-draft').startsWith(tr('ownFiles.onDraftPage')),
      'and where to change them'
    );
    page.unmount();
  } finally {
    Object.assign(session, before);
  }
});

/* ---- 5. Product/UX's sweep items from the screens round ---- */

test('S4-1: the compact card leaves out "Party or remark" when no row has one', async (t) => {
  const { relatedRows } = await import('../src/lib/related');
  const rec = (o: Record<string, unknown>) =>
    ({
      how: 'settles',
      schemaName: 'SalesInvoice',
      name: 'SINV-1',
      status: 'posted',
      date: '2026-06-10',
      party: null,
      total: '10.00',
      currency: 'VND',
      ...o,
    } as Any);
  const mount = (records: Any[]) =>
    mountPage(path.join(components, 'RelatedRecords.vue'), {
      props: {
        rows: relatedRows(records, {
          entryParty: 'Khách Hàng A',
          companyCurrency: 'VND',
        }),
        compact: true,
      },
    });
  const heads = (card: Any) =>
    allNodes(card.root)
      .filter((n) => n.tag === 'th')
      .map((n) =>
        n.children
          .map((c) => c.text)
          .join('')
          .trim()
      );
  const bare = await mount([rec({})]);
  t.notOk(
    heads(bare).includes(tr('linkedRecords.col.detail')),
    'none has one: no column'
  );
  bare.unmount();
  const party = await mount([rec({ party: 'Khách Hàng B' })]);
  t.ok(
    heads(party).some((h: string) =>
      h.includes(tr('linkedRecords.col.detail'))
    ) && party.text('related-row').includes('Khách Hàng B'),
    'one has one: shown'
  );
  party.unmount();
});

/* ---- 6. part 3: New invoice's files, a send dropped, the confirmation, put back on a posted record ---- */

test('part 3: New invoice keeps files as chips until Save, sends them to the invoice, and holds its buttons until each has its result', async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    const order: string[] = [];
    const listed: Any[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    const page = await mountPage(path.join(pages, 'NewInvoice.vue'), {
      route: '/new/purchase-invoice',
      props: { side: 'purchase' },
      mocks: {
        'lib/build': { checkBuild: async () => undefined },
        'lib/useApi': {
          api: {
            view: async (_tk: string, route: string) =>
              route.startsWith('sources/')
                ? { sources: listed, history: [] }
                : {},
            createDraft: async (_tk: string, kind: string) => {
              order.push(`draft:${kind}`);
              return {
                kind,
                draftedBy: 'Lan Nguyen',
                replayed: false,
                draft: { name: 'PINV-1201', invoice: { name: 'PINV-1201' } },
              };
            },
            attachOwnSource: async (_tk: string, body: Any) => {
              order.push(
                `attach:${body.schemaName}:${body.name}:${body.fileName}`
              );
              await held;
              listed.push(row(body.fileName, hex('e')));
              return { draftedBy: 'Lan Nguyen', result: { changed: true } };
            },
            approvalSettings: async () => ({
              settings: { requireSecondApprover: false },
            }),
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    });
    t.ok(page.before('inv-terms', 'inv-files'), 'after Terms');
    t.ok(page.before('inv-files', 'inv-save'), 'before Save');
    await pickOn(page.one('picks-input')!, [file('hoa-don-ncc.pdf', PDF)]);
    t.equal(page.byTest('pick-chip').length, 1, 'a chip');
    t.deepEqual(order, [], 'nothing sent before Save');

    await setValue(page.where('id', 'inv-party')[0], 'Nong trai Doi Thong');
    await setValue(page.where('id', 'inv-item-0')[0], 'Rau');
    await setValue(page.where('id', 'inv-rate-0')[0], '100');
    const form = allNodes(page.root).find((n) => n.tag === 'form')!;
    await (form.props.onSubmit as (e: unknown) => Promise<void>)({
      preventDefault() {},
    });
    await waitFor(() => order.length === 2);
    t.deepEqual(
      order,
      [
        'draft:purchase-invoice',
        'attach:PurchaseInvoice:PINV-1201:hoa-don-ncc.pdf',
      ],
      'the draft, then its file, to the invoice'
    );
    t.deepEqual(
      [
        page.byTest('inv-files').length,
        page.byTest('own-draft').length,
        page.byTest('inv-another').length,
        page.byTest('sources').length,
      ],
      [0, 0, 0, 0],
      'while it goes: no approval buttons, no "another", no card yet (Product/UX S3)'
    );
    release();
    t.ok(
      await waitFor(() => page.byTest('own-draft').length > 0),
      'its result in: the approval buttons'
    );
    t.deepEqual(
      [
        page.text('inv-files-status'),
        page.byTest('inv-another').length,
        page.byTest('own-attach').length,
        page.before('sources', 'own-draft'),
      ],
      [tr('ownFiles.attached', { count: 1 }), 1, 1, true],
      'said; "another" back; the card live, before the buttons'
    );
    page.unmount();
  } finally {
    Object.assign(session, before);
  }
});

test('part 3 (Product/UX S3, and S2 as built): the form reset while files go: every file is still sent; only the words are dropped', async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    const sent: string[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    const settled: boolean[] = [];
    const part = await mountPage(path.join(components, 'SavedDraftFiles.vue'), {
      props: {
        schemaName: 'SalesInvoice',
        name: 'SINV-1001',
        files: [
          {
            file: file('a.pdf', PDF),
            fileName: 'a.pdf',
            mediaType: 'application/pdf',
            bytes: PDF.length,
          },
          {
            file: file('b.pdf', PDF),
            fileName: 'b.pdf',
            mediaType: 'application/pdf',
            bytes: PDF.length,
          },
        ],
        requested: false,
        posted: false,
        prefix: 'inv',
        onSettled: (v: boolean) => settled.push(v),
      },
      mocks: {
        'lib/useApi': {
          api: {
            view: async () => ({ sources: [], history: [] }),
            attachOwnSource: async (_tk: string, body: Any) => {
              sent.push(body.fileName);
              if (body.fileName !== 'a.pdf')
                return { draftedBy: 'Lan Nguyen', result: { changed: true } };
              // The first refused after the reset: the rest still go.
              await held;
              throw new ApiError(400, 'VALIDATION_ERROR', 'mismatch', {
                sourceCode: 'TYPE_MISMATCH',
              });
            },
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    });
    await waitFor(() => sent.length === 1);
    t.ok(part.text('inv-files-status').includes('a.pdf'), 'the first going');
    part.unmount();
    release();
    await settle();
    await new Promise((r) => setTimeout(r, 50));
    t.ok(
      await waitFor(() => sent.length === 2),
      'the second still sent: the saved draft gets every file chosen'
    );
    t.deepEqual(sent, ['a.pdf', 'b.pdf'], 'in order');
    t.deepEqual(settled, [false], 'and no "settled" for the old form');

    // The last file still going when the form is reset: its result, too,
    // is dropped: no "settled" for the old form.
    let releaseLast: () => void = () => undefined;
    const last = new Promise<void>((r) => (releaseLast = r));
    const settledLast: boolean[] = [];
    const one = await mountPage(path.join(components, 'SavedDraftFiles.vue'), {
      props: {
        schemaName: 'SalesInvoice',
        name: 'SINV-1002',
        files: [
          {
            file: file('c.pdf', PDF),
            fileName: 'c.pdf',
            mediaType: 'application/pdf',
            bytes: PDF.length,
          },
        ],
        requested: false,
        posted: false,
        prefix: 'inv',
        onSettled: (v: boolean) => settledLast.push(v),
      },
      mocks: {
        'lib/useApi': {
          api: {
            view: async () => ({ sources: [], history: [] }),
            attachOwnSource: async () => {
              await last;
              return { draftedBy: 'Lan Nguyen', result: { changed: true } };
            },
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    });
    await waitFor(() => settledLast.length === 1);
    one.unmount();
    releaseLast();
    await settle();
    await new Promise((r) => setTimeout(r, 50));
    t.deepEqual(settledLast, [false], 'the last one’s result dropped too');
  } finally {
    Object.assign(session, before);
  }
});

test('part 3 (Product/UX S3-1 of part 2): the confirmation lists the files the request signs: names and sizes, the hash muted', async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    const mount = (sourceFiles: Any[] | undefined) =>
      mountPage(path.join(components, 'OwnDraftActions.vue'), {
        props: {
          schemaName: 'PurchaseInvoice',
          name: 'PINV-1201',
          summary: 'Nong trai',
        },
        mocks: {
          'lib/useApi': {
            api: {
              approvalSettings: async () => ({
                settings: { requireSecondApprover: false },
              }),
              requestApproval: async () => ({
                approval: {
                  id: 'APR-0007',
                  status: 'pending',
                  schemaName: 'PurchaseInvoice',
                  name: 'PINV-1201',
                  contentHash: 'c'.repeat(64),
                  snapshot: {
                    schemaName: 'PurchaseInvoice',
                    name: 'PINV-1201',
                    ...(sourceFiles ? { sourceFiles } : {}),
                  },
                },
              }),
            },
            token: () => 'tk',
            handleError: String,
          },
        },
      });
    const two = await mount([
      row('hoa-don.pdf', hex('a'), { bytes: 2048 }),
      row('bang-ke.xml', hex('b'), {
        mediaType: 'application/xml',
        bytes: 512,
      }),
    ]);
    await waitFor(() => two.byTest('own-approve-post').length > 0);
    await two.click('own-approve-post');
    t.ok(
      await waitFor(() => two.byTest('own-confirm-file').length === 2),
      'two files'
    );
    const rows = two.byTest('own-confirm-file').map((n) => textOf(n));
    t.ok(
      rows[0].includes('hoa-don.pdf') &&
        rows[0].includes('PDF ·') &&
        !rows.join(' ').includes('application/') &&
        rows[0].includes(hex('a')) &&
        rows[1].includes('bang-ke.xml') &&
        rows[1].includes('XML ·'),
      'each: its name, type (sweep 12-19 item 28: PDF, XML, not the media type) and size, and its hash'
    );
    t.ok(
      two.before('own-confirm-files', 'own-confirm-reason'),
      'before the reason'
    );
    two.unmount();

    const none = await mount([]);
    await waitFor(() => none.byTest('own-approve-post').length > 0);
    await none.click('own-approve-post');
    t.ok(
      await waitFor(() => none.byTest('own-confirm-no-files').length === 1),
      'none: said'
    );
    t.equal(
      none.text('own-confirm-no-files'),
      tr('draft.confirm.noFiles'),
      'in words'
    );
    none.unmount();
  } finally {
    Object.assign(session, before);
  }
});

test('part 3: a posted record’s missing file: the owner or an approver puts it back, the same file only; never Remove; a viewer gets nothing', async (t) => {
  const before = { name: session.name, role: session.role };
  try {
    let same = false;
    const calls: Any[] = [];
    let files: Any[] = [row('hoa-don.pdf', hex('c'), { missing: true })];
    const mocks = {
      'lib/useApi': {
        api: {
          view: async () => ({ sources: files, history: [] }),
          putBackPostedSource: async (_tk: string, body: Any) => {
            calls.push(body);
            if (!same)
              throw new ApiError(400, 'VALIDATION_ERROR', 'not the same', {
                reason: 'NOT_THE_SAME_FILE',
                sha256: hex('c'),
              });
            files = [row('hoa-don.pdf', hex('c'))];
            return {
              putBackBy: body.putBackBy,
              result: { putBack: true, changed: false },
            };
          },
        },
        token: () => 'tk',
        handleError: String,
      },
    };
    const props = {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1100',
      posted: true,
      boxed: true,
    };

    session.name = 'Viet Le';
    session.role = 'viewer' as typeof session.role;
    const seen = await mountPage(path.join(components, 'SourceFiles.vue'), {
      props,
      mocks,
    });
    t.ok(
      await waitFor(() => seen.byTest('sources-viewer').length > 0),
      'a viewer: source files aren’t theirs to read'
    );
    t.equal(seen.byTest('source-put-back').length, 0, 'nothing to do');
    seen.unmount();

    session.name = 'Hoa Pham';
    session.role = 'approver' as typeof session.role;
    const card = await mountPage(path.join(components, 'SourceFiles.vue'), {
      props,
      mocks,
    });
    await waitFor(() => card.byTest('source-missing').length > 0);
    t.deepEqual(
      [
        card.byTest('source-put-back').length,
        card.byTest('source-remove').length,
        card.byTest('own-attach').length,
        card.text('source-missing-line'),
      ],
      [1, 0, 0, tr('ownFiles.missingPosted')],
      'an approver: Put the file back; no Remove, no Attach'
    );
    const back = card.one('own-put-back-picker')!;
    Object.defineProperty(back, 'click', { value: () => undefined });
    await card.click('source-put-back');
    await pickOn(back, [file('hoa-don-khac.pdf', PDF)]);
    t.deepEqual(
      [
        calls[0]?.putBackBy,
        calls[0]?.schemaName,
        calls[0]?.name,
        calls[0]?.fileName,
      ],
      ['Hoa Pham', 'PurchaseInvoice', 'PINV-1100', 'hoa-don.pdf'],
      'sent by who is signed in, under the row’s own name'
    );
    t.equal(
      card.text('source-error'),
      tr('ownFiles.refused.notSamePosted'),
      'other bytes: not the same file as the record names'
    );
    same = true;
    await card.click('source-put-back');
    await pickOn(back, [file('hoa-don.pdf', PDF)]);
    t.ok(
      await waitFor(() => card.byTest('source-missing').length === 0),
      'put back: no longer missing'
    );
    t.equal(
      card.text('posted-status'),
      tr('ownFiles.putBackAs', { file: 'hoa-don.pdf' }),
      'said'
    );
    card.unmount();
  } finally {
    Object.assign(session, before);
  }
});

/* ---- sweep 12-19 item 28: the #231 screens' focus, words and layout ---- */

/** document.querySelector's focus calls, while `fn` runs. */
async function focusCalls(fn: (focused: string[]) => Promise<void>) {
  const d = (globalThis as Any).document;
  const was = d.querySelector;
  const focused: string[] = [];
  d.querySelector = (sel: string) =>
    sel.startsWith('[data-test=')
      ? { focus: () => focused.push(sel) }
      : was.call(d, sel);
  try {
    await fn(focused);
  } finally {
    d.querySelector = was;
  }
}

test('sweep 12-19 item 28: short type names, put-back notes, file names compared trimmed', async (t) => {
  const { typeName, putBackPerson, putBackOf } = await import(
    '../src/lib/sources'
  );
  t.deepEqual(
    [
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'application/xml',
      'text/csv',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'application/zip',
    ].map(typeName),
    [
      'PDF',
      'PNG',
      'JPEG',
      'WebP',
      'XML',
      'CSV',
      'Excel',
      'Excel',
      'application/zip',
    ],
    'the types line’s names; any other type as it is'
  );
  const note =
    'put_back_source by human:Hoa Pham (approver): Put back on the posted record from a copy with the same SHA-256';
  t.deepEqual(
    [
      putBackPerson(note),
      putBackPerson('attach_source by books-agent: the supplier’s invoice'),
      putBackPerson(null),
    ],
    ['Hoa Pham (approver)', null, null],
    'a put-back’s person, nothing else'
  );
  const f = row('hoa-don.pdf', hex('c'));
  const back = (after: Any, at: string) => ({
    auditRecord: `put-back:${at}`,
    tool: 'put_back_source',
    kind: 'SourcePutBack',
    before: after,
    after,
    note,
    at,
  });
  const history = [
    back(f, '2026-07-01T01:00:00.000Z'),
    back(f, '2026-07-02T01:00:00.000Z'),
    back(row('other.pdf', hex('c')), '2026-07-03T01:00:00.000Z'),
    back(row('hoa-don.pdf', hex('d')), '2026-07-04T01:00:00.000Z'),
    {
      auditRecord: 'AUD-9',
      tool: 'attach_source',
      kind: 'SourceAttached',
      before: null,
      after: f,
      note,
      at: '2026-07-05T01:00:00.000Z',
    },
  ];
  t.equal(
    putBackOf(f, history)?.at,
    '2026-07-02T01:00:00.000Z',
    'the latest put-back of this very file: same name and hash, that kind only'
  );
  t.deepEqual(
    [
      freeFileName(' scan.pdf ', new Set(['scan.pdf'])),
      freeFileName('scan.pdf', new Set([' scan.pdf'])),
      freeFileName(' new.pdf', new Set(['scan.pdf'])),
    ],
    ['scan (2).pdf', 'scan (2).pdf', 'new.pdf'],
    'verifier v36 S4: names compared trimmed, as the server stores them'
  );
  const chips = addChips(addChips([], [file('scan.pdf', PDF, 1)]).chips, [
    file(' scan.pdf ', PDF, 2),
    file(' other.pdf', PDF, 3),
  ]);
  t.deepEqual(
    chips.chips.map((c) => [c.fileName, c.renamedFrom ?? null]),
    [
      ['scan.pdf', null],
      ['scan (2).pdf', ' scan.pdf '],
      ['other.pdf', null],
    ],
    'a chip: the trimmed name; only a clash is said as renamed'
  );
});

test('sweep 12-19 item 28 (verifier v38 S4-2, Product/UX p3 S4-1): the card says a put-back, and the short type, in each language', async (t) => {
  const { when } = await import('../src/lib/format');
  const before = { name: session.name, role: session.role, lang: session.lang };
  session.name = 'Hoa Pham';
  session.role = 'approver' as typeof session.role;
  const at = '2026-07-02T01:00:00.000Z';
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const card = await mountPage(path.join(components, 'SourceFiles.vue'), {
        props: {
          schemaName: 'PurchaseInvoice',
          name: 'PINV-1100',
          posted: true,
          boxed: true,
        },
        mocks: {
          'lib/useApi': {
            api: {
              view: async () => ({
                sources: [
                  row('hoa-don.pdf', hex('c')),
                  row('bang-ke.xlsx', hex('d'), {
                    mediaType:
                      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                  }),
                ],
                history: [
                  {
                    auditRecord: 'put-back:1',
                    tool: 'put_back_source',
                    kind: 'SourcePutBack',
                    before: row('hoa-don.pdf', hex('c')),
                    after: row('hoa-don.pdf', hex('c')),
                    note: 'put_back_source by human:Hoa Pham: Put back on the posted record from a copy with the same SHA-256',
                    at,
                  },
                ],
              }),
            },
            token: () => 'tk',
            handleError: String,
          },
        },
      });
      await waitFor(() => card.byTest('source-hash').length === 2);
      t.deepEqual(
        card.byTest('source-put-back-by').map((n) => textOf(n).trim()),
        [
          translate(lang, 'ownFiles.putBackAtBy', {
            who: 'Hoa Pham',
            at: when(at),
          }),
        ],
        `${lang}: one line, on the file put back, with who and when`
      );
      const types = card.byTest('source-type').map((n) => textOf(n).trim());
      t.ok(
        types[0].startsWith('PDF ·') &&
          types[1].startsWith('Excel ·') &&
          !types.join(' ').includes('application/'),
        `${lang}: PDF and Excel, not the media type`
      );
      t.notOk(card.text('sources').includes('human:'), `${lang}: no prefix`);
      card.unmount();
    }
  } finally {
    Object.assign(session, before);
  }
});

test('sweep 12-19 item 28 (Product/UX p2 S4-2): focus goes to the asked line, the waiting line, and the status line while files go', async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    // The draft's page: History says the name, not "human:".
    let view: Any = draftView('human:Lan Nguyen');
    const page = await mountPage(path.join(pages, 'DocumentPage.vue'), {
      route: '/doc/JournalEntry/JV-1001',
      props: { schemaName: 'JournalEntry', name: 'JV-1001' },
      mocks: {
        'lib/useApi': {
          api: {
            view: async (_tk: string, route: string) =>
              route.startsWith('document/')
                ? view
                : route.startsWith('sources/')
                ? { sources: [], history: [] }
                : { records: [] },
            approvalSettings: async () => ({
              settings: { requireSecondApprover: false },
            }),
            requestApproval: async (_tk: string, body: Any) => {
              view = draftView('human:Lan Nguyen', [approvalRow({})]);
              return {
                approval: {
                  id: 'APR-0001',
                  status: 'pending',
                  schemaName: 'JournalEntry',
                  name: body.name,
                  contentHash: 'c'.repeat(64),
                },
              };
            },
          },
          token: () => 'tk',
          handleError: String,
        },
      },
    });
    await waitFor(() => page.byTest('own-ask').length > 0);
    const history = page.text('doc-history');
    t.ok(
      history.includes(tr('history.by', { by: 'Lan Nguyen' })) &&
        !history.includes('human:'),
      'History: "by Lan Nguyen", no prefix'
    );
    await focusCalls(async (focused) => {
      await page.click('own-ask');
      await waitFor(() => page.byTest('own-waiting').length > 0);
      await settle(6);
      t.equal(
        focused.at(-1),
        '[data-test=own-waiting]',
        'asked from the draft’s page: the waiting line, once the draft is read again'
      );
    });
    t.equal(page.one('own-waiting')!.props.tabindex, '-1', 'it can take focus');
    page.unmount();

    // The form's actions: the asked line.
    const actions = await mountPage(
      path.join(components, 'OwnDraftActions.vue'),
      {
        props: { schemaName: 'JournalEntry', name: 'JV-1002', summary: 'x' },
        mocks: {
          'lib/useApi': {
            api: {
              approvalSettings: async () => ({
                settings: { requireSecondApprover: false },
              }),
              requestApproval: async () => ({
                approval: {
                  id: 'APR-0003',
                  status: 'pending',
                  schemaName: 'JournalEntry',
                  name: 'JV-1002',
                  contentHash: 'c'.repeat(64),
                },
              }),
            },
            token: () => 'tk',
            handleError: String,
          },
        },
      }
    );
    await waitFor(() => actions.byTest('own-ask').length > 0);
    await focusCalls(async (focused) => {
      await actions.click('own-ask');
      await waitFor(() => actions.byTest('own-asked').length > 0);
      await settle(4);
      t.equal(
        focused.at(-1),
        '[data-test=own-asked]',
        'the form: the asked line'
      );
    });
    t.equal(
      actions.one('own-asked')!.props.tabindex,
      '-1',
      'it can take focus'
    );
    actions.unmount();

    // Files after Save: the status line while they go, before any result.
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    await focusCalls(async (focused) => {
      const part = await mountPage(
        path.join(components, 'SavedDraftFiles.vue'),
        {
          props: {
            schemaName: 'JournalEntry',
            name: 'JV-1003',
            files: [
              {
                file: file('a.pdf', PDF),
                fileName: 'a.pdf',
                mediaType: 'application/pdf',
              },
            ],
            requested: false,
            posted: false,
            prefix: 'je',
          },
          mocks: {
            'lib/useApi': {
              api: {
                view: async () => ({ sources: [], history: [] }),
                attachOwnSource: async () => {
                  await held;
                  return { draftedBy: 'Lan Nguyen', result: { changed: true } };
                },
              },
              token: () => 'tk',
              handleError: String,
            },
          },
        }
      );
      await waitFor(() => focused.length > 0);
      t.deepEqual(
        [focused, part.text('je-files-status')],
        [
          ['[data-test=je-files-status]'],
          tr('ownFiles.sending', { n: 1, count: 1, file: 'a.pdf' }),
        ],
        'while the file goes: the status line has focus'
      );
      release();
      await waitFor(() => focused.length > 1);
      t.equal(
        focused.at(-1),
        '[data-test=je-files-status]',
        'and when it has gone, as before'
      );
      part.unmount();
    });
  } finally {
    Object.assign(session, before);
  }
});

test('sweep 12-19 item 28 (Product/UX p3 S4-2): the confirmation keeps the draft number whole', async (t) => {
  const before = { name: session.name, role: session.role };
  session.name = 'Lan Nguyen';
  session.role = 'owner' as typeof session.role;
  try {
    const actions = await mountPage(
      path.join(components, 'OwnDraftActions.vue'),
      {
        props: { schemaName: 'JournalEntry', name: 'JV-0318', summary: 'x' },
        mocks: {
          'lib/useApi': {
            api: {
              approvalSettings: async () => ({
                settings: { requireSecondApprover: false },
              }),
              requestApproval: async () => ({
                approval: {
                  id: 'APR-0004',
                  status: 'pending',
                  schemaName: 'JournalEntry',
                  name: 'JV-0318',
                  contentHash: 'c'.repeat(64),
                  snapshot: { schemaName: 'JournalEntry', name: 'JV-0318' },
                },
              }),
            },
            token: () => 'tk',
            handleError: String,
          },
        },
      }
    );
    await waitFor(() => actions.byTest('own-approve-post').length > 0);
    await actions.click('own-approve-post');
    await waitFor(() => actions.byTest('own-confirm-files').length > 0);
    const whole = mountedNodes()
      .flatMap((n) => allNodes(n))
      .filter(
        (n) => n.props.class === 'whitespace-nowrap' && textOf(n) === 'JV-0318'
      );
    t.ok(whole.length >= 1, 'JV-0318 in one unbroken piece in the title');
    actions.unmount();
  } finally {
    Object.assign(session, before);
  }
});
