/**
 * Issue 231: a journal entry linked to the Pacioli records it adjusts
 * (models/baseModels/JournalEntry/journalLinks.ts; the tools
 * create_draft_journal_entry `links` and set_journal_links; the readers
 * agent-tools/relatedRecords.ts).
 *
 * - Links are set on a draft, by the draft tool or set_journal_links (with
 *   an audit record), to posted or cancelled sales and purchase invoices,
 *   payments, journal entries and bank lines.
 * - Each refusal, with its code.
 * - Signed only when set: an entry without links signs no `links` key; a
 *   link changed after the request makes the approval stale.
 * - A posted entry keeps its links (tool and model).
 * - Readers: the entry's related records (linked, settled by a line, its
 *   bank line) and the linked record's "linked here"; a cancelled record
 *   reads as cancelled.
 *
 * A synthetic Vietnam company (VND, TT133); names and figures are made up.
 */
import { ModelNameEnum } from 'models/types';
import { journalEntriesLinkedTo } from 'models/baseModels/JournalEntry/journalLinks';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import {
  amountOf,
  describeRecord,
  linkCandidates,
  relatedRecordsOf,
} from '../relatedRecords';
import { serializeJournalEntry } from '../helpers';
import { postingContent } from 'models/posting/postingContent';
import { accountName, setupVnTestFyo } from './vnFixture';
import { createDraftJournalEntry } from '../tools/imports';
import { parseUnits } from '../decimal';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-issue-231-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const YEAR = new Date().getFullYear();
setupVnTestFyo(fyo, __filename, { fiscalYear: YEAR });

const CUSTOMER = 'Khách Hàng 231';
const ITEM = 'Dịch vụ 231';
const DATE = `${YEAR}-03-10`;
const SI = ModelNameEnum.SalesInvoice;
const JE = ModelNameEnum.JournalEntry;
let seq = 0;
const key = (what: string) => `issue-231-${what}-${++seq}-abcdefgh`;
const human = {
  decision: 'approve' as const,
  approverId: 'human-231',
  approverKind: 'human' as const,
  reason: 'checked',
};

const run = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: key(tool),
      agentId: 'agent-231',
      reason: 'issue 231 test',
      ...input,
    })
  ).result as Any;
const fails = (tool: string, input: Record<string, unknown>) =>
  run(tool, input).then(
    () => null,
    (e) => e as Any
  );
/** A read tool: no write fields. */
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const linkCode = (e: Any) =>
  e ? [e.code, e.details?.linkCode, e.details?.field] : null;

async function post(schemaName: string, name: string) {
  const req = await run('request_batch_approval', {
    documents: [{ schemaName, name }],
  });
  await decideBatch(fyo, req.batch.id, human, TOKEN);
  const out = await run('submit_batch', { batchId: req.batch.id });
  if (out.posted !== 1) throw new Error(JSON.stringify(out).slice(0, 600));
}

/** A sale of 1,000 to CUSTOMER, posted unless `draft`. */
async function sale(draft = false) {
  const doc = fyo.doc.getNewDoc(SI, { party: CUSTOMER, date: DATE }) as Any;
  await doc.append('items', {
    item: ITEM,
    quantity: 1,
    rate: fyo.pesa(1000),
  });
  await doc.sync();
  if (!draft) await post(SI, doc.name);
  return doc.name as string;
}

const LINES = () => [
  { account: '64227', debit: '300' },
  { account: '1111', credit: '300' },
];

async function draft(links?: { schemaName: string; name: string }[]) {
  return (
    await run('create_draft_journal_entry', {
      date: DATE,
      userRemark: 'Điều chỉnh 231',
      lines: LINES(),
      ...(links ? { links } : {}),
    })
  ).name as string;
}

async function content(name: string) {
  const req = await run('request_approval', { schemaName: JE, name });
  return {
    req,
    snapshot: (await read('get_approval', { id: req.approval.id })).snapshot,
  };
}

let posted = '';
let cancelledSale = '';
let bankLine = '';

test('setup: a customer, a service, a bank line', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      incomeAccount: accountName('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('BankStatement', {
      name: 'BS-231',
      account: accountName('1121'),
    })
    .sync();
  bankLine = 'BS-231-1';
  await fyo.doc
    .getNewDoc('BankStatementLine', {
      name: bankLine,
      statement: 'BS-231',
      account: accountName('1121'),
      date: DATE,
      amount: fyo.pesa(-300),
      counterparty: 'Ngân hàng 231',
      hash: 'h231',
    })
    .sync();
  posted = await sale();
  cancelledSale = await sale();
  const creq = await run('request_approval', {
    schemaName: SI,
    name: cancelledSale,
    action: 'cancel',
  });
  await decideApproval(fyo, creq.approval.id, human, TOKEN);
  await run('cancel_document', { schemaName: SI, name: cancelledSale });
  t.ok(posted && bankLine, `${posted}, ${bankLine}`);
});

test('a draft links posted and cancelled records; the read and the signed content name them, sorted', async (t) => {
  // Given out of order (v31: so the signing's sort is what orders them).
  const name = await draft([
    { schemaName: SI, name: posted },
    { schemaName: 'BankStatementLine', name: bankLine },
  ]);
  const doc = (await fyo.doc.getDoc(JE, name, {
    skipDocumentCache: true,
  })) as Any;
  t.deepEqual(
    (doc.links as Any[]).map((l) => [l.linkedType, l.linkedName]),
    [
      [SI, posted],
      ['BankStatementLine', bankLine],
    ],
    'stored as given'
  );
  const { snapshot } = await content(name);
  t.deepEqual(
    snapshot.links,
    [
      { linkedType: 'BankStatementLine', linkedName: bankLine },
      { linkedType: SI, linkedName: posted },
    ],
    'signed, sorted by type and name'
  );
});

test('signed only when set: an entry without links has no links key', async (t) => {
  const name = await draft();
  const { snapshot } = await content(name);
  t.equal(
    'links' in snapshot,
    false,
    'no links key: older approvals keep their hash'
  );
});

test('refused, each with its code', async (t) => {
  const draftSale = await sale(true);
  const many = Array.from({ length: 21 }, (_, i) => ({
    schemaName: SI,
    name: `SINV-X${i}`,
  }));
  t.deepEqual(
    linkCode(
      await fails('create_draft_journal_entry', {
        date: DATE,
        lines: LINES(),
        links: [{ schemaName: SI, name: draftSale }],
      })
    ),
    ['BUSINESS_RULE_VIOLATION', 'JOURNAL_LINK_DRAFT', 'links[0]'],
    'a draft invoice'
  );
  t.deepEqual(
    linkCode(
      await fails('create_draft_journal_entry', {
        date: DATE,
        lines: LINES(),
        links: [{ schemaName: SI, name: 'SINV-9999' }],
      })
    ),
    ['NOT_FOUND', 'JOURNAL_LINK_NOT_FOUND', 'links[0]'],
    'no such invoice'
  );
  t.deepEqual(
    linkCode(
      await fails('create_draft_journal_entry', {
        date: DATE,
        lines: LINES(),
        links: [
          { schemaName: SI, name: posted },
          { schemaName: SI, name: posted },
        ],
      })
    ),
    ['VALIDATION_ERROR', 'JOURNAL_LINK_TWICE', 'links[1]'],
    'the same record twice'
  );
  const e = await fails('create_draft_journal_entry', {
    date: DATE,
    lines: LINES(),
    links: many,
  });
  t.equal(e?.code, 'VALIDATION_ERROR', `more than 20: ${String(e?.message)}`);

  const self = await draft();
  t.deepEqual(
    linkCode(
      await fails('set_journal_links', {
        name: self,
        links: [{ schemaName: JE, name: self }],
      })
    ),
    ['VALIDATION_ERROR', 'JOURNAL_LINK_SELF', 'links[0]'],
    'the entry itself'
  );

  // A line settles the invoice: linking it again is refused.
  const settling = (
    await run('create_draft_journal_entry', {
      date: DATE,
      lines: [
        { account: '1111', debit: '1000' },
        {
          account: '131',
          credit: '1000',
          party: CUSTOMER,
          against: { schemaName: SI, name: posted },
        },
      ],
    })
  ).name;
  const settled = await fails('set_journal_links', {
    name: settling,
    links: [{ schemaName: SI, name: posted }],
  });
  t.deepEqual(
    linkCode(settled),
    ['BUSINESS_RULE_VIOLATION', 'JOURNAL_LINK_SETTLED_BY_LINE', 'links[0]'],
    `settled by a line: ${String(settled?.message)}`
  );

  // The entry's own bank line.
  const fromBank = await draft();
  await fyo.db.update('BankStatementLine', {
    name: bankLine,
    journalEntry: fromBank,
  });
  t.deepEqual(
    linkCode(
      await fails('set_journal_links', {
        name: fromBank,
        links: [{ schemaName: 'BankStatementLine', name: bankLine }],
      })
    ),
    ['BUSINESS_RULE_VIOLATION', 'JOURNAL_LINK_BANK_LINE', 'links[0]'],
    'its own bank line'
  );
  const related = await relatedRecordsOf(
    fyo,
    JE,
    fromBank,
    await fyo.doc.getDoc(JE, fromBank, { skipDocumentCache: true })
  );
  t.deepEqual(
    related.map((r) => [r.how, r.name]),
    [['bankLine', bankLine]],
    'its bank line still reads as related'
  );
  await fyo.db.update('BankStatementLine', {
    name: bankLine,
    journalEntry: null,
  });

  // A type the input doesn't take, through the model.
  const doc = (await fyo.doc.getDoc(JE, self, {
    skipDocumentCache: true,
  })) as Any;
  await doc.set('links', [{ linkedType: 'Item', linkedName: ITEM }]);
  const typeError = await doc.sync().then(
    () => null,
    (err: Any) => err
  );
  t.equal(typeError?.code, 'JOURNAL_LINK_TYPE', 'not a linkable type (model)');
});

test('set_journal_links: replaces, records, same list again changes nothing; a change after the request is stale', async (t) => {
  const name = await draft([{ schemaName: SI, name: posted }]);
  const { req } = await content(name);
  await decideApproval(fyo, req.approval.id, human, TOKEN);
  t.equal(
    (await read('get_approval', { id: req.approval.id })).effectiveStatus,
    'approved',
    'approved as linked'
  );
  const same = await run('set_journal_links', {
    name,
    links: [{ schemaName: SI, name: posted }],
  });
  t.deepEqual(
    [same.changed, same.auditRecord],
    [false, null],
    'the same list: changed false'
  );
  t.equal(
    (await read('get_approval', { id: req.approval.id })).effectiveStatus,
    'approved',
    'still approved'
  );
  const changed = await run('set_journal_links', {
    name,
    links: [
      { schemaName: SI, name: posted },
      { schemaName: SI, name: cancelledSale },
    ],
  });
  t.equal(changed.changed, true, 'changed');
  const audit = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind', 'before', 'after'],
    filters: { name: changed.auditRecord },
  })) as Any[];
  t.deepEqual(
    [
      audit[0]?.kind,
      JSON.parse(audit[0]?.before).length,
      JSON.parse(audit[0]?.after).length,
    ],
    ['JournalLinksChanged', 1, 2],
    'an audit record with before and after'
  );
  t.equal(
    (await read('get_approval', { id: req.approval.id })).effectiveStatus,
    'stale',
    'a link added after approval: stale'
  );
  const replaced = await run('set_journal_links', {
    name,
    links: [{ schemaName: SI, name: cancelledSale }],
  });
  t.deepEqual(
    replaced.links,
    [{ schemaName: SI, name: cancelledSale }],
    'a new list replaces the old one (it is not added to it)'
  );
  const submit = await fails('submit_document', { schemaName: JE, name });
  t.ok(submit, `the stale approval doesn't post: ${String(submit?.code)}`);
});

test('a posted entry keeps its links; readers: related and linked here, a cancelled record as cancelled', async (t) => {
  const name = await draft([
    { schemaName: SI, name: posted },
    { schemaName: SI, name: cancelledSale },
  ]);
  await post(JE, name);
  t.deepEqual(
    linkCode(await fails('set_journal_links', { name, links: [] })),
    ['CONFLICT', 'JOURNAL_LINKS_POSTED', 'name'],
    'the tool refuses'
  );
  const doc = (await fyo.doc.getDoc(JE, name, {
    skipDocumentCache: true,
  })) as Any;
  await doc.remove('links', 0);
  const err = await doc.sync().then(
    () => null,
    (e: Any) => e
  );
  t.equal(
    err?.code,
    'JOURNAL_LINKS_POSTED',
    `the model refuses: ${String(err?.name)} ${String(err?.message)}`
  );

  const related = await relatedRecordsOf(
    fyo,
    JE,
    name,
    await fyo.doc.getDoc(JE, name, { skipDocumentCache: true })
  );
  t.deepEqual(
    related.map((r) => [r.how, r.name, r.status, r.total, r.party]),
    [
      ['linked', posted, 'posted', '1000.00', CUSTOMER],
      ['linked', cancelledSale, 'cancelled', '1000.00', CUSTOMER],
    ],
    "the entry's related records, each as it is now"
  );
  t.ok(
    (await journalEntriesLinkedTo(fyo, SI, posted)).includes(name),
    'linked here: the entry, by name'
  );
  const here = await relatedRecordsOf(fyo, SI, posted);
  t.ok(
    here.some(
      (r) => r.how === 'linkedHere' && r.name === name && r.status === 'posted'
    ),
    `the invoice lists the entry as linked here: ${JSON.stringify(
      here.map((r) => r.name)
    )}`
  );
});

test("readers: a revaluation's line revalues, a held tax line is counted with its settling line", async (t) => {
  // In memory, as the entries would be read: no posting needed.
  const revaluation = fyo.doc.getNewDoc(JE, {
    entryType: 'Journal Entry',
    date: DATE,
    revaluationBasis: '{}',
    accounts: [
      {
        account: accountName('131'),
        party: CUSTOMER,
        debit: fyo.pesa(50),
        fxAdjustment: true,
        referenceType: SI,
        referenceName: posted,
      },
      { account: accountName('4131'), credit: fyo.pesa(50) },
    ],
  }) as Any;
  const revalued = await relatedRecordsOf(fyo, JE, 'JV-MEM-1', revaluation);
  t.deepEqual(
    revalued.map((r) => [r.how, r.name, r.line, r.settled]),
    [['revalues', posted, 1, undefined]],
    'revalues, on its line, settling nothing'
  );
  const settling = fyo.doc.getNewDoc(JE, {
    entryType: 'Journal Entry',
    date: DATE,
    accounts: [
      { account: accountName('1111'), debit: fyo.pesa(1000) },
      {
        account: accountName('131'),
        party: CUSTOMER,
        credit: fyo.pesa(1000),
        referenceType: SI,
        referenceName: posted,
      },
      {
        account: accountName('1111'),
        debit: fyo.pesa(10),
        heldTaxOfType: SI,
        heldTaxOf: posted,
      },
      {
        account: accountName('1111'),
        credit: fyo.pesa(10),
        heldTaxOfType: SI,
        heldTaxOf: posted,
      },
    ],
  }) as Any;
  const settled = await relatedRecordsOf(fyo, JE, 'JV-MEM-2', settling);
  t.deepEqual(
    settled.map((r) => [r.how, r.name, r.line, r.settled]),
    [['settles', posted, 2, '1000.00']],
    'one row for the invoice: its held tax lines go with it'
  );
});

test("L-2: Frappe's old attachment field stays out of every read: the signed content, the agent's read, the related records", async (t) => {
  const name = await draft([{ schemaName: SI, name: posted }]);
  await fyo.db.update(JE, {
    name,
    attachment: { name: 'old.png', type: 'image/png', data: 'x' } as Any,
  });
  const doc = await fyo.doc.getDoc(JE, name, { skipDocumentCache: true });
  t.equal(
    (doc.attachment as Any)?.name,
    'old.png',
    'the old field holds a file (so the check below means something)'
  );
  const reads = JSON.stringify([
    postingContent(doc),
    await serializeJournalEntry(fyo, doc),
    await relatedRecordsOf(fyo, JE, name, doc),
  ]);
  t.equal(
    reads.includes('old.png') || reads.includes('"attachment"'),
    false,
    'not in any of them'
  );
});

test('verdict v31: the model holds 20 and trims; a reconciled linked bank line is listed once', async (t) => {
  // More than 20 through the model (the tool's input stops 21 first).
  const many = await draft();
  const doc = (await fyo.doc.getDoc(JE, many, {
    skipDocumentCache: true,
  })) as Any;
  for (let i = 0; i < 21; i++)
    await doc.append('links', { linkedType: SI, linkedName: `SINV-M${i}` });
  const tooMany = await doc.sync().then(
    () => null,
    (e: Any) => e
  );
  t.equal(tooMany?.code, 'JOURNAL_LINK_TOO_MANY', 'the model refuses a 21st');

  // A name with spaces around, through the model: stored and signed trimmed.
  const spaced = await draft();
  const sdoc = (await fyo.doc.getDoc(JE, spaced, {
    skipDocumentCache: true,
  })) as Any;
  await sdoc.append('links', { linkedType: SI, linkedName: `  ${posted} ` });
  await sdoc.sync();
  const stored = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryLink, {
    fields: ['linkedName'],
    filters: { parent: spaced },
  })) as Any[];
  t.deepEqual(
    [
      stored.map((r) => r.linkedName),
      (await journalEntriesLinkedTo(fyo, SI, posted)).includes(spaced),
    ],
    [[posted], true],
    'trimmed: found as linked here'
  );

  // Linked while a draft, posted, then reconciled to the same bank line.
  const name = await draft([
    { schemaName: 'BankStatementLine', name: bankLine },
  ]);
  await post(JE, name);
  await fyo.db.update('BankStatementLine', {
    name: bankLine,
    journalEntry: name,
  });
  const related = await relatedRecordsOf(
    fyo,
    JE,
    name,
    await fyo.doc.getDoc(JE, name, { skipDocumentCache: true })
  );
  t.deepEqual(
    related.map((r) => [r.how, r.name]),
    [['linked', bankLine]],
    'once, as linked (the signed row)'
  );
  await fyo.db.update('BankStatementLine', {
    name: bankLine,
    journalEntry: null,
  });
});

test("lead, verdict v33 S4: issue 221's correction names its invoice once: a 'corrects' row both ways, and the same invoice isn't linked", async (t) => {
  const SUPPLIER = 'Nhà cung cấp 231';
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: SUPPLIER,
      role: 'Supplier',
      defaultAccount: accountName('331'),
    })
    .sync();
  const purchase = async () => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
      party: SUPPLIER,
      date: DATE,
    }) as Any;
    await doc.append('items', { item: ITEM, quantity: 1, rate: fyo.pesa(400) });
    await doc.sync();
    await post(ModelNameEnum.PurchaseInvoice, doc.name);
    return doc.name as string;
  };
  const corrected = await purchase();
  const other = await purchase();
  // As draft_receipt_discount_correction drafts it (its own spec,
  // testReceiptDiscountApproval221, makes a real one).
  const correction = await createDraftJournalEntry(fyo, {
    date: DATE,
    referenceNumber: null,
    referenceDate: null,
    userRemark: 'Điều chỉnh chiết khấu 231',
    discountCorrectionOf: corrected,
    lines: [
      { account: accountName('64227'), amount: parseUnits('5')! },
      { account: accountName('1111'), amount: -parseUnits('5')! },
    ],
  } as Any);

  const refused = await fails('set_journal_links', {
    name: correction,
    links: [{ schemaName: ModelNameEnum.PurchaseInvoice, name: corrected }],
  });
  t.deepEqual(
    linkCode(refused),
    ['BUSINESS_RULE_VIOLATION', 'JOURNAL_LINK_CORRECTS', 'links[0]'],
    'the invoice it corrects is refused, with its code'
  );
  const set = await run('set_journal_links', {
    name: correction,
    links: [{ schemaName: ModelNameEnum.PurchaseInvoice, name: other }],
  });
  t.equal(set.changed, true, 'another purchase invoice may be linked');

  const doc = await fyo.doc.getDoc(JE, correction, { skipDocumentCache: true });
  t.deepEqual(
    (await relatedRecordsOf(fyo, JE, correction, doc)).map((r) => [
      r.how,
      r.name,
    ]),
    [
      ['linked', other],
      ['corrects', corrected],
    ],
    'the entry: its link, then the invoice it corrects'
  );
  t.deepEqual(
    (await relatedRecordsOf(fyo, ModelNameEnum.PurchaseInvoice, corrected)).map(
      (r) => [r.how, r.name, r.status]
    ),
    [['correctedBy', correction, 'draft']],
    'the invoice: the entry correcting it'
  );
  t.deepEqual(
    (await relatedRecordsOf(fyo, ModelNameEnum.PurchaseInvoice, other)).map(
      (r) => [r.how, r.name]
    ),
    [['linkedHere', correction]],
    'the other invoice: linked here, not corrected'
  );
});

test('verdict v34 S2: the picker finds posted records by amount, as stored: an invoice, a purchase invoice, a payment, a bank line either way round', async (t) => {
  const names = async (type: string, q: string) =>
    (await linkCandidates(fyo, type, q)).map((r) => r.name);
  for (const q of ['1000', '1,000', '1000.00', ' 1 000 '])
    t.ok((await names(SI, q)).includes(posted), `a sale of 1,000 by "${q}"`);
  t.notOk(
    (await names(SI, '1000')).includes(cancelledSale),
    'not the cancelled one'
  );
  t.deepEqual(await names(SI, '999'), [], 'another figure: none');
  t.ok(
    (await names(ModelNameEnum.PurchaseInvoice, '400')).length >= 2,
    'the purchases of 400'
  );
  const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: CUSTOMER,
    date: DATE,
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: accountName('131'),
    paymentAccount: accountName('1111'),
    amount: fyo.pesa(250),
  }) as Any;
  await pay.sync();
  t.deepEqual(
    await names(ModelNameEnum.Payment, '250'),
    [],
    'a draft payment: none'
  );
  await post(ModelNameEnum.Payment, pay.name);
  t.deepEqual(
    await names(ModelNameEnum.Payment, '250'),
    [pay.name],
    'posted: found'
  );
  for (const q of ['300', '-300'])
    t.deepEqual(
      await names('BankStatementLine', q),
      [bankLine],
      `the bank line of -300 by "${q}"`
    );
});

test('verdict v34 S4-2: the picker gives at most its limit; an entry row gives its remark, first line, cut at 80', async (t) => {
  t.equal((await linkCandidates(fyo, JE, '', 1)).length, 1, 'limit 1');
  t.ok((await linkCandidates(fyo, JE, '')).length > 1, 'more without it');
  const long = 'Trích trước chi phí '.repeat(8).trim();
  const je = (
    await run('create_draft_journal_entry', {
      date: DATE,
      userRemark: `${long}\nDòng thứ hai`,
      lines: LINES(),
    })
  ).name as string;
  const row = await describeRecord(fyo, JE, je, 'linked');
  t.equal(row.remark?.length, 80, '80 characters');
  t.ok(
    row.remark?.endsWith('…') && !row.remark.includes('Dòng thứ hai'),
    row.remark ?? ''
  );
  const short = await describeRecord(fyo, JE, await draft(), 'linked');
  t.equal(short.remark, 'Điều chỉnh 231', 'a short remark as it is');
});

test("part 2 (lead): an amount read either way: '1,000,000.50' and Vietnamese '1.000.000,50'", async (t) => {
  const cases: [string, string | null][] = [
    ['1000000', '1000000'],
    ['1,000,000', '1000000'],
    ['1.000.000', '1000000'],
    [' 1 000 000 ', '1000000'],
    ['1.000', '1000'],
    ['1,000', '1000'],
    ['1.000.000,50', '1000000.50'],
    ['1,000,000.50', '1000000.50'],
    ['1.5', '1.5'],
    ['12,5', '12.5'],
    ['-300', '-300'],
    ['-1.000', '-1000'],
    ['1.00.0', null],
    ['1,00,000', null],
    ['abc', null],
    ['', null],
  ];
  t.deepEqual(
    cases.map(([q]) => amountOf(q)),
    cases.map(([, want]) => want),
    cases.map(([q, want]) => `${q} → ${want}`).join('; ')
  );
  const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: CUSTOMER,
    date: DATE,
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: accountName('131'),
    paymentAccount: accountName('1111'),
    amount: fyo.pesa(1_000_000),
  }) as Any;
  await pay.sync();
  await post(ModelNameEnum.Payment, pay.name);
  for (const q of ['1.000.000', '1,000,000', '1 000 000', '1000000'])
    t.deepEqual(
      (await linkCandidates(fyo, ModelNameEnum.Payment, q)).map((r) => r.name),
      [pay.name],
      `a payment of 1,000,000 by "${q}"`
    );
  t.ok(
    (await linkCandidates(fyo, SI, '1.000')).some((r) => r.name === posted),
    'the sale of 1,000 by "1.000"'
  );
});

test("sweep 12-19 item 39 (lead D8): with the page's language, one mark before three digits reads as that language writes numbers", async (t) => {
  const cases: [string, string | null, string | null, string | null][] = [
    // typed, en, vi, pl
    ['1.000', '1.000', '1000', '1000'],
    ['1,000', '1000', '1.000', '1.000'],
    ['-1.000', '-1.000', '-1000', '-1000'],
    ['123,456', '123456', '123.456', '123.456'],
    ['1.000.000', '1000000', '1000000', '1000000'],
    ['1,000,000', '1000000', '1000000', '1000000'],
    ['1.000,5', '1000.5', '1000.5', '1000.5'],
    ['1,000.5', '1000.5', '1000.5', '1000.5'],
    ['12,5', '12.5', '12.5', '12.5'],
    ['1.5', '1.5', '1.5', '1.5'],
    ['1000.000', '1000.000', '1000.000', '1000.000'],
    [' 1 000 ', '1000', '1000', '1000'],
    ['1.00.0', null, null, null],
  ];
  for (const [i, lang] of (['en', 'vi', 'pl'] as const).entries())
    t.deepEqual(
      cases.map(([q]) => amountOf(q, lang)),
      cases.map((c) => c[i + 1]),
      `${lang}: ${cases.map((c) => `${c[0]} → ${c[i + 1]}`).join('; ')}`
    );
  t.deepEqual(
    ['1.000', '1,000', '123,456'].map((q) => amountOf(q)),
    ['1000', '1000', '123456'],
    'without a language (an agent): as before'
  );

  // Through the route the picker reads.
  const one = fyo.doc.getNewDoc(SI, { party: CUSTOMER, date: DATE }) as Any;
  await one.append('items', { item: ITEM, quantity: 1, rate: fyo.pesa(1) });
  await one.sync();
  await post(SI, one.name);
  const million = fyo.doc.getNewDoc(SI, { party: CUSTOMER, date: DATE }) as Any;
  await million.append('items', {
    item: ITEM,
    quantity: 1,
    rate: fyo.pesa(1_000_000),
  });
  await million.sync();
  await post(SI, million.name);
  const found = async (q: string, lang?: string) => {
    const r = (await handleViewRequest(
      {
        method: 'GET',
        route: 'link-candidates' as Any,
        params: { schemaName: SI },
        query: { q, ...(lang ? { lang } : {}) },
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
    if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
    return (r.payload.records as { name: string }[]).map((x) => x.name);
  };
  // Which of the two sales (1,000 and 1.00) each search finds.
  const which = async (q: string, lang?: string) => {
    const names = await found(q, lang);
    return [names.includes(posted), names.includes(one.name)];
  };
  t.deepEqual(
    {
      viDot: await which('1.000', 'vi'),
      plDot: await which('1.000', 'pl'),
      enDot: await which('1.000', 'en'),
      viComma: await which('1,000', 'vi'),
      enComma: await which('1,000', 'en'),
      agentDot: await which('1.000'),
    },
    {
      viDot: [true, false],
      plDot: [true, false],
      enDot: [false, true],
      viComma: [false, true],
      enComma: [true, false],
      agentDot: [true, false],
    },
    '[1,000 sale, 1.00 sale]: vi and pl "1.000" find the 1,000 one, en the 1.00 one; "1,000" the other way round; no lang as before'
  );
  t.deepEqual(
    await found('1.000.000', 'vi'),
    [million.name],
    'vi "1.000.000" finds the 1,000,000 sale'
  );
  const bad = (await handleViewRequest(
    {
      method: 'GET',
      route: 'link-candidates' as Any,
      params: { schemaName: SI },
      query: { q: '1.000', lang: 'de' },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number };
  t.equal(bad.status, 400, 'a language the pages don’t have is refused');
});

test('verdict v35 S4: the limit holds when one record is found by number and another by its remark', async (t) => {
  const make = async (userRemark: string) => {
    const name = (
      await run('create_draft_journal_entry', {
        date: DATE,
        userRemark,
        lines: LINES(),
      })
    ).name as string;
    await post(JE, name);
    return name;
  };
  const first = await make('Bút toán gốc 231');
  const second = await make(`Điều chỉnh của ${first}`);
  const all = (await linkCandidates(fyo, JE, first)).map((r) => r.name);
  t.deepEqual(
    all.slice().sort(),
    [first, second].sort(),
    'both, without a limit'
  );
  t.equal((await linkCandidates(fyo, JE, first, 1)).length, 1, 'limit 1: one');
});

closeTestFyo(fyo, __filename);
