/**
 * Issue 168, task cur2 (cur1 follow-up 2): the setup page says a refused
 * withdrawn currency in its own words, in the page's language, naming what
 * replaced it, instead of the server's English line with "currency: " in
 * front. Other field refusals keep the server's words, without the field.
 *
 * Synthetic names and tokens only (shared rule 9).
 */
import path from 'path';
import test from 'tape';
import { h, nextTick, watch } from 'vue';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import * as realSession from '../src/lib/session';
import { setupFieldRefusal, withdrawnSince } from '../src/lib/setup';
import { withdrawnCurrencyWords } from '../src/lib/withdrawnCurrency';
import type { SetupCountry } from '../src/lib/setup';
import { allNodes, mountSfc, textOf } from './sfc';

const root = path.resolve(__dirname, '..', '..');
const BGN = {
  code: 'BGN',
  country: 'Bulgaria',
  replacedBy: 'EUR',
  since: '2026-01',
  euro: true,
};
const MRO = {
  code: 'MRO',
  country: 'Mauritania',
  replacedBy: 'MRU',
  since: '2017-12',
  euro: false,
};
const ZWD = {
  code: 'ZWD',
  country: 'Zimbabwe',
  replacedBy: 'ZWG',
  since: '2008-08',
  euro: false,
};
const BGN_SAYS =
  'currency: "BGN" is no longer in use: Bulgaria has used the euro (EUR) since January 2026. Choose EUR.';
const tr =
  (lang: string) =>
  (key: string, params?: Record<string, string>): string =>
    translate(lang as never, key, params ?? {});

test('issue 168: the month a code was withdrawn, in each language', (t) => {
  t.deepEqual(
    ['en', 'vi', 'pl'].map((l) => withdrawnSince('2017-12', l)),
    ['December 2017', 'tháng 12/2017', '12.2017']
  );
  t.equal(withdrawnSince('2008-08', 'en'), 'August 2008', 'no zone shift');
  t.end();
});

test('issue 168: a withdrawn currency in the page’s words, en, vi and pl', (t) => {
  const say = (lang: string, w: unknown) =>
    setupFieldRefusal(
      'currency',
      BGN_SAYS,
      { field: 'currency', withdrawn: w },
      lang,
      tr(lang)
    );
  t.deepEqual(
    ['en', 'vi', 'pl'].map((l) => say(l, BGN)),
    [
      'BGN is no longer in use: Bulgaria has used the euro (EUR) since 1 January 2026. Choose EUR.',
      'BGN không còn được dùng: Bulgaria dùng đồng euro (EUR) từ ngày 1/1/2026. Hãy chọn EUR.',
      'Waluta BGN nie jest już w użyciu: Bulgaria używa euro (EUR) od 1 stycznia 2026 r. Wybierz EUR.',
    ],
    'BGN: the euro, since 1 January 2026'
  );
  t.deepEqual(
    ['en', 'vi', 'pl'].map((l) => say(l, MRO)),
    [
      'MRO was withdrawn in December 2017, and Mauritania now uses MRU. Choose MRU.',
      'MRO đã bị thu hồi từ tháng 12/2017, và Mauritania hiện dùng MRU. Hãy chọn MRU.',
      'Walutę MRO wycofano z obiegu (12.2017), a Mauritania używa teraz MRU. Wybierz MRU.',
    ],
    'MRO: replaced by MRU'
  );
  t.equal(
    say('en', ZWD),
    'ZWD was withdrawn in August 2008, and Zimbabwe now uses ZWG. Choose ZWG.',
    'ZWD: true though ZWG came years later'
  );
  t.end();
});

test('sweep 12-19 (cur2 FU 5): with its code, the country in the page’s language; without, as sent', (t) => {
  const bg = { ...BGN, countryCode: 'bg' };
  const mr = { ...MRO, countryCode: 'mr' };
  const refusal = (w: unknown, lang: string) =>
    setupFieldRefusal('currency', 'x', { withdrawn: w }, lang, tr(lang));
  t.ok(refusal(bg, 'pl').includes('Bułgaria'), refusal(bg, 'pl'));
  t.ok(refusal(mr, 'pl').includes('Mauretania'), refusal(mr, 'pl'));
  t.ok(refusal(bg, 'en').includes('Bulgaria'), 'English keeps the name');
  t.ok(refusal(BGN, 'pl').includes('Bulgaria'), 'no code: as sent');
  const note = withdrawnCurrencyWords(mr as never, 'pl', tr('pl'));
  t.ok(note.includes('Mauretania') && !note.includes('Mauritania'), note);
  t.end();
});

test('sweep 12-19 (cur2 FU 2): an unknown code and a missing one in the page’s words', (t) => {
  const say = (lang: string, details: unknown) =>
    setupFieldRefusal(
      'currency',
      'currency: server words',
      details,
      lang,
      tr(lang)
    );
  t.deepEqual(
    ['en', 'vi', 'pl'].map((l) => say(l, { unknown: { code: 'XYZ' } })),
    [
      'XYZ isn’t a currency this setup knows. Give the three-letter code of one of the countries offered, such as VND or USD.',
      'XYZ không phải là loại tiền mà phần thiết lập biết. Hãy nhập mã ba chữ cái của một quốc gia trong danh sách, ví dụ VND hoặc USD.',
      'XYZ to waluta, której ta konfiguracja nie zna. Podaj trzyliterowy kod jednego z oferowanych krajów, np. VND lub USD.',
    ]
  );
  t.deepEqual(
    ['en', 'vi', 'pl'].map((l) =>
      say(l, { required: { country: 'Antarctica' } })
    ),
    [
      'Antarctica has no currency of its own. Give a three-letter code.',
      'Antarctica không có đồng tiền riêng. Hãy nhập mã ba chữ cái.',
      'Antarctica nie ma własnej waluty. Podaj trzyliterowy kod.',
    ]
  );
  t.end();
});

test('issue 168: any other field refusal keeps the server’s words, without the field', (t) => {
  const en = tr('en');
  t.equal(
    setupFieldRefusal(
      'currency',
      'currency: is required: Antarctica has no currency of its own. Give a three-letter code.',
      { field: 'currency' },
      'en',
      en
    ),
    'is required: Antarctica has no currency of its own. Give a three-letter code.'
  );
  t.equal(
    setupFieldRefusal(
      'timeZone',
      'timeZone: "Mars/Base" is not an IANA time zone',
      { field: 'timeZone' },
      'vi',
      tr('vi')
    ),
    '"Mars/Base" is not an IANA time zone'
  );
  t.equal(
    setupFieldRefusal(
      'currency',
      BGN_SAYS,
      { field: 'currency', withdrawn: { ...BGN, since: 'soon' } },
      'en',
      en
    ),
    BGN_SAYS.slice('currency: '.length),
    'a withdrawn note the page can’t read: the server’s words'
  );
  t.equal(
    setupFieldRefusal(
      'chartOfAccounts',
      BGN_SAYS,
      { field: 'chartOfAccounts', withdrawn: BGN },
      'en',
      en
    ),
    BGN_SAYS,
    'the note is read for the currency field only'
  );
  t.end();
});

test('issue 168: the setup page shows a refused BGN at the currency field, in the page’s language', async (t) => {
  const file = path.join(root, 'ui', 'src', 'pages', 'SetupCompany.vue');
  const bg: SetupCountry = {
    name: 'Bulgaria',
    code: 'bg',
    currency: 'EUR',
    fiscalYearStart: '01-01',
    dateFormat: 'yyyy-MM-dd',
    charts: [],
    defaultChart: null,
    timeZone: 'Europe/Sofia',
    timeZones: ['Europe/Sofia'],
  };
  const focused: string[] = [];
  const DialogStub = {
    default: {
      props: ['open', 'dismissal'],
      setup(
        p: { open: boolean },
        {
          slots,
          attrs,
        }: {
          slots: Record<string, (() => unknown) | undefined>;
          attrs: Record<string, unknown>;
        }
      ) {
        // As Dialog.vue does: on close, focus goes back to the opener
        // (Create) one tick later. The refused field must come after it.
        watch(
          () => p.open,
          async (open) => {
            if (open) return;
            await nextTick();
            focused.push('the opener (Create)');
          }
        );
        return () =>
          p.open
            ? h('div', { 'data-test': attrs['data-test'] }, [
                slots.title?.(),
                slots.description?.(),
                slots.default?.(),
                slots.footer?.(),
              ] as never)
            : null;
      },
    },
  };
  const g = globalThis as Record<string, unknown>;
  const before = {
    document: g.document,
    setInterval: g.setInterval,
    clearInterval: g.clearInterval,
  };
  Object.assign(g, {
    // Product/UX cur2 S3-1: what the page focuses after a refusal.
    document: {
      querySelector: (sel: string) => ({
        focus: () => focused.push(sel),
      }),
    },
    setInterval: () => 1,
    clearInterval: () => undefined,
  });
  const flush = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  };
  type Mounted = ReturnType<typeof mountSfc>;
  const type = (v: Mounted, id: string, value: string) =>
    (v.byTest(id)!.props.onInput as (e: unknown) => void)({
      target: { value },
    });
  const submit = (v: Mounted) =>
    (
      allNodes(v.root).find((n) => n.tag === 'form')!.props.onSubmit as (
        e: unknown
      ) => void
    )({ preventDefault() {} });
  const currencyError = (v: Mounted) =>
    allNodes(v.root)
      .filter(
        (n) =>
          n.props['data-test'] === 'field-error' &&
          n.props['data-field'] === 'currency'
      )
      .map((n) => textOf(n).replace(/\s+/g, ' ').trim());
  const refusedFields = (v: Mounted) =>
    allNodes(v.root)
      .filter((n) => n.props['data-test'] === 'field-error')
      .map((n) => String(n.props['data-field']))
      .sort();
  const wasLang = realSession.session.lang;
  const seen: Record<string, string[]> = {};
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      realSession.session.lang = lang;
      const sent: Record<string, unknown>[] = [];
      const v = mountSfc(
        file,
        {},
        {
          'vue-router': {
            useRouter: () => ({ replace: async () => undefined }),
          },
          '../lib/useApi': {
            api: {
              setupStatus: async () => ({
                setupNeeded: true,
                mode: 'page',
                claim: { required: false, done: false },
                countries: [bg],
              }),
              createCompany: async (
                _tk: string,
                body: Record<string, unknown>
              ) => {
                sent.push(body);
                throw new ApiError(400, 'invalid_setup', BGN_SAYS, {
                  field: 'currency',
                  withdrawn: BGN,
                });
              },
            },
          },
          '../lib/session': {
            session: { token: '', name: '', lang },
            signIn: () => undefined,
            t: realSession.t,
          },
          '../lib/setupGate': { setupFinished: () => undefined },
          '../components/ui/Dialog.vue': DialogStub,
          // Its line on old figures brings the router, and so every page.
          '../components/ui/PageHeader.vue': { default: () => null },
        }
      );
      await flush();
      type(v, 'setup-company-name', 'Sample Lev OOD');
      type(v, 'setup-person', 'Sample Owner');
      type(v, 'setup-token', 'cur2-synthetic-token-'.padEnd(48, 'x'));
      // The page pre-fills EUR: the owner types the old code over it.
      type(v, 'setup-currency', 'BGN');
      await flush();
      submit(v);
      await flush();
      v.click('setup-send');
      await flush();
      seen[lang] = [String(sent[0]?.currency), ...currencyError(v)];
      if (lang === 'en') {
        // S3-1: the refused field has focus last, after the dialog has
        // given it back to Create.
        seen.focus = focused.slice(-1);
        // S4-1: changing the code clears the refusal.
        type(v, 'setup-currency', 'EUR');
        await flush();
        seen.afterEur = currencyError(v);
        // Follow-up 6 (verifier p1-v2 V7): the page's own checks refuse
        // two fields; changing the currency takes away its refusal only.
        type(v, 'setup-company-name', '');
        type(v, 'setup-currency', 'BG');
        await flush();
        submit(v);
        await flush();
        seen.twoRefused = refusedFields(v);
        type(v, 'setup-currency', 'EUR');
        await flush();
        seen.afterChange = refusedFields(v);
      }
      v.unmount();
    }
  } finally {
    Object.assign(g, before);
    realSession.session.lang = wasLang;
  }
  t.deepEqual(
    seen,
    {
      en: [
        'BGN',
        'BGN is no longer in use: Bulgaria has used the euro (EUR) since 1 January 2026. Choose EUR.',
      ],
      vi: [
        'BGN',
        'BGN không còn được dùng: Bulgaria dùng đồng euro (EUR) từ ngày 1/1/2026. Hãy chọn EUR.',
      ],
      pl: [
        'BGN',
        'Waluta BGN nie jest już w użyciu: Bulgaria używa euro (EUR) od 1 stycznia 2026 r. Wybierz EUR.',
      ],
      focus: ['[aria-invalid="true"]'],
      afterEur: [],
      twoRefused: ['companyName', 'currency'],
      afterChange: ['companyName'],
    },
    'BGN typed, sent and refused: the page’s own words at the currency field, not "The server refused a field."'
  );
  t.end();
});
