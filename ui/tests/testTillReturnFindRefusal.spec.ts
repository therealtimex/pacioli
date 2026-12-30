/**
 * Product/UX S3-1 on issue 192, for every return refusal at the till (sweep
 * 12-18; the verifier's probe, tz1ProbeSweep): after Find, the refusal is
 * scrolled to and focused. That is the lookup's own message (no such sale),
 * or the box shown in place of the form: a sale paid with points, one not
 * posted yet, one of this session, one with a points return in another
 * session. A sale that can be returned gets the form, and no focus is taken.
 *
 * getElementById answers only for an element on the page, so asking before
 * the box is rendered finds nothing. ReturnForm alone, its view mocked;
 * synthetic data.
 */
import path from 'path';
import test from 'tape';
import type { ReturnSource } from '../src/lib/till';
import { allNodes, mountPage, settle } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const form = path.resolve(__dirname, '../src/components/till/ReturnForm.vue');
const SOURCE: ReturnSource = {
  invoice: 'SINV-1002',
  customer: 'Sample member',
  sameSession: false,
  posted: true,
  lines: [
    {
      line: 1,
      item: 'Cup',
      itemName: 'Cup',
      unit: null,
      sold: 2,
      returnable: 2,
      rate: '100.00',
    },
  ],
};
const found = (extra: Partial<ReturnSource>) => () =>
  Promise.resolve({ source: { ...SOURCE, ...extra } });

const CASES: [string, () => Promise<unknown>, string, string | null][] = [
  [
    "can't be found",
    () => Promise.reject(new Error('No such sale')),
    'till-return-lookup-error',
    'till-return-lookup-error',
  ],
  [
    'paid with points',
    found({ redeemedPoints: true }),
    'till-return-points',
    'till-return-refused',
  ],
  [
    'not posted yet',
    found({ posted: false }),
    'till-return-unposted',
    'till-return-refused',
  ],
  [
    'of this session',
    found({ sameSession: true }),
    'till-return-same',
    'till-return-refused',
  ],
  [
    'with a points return in another session',
    found({
      pointsReturnInOtherSession: {
        invoice: 'SINV-1003',
        session: 'TILL-0001',
      },
    }),
    'till-return-points-in-other-session',
    'till-return-refused',
  ],
  ['that can be returned', found({}), 'till-return-send', null],
];

for (const [label, view, shown, refusal] of CASES)
  test(`Find, a sale ${label}: ${
    refusal ? 'its refusal scrolled to and focused' : 'the form, no focus taken'
  }`, async (t) => {
    const page = await mountPage(form, {
      props: {
        session: 'TILL-0002',
        currency: 'USD',
        methods: [],
        sending: false,
      },
      mocks: {
        'lib/useApi': {
          api: { view },
          token: () => 'synthetic',
          handleError: (e: Error) => e.message,
        },
      },
    });
    const doc = (globalThis as Any).document;
    const old = doc.getElementById;
    const seen: string[] = [];
    doc.getElementById = (id: string) =>
      page.where('id', id).length
        ? {
            focus: () => seen.push(`focus ${id}`),
            scrollIntoView: () => seen.push(`scroll ${id}`),
          }
        : null;
    try {
      const input = page.where('id', 'till-return-invoice')[0];
      for (const h of [
        input?.props['onUpdate:modelValue'],
        input?.props.onInput,
      ])
        if (typeof h === 'function')
          (h as (v: unknown) => unknown)({ target: { value: 'SINV-1002' } });
      await settle(2);
      const lookup = allNodes(page.byTest('till-return')[0]).find(
        (n) => n.tag === 'form'
      );
      (lookup!.props.onSubmit as (e: unknown) => unknown)({
        preventDefault() {
          return undefined;
        },
      });
      await settle(4);
      t.equal(page.byTest(shown).length, 1, `${shown} shown`);
      t.deepEqual(
        seen,
        refusal ? [`scroll ${refusal}`, `focus ${refusal}`] : [],
        refusal ? 'scrolled to, then focused' : 'nothing scrolled or focused'
      );
      if (refusal)
        t.equal(
          page.where('id', refusal)[0]?.props.tabindex,
          '-1',
          'and it can take the focus'
        );
    } finally {
      doc.getElementById = old;
      page.unmount?.();
    }
  });
