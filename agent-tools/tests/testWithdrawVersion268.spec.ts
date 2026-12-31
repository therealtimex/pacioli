/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 268: an older Pacioli lets others approve again what was withdrawn, so
 * from the first withdrawal on it doesn't open the file: not from the update,
 * and not when nothing was withdrawn. Names and amounts are made up.
 */
import { readFileSync } from 'fs';
import { withDbTransaction } from 'models/dbTransaction';
import test from 'tape';
import { MIN_APP_VERSION, RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { invokeAgentTool } from '../invoke';
import { needVersion, WITHDRAW_NEED } from '../needVersion';
import { withdrawApproval } from '../withdraw';
import type { Company } from './rulesCompany359';
import { told, withCompany } from './rulesCompany359';
import { people } from './withdrawPeople268';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const NEEDS = Version.gt(WITHDRAW_NEED, RUNNING) ? RUNNING : WITHDRAW_NEED;

const needed = async (c: Company): Promise<string | undefined> => {
  const [row] = (await c
    .knex('SingleValue')
    .where({ fieldname: MIN_APP_VERSION })) as Any[];
  return row?.value;
};
/** Whether an older version may still open it. */
const isFree = async (c: Company) =>
  Version.gt(NEEDS, (await needed(c)) ?? '0.0.0');

withCompany('268, older versions: from the first one on', async (t, c) => {
  const { an, binh } = await people(c);
  const make = async (total: number) => {
    const id = await c.ask(await c.sale(total));
    await an.decide(id);
    return id;
  };
  const [first, second] = [await make(100), await make(230)];
  t.ok(await isFree(c), 'approving alone changes nothing');
  t.equal((await an.read(first)).withdraw.opensFrom, NEEDS, 'said before it');

  t.notEqual((await binh.withdraw(first)).status, 200, 'not who approved it');
  const input = {
    ...{ approverId: 'human-1', approverKind: 'human', reason: 'wrong' },
  } as Any;
  const failed = await told(() =>
    withDbTransaction(c.fyo, async () => {
      await withdrawApproval(c.fyo, first, input, 'owner');
      throw new Error('stopped');
    })
  );
  t.match(failed, /stopped/);
  t.ok(await isFree(c), 'a refused or a failed one raises nothing');

  t.equal((await an.withdraw(first)).status, 200);
  t.equal(await needed(c), NEEDS, 'the file needs this version now');
  t.equal((await an.read(first)).withdrawn[0].opensFrom, NEEDS, 'and says so');
  const agent = await invokeAgentTool(c.fyo, 'get_approval', { id: first });
  const [itsView] = (agent.result as Any).withdrawn;
  t.equal(itsView.opensFrom, NEEDS, 'to the agent too');

  t.notOk((await an.read(second)).withdraw.opensFrom, 'only the first says it');
  t.equal((await an.withdraw(second)).status, 200);
  t.notOk((await an.read(second)).withdrawn[0].opensFrom);
  t.equal((await an.read(first)).withdrawn[0].opensFrom, NEEDS, 'it stays');
});

withCompany('268, older versions: needed already', async (t, c) => {
  const { an } = await people(c);
  const id = await c.ask(await c.sale(100));
  await an.decide(id);
  await needVersion(c.fyo, WITHDRAW_NEED);
  t.ok((await an.read(id)).withdraw, 'it can be withdrawn');
  t.notOk((await an.read(id)).withdraw.opensFrom, 'nothing changes by it');
});

test('268: the version it needs is the one that brings it', (t) => {
  const log = readFileSync('CHANGELOG.md', 'utf8').split(/^## v/m).slice(1);
  const version = (text: string) => text.split(' ')[0];
  const first = log.filter((x) => /withdraw (your|an) approval/i.test(x)).pop();
  if (first) t.equal(version(first), WITHDRAW_NEED, 'the first with it');
  else
    t.notOk(
      log.find((text) => !Version.gt(WITHDRAW_NEED, version(text))),
      `${WITHDRAW_NEED} isn't out without it`
    );
  t.ok(
    readFileSync('agent-tools/APPROVALS.md', 'utf8').includes(
      `the company file needs v${WITHDRAW_NEED} or later`
    ),
    'the version that agents are told'
  );
  t.end();
});
