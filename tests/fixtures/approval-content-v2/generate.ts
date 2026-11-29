/**
 * Builds tests/fixtures/approval-content-v2/approval-content-v2.books.db: a
 * synthetic VND company (TT133) whose approvals and approval batches were
 * requested with the posting content of master c4911cea: shape 2, invoice
 * lines with `description`, before #50/#51/#15/#16 added the unit, pricing,
 * address, coupon and loyalty fields (models/posting/postingContent.ts).
 * The customer, the supplier and the company have addresses, so the fields
 * added since hold values when the drafts are read now.
 *
 * It must run against the tree of commit c4911cea, not the current one
 * (a copy of node_modules, never a link to another checkout's):
 *
 *   mkdir <src> && git archive c4911cea | tar -x -C <src>
 *   cp -c -R node_modules <src>/node_modules
 *   cp tests/fixtures/approval-content-v2/generate.ts <src>/
 *   (cd <src> && IS_TEST=true ./scripts/runner.sh generate.ts <out.books.db>)
 *
 * It prints each draft's content hash at that commit; the test pins them.
 *
 * Contents, as approval-content-v1 (all dated 2026-10-xx; approver token
 * APPROVER_TOKEN below):
 * - SINV-1001 (2 lines), PINV-1001 (2 lines): batch APB-0001, pending.
 * - SINV-1002 (1 line), SINV-1003 (2 lines): batch APB-0002, approved.
 * - SINV-1004 (2 lines): a single approval, approved.
 * - SINV-1005 (1 line): a single approval, pending.
 * - SINV-1006 (2 lines): a single approval, approved (its rate is edited
 *   in the test: must go stale).
 * - SINV-1007 (1 line): posted on its approval, then a cancel approval,
 *   approved and not carried out.
 * All names and figures are made up (shared rule 9).
 */
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import { postingContentHash } from 'models/posting/postingContent';
import setupInstance from 'setup/setupInstance';
import { decideApproval } from 'agent-tools/approvals';
import { decideBatch } from 'agent-tools/batches';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';

export const APPROVER_TOKEN = 'fixture-approver-token-acv2-0123456789';
const ITEM = 'Hàng hóa, dịch vụ bán ra';

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error('usage: generate.ts <out.books.db>');
  if (fs.existsSync(out)) throw new Error(`${out} exists`);
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;

  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerPostingGate(fyo, approvalsPostingGate);
  await setupInstance(
    out,
    {
      logo: null,
      companyName: 'Công ty TNHH Duyệt Thử Hai',
      country: 'Vietnam',
      fullname: 'Người Thử',
      email: 'test@example.com',
      bankName: 'Ngân hàng Mẫu',
      currency: 'VND',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Vietnam - Hệ thống tài khoản TT133',
    },
    fyo
  );

  const byCode = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as { name: string; accountNumber: string | null }[]) {
    if (r.accountNumber) byCode.set(r.accountNumber, r.name);
  }
  const code = (c: string) => byCode.get(c)!;

  let seq = 0;
  const who = { agentId: 'fixture-agent', reason: 'approval content fixture' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const run = async (
    tool: string,
    input: Record<string, unknown>
  ): Promise<any> =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `acv2-${tool}-${++seq}`,
        ...who,
        ...input,
      })
    ).result;
  const approve = {
    decision: 'approve' as const,
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };

  await run('create_party', { name: 'KH Mẫu A', role: 'Customer' });
  await run('create_party', { name: 'NCC Mẫu B', role: 'Supplier' });
  // Addresses (made up): read now, they fill #50's fields on the drafts.
  await run('set_party_contact', {
    party: 'KH Mẫu A',
    address: {
      addressLine1: '12 Đường Thử Nghiệm',
      city: 'Hà Nội',
      country: 'Vietnam',
    },
  });
  await run('set_party_contact', {
    party: 'NCC Mẫu B',
    address: {
      addressLine1: '34 Phố Mẫu',
      city: 'Đà Nẵng',
      country: 'Vietnam',
    },
  });
  await run('set_company_contact', {
    address: {
      addressLine1: '56 Đại Lộ Giả Định',
      city: 'Thành phố Hồ Chí Minh',
      country: 'Vietnam',
    },
  });
  await run('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Product',
    incomeAccount: code('5111'),
    expenseAccount: code('632'),
    tax: null,
  });
  const line = (description: string, quantity: number, rate: string) => ({
    item: ITEM,
    description,
    quantity,
    rate,
    tax: null,
  });
  // Drafts made through the models, as the e-invoice import makes them: one
  // generic item on every line, told apart by the description. (The agent
  // tools refuse an item twice on one draft.)
  const draft = async (
    schemaName: 'SalesInvoice' | 'PurchaseInvoice',
    date: string,
    lines: ReturnType<typeof line>[]
  ) => {
    const sales = schemaName === 'SalesInvoice';
    const doc = fyo.doc.getNewDoc(schemaName, { date });
    await doc.set('party', sales ? 'KH Mẫu A' : 'NCC Mẫu B');
    // After the party: its formula resets the account.
    await doc.set('account', code(sales ? '131' : '331'));
    for (const l of lines) {
      await doc.append('items', {
        item: l.item,
        account: code(sales ? '5111' : '632'),
        description: l.description,
        quantity: l.quantity,
        rate: fyo.pesa(l.rate),
      });
    }
    await doc.sync();
    return doc.name as string;
  };
  const sale = (date: string, lines: ReturnType<typeof line>[]) =>
    draft('SalesInvoice', date, lines);

  const s1 = await sale('2026-10-01', [
    line('Bút bi xanh (hộp 10)', 3, '45000'),
    line('Giấy A4 (ram)', 5, '62000'),
  ]);
  const p1 = await draft('PurchaseInvoice', '2026-10-02', [
    line('Mực in đen', 2, '180000'),
    line('Kẹp giấy (hộp)', 10, '8500'),
  ]);
  const s2 = await sale('2026-10-03', [line('Sổ tay bìa cứng', 4, '35000')]);
  const s3 = await sale('2026-10-04', [
    line('Bút dạ quang (vỉ 4)', 2, '28000'),
    line('Băng keo trong', 6, '12000'),
  ]);
  const s4 = await sale('2026-10-05', [
    line('Bìa hồ sơ (xấp 20)', 1, '55000'),
    line('Ghim bấm số 10', 12, '4000'),
  ]);
  const s5 = await sale('2026-10-06', [line('Thước kẻ 30 cm', 8, '9000')]);
  const s6 = await sale('2026-10-07', [
    line('Máy tính bỏ túi', 1, '250000'),
    line('Pin AA (vỉ 2)', 3, '15000'),
  ]);
  // Posted, then a cancel approval approved (not carried out): a shape-2
  // cancel snapshot.
  const s7 = await sale('2026-10-08', [line('Đèn bàn LED', 1, '320000')]);

  const b1 = await run('request_batch_approval', {
    documents: [
      { schemaName: 'SalesInvoice', name: s1 },
      { schemaName: 'PurchaseInvoice', name: p1 },
    ],
  });
  const b2 = await run('request_batch_approval', {
    documents: [
      { schemaName: 'SalesInvoice', name: s2 },
      { schemaName: 'SalesInvoice', name: s3 },
    ],
  });
  await decideBatch(fyo, b2.batch.id, approve, APPROVER_TOKEN);
  for (const [name, decide] of [
    [s4, true],
    [s5, false],
    [s6, true],
  ] as const) {
    const req = await run('request_approval', {
      schemaName: 'SalesInvoice',
      name,
    });
    if (decide)
      await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  }

  const post7 = await run('request_approval', {
    schemaName: 'SalesInvoice',
    name: s7,
  });
  await decideApproval(fyo, post7.approval.id, approve, APPROVER_TOKEN);
  await run('submit_document', { schemaName: 'SalesInvoice', name: s7 });
  const cancel7 = await run('request_approval', {
    schemaName: 'SalesInvoice',
    name: s7,
    action: 'cancel',
  });
  await decideApproval(fyo, cancel7.approval.id, approve, APPROVER_TOKEN);
  console.log(`cancel\t${s7}\t${cancel7.approval.id}`);

  for (const [schemaName, name] of [
    ['SalesInvoice', s1],
    ['PurchaseInvoice', p1],
    ['SalesInvoice', s2],
    ['SalesInvoice', s3],
    ['SalesInvoice', s4],
    ['SalesInvoice', s5],
    ['SalesInvoice', s6],
  ]) {
    const doc = await fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    });
    console.log(`${schemaName}\t${name}\t${postingContentHash(doc)}`);
  }
  console.log(`batches\t${b1.batch.id}\t${b2.batch.id}`);
  await fyo.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
