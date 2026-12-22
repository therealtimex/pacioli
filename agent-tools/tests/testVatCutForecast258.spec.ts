/**
 * Issue 258: a cash forecast made on 21/12/2026 across the year end still
 * counts a recurring sale at 8 % VAT in 2027: the refusal is the draft
 * tools' alone, never the preview's. Nothing here needs the change, so the
 * same file passes on the code before it. Synthetic (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = (tool: string, input: Record<string, unknown>) =>
  invokeAgentTool(fyo, tool, {
    idempotencyKey: `vat-cut-forecast-258-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử dự báo tiền',
    ...input,
  });

test('a forecast across the year end counts the 8 % sales of 2027', async (t) => {
  await write('create_party', { name: 'Khách Mẫu', role: 'Customer' });
  await write('create_item', {
    name: 'Bàn 8',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    rate: '1000000',
    tax: 'VAT-8-OUT',
  });
  await write('create_recurring_template', {
    name: 'Thuê thiết bị',
    documentType: 'SalesInvoice',
    body: {
      party: 'Khách Mẫu',
      items: [
        { item: 'Bàn 8', quantity: 1, rate: '1000000', tax: 'VAT-8-OUT' },
      ],
    },
    frequency: 'monthly',
    dayOfMonth: 28,
    startDate: '2026-12-28',
  });
  const r = (
    await invokeAgentTool(fyo, 'get_cash_forecast', {
      asOf: '2026-12-21',
      horizon: '13weeks',
    })
  ).result as Any;
  t.deepEqual(
    r.rows.flatMap((w: Any) =>
      w.receipts.items
        .filter((i: Any) => i.source === 'recurring')
        .map((i: Any) => [i.referenceName, i.expected, Number(i.amount)])
    ),
    [
      ['Thuê thiết bị', '2026-12-28', 1080000],
      ['Thuê thiết bị', '2027-01-28', 1080000],
      ['Thuê thiết bị', '2027-02-28', 1080000],
    ],
    'December, January and February, each with its 8 %'
  );
  t.deepEqual(r.recurring.wouldNotDraft, [], 'none left out');
  t.end();
});

closeTestFyo(fyo, __filename);
