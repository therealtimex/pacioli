/**
 * The page of what this version doesn't do yet, or does wrong
 * (docs/known-limits.md), for the agent. The page is part of the app, so it is
 * the one of the version that runs, also offline.
 *
 * A group is left out of the list only when the company is in another country,
 * or Pacioli can see nothing of the kind in its books. The answer names each one with the
 * reason. No limit is left out alone, and nothing here says that one doesn't
 * concern the company: most are advice before an act that the books can't
 * show yet. A question that fails leaves its group in.
 */
import fs from 'fs';
import path from 'path';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import packageJson from '../package.json';
import { knownLimitsPage } from '../utils/knownLimits';
import { fieldError } from './errors';

const PAGE = path.resolve(__dirname, '..', 'docs', 'known-limits.md');
const TITLE_MIN = 45;
const TITLE_MAX = 140;

export interface KnownLimit {
  /** Its place on this version's page, from 1. */
  number: number;
  title: string;
  /** As on the page, with its sub-points. */
  text: string;
}
export interface LimitGroup {
  group: string;
  limits: KnownLimit[];
}

const plain = (text: string) =>
  text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .trim();

/** Its bold first words or first sentence; the next one too if that says little. */
export function limitTitle(text: string): string {
  const line = text.split('\n')[0].replace(/^- /, '');
  const bold = /^\*\*(.+?)\*\*\s*/.exec(line);
  const rest = (bold ? line.slice(bold[0].length) : line).split(/(?<=[.:])\s+/);
  let title = plain(bold ? bold[1] : rest.shift() ?? '');
  while (title.length < TITLE_MIN && rest.length)
    title = `${title} ${plain(rest.shift() as string)}`;
  if (title.length <= TITLE_MAX) return title;
  const cut = title.slice(0, TITLE_MAX);
  return `${cut.slice(0, cut.lastIndexOf(' '))} …`;
}

export function readLimits(page: string): LimitGroup[] {
  const groups: LimitGroup[] = [];
  let number = 0;
  for (const line of page.split(/\r?\n/)) {
    const group = groups[groups.length - 1];
    const limit = group?.limits[group.limits.length - 1];
    if (line.startsWith('## '))
      groups.push({ group: line.slice(3).trim(), limits: [] });
    else if (group && line.startsWith('- '))
      group.limits.push({ number: ++number, title: '', text: line });
    else if (limit && line.trim()) limit.text += `\n${line}`;
  }
  for (const { limits } of groups)
    for (const limit of limits) limit.title = limitTitle(limit.text);
  return groups;
}

let read: LimitGroup[] | undefined;
export const limitGroups = () =>
  (read ??= readLimits(fs.readFileSync(PAGE, 'utf8')));

/** Why the group is left out of the list, or null: it is in. */
type LeftOut = (fyo: Fyo) => Promise<string | null>;

const inIt: LeftOut = () => Promise.resolve(null);

const COUNTRIES: Record<string, string> = {
  vn: 'Vietnam',
  sg: 'Singapore',
  us: 'the United States',
};
const only =
  (...codes: string[]): LeftOut =>
  (fyo) => {
    const code = String(fyo.singles.SystemSettings?.countryCode ?? '');
    const where = codes.map((c) => COUNTRIES[c]).join(', ');
    return Promise.resolve(
      !code || codes.includes(code)
        ? null
        : `It is about companies in ${where}, and this one is in another country.`
    );
  };

async function has(
  fyo: Fyo,
  schemaName: string,
  filters: Record<string, unknown> = {}
) {
  const rows = await fyo.db.getAllRaw(schemaName, {
    fields: ['name'],
    filters: filters as never,
    limit: 1,
  });
  return rows.length > 0;
}

const till: LeftOut = async (fyo) =>
  (await has(fyo, ModelNameEnum.TillSession)) ||
  (await has(fyo, ModelNameEnum.POSOpeningShift))
    ? null
    : 'No till session has been opened so far.';

/**
 * An invoice keeps its currency when its customer's is changed later. In
 * Vietnam, books in another currency than đồng are what the group is about.
 */
const foreign: LeftOut = async (fyo) => {
  const { currency, countryCode } = fyo.singles.SystemSettings ?? {};
  const own = String(currency ?? '');
  if (!own || (countryCode === 'vn' && own !== 'VND')) return null;
  for (const schemaName of [
    ModelNameEnum.Account,
    ModelNameEnum.Party,
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ])
    if (await has(fyo, schemaName, { currency: ['!=', own] })) return null;
  return `No account, customer, supplier or invoice is in another currency than ${own}.`;
};

const vietnam = only('vn');

/**
 * By the page's headings; a spec fails when one has no line here. A group is
 * left out only by a question as wide as its limits. So these stay in:
 * - fixed assets, prepaid expenses and Vietnam's foreign contractors: some of
 *   their limits are about books where nothing is registered or marked, or an
 *   account has no type, so Pacioli sees none (#257, #255, #402, #297);
 * - files from older versions: nothing in a file says which version made it;
 * - Vietnam's households, for every company there: it has limits for others.
 */
export const GROUPS: Readonly<Record<string, LeftOut>> = {
  'Everybody: approvals, sign-ins, passkeys, copies and the company file': inIt,
  'The till': till,
  'Returns, discounts and goods, in every country': inIt,
  'Books in another currency': foreign,
  'Fixed assets': inIt,
  'Prepaid expenses and deferred income': inIt,
  'Company files from Frappe Books or from older versions': inIt,
  'The tax calendar': only('vn', 'sg', 'us'),
  'Vietnam: VAT and the VAT return': vietnam,
  "Vietnam: suppliers' bills, goods and account 3389": vietnam,
  'Vietnam: the 8% rate and new decrees': vietnam,
  'Vietnam: foreign contractors': vietnam,
  'Vietnam: corporate and personal income tax, statements, payment papers and e-invoices':
    vietnam,
  'Vietnam: households, landlords and cooperatives': vietnam,
  Singapore: only('sg'),
  'United States': only('us'),
  Printing: inIt,
};

async function whyLeftOut(fyo: Fyo, group: string): Promise<string | null> {
  try {
    return (await GROUPS[group]?.(fyo)) ?? null;
  } catch {
    return null;
  }
}

const HOLDS =
  "This page lists only the limits we know of. If a tool's answer says otherwise, the tool is right: the page can be behind.";

const release = () => ({
  version: packageJson.pacioliVersion,
  page: knownLimitsPage(packageJson.pacioliVersion),
});

/** The titles by group, and the groups left out with the reason. */
export async function limitTitles(fyo: Fyo) {
  const groups = [];
  const leftOut = [];
  for (const { group, limits } of limitGroups()) {
    const why = await whyLeftOut(fyo, group);
    if (why) leftOut.push({ group, why });
    else
      groups.push({
        group,
        limits: limits.map(({ number, title }) => ({ number, title })),
      });
  }
  return {
    say: `${
      leftOut.length
        ? 'Some groups are left out of this list (`leftOut`, each with the reason). Before you start with something of that kind, read its group: give its name as `group`. '
        : ''
    }${HOLDS}`,
    ...release(),
    groups,
    leftOut,
  };
}

/** Left out until the books have one; the others for another country. */
const NOT_SO_FAR = new Set(['The till', 'Books in another currency']);

function groupNamed(name: string): LimitGroup {
  const all = limitGroups();
  const asked = name.trim().toLowerCase();
  const exact = all.find((g) => g.group.toLowerCase() === asked);
  const near = all.filter((g) => g.group.toLowerCase().includes(asked));
  if (exact) return exact;
  if (asked && near.length === 1) return near[0];
  throw fieldError(
    'group',
    `${
      near.length > 1 ? 'Several groups have' : 'No group has'
    } "${name}" in its name. Give one of: ${(near.length > 1 ? near : all)
      .map((g) => `"${g.group}"`)
      .join(', ')}.`
  );
}

/** The full text of a group, of some limits, or of both. Never left out. */
export async function limitTexts(
  fyo: Fyo,
  args: { group?: string; numbers?: number[] }
) {
  const all = limitGroups();
  const last = all.reduce((n, g) => n + g.limits.length, 0);
  const wanted = new Set(args.numbers ?? []);
  const beyond = [...wanted].filter((n) => n > last);
  if (beyond.length)
    throw fieldError(
      'numbers',
      `This version's page has the limits 1 to ${last}, not ${beyond.join(
        ', '
      )}. Numbers change with the version: call without input for this one's.`
    );
  const whole = args.group === undefined ? null : groupNamed(args.group);
  const groups = all
    .map(({ group, limits }) => ({
      group,
      limits: limits
        .filter((l) => whole?.group === group || wanted.has(l.number))
        .map(({ number, text }) => ({ number, text })),
    }))
    .filter((g) => g.limits.length);
  const leftOut = [];
  let isElsewhere = false;
  let isYetToCome = false;
  for (const { group } of groups) {
    const why = await whyLeftOut(fyo, group);
    if (!why) continue;
    leftOut.push({ group, why });
    if (NOT_SO_FAR.has(group)) isYetToCome = true;
    else isElsewhere = true;
  }
  return {
    say: `${
      isElsewhere
        ? "Not everything here is on this company's list (`leftOut`, each group with the reason). Give the Human that reason with the limit. "
        : ''
    }${
      isYetToCome
        ? 'A group in `leftOut` that this company has nothing of so far applies from the first one: tell the Human what applies before you start. '
        : ''
    }${HOLDS}`,
    ...release(),
    groups,
    ...(leftOut.length ? { leftOut } : {}),
  };
}
