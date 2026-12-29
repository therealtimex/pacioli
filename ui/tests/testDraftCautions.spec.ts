/**
 * Issues 245 and 250: what the owner reads above the decision about a
 * write-off onto cash or a party's account, and about assets that a month's
 * depreciation leaves out. Rendered on the server; names and amounts are the
 * gallery's, made up.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { parse as parseTemplate } from '@vue/compiler-dom';
import type { TemplateChildNode } from '@vue/compiler-dom';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  LEFT_OUT,
  LEFT_OUT_KINDS,
  LEFT_OUT_MANY,
  WRITE_OFF_ONTO,
  WRITE_OFFS_MANY,
} from '../gallery/sample/draftCautions';
import { translate } from '../src/lib/i18n';
import type { WriteOffOnto } from '../src/lib/view';
import { writeOffOntoWords } from '../src/lib/writeOffOnto';
import { LANGS } from '../src/locales';
import { loadSfc } from './sfc';

const src = (file: string) => path.resolve(__dirname, '../src', file);
const load = (name: string) =>
  loadSfc(src(`components/${name}.vue`)) as DefineComponent;
const WriteOffOntoNotice = load('WriteOffOntoNotice');
const DepreciationLeftOutNotice = load('DepreciationLeftOutNotice');

async function shown(component: DefineComponent, props: object) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('RouterLink', {
    props: ['to'],
    setup(p: Record<string, unknown>, { slots }) {
      links.push((p.to as { params: { name: string } }).params.name);
      return () => h('a', slots.default?.());
    },
  });
  const text = (await renderToString(app))
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/[\u2060\s]+/g, ' ');
  return { links, text };
}

test('245: what the write-off does, and what to do', async (t) => {
  const { text, links } = await shown(WriteOffOntoNotice, {
    writeOffs: [{ writeOffOnto: WRITE_OFF_ONTO }],
  });
  t.ok(
    /350,000.* is written off onto 1111 - Tiền Việt Nam, so your books would show that much more money than you have\./.test(
      text
    ),
    text
  );
  t.ok(text.includes('Before you approve, ask your accountant'), 'what to do');
  t.equal(links.length, 0, 'one payment: no list');
  t.notOk((await shown(WriteOffOntoNotice, { writeOffs: [] })).text.trim());
  t.end();
});

test('245: a batch adds up each direction and lists its payments', async (t) => {
  const { text, links } = await shown(WriteOffOntoNotice, {
    writeOffs: WRITE_OFFS_MANY,
  });
  // 120,000 to 126,000, seven of them; the eighth, 127,000, the other way.
  t.ok(/861,000.* seem to owe you that much more/.test(text), text);
  t.ok(/127,000.* seem to owe you that much less/.test(text), 'the other');
  t.deepEqual(
    links,
    WRITE_OFFS_MANY.slice(0, 5).map((w) => w.name),
    'the first five, linked'
  );
  t.ok(text.includes('Show the other 3'), 'then the rest');
  t.end();
});

test('245: cents are added exactly', (t) => {
  const cents = ['0.10', '0.20', '3'].map((amount) => ({
    ...WRITE_OFF_ONTO,
    amount,
  }));
  const words = writeOffOntoWords(cents, 'SGD', (key, params) =>
    translate('en', key, params)
  );
  t.ok(words[0].includes('3.30'), words[0]);
  t.end();
});

test('250: each reason has its own words, assets and entries', async (t) => {
  const one = await shown(DepreciationLeftOutNotice, { months: [LEFT_OUT] });
  t.ok(
    one.text.includes(
      'Depreciation up to the end of 2026-08 is missing for these'
    ) &&
      one.text.includes('you can still approve this') &&
      /TS-014 ?, Máy in mẫu: 1,250,000/.test(one.text),
    one.text
  );
  t.notOk(
    /disposal|Later entries|next year/.test(one.text),
    'only its own reason'
  );
  const all = await shown(DepreciationLeftOutNotice, {
    months: [LEFT_OUT_KINDS],
  });
  t.ok(
    all.text.includes('Until then your agent can’t draft 2026-08 again') &&
      all.text.includes('The disposal of these is only a draft') &&
      all.text.includes('Later entries already hold the depreciation') &&
      /and then the later month\. Those entries are in the next year: the cost of the year with 2026-08 is too low/.test(
        all.text
      ),
    all.text
  );
  t.deepEqual(
    all.links,
    ['JV-1204', 'JV-1210', 'JV-1220', 'JV-1198', 'JV-1199'],
    'the entries to look at'
  );
  const many = await shown(DepreciationLeftOutNotice, {
    months: [LEFT_OUT_MANY],
  });
  t.ok(many.text.includes('And 30 more.'), 'beyond the 100 sent');
  t.end();
});

test('245, 250: every sentence in every language, with its values', (t) => {
  const kinds: WriteOffOnto['kind'][] = ['cash', 'receivable', 'payable'];
  for (const lang of LANGS) {
    const say = (key: string, params?: Record<string, string>) =>
      translate(lang, key, params);
    for (const kind of kinds)
      for (const way of ['more', 'less']) {
        const key = `writeOffOnto.${kind}.${way}`;
        const words = say(key, { amount: 'A-1', account: 'K-1' });
        t.ok(
          words !== key && words.includes('A-1') && words.includes('K-1'),
          `${lang} ${words}`
        );
      }
    for (const kind of [
      ...LEFT_OUT_KINDS.assets.map((a) => a.kind),
      'nextYear',
    ]) {
      const key = `depreciationLeftOut.${kind}`;
      const words = say(key, { month: 'M-1' });
      t.ok(words !== key && words.includes('M-1'), `${lang} ${words}`);
    }
  }
  t.end();
});

/** Each `tag` of a page: its own `v-if` and those of the blocks it stands in. */
function guardsOf(page: string, tag: string): string[][] {
  const out: string[][] = [];
  const walk = (nodes: TemplateChildNode[], around: string[]) => {
    for (const node of nodes) {
      if (!('tag' in node)) continue;
      const own = node.props.flatMap((p) =>
        p.name === 'if' && 'exp' in p && p.exp && 'content' in p.exp
          ? [p.exp.content.replace(/\s+/g, ' ').trim()]
          : []
      );
      const all = [...around, ...own];
      if (node.tag === tag) out.push(all);
      walk(node.children, all);
    }
  };
  walk(parseTemplate(page).children, []);
  return out;
}

test('245, 250: each page shows both, and only while it is undecided', (t) => {
  const page = (name: string) =>
    fs.readFileSync(src(`pages/${name}.vue`), 'utf8');
  for (const [name, guard] of [
    ['ApprovalDetail', '!approval.decision && !reader'],
    ['BatchDetail', '!batch.decision && !reader && !superseded'],
    ['DocumentPage', "state === 'draft'"],
  ]) {
    const text = page(name);
    for (const tag of ['WriteOffOntoNotice', 'DepreciationLeftOutNotice']) {
      const all = guardsOf(text, tag);
      const isGuarded = (by: string[]) =>
        by.some((x) => x === guard || x.startsWith(`${guard} && `));
      t.ok(all.length > 0 && all.every(isGuarded), `${name} ${tag}`);
    }
  }
  t.end();
});
