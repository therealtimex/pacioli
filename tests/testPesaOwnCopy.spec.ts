/**
 * Issue 218: Pacioli's own build of pesa 1.1.12 (vendor/pesa, see its
 * README.md). The published file kept every private field in a WeakMap;
 * this build keeps them as real private fields, which made stock costing
 * many times faster. This spec fails if:
 * - `pesa` is loaded from anywhere but vendor/pesa/pesa.cjs (another copy
 *   beside it), or is a dependency of the app again;
 * - the private fields were turned back into WeakMaps (a build or ts-node
 *   compiling it for an older target: it must stay a `.cjs`);
 * - pesa.cjs changed without the checksum in its README;
 * - an amount shows more of itself than the published file did (JSON,
 *   keys, spread, structured clone, deep compare).
 */
import { createHash } from 'crypto';
import fs from 'fs';
import isEqual from 'lodash/isEqual';
import path from 'path';
import { getMoneyMaker, Money, PreciseNumber } from 'pesa';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';

const ROOT = path.join(__dirname, '..');
const OWN = path.join(ROOT, 'vendor', 'pesa', 'pesa.cjs');

test('pesa is loaded from vendor/pesa/pesa.cjs only', (t) => {
  t.equal(require.resolve('pesa'), OWN, 'from this spec');
  t.equal(
    require.resolve('pesa', {
      paths: [path.join(ROOT, 'models', 'inventory')],
    }),
    OWN,
    'from a folder deeper in the app'
  );
  t.ok(
    getTestFyo().pesa(1) instanceof Money,
    "the app's amounts are this copy's Money"
  );
  // Its package.json is read too, to find pesa.cjs.
  const others = Object.keys(require.cache).filter(
    (f) => /[\\/]pesa[\\/]/.test(f) && path.dirname(f) !== path.dirname(OWN)
  );
  t.deepEqual(others, [], 'no other copy of pesa is loaded');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')
  ) as Record<string, Record<string, string> | undefined>;
  t.deepEqual(
    ['dependencies', 'devDependencies', 'optionalDependencies'].filter(
      (k) => pkg[k] && 'pesa' in (pkg[k] as Record<string, string>)
    ),
    [],
    'pesa is no dependency in package.json'
  );
  t.notOk(
    /^"?pesa@/m.test(fs.readFileSync(path.join(ROOT, 'yarn.lock'), 'utf8')),
    'nor in yarn.lock'
  );
  t.end();
});

test('its private fields are real ones, not WeakMaps', (t) => {
  for (const [name, cls] of [
    ['Money', Money],
    ['PreciseNumber', PreciseNumber],
  ] as const) {
    const source = Function.prototype.toString.call(cls);
    t.ok(/#[a-zA-Z]+/.test(source), `${name} declares # fields`);
    t.notOk(
      /__privateAdd|__privateGet|_classPrivateField/.test(source),
      `${name} has no WeakMap helpers`
    );
  }
  t.notOk(
    /new WeakMap\(\)|new WeakSet\(\)/.test(fs.readFileSync(OWN, 'utf8')),
    'the file makes no WeakMap or WeakSet'
  );
  t.end();
});

test('pesa.cjs is the file its README names', (t) => {
  const sum = createHash('sha256').update(fs.readFileSync(OWN)).digest('hex');
  const readme = fs.readFileSync(
    path.join(ROOT, 'vendor', 'pesa', 'README.md'),
    'utf8'
  );
  t.ok(
    readme.includes(`sha256 of pesa.cjs: ${sum}`),
    `the README gives its sha256 (${sum})`
  );
  t.end();
});

test('an amount shows no more of itself than the published file did', (t) => {
  const make = getMoneyMaker({ currency: 'USD', precision: 11, display: 2 });
  const m = make('12.345');
  t.equal(JSON.stringify(m), '"12.345"', 'JSON: the amount only');
  t.equal(JSON.stringify({ a: m }), '{"a":"12.345"}', 'inside an object');
  t.deepEqual(Object.keys(m), ['display'], 'keys');
  t.deepEqual(Object.getOwnPropertyNames(m), ['display'], 'own names');
  t.equal(Object.getOwnPropertySymbols(m).length, 0, 'no symbols');
  t.equal(JSON.stringify({ ...m }), '{"display":2}', 'a spread');
  // @types/node here predates structuredClone (Node 17+).
  const clone = (globalThis as unknown as { structuredClone: <T>(v: T) => T })
    .structuredClone;
  t.deepEqual(Object.keys(clone(m)), ['display'], 'a clone');
  t.ok(isEqual(m, make('99')), 'a deep compare sees no amount (as before)');
  t.equal(m.add('0.005').store, '12.35000000000', 'and it still adds up');
  t.end();
});
