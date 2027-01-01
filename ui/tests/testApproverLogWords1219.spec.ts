/**
 * Sweep 12-19 (set3 FU 2): Settings' approver actions log shows words for
 * every action the server can log, in en, vi and pl, not its code. The
 * actions are read from the writers' source (recordApproverAction's
 * `action:`, and auditOwner/recordDone's first argument), so an action
 * added without words fails here.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { approverActionWords } from '../src/lib/approverLog';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { pack } from '../src/locales';

const root = path.resolve(__dirname, '../..');
function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(path.join(root, dir), {
    withFileTypes: true,
  })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'tests' && e.name !== 'node_modules')
        out.push(...sources(rel));
    } else if (e.name.endsWith('.ts')) out.push(rel);
  }
  return out;
}
const files = [...sources('agent-tools'), ...sources('server')].map((f) =>
  fs.readFileSync(path.join(root, f), 'utf8')
);
const all = files.join('\n');
const consts = new Map(
  [...all.matchAll(/const ([A-Z0-9_]+)\s*=\s*'([a-z0-9_]+)'/g)].map((m) => [
    m[1],
    m[2],
  ])
);

/** Every action name the writers pass. */
function logged(): Set<string> {
  const out = new Set<string>();
  for (const src of files) {
    for (const m of src.matchAll(/recordApproverAction\(\s*fyo,\s*\{/g)) {
      const at = m.index ?? 0;
      const seg = src.slice(at, at + 1500);
      const a = /\baction:\s*([\s\S]*?),\n/.exec(seg);
      if (!a) continue;
      for (const lit of a[1].matchAll(
        /'([a-z][a-z0-9_]+)'|\b([A-Z][A-Z0-9_]+)\b/g
      ))
        if (lit[1]) {
          if (lit[1] !== 'openingAAA') out.add(lit[1]);
        } else if (consts.has(lit[2])) out.add(consts.get(lit[2])!);
    }
    for (const m of src.matchAll(/(?:auditOwner|recordDone)\(\s*'([a-z_]+)'/g))
      out.add(m[1]);
    // Issue 359: the rules' versions, each with its approver action.
    for (const m of src.matchAll(/\baction: ([A-Z][A-Z_]+_RULES)\b/g))
      if (consts.has(m[1])) out.add(consts.get(m[1])!);
    // Issue 360: which action a passkey's act is recorded as.
    for (const m of src.matchAll(
      /const (?:ADDED|ACTION_OF)\b[^=]*= \{([^}]*)\}/g
    ))
      for (const [, name] of m[1].matchAll(/: '([a-z_]+)'/g)) out.add(name);
  }
  return out;
}

/** The actions Settings.vue words with its own row (a change, a key, …). */
const settings = fs.readFileSync(
  path.join(__dirname, '../src/components/CompanySettings.vue'),
  'utf8'
);
const own = new Set(
  [...settings.matchAll(/a\.action === '([a-z_]+)'/g)].map((m) => m[1])
);

const LANGS: Lang[] = ['en', 'vi', 'pl'];

test('every logged action has words in en, vi and pl', (t) => {
  const actions = [...logged()].sort();
  t.ok(actions.length >= 60, `the writers' actions read (${actions.length})`);
  t.ok(
    actions.includes('set_cit_return_choices') &&
      actions.includes('set_party_1099') &&
      actions.includes('workspace_bound') &&
      actions.includes('set_shareholder_payroll_code') &&
      actions.includes('set_cooperative_revenue_choice') &&
      actions.includes('passkey_first') &&
      actions.includes('set_approval_rules') &&
      actions.includes('recovery_code_new') &&
      actions.includes('approval_withdrawn') &&
      actions.includes('withdrawal_answered'),
    'literal, constant, wrapper, ternary and mapped actions all read'
  );
  const missing = actions.filter(
    (a) =>
      !own.has(a) &&
      LANGS.some((l) => !(`settings.log.action.${a}` in pack(l).messages))
  );
  t.deepEqual(missing, [], 'no action without words');
  t.end();
});

test('an action reads as words, with the name from its detail', (t) => {
  for (const lang of LANGS) {
    const tr = (key: string, params?: Record<string, string>) =>
      translate(lang, key, params);
    for (const action of logged()) {
      if (own.has(action)) continue;
      const words = approverActionWords(
        action,
        {
          fullName: 'Sample Person',
          party: 'Sample Party',
          budget: 'BUD-0001',
          id: 'sample-co',
        },
        tr
      );
      t.ok(
        words !== action && !/[{}]/.test(words) && !/_/.test(words),
        `${lang} ${action}: "${words}"`
      );
    }
  }
  const tr = (key: string, params?: Record<string, string>) =>
    translate('en', key, params);
  t.deepEqual(
    [
      approverActionWords('set_cit_return_choices', {}, tr),
      approverActionWords(
        'credential_create',
        { fullName: 'Sample Person' },
        tr
      ),
      approverActionWords('set_party_1099', { party: 'Sample Party' }, tr),
      approverActionWords('make_budget_official', { budget: 'BUD-0001' }, tr),
      approverActionWords('set_agent_key_always', { after: 'on' }, tr),
      approverActionWords('set_agent_key_always', { after: 'off' }, tr),
      approverActionWords('approval_withdrawn', { approval: '12' }, tr),
      approverActionWords(
        'withdrawal_answered',
        {
          withdrawal: '7',
          document: { schemaName: 'Payment', name: 'PAY-1001' },
        },
        tr
      ),
      approverActionWords('a_newer_servers_action', {}, tr),
    ],
    [
      'CIT return choices set',
      'Sign-in made: Sample Person',
      '1099 reporting set: Sample Party',
      'Budget made official: BUD-0001',
      'Agents always need their key: turned on',
      'Agents always need their key: turned off',
      'Approval withdrawn: 12',
      'Said later whether the money was sent: PAY-1001',
      'a_newer_servers_action',
    ],
    'en words; an action this page does not know shows its code'
  );
  t.end();
});
