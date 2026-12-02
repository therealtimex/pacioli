/**
 * #46 P0 (lead tools-task r43): a VAT purchase invoice's tax row takes its
 * template's account as the company's books hold it now. The import kept
 * a module-level cache by template name, so in one process company B got
 * company A's account for "VAT-10-IN", and within one company a template
 * edited after a first lookup kept its old account.
 *
 * Two synthetic VND companies in one process (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { serialized } from '../invoke';
import {
  draftPurchaseVatInvoice,
  PurchaseVatInvoiceInput,
} from '../tools/vatInvoiceImports';
import { accountName, setupVnTestFyo } from './vnFixture';

let seq = 0;
const a = getTestFyo();
setupVnTestFyo(a, `${__filename}-A`, { fiscalYear: 2026, subAccounts: false });
const b = getTestFyo();
setupVnTestFyo(b, `${__filename}-B`, { fiscalYear: 2026, subAccounts: false });

const invoice = (
  number: string,
  rate: string,
  net: string,
  vat: string
): PurchaseVatInvoiceInput => ({
  vendor: { taxId: '0109990090', name: 'Nhà cung cấp Hai Sổ' },
  series: '1C26TVT',
  number,
  date: '2026-06-10',
  account: '6422',
  lines: [{ rate, net, vat }],
});
const draft = (fyo: Fyo, input: PurchaseVatInvoiceInput) =>
  serialized(() =>
    withDbTransaction(fyo, () =>
      draftPurchaseVatInvoice(fyo, input, {
        agentId: 'vat-agent',
        key: `vat-template-${++seq}`,
      })
    )
  );
const taxAccounts = async (fyo: Fyo, name: string) =>
  (
    ((
      await fyo.doc.getDoc('PurchaseInvoice', name, { skipDocumentCache: true })
    ).taxes as Doc[]) ?? []
  ).map((r) => r.account as string);
/**
 * The template's account as the company's books hold it. The tools don't
 * change a Vietnam pack template (update_tax_template refuses it), so the
 * test sets the row through the Tax model, as a book that differs would
 * have it.
 */
async function setTemplate(fyo: Fyo, template: string, account: string) {
  const tax = await fyo.doc.getDoc('Tax', template);
  const row = (tax.details as Doc[])[0];
  await row.set('account', account);
  await tax.sync();
}

test("two companies: each invoice takes its own company's template account", async (t) => {
  // Company B's input VAT at 10% goes to 1332; A's stays 1331.
  await setTemplate(b, 'VAT-10-IN', accountName('1332'));
  const inA = await draft(a, invoice('1', '10', '1000000', '100000'));
  const inB = await draft(b, invoice('1', '10', '1000000', '100000'));
  t.deepEqual(
    [
      await taxAccounts(a, inA.draft.name),
      await taxAccounts(b, inB.draft.name),
    ],
    [[accountName('1331')], [accountName('1332')]],
    "A's on 1331, B's on its own 1332, though A looked VAT-10-IN up first"
  );
});

test('one company: a template edited after a first lookup is read anew', async (t) => {
  // A lookup that leaves the template unused: the draft is rolled back.
  const rolledBack = await serialized(() =>
    withDbTransaction(a, async () => {
      await draftPurchaseVatInvoice(a, invoice('2', '8', '500000', '40000'), {
        agentId: 'vat-agent',
        key: `vat-template-${++seq}`,
      });
      throw new Error('refused later in the call');
    })
  ).catch((e: Error) => e.message);
  t.equal(
    rolledBack,
    'refused later in the call',
    'the first call rolled back'
  );
  await setTemplate(a, 'VAT-8-IN', accountName('1332'));
  const next = await draft(a, invoice('3', '8', '500000', '40000'));
  t.deepEqual(
    await taxAccounts(a, next.draft.name),
    [accountName('1332')],
    'the invoice takes the edited account'
  );
});

test('a template with no account row: NOT_FOUND naming it (agent-dev, lead r45)', async (t) => {
  // VAT-5-IN is unused in A: deleted, as an emptied or removed template.
  await (await a.doc.getDoc('Tax', 'VAT-5-IN')).delete();
  const refused = await draft(a, invoice('4', '5', '200000', '10000')).catch(
    (e: { code?: string; message: string; details?: { field?: string } }) => e
  );
  t.deepEqual(
    [
      (refused as { code?: string }).code,
      (refused as { details?: { field?: string } }).details?.field,
      (refused as { details?: { template?: string } }).details?.template,
    ],
    ['NOT_FOUND', 'lines', 'VAT-5-IN'],
    'refused NOT_FOUND on lines, details.template naming it'
  );
  t.match(
    (refused as { message: string }).message,
    /VAT template VAT-5-IN has no account row \(or doesn't exist\); see get_tax_templates/,
    'naming the template, not STATED_VAT_NO_ROW'
  );
});

test('close', async () => {
  closeTestFyo(a, `${__filename}-A`);
  closeTestFyo(b, `${__filename}-B`);
});
