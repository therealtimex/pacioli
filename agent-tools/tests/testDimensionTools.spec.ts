/**
 * Pacioli (#42 P4 commit 2, lead r113/r114): cost centres and projects, the
 * master tools.
 *
 * - create_cost_center: a tree (a parent is a group); CONFLICT on a name
 *   taken (letter case ignored); VALIDATION_ERROR on an unknown parent or
 *   one that isn't a group. update_cost_center: isGroup, disabled; a group
 *   with children stays one (the core's words); nothing to change is
 *   changed false, no record; NOT_FOUND on an unknown centre.
 * - create_project / update_project: party (null clears), status,
 *   disabled; an unknown party refused.
 * - Each change leaves an AuditRecord (CostCenterAdded / Changed,
 *   ProjectAdded / Changed) with before and after.
 * - list_dimensions: the tree and the projects, disabled ones marked or
 *   left out.
 *
 * A synthetic VND company; all names are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `dim-tools-${tool}-${++seq}`,
    agentId: 'dim-tools-agent',
    reason: 'dimension tools test',
    ...input,
  });
const refused = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} was not refused`);
};
const audits = async (targetName: string): Promise<Any[]> =>
  (
    (await fyo.db.getAllRaw('AuditRecord', {
      fields: ['kind', 'source', 'before', 'after', 'note'],
      filters: { targetName },
      orderBy: 'created',
      order: 'asc',
    })) as Any[]
  ).map((r) => ({ kind: r.kind, source: r.source, before: JSON.parse(r.before), after: JSON.parse(r.after) }));

test('setup: a VND company, a customer', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Chiều Quản Trị',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const receivable = (
    (await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: '131' } })) as Any[]
  )[0].name;
  await write('create_party', { name: 'Khách Dự Án', role: 'Customer', defaultAccount: receivable });
  t.pass('ready');
});

test('create_cost_center: a group, its children; recorded', async (t) => {
  const group = await write('create_cost_center', { name: 'Miền Bắc', isGroup: true });
  t.deepEqual(
    [group.costCenter, group.changed, typeof group.auditRecord],
    [{ name: 'Miền Bắc', parent: null, isGroup: true, disabled: false }, true, 'string'],
    'a top-level group'
  );
  const leaf = await write('create_cost_center', { name: 'CN Hà Nội', parent: 'Miền Bắc' });
  t.deepEqual(leaf.costCenter, { name: 'CN Hà Nội', parent: 'Miền Bắc', isGroup: false, disabled: false }, 'a leaf under it');
  await write('create_cost_center', { name: 'CN Hải Phòng', parent: 'Miền Bắc' });
  await write('create_cost_center', { name: 'Văn Phòng' });
  t.deepEqual(
    await audits('CN Hà Nội'),
    [
      {
        kind: 'CostCenterAdded',
        source: 'create_cost_center',
        before: null,
        after: { name: 'CN Hà Nội', parent: 'Miền Bắc', isGroup: false, disabled: false },
      },
    ],
    'CostCenterAdded, before null, after the centre'
  );
});

test('create_cost_center refusals', async (t) => {
  const dup = await refused('create_cost_center', { name: 'cn hà nội' });
  t.deepEqual([dup.code, dup.details?.field, (dup.details?.existing as Any)?.name], ['CONFLICT', 'name', 'CN Hà Nội'], 'a name taken, case ignored: CONFLICT');
  const unknown = await refused('create_cost_center', { name: 'CN Huế', parent: 'Miền Trung' });
  t.deepEqual([unknown.code, unknown.details?.field], ['VALIDATION_ERROR', 'parent'], 'an unknown parent');
  const leaf = await refused('create_cost_center', { name: 'CN Huế', parent: 'CN Hà Nội' });
  t.deepEqual([leaf.code, leaf.details?.field], ['VALIDATION_ERROR', 'parent'], 'a parent that is not a group');
  t.ok(/isn't a group/.test(leaf.message), 'in words');
  t.equal(await fyo.db.exists('CostCenter', 'CN Huế'), false, 'nothing made');
});

test('update_cost_center: disabled; recorded; nothing to change; a group with children stays one', async (t) => {
  const off = await write('update_cost_center', { name: 'CN Hải Phòng', disabled: true });
  t.deepEqual([off.costCenter.disabled, off.changed], [true, true], 'disabled');
  const rec = (await audits('CN Hải Phòng')).at(-1);
  t.deepEqual(
    [rec.kind, rec.before.disabled, rec.after.disabled],
    ['CostCenterChanged', false, true],
    'CostCenterChanged, before and after'
  );
  const same = await write('update_cost_center', { name: 'CN Hải Phòng', disabled: true });
  t.deepEqual([same.changed, same.auditRecord], [false, null], 'the same again: changed false, no record');
  t.equal((await audits('CN Hải Phòng')).length, 2, 'still two records');
  const group = await refused('update_cost_center', { name: 'Miền Bắc', isGroup: false });
  t.deepEqual([group.code, group.details?.field], ['BUSINESS_RULE_VIOLATION', 'isGroup'], 'a group with children: refused on isGroup (the core rule)');
  t.equal((await read('list_dimensions')).costCenters.find((c: Any) => c.name === 'Miền Bắc').isGroup, true, 'it stays a group');
  const missing = await refused('update_cost_center', { name: 'Không Có', disabled: true });
  t.deepEqual([missing.code, missing.details?.field], ['NOT_FOUND', 'name'], 'an unknown centre: NOT_FOUND');
});

test('projects: create, refusals, update (status, party cleared), recorded', async (t) => {
  const p = await write('create_project', { name: 'DA Kho 2026', party: 'Khách Dự Án' });
  t.deepEqual(p.project, { name: 'DA Kho 2026', party: 'Khách Dự Án', status: 'open', disabled: false }, 'open by default');
  const dup = await refused('create_project', { name: 'da kho 2026' });
  t.deepEqual([dup.code, dup.details?.field], ['CONFLICT', 'name'], 'a name taken: CONFLICT');
  const party = await refused('create_project', { name: 'DA Khác', party: 'Không Ai' });
  t.deepEqual([party.code, party.details?.field], ['VALIDATION_ERROR', 'party'], 'an unknown party');
  const closed = await write('update_project', { name: 'DA Kho 2026', status: 'closed', party: null });
  t.deepEqual([closed.project.status, closed.project.party, closed.changed], ['closed', null, true], 'closed, its party cleared');
  t.deepEqual(
    (await audits('DA Kho 2026')).map((r) => [r.kind, r.before?.status ?? null, r.after.status, r.after.party]),
    [
      ['ProjectAdded', null, 'open', 'Khách Dự Án'],
      ['ProjectChanged', 'open', 'closed', null],
    ],
    'ProjectAdded, then ProjectChanged with before and after'
  );
  const missing = await refused('update_project', { name: 'Không Có', status: 'closed' });
  t.deepEqual([missing.code, missing.details?.field], ['NOT_FOUND', 'name'], 'an unknown project: NOT_FOUND');
  await write('create_project', { name: 'DA Cũ' });
  await write('update_project', { name: 'DA Cũ', disabled: true });
});

test('list_dimensions: the tree and the projects; disabled marked, or left out', async (t) => {
  const all = await read('list_dimensions');
  t.deepEqual(
    all.costCenters.map((c: Any) => [c.name, c.isGroup, c.children.map((x: Any) => [x.name, x.disabled])]),
    [
      [
        'Miền Bắc',
        true,
        [
          ['CN Hà Nội', false],
          ['CN Hải Phòng', true],
        ],
      ],
      ['Văn Phòng', false, []],
    ],
    'top-level first, each with its children; the disabled one marked'
  );
  t.deepEqual(
    all.projects.map((p: Any) => [p.name, p.status, p.disabled]),
    [
      ['DA Cũ', 'open', true],
      ['DA Kho 2026', 'closed', false],
    ],
    'the projects, by name'
  );
  const enabled = await read('list_dimensions', { includeDisabled: false });
  t.deepEqual(
    [
      enabled.costCenters.find((c: Any) => c.name === 'Miền Bắc').children.map((x: Any) => x.name),
      enabled.projects.map((p: Any) => p.name),
    ],
    [['CN Hà Nội'], ['DA Kho 2026']],
    'includeDisabled false: the disabled ones left out'
  );
});

closeTestFyo(fyo, __filename);
