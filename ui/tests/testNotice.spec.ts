/**
 * G3 S4 (D5): Notice (ui/src/components/ui/Notice.vue) picks the level and
 * Alert stays the box: stop is Alert's error tone and attention its warn
 * tone, both announced as Alert announces them (role alert); a note is a
 * plain muted line with the info icon, no box, not announced. Rendered on
 * the server (#58 style).
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { loadSfc } from './sfc';

const Notice = loadSfc(
  path.resolve(__dirname, '../src/components/ui/Notice.vue')
) as DefineComponent;

const html = (level: string, action = false) =>
  renderToString(
    createSSRApp({
      render: () =>
        h(
          Notice,
          { level, title: level === 'note' ? undefined : 'The title' },
          {
            default: () => 'What it says.',
            ...(action
              ? { action: () => h('button', { type: 'button' }, 'Fix it') }
              : {}),
          }
        ),
    })
  );

/** The facts of one rendering: its box, tone, role, level and words. */
async function facts(level: string, action = false) {
  const out = await html(level, action);
  return {
    box: /class="ui-alert\b/.test(out),
    tone: /data-tone="(\w+)"/.exec(out)?.[1] ?? null,
    role: /role="(\w+)"/.exec(out)?.[1] ?? null,
    live: /aria-live=/.test(out),
    level: /data-level="(\w+)"/.exec(out)?.[1] ?? null,
    icon: /data-icon="([\w-]+)"/.exec(out)?.[1] ?? null,
    title: out.includes('The title'),
    words: out.includes('What it says.'),
    action: out.includes('Fix it'),
  };
}

test('Notice G3 S4: stop is Alert’s error tone and attention its warn tone, both announced; a note is a plain line with the info icon, not announced; each shows its action', async (t) => {
  t.deepEqual(
    await facts('stop', true),
    {
      box: true,
      tone: 'error',
      role: 'alert',
      live: false,
      level: 'stop',
      icon: 'warning-circle',
      title: true,
      words: true,
      action: true,
    },
    'stop: the error box, announced (role alert), its title, words and action'
  );
  t.deepEqual(
    await facts('attention', true),
    {
      box: true,
      tone: 'warn',
      role: 'alert',
      live: false,
      level: 'attention',
      icon: 'warning',
      title: true,
      words: true,
      action: true,
    },
    'attention: the warn box, announced as Alert does'
  );
  t.deepEqual(
    await facts('note', true),
    {
      box: false,
      tone: null,
      role: null,
      live: false,
      level: 'note',
      icon: 'info',
      title: false,
      words: true,
      action: true,
    },
    'note: no box, no role, no live region; the info icon, its words and its action'
  );
  t.equal((await facts('stop')).action, false, 'no action slot, no action row');
  t.end();
});
