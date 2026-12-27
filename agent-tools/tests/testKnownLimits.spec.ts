/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * get_known_limits: this version's page of known limits for the agent, by
 * group, titles first. Groups are left out only by country or when the books
 * show nothing of the kind, each with the reason, and can always be read.
 * Every company and name is made up (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import type { Fyo } from 'fyo';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { GROUPS, limitGroups, limitTitle, readLimits } from '../knownLimits';
import { closeAll, make } from './vatCompany287';

type Any = any;
const read = async (fyo: Fyo, input: Any = {}) =>
  (await invokeAgentTool(fyo, 'get_known_limits', input)).result as Any;
const insert = (fyo: Fyo, schemaName: string, values: Any) =>
  fyo.db.insert(schemaName, {
    createdBy: 'test',
    modifiedBy: 'test',
    created: new Date(),
    modified: new Date(),
    ...values,
  });
const refused = async (fyo: Fyo, input: Any) => {
  try {
    await read(fyo, input);
  } catch (e) {
    return `${(e as Any).code}: ${(e as Error).message}`;
  }
  return 'not refused';
};
async function abroad(country: string, currency: string) {
  const fyo = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country,
      currency,
      companyName: 'Example Traders',
      bankName: 'Example Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    }),
    fyo
  );
  return fyo;
}
const names = (xs: { group: string }[]) => xs.map((x) => x.group);
const out = async (fyo: Fyo) => names((await read(fyo)).leftOut);

const TILL = 'The till';
const FOREIGN = 'Books in another currency';
const ASSETS = 'Fixed assets';
const SCHEDULES = 'Prepaid expenses and deferred income';
const CONTRACTORS = 'Vietnam: foreign contractors';
const NOT_USED = [TILL, FOREIGN, ASSETS, SCHEDULES];
const VIETNAM = names(limitGroups()).filter((g) => g.startsWith('Vietnam: '));
const PAGE = path.resolve(__dirname, '..', '..', 'docs', 'known-limits.md');

test("the page: every group has a condition, and every line is some limit's", (t) => {
  const groups = limitGroups();
  t.deepEqual(
    names(groups).sort(),
    Object.keys(GROUPS).sort(),
    'the headings of docs/known-limits.md are those of GROUPS in agent-tools/knownLimits.ts: a new or renamed group needs its line there'
  );
  const limits = groups.flatMap((g) => g.limits);
  t.deepEqual(
    limits.map((l) => l.number),
    limits.map((_, i) => i + 1),
    'numbered through the page'
  );
  const page = fs.readFileSync(PAGE, 'utf8');
  const lines = (text: string) => text.split('\n').filter((l) => l.trim());
  t.deepEqual(
    groups.flatMap((g) => [
      `## ${g.group}`,
      ...g.limits.flatMap((l) => lines(l.text)),
    ]),
    lines(page.slice(page.indexOf('\n## '))),
    'nothing on the page after its first heading is lost'
  );
  t.deepEqual(
    limits.filter((l) => l.title.length < 20 || l.title.length > 142),
    [],
    'every limit has a title that says something, and none is long'
  );
  t.end();
});

test('a title: the bold words or the first sentence, and the next one when that says little', (t) => {
  t.equal(
    limitTitle(
      '- **A company file marked as a copy (#376), opened again:** then this.'
    ),
    'A company file marked as a copy (#376), opened again:'
  );
  t.equal(
    limitTitle(
      '- Vietnam: the page `x` keeps [old figures](https://a.b/c). More.'
    ),
    'Vietnam: the page x keeps old figures.'.concat(' More.')
  );
  const long = limitTitle(`- ${'word '.repeat(60)}end.`);
  t.ok(long.endsWith('word …') && long.length <= 142, 'a long one is cut');
  t.deepEqual(
    readLimits('# P\n\n- no group\n\n## G\n\n- One.\n  - under it\n- Two.\n'),
    [
      {
        group: 'G',
        limits: [
          { number: 1, title: 'One.', text: '- One.\n  - under it' },
          { number: 2, title: 'Two.', text: '- Two.' },
        ],
      },
    ],
    'sub-points belong to their limit'
  );
  t.end();
});

test('a new company: what is left out, and why', async (t) => {
  const { fyo } = await make('tt133');
  const got = await read(fyo);
  t.deepEqual(
    names(got.leftOut),
    [...NOT_USED, CONTRACTORS, 'Singapore', 'United States'],
    'Vietnam: what it has not used, and other countries'
  );
  t.deepEqual(
    [...names(got.groups), ...names(got.leftOut)].sort(),
    Object.keys(GROUPS).sort(),
    'every group is in one of the two lists'
  );
  const why = Object.fromEntries(got.leftOut.map((g: Any) => [g.group, g.why]));
  t.equal(why[TILL], 'No till session has been opened so far.');
  t.equal(
    why[FOREIGN],
    'No account, customer, supplier or invoice is in another currency than VND.'
  );
  t.equal(
    why.Singapore,
    'It is about companies in Singapore, and this one is in another country.'
  );
  t.ok(
    /^Some groups are left out.*read its group.*only the limits we know of.*the tool is right/.test(
      got.say
    ),
    'it says how to read them, and that the page is not everything'
  );
  t.notOk(/concern/i.test(JSON.stringify(got.leftOut)), 'never "concerns"');
  t.ok(
    got.page.endsWith(`/v${got.version}/docs/known-limits.md`),
    "the page's address"
  );
  t.deepEqual(
    Object.keys(got.groups[0].limits[0]),
    ['number', 'title'],
    'titles only'
  );

  for (const [country, currency, there] of [
    ['Singapore', 'SGD', ['Singapore']],
    ['United States', 'USD', ['United States']],
    ['Poland', 'PLN', []],
  ] as const) {
    const company = await abroad(country, currency);
    const left = await out(company);
    t.deepEqual(
      left.sort(),
      [
        ...NOT_USED,
        ...VIETNAM,
        ...(there.length ? [] : ['The tax calendar']),
        ...['Singapore', 'United States'].filter(
          (x) => !(there as readonly string[]).includes(x)
        ),
      ].sort(),
      country
    );
    await company.close();
  }
  const household = await make('household');
  t.notOk(
    (await out(household.fyo)).includes(
      'Vietnam: households, landlords and cooperatives'
    ),
    'a household reads its group'
  );
});

test('a group left out can be read by its name', async (t) => {
  const { fyo } = await make('tt133');
  const { leftOut } = await read(fyo);
  for (const { group } of leftOut) {
    const got = await read(fyo, { group });
    const page = limitGroups().find((g) => g.group === group)!;
    t.deepEqual(
      got.groups,
      [
        {
          group,
          limits: page.limits.map(({ number, text }) => ({ number, text })),
        },
      ],
      `${group}: all its limits, in full`
    );
  }
  t.deepEqual(names((await read(fyo, { group: 'TILL' })).groups), [TILL]);
  const last = limitGroups().slice(-1)[0].limits.slice(-1)[0].number;
  const some = await read(fyo, { numbers: [last, 1], group: 'the till' });
  t.deepEqual(
    some.groups.map((g: Any) => [g.group, g.limits.length]),
    [
      [Object.keys(GROUPS)[0], 1],
      [TILL, limitGroups()[1].limits.length],
      ['Printing', 1],
    ],
    'numbers and a group together'
  );
  t.match(
    await refused(fyo, { group: 'vietnam' }),
    /^VALIDATION_ERROR: group: Several groups have "vietnam".*"Vietnam: foreign contractors"/,
    'several: it names them'
  );
  t.match(
    await refused(fyo, { group: 'payroll' }),
    /^VALIDATION_ERROR: group: No group has "payroll".*"The till".*"Printing"/,
    'none: it names all'
  );
  t.match(
    await refused(fyo, { numbers: [last + 1] }),
    new RegExp(`limits 1 to ${last}, not ${last + 1}`)
  );
});

test('a group comes in with the first thing of its kind', async (t) => {
  const { fyo } = await make('tt133', undefined, false);
  const has = async (group: string, what: string) =>
    t.notOk((await out(fyo)).includes(group), what);
  const row = (schemaName: string, values: Any) =>
    insert(fyo, schemaName, values);

  const [account] = await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Fixed Asset', isGroup: false },
    limit: 1,
  });
  await openTillSession(fyo, {
    cashier: 'Dee',
    openingCount: [{ denomination: 1000, count: 1 }],
  });
  await has(TILL, 'a till session');
  await row(ModelNameEnum.AllocationSchedule, {
    name: 'AS-1',
    kind: 'Prepaid',
    total: '1',
    startMonth: '2026-01',
    months: 1,
    balanceAccount: account.name,
    targetAccount: account.name,
  });
  await has(SCHEDULES, 'a schedule');
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Khách Mẫu',
      role: 'Customer',
      currency: 'USD',
    })
    .sync();
  await has(FOREIGN, 'a customer in dollars');
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Nhà thầu Mẫu',
      role: 'Supplier',
      foreignContractor: true,
    })
    .sync();
  await has(CONTRACTORS, 'a supplier marked as a foreign contractor');
  const [bank] = await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
    limit: 1,
  });
  const entry = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(2026, 2, 1),
  });
  await entry.append('accounts', {
    account: account.name as string,
    debit: fyo.pesa(1000),
    credit: fyo.pesa(0),
  });
  await entry.append('accounts', {
    account: bank.name as string,
    debit: fyo.pesa(0),
    credit: fyo.pesa(1000),
  });
  await entry.sync();
  t.ok((await out(fyo)).includes(ASSETS), 'a draft alone does not');
  await entry.submit();
  await has(ASSETS, 'something posted on a fixed asset account');
  t.deepEqual(await out(fyo), ['Singapore', 'United States'], 'all are in');

  const other = (await make('tt133')).fyo;
  await insert(other, ModelNameEnum.FixedAsset, {
    name: 'FA-1',
    assetName: 'Máy mẫu',
    inServiceDate: '2026-01-01',
    cost: '1',
    usefulLifeMonths: 1,
    method: 'Straight Line',
    firstMonthRule: 'Full Month',
    assetAccount: account.name,
    accumulatedDepreciationAccount: account.name,
    depreciationExpenseAccount: account.name,
  });
  t.notOk((await out(other)).includes(ASSETS), 'a registered asset');
});

test('what the books cannot answer stays in', async (t) => {
  const { fyo } = await make('tt133');
  const db = fyo.db as Any;
  const own = db.getAllRaw;
  db.getAllRaw = (schemaName: string, ...rest: Any[]) =>
    schemaName === 'TillSession'
      ? Promise.reject(new Error('no such table'))
      : own.call(db, schemaName, ...rest);
  try {
    t.notOk((await out(fyo)).includes(TILL), 'a question that fails');
  } finally {
    db.getAllRaw = own;
  }
  const settings = fyo.singles.SystemSettings as Any;
  const { countryCode } = settings;
  settings.countryCode = null;
  t.deepEqual(
    await out(fyo),
    [...NOT_USED, CONTRACTORS],
    'no country is known: no group is left out for it'
  );
  settings.countryCode = countryCode;
});

test('close', closeAll);
