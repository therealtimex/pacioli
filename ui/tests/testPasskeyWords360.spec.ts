/**
 * Issue 360, what a page says of passkeys: an answer 202 is never "saved",
 * and each refusal the server can give has words in every language.
 */
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError, createApi } from '../src/lib/api';
import {
  PASSKEY_REFUSALS,
  passkeyWords,
  waitingChangeOf,
} from '../src/lib/passkeyWords';
import { LANGUAGES } from '../src/locales';

const WAITS = {
  success: true,
  waitsFor: 'passkey',
  change: 'CHG-000001',
  message: 'Nothing has changed yet.',
  confirmOn: 'https://books.example.test',
  expiresAt: '2026-03-03T00:00:00.000Z',
  does: [],
};
const answers = (status: number, body: object) =>
  createApi('', () =>
    Promise.resolve(new Response(JSON.stringify(body), { status }))
  );
const caught = (run: () => Promise<unknown>) =>
  run().then(
    () => null,
    (e: unknown) => e
  );

test('360: a change that waits for a passkey is never taken for done', async (t) => {
  const save = (body: object, status = 202) =>
    caught(() =>
      answers(status, body).saveApprovalRules('t', {
        rules: [],
        basedOn: null,
        reason: 'x',
      } as never)
    );
  const waits = (await save(WAITS)) as ApiError;
  t.ok(waits instanceof ApiError, 'it is thrown');
  t.equal(waitingChangeOf(waits)?.change, 'CHG-000001');
  t.deepEqual(passkeyWords(waits), {
    key: 'passkey.waits',
    params: { change: 'CHG-000001', address: 'https://books.example.test' },
  });
  const noAddress = (await save({ ...WAITS, confirmOn: null })) as ApiError;
  t.equal(passkeyWords(noAddress)?.key, 'passkey.waitsNoAddress');
  t.ok(waitingChangeOf(await save(WAITS, 200)), 'by what it says, not by 202');
  t.equal(await save({ success: true }, 200), null, 'the rest is as before');
  t.equal(waitingChangeOf(null), null);
});

/** Each `refused(words, 'REASON')` in the server's files on passkeys. */
function reasonsInCode(): Set<string> {
  const dir = path.resolve('agent-tools');
  const files = readdirSync(dir)
    .filter((f) => /^passkey.*\.ts$/.test(f))
    .map((f) => path.join(dir, f));
  const found = new Set<string>();
  for (const file of [...files, path.resolve('server/routes/device.ts')])
    for (const m of readFileSync(file, 'utf8').matchAll(
      /\brefused\(\s*(?:[^()]|\([^()]*\))*?,\s*'([A-Z_]+)'/g
    ))
      found.add(m[1]);
  return found;
}
/** Said by the sign-in's own words (lib/credentials). */
const ELSEWHERE = new Set(['OWNER_ONLY', 'SIGN_IN_ENDED', 'RULES_CHANGED']);

test('360: every refusal in words, in every language', (t) => {
  const reasons = reasonsInCode();
  t.ok(reasons.size > 20, `${reasons.size} found in the code`);
  for (const reason of reasons)
    if (!ELSEWHERE.has(reason))
      t.ok(PASSKEY_REFUSALS[`CONFLICT ${reason}`], reason);
  const keys = [
    'passkey.waits',
    'passkey.waitsNoAddress',
    ...Object.values(PASSKEY_REFUSALS).map((k) => `passkey.refused.${k}`),
  ];
  for (const { code, messages } of LANGUAGES)
    for (const key of keys)
      t.ok((messages as Record<string, string>)[key], `${code}: ${key}`);
  for (const other of [
    { code: 'FORBIDDEN' },
    { code: 'CONFLICT', details: { reason: 'SOMETHING_ELSE' } },
    { code: 'PASSKEY_REQUIRED', details: null },
  ])
    t.equal(passkeyWords(other), null, other.code);
  t.end();
});

/** BC of the check of v0.4.62: the owner looked for a page that wasn't there. */
test('360: a passkey is needed and the approval pages don’t run', (t) => {
  const err = (details: object) => ({ code: 'PASSKEY_REQUIRED', details });
  const needed = { reason: 'NO_PASSKEY' };
  t.equal(passkeyWords(err(needed))?.key, 'passkey.refused.needed');
  const off = passkeyWords(err({ ...needed, pagesOff: true }));
  t.equal(off?.key, 'passkey.refused.neededOff');
  t.equal(
    passkeyWords(err({ reason: 'NO_RECOVERY_CODE', pagesOff: true }))?.key,
    'passkey.refused.needsCode',
    'another reason keeps its words'
  );
  for (const { code, messages } of LANGUAGES)
    t.ok((messages as Record<string, string>)[off!.key], code);
  t.end();
});
