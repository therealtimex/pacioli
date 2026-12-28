/**
 * Issue 358: what Month end says about an amount that stays on goods received,
 * not yet invoiced, after goods went back. Rendered on the server; the figures
 * are the gallery's, made up.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { OPEN_AFTER_RETURNS } from '../gallery/sample/openAfterReturns';
import {
  RAISED_AND_ENTERED,
  RAISED_BY_RETURN,
} from '../gallery/sample/raisedByReturn';
import { setLang } from '../src/lib/session';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { forgetCompiled, loadSfc } from './sfc';

const Notice = loadSfc(
  path.resolve(__dirname, '../src/components/OpenAfterReturnsNotice.vue')
) as DefineComponent;

async function said(after?: 'returns' | 'bills') {
  const links: string[] = [];
  const app = createSSRApp({
    render: () =>
      h(Notice, {
        list: OPEN_AFTER_RETURNS,
        currency: 'VND',
        ...(after ? { after } : {}),
      }),
  });
  app.component('RouterLink', {
    props: ['to'],
    setup(props: Record<string, unknown>, { slots }) {
      links.push((props.to as { params: { name: string } }).params.name);
      return () => h('a', slots.default?.());
    },
  });
  const html = await renderToString(app);
  const text = html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ');
  return { html, text, links };
}

test('358: each receipt with its amount and which way, the step once', async (t) => {
  const { html, text, links } = await said();
  t.deepEqual(links, ['PREC-1004', 'PREC-1009']);
  const [shown, folded] = html.split('<details');
  const lines = (part: string) => (part.match(/<li/g) ?? []).length;
  t.deepEqual([lines(shown), lines(folded)], [2, 2], 'a line each');
  t.notOk(/<details[^>]*\sopen/.test(html), 'the details are folded');
  t.ok(
    /too little by \D*20,000\D.*too much by \D*33,333\D.*cancel it and draft it again.*If not, ask your accountant.*don.t cancel anything.*Details for your accountant.*PREC-1004: debit 632\D.*20,000\D.*PREC-1009: debit 3389\D.*credit 632\D.*33,333\D/.test(
      text
    ),
    text
  );
  t.notOk(/debit \d|remark/i.test(shown), 'no entry before them');
  t.equal((html.match(/open-after-returns-step/g) ?? []).length, 1);
  t.notOk(/VAT|discount/i.test(text), 'neither has a part in it');
  for (const lang of ['vi', 'pl', 'en'] as const) {
    setLang(lang);
    const other = (await said()).text;
    t.notOk(other.includes('close.openAfter') || /[{}]/.test(other), other);
  }
});

test('355: the same for bills, with its own words', async (t) => {
  const { html, text } = await said('bills');
  t.ok(/data-test="open-after-bills"/.test(html), 'its own mark');
  t.ok(
    /bills left VAT.*cancel them all, with their debit notes, and enter again what still holds, first any whose price.*won.t clear by itself.*Ask your accountant/.test(
      text
    ),
    text
  );
  t.notOk(/some went back/.test(text), 'nothing about goods sent back');
  t.notOk(/draft it again/.test(text), 'nor about a goods return');
  for (const lang of ['vi', 'pl', 'en'] as const) {
    setLang(lang);
    const other = (await said('bills')).text;
    t.notOk(other.includes('close.openAfter') || /[{}]/.test(other), other);
  }
  t.ok(
    readFirst({
      openAfterBills: OPEN_AFTER_RETURNS,
    } as unknown as PeriodCloseCheck),
    'no all clear with it'
  );
});

test('369: goods returns the wrong way round, and both ways out', async (t) => {
  const Raised = loadSfc(
    path.resolve(__dirname, '../src/components/RaisedByReturnNotice.vue')
  ) as DefineComponent;
  const [x] = RAISED_BY_RETURN.receipts;
  const text = async (receipts = [x]) => {
    const links: string[] = [];
    const list = { count: receipts.length, receipts };
    const app = createSSRApp({
      render: () => h(Raised, { list, currency: 'VND' }),
    });
    app.component('RouterLink', {
      props: ['to'],
      setup(props: Record<string, unknown>, { slots }) {
        links.push((props.to as { params: { name: string } }).params.name);
        return () => h('a', slots.default?.());
      },
    });
    const html = await renderToString(app);
    const said = html
      .replace(/<!--.*?-->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\u2060/g, '')
      .replace(/\s+/g, ' ');
    return { said, links };
  };
  const { said, links } = await text();
  t.deepEqual(links, ['PREC-1002', 'PREC-1001']);
  t.ok(
    /32,000\D.*less on the stock account.*cancel the goods returns above.*Details for your accountant.*debit 1561\D.*32,000\D.*credit 3389\D.*16,000\D.*credit 632\D.*16,000\D/.test(
      said
    ),
    said
  );
  t.notOk(
    /cancel the goods returns above/.test(
      (await text([{ ...x, hasEntry: true }])).said
    ),
    'with an entry in, nothing is cancelled'
  );
  // Both kinds: what to cancel stands beside those only.
  const { receipts } = RAISED_AND_ENTERED;
  for (const list of [receipts, [...receipts].reverse()]) {
    const both = await text(list);
    t.deepEqual(both.links, [
      'PREC-1002',
      'PREC-1001',
      'PREC-1009',
      'PREC-1007',
    ]);
    t.ok(
      /PREC-1001.*cancel the goods returns above.*Don.t cancel the goods returns below.*PREC-1007.*18,000\D.*Details/.test(
        both.said
      ),
      both.said
    );
  }
  for (const lang of ['vi', 'pl', 'en'] as const) {
    setLang(lang);
    const other = (await text(receipts)).said;
    t.notOk(other.includes('close.') || /[{}]/.test(other), other);
  }
  const check = { raisedByReturn: RAISED_BY_RETURN };
  t.ok(readFirst(check as unknown as PeriodCloseCheck), 'no all clear');
});

test('358: a month with such a receipt is no all clear', (t) => {
  const check = {
    openAfterReturns: OPEN_AFTER_RETURNS,
  } as unknown as PeriodCloseCheck;
  t.ok(readFirst(check), 'Month end and Home: read this first');
  forgetCompiled();
  t.end();
});
