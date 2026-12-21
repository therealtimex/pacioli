/**
 * Task w1215 (hh6 follow-up 17; Product/UX ask 1 S3-1 and S3-2): Settings'
 * approver actions log never pushes the page sideways, and breaks no word
 * but a long one a person typed in a reason. Measured live on a synthetic
 * rig (team/task/w1215/rig/measure.mjs: 0 px sideways, only the reason's
 * unbroken word split, no When value split, 320 to 1280 in en/vi/pl); this
 * pins the three rules that do it, in Settings.vue's own markup and style.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';

const src = fs.readFileSync(
  path.join(__dirname, '../src/components/CompanySettings.vue'),
  'utf8'
);
const table = /<table\b[^>]*data-test="actions-table"[^>]*>/.exec(
  src.replace(/\n\s*/g, ' ')
)?.[0];
const style = src
  .slice(src.lastIndexOf('<style'))
  .replace(/\/\*[\s\S]*?\*\//g, '');

test('Settings log: cards while the content is under 52 rem', (t) => {
  t.ok(table, 'the actions table is there');
  t.match(
    table ?? '',
    /class="[^"]*\btbl-cards-content\b/,
    'tbl-cards-content'
  );
  t.doesNotMatch(
    table ?? '',
    /\btbl-cards-wide\b/,
    'not tbl-cards-wide (a table at 640–831 px of content squeezed it)'
  );
  t.end();
});

test('Settings log: a long word breaks in the Reason cell only', (t) => {
  t.match(
    src,
    /<td\s+class="log-reason[^"]*"[^>]*:data-label="t\('settings\.log\.reason'\)"/,
    'the Reason cell is td.log-reason'
  );
  const anywhere = [
    ...style.matchAll(/([^{}]+)\{[^{}]*overflow-wrap:\s*anywhere/g),
  ].map((m) => m[1].trim());
  t.deepEqual(
    anywhere,
    ['.settings-log td.log-reason'],
    'overflow-wrap: anywhere on the Reason cell, no other'
  );
  t.end();
});

test('Settings log: the When value stays whole', (t) => {
  t.match(
    src,
    /:data-label="zoned\(t\('settings\.log\.at'\)\)">\s*<span class="whitespace-nowrap">\{\{\s*whenBare\(a\.at\)\s*\}\}<\/span>/,
    'date and time in one nowrap span, the cell free to wrap under its label'
  );
  t.end();
});
