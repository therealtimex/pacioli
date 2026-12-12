/**
 * Pacioli (#105-1, tools-dev; team/tools-dev/plan-105.md §1, Product/UX
 * words-105 part A): the US private foundation as a dated organization type.
 *
 * - The type: offered at setup on the nonprofit chart, shared (a nonprofit
 *   chart with no stored type still reads as nonprofit); its accounts made
 *   at setup, number first, and never for a public charity.
 * - The change into it, and out of it to nonprofit: held to a fiscal year's
 *   start, the owner's choice; refused in words without one; the words of
 *   A2/A3; the accounts made with it; a conflicting account refused with
 *   nothing changed (no account, no type).
 * - The Form 990 summary: "990-PF" for a foundation's year, with A4's note
 *   and A5's sentence; a public charity's answer unchanged; a year that is a
 *   foundation's on one end only is undetermined.
 * Synthetic companies only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { companyToday } from 'models/companyTimeZone';
import {
  FOUNDATION_NOT_COVERED,
  offeredOrganizationTypes,
  organizationTypeOn,
  ORGANIZATION_TYPE_CHANGE,
  typeOfChart,
  typeOfCompanyChart,
} from 'models/organizationType';
import {
  ensureFoundationAccounts,
  FOUNDATION_ACCOUNTS,
  foundationAccountName,
} from 'models/foundation/accounts';
import { FORM_990_ASSUMES } from 'regional/forms/us990';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-foundation-105-0123456789abc';
const auth = () => ({ authorization: `Bearer ${APPROVER_TOKEN}` });
const opened: Fyo[] = [];
const PF = 'private-foundation';
const NAMES = FOUNDATION_ACCOUNTS.map(foundationAccountName);

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Foundation Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const settings = (fyo: Fyo, body: Any) =>
  handleApprovalsRequest(
    {
      method: body ? 'POST' : 'GET',
      action: 'settings',
      query: {},
      body: body
        ? {
            ...body,
            approverId: 'Owner (synthetic)',
            approverKind: 'human',
            reason: 'foundation status (synthetic)',
          }
        : undefined,
      headers: auth(),
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const accounts = async (f: Fyo) =>
  (
    (await f.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'accountNumber', 'parentAccount', 'rootType', 'isGroup'],
    })) as Any[]
  ).sort((a, b) => String(a.name).localeCompare(String(b.name)));

const summary = async (fyo: Fyo, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, 'get_form_990_summary', input)).result as Any;

test('the type: offered at setup on the nonprofit chart, shared; its accounts made there, number first; none for a public charity', async (t) => {
  const offered = offeredOrganizationTypes('us');
  const pf = offered.find((x) => x.value === PF);
  const np = offered.find((x) => x.value === 'nonprofit');
  const fyo = await company(PF);
  const charity = await company('nonprofit');
  const mine = await accounts(fyo);
  const theirs = await accounts(charity);
  const made = mine.filter((a) => NAMES.includes(a.name));
  const byNumber = (n: string) => mine.find((a) => a.accountNumber === n);
  t.deepEqual(
    [
      offered.map((x) => x.value).slice(-2),
      [pf?.label, pf?.available, pf?.issue],
      pf?.chartOfAccounts === np?.chartOfAccounts,
      typeOfChart('us', String(np?.chartOfAccounts)),
      await organizationTypeOn(fyo, '2026-01-01'),
      await typeOfCompanyChart(fyo),
    ],
    [
      ['nonprofit', PF],
      ['Private foundation (files Form 990-PF)', true, null],
      true,
      'nonprofit',
      PF,
      'nonprofit',
    ],
    'after Nonprofit, available, on the nonprofit chart, which still reads as nonprofit'
  );
  t.deepEqual(
    made.map((a) => [a.name, a.accountNumber, a.rootType, Boolean(a.isGroup)]),
    FOUNDATION_ACCOUNTS.map((p) => [
      `${p.code} - ${p.label}`,
      p.code,
      p.rootType,
      p.isGroup,
    ]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    'the eleven accounts, number first, each its root and kind'
  );
  t.deepEqual(
    [
      byNumber('1410')?.parentAccount,
      byNumber('1490')?.parentAccount,
      byNumber('4911')?.parentAccount === byNumber('4910')?.parentAccount,
      byNumber('5500')?.parentAccount === byNumber('5100')?.parentAccount,
      byNumber('6600')?.parentAccount === byNumber('6200')?.parentAccount,
      byNumber('2500')?.parentAccount === byNumber('2010')?.parentAccount,
    ],
    ['1400 - Investments', '1400 - Investments', true, true, true, true],
    'each under its group: 1400, 4900, 5000, 6000, beside the liabilities'
  );
  t.deepEqual(
    [
      theirs.filter((a) => NAMES.includes(a.name)).length,
      mine.length - theirs.length,
    ],
    [0, FOUNDATION_ACCOUNTS.length],
    'a public charity has none; the foundation has those and nothing else more'
  );
  const again = await ensureFoundationAccounts(fyo);
  t.deepEqual(
    [
      again.accounts.filter((a) => a.created).length,
      (await accounts(fyo)).length,
    ],
    [0, mine.length],
    'made once: asked again, used, none made'
  );
  t.end();
});

test('a nonprofit becomes a private foundation from a fiscal year’s start it chooses; the way back the same; the words', async (t) => {
  const fyo = await company('nonprofit');
  const today = await companyToday(fyo);
  const thisStart = `${today.slice(0, 4)}-01-01`;
  const nextStart = `${Number(today.slice(0, 4)) + 1}-01-01`;
  const dayBefore = `${Number(today.slice(0, 4)) - 1}-12-31`;

  const none = await settings(fyo, { organizationType: PF });
  const noneAccounts = (await accounts(fyo)).length;
  const into = await settings(fyo, {
    organizationType: PF,
    organizationTypeFrom: 'thisFiscalYear',
  });
  const madeNames = (await accounts(fyo))
    .filter((a) => NAMES.includes(a.name))
    .map((a) => a.name);
  const back = await settings(fyo, { organizationType: 'nonprofit' });
  const notHere = await settings(fyo, {
    organizationType: PF,
    organizationTypeFrom: 'nextFiscalYear',
  });
  const out = await settings(fyo, {
    organizationType: 'nonprofit',
    organizationTypeFrom: 'nextFiscalYear',
  });
  const got = await settings(fyo, null);
  const days = { thisFiscalYear: thisStart, nextFiscalYear: nextStart };

  t.deepEqual(
    [
      none.status,
      none.payload.details?.reason,
      none.payload.details?.choices,
      none.payload.error,
      noneAccounts,
    ],
    [
      400,
      'FOUNDATION_FROM_NEEDED',
      days,
      `organizationTypeFrom: a change to private foundation starts on a fiscal year's first day: choose ${thisStart} (organizationTypeFrom "thisFiscalYear") or ${nextStart} ("nextFiscalYear"). A private foundation's return (Form 990-PF) covers a whole tax year, so the change starts on a fiscal year's first day. Nothing was changed.`,
      (await accounts(await company('nonprofit'))).length,
    ],
    'no day: refused in words with both starts, nothing made'
  );
  const created = FOUNDATION_ACCOUNTS.map(foundationAccountName);
  t.deepEqual(
    [
      into.status,
      into.payload.organizationTypeRequest?.effectiveFrom,
      into.payload.organizationTypeRequest?.foundationAccounts,
      into.payload.organizationTypeRequest?.words,
      madeNames.length,
      [
        await organizationTypeOn(fyo, dayBefore),
        await organizationTypeOn(fyo, thisStart),
        await organizationTypeOn(fyo, today),
      ],
    ],
    [
      200,
      thisStart,
      created,
      `The company is recorded as a private foundation from ${thisStart}, the start of this fiscal year. Whether the IRS treats the organization as a private foundation from that day is a question for your US preparer. Added for the private foundation: ${created.join(
        ', '
      )}.`,
      created.length,
      ['nonprofit', PF, PF],
    ],
    'this year: a foundation from its first day, the accounts made and named'
  );
  t.deepEqual(
    [
      [back.status, back.payload.details?.reason, back.payload.error],
      [notHere.status, notHere.payload.details?.reason],
      [
        out.status,
        out.payload.organizationTypeRequest?.held,
        out.payload.organizationTypeRequest?.words,
        out.payload.settings?.organizationTypeChange,
        await organizationTypeOn(fyo, today),
        await organizationTypeOn(fyo, nextStart),
      ],
      [
        got.payload.settings?.foundationFrom,
        got.payload.settings?.sElectionFrom,
      ],
      (await accounts(fyo)).filter((a) => NAMES.includes(a.name)).length,
    ],
    [
      [
        400,
        'FOUNDATION_FROM_NEEDED',
        `organizationTypeFrom: a change from private foundation to nonprofit starts on a fiscal year's first day: choose ${thisStart} (organizationTypeFrom "thisFiscalYear") or ${nextStart} ("nextFiscalYear"). A private foundation's return (Form 990-PF) covers a whole tax year, so the change starts on a fiscal year's first day. Nothing was changed.`,
      ],
      [400, 'S_ELECTION_FROM_NOT_HERE'],
      [
        200,
        true,
        `The company is recorded as a nonprofit from ${nextStart}, the start of the next fiscal year. Until then the type stays private foundation. Whether the IRS stops treating the organization as a private foundation from that day is a question for your US preparer.`,
        { value: 'nonprofit', effectiveFrom: nextStart },
        PF,
        'nonprofit',
      ],
      [days, days],
      created.length,
    ],
    'the way back: refused without a day, then held to next year; a day on an unchanged type refused; the accounts stay'
  );
  t.end();
});

test('a conflicting account: the change refused in words, nothing made and the type unchanged', async (t) => {
  const fyo = await company('nonprofit');
  const parent = (await accounts(fyo)).find((a) => a.accountNumber === '6000');
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: '2500 - Board retreat (synthetic)',
      accountNumber: '2500',
      parentAccount: parent.name,
      rootType: 'Expense',
      isGroup: false,
    })
    .sync();
  const before = (await accounts(fyo)).length;
  const r = await settings(fyo, {
    organizationType: PF,
    organizationTypeFrom: 'thisFiscalYear',
  });
  t.deepEqual(
    [
      r.status,
      r.payload.details?.reason,
      r.payload.details?.account,
      r.payload.details?.clash,
      r.payload.error,
      (await accounts(fyo)).length,
      await organizationTypeOn(fyo, await companyToday(fyo)),
      (
        (await fyo.db.getAllRaw(ORGANIZATION_TYPE_CHANGE, {
          fields: ['name'],
        })) as Any[]
      ).length,
    ],
    [
      422,
      'FOUNDATION_ACCOUNT_CONFLICT',
      '2500 - Board retreat (synthetic)',
      // 105-4 (ui-dev's words-r181, Product/UX Q1): what clashed.
      {
        kind: 'number-root',
        account: '2500 - Board retreat (synthetic)',
        accountUnder: 'Expenses',
        accountIs: 'account',
        number: '2500',
        needs: '2500 - Grants payable',
        needsUnder: 'Liabilities',
        needsIs: 'account',
        needsParent: null,
      },
      '2500 - Board retreat (synthetic) is under Expenses, and a private foundation needs the number 2500 for "2500 - Grants payable", under Liabilities. Give 2500 - Board retreat (synthetic) another number in the chart of accounts (or ask your accountant), then change the type again. Nothing was changed: the type stays nonprofit and no account was added.',
      before,
      'nonprofit',
      0,
    ],
    'refused before anything is kept: 1400 (made first) rolled back, no change row'
  );
  t.end();
});

test('the Form 990 summary: 990-PF for a foundation’s year, with the note; a public charity’s unchanged; one end only undetermined', async (t) => {
  const fyo = await company(PF);
  const charity = await company('nonprofit');
  const half = await company('nonprofit');
  // A change inside the year, written as a row (the approver's change is
  // held to a year's start, so only data from elsewhere could do this).
  await half.doc
    .getNewDoc(ORGANIZATION_TYPE_CHANGE, {
      effectiveFrom: '2026-07-01',
      fromType: 'nonprofit',
      toType: PF,
      approverId: 'Owner (synthetic)',
      reason: 'synthetic',
    })
    .sync();
  const input = { fiscalYear: '2026', firstTaxYear: '2026' };
  const pf = await summary(fyo, input);
  const np = await summary(charity, input);
  const mixed = await summary(half, input);
  const csv = (
    await invokeAgentTool(fyo, 'get_form_990_summary', {
      ...input,
      format: 'csv',
    })
  ).result as Any;
  const text = String(csv.csv ?? csv);
  t.deepEqual(
    [
      pf.returnType,
      pf.reasons,
      pf.mayInstead,
      pf.threshold,
      pf.privateFoundation,
      pf.formLinesNote,
      pf.notCovered,
      pf.assumes,
      pf.foundationSource?.checkedOn,
      pf.statusNote === np.statusNote,
      Array.isArray(pf.partVIII?.lines) && Array.isArray(pf.partIX?.lines),
    ],
    [
      '990-PF',
      [
        'A private foundation files Form 990-PF every year, whatever its size, and files it electronically.',
      ],
      [],
      null,
      true,
      'These are Form 990 lines, kept for reference. A private foundation files Form 990-PF instead: see the Form 990-PF summary.',
      FOUNDATION_NOT_COVERED,
      [
        'a private foundation that is not an operating foundation, not an exempt operating foundation, and not a charitable trust treated as a foundation',
      ],
      '2026-12-11',
      true,
      true,
    ],
    'a foundation’s year: 990-PF whatever its size; the Form 990 lines kept for reference, with the note'
  );
  t.deepEqual(
    [
      np.returnType,
      np.privateFoundation,
      np.formLinesNote,
      np.notCovered,
      np.assumes,
      'foundationSource' in np,
    ],
    ['990-N', false, null, null, FORM_990_ASSUMES, false],
    'a public charity: as before'
  );
  t.deepEqual(
    [mixed.returnType, mixed.reasons, mixed.privateFoundation, mixed.threshold],
    [
      'undetermined',
      [
        "The organization is a private foundation on 2026-12-31 but not on 2026-01-01, so 2026 isn't wholly a private foundation's year: which return covers it is a question for your US preparer.",
      ],
      false,
      null,
    ],
    'a foundation on one end of the year only: the preparer’s question'
  );
  t.ok(
    text.includes('returnType,990-PF') &&
      text.includes(FOUNDATION_NOT_COVERED) &&
      text.includes('foundationCheckedOn,2026-12-11'),
    'the CSV says it too'
  );
  t.end();
});

test('105-1b: a held change still makes the accounts; taking it back says they stay; the asked day, a day on the same type; a closed account; foundation → C corporation not held', async (t) => {
  const fyo = await company('nonprofit');
  const today = await companyToday(fyo);
  const thisStart = `${today.slice(0, 4)}-01-01`;
  const nextStart = `${Number(today.slice(0, 4)) + 1}-01-01`;
  const held = await settings(fyo, {
    organizationType: PF,
    organizationTypeFrom: 'nextFiscalYear',
  });
  const heldAccounts = (await accounts(fyo)).filter((a) =>
    NAMES.includes(a.name)
  ).length;
  const otherDay = await settings(fyo, {
    organizationType: PF,
    organizationTypeFrom: 'thisFiscalYear',
  });
  const sameType = await settings(fyo, {
    organizationType: 'nonprofit',
    organizationTypeFrom: 'thisFiscalYear',
  });
  const back = await settings(fyo, { organizationType: 'nonprofit' });
  const afterBack = (await accounts(fyo)).filter((a) =>
    NAMES.includes(a.name)
  ).length;
  t.deepEqual(
    [
      [held.status, held.payload.organizationTypeRequest?.held, heldAccounts],
      [
        otherDay.status,
        otherDay.payload.organizationTypeRequest?.changed,
        otherDay.payload.organizationTypeRequest?.words,
      ],
      [
        sameType.status,
        sameType.payload.details?.reason,
        sameType.payload.error,
      ],
      [back.payload.organizationTypeRequest?.words, afterBack],
    ],
    [
      [200, true, FOUNDATION_ACCOUNTS.length],
      [
        200,
        false,
        `Nothing changed: the type is already set to change to private foundation from ${nextStart}. Until then it stays nonprofit. To make it ${thisStart} instead, take back the waiting change, then choose ${thisStart}.`,
      ],
      [
        400,
        'S_ELECTION_FROM_NOT_HERE',
        `organizationTypeFrom: the type is already nonprofit, so there's no day to choose. To take back the change waiting for ${nextStart}, send the type without organizationTypeFrom. Nothing was changed.`,
      ],
      [
        `The change waiting for ${nextStart} is taken back: the type stays nonprofit. The accounts added for the private foundation stay in the chart.`,
        FOUNDATION_ACCOUNTS.length,
      ],
    ],
    'held to next year, the accounts made now; another day asked: how to get it; the same type with a day: why first; taken back: the accounts stay, said'
  );

  // A closed 2500 on a nonprofit: refused, ended as the clash is.
  const closed = await company('nonprofit');
  const liab = (await accounts(closed)).find((a) => a.accountNumber === '2010');
  await closed.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: '2500 - Grants payable',
      accountNumber: '2500',
      parentAccount: liab.parentAccount,
      rootType: 'Liability',
      isGroup: false,
      disabled: true,
    })
    .sync();
  const refused = await settings(closed, {
    organizationType: PF,
    organizationTypeFrom: 'thisFiscalYear',
  });
  // Foundation → C corporation: the chart changes, so not held (only
  // while nothing is posted or used).
  const pf = await company(PF);
  // Sweep 12-12 (verifier-2 r182 S4-1): the same type again, in the
  // sentence's words.
  const same = await settings(pf, { organizationType: PF });
  const cc = await settings(pf, { organizationType: 'c-corp' });
  t.deepEqual(
    [
      [
        refused.status,
        refused.payload.details?.reason,
        refused.payload.error,
        refused.payload.details?.clash,
      ],
      [
        cc.status,
        cc.payload.organizationTypeRequest?.held,
        cc.payload.organizationTypeRequest?.effectiveFrom,
        await organizationTypeOn(pf, today),
        (await accounts(pf)).filter((a) => NAMES.includes(a.name)).length,
      ],
      [same.status, same.payload.organizationTypeRequest?.words],
    ],
    [
      [
        422,
        'FOUNDATION_ACCOUNT_CLOSED',
        '2500 - Grants payable is closed (disabled), and a private foundation needs 2500 open for grants payable. Open it again in the chart of accounts (or ask your accountant), then change the type again. Nothing was changed: the type stays nonprofit and no account was added.',
        {
          kind: 'closed',
          account: '2500 - Grants payable',
          accountUnder: 'Liabilities',
          accountIs: 'account',
          number: '2500',
          needs: '2500 - Grants payable',
          needsUnder: 'Liabilities',
          needsIs: 'account',
          needsParent: null,
        },
      ],
      [200, false, today, 'c-corp', 0],
      [200, 'Nothing changed: the type was already private foundation.'],
    ],
    'a closed account refused in the same words; foundation → C corporation today, the chart replaced'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
