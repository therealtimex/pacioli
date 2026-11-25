#!/usr/bin/env node
/**
 * yarn approvals — the Human's approver client for a running Pacioli server.
 *
 *   yarn approvals list [--status pending|approved|rejected|superseded] [--all]
 *   yarn approvals show <APR-id>
 *   yarn approvals approve <APR-id> --reason "<why>" [--approver <id>] [--kind human|delegate]
 *   yarn approvals reject  <APR-id> --reason "<why>" [--approver <id>] [--kind human|delegate]
 *
 * Needs the approver token the server runs with: PACIOLI_APPROVER_TOKEN, else
 * the file PACIOLI_APPROVER_TOKEN_FILE, else <PACIOLI_DATA_DIR or ~/.pacioli>/approver.token
 * (created by the Local App launcher, local-app/start.js).
 * Server: --base-url, else PACIOLI_URL, else http://127.0.0.1:$PACIOLI_PORT (default 7430).
 * Approver id: --approver, else PACIOLI_APPROVER_ID, else the OS user name.
 *
 * `list` shows pending approvals unless --status or --all is given.
 * `approve` prints the content being approved and refuses if the document
 * changed since the approval was requested (the server checks this too).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

const USAGE = `usage:
  yarn approvals list [--status pending|approved|rejected|superseded] [--all] [--json]
  yarn approvals show <APR-id> [--json]
  yarn approvals approve <APR-id> --reason "<why>" [--approver <id>] [--kind human|delegate]
  yarn approvals reject  <APR-id> --reason "<why>" [--approver <id>] [--kind human|delegate]
env: PACIOLI_APPROVER_TOKEN or PACIOLI_APPROVER_TOKEN_FILE (default ~/.pacioli/approver.token), PACIOLI_URL or PACIOLI_PORT, PACIOLI_APPROVER_ID`;

function die(message, code = 1) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

const { positional, flags } = parseArgs(process.argv.slice(2));
const [command, id] = positional;
if (!command || flags.help) die(USAGE, command ? 0 : 1);

function readToken() {
  const fromEnv = process.env.PACIOLI_APPROVER_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const file =
    process.env.PACIOLI_APPROVER_TOKEN_FILE?.trim() ||
    path.join(process.env.PACIOLI_DATA_DIR?.trim() || path.join(os.homedir(), '.pacioli'), 'approver.token');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
}

const token = readToken();
if (!token) die('No approver token: set PACIOLI_APPROVER_TOKEN or PACIOLI_APPROVER_TOKEN_FILE (default ~/.pacioli/approver.token).\n' + USAGE);

const baseUrl = String(
  flags['base-url'] ??
    process.env.PACIOLI_URL ??
    `http://127.0.0.1:${process.env.PACIOLI_PORT || 7430}`
).replace(/\/+$/, '');

async function call(method, path, body) {
  let res;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    die(`Cannot reach ${baseUrl}: ${err.cause?.code ?? err.message}`);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    die(`${res.status} ${json.code ?? ''}: ${json.error ?? res.statusText}`, 2);
  }
  return json;
}

// A cancel approval's snapshot is { action: 'cancel', document: <content> }.
const contentOf = (a) => (a.action === 'cancel' ? a.snapshot?.document : a.snapshot) ?? {};
const actionLabel = (a) => (a.action === 'cancel' ? 'CANCEL' : 'post');

// A journal entry's size: the sum of its debits, added exactly as decimals.
function jeTotal(c) {
  if (!Array.isArray(c.accounts)) return '';
  const SCALE = 12;
  const toUnits = (v) => {
    const [int, frac = ''] = String(v ?? '0').replace('-', '').split('.');
    const units = BigInt(int || '0') * 10n ** BigInt(SCALE) + BigInt((frac + '0'.repeat(SCALE)).slice(0, SCALE));
    return String(v ?? '').startsWith('-') ? -units : units;
  };
  const total = c.accounts.reduce((sum, r) => sum + toUnits(r.debit), 0n);
  const abs = (total < 0n ? -total : total).toString().padStart(SCALE + 1, '0');
  const frac = abs.slice(-SCALE).replace(/0+$/, '').padEnd(2, '0');
  return `${total < 0n ? '-' : ''}${abs.slice(0, -SCALE)}.${frac}`;
}

function line(a) {
  const c = contentOf(a);
  const who = a.decision ? `${a.decision.decision} by ${a.decision.approverId} (${a.decision.approverKind})` : '';
  return [
    a.id.padEnd(9),
    a.effectiveStatus.padEnd(10),
    actionLabel(a).padEnd(6),
    `${a.schemaName} ${a.name}`.padEnd(26),
    `${String(c.party ?? '')}`.padEnd(22),
    String(c.grandTotal ?? c.amount ?? jeTotal(c)).padStart(14),
    `  by ${a.requestedBy}`,
    who ? `  ${who}` : '',
  ].join(' ');
}

function show(a) {
  const s = contentOf(a);
  const out = [];
  out.push(`${a.id}  ${a.schemaName} ${a.name}  status=${a.status}  effective=${a.effectiveStatus}  current=${a.current}`);
  out.push(
    a.action === 'cancel'
      ? 'ACTION: CANCEL this posted document. Approving writes reversing ledger entries for everything below.'
      : 'action: post this draft to the ledger'
  );
  out.push(`requested by ${a.requestedBy} at ${a.requestedAt}: ${a.requestReason}`);
  if (a.decision) {
    out.push(
      `decision: ${a.decision.decision} by ${a.decision.approverId} (${a.decision.approverKind}) at ${a.decision.decidedAt}: ${a.decision.reason}  signature ${a.decision.signatureValid ? 'valid' : 'INVALID'}`
    );
  }
  if (a.posted) out.push(`${a.action === 'cancel' ? 'cancelled' : 'posted'} at ${a.posted.at} by ${a.posted.by}`);
  out.push(`content hash ${a.contentHash}${a.current ? '' : `  (document as it would post now: ${a.currentContentHash ?? 'missing'})`}`);
  if (a.snapshotValid === false) {
    out.push('WARNING: the content below does NOT hash to the content hash; this approval row was changed outside Pacioli. Do not approve.');
  }
  out.push('');
  if (a.schemaName === 'Payment') {
    out.push(`${s.paymentType} ${s.amount} ${s.currency ?? ''}  party ${s.party}  date ${s.date}  method ${s.paymentMethod}`);
    out.push(`from ${s.account} → to ${s.paymentAccount}`);
    for (const f of s.for ?? []) out.push(`  against ${f.referenceType} ${f.referenceName}: ${f.amount}`);
  } else if (a.schemaName === 'JournalEntry') {
    out.push(`${s.entryType}  date ${s.date}  reference ${s.referenceNumber ?? '-'}${s.referenceDate ? ` (${s.referenceDate})` : ''}`);
    if (s.userRemark) out.push(`remark: ${s.userRemark}`);
    for (const r of s.accounts ?? []) {
      out.push(`  ${String(r.account).padEnd(32)} debit ${String(r.debit).padStart(14)}  credit ${String(r.credit).padStart(14)}`);
    }
  } else {
    out.push(`party ${s.party}  date ${s.date}  account ${s.account}  currency ${s.currency ?? ''}`);
    for (const it of s.items ?? []) {
      out.push(`  ${String(it.item).padEnd(28)} ${String(it.quantity).padStart(6)} × ${String(it.rate).padStart(12)} = ${String(it.amount).padStart(14)}  tax ${it.tax ?? '-'}  → ${it.account}`);
    }
    out.push(`  net ${s.netTotal}`);
    for (const t of s.taxes ?? []) out.push(`  tax ${t.account} @ ${t.rate}%: ${t.amount}`);
    out.push(`  grand total ${s.grandTotal}`);
  }
  return out.join('\n');
}

async function main() {
  if (command === 'list') {
    const params = new URLSearchParams();
    if (flags.status) params.set('status', flags.status);
    else if (!flags.all) params.set('status', 'pending');
    const res = await call('GET', `/api/approvals?${params}`);
    if (flags.json) return console.log(JSON.stringify(res, null, 2));
    if (!res.approvals.length) return console.log('No approvals.');
    for (const a of res.approvals) console.log(line(a));
    return;
  }

  if (!id) die(USAGE);

  if (command === 'show') {
    const res = await call('GET', `/api/approvals/${encodeURIComponent(id)}`);
    return console.log(flags.json ? JSON.stringify(res, null, 2) : show(res.approval));
  }

  if (command === 'approve' || command === 'reject') {
    if (typeof flags.reason !== 'string' || !flags.reason.trim()) die('--reason "<why>" is required');
    const approverId = String(flags.approver ?? process.env.PACIOLI_APPROVER_ID ?? os.userInfo().username);
    const approverKind = String(flags.kind ?? 'human');
    const res = await call('POST', `/api/approvals/${encodeURIComponent(id)}/decide`, {
      decision: command,
      approverId,
      approverKind,
      reason: flags.reason,
    });
    console.log(show(res.approval));
    console.log(`\n${res.replayed ? 'Already decided (no change)' : `Recorded: ${command} by ${approverId} (${approverKind})`}.`);
    return;
  }

  die(USAGE);
}

await main();
