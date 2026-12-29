/**
 * Issue 379: before a yes that makes an older Pacioli unable to open the
 * company file, the owner reads it above the decision.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { translate } from '../src/lib/i18n';
import { loadSfc } from './sfc';

const src = (file: string) => path.resolve(__dirname, '../src', file);
const page = (name: string) =>
  fs.readFileSync(src(`pages/${name}.vue`), 'utf8');
const Notice = loadSfc(
  src('components/OpensOnlyInNotice.vue')
) as DefineComponent;

test('issue 379: a plain fact, with the version', async (t) => {
  const html = await renderToString(
    createSSRApp({
      render: () => h(Notice, { opensOnlyIn: { needs: '0.4.79' } }),
    })
  );
  t.ok(/data-level="note"/.test(html), 'not a warning');
  t.ok(
    html.includes(
      'Once it is posted, this company file opens only in Pacioli 0.4.79 or later.'
    ),
    html
  );
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const said = translate(lang, 'countsAsPaid.needs', { needs: '0.4.79' });
    t.ok(said.includes('Pacioli 0.4.79') && !/[{}]/.test(said), said);
  }
  t.end();
});

test('issue 379: only while it can still be decided', (t) => {
  for (const [name, when] of [
    ['ApprovalDetail', '!approval.decision && !reader && approval.opensOnlyIn'],
    ['BatchDetail', 'batch.opensOnlyIn'],
    ['DocumentPage', "state === 'draft' && opensOnlyIn"],
  ]) {
    const text = page(name);
    const at = text.indexOf('<OpensOnlyInNotice');
    t.ok(at > 0, `${name} has it`);
    t.ok(text.slice(at, at + 200).includes(`v-if="${when}"`), when);
    const decides = text.indexOf('<DecidePanel');
    if (decides > 0) t.ok(at < decides, 'above the decision');
  }
  t.end();
});
