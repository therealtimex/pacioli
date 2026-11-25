#!/usr/bin/env node
/**
 * Pacioli (Spike 04 / WP1.1): checks that every level-1 and level-2 account
 * code used in a CĐSPS trial balance extract exists in the Vietnam pack.
 *
 * Rule 9: the extract is real company data and stays outside the repo
 * (default `~/.pacioli/rta/derived/cdsps-2025.csv`). This script prints
 * account codes and counts only, never amounts or names.
 *
 *   node scripts/rta/pack-coverage.mjs [path/to/cdsps.csv]
 *
 * CSV columns: code,name,open_dr,open_cr,period_dr,period_cr,close_dr,close_cr.
 * A code is "used" when any amount on its row is non-zero. Level 1 and 2 are
 * the 3- and 4-digit codes; sub-accounts (1121-01, 642280, …) are not part of
 * the pack. Exit 1 if a used level-1/2 code is missing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const csvPath =
  process.argv[2] ??
  path.join(os.homedir(), '.pacioli', 'rta', 'derived', 'cdsps-2025.csv');
const pack = JSON.parse(
  fs.readFileSync(path.join(here, '../../fixtures/verified/vn.json'), 'utf8')
);

const packCodes = new Set();
(function walk(node) {
  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') {
      if (value.accountNumber) {
        packCodes.add(value.accountNumber);
      }
      walk(value);
    }
  }
})(pack.tree);

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

const lines = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(Boolean);
const header = parseCsvLine(lines[0]);
const col = (n) => header.indexOf(n);
const amountCols = [
  'open_dr',
  'open_cr',
  'period_dr',
  'period_cr',
  'close_dr',
  'close_cr',
].map(col);
const used = [];
for (const line of lines.slice(1)) {
  const cells = parseCsvLine(line);
  const code = cells[col('code')].trim();
  if (amountCols.some((i) => Number(cells[i] || 0) !== 0)) {
    used.push(code);
  }
}

const level12 = used.filter((c) => /^[1-9]\d{2,3}$/.test(c));
const missing = level12.filter((c) => !packCodes.has(c));
const subAccounts = used.filter(
  (c) => !packCodes.has(c) && !level12.includes(c)
);
console.log(`pack: ${packCodes.size} accounts`);
console.log(`extract: ${lines.length - 1} rows, ${used.length} used`);
console.log(
  `used level-1/2 codes: ${level12.length}, missing from the pack: ${
    missing.length
  }${missing.length ? ' ' + missing.join(' ') : ''}`
);
console.log(
  `used codes outside the pack (sub-accounts, created by import): ${subAccounts.length}`
);
process.exit(missing.length ? 1 : 0);
