/** #80: till waits, focus and customer guidance, on synthetic data only. */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
// Loaded with the file, before any test mounts a page: the real helper.
import * as focusHeading from '../src/lib/focusHeading';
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
  cashier: {
    en: "Session TILL-0080 is closed and waits for the owner's approval. Once the owner approves and posts it, you can open your own.",
    vi: 'Ca TILL-0080 đã đóng và đang chờ chủ duyệt. Khi chủ duyệt và ghi sổ, bạn có thể mở ca của mình.',
    pl: 'Zmiana TILL-0080 jest zamknięta i czeka na zatwierdzenie przez właściciela. Gdy właściciel ją zatwierdzi i zaksięguje, możesz otworzyć własną zmianę.',
  },
  approver: {
    en: 'Session TILL-0080 is closed. Approve its closing, then post it, and the till can open again.',
    vi: 'Ca TILL-0080 đã đóng. Hãy duyệt việc đóng ca rồi ghi sổ để quầy có thể mở lại.',
    pl: 'Zmiana TILL-0080 jest zamknięta. Zatwierdź jej zamknięcie, a następnie je zaksięguj, aby można było ponownie otworzyć kasę.',
  },
};
const approvedWords = {
  cashier: {
    en: 'The closing of session TILL-0080 is approved. Once the owner posts it, you can open your own.',
    vi: 'Việc đóng ca TILL-0080 đã được duyệt. Khi chủ ghi sổ, bạn có thể mở ca của mình.',
    pl: 'Zamknięcie zmiany TILL-0080 jest zatwierdzone. Gdy właściciel je zaksięguje, możesz otworzyć własną zmianę.',
  },
  approver: {
    en: 'The closing of session TILL-0080 is approved. Post it, and the till can open again.',
    vi: 'Việc đóng ca TILL-0080 đã được duyệt. Hãy ghi sổ để quầy có thể mở lại.',
    pl: 'Zamknięcie zmiany TILL-0080 jest zatwierdzone. Zaksięguj je, aby można było ponownie otworzyć kasę.',
  },
};
const rejectedWords = {
  cashier: {
    en: "The owner rejected the closing of session TILL-0080. Ask the owner about it: you can open your own once it's approved and posted.",
    vi: 'Chủ đã từ chối việc đóng ca TILL-0080. Hãy hỏi chủ về việc này: bạn có thể mở ca của mình khi việc đóng ca được duyệt và ghi sổ.',
    pl: 'Właściciel odrzucił zamknięcie zmiany TILL-0080. Zapytaj go o to: możesz otworzyć własną zmianę, gdy zamknięcie zostanie zatwierdzone i zaksięgowane.',
  },
  approver: {
    en: "The closing of session TILL-0080 was rejected. Fix what's wrong, then ask for approval again on the session's page.",
    vi: 'Việc đóng ca TILL-0080 đã bị từ chối. Hãy sửa chỗ sai rồi yêu cầu duyệt lại trên trang của ca.',
    pl: 'Zamknięcie zmiany TILL-0080 zostało odrzucone. Popraw błędy, a następnie ponownie poproś o zatwierdzenie na stronie zmiany.',
  },
};
const reviewWords = {
  en: 'Review the closing (BATCH-0080)',
  vi: 'Xem lại việc đóng ca (BATCH-0080)',
  pl: 'Sprawdź zamknięcie (BATCH-0080)',
};
const postWords = {
  en: 'Post the closing (BATCH-0080)',
  vi: 'Ghi sổ việc đóng ca (BATCH-0080)',
  pl: 'Zaksięguj zamknięcie (BATCH-0080)',
};
const sessionWords = {
  en: 'Go to session TILL-0080',
  vi: 'Đến trang ca TILL-0080',
  pl: 'Przejdź do zmiany TILL-0080',
};
const customerRefusalWords = {
  en: "“{name}” can't be sold to at this till. Check that it's a customer's exact name; if it is, ask the owner to set that customer's receivable account, or a default customer for this till.",
  vi: 'Không thể bán cho “{name}” tại quầy này. Hãy kiểm tra đúng tên khách hàng; nếu đúng, hãy nhờ chủ đặt tài khoản phải thu cho khách hàng này, hoặc khách hàng mặc định cho quầy.',
  pl: 'Nie można sprzedać klientowi „{name}” w tej kasie. Sprawdź dokładną nazwę klienta; jeśli jest poprawna, poproś właściciela o ustawienie konta należności tego klienta lub klienta domyślnego dla tej kasy.',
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
    // #68 merge: page mocks stay registered for the whole tape process, and
    // testApprovalUi registers a recording focusAfter for lib/focusHeading.
    // The till's focus goes through focusAfter now, so this file names the
    // real module, or a page mounted here would get that recorder.
    'lib/focusHeading': { ...focusHeading },
    'lib/useApi': {
      api,
      token: () => 'synthetic-token',
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}

/**
 * #68 merge: the till's open heading and customer field take focus through
 * focusAfter, which looks the target up with querySelector('#id') and needs
 * setAttribute and hasAttribute. Answer it from this file's getElementById
 * stub, so each test still sees which id took focus. Returns the restore.
 */
function queryById(doc: Document): () => void {
  const original = doc.querySelector;
  doc.querySelector = ((sel: string) => {
    if (!sel.startsWith('#')) return original.call(doc, sel);
    const el = doc.getElementById(sel.slice(1)) as unknown as Record<
      string,
      unknown
    > | null;
    return el ? { hasAttribute: () => true, setAttribute() {}, ...el } : null;
  }) as Document['querySelector'];
  return () => {
    doc.querySelector = original;
  };
}

function fire(node: TestNode | undefined, event: string, arg: object) {
  const handlers = node?.props[event];
  for (const fn of Array.isArray(handlers) ? handlers : [handlers])
    if (typeof fn === 'function') fn(arg);
}

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#80 ${lang}: pricing without a default customer asks for a customer before sending`, async (t) => {
    const g = globalThis as unknown as { window: unknown; document: Document };
    const before = g.window;
    g.window = { addEventListener() {}, removeEventListener() {} };
    let priced = 0;
    let priceError = new ApiError(
      409,
      'BUSINESS_RULE_VIOLATION',
      'Value missing for Account'
    );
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
            throw priceError;
          },
        },
      }),
    });
    const doc = g.document;
    const originalGet = doc.getElementById;
    let focused = '';
    doc.getElementById = ((id: string) => ({
      focus: () => {
        focused = id;
      },
    })) as Document['getElementById'];
    const unquery = queryById(doc);
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      t.equal(
        sharedSession!.session,
        require('../src/lib/session').session,
        'the mounted page uses the real shared session singleton'
      );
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
      const customer = page.where('id', 'till-customer')[0];
      t.equal(
        customer.props['aria-invalid'],
        true,
        'the missing customer is invalid'
      );
      t.equal(
        customer.props['aria-describedby'],
        'till-customer-error',
        'the field points to its message'
      );
      t.equal(
        page.text('till-customer-error'),
        customerWords[lang],
        'guidance is under Customer'
      );
      t.equal(focused, 'till-customer', 'the missing customer takes focus');
      fire(customer, 'onInput', { target: { value: 'Unknown customer' } });
      await settle();
      t.equal(
        page.byTest('till-customer-error').length,
        0,
        'editing clears the previous field message'
      );
      focused = '';
      await page.click('till-price');
      t.equal(priced, 1, 'the typed customer is checked by pricing');
      t.equal(
        page.text('till-customer-error'),
        customerRefusalWords[lang].replace('{name}', 'Unknown customer'),
        'an unknown customer is explained without an internal code'
      );
      t.equal(focused, 'till-customer', 'the unknown customer keeps focus');
      t.equal(
        customer.props['aria-invalid'],
        true,
        'the unknown customer is invalid'
      );
      t.notOk(
        textOf(page.root).includes('BUSINESS_RULE_VIOLATION'),
        'no internal refusal code shown for Customer'
      );
      // The HTTP suite pins the same refusal for an existing Both party
      // without a default account: the words must also be true for them.
      fire(customer, 'onInput', { target: { value: 'Sample both party' } });
      await settle();
      focused = '';
      await page.click('till-price');
      t.equal(
        page.text('till-customer-error'),
        customerRefusalWords[lang].replace('{name}', 'Sample both party'),
        'an existing customer without a receivable account gets truthful guidance'
      );
      t.equal(
        focused,
        'till-customer',
        'the customer without an account keeps focus'
      );
      t.equal(
        customer.props['aria-invalid'],
        true,
        'the customer account refusal marks the field'
      );
      t.equal(
        customer.props['aria-describedby'],
        'till-customer-error',
        'the customer account refusal describes the field'
      );
      priceError = new ApiError(
        409,
        'BUSINESS_RULE_VIOLATION',
        'Invalid income account'
      );
      await page.click('till-price');
      t.equal(
        page.byTest('till-customer-error').length,
        0,
        'another pricing refusal is not misreported as a customer name'
      );
      t.ok(
        page.text('till-sale-error').includes('Invalid income account'),
        'other pricing failures keep their usual handling'
      );
    } finally {
      unquery();
      doc.getElementById = originalGet;
      page.unmount();
      g.window = before;
    }
    await settle();
  });

  for (const role of ['cashier', 'approver'] as const) {
    for (const status of ['closingRequested', 'approved', 'rejected']) {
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
        const unquery = queryById(doc);
        try {
          const box = page.one('till-wait');
          t.ok(
            box &&
              textOf(box).includes(
                status === 'approved'
                  ? approvedWords[role][lang]
                  : status === 'rejected'
                  ? rejectedWords[role][lang]
                  : closingWords[role][lang]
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
            role === 'approver' && status !== 'rejected' ? 1 : 0,
            'only an approver gets the pending or approved closing batch link'
          );
          t.equal(
            page.byTest('till-wait-session').length,
            role === 'approver' && status === 'rejected' ? 1 : 0,
            'only an approver gets the rejected closing session link'
          );
          if (role === 'approver' && status === 'rejected')
            t.equal(
              page.one('till-wait-session')?.props.href,
              '/till/sessions/TILL-0080',
              'the rejected closing leads to the session page for requesting approval again'
            );
          if (role === 'approver')
            t.equal(
              page.text(
                status === 'rejected' ? 'till-wait-session' : 'till-wait-batch'
              ),
              status === 'rejected'
                ? sessionWords[lang]
                : status === 'approved'
                ? postWords[lang]
                : reviewWords[lang],
              'the link names the next action'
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
          if (status !== 'approved') {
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
              page.text('till-wait').includes(approvedWords[role][lang]),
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
          unquery();
          doc.getElementById = originalGet;
          page.unmount();
          g.window = beforeWindow;
        }
      });
    }
  }

  test(`#80 ${lang}: a counted closing without a batch guides the approver without a dead link`, async (t) => {
    const g = globalThis as unknown as { window: unknown };
    const before = g.window;
    g.window = { addEventListener() {}, removeEventListener() {} };
    const page = await mountPage(path.join(pages, 'Till.vue'), {
      route: '/till',
      mocks: mocks(
        lang,
        {
          view: async () => ({
            tills: [
              {
                ...till,
                openSession: null,
                waitingSession: {
                  name: 'TILL-0080',
                  status: 'closingRequested',
                  batch: null,
                },
              },
            ],
          }),
        },
        'approver'
      ),
    });
    try {
      t.ok(
        page.text('till-wait').includes(closingWords.approver[lang]),
        'the approver gets approval and posting guidance'
      );
      t.equal(
        page.byTest('till-wait-batch').length,
        0,
        'no link to a missing batch'
      );
      t.equal(
        page.byTest('till-open').length,
        0,
        'the counted session still blocks opening'
      );
    } finally {
      page.unmount();
      g.window = before;
    }
  });

  test(`#80 ${lang}: a racing SESSION_OPEN is a wait without its code`, async (t) => {
    const g = globalThis as unknown as { window: unknown; document: Document };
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
    const doc = g.document;
    const originalGet = doc.getElementById;
    let focused = '';
    doc.getElementById = ((id: string) => ({
      focus: () => {
        focused = id;
      },
    })) as Document['getElementById'];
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
      t.equal(
        focused,
        'till-wait-retry',
        'the replacement wait takes keyboard focus'
      );
    } finally {
      doc.getElementById = originalGet;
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
