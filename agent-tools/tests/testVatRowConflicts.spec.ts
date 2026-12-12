import { parseCsv } from 'models/bank/csv';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { parseVatList } from '../imports/vatInvoices';
import { invokeAgentTool } from '../invoke';
import { setupVnTestFyo } from './vnFixture';

const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const header =
  'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Tiền chưa thuế,Thuế suất,Thuế GTGT,Tiền tệ,Trạng thái';
function line(
  number: string,
  currency: string,
  status: string,
  rate = '10',
  taxId = '9900000888'
) {
  return [
    'TST',
    number,
    '01/09/2026',
    taxId,
    'Test',
    '100',
    rate + '%',
    rate,
    currency,
    status,
  ].join(',');
}
const list = (...rows: string[]) => [header, ...rows].join('\n');

test('VAT rows: preserve supplied values through blank continuation cells', (t) => {
  const rows = [
    line('007', '', ''),
    line('7', 'usd', 'Đã hủy', '8'),
    line('7', 'USD', 'Hủy', '5'),
  ];
  for (const order of [rows, [...rows].reverse()]) {
    const parsed = parseVatList(
      parseCsv(list(...order, line('7', 'VND', 'Gốc', '10', '9900000889')))
    );
    t.deepEqual(parsed.badRows, []);
    t.equal(parsed.invoices.length, 2, 'different tax codes remain separate');
    const first = parsed.invoices[0];
    t.deepEqual(
      [first.currency, first.kind, first.lines.length],
      ['USD', 'cancelled', 3]
    );
  }
  t.end();
});

test('VAT rows: conflicting currency and status refuse the file before filtering or creating records', async (t) => {
  const counts = () =>
    Promise.all(
      ['SalesInvoice', 'PurchaseInvoice', 'Party', 'AccountingLedgerEntry'].map(
        (name) => fyo.db.count(name)
      )
    );
  const before = await counts();
  let id = 0;
  for (const reversed of [false, true]) {
    const rows = [
      line('007', 'VND', 'Gốc'),
      line('8', 'VND', 'Gốc'),
      line('7', '', '', '5'),
      line('7', 'USD', 'Gốc', '8'),
      line('8', 'VND', 'Đã hủy', '8'),
    ];
    const content = list(
      line('9', 'VND', 'Gốc'),
      ...(reversed ? rows.reverse() : rows)
    );
    const parsed = parseVatList(parseCsv(content));
    t.deepEqual(
      parsed.badRows.map((r) => r.row),
      [3, 4, 5, 6, 7],
      'every row of each conflicting invoice'
    );
    for (const tool of ['import_purchase_invoices', 'import_sales_invoices']) {
      for (const dryRun of [true, false]) {
        try {
          await invokeAgentTool(fyo, tool, {
            agentId: 'vat-test',
            reason: 'synthetic VAT list',
            idempotencyKey: `vat-rows-${++id}`,
            layout: 'vat-list',
            account: tool === 'import_purchase_invoices' ? '64227' : '5113-05',
            content,
            dryRun,
          });
          t.fail(tool + ' accepted a conflicting file');
        } catch (error) {
          t.ok(
            error instanceof AgentToolError &&
              error.code === 'VALIDATION_ERROR',
            String(error)
          );
          const message = (error as Error).message;
          t.ok(message.includes('Nothing was saved.'));
          t.notOk(message.includes('Correct the series'));
          const currencyRows = reversed ? [4, 5, 7] : [3, 5, 6];
          const statusRows = [3, 4, 5, 6, 7].filter(
            (r) => !currencyRows.includes(r)
          );
          // task w1212 (ci1 item 19b): each invoice's sentence once, after
          // its rows; the English ending before the Vietnamese.
          t.ok(
            message.includes(
              `rows ${currencyRows.join(
                ', '
              )}: invoice TST/7 has conflicting currency.`
            ) &&
              message.includes(
                `rows ${statusRows.join(
                  ', '
                )}: invoice TST/8 has conflicting status.`
              ),
            'each invoice named once, with its rows'
          );
          t.equal(
            message.match(/has conflicting/g)?.length,
            2,
            'one sentence per invoice, not per row'
          );
          t.ok(
            message.indexOf('Nothing was saved.') <
              message.indexOf('Không có dữ liệu nào được lưu.'),
            'en before vi'
          );
        }
      }
    }
  }
  t.deepEqual(
    await counts(),
    before,
    'no parties, drafts or postings, including the unrelated valid invoice'
  );
});

test('VAT rows: both reasons survive on one invoice', (t) => {
  const parsed = parseVatList(
    parseCsv(list(line('1', 'EUR', 'Đã thay thế'), line('1', 'USD', 'Đã hủy')))
  );
  t.equal(parsed.badRows.length, 2);
  for (const issue of parsed.badRows)
    t.ok(/currency.*status/.test(issue.message));
  t.end();
});

test('VAT conflicts beyond the first ten rows are still actionable', async (t) => {
  const rows = Array.from({ length: 12 }, (_, i) =>
    line('015', i === 11 ? 'EUR' : 'VND', 'Gốc')
  );
  for (const mixed of [false, true]) {
    const content = list(...rows, ...(mixed ? [line('A2', 'VND', 'Gốc')] : []));
    try {
      await invokeAgentTool(fyo, 'import_purchase_invoices', {
        agentId: 'vat-test',
        reason: 'synthetic conflict list',
        idempotencyKey: mixed ? 'vat-mixed' : 'vat-long',
        layout: 'vat-list',
        content,
        account: '64227',
        dryRun: true,
      });
      t.fail('the file must be refused before drafting');
    } catch (error) {
      const message = (error as Error).message;
      t.ok(
        /rows [\d, ]*\b13: .*TST\/15.*currency/.test(message),
        'last conflict included'
      );
      t.ok(message.includes('loại tiền'));
      t.equal(
        message.includes('row 14: '),
        mixed,
        'any damaged identifier is included'
      );
      t.equal(
        message.includes('Correct the series'),
        mixed,
        'identifier instructions only accompany an identifier error'
      );
      t.ok(message.includes('Nothing was saved.'));
      // Verifier v1 S4: the Vietnamese too, with unreadable rows as well.
      t.ok(
        message.includes('Không có dữ liệu nào được lưu.'),
        `${mixed ? 'mixed' : 'conflicts only'}: said in Vietnamese too`
      );
    }
  }
});

closeTestFyo(fyo, __filename);
