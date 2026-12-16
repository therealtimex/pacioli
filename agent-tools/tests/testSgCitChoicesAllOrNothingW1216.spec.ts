/**
 * Task w1216 item 6 (us2 S4): a Singapore company's Form C-S account lists
 * save all or nothing. setSgCitChoices writes one approver action and a row
 * per changed list in one transaction (withDbTransaction); called directly
 * (the route's own transaction would hide a missing one), a list that fails
 * to save leaves no action and no list, and what was saved before stays.
 *
 * Synthetic company and accounts (rule 9).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  savedSgCitChoices,
  setSgCitChoices,
  SG_CIT_CHOICE,
} from '../sgCitChoices';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo();
const who = {
  approverId: 'owner',
  approverKind: 'human' as const,
  reason: 'The accountant’s lists for Form C-S (synthetic)',
};

const listRows = async () =>
  (await fyo.db.getAllRaw(SG_CIT_CHOICE, {
    fields: ['name', 'choice', 'value', 'actionId'],
    orderBy: 'name',
  })) as Any[];
const actionRows = async () =>
  (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name'],
    filters: { action: 'set_sg_cit_choices' },
  })) as Any[];

test('setup: a Singapore company with the accounts the lists name', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Lists Pte. Ltd. (synthetic)',
    bankName: 'Sample Bank',
    fiscalYearStart: '2024-04-01',
    fiscalYearEnd: '2025-03-31',
  });
  await setupInstance(':memory:', options, fyo);
  for (const [name, parentAccount, rootType] of [
    ['Gain on Disposal of FA', 'Indirect Income', 'Income'],
    ['Fines and Penalties', 'Expenses-Operating', 'Expense'],
    ['S-Plate Car Expenses', 'Expenses-Operating', 'Expense'],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        parentAccount,
        rootType,
        isGroup: false,
      })
      .sync();
  const first = await setSgCitChoices(fyo, {
    nonDeductibleAccounts: ['Fines and Penalties'],
    ...who,
  });
  t.ok(first.changed, 'one list saved first, so there is something to keep');
  t.end();
});

test('all or nothing: a list that fails to save leaves no action and no list (us2 S4)', async (t) => {
  const before = [await listRows(), await actionRows()];
  const saved = await savedSgCitChoices(fyo);
  const doc = fyo.doc as Any;
  const was = doc.getNewDoc;
  let made = 0;
  doc.getNewDoc = function (schemaName: string, ...rest: unknown[]) {
    const d = was.call(this, schemaName, ...rest);
    if (schemaName === SG_CIT_CHOICE && ++made === 2)
      d.sync = async () => {
        throw new Error('synthetic: the second list fails');
      };
    return d;
  };
  let failed = '';
  try {
    await setSgCitChoices(fyo, {
      nonDeductibleAccounts: ['Fines and Penalties', 'S-Plate Car Expenses'],
      nonTaxableAccounts: ['Gain on Disposal of FA'],
      separateSourceAccounts: ['Other Income'],
      ...who,
    });
  } catch (e) {
    failed = (e as Error).message;
  } finally {
    doc.getNewDoc = was;
  }
  t.match(failed, /the second list fails/, 'the save failed');
  t.ok(made >= 2, 'it reached the second list');
  t.deepEqual(
    [await listRows(), await actionRows()],
    before,
    'no action and no list'
  );
  t.deepEqual(
    await savedSgCitChoices(fyo),
    saved,
    'what was saved stays: the first list only'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
