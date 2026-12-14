/**
 * G3 S7 (D4): SettingsRow and SettingsGroup (ui/src/components/ui). Each
 * kind's markup and roles; Change opens the row in place, with focus on
 * its first field, and Cancel or a save puts focus back on Change; the
 * reason is required and `save` carries it; a failed save keeps the editor
 * open and says why; one row is open at a time, across a page's groups
 * (an unchanged row closes, a row with edits asks to save or cancel first).
 *
 * Focus moves through lib/focusHeading's focusAfter (a turn later, by
 * selector); the spec replaces it and reads where each move went.
 */
import path from 'path';
import test from 'tape';
import { defineComponent, h, ref } from 'vue';
import type { DefineComponent, Ref } from 'vue';
import { provideSettingsRows } from '../src/lib/settingsRows';
import { allNodes, loadSfc, mountSfc, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const UI = path.resolve(__dirname, '../src/components/ui');
const focused: string[] = [];
let checkedThere = true;
const Row = loadSfc(path.join(UI, 'SettingsRow.vue'), {
  '../../lib/focusHeading': {
    focusAfter: async (sel: string) => {
      focused.push(sel);
      // task set3 P3 S3-1: whether a checked radio is there to take focus.
      return !sel.includes(':checked') || checkedThere;
    },
  },
}) as DefineComponent;
const Group = loadSfc(path.join(UI, 'SettingsGroup.vue')) as DefineComponent;

const byId = (root: TestNode, id: string) =>
  allNodes(root).find((n) => n.props.id === id) ?? null;
const within = (root: TestNode | null, test: string) =>
  root
    ? allNodes(root).find((n) => n.props['data-test'] === test) ?? null
    : null;
const press = (n: TestNode | null) => {
  if (typeof n?.props.onClick !== 'function') throw new Error('no click');
  (n.props.onClick as (e: unknown) => void)({});
};
const submit = (root: TestNode, base: string) => {
  const form = byId(root, `${base}-edit`);
  if (typeof form?.props.onSubmit !== 'function') throw new Error('no form');
  (form.props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
};
const type = (root: TestNode, id: string, value: string) => {
  const el = byId(root, id);
  (el?.props.onInput as (e: unknown) => void)({ target: { value } });
};
/** The row element (its data-test="setting") around an id. */
const rowOf = (root: TestNode, base: string) => {
  let n = byId(root, `${base}-label`);
  while (n && n.props['data-test'] !== 'setting') n = n.parent;
  return n;
};
const isOpen = (root: TestNode, base: string) => !!byId(root, `${base}-edit`);

test('SettingsRow G3 S7: each kind’s markup and roles', async (t) => {
  const kinds = mountSfc(
    defineComponent({
      render: () =>
        h('div', [
          h(Row, {
            kind: 'change',
            idBase: 'c',
            label: 'Name',
            value: 'Sample Co.',
            help: 'On invoices.',
          }),
          h(Row, {
            kind: 'change',
            idBase: 'v',
            label: 'Name',
            value: 'Sample Co.',
            readOnly: true,
          }),
          h(Row, {
            kind: 'agent',
            idBase: 'a',
            label: 'Exchange gain',
            value: '515',
            to: '/cit-return',
            linkLabel: 'CIT return',
          }),
          h(Row, {
            kind: 'fixed',
            idBase: 'f',
            label: 'Currency',
            value: 'VND',
            why: 'Fixed once stock has posted.',
          }),
          h(Row, {
            kind: 'open',
            idBase: 'o',
            label: 'Sign-ins',
            value: '3 people',
            to: '/settings/sign-ins',
          }),
        ]),
    }),
    {}
  );
  await settle();
  const r = kinds.root;
  const change = byId(r, 'c-change');
  t.equal(byId(r, 'c-label')?.tag, 'h3', 'the label is the row’s heading');
  t.equal(textOf(change!).trim(), 'Change', 'change: a Change button');
  t.equal(
    change?.props['aria-label'],
    'Change Name',
    'its name says which setting'
  );
  t.equal(
    change?.props['aria-expanded'],
    'false',
    'closed: aria-expanded false'
  );
  t.equal(
    change?.props['aria-controls'],
    undefined,
    'no aria-controls: the editor isn’t there while Change is'
  );
  t.equal(
    byId(r, 'c-saved')?.props.role,
    'status',
    'a polite status line, there before it says anything'
  );
  t.ok(textOf(rowOf(r, 'c')!).includes('On invoices.'), 'what it does');
  t.equal(byId(r, 'v-change'), null, 'read only (a viewer): no Change');
  t.ok(textOf(rowOf(r, 'v')!).includes('Sample Co.'), 'but the value');

  const agent = rowOf(r, 'a');
  t.equal(
    textOf(within(agent, 'setting-agent')!).trim(),
    'Set by your agent',
    'agent: “Set by your agent”'
  );
  t.deepEqual(
    [
      within(agent, 'setting-link')?.props.to,
      textOf(within(agent, 'setting-link')!),
    ],
    ['/cit-return', 'CIT return'],
    'and the link to where it is managed'
  );
  t.equal(within(agent, 'setting-change'), null, 'no Change');

  const fixed = rowOf(r, 'f');
  t.equal(
    textOf(within(fixed, 'setting-fixed')!).trim(),
    'Fixed',
    'fixed: “Fixed”'
  );
  t.ok(textOf(fixed!).includes('Fixed once stock has posted.'), 'with why');
  t.equal(within(fixed, 'setting-change'), null, 'no Change');

  const open = within(rowOf(r, 'o'), 'setting-open');
  t.deepEqual(
    [textOf(open!).trim(), open?.props['aria-label'], open?.props.to],
    ['Open', 'Open Sign-ins', '/settings/sign-ins'],
    'open: Open, named for the register, to its page'
  );
  kinds.unmount();
});

/** One change row the spec drives: its saving and error as a page sets them. */
function oneRow(more: Record<string, unknown> = {}) {
  const saving = ref(false);
  const error = ref('');
  const saved = ref<string | boolean>('');
  const events: unknown[][] = [];
  const m = mountSfc(
    defineComponent({
      render: () =>
        h(
          Row,
          {
            kind: 'change',
            idBase: 'n',
            label: 'Name',
            value: 'Sample Co.',
            saving: saving.value,
            error: error.value,
            saved: saved.value,
            onSave: (reason: string) => events.push(['save', reason]),
            onCancel: () => events.push(['cancel']),
            onOpen: () => events.push(['open']),
            ...more,
          },
          () => h('input', { id: 'n-field', 'data-test': 'the-field' })
        ),
    }),
    {}
  );
  return { m, saving, error, saved, events };
}

test('SettingsRow G3 S7: Change opens the row in place and gives way to it, with focus on its first field; Cancel closes it, drops the reason, and brings Change back with focus', async (t) => {
  const { m, events } = oneRow();
  focused.length = 0;
  press(byId(m.root, 'n-change'));
  await settle();
  t.equal(
    byId(m.root, 'n-change'),
    null,
    'S7b: open, Change gives way: Save and Cancel are the only actions'
  );
  const form = byId(m.root, 'n-edit');
  t.deepEqual(
    [form?.tag, form?.props.role, form?.props['aria-labelledby']],
    ['form', 'group', 'n-label'],
    'the editor: a form, a group named by the label'
  );
  t.ok(within(form, 'the-field'), 'the page’s field first, in the slot');
  t.ok(byId(m.root, 'n-reason'), 'then the reason');
  t.ok(
    within(form, 'setting-save') && within(form, 'setting-cancel'),
    'then Save and Cancel'
  );
  t.deepEqual(
    focused,
    ['#n-edit :is(input, select, textarea, button)'],
    'focus goes to its first field'
  );
  t.deepEqual(events, [['open']], 'the page hears it opened');

  type(m.root, 'n-reason', 'typed');
  focused.length = 0;
  press(within(byId(m.root, 'n-edit'), 'setting-cancel'));
  await settle();
  t.notOk(isOpen(m.root, 'n'), 'Cancel closes it');
  t.equal(
    byId(m.root, 'n-change')?.props['aria-expanded'],
    'false',
    'Change is back, collapsed'
  );
  t.deepEqual(focused, ['#n-change'], 'and focus goes back to it');
  t.deepEqual(events.at(-1), ['cancel'], 'the page hears it, to drop its edit');
  press(byId(m.root, 'n-change'));
  await settle();
  t.equal(
    byId(m.root, 'n-reason')?.props.value,
    '',
    'opened again: the reason typed before is gone'
  );
  m.unmount();
});

test('SettingsRow task set3 P3 (Product/UX S3-1): with focusChecked, the row opens on its checked radio, as Tab does in a radio group; none checked, its first field; without it, as before', async (t) => {
  const { m } = oneRow({ focusChecked: 'n-choice' });
  focused.length = 0;
  checkedThere = true;
  press(byId(m.root, 'n-change'));
  await settle();
  t.deepEqual(
    focused,
    ['#n-edit input[type=radio][name="n-choice"]:checked'],
    'focus on the choice in force'
  );
  press(within(byId(m.root, 'n-edit'), 'setting-cancel'));
  await settle();
  focused.length = 0;
  checkedThere = false;
  press(byId(m.root, 'n-change'));
  await settle();
  t.deepEqual(
    focused,
    [
      '#n-edit input[type=radio][name="n-choice"]:checked',
      '#n-edit :is(input, select, textarea, button)',
    ],
    'none checked: the first field'
  );
  checkedThere = true;
  m.unmount();
  const plain = oneRow();
  focused.length = 0;
  press(byId(plain.m.root, 'n-change'));
  await settle();
  t.deepEqual(
    focused,
    ['#n-edit :is(input, select, textarea, button)'],
    'without focusChecked: the first field, as before'
  );
  plain.m.unmount();
  t.end();
});

test('SettingsRow G3 S7: the reason is required; Save emits `save` with it; saving waits, then the row closes, says Saved and puts focus back on Change', async (t) => {
  const { m, saving, saved, events } = oneRow();
  press(byId(m.root, 'n-change'));
  await settle();
  events.length = 0;
  focused.length = 0;
  submit(m.root, 'n');
  await settle();
  t.deepEqual(events, [], 'no reason: nothing saved');
  t.equal(
    byId(m.root, 'n-reason')?.props['aria-invalid'],
    true,
    'the reason is marked invalid'
  );
  t.equal(
    textOf(within(byId(m.root, 'n-edit'), 'field-error')!),
    'Give a reason.',
    'and says so'
  );
  t.deepEqual(focused, ['#n-reason'], 'focus goes to the reason');

  type(m.root, 'n-reason', '  New trading name from 1 January.  ');
  await settle();
  submit(m.root, 'n');
  await settle();
  t.deepEqual(
    events,
    [['save', 'New trading name from 1 January.']],
    'Save emits `save` with the reason, trimmed'
  );

  saving.value = true;
  await settle();
  const save = within(byId(m.root, 'n-edit'), 'setting-save');
  t.deepEqual(
    [textOf(save!).trim(), save?.props.disabled, save?.props['aria-busy']],
    ['Saving…', true, true],
    'saving: Save says so and waits'
  );
  t.equal(
    within(byId(m.root, 'n-edit'), 'setting-cancel')?.props.disabled,
    true,
    'Cancel waits too'
  );
  focused.length = 0;
  saved.value = true;
  saving.value = false;
  await settle();
  t.notOk(isOpen(m.root, 'n'), 'saved: the row closes');
  t.ok(byId(m.root, 'n-change'), 'Change is back');
  t.equal(
    textOf(byId(m.root, 'n-saved')!).trim(),
    'Saved.',
    'and says Saved in its status line'
  );
  t.deepEqual(focused, ['#n-change'], 'focus back on Change');
  m.unmount();
});

test('SettingsRow G3 S7: a failed save keeps the editor open, with the reason, and says why', async (t) => {
  const { m, saving, error } = oneRow();
  press(byId(m.root, 'n-change'));
  await settle();
  type(m.root, 'n-reason', 'Because.');
  submit(m.root, 'n');
  saving.value = true;
  await settle();
  focused.length = 0;
  error.value = 'The approval key didn’t sign the change.';
  saving.value = false;
  await settle();
  t.ok(isOpen(m.root, 'n'), 'still open');
  t.equal(byId(m.root, 'n-change'), null, 'Change still gives way to it');
  t.equal(byId(m.root, 'n-reason')?.props.value, 'Because.', 'the reason kept');
  const alert = byId(m.root, 'n-error');
  t.ok(
    textOf(alert!).includes('Not saved') &&
      textOf(alert!).includes('The approval key didn’t sign the change.'),
    'the failure, said in the row'
  );
  t.deepEqual(focused, ['#n-error'], 'focus goes to it');
  t.equal(textOf(byId(m.root, 'n-saved')!).trim(), '', 'nothing said saved');
  m.unmount();
});

test('SettingsRow task set3 (set1 FU 6, Product/UX Q6): saving ends refused at a field: the row stays open, says nothing of its own, keeps the reason; the next good save closes it', async (t) => {
  const fieldError = ref(false);
  const { m, saving, saved } = oneRow({
    get fieldError() {
      return fieldError.value;
    },
  });
  press(byId(m.root, 'n-change'));
  await settle();
  type(m.root, 'n-reason', 'New GSTIN.');
  submit(m.root, 'n');
  saving.value = true;
  await settle();
  focused.length = 0;
  // The page puts the core's refusal at its field and marks the row.
  fieldError.value = true;
  saved.value = true;
  saving.value = false;
  await settle();
  t.ok(isOpen(m.root, 'n'), 'still open');
  t.equal(byId(m.root, 'n-error'), null, 'no Alert of the row’s own');
  t.equal(textOf(byId(m.root, 'n-saved')!).trim(), '', 'and no “Saved”');
  t.equal(
    byId(m.root, 'n-reason')?.props.value,
    'New GSTIN.',
    'the reason kept'
  );
  t.deepEqual(focused, [], 'focus stays with the page (it focuses its field)');

  fieldError.value = false;
  submit(m.root, 'n');
  saving.value = true;
  await settle();
  saving.value = false;
  await settle();
  t.notOk(isOpen(m.root, 'n'), 'the next good save closes it');
  t.equal(textOf(byId(m.root, 'n-saved')!).trim(), 'Saved.', 'and says Saved');
  m.unmount();
});

test('SettingsRow task set3 (Product/UX Q1): an open row without `to` has no button; its `body` slot sits inside the row, under its words', async (t) => {
  const m = mountSfc(
    defineComponent({
      render: () =>
        h(
          Row,
          {
            kind: 'open',
            idBase: 'b',
            label: 'Shareholders',
            value: 'A 60%, B 40%',
          },
          { body: () => h('form', { 'data-test': 'register-form' }) }
        ),
    }),
    {}
  );
  await settle();
  const row = rowOf(m.root, 'b');
  t.equal(within(row, 'setting-open'), null, 'no Open button without `to`');
  const body = within(row, 'setting-body');
  t.ok(body, 'the body, inside the row');
  t.ok(within(body, 'register-form'), 'holding the register’s form');
  t.ok(textOf(row!).includes('A 60%, B 40%'), 'under what is in force');
  m.unmount();
});

/** Rows in groups as a page puts them; `dirty` per row, as the page knows. */
function page(groups: string[][], dirty: Ref<Record<string, boolean>>) {
  return mountSfc(
    defineComponent({
      setup() {
        provideSettingsRows();
        return () =>
          h(
            'div',
            groups.map((rows, g) =>
              h(Group, { idBase: `g${g}`, title: `Group ${g}` }, () =>
                rows.map((id) =>
                  h(Row, {
                    kind: 'change',
                    idBase: id,
                    label: id,
                    value: 'x',
                    dirty: dirty.value[id] ?? false,
                  })
                )
              )
            )
          );
      },
    }),
    {}
  );
}

test('SettingsGroup G3 S7: a heading and a card of rows; one row open at a time, in a group and across the page', async (t) => {
  const dirty = ref<Record<string, boolean>>({});
  const m = page([['a', 'b'], ['c']], dirty);
  await settle();
  const group = allNodes(m.root).find(
    (n) => n.props['data-test'] === 'settings-group'
  );
  t.deepEqual(
    [
      group?.tag,
      group?.props['aria-labelledby'],
      byId(m.root, 'g0-title')?.tag,
    ],
    ['section', 'g0-title', 'h2'],
    'a group: a section named by its h2'
  );

  press(byId(m.root, 'a-change'));
  await settle();
  press(byId(m.root, 'b-change'));
  await settle();
  t.deepEqual(
    [isOpen(m.root, 'a'), isOpen(m.root, 'b')],
    [false, true],
    'unchanged: opening b closes a'
  );
  press(byId(m.root, 'c-change'));
  await settle();
  t.deepEqual(
    [isOpen(m.root, 'b'), isOpen(m.root, 'c')],
    [false, true],
    'and across groups: c closes b'
  );

  // c has an edit: a reason typed.
  type(m.root, 'c-reason', 'half done');
  await settle();
  focused.length = 0;
  press(byId(m.root, 'a-change'));
  await settle();
  t.deepEqual(
    [isOpen(m.root, 'a'), isOpen(m.root, 'c')],
    [false, true],
    'c has a reason typed: a doesn’t open, c stays'
  );
  t.equal(
    textOf(byId(m.root, 'c-busy')!).trim(),
    'Save or cancel this change first.',
    'c says to save or cancel first'
  );
  t.deepEqual(focused, ['#c-busy'], 'and takes focus');
  t.equal(
    byId(m.root, 'c-reason')?.props.value,
    'half done',
    'its reason kept'
  );

  // The page's field changed (dirty), no reason: still an edit.
  press(within(byId(m.root, 'c-edit'), 'setting-cancel'));
  await settle();
  press(byId(m.root, 'b-change'));
  dirty.value = { b: true };
  await settle();
  press(byId(m.root, 'c-change'));
  await settle();
  t.deepEqual(
    [isOpen(m.root, 'b'), isOpen(m.root, 'c')],
    [true, false],
    'b’s field changed: c doesn’t open'
  );
  t.ok(byId(m.root, 'b-busy'), 'b asks to save or cancel first');

  press(within(byId(m.root, 'b-edit'), 'setting-cancel'));
  dirty.value = {};
  await settle();
  press(byId(m.root, 'c-change'));
  await settle();
  t.ok(isOpen(m.root, 'c'), 'once b is cancelled, c opens');
  m.unmount();
});
