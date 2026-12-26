/** #80: till waits, focus and customer guidance, on synthetic data only. */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { LANGUAGES } from '../src/locales';
// Loaded with the file, before any test mounts a page: the real helper.
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';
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
// Lead r132: no customer chosen, at a till without a default: a cashier is
// told to ask the owner, the owner the tool (the CUSTOMER_REQUIRED words).
const requiredWords = {
  cashier: {
    en: 'Choose a customer. If this till should have a default one, ask the owner to set it.',
    vi: 'Hãy chọn khách hàng. Nếu quầy này cần khách hàng mặc định, hãy nhờ chủ đặt.',
    pl: 'Wybierz klienta. Jeśli ta kasa ma mieć klienta domyślnego, poproś właściciela o jego ustawienie.',
  },
  approver: {
    en: 'Choose a customer. Your agent can give this till a default one with set_till_settings.',
    vi: 'Hãy chọn khách hàng. Agent của bạn có thể đặt khách hàng mặc định cho quầy này bằng set_till_settings.',
    pl: 'Wybierz klienta. Twój agent może ustawić klienta domyślnego tej kasy (set_till_settings).',
  },
};
// Lead r132 (Product/UX S3): at a till with a default, prefilled and then
// cleared: both roles are told its name (the lead's words).
const defaultWords = {
  en: 'Choose a customer. This till’s default is “{name}”.',
  vi: 'Hãy chọn khách hàng. Khách hàng mặc định của quầy này là “{name}”.',
  pl: 'Wybierz klienta. Klient domyślny tej kasy to „{name}”.',
};
const customerWords = requiredWords.cashier;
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
// #80 (lead r161): the customer refusals by code, a cashier's words.
const unknownWords = {
  en: 'There’s no customer named “{name}”. Check the name, or ask the owner to add the customer.',
  vi: 'Không có khách hàng nào tên “{name}”. Hãy kiểm tra lại tên, hoặc nhờ chủ thêm khách hàng này.',
  pl: 'Nie ma klienta o nazwie „{name}”. Sprawdź nazwę albo poproś właściciela o dodanie klienta.',
};
const noReceivableWords = {
  en: '“{name}” has no receivable account yet, so the till can’t sell to them. Ask the owner to set one, or choose another customer.',
  vi: '“{name}” chưa có tài khoản phải thu, nên quầy chưa bán cho khách hàng này được. Hãy nhờ chủ đặt tài khoản, hoặc chọn khách hàng khác.',
  pl: 'Klient „{name}” nie ma jeszcze konta należności, więc kasa nie może mu sprzedawać. Poproś właściciela o jego ustawienie albo wybierz innego klienta.',
};
/** The till routes' customer refusal (agent-tools/till/tillWrites.ts). */
function customerRefusal(
  code: 'CUSTOMER_REQUIRED' | 'CUSTOMER_UNKNOWN' | 'CUSTOMER_NO_RECEIVABLE',
  customer: string,
  tillDefault = false,
  field = 'customer'
) {
  return new ApiError(
    code === 'CUSTOMER_NO_RECEIVABLE' ? 409 : 400,
    code,
    'The server’s own words',
    { reason: code, field, customer, tillDefault, coreCode: code }
  );
}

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
    let priceError = customerRefusal('CUSTOMER_UNKNOWN', 'Unknown customer');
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
        unknownWords[lang].replace('{name}', 'Unknown customer'),
        'an unknown customer is explained without an internal code'
      );
      t.equal(focused, 'till-customer', 'the unknown customer keeps focus');
      t.equal(
        customer.props['aria-invalid'],
        true,
        'the unknown customer is invalid'
      );
      t.notOk(
        textOf(page.root).includes('CUSTOMER_UNKNOWN'),
        'no internal refusal code shown for Customer'
      );
      // The HTTP suite pins CUSTOMER_NO_RECEIVABLE for an existing Both
      // party without a default account: its own words, at Customer.
      priceError = customerRefusal(
        'CUSTOMER_NO_RECEIVABLE',
        'Sample both party'
      );
      fire(customer, 'onInput', { target: { value: 'Sample both party' } });
      await settle();
      focused = '';
      await page.click('till-price');
      t.equal(
        page.text('till-customer-error'),
        noReceivableWords[lang].replace('{name}', 'Sample both party'),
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
    test(`lead r132 ${lang} ${role}: no customer chosen is said by whether the till has a default, on the page and from the server`, async (t) => {
      const g = globalThis as unknown as {
        window: unknown;
        document: Document;
      };
      const before = g.window;
      g.window = { addEventListener() {}, removeEventListener() {} };
      const said: Record<string, unknown> = {};
      // ui r144 (lead: the flake on imacpro, priced 2 for 1): the till's
      // live total prices a sale after a 300 ms pause, so on a slow machine
      // it priced once more inside this test. Held here: only the presses
      // of Price count, whatever the machine's speed.
      const realSetTimeout = globalThis.setTimeout;
      let held = 0;
      globalThis.setTimeout = ((
        fn: () => void,
        ms?: number,
        ...rest: unknown[]
      ) => {
        if (ms === 300) {
          held++;
          return 0;
        }
        return realSetTimeout(fn, ms, ...rest);
      }) as unknown as typeof setTimeout;
      for (const dflt of ['Sample walk-in', null] as const) {
        let priced = 0;
        const page = await mountPage(path.join(pages, 'Till.vue'), {
          route: '/till',
          mocks: mocks(
            lang,
            {
              view: async (_tk: string, route: string) =>
                route === 'tills'
                  ? { tills: [{ ...till, customer: dflt }] }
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
                  : {
                      // The owner sells only in a session of their own
                      // (#65 P2: a cashier's is that cashier's).
                      session:
                        role === 'approver'
                          ? { ...openSession, cashierLogin: null }
                          : openSession,
                    },
              till: {
                price: async () => {
                  priced++;
                  throw customerRefusal('CUSTOMER_REQUIRED', '');
                },
              },
            },
            role
          ),
        });
        const doc = g.document;
        const originalGet = doc.getElementById;
        doc.getElementById = (() => ({
          focus() {},
        })) as unknown as Document['getElementById'];
        const unquery = queryById(doc);
        try {
          const scan = page.where('id', 'till-scan')[0];
          fire(scan, 'onInput', { target: { value: '123456' } });
          await settle();
          fire(scan, 'onKeydown', { key: 'Enter', preventDefault() {} });
          await settle();
          const customer = page.where('id', 'till-customer')[0];
          const prefilled = customer.props.modelValue ?? customer.props.value;
          // The cashier clears the prefilled default (or there is none).
          fire(customer, 'onInput', { target: { value: '' } });
          await settle();
          await page.click('till-price');
          const own = page.text('till-customer-error');
          // Product/UX S4-1: under both fields, the box's full width.
          const wide = String(
            page.byTest('till-customer-error')[0]?.props.class ?? ''
          ).includes('sm:col-span-2');
          // The server's CUSTOMER_REQUIRED: a typed name passes the page's
          // own check, and the mocked price route refuses it.
          fire(customer, 'onInput', { target: { value: 'x' } });
          await settle();
          await page.click('till-price');
          const server = page.text('till-customer-error');
          said[dflt ?? 'none'] = { prefilled, own, server, priced, wide };
        } finally {
          unquery();
          doc.getElementById = originalGet;
          page.unmount();
        }
        await settle();
      }
      g.window = before;
      globalThis.setTimeout = realSetTimeout;
      t.ok(held > 0, 'the live total’s pauses were held, not run');
      const dw = defaultWords[lang].replace('{name}', 'Sample walk-in');
      t.deepEqual(
        said,
        {
          'Sample walk-in': {
            prefilled: 'Sample walk-in',
            own: dw,
            server: dw,
            priced: 1,
            wide: true,
          },
          none: {
            prefilled: '',
            own: requiredWords[role][lang],
            server: requiredWords[role][lang],
            priced: 1,
            wide: true,
          },
        },
        `lead r132 (${role}): with a default, prefilled then cleared: "${dw}", from the page's own check (nothing sent) and from the server's CUSTOMER_REQUIRED alike; without one: the ${
          role === 'approver' ? 'owner' : 'cashier'
        }'s CUSTOMER_REQUIRED words`
      );
    });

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
        // Task ga5 (Product/UX ga5 Q5): the till's wait is its one stop.
        'error',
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

/* #73 (lead r125, Product/UX S2-1, S2-2, S3, S4): the opening against the
 * till's last close, not the cash account's balance. Synthetic only. */
const lastClose = {
  session: 'TILL-0079',
  closingTotal: '216.00',
  cashOut: '0.00',
  expected: '216.00',
};
/** The ledger says 220.00: the old page compared with it. */
const openTill = {
  ...till,
  denominations: ['20', '2'],
  cashBalance: '220.00',
  openSession: null,
  lastClose,
};
/**
 * #73 (lead r130, Product/UX S2): after a close with cash taken out.
 * TILL-0012 closed at 148.00 with 48.00 out, so it left 100.00: the words
 * say "left", never "closing count" (which was 148.00). The lead's words.
 */
const leftWords = (lang: Lang, a: (v: string) => string) =>
  ({
    en: {
      opened: `The opening count is ${a(
        '4.00'
      )} more than what TILL-0012 left (${a(
        '100.00'
      )}). It is recorded with the session.`,
      differs: `Opening count ${a('104.00')}: ${a(
        '4.00'
      )} more than TILL-0012 left (${a('100.00')}).`,
      same: `Opening count ${a('100.00')}: the same as what TILL-0012 left.`,
    },
    vi: {
      opened: `Số tiền đếm khi mở ca nhiều hơn ${a(
        '4.00'
      )} so với số tiền ca TILL-0012 để lại (${a(
        '100.00'
      )}). Chênh lệch được ghi nhận cùng ca.`,
      differs: `Số đếm khi mở ca ${a('104.00')}: nhiều hơn ${a(
        '4.00'
      )} so với số tiền ca TILL-0012 để lại (${a('100.00')}).`,
      same: `Số đếm khi mở ca ${a(
        '100.00'
      )}: bằng số tiền ca TILL-0012 để lại.`,
    },
    pl: {
      opened: `Stan przy otwarciu: o ${a(
        '4.00'
      )} więcej niż zostawiła zmiana TILL-0012 (${a(
        '100.00'
      )}). Różnica jest zapisana przy zmianie.`,
      differs: `Stan przy otwarciu ${a('104.00')}: o ${a(
        '4.00'
      )} więcej niż zostawiła zmiana TILL-0012 (${a('100.00')}).`,
      same: `Stan przy otwarciu ${a(
        '100.00'
      )}: tyle samo, ile zostawiła zmiana TILL-0012.`,
    },
  }[lang]);
/** The session's fields after TILL-0012's cash-out close. */
const afterCashOut = {
  more: {
    openingTotal: '104.00',
    openingDifference: '4.00',
    expectedFrom: 'TILL-0012',
    expectedAtOpen: '100.00',
  },
  same: {
    openingTotal: '100.00',
    openingDifference: '0.00',
    expectedFrom: 'TILL-0012',
    expectedAtOpen: '100.00',
  },
};
const openWords = (lang: Lang, a: (v: string) => string) =>
  ({
    en: {
      intro: `Count the cash in the drawer. Pacioli compares it with what the last session left: ${a(
        '216.00'
      )}, the closing count of TILL-0079.`,
      introCashOut: `Count the cash in the drawer. Pacioli compares it with what the last session left: ${a(
        '216.00'
      )}, the closing count of TILL-0079 less the ${a('100.00')} taken out.`,
      introFirst:
        "Count the cash in the drawer. This is the till's first session, so there's no earlier count to compare it with.",
      leftBy: 'Left by TILL-0079',
      more: `${a('4.00')} more`,
      less: `${a('4.00')} less`,
      none: 'None',
      opened: `The opening count is ${a(
        '4.00'
      )} more than what TILL-0079 left (${a(
        '216.00'
      )}). It is recorded with the session.`,
      sessionDiffers: `Opening count ${a('220.00')}: ${a(
        '4.00'
      )} more than TILL-0079 left (${a('216.00')}).`,
      sessionSame: `Opening count ${a(
        '216.00'
      )}: the same as what TILL-0079 left.`,
      sessionFirst: `Opening count ${a(
        '220.00'
      )}: the till's first session, so there's no earlier count to compare it with.`,
      race: "This till's last session isn't posted yet. Once its closing is approved and posted, you can open a new one.",
    },
    vi: {
      intro: `Đếm tiền mặt trong ngăn kéo. Pacioli so sánh với số tiền ca trước để lại: ${a(
        '216.00'
      )}, số đếm khi đóng ca TILL-0079.`,
      introCashOut: `Đếm tiền mặt trong ngăn kéo. Pacioli so sánh với số tiền ca trước để lại: ${a(
        '216.00'
      )}, số đếm khi đóng ca TILL-0079 trừ ${a('100.00')} đã rút ra.`,
      introFirst:
        'Đếm tiền mặt trong ngăn kéo. Đây là ca đầu tiên của quầy, nên chưa có số đếm trước đó để so sánh.',
      leftBy: 'Ca TILL-0079 để lại',
      more: `nhiều hơn ${a('4.00')}`,
      less: `ít hơn ${a('4.00')}`,
      none: 'Không có',
      opened: `Số tiền đếm khi mở ca nhiều hơn ${a(
        '4.00'
      )} so với số tiền ca TILL-0079 để lại (${a(
        '216.00'
      )}). Chênh lệch được ghi nhận cùng ca.`,
      sessionDiffers: `Số đếm khi mở ca ${a('220.00')}: nhiều hơn ${a(
        '4.00'
      )} so với số tiền ca TILL-0079 để lại (${a('216.00')}).`,
      sessionSame: `Số đếm khi mở ca ${a(
        '216.00'
      )}: bằng số tiền ca TILL-0079 để lại.`,
      sessionFirst: `Số đếm khi mở ca ${a(
        '220.00'
      )}: đây là ca đầu tiên của quầy, nên chưa có số đếm trước đó để so sánh.`,
      race: 'Ca trước của quầy này chưa được ghi sổ. Khi việc đóng ca được duyệt và ghi sổ, bạn có thể mở ca mới.',
    },
    pl: {
      intro: `Policz gotówkę w szufladzie. Pacioli porówna ją z tym, co zostawiła ostatnia zmiana: ${a(
        '216.00'
      )}, stan przy zamknięciu zmiany TILL-0079.`,
      introCashOut: `Policz gotówkę w szufladzie. Pacioli porówna ją z tym, co zostawiła ostatnia zmiana: ${a(
        '216.00'
      )}, stan przy zamknięciu zmiany TILL-0079 pomniejszony o wypłacone ${a(
        '100.00'
      )}.`,
      introFirst:
        'Policz gotówkę w szufladzie. To pierwsza zmiana tej kasy, więc nie ma wcześniejszego stanu do porównania.',
      leftBy: 'Zostawione przez zmianę TILL-0079',
      more: `${a('4.00')} więcej`,
      less: `${a('4.00')} mniej`,
      none: 'Brak',
      opened: `Stan przy otwarciu: o ${a(
        '4.00'
      )} więcej niż zostawiła zmiana TILL-0079 (${a(
        '216.00'
      )}). Różnica jest zapisana przy zmianie.`,
      sessionDiffers: `Stan przy otwarciu ${a('220.00')}: o ${a(
        '4.00'
      )} więcej niż zostawiła zmiana TILL-0079 (${a('216.00')}).`,
      sessionSame: `Stan przy otwarciu ${a(
        '216.00'
      )}: tyle samo, ile zostawiła zmiana TILL-0079.`,
      sessionFirst: `Stan przy otwarciu ${a(
        '220.00'
      )}: to pierwsza zmiana tej kasy, więc nie ma wcześniejszego stanu do porównania.`,
      race: 'Poprzednia zmiana tej kasy nie jest jeszcze zaksięgowana. Gdy jej zamknięcie zostanie zatwierdzone i zaksięgowane, możesz otworzyć nową.',
    },
  }[lang]);
const flatText = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const classOf = (n: TestNode | null | undefined) =>
  String(n?.props.class ?? '');

for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#73 ${lang}: the Open screen measures the count against the last close, not the ledger; once opened, the server's difference in words`, async (t) => {
    const g = globalThis as unknown as { window: unknown; document: Document };
    const before = g.window;
    g.window = { addEventListener() {}, removeEventListener() {} };
    const { amt } = await import('../src/lib/format');
    let opened = false;
    let sent: Record<string, unknown> | null = null;
    const page = await mountPage(path.join(pages, 'Till.vue'), {
      route: '/till',
      mocks: mocks(lang, {
        view: async (_tk: string, route: string) =>
          route === 'tills'
            ? {
                tills: [
                  opened ? { ...openTill, openSession: 'TILL-0081' } : openTill,
                ],
              }
            : { session: { ...openSession, name: 'TILL-0081' } },
        till: {
          open: async (_tk: string, body: Record<string, unknown>) => {
            sent = body;
            opened = true;
            return {
              replayed: false,
              session: {
                name: 'TILL-0081',
                cashAccount: 'Cash',
                openingTotal: '220.00',
                ledgerAtOpen: '220.00',
                openingDifference: '4.00',
                expectedAtOpen: '216.00',
                expectedFrom: 'TILL-0079',
                lastClose,
                message: '',
              },
            };
          },
        },
      }),
    });
    try {
      await settle();
      const a = (v: string) => amt(v, 'USD');
      const w = openWords(lang, a);
      const input = (i: number) =>
        allNodes(page.root).find((n) => n.props.id === `till-open-${i}`);
      const count = async (twenties: string, twos: string) => {
        fire(input(0), 'onInput', { target: { value: twenties } });
        await settle();
        fire(input(1), 'onInput', { target: { value: twos } });
        await settle();
      };
      const diffRow = () =>
        allNodes(page.one('till-open-compare') ?? page.root).filter(
          (n) => n.tag === 'div'
        )[1];
      t.deepEqual(
        [
          flatText(page.one('till-open-intro')),
          flatText(page.one('till-open-compare')).startsWith(w.leftBy),
          flatText(page.one('till-open-expected')),
          page.byTest('till-open-difference').length,
        ],
        [w.intro, true, a('216.00'), 0],
        'the intro and the first row name what TILL-0079 left: 216.00 (not the ledger’s 220.00); nothing counted yet, so no Difference row (lead r130 S3: not "216.00 less" in amber)'
      );
      await count('10', '8');
      t.deepEqual(
        [
          flatText(page.one('till-open-difference')),
          classOf(diffRow()).includes('text-status-warn-fg'),
        ],
        [w.none, false],
        'counted 216.00, exactly what the last session left: "None", not amber (the ledger’s 220.00 is not a difference)'
      );
      await count('11', '0');
      t.deepEqual(
        [
          flatText(page.one('till-open-difference')),
          classOf(diffRow()).includes('text-status-warn-fg'),
        ],
        [w.more, true],
        'counted 220.00: "4.00 more", amber'
      );
      await count('10', '6');
      t.equal(
        flatText(page.one('till-open-difference')),
        w.less,
        'counted 212.00: "4.00 less"'
      );
      await count('11', '0');
      fire(page.one('till-open') ?? undefined, 'onSubmit', {
        preventDefault() {},
      });
      for (
        let i = 0;
        i < 20 && !page.byTest('till-opened-difference').length;
        i++
      )
        await settle(2);
      t.deepEqual(
        [
          sent !== null &&
            JSON.stringify((sent as Record<string, unknown>).openingCount),
          flatText(page.one('till-opened-difference')),
          page.one('till-opened-difference')?.props['data-tone'] ??
            page.one('till-opened-difference')?.props.tone,
        ],
        [
          JSON.stringify([
            { denomination: '20', count: 11 },
            { denomination: '2', count: 0 },
          ]),
          w.opened,
          'warn',
        ],
        'opened with the count; then the server’s openingDifference against TILL-0079 (216.00), in words'
      );
    } finally {
      page.unmount();
      g.window = before;
    }
  });

  test(`#73 ${lang}: a till's first session has nothing to compare with; a close with cash taken out says so`, async (t) => {
    const g = globalThis as unknown as { window: unknown; document: Document };
    const before = g.window;
    g.window = { addEventListener() {}, removeEventListener() {} };
    const { amt } = await import('../src/lib/format');
    const w = openWords(lang, (v) => amt(v, 'USD'));
    const mountWith = (lc: typeof lastClose | null) =>
      mountPage(path.join(pages, 'Till.vue'), {
        route: '/till',
        mocks: mocks(lang, {
          view: async () => ({ tills: [{ ...openTill, lastClose: lc }] }),
        }),
      });
    const first = await mountWith(null);
    try {
      await settle();
      t.deepEqual(
        [
          flatText(first.one('till-open-intro')),
          first.byTest('till-open-compare').length,
          first.byTest('till-open-difference').length,
        ],
        [w.introFirst, 0, 0],
        'the first session: said so, no comparison rows'
      );
    } finally {
      first.unmount();
    }
    const out = await mountWith({
      session: 'TILL-0079',
      closingTotal: '316.00',
      cashOut: '100.00',
      expected: '216.00',
    });
    try {
      await settle();
      t.deepEqual(
        [
          flatText(out.one('till-open-intro')),
          flatText(out.one('till-open-expected')),
        ],
        [w.introCashOut, amt('216.00', 'USD')],
        'closed at 316.00 with 100.00 taken out: compared with 216.00, and the intro says why'
      );
    } finally {
      out.unmount();
      g.window = before;
    }
  });

  test(`#73 ${lang}: the session page says the opening against the last close; the race says the last session isn't posted`, async (t) => {
    const { amt } = await import('../src/lib/format');
    const { translate } = await import('../src/lib/i18n');
    const w = openWords(lang, (v) => amt(v, 'USD'));
    const sessionWith = async (extra: Record<string, unknown>) => {
      const page = await mountPage(path.join(pages, 'TillSession.vue'), {
        props: { name: 'TILL-0081' },
        route: '/till/sessions/TILL-0081',
        mocks: mocks(lang, {
          view: async () => ({
            session: {
              ...openSession,
              name: 'TILL-0081',
              openingCount: [],
              openingTotal: '220.00',
              ledgerAtOpen: '220.00',
              openingDifference: '4.00',
              expectedFrom: 'TILL-0079',
              expectedAtOpen: '216.00',
              batch: null,
              expected: null,
              section: null,
              tie: null,
              ...extra,
            },
          }),
        }),
      });
      await waitFor(() => page.byTest('till-session-line').length > 0);
      const line = page.one('till-session-opening');
      const out = [
        flatText(line),
        line ? line.props['data-differs'] : null,
        classOf(line).includes('text-status-warn-fg'),
      ];
      page.unmount();
      return out;
    };
    t.deepEqual(
      [
        await sessionWith({}),
        await sessionWith({
          openingTotal: '216.00',
          openingDifference: '0.00',
        }),
        await sessionWith({
          openingDifference: null,
          expectedFrom: null,
          expectedAtOpen: null,
        }),
        await sessionWith({
          openingDifference: undefined,
          expectedFrom: undefined,
          expectedAtOpen: undefined,
        }),
      ],
      [
        [w.sessionDiffers, true, true],
        [w.sessionSame, false, false],
        [w.sessionFirst, false, false],
        ['', null, false],
      ],
      'opened 4.00 over TILL-0079’s close: said, amber; at it: said plainly; a first session: said so (r127), not "the same"; a view without the fields: no line'
    );
    const lw = leftWords(lang, (v) => amt(v, 'USD'));
    t.deepEqual(
      [
        await sessionWith(afterCashOut.more),
        await sessionWith(afterCashOut.same),
        translate(lang, 'till.open.differsMore', {
          amount: amt('4.00', 'USD'),
          expected: amt('100.00', 'USD'),
          session: 'TILL-0012',
        }),
      ],
      [[lw.differs, true, true], [lw.same, false, false], lw.opened],
      'lead r130: after TILL-0012 closed at 148.00 with 48.00 out, it left 100.00: "4.00 more than TILL-0012 left (100.00)", "the same as what TILL-0012 left", and after opening "…more than what TILL-0012 left (100.00)", never its "closing count"'
    );
    t.equal(
      translate(lang, 'till.wait.sessionOpen'),
      w.race,
      'S4: the race says the last session isn’t posted yet'
    );
  });

  test(`#73 ${lang} (lead r127): the batch page's till section says the opening against the last close, from agent r155's fields`, async (t) => {
    const { amt } = await import('../src/lib/format');
    const w = openWords(lang, (v) => amt(v, 'USD'));
    const section = {
      session: 'TILL-0081',
      till: 'Sample till',
      cashier: 'Sample cashier',
      openedAt: '2026-11-30T01:00:00Z',
      closedAt: '2026-11-30T11:00:00Z',
      currency: 'USD',
      sales: { count: 0, total: '0.00' },
      returns: { count: 0, total: '0.00' },
      discounts: '0.00',
      taxes: '0.00',
      loyaltyRedeemed: { points: '0', amount: '0.00' },
      byMethod: [],
      openingCount: [{ denomination: '20', count: 11 }],
      openingTotal: '220.00',
      expectedCash: '220.00',
      closingCount: [{ denomination: '20', count: 11 }],
      closingTotal: '220.00',
      difference: '0.00',
      overShort: null,
      cashOut: null,
      expectedFrom: 'TILL-0079',
      expectedAtOpen: '216.00',
      openingDifference: '4.00',
    };
    const card = async (extra: Record<string, unknown>, opening = true) => {
      const page = await mountPage(
        path.resolve(__dirname, '../src/components/till/TillSectionCard.vue'),
        {
          props: {
            section: { ...section, ...extra },
            source: 'stored',
            opening,
          },
          route: '/',
          mocks: mocks(lang, {}),
        }
      );
      const line = page.one('till-section-opening');
      const out = [
        flatText(line),
        line ? line.props['data-tone'] : null,
        classOf(line).includes('text-status-warn-fg'),
      ];
      page.unmount();
      return out;
    };
    t.deepEqual(
      [
        await card({}),
        await card({ openingTotal: '216.00', openingDifference: '0.00' }),
        await card({
          openingDifference: null,
          expectedFrom: null,
          expectedAtOpen: null,
        }),
        await card({
          openingDifference: undefined,
          expectedFrom: undefined,
          expectedAtOpen: undefined,
        }),
        await card({}, false),
      ],
      [
        [w.sessionDiffers, 'differs', true],
        [w.sessionSame, 'same', false],
        [w.sessionFirst, 'first', false],
        ['', null, false],
        ['', null, false],
      ],
      'TILL-0081 opened at 220.00, 4.00 over what TILL-0079 left (216.00): said, amber; at it: the same; a first session: "first session", not "no difference"; a batch from before r155: no line; the session page’s card (no opening prop): no line'
    );
    const lw = leftWords(lang, (v) => amt(v, 'USD'));
    t.deepEqual(
      [
        await card({ ...afterCashOut.more, cashOut: null }),
        await card({ ...afterCashOut.same, cashOut: null }),
      ],
      [
        [lw.differs, 'differs', true],
        [lw.same, 'same', false],
      ],
      'lead r130: the batch section after TILL-0012’s cash-out close: "4.00 more than TILL-0012 left (100.00)"; "the same as what TILL-0012 left"'
    );
  });
}

const TOOLS = /set_till_settings|create_party|update_party_account/;
for (const lang of ['en', 'vi', 'pl'] as const) {
  test(`#80 (lead r161) ${lang}: the customer refusals in words for who asks`, async (t) => {
    mocks(lang, {}, 'cashier');
    const { customerRefusalText } =
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('../src/lib/till') as typeof import('../src/lib/till');
    const { tillRefusalText } =
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('../src/lib/useTillSend') as typeof import('../src/lib/useTillSend');
    const codes = [
      'CUSTOMER_REQUIRED',
      'CUSTOMER_UNKNOWN',
      'CUSTOMER_NO_RECEIVABLE',
    ] as const;
    const said = (role: 'cashier' | 'approver', tillDefault: boolean) =>
      codes.map((c) =>
        customerRefusalText(
          customerRefusal(c, 'Sample both party', tillDefault),
          role
        )
      );
    const cashier = said('cashier', false);
    const owner = said('approver', false);
    t.deepEqual(
      [cashier[1], cashier[2]],
      [
        unknownWords[lang].replace('{name}', 'Sample both party'),
        noReceivableWords[lang].replace('{name}', 'Sample both party'),
      ],
      'a cashier: the name, and ask the owner'
    );
    t.deepEqual(
      [...cashier, ...owner].filter((w) => !w || w.includes('{')),
      [],
      'every one in words, its placeholders filled'
    );
    t.deepEqual(
      cashier.map((w) => TOOLS.test(w!)),
      [false, false, false],
      'a cashier is never given a tool name'
    );
    t.deepEqual(
      owner.map((w) => w!.match(TOOLS)?.[0]),
      ['set_till_settings', 'create_party', 'update_party_account'],
      'the owner is given the tool that sets each'
    );
    t.deepEqual(
      [owner[1], owner[2]].map((w) => w!.includes('Sample both party')),
      [true, true],
      'the owner’s words name the customer too'
    );
    const defaults = [...said('cashier', true), ...said('approver', true)];
    t.deepEqual(
      defaults.map(
        (w, i) =>
          w!.startsWith([...cashier, ...owner][i]!) &&
          w !== [...cashier, ...owner][i]
      ),
      [true, true, true, true, true, true],
      'the till’s own default customer: the same words, then said so'
    );
    t.notOk(
      TOOLS.test(said('cashier', true).join(' ')),
      'a cashier is told of the default without a tool name'
    );
    t.ok(
      said('approver', true).every((w) => w!.includes('set_till_settings')),
      'the owner is told set_till_settings sets another default'
    );
    t.deepEqual(
      [
        customerRefusalText(
          customerRefusal('CUSTOMER_UNKNOWN', 'X', false, 'item'),
          'cashier'
        ),
        customerRefusalText(new ApiError(409, 'SESSION_OPEN', 'x'), 'cashier'),
        customerRefusalText(new Error('x'), 'cashier'),
      ],
      [null, null, null],
      'another field, another code or another error: not a customer refusal'
    );
    t.equal(
      tillRefusalText(customerRefusal('CUSTOMER_UNKNOWN', 'Sample both party')),
      cashier[1],
      'elsewhere on the page (a sale): the same words (ui r141: without the code)'
    );
    // Lead r132: CUSTOMER_REQUIRED at a till with a default names it, for
    // both roles; without one (null or blank), the role's own words; other
    // codes are unchanged by a default.
    const dw = defaultWords[lang].replace('{name}', 'Sample walk-in');
    const req = customerRefusal('CUSTOMER_REQUIRED', '');
    t.deepEqual(
      [
        customerRefusalText(req, 'cashier', 'Sample walk-in'),
        customerRefusalText(req, 'approver', 'Sample walk-in'),
        customerRefusalText(req, 'cashier', null),
        customerRefusalText(req, 'approver', '  '),
        customerRefusalText(
          customerRefusal('CUSTOMER_UNKNOWN', 'Sample both party'),
          'cashier',
          'Sample walk-in'
        ),
        tillRefusalText(req, 'Sample walk-in'),
      ],
      [
        dw,
        dw,
        requiredWords.cashier[lang],
        requiredWords.approver[lang],
        cashier[1],
        dw,
      ],
      `lead r132: CUSTOMER_REQUIRED at a till with a default: "${dw}" for both roles; without one, each role's words; CUSTOMER_UNKNOWN unchanged; on a sale, the same words (ui r141: no code)`
    );
    mocks(lang, {}, 'approver');
    t.equal(
      tillRefusalText(customerRefusal('CUSTOMER_UNKNOWN', 'Sample both party')),
      owner[1],
      'and for the owner signed in, the owner’s'
    );
    t.end();
  });

  test(`finding AN (v0.4.59) ${lang}: the cash-out entered on its own links to its page, for all but a cashier`, async (t) => {
    const { amt } = await import('../src/lib/format');
    const { translate } = await import('../src/lib/i18n');
    const out: unknown[] = [];
    for (const role of ['approver', 'cashier']) {
      const page = await mountPage(path.join(pages, 'TillSession.vue'), {
        props: { name: 'TILL-0082' },
        route: '/till/sessions/TILL-0082',
        mocks: mocks(
          lang,
          {
            view: async () => ({
              session: {
                ...openSession,
                name: 'TILL-0082',
                openingCount: [],
                openingTotal: '220.00',
                ledgerAtOpen: '220.00',
                openingDifference: null,
                expectedFrom: null,
                expectedAtOpen: null,
                batch: null,
                expected: null,
                section: null,
                tie: null,
                cashOutLeft: {
                  account: '1121 Bank',
                  amount: '25.00',
                  entry: 'JV-1018',
                  state: 'draft',
                  noEntry: false,
                },
              },
            }),
          },
          role
        ),
      });
      try {
        await waitFor(() => page.byTest('till-cash-out-left').length > 0);
        const link = page.byTest('till-cash-out-entry')[0];
        out.push([
          flatText(page.one('till-cash-out-left')),
          link ? String(link.props.href ?? '') : null,
        ]);
      } finally {
        page.unmount();
      }
    }
    const words = translate(lang, 'till.session.cashOutLeft', {
      amount: amt('25.00', 'USD'),
      account: '1121 Bank',
      entry: 'JV-1018',
      state: translate(lang, 'till.session.cashOutState.draft'),
    });
    t.deepEqual(
      out,
      [
        [words, '/doc/JournalEntry/JV-1018'],
        [words, null],
      ],
      'the same words for both; the owner gets a link to JV-1018, the cashier its number'
    );
    t.end();
  });
}

test('401: the till says whether Pacioli answered', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const words = LANGUAGES.find((l) => l.code === lang)!.messages as Record<
      string,
      string
    >;
    for (const why of ['noAnswer', 'inUse', 'failed'] as const) {
      const page = await mountPage(
        path.resolve(pages, '../components/till/NotRecorded.vue'),
        {
          route: '/till',
          props: {
            ...{ open: true, what: 'sale', trying: false },
            ...{ why, detail: 'X: the code', requestKey: 'k-1' },
          },
          mocks: mocks(lang, {}),
        }
      );
      await settle();
      const text = textOf(page.byTest('till-not-recorded')[0]);
      const of = (part: string) =>
        words[`till.notRecorded.${why}.${part}`].split('{what}').pop()!;
      for (const part of ['title', 'body', 'paper'])
        t.ok(text.includes(of(part)), `${lang} ${why} ${part}`);
      t.equal(text.includes('X: the code'), why !== 'inUse', 'its own words');
      page.unmount();
    }
  }
});

test('#80 cleanup: restore the shared session for the next spec', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator) delete (globalThis as { navigator?: unknown }).navigator;
  t.end();
});
