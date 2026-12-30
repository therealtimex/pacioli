/**
 * Issue 359, the owner's page and what the other pages say of the rules,
 * drawn with the server mocked, on made-up people and amounts:
 * - Settings → Approval rules: the rules in words; writing, changing and
 *   removing one; nothing saved before the owner saw what it would do and gave
 *   a reason; a refusal in words, and the rules read again when they changed;
 * - rules that can't be trusted: the owner's choice, with nothing chosen for
 *   them; rules not confirmed on this computer;
 * - Home, the request's page and the revoke dialog;
 * - what a rule doesn't cover or counts twice.
 * The server's side: agent-tools/tests/test…359, server/tests/testRulesRoutes359.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import {
  emptyForm,
  formHolds,
  formIssues,
  kindName,
  formOf,
  ruleNotes,
  ruleOf,
  rulesBlockers,
} from '../src/lib/approvalRules';
import type { RuleToSave } from '../src/lib/approvalRules';
import * as build from '../src/lib/build';
import { OWNER_PAGES, redirectFor } from '../src/lib/credentials';
import { rulesReason } from '../src/lib/approvalRules';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import {
  approvalRulesNext,
  batchRulesNext,
  batchStopText,
  ownAgainKey,
  refusalText,
} from '../src/lib/ownDraft';
import { passkeyWords, WAITS_FOR_PASSKEY } from '../src/lib/passkeyWords';
import { rulesRefusal, RULES_REFUSALS } from '../src/lib/rulesRefused';
import { canRequestAgain } from '../src/lib/till';
import { postingNotice } from '../src/lib/view';
import { LANGUAGES } from '../src/locales';
import {
  ALL_WAITING,
  CANCELS,
  IN_FORCE,
  LAN,
  MAI,
  NAM,
  named,
  NO_RULES,
  OLDER_ENDS_AGAIN,
  OLDER_FILE,
  OLDER_WITH_RULES,
  ON_REQUEST,
  PAYMENTS,
  PREVIEW,
  QUIET_PREVIEW,
  RULES,
  TO_CONFIRM,
  UNVERIFIED,
} from '../gallery/sample/rules';
import type { RulesPageView } from '../../agent-tools/ruleViewTypes';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/ApprovalRules.vue');
const part = (name: string) => path.join(src, 'components', `${name}.vue`);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

let ses: typeof import('../src/lib/session') | null = null;
let before: Record<string, unknown> | null = null;
const added: string[] = [];
/** Signed in as the owner, or as a named approver. */
function as(who: 'owner' | 'approver', lang: Lang = 'en') {
  if (!ses) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
      added.push('navigator');
    }
    if (!('window' in g)) {
      const kept: Record<string, string> = {};
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
        sessionStorage: {
          getItem: (k: string) => kept[k] ?? null,
          setItem: (k: string, v: string) => void (kept[k] = v),
          removeItem: (k: string) => void delete kept[k],
        },
      };
      added.push('window');
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    ses = require('../src/lib/session') as typeof import('../src/lib/session');
    before = { ...ses.session, decider: { ...ses.session.decider } };
  }
  ses.signIn(
    'synthetic-key',
    'Sample Owner',
    'approver',
    null,
    who === 'owner' ? 'owner' : NAM.id
  );
  Object.assign(ses.session, { lang, companyView: null });
}

type Call = [string, ...Any[]];
/** The server: what it was asked, and answers that a test can change. */
function server(rules: RulesPageView, more: Record<string, Any> = {}) {
  const calls: Call[] = [];
  const is = {
    rules,
    preview: PREVIEW as Any,
    refuse: null as unknown,
    passkeys: { registered: false, asking: false } as Any,
  };
  const answer =
    (name: string, value: () => unknown) =>
    async (_token: string, ...args: Any[]) => {
      calls.push([name, ...args]);
      if (is.refuse && name !== 'approvalRules') throw is.refuse;
      return value();
    };
  return {
    calls,
    is,
    of: (name: string) => calls.filter((c) => c[0] === name),
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        token: () => 'synthetic-key',
        handleError: (e: unknown) => {
          const r =
            e instanceof ApiError &&
            (passkeyWords(e) ?? rulesRefusal(e, ses!.t('rules.owner')));
          return r ? ses!.t(r.key, r.params) : String(e);
        },
        api: {
          approvalRules: answer('approvalRules', () => ({ rules: is.rules })),
          previewApprovalRules: answer('preview', () => ({
            preview: is.preview,
          })),
          saveApprovalRules: answer('save', () => ({ changed: true })),
          confirmApprovalRules: answer('confirm', () => ({})),
          confirmApprovalRulesHere: answer('confirmHere', () => ({})),
          goOnWithOlderFile: answer('olderFile', () => ({})),
          passkeys: answer('passkeys', () => is.passkeys),
          ...more,
        },
      },
    },
  };
}
type Page = Awaited<ReturnType<typeof mountPage>>;
const call = async (n: TestNode | null | undefined, on: string, arg: Any) => {
  const h = n?.props[on] as Any;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') await f(arg);
  await settle();
};
const click = (n: TestNode | null | undefined) =>
  call(n, 'onClick', { preventDefault() {} });
const type = (n: TestNode | null | undefined, value: string) =>
  call(n, 'onInput', { target: { value } });
/** Its lines, as drawn. */
const linesOf = (n: TestNode) =>
  allNodes(n)
    .filter((x) => x.tag === 'p')
    .map(flat)
    .join(' | ');
const submit = (n: TestNode | null | undefined) =>
  call(n, 'onSubmit', { preventDefault() {} });
/** Ticks boxes: v-model of several checkboxes is one list. */
const tick = async (page: Page, test: string, values: string[]) => {
  const box = page.byTest(test)[0];
  await call(box, 'onUpdate:modelValue', values);
};
const flat = (n: TestNode) => textOf(n).replace(/\s+/g, ' ').trim();
const open = async (s: ReturnType<typeof server>) => {
  const page = await mountPage(PAGE, {
    route: '/settings/approval-rules',
    mocks: s.mocks as Any,
  });
  await waitFor(
    () =>
      page.byTest('rules-add').length + page.byTest('rules-to-confirm').length >
      0
  );
  return page;
};

test('359 page: the owner’s only', (t) => {
  t.ok(OWNER_PAGES.has('approval-rules'));
  t.equal(redirectFor('approver', true, 'approval-rules'), 'home');
  t.equal(redirectFor('viewer', false, 'approval-rules'), 'list');
  t.equal(redirectFor('approver', false, 'approval-rules'), null);
  t.end();
});

test('359 page: the rules in force, in words', async (t) => {
  as('owner');
  const page = await open(server(RULES));
  try {
    t.deepEqual(page.byTest('rule-words').slice(0, 2).map(linesOf), [
      'Rule R1 | Posting: Payment made | Above 50,000,000 VND | Approved by one of: You (the owner), Mai Sample | Added up with others dated or asked for within 7 days of each other',
      'Rule R2 | Cancelling: Everything that posts | Any amount | Approved only by: You (the owner)',
    ]);
    t.equal(page.byTest('rules-check').length, 0, 'nothing to save');
    t.equal(page.byTest('rules-here').length, 0);
    t.equal(page.byTest('rules-without').length, 0);
    const history = page.text('rules-history');
    for (const said of [
      'Cancelling is mine alone',
      'New approver key',
      'Confirmed by the owner.',
      'This version can’t be read.',
      'Pacioli can’t check this one.',
    ])
      t.ok(history.includes(said), said);
  } finally {
    page.unmount();
  }
  t.end();
});

test('403: customs papers are said not to be covered, in Vietnam', async (t) => {
  as('owner');
  for (const country of ['Vietnam', 'United States']) {
    Object.assign(ses!.session, { companyView: { country } });
    const page = await open(server(RULES));
    try {
      t.equal(
        page.byTest('rules-limits-customs').length,
        country === 'Vietnam' ? 1 : 0,
        country
      );
    } finally {
      page.unmount();
    }
  }
  Object.assign(ses!.session, { companyView: null });
  t.end();
});

test('359 page: the first rule, written, checked and saved with a reason', async (t) => {
  as('owner');
  const s = server(NO_RULES);
  const page = await open(s);
  try {
    t.equal(
      page.text('rules-none'),
      'No rules. You or any named approver can approve every document.'
    );
    await click(page.one('rules-add'));
    t.ok(
      page.text('rules-not-yet').startsWith(`${LAN.name}: make a new sign-in`),
      'who can’t be named yet'
    );
    // Nothing given: every reason, and no rule.
    await submit(page.one('rule-form'));
    const form = flat(page.one('rule-form')!);
    t.ok(form.includes('Tick at least one kind of document.'));
    t.ok(form.includes('Tick at least one person.'));
    t.equal(page.byTest('rules-check').length, 0);

    await tick(page, 'rule-kind', ['submit:Payment:pay']);
    await tick(page, 'rule-person', ['owner', MAI.id]);
    await type(page.one('rule-above'), '50000000');
    t.equal(page.text('rule-above-typed'), '50,000,000 VND', 'read back');
    // Issue 375: what a rule on payments holds, and what it doesn't.
    t.ok(
      page
        .text('rule-notes')
        .includes(
          'This rule also holds journal entries that move money on an account of the type Bank or Cash. Money paid from an account of another type'
        ),
      'what it holds and what it doesn’t'
    );
    const lan = page
      .byTest('rule-person')
      .find((n) => n.props.value === LAN.id);
    t.equal(lan?.props.disabled, true, 'can’t be ticked');
    await submit(page.one('rule-form'));
    t.equal(page.byTest('rule-form').length, 0);
    t.equal(
      s.calls.filter((c) => c[0] !== 'passkeys').length,
      1,
      'read once; nothing sent by writing it'
    );

    await click(page.one('rules-check'));
    const { id: _, ...bare } = PAYMENTS;
    t.deepEqual(
      s.of('preview'),
      [['preview', { rules: [bare], from: null }]],
      'asked what it would do'
    );
    const review = page.text('rules-review');
    for (const said of [
      'Nothing is saved yet.',
      'From now on this company posts only through Pacioli’s server.',
      'Don’t open this company with an older Pacioli afterwards',
      'APR-0052: Payment PAY-1022',
      'And 1 more.',
      'BAT-0009: Purchase invoice PINV-1031',
      'rules R1, R3 can apply to the same document',
      'Rules R1, R4 can apply to one session',
      'The last 30 days, had these rules applied',
      'Of 240 documents asked for, a rule would have applied to 12.',
      'R1: 9, of which 4 only because they are added up',
      'R2: 3',
    ])
      t.ok(review.includes(said), said);

    await click(page.one('rules-save'));
    t.equal(s.of('save').length, 0, 'not without a reason');
    t.ok(
      page.text('rules-review').includes(ses!.t('credentials.reasonRequired'))
    );
    await type(page.one('rules-reason'), 'Large payments');
    s.is.rules = RULES;
    await click(page.one('rules-save'));
    t.equal(s.of('save').length, 1);
    const sent = s.of('save')[0][1];
    t.deepEqual([sent.rules, sent.from], [[bare], null]);
    t.ok(JSON.stringify(sent).includes('Large payments'), 'with the reason');
    t.equal(
      page.text('rules-notice'),
      'The approval rules are saved and in force.'
    );
    t.equal(page.byTest('rules-reason').length, 0, 'the dialog is closed');
    t.equal(page.byTest('rule-words').length > 1, true, 'read again');
  } finally {
    page.unmount();
  }
  t.end();
});

test('359 page: changing, removing, and taking it all back', async (t) => {
  as('owner');
  const s = server(RULES);
  s.is.preview = {
    ...QUIET_PREVIEW,
    lookBack: {
      days: 30,
      looked: 0,
      cut: false,
      documents: 0,
      byRule: [{ rule: 'R1', documents: 0, onlyTogether: 0 }],
    },
  };
  const page = await open(s);
  try {
    await click(page.byTest('rule-edit')[0]);
    t.equal(page.one('rule-above')?.props.value, '50000000', 'as it is');
    await submit(page.one('rule-form'));
    t.equal(page.byTest('rules-check').length, 0, 'nothing was changed');

    await click(page.byTest('rule-remove')[1]);
    t.equal(page.byTest('rule').length, 1);
    await click(page.one('rules-check'));
    t.ok(
      page.text('rules-review').includes('Nothing was asked for in that time.')
    );
    t.equal(page.byTest('rules-look-back').length, 0, 'no line of zeros');
    await click(page.one('rules-review-back'));
    await click(page.one('rules-discard'));
    t.equal(page.byTest('rule').length, 2, 'back as they were');

    await click(page.byTest('rule-remove')[0]);
    await click(page.byTest('rule-remove')[0]);
    await click(page.one('rules-check'));
    t.ok(page.text('rules-all-gone').includes('You are removing all rules.'));
    t.equal(page.byTest('rules-first').length, 0, 'not the first time');
    for (const quiet of [
      'rules-nobody',
      'rules-till',
      'rules-wouldBlock',
      'rules-forNobody',
    ])
      t.equal(page.byTest(quiet).length, 0, `${quiet}: nothing to say`);
    t.deepEqual(s.of('preview')[1][1], {
      rules: [],
      from: { version: 3, hash: IN_FORCE.hash },
    });
  } finally {
    page.unmount();
  }
  t.end();
});

test('360 page: before the first rule that asks for a passkey, what is lost with them', async (t) => {
  as('owner');
  const passkey = (more = {}) => ({
    ...{ counts: true, approverCredential: 'owner', ...more },
  });
  const askFor = async (passkeys: object[]) => {
    const s = server(RULES);
    s.is.passkeys = { registered: true, asking: false, passkeys };
    const page = await open(s);
    await click(page.byTest('rule-edit')[0]);
    await call(page.one('rule-passkey'), 'onUpdate:modelValue', true);
    await submit(page.one('rule-form'));
    await click(page.one('rules-check'));
    return page;
  };
  const one = await askFor([
    passkey(),
    passkey({ counts: false }),
    passkey({ approverCredential: 'APC-0001' }),
  ]);
  try {
    const said = one.text('rules-passkey-first');
    for (const words of [
      'If you lose all your passkeys and the recovery code',
      'You can never again approve what needs a passkey, or change the rules',
      'Keep the code on paper',
      'You have only one passkey now.',
    ])
      t.ok(said.includes(words), words);
  } finally {
    one.unmount();
  }
  const two = await askFor([passkey(), passkey()]);
  try {
    t.equal(two.byTest('rules-passkey-first').length, 1, 'with two as well');
    t.equal(two.byTest('rules-passkey-only').length, 0);
  } finally {
    two.unmount();
  }
  t.end();
});

test('360 page: a rule’s passkey stays when another rule changes; saving waits', async (t) => {
  as('owner');
  const [first, ...rest] = RULES.inForce!.rules;
  const s = server({
    ...RULES,
    inForce: {
      ...RULES.inForce!,
      rules: [{ ...first, passkey: true, deviceBound: true }, ...rest],
    },
  });
  s.is.passkeys = { registered: true, asking: true };
  const page = await open(s);
  try {
    const said = page.text('rule-words');
    for (const words of [
      'Only with a passkey, on the approver’s own device',
      'can’t be copied to other devices',
    ])
      t.ok(said.includes(words), words);
    await click(page.byTest('rule-remove')[1]);
    await click(page.one('rules-check'));
    const [sent] = s.of('preview')[0][1].rules;
    t.deepEqual([sent.passkey, sent.deviceBound], [true, true], 'both kept');
    t.ok(page.text('rules-notes').includes('the tax code or the VND rates'));
    t.equal(page.byTest('rules-asks-again').length, 0, 'it asks already');
    t.equal(page.byTest('rules-passkey-first').length, 0, 'not the first');
    await type(page.one('rules-reason'), 'One less');
    s.is.refuse = new ApiError(202, WAITS_FOR_PASSKEY, 'x', {
      change: 'CHG-000003',
      confirmOn: 'https://approve.example.test',
    });
    await click(page.one('rules-save'));
    t.equal(page.byTest('rules-save').length, 0, 'nothing more to do here');
    t.ok(page.text('rules-wait').includes('CHG-000003'), 'no error');
    t.equal(page.byTest('rule').length, 2, 'the rules in force, as they were');
  } finally {
    page.unmount();
  }

  const off = server(RULES);
  off.is.passkeys = { registered: true, asking: false };
  const again = await open(off);
  try {
    await click(again.byTest('rule-remove')[1]);
    await click(again.one('rules-check'));
    t.ok(again.text('rules-asks-again').includes('asks for them again'));
  } finally {
    again.unmount();
  }
  t.end();
});

test('359 page: refused, as the rules changed meanwhile: said, read again, the change kept', async (t) => {
  as('owner');
  const s = server(RULES);
  const page = await open(s);
  try {
    await click(page.byTest('rule-remove')[1]);
    s.is.refuse = new ApiError(409, 'CONFLICT', 'x', {
      reason: 'RULES_CHANGED',
    });
    await click(page.one('rules-check'));
    t.ok(
      page
        .text('rules-check-error')
        .startsWith('The approval rules changed since this page showed them.')
    );
    t.equal(s.of('approvalRules').length, 2, 'read again');
    t.equal(page.byTest('rule').length, 1, 'my change is still there');
  } finally {
    page.unmount();
  }
  t.end();
});

test('359 page: rules that can’t be trusted: the owner chooses, nothing is chosen for them', async (t) => {
  as('owner');
  const s = server(UNVERIFIED);
  const page = await open(s);
  try {
    const text = page.text('rules-to-confirm');
    for (const said of [
      'Until you choose, nothing is approved or posted',
      'Pacioli last ran this company with version 3 of',
      'From the company file. It says it was set by Sample Owner. Pacioli can’t check that.',
      'From the copy beside the company file: what Pacioli last ran with. Set by Sample Owner, signed with today’s approver key.',
      'Confirming ends the sign-ins of Mai Sample',
      '2 approved requests that haven’t posted yet lapse: each needs a new approval.',
    ])
      t.ok(text.includes(said), said);
    t.equal(page.byTest('rules-add').length, 0, 'no editing meanwhile');
    t.equal(page.byTest('rules-offered').length, 2);

    const form = allNodes(page.root).find((n) => n.props.onSubmit);
    await submit(form);
    t.equal(s.of('confirm').length, 0, 'nothing chosen: nothing sent');
    t.ok(page.text('rules-to-confirm').includes('Choose which rules apply.'));

    await call(page.byTest('rules-choice')[1], 'onUpdate:modelValue', 1);
    await submit(form);
    t.equal(s.of('confirm').length, 0, 'not without a reason');
    await type(page.one('rules-confirm-reason'), 'The newest ones');
    s.is.rules = RULES;
    await submit(form);
    const sent = s.of('confirm')[0][1];
    t.deepEqual(
      [sent.choice, sent.seen],
      [{ version: 3, hash: IN_FORCE.hash }, TO_CONFIRM.seen],
      'the one chosen, and what was seen'
    );
    t.equal(page.text('rules-notice'), 'Confirmed. These rules are in force.');
  } finally {
    page.unmount();
  }

  const none = server(UNVERIFIED);
  const without = await open(none);
  try {
    await call(without.one('rules-choice-none'), 'onUpdate:modelValue', 'none');
    await type(without.one('rules-confirm-reason'), 'Start again');
    await submit(allNodes(without.root).find((n) => n.props.onSubmit));
    t.deepEqual(none.of('confirm')[0][1].choice, { rules: [] }, 'no rules');
  } finally {
    without.unmount();
  }

  const newer = await open(
    server({
      ...UNVERIFIED,
      toConfirm: { ...TO_CONFIRM, why: 'unknown_rule', way: 'update' },
    })
  );
  try {
    t.ok(newer.text('rules-to-confirm').includes('Update Pacioli.'));
    t.equal(newer.byTest('rules-confirm-send').length, 0, 'nothing to choose');
  } finally {
    newer.unmount();
  }
  t.end();
});

test('360 page: an older company file', async (t) => {
  as('owner');
  const s = server({ ...UNVERIFIED, toConfirm: OLDER_FILE });
  const page = await open(s);
  try {
    const said = page.text('older-file');
    for (const words of [
      'shows passkeys that the file doesn’t have, the first from ',
      'a newer good copy of the company file, that is the better way',
      'What was done after this backup isn’t in it',
      'any named approver can approve every document',
      'can’t be made or changed with your approver key alone',
    ])
      t.ok(said.includes(words), words);
    t.equal(page.byTest('rules-to-confirm').length, 0, 'nothing to choose');
    t.equal(page.byTest('rules-add').length, 0, 'and no rule to add');
    const form = () => allNodes(page.root).find((n) => n.props.onSubmit);
    await submit(form());
    t.equal(s.of('olderFile').length, 0, 'not without a reason');
    await type(page.one('older-file-reason'), 'My only backup');
    s.is.rules = NO_RULES;
    await submit(form());
    const [[, sent]] = s.of('olderFile');
    t.deepEqual(
      [sent.seen, sent.reason, sent.approverKind],
      [OLDER_FILE.seen, 'My only backup', 'human']
    );
    t.ok(page.text('rules-notice').includes('goes on as it is'));
  } finally {
    page.unmount();
  }
  const withRules = await open(
    server({ ...UNVERIFIED, toConfirm: OLDER_WITH_RULES })
  );
  try {
    const [own, newer] = OLDER_WITH_RULES.offered;
    const lists = (id: string) =>
      allNodes(withRules.one(id)!).filter(
        (n) => n.props['data-test'] === 'rule-words'
      ).length;
    t.equal(lists('older-file-after'), own.rules.length, 'its own hold');
    t.equal(lists('older-file-newer'), newer.rules.length, 'only shown');
    t.ok(withRules.text('older-file-newer').includes('can’t be chosen here'));
    t.equal(withRules.byTest('rules-choice-none').length, 0, 'no choice');
  } finally {
    withRules.unmount();
  }
  // Who is ended again, what lapses, and a rule that nobody can meet then.
  const ends = await open(
    server({ ...UNVERIFIED, toConfirm: OLDER_ENDS_AGAIN })
  );
  t.ok(ends.text('older-file-sign-ins').includes('Mai Sample: you revoked'));
  t.ok(ends.text('older-file-sign-ins').includes('Pacioli can’t tell about'));
  t.ok(ends.text('older-file-sign-ins').includes('2 approved requests'));
  t.ok(ends.text('older-file-not-met').includes('Rule R2: nobody it names'));
  ends.unmount();

  // Afterwards: to the sign-ins, and no change to the rules is offered.
  const s2 = server({ ...UNVERIFIED, toConfirm: OLDER_WITH_RULES });
  const after = await open(s2);
  await type(after.one('older-file-reason'), 'My only backup');
  s2.is.rules = {
    ...RULES,
    inForce: { ...IN_FORCE, people: [named(MAI, 'revoked')] },
    noChange: 'older_file',
  };
  await submit(allNodes(after.root).find((n) => n.props.onSubmit));
  t.equal(after.byTest('rules-to-sign-ins').length, 1, 'look through them');
  t.ok(after.text('rules-no-change').includes('put the newest good copy'));
  for (const id of ['rules-add', 'rule-edit', 'rule-remove'])
    t.ok(
      after.byTest(id).every((n) => n.props.disabled),
      `${id}: not here`
    );
  t.ok(after.byTest('rule-words').length > 0, 'the rules can still be read');
  const who = after.text('rules-sign-ins');
  t.ok(who.includes('Mai Sample: the sign-in is revoked'));
  t.notOk(who.includes('change the rule here'), 'no advice that can’t be done');
  after.unmount();
  const none = await open(server({ ...RULES, noChange: 'no_passkey' }));
  t.ok(none.text('rules-no-change').includes('with your recovery code'));
  none.unmount();
  const free = await open(server(RULES));
  t.equal(free.byTest('rules-no-change').length, 0);
  t.notOk(free.one('rules-add')!.props.disabled);
  free.unmount();

  const trace = await open(
    server({
      ...UNVERIFIED,
      toConfirm: { ...OLDER_WITH_RULES, way: 'newestFile' },
    })
  );
  t.ok(trace.text('older-file-stopped').includes('the newest good copy'));
  t.equal(trace.byTest('older-file-send').length, 0, 'no way on here');
  trace.unmount();
  for (const [way, sees] of [
    ['newestFile', 'the newest good copy of the company file'],
    ['passkeys', 'Until the passkeys are put right'],
    ['update', 'Update Pacioli.'],
  ] as const) {
    const stopped = await open(
      server({ ...UNVERIFIED, toConfirm: { ...TO_CONFIRM, way } })
    );
    t.ok(stopped.text('rules-to-confirm').includes(sees), sees);
    t.equal(stopped.byTest('rules-confirm-send').length, 0, 'no choice');
    stopped.unmount();
  }
  t.end();
});

test('359 page: every reason for not trusting them has its words', async (t) => {
  as('owner');
  const seen = new Set<string>();
  for (const over of [
    { why: 'changed' as const },
    { why: 'cannot_check' as const },
    { why: 'copy_unreadable' as const },
    { why: 'unknown_rule' as const },
    { why: 'older' as const },
    {
      why: 'older' as const,
      lastRan: null,
      missing: { version: 4, known: false },
    },
  ]) {
    const page = await open(
      server({ ...UNVERIFIED, toConfirm: { ...TO_CONFIRM, ...over } })
    );
    const words = page.where('data-why', over.why).map(flat).join('');
    t.notOk(/rules\.confirm/.test(words), `${over.why}: in words`);
    seen.add(words);
    page.unmount();
  }
  t.equal(seen.size, 6, 'each its own');
  t.end();
});

test('359 page: what the company file has and isn’t offered', async (t) => {
  as('owner');
  const [, copy] = TO_CONFIRM.offered;
  for (const [over, file, step] of [
    [{}, null, 'Choose one of the versions below, or start without rules'],
    [
      { file: 'none', offered: [copy] },
      'itself has no rules.',
      'Choose one of',
    ],
    [
      { file: 'unsigned', offered: [copy] },
      'aren’t signed with today’s approver key. They aren’t offered below',
      'Choose one of',
    ],
    [{ file: 'none', offered: [] }, 'itself has no rules.', 'no version to'],
  ] as const) {
    const toConfirm = { ...TO_CONFIRM, ...over } as Any;
    const page = await open(server({ ...UNVERIFIED, toConfirm }));
    const said = page.text('rules-to-confirm');
    t.ok(said.includes(step), step);
    t.equal(page.byTest('rules-confirm-file').length, file ? 1 : 0);
    if (file) t.ok(said.includes(file), file);
    page.unmount();
  }
  t.end();
});

test('359: why somebody can’t approve, where the decision is made', (t) => {
  const { t: tr, tn } = ses! as Any;
  const say = (names: string[], rules = ['R1'], me: string | null = null) =>
    rulesReason(
      {
        status: 'pending',
        rulesApply: rules.map((rule) => ({ rule })),
        whoCanApprove: names.map((name) => ({ id: name, name })),
      } as Any,
      me,
      { t: tr, tn, lang: 'en' }
    );
  t.equal(say(['Mai']), 'Rule R1 applies: only Mai can approve this.');
  t.equal(
    say(['Mai', 'Nam'], ['R1', 'R1', 'R3']),
    'Rules R1, R3 apply: only Mai or Nam can approve this.'
  );
  t.equal(
    say([]),
    'Nobody can approve this now. The owner has to change the rules.'
  );
  t.equal(say(['Mai', 'owner']), null, 'the owner can');
  t.equal(say(['Mai'], ['R1'], 'Mai'), null, 'and so can Mai');
  t.end();
});

test('359 page: once on another computer; who can’t approve; approved without the rules', async (t) => {
  as('owner');
  const s = server(ALL_WAITING);
  const page = await open(s);
  try {
    t.ok(page.text('rules-sign-ins').includes('Mai Sample: the sign-in isn’t'));
    t.ok(
      page.text('rules-sign-ins').includes('revoke the old sign-in'),
      'one that still has to be'
    );
    const without = page.text('rules-without');
    t.ok(without.includes('APR-0041: Payment PAY-1019 by Nam Sample'));
    t.ok(without.includes('BAT-0007: a batch by Nam Sample'));
    t.ok(without.includes('And 2 more.'));
    t.equal(
      without.split('Pacioli can’t check who approved it.').length,
      2,
      'only at the one that couldn’t be checked'
    );
    await click(page.one('rules-here-open'));
    await click(page.one('rules-here-send'));
    t.equal(s.of('confirmHere').length, 0, 'not without a reason');
    await type(page.one('rules-here-reason'), 'New computer');
    s.is.rules = RULES;
    await click(page.one('rules-here-send'));
    t.deepEqual(s.of('confirmHere')[0][1].shown, {
      version: 3,
      hash: IN_FORCE.hash,
    });
    t.equal(page.byTest('rules-here').length, 0, 'asked once');
  } finally {
    page.unmount();
  }
  t.end();
});

test('359 page: revoked with the confirmation: only a new sign-in is left to make', async (t) => {
  as('owner');
  const people = [{ ...MAI, signIn: 'revoked', checked: true, revokedAt: 'x' }];
  const page = await open(
    server({ ...RULES, inForce: { ...IN_FORCE, people } } as RulesPageView)
  );
  try {
    const said = page.text('rules-sign-ins');
    t.ok(said.includes('Mai Sample: the sign-in is revoked'), said);
    t.ok(said.includes('make a new sign-in under Users'));
    t.notOk(said.includes('revoke the old'), 'that is done');
    t.ok(
      flat(page.root).includes('Amounts split over different'),
      'and what adding up doesn’t catch'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('359 request: approved, and the rules ask for another approval now', (t) => {
  as('owner');
  const own = {
    draftedBy: 'Sample Owner',
    action: 'submit',
    effectiveStatus: 'approved',
    documentStatus: 'Draft',
    posted: null,
  };
  const revoked = {
    ...own,
    effectiveStatus: 'lapsed',
    lapsed: { code: 'APPROVER_REVOKED' },
  };
  t.deepEqual(
    [
      own,
      { ...own, rulesNotMet: 'x' },
      { ...own, rulesNotMet: 'x', effectiveStatus: 'unverifiable' },
      { ...own, rulesApply: [{}], effectiveStatus: 'unverifiable' },
      { ...own, rulesNotMet: 'x', draftedBy: null },
      { ...own, rulesNotMet: 'x', posted: { at: 'x', by: 'y' } },
      revoked,
      { ...revoked, documentStatus: 'Submitted' },
      { ...revoked, lapsed: { code: 'ORDER_CANCELLED' } },
    ].map(ownAgainKey),
    [
      null,
      'own.requestAgainRules',
      'own.requestAgainText',
      'own.requestAgainTextRules',
      null,
      null,
      'own.requestAgainRevoked',
      null,
      null,
    ],
    'asked for again from its own page, and why'
  );
  const refused = { rulesNotMet: 'x', effectiveStatus: 'approved' };
  t.deepEqual(
    [
      { ...refused, draftedBy: null },
      { ...refused, draftedBy: 'Lan' },
      { ...refused, draftedBy: 'Lan', summary: { till: {} } },
      { ...refused, effectiveStatus: 'unverifiable' },
      { effectiveStatus: 'approved' },
    ].map(batchRulesNext),
    [
      'rules.request.againAgent',
      'rules.request.againAgent',
      'rules.request.againTill',
      undefined,
      undefined,
    ],
    "whose turn it is on a batch, the agent's own too"
  );
  const agents = { ...own, ...refused, draftedBy: null };
  t.deepEqual(
    [
      approvalRulesNext(agents, false),
      approvalRulesNext(agents, true),
      approvalRulesNext({ ...agents, draftedBy: 'Lan' }, false),
      approvalRulesNext({ ...agents, rulesNotMet: undefined }, false),
      approvalRulesNext({ ...agents, effectiveStatus: 'unverifiable' }, false),
    ],
    ['rules.request.againAgent', undefined, undefined, undefined, undefined],
    "on one document: the agent's, until it was asked for again"
  );
  const approved = {
    decision: { decision: 'approve' },
    posted: 0,
    documents: 1,
    effectiveStatus: 'approved',
  };
  t.ok(postingNotice(approved));
  for (const held of [{ rulesNotMet: 'x' }, { rulesUnverified: 'x' }])
    t.equal(postingNotice({ ...approved, ...held }), null, 'no “Post it”');

  const closed = { status: 'approved', closedAt: '2026-12-01T10:00:00.000Z' };
  const batch = { status: 'approved', effectiveStatus: 'approved' };
  t.deepEqual(
    [batch, { ...batch, rulesNotMet: 'x' }].map((b) =>
      canRequestAgain(closed, b)
    ),
    [false, true],
    'a till session’s, from its session'
  );
  t.end();
});

test('359: posting and asking again say the rules’ refusals in words', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const) {
    as('owner', lang);
    const say = ses!.t;
    const details = { reason: 'BEFORE_RULES' };
    const code = 'APPROVAL_RULES_NOT_MET';
    const words = say('rules.refused.approvedBefore');
    t.equal(
      refusalText(new ApiError(409, code, 'x', details), 'own.failed', say),
      words
    );
    t.ok(
      batchStopText(
        0,
        { schemaName: 'JournalEntry', name: 'JE-1', code, details, error: 'x' },
        say
      ).includes(words),
      'a batch that stopped'
    );
  }
  t.end();
});

test('359 Home: what waits for the owner, and nobody else', async (t) => {
  const home = async (rules: RulesPageView) => {
    const s = server(rules);
    const page = await mountPage(part('ApprovalRulesNotice'), {
      mocks: s.mocks as Any,
    });
    await settle();
    const text = page.text('home-rules');
    page.unmount();
    return { text, calls: s.calls.length };
  };
  as('owner');
  t.ok(
    (await home(UNVERIFIED)).text.includes(
      'Nothing can be approved or posted: Pacioli can’t trust the approval rules'
    )
  );
  for (const [toConfirm, said] of [
    [OLDER_FILE, 'this is probably an older company file'],
    [{ ...TO_CONFIRM, way: 'newestFile' }, 'Use the newest good copy of it'],
  ] as const) {
    const { text } = await home({ ...UNVERIFIED, toConfirm } as RulesPageView);
    t.ok(text.includes(said), said);
  }
  const all = (await home(ALL_WAITING)).text;
  for (const said of [
    'haven’t been confirmed on this computer',
    'can’t approve now: Mai Sample',
    '4 approvals were given without the approval rules',
  ])
    t.ok(all.includes(said), said);
  t.equal((await home(RULES)).text, '', 'nothing waits');
  t.equal((await home(NO_RULES)).text, '', 'no rules');
  as('approver');
  t.deepEqual(await home(UNVERIFIED), { text: '', calls: 0 }, 'not asked for');
  t.end();
});

test('359 request: which rules, what was counted, who can approve', async (t) => {
  as('owner');
  const shown = async (view: object, decided = false, more: object = {}) => {
    const page = await mountPage(part('RulesOnRequest'), {
      props: { view, decided, ...more },
      mocks: server(RULES).mocks as Any,
    });
    const text = flat(page.root);
    page.unmount();
    return text;
  };
  const one = await shown(ON_REQUEST);
  for (const said of [
    'Rule R1: above 50,000,000',
    'Added up with 1 other document of Sample Supplies, dated or asked for within 7 days of it: 65,000,000',
    'Payment PAY-1019',
    '(posted)',
    'Counted: the payment, 30,000,000',
    'Who can approve this: the owner, Mai Sample',
  ])
    t.ok(one.includes(said), said);
  t.equal(await shown({}), '', 'no rule applies: nothing');
  t.notOk(
    (await shown(ON_REQUEST, true)).includes('Who can approve'),
    'decided: not who could'
  );
  const again = await shown({ ...ON_REQUEST, rulesNotMet: 'x' }, true);
  t.ok(again.includes('It can’t post: it needs a new approval.'));
  t.ok(again.includes('Who can approve'), 'and who can give it');
  const held = { ...ON_REQUEST, rulesNotMet: 'x' };
  const top = { top: true, next: 'rules.request.againTill' };
  t.equal(
    await shown(held, true, top),
    'This was approved, but the approval rules don’t accept that decision now. It can’t post: it needs a new approval. Ask for approval again on its till session page.',
    'at the top of the page: only that, and where'
  );
  const below = await shown(held, true, { saidAbove: true });
  t.notOk(below.includes('It can’t post'), 'then not said twice');
  t.ok(below.includes('Rule R1') && below.includes('Who can approve'));
  const nobody = await shown({
    ...ON_REQUEST,
    whoCanApprove: [],
    signInsChanged: [MAI],
  });
  t.ok(nobody.includes('Nobody can approve this now.'));
  t.ok(nobody.includes('Mai Sample: the sign-in isn’t the one'));
  // Finding AO (v0.4.59): left out because a second approver is required.
  const madeIt = await shown({
    ...ON_REQUEST,
    whoCanApprove: [],
    madeIt: [MAI],
  });
  t.ok(
    madeIt.includes(
      'Nobody can approve this now: this company requires a second approver, and Mai Sample made it. The owner can name someone else in the rule, or turn the second approver off.'
    ),
    'AO: nobody, because the only one made it, and what to do'
  );
  const others = await shown({
    ...ON_REQUEST,
    whoCanApprove: ON_REQUEST.whoCanApprove!.filter((p) => p.id !== MAI.id),
    madeIt: [MAI],
  });
  t.ok(
    others.includes('Who can approve this: the owner') &&
      others.includes(
        'Not Mai Sample: this company requires a second approver, and they made it.'
      ),
    'AO: who can, and who made it apart'
  );
  const batch = await shown({
    ...ON_REQUEST,
    rulesApply: ON_REQUEST.rulesApply!.map((r) => ({
      ...r,
      of: { schemaName: 'Payment', name: 'PAY-1023' },
    })),
  });
  t.ok(batch.includes('Payment PAY-1023: Added up with'), 'whose sum it is');
  t.notOk(
    (await shown({ rulesUnverified: 'x' })).includes('The owner has to choose'),
    'the owner is given the way'
  );
  as('approver');
  t.ok(
    (await shown({ rulesUnverified: 'x' })).includes('The owner has to choose'),
    'anybody else is told whom to ask'
  );
  t.end();
});

test('359 request: Approve isn’t offered to a sign-in the server would refuse', (t) => {
  const p = { status: 'pending', ...ON_REQUEST };
  t.deepEqual(rulesBlockers(p, 'owner'), []);
  t.deepEqual(rulesBlockers(p, null), [], 'an older sign-in is the owner’s');
  t.deepEqual(rulesBlockers(p, MAI.id), []);
  t.deepEqual(rulesBlockers(p, NAM.id), ['block.rulesOthers']);
  t.deepEqual(rulesBlockers({ ...p, status: 'approved' }, NAM.id), []);
  t.deepEqual(rulesBlockers({ status: 'pending' }, NAM.id), [], 'no rule');
  t.deepEqual(
    rulesBlockers({ status: 'pending', rulesUnverified: 'x' }, 'owner'),
    ['block.rulesUnverified']
  );
  t.end();
});

test('359 Sign-ins: revoking somebody the rules name says which, and which are left with nobody', async (t) => {
  as('owner');
  const person = (p: typeof MAI, more: object) => ({
    ...p,
    kind: 'approver',
    fullName: p.name,
    madeAt: '2026-12-01T01:00:00.000Z',
    madeBy: 'Sample Owner',
    revokedAt: null,
    revokedBy: null,
    revokeReason: null,
    ...more,
  });
  const s = server(RULES, {
    credentials: async () => ({
      credentials: [
        person(MAI, { rules: ['R1', 'R3'], rulesLeftEmpty: ['R3'] }),
        person(NAM, {}),
      ],
    }),
    approvalSettings: async () => ({
      settings: { requireSecondApprover: false, ownerApproverName: null },
    }),
  });
  const page = await mountPage(path.join(src, 'pages/Credentials.vue'), {
    route: '/settings/sign-ins',
    mocks: s.mocks as Any,
  });
  try {
    await waitFor(() => page.byTest('credentials-revoke').length === 2);
    await click(page.byTest('credentials-revoke')[0]);
    t.equal(
      page.text('credentials-revoke-rules'),
      'Rules R1, R3 name this person. Afterwards nobody can approve under R3. Change the rules first, or right after.'
    );
    await click(page.one('credentials-revoke-cancel'));
    await click(page.byTest('credentials-revoke')[1]);
    t.equal(
      page.byTest('credentials-revoke-rules').length,
      0,
      'none names Nam'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('359: what a rule doesn’t cover, or counts twice', (t) => {
  const r = (...kinds: string[]): RuleToSave =>
    ruleOf({ ...emptyForm(), kinds, above: '30', approvers: ['owner'] }, 2);
  t.deepEqual(ruleNotes(r('submit:any'), false), [
    'any',
    'billTwice',
    'saleTwice',
  ]);
  t.deepEqual(ruleNotes(r('submit:any', 'confirm:PurchaseOrder'), true), [
    'billTwice',
    'saleTwice',
    'orderTwice',
    'walkIn',
  ]);
  t.deepEqual(ruleNotes(r('submit:Payment:pay'), true), ['paysBankCash']);
  t.deepEqual(
    ruleNotes(r('submit:Payment:pay', 'submit:JournalEntry'), true),
    []
  );
  t.deepEqual(
    ruleNotes(r('submit:Payment:receive', 'submit:PurchaseInvoice'), false),
    ['paysBankCashIn'],
    'money in and a bill aren’t one purchase'
  );
  const each = {
    ...r('submit:Payment:pay', 'submit:PurchaseInvoice'),
    together: 0,
  };
  t.deepEqual(ruleNotes(each, true), ['paysBankCash'], 'nothing is added up');
  t.deepEqual(
    ruleNotes({ ...r('submit:SalesInvoice'), passkey: true }, false),
    ['passkey'],
    'what the agent does without one'
  );
  t.end();
});

test('359: a rule through the form and back is the same rule', (t) => {
  const { id: _a, ...payments } = PAYMENTS;
  const { id: _b, ...cancels } = CANCELS;
  for (const rule of [
    payments,
    cancels,
    {
      ...payments,
      kinds: [
        { schemaName: 'Payment', action: 'submit' as const },
        { schemaName: 'JournalEntry', action: 'submit' as const },
        { schemaName: 'PurchaseOrder', action: 'confirm' as const },
      ],
      together: 0,
    },
    { ...payments, passkey: true as const },
    { ...payments, passkey: true as const, deviceBound: true as const },
    // Issue 375: only credit notes, and with a passkey too.
    {
      ...payments,
      kinds: [
        {
          schemaName: 'SalesInvoice',
          action: 'submit' as const,
          isReturn: true as const,
        },
      ],
      passkey: true as const,
    },
  ])
    t.deepEqual(ruleOf(formOf(rule), 2), rule);
  const copied = { ...formOf(payments), deviceBound: true };
  t.deepEqual(ruleOf(copied, 2), payments, 'no such passkey without a passkey');
  const f = { ...emptyForm(), kinds: ['submit:any'], approvers: ['owner'] };
  for (const [above, days, wrong] of [
    ['0', '7', { above: { key: 'rules.issue.above' } }],
    ['0.00', '7', { above: { key: 'rules.issue.above' } }],
    ['5', '0', { days: { key: 'rules.issue.days' } }],
    ['5', '367', { days: { key: 'rules.issue.days' } }],
    ['5', '1.5', { days: { key: 'rules.issue.days' } }],
    ['5', '366', {}],
  ] as const)
    t.deepEqual(
      formIssues({ ...f, above, days }, 2),
      wrong,
      `${above} ${days}`
    );
  for (const above of ['', '-5', '1e9', '5,000'])
    t.ok(formIssues({ ...f, above }, 2).above, `"${above}" isn’t an amount`);
  t.deepEqual(
    formIssues({ ...f, limit: 'any', days: 'x' }, 2),
    {},
    'any amount: the days don’t matter'
  );
  t.end();
});

test('375: a note’s own kind, in every language', (t) => {
  for (const l of LANGUAGES) {
    const m = l.messages as Record<string, string>;
    const tr = (key: string) => m[key] ?? `MISSING ${key}`;
    for (const schemaName of ['SalesInvoice', 'PurchaseInvoice'])
      t.equal(
        kindName(tr, { schemaName, action: 'submit', isReturn: true }),
        m[`docType.${schemaName}.return`],
        `${l.code}: ${schemaName}'s notes, not the invoice`
      );
  }
  t.end();
});

test('359: every refusal in words, in every language', (t) => {
  for (const l of LANGUAGES) {
    const m = l.messages as Record<string, string>;
    for (const [code, key] of Object.entries(RULES_REFUSALS))
      t.ok(m[`rules.refused.${key}`], `${l.code}: ${code}`);
  }
  t.deepEqual(
    rulesRefusal(
      {
        code: 'RULE_NOT_MET',
        details: { whoCanApprove: [{ id: 'owner', name: 'X' }, MAI] },
      },
      'the owner'
    ),
    {
      key: 'rules.refused.others',
      params: { people: 'the owner, Mai Sample' },
    }
  );
  t.equal(
    rulesRefusal({ code: 'RULE_NOT_MET', details: {} }, 'x')?.key,
    'rules.refused.othersNobody'
  );
  for (const other of [
    { code: 'FORBIDDEN' },
    { code: 'CONFLICT', details: { reason: 'SOMETHING_ELSE' } },
    { code: 'VALIDATION_ERROR', details: null },
  ])
    t.equal(rulesRefusal(other, 'x'), null, `${other.code}: not the rules'`);
  t.end();
});

test('359: the page in Vietnamese and Polish: no key shown', async (t) => {
  for (const lang of ['vi', 'pl'] as const)
    for (const rules of [ALL_WAITING, UNVERIFIED, NO_RULES]) {
      as('owner', lang);
      const page = await open(server(rules));
      if (rules !== UNVERIFIED) await click(page.one('rules-add'));
      const text = flat(page.root);
      t.notOk(
        /\b(rules|docType|credentials|companies)\.[a-z]/.test(text),
        `${lang}, ${rules.state}: all in words`
      );
      page.unmount();
    }
  t.end();
});

test('359: teardown', (t) => {
  if (ses && before) {
    const { decider, ...rest } = before as Any;
    Object.assign(ses.session, rest);
    Object.assign(ses.session.decider, decider);
  }
  for (const k of added) delete (globalThis as Any)[k];
  t.ok(forgetCompiled() > 0, 'the pages compiled here are forgotten');
  t.end();
});

/* Issue 375, Product/UX PRODUCTUX-1.md: the form never rewrites a rule */

test('375: every kind the server takes comes back from the form the same', async (t) => {
  const { KINDS } = await import('../../agent-tools/ruleSettings');
  for (const k of KINDS) {
    const kind = {
      schemaName: k.schemaName,
      action: k.action,
      ...(k.type === 'return'
        ? { isReturn: true as const }
        : k.type
        ? { paymentType: k.type as 'pay' | 'receive' }
        : {}),
    };
    const rule: RuleToSave = {
      kinds: [kind],
      above: '100',
      approvers: ['owner'],
      together: 0,
    };
    t.deepEqual(
      ruleOf(formOf(rule), 2).kinds,
      [kind],
      `${k.action} ${k.schemaName}${k.type ? ` ${k.type}` : ''}`
    );
    t.ok(formHolds(rule), 'and the form holds it');
  }
  t.end();
});

test('375 page: a rule for credit notes, and one the form can’t show', async (t) => {
  as('owner');
  const notes: RuleToSave = {
    kinds: [{ schemaName: 'SalesInvoice', action: 'submit', isReturn: true }],
    above: '500',
    approvers: ['owner'],
    together: 0,
  };
  const strange: RuleToSave = {
    kinds: [{ schemaName: 'Quote', action: 'submit' }],
    above: '500',
    approvers: ['owner'],
    together: 0,
  };
  t.notOk(formHolds(strange), 'a kind the form has no box for');
  const view: RulesPageView = {
    ...RULES,
    inForce: {
      ...RULES.inForce!,
      rules: [
        { ...notes, id: 'R1' },
        { ...strange, id: 'R2' },
      ],
    },
  };
  const page = await open(server(view));
  try {
    t.equal(page.byTest('rule-edit').length, 1, 'only the first opens');
    t.equal(page.byTest('rule-not-in-form').length, 1, 'the other says why');
    await click(page.byTest('rule-edit')[0]);
    // Its own box, in its words (that it is ticked: the round trip above).
    const boxes = page.byTest('rule-kind').map((n) => n.props.value);
    t.ok(boxes.includes('submit:SalesInvoice:return'), 'a box for notes');
    t.ok(boxes.includes('submit:PurchaseInvoice:return'), 'of both');
    t.notOk(boxes.includes('cancel:SalesInvoice:return'), 'posting only');
    t.ok(/Credit note/.test(page.text('rule-form')), 'Credit note, in words');
    t.ok(
      /also covers credit notes/.test(page.text('rule-kind-notes')),
      'and that an invoice’s box holds its notes too'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('375 page: the rules hold more since the update, once', async (t) => {
  as('owner');
  const held = {
    ...RULES,
    newlyCovered: {
      since: '2026-12-25T02:00:00.000Z',
      words: 'synthetic',
      waiting: {
        requests: [
          {
            kind: 'approval' as const,
            id: 'APR-7',
            schemaName: 'JournalEntry',
            name: 'JV-1',
          },
        ],
        more: 2,
      },
    },
  };
  const page = await open(server(held));
  try {
    const said = page.text('rules-newly-covered');
    t.ok(/hold more than before/.test(said), said);
    t.ok(/3 requests approved before/.test(said), 'how many wait');
    t.ok(/APR-7/.test(said) && /2 more/.test(said), 'and which');
    t.ok(/until you save the rules again/.test(said), 'how long');
  } finally {
    page.unmount();
  }
  // Issue 360: where no rule can be saved, that isn't promised.
  const closed = await open(server({ ...held, noChange: 'older_file' }));
  const said = closed.text('rules-newly-covered');
  t.ok(/hold more than before/.test(said));
  t.notOk(/until you save/.test(said), said);
  closed.unmount();
  t.end();
});
