/**
 * Issue 268: an approval's page with the server's own answers, for the specs:
 * what is pressed and written goes to the server, or gets lost on the way.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import path from 'path';
import type { Test } from 'tape';
import type { Company } from '../../agent-tools/tests/rulesCompany359';
import type { people } from '../../agent-tools/tests/withdrawPeople268';
import * as agentAccess from '../src/lib/agentAccess';
import { ApiError } from '../src/lib/api';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import type { TestNode } from './sfc';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';
import { globalsNow } from './takeBack';

export type Any = any;
export type Person = Awaited<ReturnType<typeof people>>['an'];
const pages = path.resolve(__dirname, '../src/pages');

function signIn(name: string, isOwner: boolean, onDevice: boolean) {
  globalsNow();
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  /* eslint-disable-next-line @typescript-eslint/no-var-requires */
  const { session } =
    require('../src/lib/session') as typeof import('../src/lib/session');
  Object.assign(session, {
    ...{ role: 'approver', name, cashier: null, lang: 'en', companyView: null },
    credential: isOwner ? 'owner' : 'approver:CRED-1',
    device: onDevice,
    company: { id: 'main', name: 'Sample', currency: 'USD', timeZone: 'UTC' },
  });
  Object.assign(session.decider, { kind: 'human', humanName: name });
}

/** The page of `id` as `who` has it; what it sends goes to the server. */
export async function open(
  who: Person,
  id: string,
  {
    name = 'An',
    isOwner = false,
    before = () => Promise.resolve(),
    lost = '' as '' | 'request' | 'answer' | 'page',
    device = null as Any,
  } = {}
) {
  signIn(name, isOwner, !!device);
  const isBatch = id.startsWith('APB');
  const sent: Any[] = [];
  const none = () => new ApiError(0, 'NETWORK', 'no connection', null);
  const read = async () => {
    if (lost === 'page' && sent.length) throw none();
    const got = await who.read(id);
    return isBatch ? { batch: got } : { approval: got };
  };
  const m = await mountPage(
    path.join(pages, isBatch ? 'BatchDetail.vue' : 'ApprovalDetail.vue'),
    {
      route: `/a/${id}`,
      props: { id },
      mocks: {
        'lib/useApi': {
          api: {
            listInbox: () => Promise.resolve({ requests: [], waitingCount: 0 }),
            approvalSettings: () => Promise.resolve({ settings: {} }),
            view: () => Promise.resolve({ rows: [], actions: [] }),
            waitingCount: () => Promise.resolve(0),
            getApproval: read,
            getBatch: read,
            getBatchItems: read,
            withdraw: async (_t: string, of: string, body: Any) => {
              sent.push(body);
              await before();
              if (lost === 'request') throw none();
              const { status, json } = await who.withdraw(of, body);
              if (lost === 'answer' || lost === 'page') throw none();
              if (status !== 200)
                throw new ApiError(status, json.code, json.error, json.details);
              return json;
            },
            sayMoneyLater: async (_t: string, of: string, body: Any) => {
              sent.push(body);
              const { status, json } = await who.money(of, body);
              if (status !== 200)
                throw new ApiError(status, json.code, json.error, json.details);
              return json;
            },
            ...(device ? device.api(sent) : {}),
          },
          token: () => 'synthetic-token',
          handleError: String,
        },
        // From the first page on: a component keeps the modules it began with.
        'lib/webauthn': {
          signOnDevice: (options: Any) =>
            device?.sign(options) ?? Promise.reject(new Error('no device')),
        },
        'lib/build': { checkBuild: () => Promise.resolve(false) },
        'lib/download': { ...download },
        'lib/focusHeading': {
          ...focusHeading,
          focusAfter: () => Promise.resolve(true),
        },
        'lib/agentAccess': { ...agentAccess },
      },
    }
  );
  await waitFor(
    () => m.byTest('after-decision').length + m.byTest('decide').length > 0
  );
  const call = async (n: TestNode | undefined, on: string, arg: unknown) => {
    const h = n?.props[on];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') await f(arg);
    await settle(10);
  };
  const all = (n: TestNode, tag: string): TestNode[] => [
    ...(n.tag === tag ? [n] : []),
    ...n.children.flatMap((c) => all(c, tag)),
  ];
  const within = (test: string, tag: string) =>
    m.byTest(test).flatMap((n) => all(n, tag));
  return {
    m,
    sent,
    said: (test: string) =>
      m.byTest(test).map(textOf).join(' ').replace(/\s+/g, ' ').trim(),
    press: async (test: string) => {
      await m.click(test);
      await settle(10);
    },
    write: async (value: string) => {
      const [box] = m.byTest('withdraw-reason');
      await call(box, 'onUpdate:modelValue', value);
      await call(box, 'onInput', { target: { value } });
    },
    send: () =>
      call(within('withdraw', 'form')[0], 'onSubmit', {
        preventDefault: () => undefined,
        stopPropagation: () => undefined,
      }),
    /** What becomes of the draft: nothing is chosen beforehand. */
    next: (value: 'wait' | 'change') =>
      call(
        within('withdraw-then', 'input').find((n) => n.props.value === value),
        'onUpdate:modelValue',
        value
      ),
    money: (value: string) =>
      call(
        within('withdraw-money', 'input').find((n) => n.props.value === value),
        'onChange',
        {}
      ),
    answers: async (...values: string[]) => {
      for (const [i, value] of values.entries())
        await call(within('withdraw-payment', 'select')[i], 'onChange', {
          target: { value },
        });
    },
    /** Head 3: what is said of the money later. */
    later: {
      say: (value: string) =>
        call(
          within('money-later-form', 'input').find(
            (n) => n.props['data-later'] === value
          ),
          'onChange',
          {}
        ),
      pick: (i: number, checked = true) =>
        call(within('money-later-payments', 'input')[i], 'onChange', {
          target: { checked },
        }),
      on: async (value: string) => {
        const [box] = m.byTest('money-later-on');
        await call(box, 'onInput', { target: { value } });
        await call(box, 'onUpdate:modelValue', value);
        await call(box, 'onChange', { target: { value } });
      },
      save: () =>
        call(m.byTest('money-later-form')[0], 'onSubmit', {
          preventDefault: () => undefined,
          stopPropagation: () => undefined,
        }),
    },
    tick: (i: number, checked: boolean) =>
      call(within('withdraw-documents', 'input')[i], 'onChange', {
        target: { checked },
      }),
  };
}
export type Page = Awaited<ReturnType<typeof open>>;
export const using = async (p: Page, run: (p: Page) => Promise<void>) => {
  try {
    await run(p);
  } finally {
    p.m.unmount();
  }
};
export const approved = async (
  c: Company,
  who: Person,
  name: string,
  of?: string
) => {
  const id = await c.ask(name, of);
  await who.decide(id);
  return id;
};
/** No key, or a hole in a sentence, instead of words. */
export const isWords = (t: Test, p: Page, ...tests: string[]) => {
  for (const x of tests)
    t.notOk(/withdrawn?\.[a-z]|[{}]/.test(p.said(x)), `${x}: words`);
};
