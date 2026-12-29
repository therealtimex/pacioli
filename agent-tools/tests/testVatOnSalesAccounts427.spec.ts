/**
 * Issue 427: which accounts hold a Vietnamese company's VAT on sales: 33311
 * and those whose number goes on from it. Synthetic company.
 */
import test from 'tape';
import { outputVatAccounts } from 'models/baseModels/Tax/outputVatAccounts';
import { closeAll, make } from './vatCompany287';

test('33311 and the accounts below it', async (t) => {
  const c = await make('tt133', undefined, false);
  const { fyo } = c;
  const out = c.acc('33311');
  t.deepEqual(await outputVatAccounts(fyo, out), [out], 'the chart as it is');

  const parentOf = async (code: string) =>
    (await fyo.getValue('Account', c.acc(code), 'parentAccount')) as string;
  const above = await parentOf('33311');
  const add = (
    name: string,
    accountNumber: string | null,
    parentAccount: string,
    isGroup = false
  ) =>
    fyo.doc
      .getNewDoc('Account', {
        name,
        accountNumber,
        parentAccount,
        isGroup,
        rootType: 'Liability',
        ...(isGroup ? {} : { accountType: 'Tax' }),
      })
      .sync();
  await add('Nhóm 33311-9', '33311-9', above, true);
  for (const [name, number, parent] of [
    ['Chi nhánh 1', '33311-01', above],
    ['Chi nhánh 2', '333111', above],
    ['Chỗ khác', '33311-02', await parentOf('3388')],
    ['Dưới nhóm, không số', null, 'Nhóm 33311-9'],
    // Not read:
    ['Dưới nhóm, số khác', '01', 'Nhóm 33311-9'],
    ['Dưới nhóm, nhập khẩu', '33312-01', 'Nhóm 33311-9'],
    ['Bên cạnh, không số', null, above],
    ['33311 chỉ trong tên', null, above],
    ['Bên cạnh, số khác', '3331-01', above],
  ] as [string, string | null, string][])
    await add(name, number, parent);
  t.deepEqual(
    await outputVatAccounts(fyo, out),
    [
      out,
      ...[
        'Chi nhánh 1',
        'Chi nhánh 2',
        'Chỗ khác',
        'Dưới nhóm, không số',
      ].sort(),
    ],
    'by their own number, else by the group’s; never by a name'
  );
  t.end();
});

test('close', closeAll);
