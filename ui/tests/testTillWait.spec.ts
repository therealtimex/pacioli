/** #80: till waits, focus and customer guidance, on synthetic data only. */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const pages = path.resolve(__dirname, '../src/pages');
const till = {
  name: 'Sample till',
  location: null,
  customer: null,
  cashAccount: 'Cash',
  currency: 'USD',
  denominations: ['10'],
  methods: [],
  canChangeRate: false,
  canEditDiscount: false,
  weightBarcode: null,
  cashBalance: '0.00',
  cashOutAccounts: [],
  openSession: 'TILL-0080',
  waitingSession: null,
};
const openSession = {
  name: 'TILL-0080',
  status: 'open',
  cashier: 'Sample cashier',
  cashierLogin: 'sample-login',
  openedAt: '2026-06-10T10:00:00Z',
  currency: 'USD',
  sales: [],
};
const customerWords = {
  en: 'Choose a customer: this till has no default one.',
  vi: 'Chọn khách hàng: quầy này chưa có khách hàng mặc định.',
  pl: 'Wybierz klienta: ta kasa nie ma klienta domyślnego.',
};
const closingWords = {
  en: 'The owner closed session TILL-0080. Once its closing is approved and posted, you can open your own.',
  vi: 'Chủ đã đóng phiên TILL-0080. Khi việc đóng phiên được duyệt và ghi sổ, bạn có thể mở phiên của mình.',
  pl: 'Właściciel zamknął sesję TILL-0080. Gdy jej zamknięcie zostanie zatwierdzone i zaksięgowane, możesz otworzyć własną.',
};
const approvedWords = {
  en: 'The closing of session TILL-0080 is approved. Once the owner posts it, you can open your own.',
  vi: 'Việc đóng phiên TILL-0080 đã được duyệt. Khi chủ ghi sổ, bạn có thể mở phiên của mình.',
  pl: 'Zamknięcie sesji TILL-0080 jest zatwierdzone. Gdy właściciel je zaksięguje, możesz otworzyć własną.',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;
function mocks(lang: Lang, api: object, role = 'cashier') {
  // Use the real session singleton and restore it at file end. A separate
  // partial session mock can stay bound in cached SFC modules and leak its
  // language or omit fields that a later UI suite needs (e.g. decider).
  if (!sharedSession) {
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
      addedNavigator = true;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    sharedSession =
      require('../src/lib/session') as typeof import('../src/lib/session');
    savedSession = { ...sharedSession.session };
  }
  Object.assign(sharedSession.session, {
    role,
    name: 'Sample cashier',
    cashier: { id: 'sample-login', fullName: 'Sample cashier' },
    lang,
    companyView: null,
  });
  return {
    'lib/useApi': {
      api,
      token: () => 'synthetic-token',
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}

function fire(node: TestNode | undefined, event: string, arg: object) {
  const handlers = node?.props[event];
  for (const fn of Array.isArray(handlers) ? handlers : [handlers])
    if (typeof fn === 'function') fn(arg);
}

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#80 ${lang}: pricing without a default customer asks for a customer before sending`, async (t) => {
    const g = globalThis as unknown as { window: unknown };
    const before = g.window;
    g.window = { addEventListener() {}, removeEventListener() {} };
    let priced = 0;
    const page = await mountPage(path.join(pages, 'Till.vue'), {
      route: '/till',
      mocks: mocks(lang, {
        view: async (_tk: string, route: string) =>
          route === 'tills'
            ? { tills: [till] }
            : route === 'till-items'
            ? {
                items: [
                  {
                    item: 'Sample tea',
                    itemName: 'Sample tea',
                    unit: null,
                    rate: '5.00',
                    available: null,
                  },
                ],
              }
            : { session: openSession },
        till: {
          price: async () => {
            priced++;
            throw new ApiError(
              409,
              'BUSINESS_RULE_VIOLATION',
              'Value missing for Customer, Account'
            );
          },
        },
      }),
    });
    try {
      // A real cart line: add the scanner's answer through the page's controls.
      const scan = page.where('id', 'till-scan')[0];
      fire(scan, 'onInput', { target: { value: '123456' } });
      await settle();
      fire(scan, 'onKeydown', { key: 'Enter', preventDefault() {} });
      await settle();
      t.equal(
        page.byTest('till-cart-line').length,
        1,
        'the scanner added a valid cart line'
      );
      const price = page.one('till-price');
      t.ok(price, 'the sale form is available');
      await page.click('till-price');
      t.equal(priced, 0, 'no invalid pricing request sent');
      t.ok(
        allNodes(page.root).some(
          (n) => n.kind === 'text' && n.text.includes(customerWords[lang])
        ),
        customerWords[lang]
      );
    } finally {
      page.unmount();
      g.window = before;
    }
    await settle();
  });

  for (const role of ['cashier', 'approver']) {
    for (const status of ['closingRequested', 'approved']) {
      test(`#80 ${lang} ${role} ${status}: an unposted closing replaces the open form and keeps its retry while loading`, async (t) => {
        const g = globalThis as unknown as {
          window: unknown;
          document: Document;
        };
        const beforeWindow = g.window;
        g.window = { addEventListener() {}, removeEventListener() {} };
        const waiting = {
          ...till,
          openSession: null,
          waitingSession: {
            name: 'TILL-0080',
            status,
            ...(role === 'approver' ? { batch: 'BATCH-0080' } : {}),
          },
        };
        let answer = deferred<unknown>();
        let calls = 0;
        const page = await mountPage(path.join(pages, 'Till.vue'), {
          route: '/till',
          mocks: mocks(
            lang,
            {
              view: () =>
                ++calls === 1
                  ? Promise.resolve({ tills: [waiting] })
                  : answer.promise,
            },
            role
          ),
        });
        const doc = g.document;
        const originalGet = doc.getElementById;
        let headingFocused = false;
        doc.getElementById = ((id: string) => {
          const heading = page.where('id', id)[0];
          return heading
            ? {
                focus: () => {
                  headingFocused = heading.tag === 'h2';
                },
              }
            : null;
        }) as Document['getElementById'];
        try {
          const box = page.one('till-wait');
          t.ok(
            box &&
              textOf(box).includes(
                status === 'approved' ? approvedWords[lang] : closingWords[lang]
              ),
            'the wait explains when the cashier can open'
          );
          t.equal(
            page.byTest('till-open').length,
            0,
            'no form that the server will refuse'
          );
          t.equal(
            page.byTest('till-wait-batch').length,
            role === 'approver' ? 1 : 0,
            'only an approver gets the closing review link'
          );
          const retry = page.one('till-wait-retry');
          if (!retry) {
            t.fail('the wait offers Try again');
            return;
          }
          fire(retry, 'onClick', {});
          await settle();
          t.equal(
            page.one('till-wait'),
            box,
            'the same alert stays while rereading'
          );
          t.equal(
            page.one('till-wait-retry'),
            retry,
            'the keyboard target stays mounted'
          );
          t.equal(
            retry.props['aria-busy'],
            true,
            'the retry loading state is visible'
          );
          t.notOk(
            retry.props.disabled,
            'loading does not disable the focused native button'
          );
          fire(retry, 'onClick', {});
          await settle();
          t.equal(calls, 2, 'activation while loading starts no second read');
          answer.resolve({ tills: [waiting] });
          await settle();
          t.equal(
            page.one('till-wait-retry'),
            retry,
            'an unchanged answer keeps the same target'
          );
          if (status === 'closingRequested') {
            answer = deferred<unknown>();
            fire(retry, 'onClick', {});
            await settle();
            answer.resolve({
              tills: [
                {
                  ...waiting,
                  waitingSession: {
                    ...waiting.waitingSession,
                    status: 'approved',
                  },
                },
              ],
            });
            await settle();
            t.ok(
              page.text('till-wait').includes(approvedWords[lang]),
              'approval changes the words to waiting for posting'
            );
            t.equal(
              page.one('till-wait-retry'),
              retry,
              'approval keeps the same focused retry target'
            );
            t.equal(
              page.byTest('till-open').length,
              0,
              'approval alone never offers the open form'
            );
          }
          answer = deferred<unknown>();
          fire(retry, 'onClick', {});
          await settle();
          answer.resolve({ tills: [{ ...till, openSession: null }] });
          await settle();
          t.equal(
            page.byTest('till-wait').length,
            0,
            'posting clears the wait'
          );
          t.equal(
            page.byTest('till-open').length,
            1,
            'the open form is now available'
          );
          t.ok(headingFocused, 'the replacement form heading takes focus');
        } finally {
          doc.getElementById = originalGet;
          page.unmount();
          g.window = beforeWindow;
        }
      });
    }
  }

  test(`#80 ${lang}: a racing SESSION_OPEN is a wait without its code`, async (t) => {
    const g = globalThis as unknown as { window: unknown };
    const before = g.window;
    g.window = { addEventListener() {}, removeEventListener() {} };
    const page = await mountPage(path.join(pages, 'Till.vue'), {
      route: '/till',
      mocks: mocks(lang, {
        view: async () => ({ tills: [{ ...till, openSession: null }] }),
        till: {
          open: async () => {
            throw new ApiError(409, 'SESSION_OPEN', 'internal open refusal');
          },
        },
      }),
    });
    try {
      fire(page.one('till-open') ?? undefined, 'onSubmit', {
        preventDefault() {},
      });
      await settle();
      t.equal(
        page.one('till-wait')?.props['data-tone'],
        'warn',
        'opening refused is shown as a wait'
      );
      t.notOk(
        textOf(page.root).includes('SESSION_OPEN'),
        'no internal code in the words'
      );
      t.equal(
        page.byTest('till-open').length,
        0,
        'the refused form gives way to the wait'
      );
    } finally {
      page.unmount();
      g.window = before;
    }
  });

  test(`#80 ${lang}: a refused receipt keeps Print receipt focused and has no second retry`, async (t) => {
    let answer = deferred<never>();
    const refusal = () =>
      new ApiError(403, 'FORBIDDEN', 'not a till sale', {
        reason: 'TILL_SESSION_NOT_YOURS',
        session: null,
      });
    const page = await mountPage(
      path.resolve(pages, '../components/till/ReceiptPrint.vue'),
      {
        props: { receipt: { pdf: '/api/view/till-receipt/SINV-0080' } },
        mocks: mocks(lang, { view: () => answer.promise }),
      }
    );
    let printFocused = false;
    const click = {
      currentTarget: {
        focus: () => {
          printFocused = true;
        },
      },
    };
    try {
      const print = page.one('till-print');
      fire(print ?? undefined, 'onClick', click);
      await settle();
      answer.reject(refusal());
      await settle();
      t.ok(page.one('till-wait'), 'the refusal is explained as a wait');
      t.equal(
        page.byTest('till-wait-retry').length,
        0,
        'Print receipt is the only print retry'
      );
      t.ok(printFocused, 'focus returns to Print receipt after the refusal');
      const wait = page.one('till-wait');
      answer = deferred<never>();
      fire(print ?? undefined, 'onClick', click);
      await settle();
      t.equal(
        page.one('till-wait'),
        wait,
        'the receipt wait stays during its next read'
      );
      answer.reject(refusal());
      await settle();
      t.equal(page.one('till-wait'), wait, 'the same refusal keeps its alert');
    } finally {
      page.unmount();
    }
  });

  test(`#80 ${lang}: useLoad keeps a session wait during reload and clears it for a new session`, async (t) => {
    const refusal = new ApiError(
      403,
      'FORBIDDEN',
      'session belongs to the owner',
      {
        reason: 'TILL_SESSION_NOT_YOURS',
        openedBy: 'owner',
      }
    );
    // The session page installs the same API/session context as the hook.
    const page = await mountPage(path.join(pages, 'TillSession.vue'), {
      props: { name: 'TILL-0080' },
      route: '/till/sessions/TILL-0080',
      mocks: mocks(lang, {
        view: async () => {
          throw refusal;
        },
      }),
    });
    try {
      const { useLoad } = await import('../src/lib/useLoad');
      let source = 'TILL-0080';
      let answer = deferred<{ name: string }>();
      const makeLoad = useLoad as (
        fn: () => Promise<{ name: string }>,
        key?: () => unknown
      ) => ReturnType<typeof useLoad>;
      const state = makeLoad(
        () => answer.promise,
        () => source
      );
      const first = state.load();
      answer.reject(refusal);
      await first;
      t.ok(state.wait.value, 'the session wait is recognized');
      const wait = state.wait.value;
      answer = deferred<{ name: string }>();
      const reload = state.load();
      t.equal(
        state.wait.value,
        wait,
        'the same session keeps its alert while reloading'
      );
      answer.reject(refusal);
      await reload;
      t.ok(state.wait.value, 'the unchanged refusal still waits');
      answer = deferred<{ name: string }>();
      source = 'TILL-0081';
      const next = state.load();
      t.equal(
        state.wait.value,
        null,
        'a new session does not show the old session wait'
      );
      t.equal(
        state.data.value,
        null,
        'no previous session data under the new name'
      );
      answer.resolve({ name: source });
      await next;
      t.deepEqual(
        state.data.value,
        { name: 'TILL-0081' },
        'the new answer replaces the wait'
      );
      t.equal(state.wait.value, null, 'success clears the wait');
    } finally {
      page.unmount();
    }
  });
}

test('#80 cleanup: restore the shared session for the next spec', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator) delete (globalThis as { navigator?: unknown }).navigator;
  t.end();
});
