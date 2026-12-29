/**
 * Issue 360, the pages on a person's own device, with the server mocked and a
 * browser that signs what it is given: which pages open there, and that an
 * approval is signed there and never sent as a plain decision.
 */
import path from 'path';
import test from 'tape';
import { SETTINGS_FIELDS } from '../../agent-tools/approverHttp';
import type { DeviceState } from '../../agent-tools/passkeyViewTypes';
import { Router } from '../../server/http';
import { OWNER_KEY_ALONE } from '../../server/passkeyGuard';
import { registerRoutes } from '../../server/routes';
import * as device from '../src/lib/device';
import { translate } from '../src/lib/i18n';
import { actInWords, RECORDED_AS, waitingWhat } from '../src/lib/waitingWords';
import * as webauthn from '../src/lib/webauthn';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';

const PANEL = path.resolve(__dirname, '../src/components/DecidePanel.vue');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const g = globalThis as Any;
const added: string[] = [];
const own: Record<string, unknown> = {};
const define = (name: string, value: unknown) => {
  own[name] = value;
  if (name in g) return;
  Object.defineProperty(g, name, { configurable: true, value });
  added.push(name);
};
const storage = () => {
  const kept: Record<string, string> = {};
  return {
    getItem: (k: string) => kept[k] ?? null,
    setItem: (k: string, v: string) => void (kept[k] = v),
    removeItem: (k: string) => void delete kept[k],
  };
};
define('navigator', { language: 'en' });
define('window', {
  addEventListener() {},
  removeEventListener() {},
  matchMedia: () => ({ matches: false }),
  sessionStorage: storage(),
  localStorage: storage(),
});
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ses =
  require('../src/lib/session') as typeof import('../src/lib/session');
const before = { ...ses.session, decider: { ...ses.session.decider } };

const passkey = (name: string, more: object = {}) => ({
  name,
  credentialId: `credential-${name}`,
  deviceName: `Phone ${name}`,
  approverCredential: 'owner',
  rpId: 'books.example.test',
  addedAt: '2026-03-02T00:00:00.000Z',
  addedWith: 'first',
  backupEligible: false,
  revokedAt: null,
  halfRevoked: false,
  counts: true,
  signed: [],
  ...more,
});
const stateOf = (passkeys: ReturnType<typeof passkey>[]) =>
  ({
    passkeys,
    who: { approverCredential: 'owner', approverId: 'Sample Owner' },
  } as unknown as DeviceState);

// Another spec's, there while this file loaded, goes when that one ends.
test('360 device: what stands in for the browser', (t) => {
  for (const [name, value] of Object.entries(own)) define(name, value);
  t.ok(g.window && g.navigator, 'a window and a navigator');
  t.end();
});

test('360 device: only its few pages open there', (t) => {
  for (const page of ['device', 'list', 'detail'])
    t.equal(device.deviceRedirect(true, page), null, page);
  for (const page of ['home', 'settings', 'approval-rules', 'companies', ''])
    t.equal(device.deviceRedirect(true, page), 'device', `not ${page}`);
  t.equal(
    device.deviceRedirect(false, 'device'),
    'home',
    'and that nowhere else'
  );
  t.equal(device.deviceRedirect(false, 'settings'), null);
  t.ok(device.staysHere(true, 'detail', 'document'), 'what is typed stays');
  t.notOk(device.staysHere(true, 'signin', 'home'), 'signed in: on to it');
  t.notOk(device.staysHere(true, '', 'home'), 'opened there');
  t.notOk(device.staysHere(true, 'list', 'detail'));
  t.notOk(device.staysHere(false, 'detail', 'document'));
  t.end();
});

test('360 device: the person’s own passkeys that count', (t) => {
  const all = stateOf([
    passkey('PK-1'),
    passkey('PK-2', { counts: false }),
    passkey('PK-3', { approverCredential: 'APC-1' }),
    passkey('PK-4'),
  ]);
  const names = device.usablePasskeys(all).map((p) => p.name);
  t.deepEqual(names, ['PK-4', 'PK-1']);
  t.equal(device.offered(names, null), 'PK-4');
  t.equal(device.offered(names, 'PK-1'), 'PK-1', 'the one used here last');
  t.equal(device.offered(names, 'PK-2'), 'PK-4', 'unless it is gone');
  t.equal(device.offered([], 'PK-1'), null);
  t.end();
});

test('360 device: bytes as the server writes them', (t) => {
  for (const hex of ['', '00', 'fbff', 'fbefbe', '00ff10203040']) {
    const text = Buffer.from(hex, 'hex').toString('base64url');
    const bytes = webauthn.fromBase64url(text);
    t.equal(Buffer.from(bytes).toString('hex'), hex);
    t.equal(webauthn.toBase64url(bytes.buffer), text);
  }
  t.end();
});

const SIGNATURE = {
  credentialId: 'c',
  authenticatorData: 'a',
  clientDataJSON: 'd',
  signature: 's',
};
async function panel(
  passkeys: ReturnType<typeof passkey>[],
  onDevice = true,
  sign: () => Promise<unknown> = () => Promise.resolve(SIGNATURE),
  more: Record<string, unknown> = {}
) {
  ses.signIn(
    'synthetic-key',
    'Sample Owner',
    'approver',
    null,
    'owner',
    onDevice
  );
  Object.assign(ses.session, { lang: 'en', companyView: null });
  const calls: Any[][] = [];
  const answer =
    (name: string, value: unknown) =>
    (_token: string, ...args: Any[]) => {
      calls.push([name, ...args]);
      return Promise.resolve(value);
    };
  const page = await mountPage(PANEL, {
    props: {
      id: 'APR-000001',
      status: 'pending',
      blockers: [],
      confirm: {
        kind: 'single',
        schemaName: 'SalesInvoice',
        name: 'SINV-1001',
        content: {},
      },
      ...more,
    },
    mocks: {
      'lib/webauthn': {
        ...webauthn,
        signOnDevice: (options: unknown) => {
          calls.push(['device signs', options]);
          return sign();
        },
      },
      'lib/useApi': {
        token: () => 'synthetic-key',
        handleError: (e: Any) =>
          e instanceof webauthn.DeviceError
            ? ses.t(`device.no.${e.why}`)
            : String(e),
        api: {
          device: answer('device', stateOf(passkeys)),
          startOnDevice: answer('start', { ceremony: 'C1', options: 'asked' }),
          approveOnDevice: answer('approve', {
            id: 'APR-000001',
            status: 'approved',
          }),
          decide: answer('decide', { replayed: false }),
        },
      },
    },
  } as Any);
  await settle();
  const call = async (n: TestNode | null | undefined, on: string, arg: Any) => {
    const h = n?.props[on] as Any;
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') await f(arg);
    await settle();
  };
  const click = (test: string) =>
    call(page.one(test), 'onClick', { preventDefault() {} });
  return { page, calls, call, click };
}

test('360 device: an approval is signed there', async (t) => {
  const { page, calls, call, click } = await panel([
    passkey('PK-1'),
    passkey('PK-4'),
  ]);
  try {
    t.equal(page.byTest('deciding-for-other').length, 0, 'no Delegate signs');
    await call(page.byTest('quick-reason')[0], 'onClick', {});
    await click('approve');
    await waitFor(() => page.byTest('confirm-send').length > 0);
    t.ok(page.text('confirm-passkey').includes('signs exactly this'));
    await call(page.one('passkey'), 'onUpdate:modelValue', 'PK-1');
    await call(page.one('passkey'), 'onChange', { target: { value: 'PK-1' } });
    await click('confirm-send');
    t.deepEqual(
      calls.map((c) => c[0]),
      ['device', 'start', 'device signs', 'approve'],
      'never as a plain decision'
    );
    t.equal(calls[1][1], 'APR-000001');
    t.equal(calls[1][2].by, 'PK-1', 'the one that was chosen');
    t.equal(calls[2][1], 'asked', 'what the server asked');
    t.deepEqual(calls[3].slice(1), ['C1', SIGNATURE]);
  } finally {
    page.unmount();
  }
  t.end();
});

test('small75 device: the mark of the notes shown goes before and with the signature', async (t) => {
  const notesShown = { own: '0123456789abcdef', fields: ['maybeTwice'] };
  const { page, calls, call, click } = await panel(
    [passkey('PK-1')],
    true,
    undefined,
    { notesShown }
  );
  try {
    await call(page.byTest('quick-reason')[0], 'onClick', {});
    await click('approve');
    await waitFor(() => page.byTest('confirm-send').length > 0);
    await click('confirm-send');
    const of = (name: string) => calls.find((c) => c[0] === name);
    t.deepEqual(of('start')?.[2].notesShown, notesShown, 'before it is asked');
    t.deepEqual(
      of('approve')?.slice(1),
      ['C1', { ...SIGNATURE, notesShown }],
      'and with what it signed'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('360 device: cancelled there, nothing is approved', async (t) => {
  const { page, calls, call, click } = await panel(
    [passkey('PK-1')],
    true,
    () => Promise.reject(new webauthn.DeviceError('cancelled'))
  );
  try {
    await call(page.byTest('quick-reason')[0], 'onClick', {});
    await click('approve');
    await waitFor(() => page.byTest('confirm-send').length > 0);
    t.equal(page.byTest('passkey').length, 0, 'one passkey: nothing to choose');
    await click('confirm-send');
    t.ok(page.text('confirm-error').includes('Nothing was changed'));
    t.notOk(calls.some((c) => c[0] === 'approve' || c[0] === 'decide'));
  } finally {
    page.unmount();
  }
  t.end();
});

test('360 device: no passkey yet; and the main port as before', async (t) => {
  const none = await panel([]);
  t.ok(none.page.text('no-passkey').includes('can’t approve on this device'));
  none.page.unmount();

  const { page, calls, call, click } = await panel([passkey('PK-1')], false);
  try {
    t.equal(page.byTest('deciding-for-other').length, 1);
    await call(page.byTest('quick-reason')[0], 'onClick', {});
    await click('approve');
    await waitFor(() => page.byTest('confirm-send').length > 0);
    t.equal(page.byTest('confirm-passkey').length, 0);
    await click('confirm-send');
    t.deepEqual(
      calls.map((c) => c[0]),
      ['decide']
    );
  } finally {
    page.unmount();
  }
  t.end();
});

const words = (p: Awaited<ReturnType<typeof mountPage>>, id: string) =>
  p.text(id);
/** A page or part of one, its server's answers in order, by call. */
/** Under a field for the recovery code: what it opens, before any help. */
function saysWhatACodeOpens(
  t: test.Test,
  page: Awaited<ReturnType<typeof mountPage>>,
  help: TestNode | undefined
) {
  const said = help ? textOf(help) : '';
  const [lead, opens, when] = [
    'Show it to nobody.',
    'can add a passkey of their own',
    'Type it only while Home',
  ].map((s) => said.indexOf(s));
  t.ok(lead >= 0 && lead < opens && opens < when, 'all told, in this order');
  const dark = page.one('code-opens')!;
  t.ok(textOf(dark).includes('can add a passkey of their own'));
  t.notOk(textOf(dark).includes('Type it only'), 'apart from the help');
  t.notOk(/ui-help|muted/.test(String(dark.props.class)), 'in normal text');
}

async function part(
  file: string,
  props: object,
  answers: Record<string, unknown[]>,
  sign: () => Promise<unknown> = () => Promise.resolve(SIGNATURE)
) {
  ses.signIn('synthetic-key', 'Sample Owner', 'approver', null, 'owner', true);
  Object.assign(ses.session, {
    ...{ lang: 'en', companyView: null },
    // The company is in: until then a page loads nothing.
    ...{ zoneLoading: false, companyLoading: false },
  });
  const calls: Any[][] = [];
  const api = Object.fromEntries(
    Object.entries(answers).map(([name, given]) => [
      name,
      (_token: string, ...args: Any[]) => {
        calls.push([name, ...args]);
        const next = given.length > 1 ? given.shift() : given[0];
        return next instanceof Error
          ? Promise.reject(next)
          : Promise.resolve(next);
      },
    ])
  );
  const onDevice = (name: string) => (options: unknown) => {
    calls.push([name, options]);
    return sign();
  };
  const page = await mountPage(path.resolve(__dirname, '../src', file), {
    props,
    mocks: {
      'lib/webauthn': {
        ...webauthn,
        hasPasskeys: () => true,
        makePasskey: onDevice('device makes'),
        signOnDevice: onDevice('device signs'),
      },
      'lib/useApi': {
        token: () => 'synthetic-key',
        handleError: (e: Any) =>
          e instanceof webauthn.DeviceError
            ? ses.t(`device.no.${e.why}`)
            : String(e.message),
        api,
      },
    },
  } as Any);
  await settle();
  const fire = async (id: string, on: string, arg: Any = {}) => {
    let n: TestNode | null = page.one(id);
    // A submit button's press reaches its form.
    if (on === 'onSubmit') while (n && !n.props.onSubmit) n = n.parent;
    const h = n?.props[on] as Any;
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') await f({ preventDefault() {}, ...arg });
    await settle();
  };
  const type = async (id: string, value: string) => {
    const h = page.one(id)!.props;
    for (const k of ['onUpdate:modelValue', 'onInput'])
      for (const f of [h[k]].flat() as Any[])
        if (typeof f === 'function')
          await f(k === 'onInput' ? { target: { value } } : value);
    await settle();
  };
  const names = () => calls.map((c) => c[0]);
  return { page, calls, names, fire, type };
}
const wholeState = (more: object = {}) => ({
  registered: true,
  damaged: null,
  company: { id: 'main', name: 'Synthetic Co' },
  who: { approverCredential: 'owner', approverId: 'Sample Owner' },
  events: [],
  passkeys: [passkey('PK-1')],
  waiting: [],
  changes: [],
  code: { endsAt: null },
  wentOn: null,
  sees: SEES,
  ...more,
});
const SEES = {
  ...{ record: 'record-1', links: ['l1', 'l2'], keyId: 'key-1' },
  code: { hash: 'c1', endsAt: null },
  rules: { state: 'none' },
};
const DEVICE = 'pages/Device.vue';
const STEPS = 'components/PasskeySteps.vue';
const CHANGE = 'components/WaitingChange.vue';

test('360 device: the first passkey, step by step', async (t) => {
  const { page, calls, names, fire, type } = await part(
    DEVICE,
    {},
    {
      device: [
        wholeState({ registered: false, passkeys: [], code: null }),
        wholeState(),
      ],
      waitingCount: [2],
      startPasskeyStep: [{ ceremony: 'C1', next: 'type', code: 'ABCD-EFGH' }],
      passkeyStep: [
        { ceremony: 'C1', next: 'create', options: 'new one' },
        { ceremony: 'C1', next: 'sign', options: 'sign it' },
        { ceremony: 'C1', next: 'done' },
      ],
    }
  );
  try {
    // What to check now stands right before the button, the rest after it.
    const all = words(page, 'device-passkeys');
    const button = all.indexOf('Add the first passkey');
    for (const said of [
      'If you had one, this file was changed',
      'can the comp',
    ])
      t.ok(
        words(page, 'device-first-note').includes(said) &&
          all.indexOf(said) < button,
        `before it: ${said}`
      );
    for (const said of [
      'must not open this address',
      'never had passkeys',
      'Whoever can restart Pacioli',
      'look on Home',
    ])
      t.ok(
        words(page, 'device-first-more').includes(said) &&
          all.indexOf(said) > button,
        `and to open below it: ${said}`
      );
    t.equal(page.byTest('device-changes').length, 0, 'no change can wait yet');
    t.equal(
      page.one('device-open-requests')!.props['data-variant'],
      'primary',
      'requests wait'
    );
    t.ok(words(page, 'device-requests').includes('2 requests wait.'));
    await fire('device-add-first', 'onClick');
    t.deepEqual(names(), ['device', 'waitingCount'], 'not without a name');
    await type('device-name', ' My phone ');
    await fire('device-add-first', 'onClick');
    t.deepEqual(calls[2], [
      'startPasskeyStep',
      { kind: 'first', deviceName: 'My phone' },
    ]);
    t.equal(words(page, 'recovery-code'), 'ABCD-EFGH');
    t.equal(page.byTest('device-name').length, 0, 'one thing at a time');
    await type('passkey-typed', 'abcd efgh');
    for (let i = 0; i < 3; i++) await fire('passkey-next', 'onSubmit');
    t.deepEqual(calls.slice(3), [
      ['passkeyStep', 'C1', 'typed', { typed: 'abcd efgh' }],
      ['device makes', 'new one'],
      ['passkeyStep', 'C1', 'created', SIGNATURE],
      ['device signs', 'sign it'],
      ['passkeyStep', 'C1', 'signed', SIGNATURE],
      ['device'],
      ['waitingCount'],
    ]);
    t.equal(page.byTest('passkey-steps').length, 0);
    t.equal(page.byTest('passkey-row').length, 1, 'it is listed');
    t.equal(page.byTest('device-notice').length, 1);
    t.equal(page.byTest('device-seen').length, 0, 'made here: no news to it');
  } finally {
    page.unmount();
  }
  t.end();
});

test('394 device: what this device saw last time', async (t) => {
  const KEY = 'pacioli.device.seen';
  const { localStorage } = g.window;
  localStorage.removeItem(KEY);
  const visit = async (more: object = {}) => {
    const p = await part(
      DEVICE,
      {},
      { device: [wholeState(more)], waitingCount: [0] }
    );
    const on = (id: string) => p.page.byTest(id).length;
    const findings = () =>
      p.page.byTest('seen-finding').map((n) => n.props['data-finding']);
    return { ...p, on, findings };
  };
  const one = await visit();
  t.equal(one.on('device-seen'), 0);
  t.ok(words(one.page, 'seen-note').includes('for the first time'));
  one.page.unmount();
  const two = await visit();
  t.deepEqual([two.on('device-seen'), two.on('seen-note')], [0, 0], 'silent');
  two.page.unmount();

  const older = { sees: { ...SEES, links: ['l1'], keyId: 'key-2' } };
  const three = await visit(older);
  t.deepEqual(three.findings(), ['chainBack', 'keyOther']);
  t.equal(three.page.one('device-seen')!.props['data-level'], 'stop');
  const whole = textOf(three.page.root);
  t.ok(
    whole.indexOf('isn’t what this device saw') <
      whole.indexOf(words(three.page, 'device-requests').slice(0, 8)),
    'above everything'
  );
  t.equal(three.on('seen-advice'), 0);
  await three.fire('seen-not-me', 'onClick');
  t.ok(words(three.page, 'seen-advice').includes('Approve nothing.'));
  t.ok(/font-bold/.test(String(three.page.one('seen-advice')!.props.class)));
  const warned = words(three.page, 'device-seen');
  t.ok(
    warned.indexOf('Approve nothing.') <
      warned.indexOf(words(three.page, 'seen-finding').slice(0, 20)),
    'what to do comes before what was found'
  );
  t.equal(three.calls.length, 2, 'nothing is sent');
  three.page.unmount();
  const four = await visit(older);
  t.deepEqual(four.findings(), ['chainBack', 'keyOther'], 'it comes back');
  await four.fire('seen-me', 'onClick');
  t.equal(four.on('device-seen'), 0);
  four.page.unmount();
  const five = await visit(older);
  t.equal(five.on('device-seen'), 0, 'answered: silent from then on');
  five.page.unmount();

  // One that has to be put right first, by the owner.
  localStorage.removeItem(KEY);
  const revokedAt = '2026-03-03T00:00:00.000Z';
  const revoked = [passkey('PK-1'), passkey('PK-2', { revokedAt })];
  (await visit({ passkeys: revoked })).page.unmount();
  const wentOn = { at: revokedAt, by: 'Sample Owner', reason: 'New disk' };
  const back = { passkeys: [passkey('PK-1'), passkey('PK-2')], wentOn };
  const six = await visit(back);
  t.deepEqual(six.findings(), ['revokedBack']);
  t.deepEqual(
    ['seen-first', 'seen-show-how', 'seen-me', 'seen-not-me'].map(six.on),
    [1, 1, 0, 0],
    'whose doing it was isn’t asked before it is safe'
  );
  t.ok(words(six.page, 'seen-went-on').includes('New disk'));
  t.ok(words(six.page, 'seen-went-on').includes('doesn’t prove'));
  const doc = g.document as Any;
  const { querySelector } = doc;
  const asked: string[] = [];
  doc.querySelector = (sel: string) => {
    asked.push(sel);
    return null;
  };
  try {
    await six.fire('seen-fix', 'onClick');
    await six.fire('seen-show-how', 'onClick');
    t.deepEqual(
      ['seen-how', 'seen-show-how', 'seen-fix'].map(six.on),
      [1, 0, 0],
      'the link moves into the steps'
    );
    await six.fire('seen-go', 'onClick');
    await settle();
    await new Promise((done) => setTimeout(done, 20));
  } finally {
    doc.querySelector = querySelector;
  }
  t.ok(words(six.page, 'seen-how').includes('first ask the System admin'));
  t.ok(words(six.page, 'seen-step').includes('Revoke the passkey “'));
  t.deepEqual(
    asked.filter((sel) => sel !== '#device-seen-how'),
    ['#revoke-PK-2', '#revoke-PK-2'],
    'to its own button'
  );
  t.ok(
    six.page.byTest('passkey-revoke').some((n) => n.props.id === 'revoke-PK-2'),
    'which is there'
  );
  six.page.unmount();
  // An old code works again: to the button that makes a new one.
  localStorage.removeItem(KEY);
  const withCode = (hash: string) => ({
    sees: { ...SEES, code: { hash, endsAt: null } },
  });
  (await visit(withCode('c1'))).page.unmount();
  (await visit(withCode('c2'))).page.unmount();
  const old = await visit(withCode('c1'));
  t.deepEqual(old.findings(), ['codeBack']);
  t.equal(words(old.page, 'seen-fix'), 'Make a new recovery code');
  t.equal(old.page.one('device-new-code')!.props.id, 'device-new-code');
  old.page.unmount();
  const without = await visit({
    ...withCode('c1'),
    passkeys: [passkey('PK-1', { counts: false })],
  });
  if (without.on('seen-show-how')) {
    await without.fire('seen-show-how', 'onClick');
    t.deepEqual(
      [without.on('seen-go'), without.on('seen-fix')],
      [0, 0],
      'no link to a button that isn’t there'
    );
    t.equal(without.on('seen-elsewhere'), 1);
  } else t.fail('it is still to be put right');
  without.page.unmount();
  localStorage.removeItem(KEY);
  (await visit({ passkeys: revoked })).page.unmount();

  // Damaged: the page says that, and what was seen before is kept.
  const damaged = { reason: 'FORK', words: 'x', traces: [] };
  const seven = await visit({ damaged, passkeys: [] });
  t.equal(seven.on('device-seen'), 0);
  seven.page.unmount();
  const eight = await visit({ passkeys: revoked });
  t.equal(eight.on('device-seen'), 0);
  eight.page.unmount();

  const who = { approverCredential: 'APC-1', approverId: 'Lan' };
  (await visit({ who })).page.unmount();
  const nine = await visit({ who, ...older });
  t.ok(words(nine.page, 'seen-me').includes('The owner confirmed it to me'));
  nine.page.unmount();

  localStorage.setItem(KEY, '{');
  const ten = await visit();
  t.deepEqual([ten.on('seen-lost'), ten.on('device-seen')], [1, 0]);
  ten.page.unmount();
  const { getItem } = localStorage;
  localStorage.getItem = () => {
    throw new Error('none here');
  };
  try {
    const none = await visit(older);
    t.deepEqual(
      [none.on('seen-cannot'), none.on('seen-note'), none.on('device-seen')],
      [1, 0, 0],
      'it doesn’t say that all is as it was'
    );
    none.page.unmount();
  } finally {
    localStorage.getItem = getItem;
    localStorage.removeItem(KEY);
  }
  t.end();
});

test('394 device: only a passkey made here is no news', async (t) => {
  g.window.localStorage.removeItem('pacioli.device.seen');
  const first = wholeState();
  const more = wholeState({ passkeys: [passkey('PK-1'), passkey('PK-9')] });
  const revoke = await part(
    DEVICE,
    {},
    {
      device: [first, more],
      waitingCount: [0],
      startPasskeyStep: [{ ceremony: 'C1', next: 'sign', options: 'x' }],
      passkeyStep: [{ ceremony: 'C1', next: 'done' }],
    }
  );
  await revoke.fire('passkey-revoke', 'onClick');
  await revoke.fire('passkey-next', 'onSubmit');
  t.ok(revoke.names().includes('passkeyStep'), 'something else was done here');
  t.equal(
    revoke.page.one('seen-finding')?.props['data-finding'],
    'passkeyNew',
    'and one that came meanwhile is said'
  );
  revoke.page.unmount();
  g.window.localStorage.removeItem('pacioli.device.seen');
  t.end();
});

test('360 device: what the page offers, by who and what there is', async (t) => {
  const has = async (more: object) => {
    const { page } = await part(
      DEVICE,
      {},
      { device: [wholeState(more)], waitingCount: [0] }
    );
    t.equal(
      page.one('device-open-requests')!.props['data-variant'],
      'outline',
      'quiet while no request waits'
    );
    const ids = [
      'device-add-first',
      'device-add',
      'device-recover',
      'device-new-code',
      'passkey-revoke',
      'device-let-in',
      'device-trouble',
    ].filter((id) => page.byTest(id).length);
    page.unmount();
    return ids;
  };
  const { page: field } = await part(
    DEVICE,
    {},
    { device: [wholeState()], waitingCount: [0] }
  );
  const code = field.one('device-code')!;
  const help = allNodes(field.root).find(
    (n) => n.props?.id && n.props.id === code.props['aria-describedby']
  );
  saysWhatACodeOpens(t, field, help);
  field.unmount();
  const lan = { approverCredential: 'APC-1', approverId: 'Lan' };
  t.deepEqual(await has({ registered: false, passkeys: [] }), [
    'device-add-first',
  ]);
  t.deepEqual(await has({ registered: false, passkeys: [], who: lan }), []);
  t.deepEqual(await has({}), [
    'device-add',
    'device-recover',
    'device-new-code',
    'passkey-revoke',
  ]);
  t.deepEqual(await has({ who: lan }), ['device-add'], 'somebody named');
  t.deepEqual(
    await has({ who: lan, code: null }),
    ['device-add'],
    'only the owner can make a code: nothing for them to do'
  );
  t.ok((await has({ code: null })).includes('device-trouble'), 'the owner');
  t.deepEqual(
    await has({ passkeys: [passkey('PK-1', { counts: false })] }),
    ['device-add', 'device-recover'],
    'none of theirs counts: the code is the way'
  );
  t.deepEqual(
    await has({
      waiting: [
        {
          ...{ ceremony: 'C9', approverId: 'Lan', deviceName: 'Tablet' },
          ...{ check: '012345', backupEligible: true },
        },
      ],
    }),
    [
      'device-add',
      'device-recover',
      'device-new-code',
      'passkey-revoke',
      'device-let-in',
    ]
  );
  t.deepEqual(
    await has({
      damaged: { reason: 'X', words: 'This file was changed.', traces: [] },
    }),
    ['passkey-revoke', 'device-trouble']
  );
  t.end();
});

test('360 device: a step that fails is tried again; a wait is told', async (t) => {
  const begin = () =>
    Promise.resolve({ ceremony: 'C1', next: 'create', options: 'new one' });
  let given = 0;
  const { page, calls, fire } = await part(
    STEPS,
    { title: 'Add', begin },
    { passkeyStep: [{ ceremony: 'C1', next: 'wait', check: '012345' }] },
    () =>
      given++
        ? Promise.resolve(SIGNATURE)
        : Promise.reject(new webauthn.DeviceError('cancelled'))
  );
  try {
    await fire('passkey-next', 'onSubmit');
    t.ok(words(page, 'passkey-step-error').includes('Nothing was changed'));
    t.equal(calls.filter((c) => c[0] === 'passkeyStep').length, 0);
    await fire('passkey-next', 'onSubmit');
    t.equal(page.byTest('passkey-step-error').length, 0);
    t.equal(words(page, 'passkey-check'), '012345');
    t.equal(page.byTest('passkey-next').length, 0, 'nothing more to do here');
  } finally {
    page.unmount();
  }
  t.end();
});

const waits = {
  ...{
    change: 'CHG-000001',
    route: 'x',
    member: 'settings',
    proposedBy: 'owner',
  },
  ...{ proposedAt: '2026-03-02T00:00:00.000Z', reason: 'More people' },
  expiresAt: '2026-03-03T00:00:00.000Z',
};
const shownAs = (statement: object) => ({
  ...{ ceremony: 'C2', options: 'sign it', statement },
});
test('360 device: a change is read before it is signed', async (t) => {
  const { page, calls, names, fire } = await part(
    CHANGE,
    { change: waits, by: 'PK-1', mine: true },
    {
      startChange: [
        shownAs({
          does: [{ action: 'set_something', detail: { limit: '5000' } }],
          new: {},
        }),
      ],
      confirmChange: [{ token: 'only-shown-once' }],
    }
  );
  try {
    t.equal(page.byTest('change-confirm').length, 0, 'not before it is shown');
    await fire('change-look', 'onClick');
    t.deepEqual(calls[0], ['startChange', 'CHG-000001', { by: 'PK-1' }]);
    t.ok(words(page, 'change-shown').includes('limit: 5000'));
    t.ok(words(page, 'change-not-yours').includes('don’t confirm'));
    await fire('change-confirm', 'onClick');
    t.deepEqual(names(), ['startChange', 'device signs', 'confirmChange']);
    t.deepEqual(calls[2], ['confirmChange', 'C2', SIGNATURE]);
    t.equal(words(page, 'new-token'), 'only-shown-once', 'and stays');
    t.equal(page.byTest('change-discard').length, 0);
  } finally {
    page.unmount();
  }
  t.end();
});

test('414 device: whose new passphrase it is, before and after', async (t) => {
  const route = 'POST /api/users/APC-000007/passphrase';
  const una = { id: 'APC-000007', kind: 'viewer', name: 'Una Sample' };
  for (const user of [una, null]) {
    const { page, fire } = await part(
      CHANGE,
      { change: { ...waits, route }, by: 'PK-1', mine: true },
      {
        startChange: [{ ...shownAs({ does: null, new: {} }), user }],
        confirmChange: [{ passphrase: 'abcd-efgh-ijkl-mnop-qrst' }],
      }
    );
    try {
      await fire('change-look', 'onClick');
      const whose = words(page, 'change-whose');
      t.ok(
        user
          ? whose.includes('Una Sample (APC-000007)')
          : whose.includes('APC-000007') && whose.includes('don’t confirm'),
        whose
      );
      await fire('change-confirm', 'onClick');
      t.equal(words(page, 'new-token'), 'abcd-efgh-ijkl-mnop-qrst');
      if (user)
        t.equal(
          words(page, 'new-token-for'),
          'For: Una Sample (APC-000007)',
          'beside the passphrase'
        );
      else t.equal(page.byTest('new-token-for').length, 0);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('414 U3.2b device: what a new passphrase lapses, by its documents, before the press (339177b3’s m8, V)', async (t) => {
  const route = 'POST /api/users/APC-000007/passphrase';
  const una = { id: 'APC-000007', kind: 'approver', name: 'Una Sample' };
  const documents = {
    'APR-0001': { schemaName: 'JournalEntry', name: 'JV-1001' },
  };
  for (const [lapses, docs, said] of [
    [['APR-0001'], documents, 'Journal entry JV-1001 (APR-0001)'],
    [['APR-0001'], undefined, 'APR-0001'],
  ] as const) {
    const { page, fire } = await part(
      CHANGE,
      { change: { ...waits, route }, by: 'PK-1', mine: true },
      {
        startChange: [
          {
            ...shownAs({ does: null, new: { lapses } }),
            user: una,
            documents: docs,
          },
        ],
      }
    );
    try {
      await fire('change-look', 'onClick');
      const shown = words(page, 'change-lapses');
      t.ok(shown.includes(said), `named: ${shown.slice(0, 200)}`);
      t.equal(
        shown.split('APR-0001').length - 1,
        1,
        'V: once, not in the sentence too'
      );
    } finally {
      page.unmount();
    }
  }
  const { page, fire } = await part(
    CHANGE,
    { change: { ...waits, route }, by: 'PK-1', mine: true },
    {
      startChange: [
        { ...shownAs({ does: null, new: { lapses: [] } }), user: una },
      ],
    }
  );
  await fire('change-look', 'onClick');
  t.equal(
    words(page, 'change-lapses'),
    translate('en', 'device.change.lapsesNone'),
    'nothing lapses: said so'
  );
  page.unmount();
  t.end();
});

test('360 device: what a change does, when it can’t be tried', async (t) => {
  for (const [statement, id, said] of [
    [{ does: null, new: { x: 'y1' } }, 'change-shown', 'couldn’t try'],
    [{ does: null, new: { x: 'y1' } }, 'change-asked', 'x: y1'],
    [{ does: [], new: { a: 'b', reason: 'z' } }, 'change-asked', 'a: b'],
    [{ old: null, new: [] }, 'change-rules', 'No rules'],
  ] as const) {
    const { page, fire } = await part(
      CHANGE,
      { change: waits, by: 'PK-1', mine: true },
      { startChange: [shownAs(statement)] }
    );
    await fire('change-look', 'onClick');
    t.ok(words(page, id).includes(said), words(page, id).slice(0, 200));
    page.unmount();
  }
  t.end();
});

test('360 device: what a lost one confirmed, and what a revoke does', async (t) => {
  const signed = [
    {
      ...{ change: 'CHG-000004', route: 'POST /api/approvals/settings' },
      ...{ member: 'timeZone', at: '2025-01-05T09:00:00.000Z' },
    },
  ];
  const { page } = await part(
    DEVICE,
    {},
    {
      device: [
        wholeState({
          passkeys: [
            passkey('PK-1', {
              signed,
              confirms: [
                {
                  fullName: 'Dung Sample',
                  approvals: ['APR-7'],
                  documents: [{ schemaName: 'JournalEntry', name: 'JV-1007' }],
                },
                { fullName: 'Lan Sample', approvals: [], documents: [] },
                // 339177b3's m12: another passkey confirms her too.
                {
                  fullName: 'Thu Sample',
                  approvals: ['APR-9'],
                  documents: [{ schemaName: 'JournalEntry', name: 'JV-1009' }],
                  staysIn: true,
                },
              ],
            }),
            passkey('PK-2'),
          ],
        }),
      ],
      waitingCount: [0],
    }
  );
  try {
    // Issue 414 U3.2b (the Lead's D2): named before the revoke.
    t.deepEqual(
      [words(page, 'passkey-wait-again')],
      [
        'Revoking it makes these people wait again, unable to read or approve until you confirm them on Users with another passkey: Dung Sample and Lan Sample. If the device was lost, give them a new passphrase there instead of confirming them again: whoever has the device may know their password. What Dung Sample and Thu Sample approved that isn’t posted yet lapses, also once they are confirmed again: Journal entry JV-1007 and Journal entry JV-1009. Your agent has to ask for approval again.',
      ],
      'D2: whom the revoke makes wait again (m12: not Thu, whom another confirms), and what lapses, under that passkey only'
    );
    // 339177b3's m13: "Give this file its own passkeys" names it first.
    const chain = words(page, 'device-chain-lapses');
    t.ok(
      ['Dung Sample', 'JV-1007', 'Thu Sample', 'JV-1009'].every((w) =>
        chain.includes(w)
      ),
      `m13: a chain of its own names everybody first: ${chain}`
    );
    t.equal(page.byTest('passkey-signed').length, 1, 'nothing for the other');
    t.match(
      words(page, 'passkey-signed'),
      /2025-01-05.*Time zone\s+CHG-000004/
    );
    t.match(words(page, 'revoke-help'), /posted yet have to be given again/);
  } finally {
    page.unmount();
  }
  t.end();
});

test('360 device: a change of the rules is read as rules', async (t) => {
  const RULE = {
    kinds: [{ schemaName: 'any', action: 'submit' }],
    above: '1000000',
    approvers: ['owner', 'APC-0001'],
    together: 0,
  };
  const { page, fire } = await part(
    CHANGE,
    {
      change: {
        ...{ ...waits, route: 'POST /api/approvals/rules' },
        member: 'from, rules',
      },
      ...{ by: 'PK-1', mine: true },
    },
    {
      startChange: [
        shownAs({ old: [RULE], new: [{ ...RULE, passkey: true }] }),
      ],
      credentials: [{ credentials: [{ id: 'APC-0001', fullName: 'Mai' }] }],
    }
  );
  try {
    t.ok(words(page, 'waiting-change').startsWith('Approval rules'));
    await fire('change-look', 'onClick');
    const then = words(page, 'change-rules');
    for (const said of [
      'Everything that posts',
      '1,000,000',
      'You (the owner), Mai (APC-0001)',
      'Only with a passkey',
    ])
      t.ok(then.includes(said), said);
    t.notOk(words(page, 'change-rules-now').includes('passkey'), 'as before');
    t.notOk(words(page, 'change-shown').includes('schemaName'));
  } finally {
    page.unmount();
  }
  t.end();
});

test('360: what waits, in words, whatever the route and the language', (t) => {
  const router = new Router();
  registerRoutes(router);
  const mayWait = router.routes
    .map((r) => `${r.method} ${r.pattern}`)
    .filter((r) => r.startsWith('POST '))
    .filter((r) => !OWNER_KEY_ALONE[r] || OWNER_KEY_ALONE[r].when);
  t.ok(mayWait.length > 10);
  t.deepEqual(
    SETTINGS_FIELDS.filter((f) => !RECORDED_AS[f]),
    [],
    'every setting'
  );
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const tr = (k: string, p?: Record<string, string | number>) =>
      translate(lang, k, p);
    const what = (route: string, member: string) =>
      waitingWhat({ route, member }, tr);
    for (const route of mayWait) {
      const member = route.endsWith('/settings') ? 'timeZone' : 'raw';
      const said = what(route, member);
      t.notOk(/[a-z]\.[a-z]|raw|timeZone/.test(said), `${route}: ${said}`);
    }
    const bad = SETTINGS_FIELDS.map((f) =>
      what('POST /api/approvals/settings', f)
    ).filter((x) => !x || /_|\{|[a-z]\.[a-z]|[:\s]$/.test(x));
    t.deepEqual(bad, [], `${lang}: no name of Pacioli's own`);
    const said = (action: string, detail: object) =>
      actInWords(action, detail as Any, { t: tr, lang, currency: 'VND' });
    // Issue 414 U3.2b (the Lead): whose password, and in which role.
    const confirmed = said('people_confirmed', {
      people: [
        { fullName: 'Dung Sample', kind: 'approver', signIn: 'SIU-1' },
        { fullName: 'Mai Sample', kind: 'viewer', signIn: 'SIU-2' },
      ],
    }).words;
    for (const [name, role] of [
      ['Dung Sample', 'users.role.approver'],
      ['Mai Sample', 'users.role.viewer'],
    ])
      t.ok(
        confirmed.includes(`${name} (${tr(role)})`),
        `${lang}: the passkey is shown ${name} as ${tr(role)}: ${confirmed}`
      );
    t.ok(
      said('set_company_time_zone', {
        ...{ from: 'Asia/Ho_Chi_Minh', fromSource: 'country' },
        ...{ to: 'Asia/Tokyo', toSource: 'set' },
      }).all
    );
    t.ok(
      said('set_purchase_order_approval_above', {
        from: null,
        to: '500',
      }).words.includes('500')
    );
    t.ok(
      said('set_agent_key_always', { after: 'off' }).words.includes(
        tr('passkeys.agentKeyOff')
      ),
      'what it means'
    );
    const settled = said('settle_ask_message', {
      ...{ number: 7, outcome: 'failed', contact: 'ASK-1', person: 'Lan' },
    });
    t.ok(/\b7\b.*Lan|Lan.*\b7\b/.test(settled.words), settled.words);
    // Issue 384: every line, before and after.
    const back = {
      ...{ schemaName: 'SalesInvoice', name: 'SINV-1001' },
      ...{ approval: 'APR-000007', signature: 'valid', notes: ['SINV-1009'] },
      lines: [
        { at: 0, item: 'Tea', field: 'rate', approved: '100', now: '55' },
        { at: 1, item: 'Rice', field: 'tax', approved: 'VAT 8%', now: null },
      ],
    };
    const lines = said('put_lines_back', back);
    t.ok(lines.all, 'all of it is said');
    for (const part of [
      ...['SINV-1001', 'APR-000007', 'Tea', '100', '55'],
      ...['Rice', 'VAT 8%', tr('changedInvoices.nothing'), 'SINV-1009'],
    ])
      t.ok(lines.words.includes(part), `${lang}: ${part}`);
    t.notOk(/[{}]|[a-z]\.[a-z]/.test(lines.words), lines.words);
    t.notOk(
      said('put_lines_back', { ...back, coupons: { approved: [], now: [] } })
        .all,
      'coupons stay to be read'
    );
  }
  t.end();
});

test('360 device: a change that needs the recovery code too', async (t) => {
  const refused = (reason: string) =>
    Object.assign(new Error(`refused: ${reason}`), { details: { reason } });
  const { page, calls, fire, type } = await part(
    CHANGE,
    { change: waits, by: 'PK-1', mine: true },
    {
      startChange: [
        refused('NOT_A_CODE'),
        refused('OTHER_CODE'),
        shownAs({ does: [], new: {} }),
      ],
    }
  );
  try {
    await fire('change-look', 'onClick');
    t.equal(page.byTest('change-error').length, 0, 'asked for, not refused');
    const field = page.one('change-code')!;
    const help = allNodes(page.root).find(
      (n) => n.props?.id && n.props.id === field.props['aria-describedby']
    );
    saysWhatACodeOpens(t, page, help);
    await type('change-code', 'ABCD-EFGH');
    await fire('change-look', 'onClick');
    t.equal(words(page, 'change-error'), 'refused: OTHER_CODE');
    await fire('change-look', 'onClick');
    t.deepEqual(calls[2][2], { by: 'PK-1', typed: 'ABCD-EFGH' });
    t.equal(page.byTest('change-confirm').length, 1);
  } finally {
    page.unmount();
  }
  t.end();
});

test('360 device: it looks again on return, and a new sign-in stays until it is written down', async (t) => {
  const later = { ...waits, change: 'CHG-000002' };
  const answers = {
    device: [wholeState({ changes: [waits] })] as unknown[],
    waitingCount: [0],
    startChange: [shownAs({ does: [], new: {} })],
    confirmChange: [{ token: 'only-shown-once' }],
  };
  const { page, names, fire } = await part(DEVICE, {}, answers);
  try {
    const asked = () => names().filter((n) => n === 'device').length;
    t.equal(asked(), 1);
    await fire('change-look', 'onClick');
    await fire('change-confirm', 'onClick');
    t.equal(words(page, 'new-token'), 'only-shown-once');

    // It no longer waits, and another does.
    answers.device[0] = wholeState({ changes: [later] });
    await fire('device-again', 'onClick');
    t.equal(asked(), 2);
    t.equal(page.byTest('waiting-change').length, 2, 'the new one too');
    t.equal(words(page, 'new-token'), 'only-shown-once', 'still there');

    answers.device[0] = wholeState();
    await fire('token-saved', 'onClick');
    t.equal(page.byTest('new-token').length, 0);
    t.equal(page.byTest('waiting-change').length, 0);
  } finally {
    page.unmount();
  }
  t.end();
});

test('360 device: a page that was left open reads again when it is seen', async (t) => {
  const first = await part(
    DEVICE,
    {},
    {
      device: [wholeState()],
      waitingCount: [0],
    }
  );
  first.page.unmount();
  const doc = g.document as Any;
  const kept = [doc.addEventListener, doc.removeEventListener];
  const on = new Map<string, () => void>();
  doc.addEventListener = (type: string, f: () => void) => on.set(type, f);
  doc.removeEventListener = (type: string, f: () => void) => {
    if (on.get(type) === f) on.delete(type);
  };
  const { page, names } = await part(
    DEVICE,
    {},
    {
      device: [wholeState(), wholeState({ changes: [waits] })],
      waitingCount: [0],
    }
  );
  try {
    t.equal(page.byTest('waiting-change').length, 0);
    doc.visibilityState = 'hidden';
    on.get('visibilitychange')!();
    await settle();
    t.equal(names().filter((n) => n === 'device').length, 1, 'not as it goes');
    doc.visibilityState = 'visible';
    on.get('visibilitychange')!();
    await settle();
    t.equal(page.byTest('waiting-change').length, 1);
  } finally {
    doc.visibilityState = 'visible';
    page.unmount();
    t.equal(on.size, 0, 'and listens no more');
    [doc.addEventListener, doc.removeEventListener] = kept;
  }
  t.end();
});
test('360 device: another’s change, or without a passkey: only discard', async (t) => {
  for (const props of [
    { by: 'PK-1', mine: false },
    { by: '', mine: true },
  ]) {
    const { page, calls, fire } = await part(
      CHANGE,
      { change: waits, ...props },
      { discardChanges: [{}] }
    );
    t.equal(page.byTest('change-look').length, 0);
    await fire('change-discard', 'onClick');
    t.deepEqual(calls[0][1].changes, ['CHG-000001']);
    t.equal(calls[0][1].approverKind, 'human');
    page.unmount();
  }
  t.end();
});

test('414 U3.2b device: after the recovery code, the lost device first (the Lead)', async (t) => {
  const lost = passkey('PK-1', {
    confirms: [
      {
        fullName: 'Lan Sample',
        approvals: ['APR-3'],
        documents: [{ schemaName: 'JournalEntry', name: 'JV-1003' }],
      },
    ],
  });
  const fresh = passkey('PK-2', { addedWith: 'code', deviceName: 'New phone' });
  const { page, fire, type } = await part(
    DEVICE,
    {},
    {
      device: [
        wholeState({ passkeys: [lost] }),
        wholeState({ passkeys: [lost, fresh] }),
      ],
      waitingCount: [0],
      startPasskeyStep: [{ ceremony: 'C1', next: 'create', options: 'x' }],
      passkeyStep: [{ ceremony: 'C1', next: 'done' }],
    }
  );
  try {
    t.equal(page.byTest('device-after-recovery').length, 0, 'not before');
    await type('device-name', 'New phone');
    await type('device-code', 'ABCD-EFGH');
    await fire('device-add-recover', 'onClick');
    await fire('passkey-next', 'onSubmit');
    const card = words(page, 'device-after-recovery');
    t.ok(
      card.startsWith('Is any old device lost?') &&
        card.includes('Revoke the passkey for each lost device.'),
      `right after it: ${card.slice(0, 80)}`
    );
    t.ok(
      card.includes('Until you revoke it, a lost device still counts'),
      'why'
    );
    t.deepEqual(
      page.byTest('device-after-recovery-revoke').map((b) => textOf(b).trim()),
      ['Revoke Phone PK-1'],
      'a button for the device before it, none for the new one'
    );
    t.ok(
      card.includes('Lan Sample') && card.includes('Journal entry JV-1003'),
      'with whom it makes wait, and what lapses'
    );
    const all = textOf(page.root);
    t.ok(
      all.indexOf('Is any old device lost?') < all.indexOf('Done.') &&
        all.indexOf('Is any old device lost?') <
          all.indexOf(words(page, 'device-passkeys').slice(0, 20)),
      'before anything else'
    );
    t.deepEqual(
      page.byTest('device-after-recovery-keep').map((b) => textOf(b).trim()),
      ['No old device is lost'],
      'never “this device”, which could be the new phone (Product/UX’s S2)'
    );
    // 339177b3's S4: a reload doesn't take it away.
    const reloaded = await part(
      DEVICE,
      {},
      {
        device: [wholeState({ passkeys: [lost, fresh] })],
        waitingCount: [0],
        startPasskeyStep: [{ ceremony: 'C2', next: 'create', options: 'x' }],
      }
    );
    try {
      t.equal(
        reloaded.page.byTest('device-after-recovery').length,
        1,
        'still there after a reload'
      );
      t.deepEqual(
        reloaded.page
          .byTest('device-after-recovery-revoke')
          .map((b) => textOf(b).trim()),
        ['Revoke Phone PK-1'],
        'and still signed by the new passkey, never the lost one'
      );
      // The mock answers the page mounted last: the press is made there.
      await reloaded.fire('device-after-recovery-revoke', 'onClick');
      t.deepEqual(
        reloaded.calls.filter((c) => c[0] === 'startPasskeyStep'),
        [['startPasskeyStep', { kind: 'revoke', by: 'PK-2', revoked: 'PK-1' }]],
        'it revokes the old one, signed by the new one'
      );
      t.equal(
        reloaded.page.byTest('device-after-recovery').length,
        0,
        'and goes'
      );
    } finally {
      reloaded.page.unmount();
    }
  } finally {
    page.unmount();
  }
  t.end();
});

test('360 device: put back what the tests set', (t) => {
  Object.assign(ses.session, before);
  Object.assign(ses.session.decider, before.decider);
  for (const name of added) delete g[name];
  t.end();
});
