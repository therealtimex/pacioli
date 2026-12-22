#!/usr/bin/env node
/**
 * yarn approvals — the Human's approver client for a running Pacioli server.
 *
 *   yarn approvals list [--status pending|approved|rejected|superseded] [--all]
 *   yarn approvals show <APR-id>
 *   yarn approvals approve <APR-id> --reason "<why>" [--approver <id>] [--kind human|delegate]
 *   yarn approvals reject  <APR-id> --reason "<why>" [--approver <id>] [--kind human|delegate]
 *
 * A batch id (APB-0001) works with show, approve and reject: the batch is
 * shown as its summary (documents, debit and credit per account, date range,
 * batch hash); `show APB-0001 --items` lists every document.
 *
 * Needs the approver token the server runs with: PACIOLI_APPROVER_TOKEN, else
 * the file PACIOLI_APPROVER_TOKEN_FILE, else <PACIOLI_DATA_DIR or ~/.pacioli>/approver.token
 * (created by the Local App launcher, local-app/start.js).
 * Server: --base-url, else PACIOLI_URL, else http://127.0.0.1:$PACIOLI_PORT (default 7430).
 * Company (#46): --company <id> works on a further company of the same
 * installation: its approver token is read from
 * <PACIOLI_DATA_DIR or ~/.pacioli>/companies/<id>/approver.token (the env
 * token is the installation's own company's, main's), and every request
 * says X-Pacioli-Company: <id>, which the server checks against the token.
 * Without --company (or with --company main) it is main, as before.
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
  yarn approvals show <APR-id|APB-id> [--items] [--json]
  yarn approvals approve <APR-id|APB-id> --reason "<why>" [--approver <id>] [--kind human|delegate]
  yarn approvals reject  <APR-id|APB-id> --reason "<why>" [--approver <id>] [--kind human|delegate]
  any command: [--company <id>]  a further company of this installation (default: main)
env: PACIOLI_APPROVER_TOKEN or PACIOLI_APPROVER_TOKEN_FILE (default ~/.pacioli/approver.token), PACIOLI_URL or PACIOLI_PORT, PACIOLI_APPROVER_ID, PACIOLI_DATA_DIR`;

function die(message, code = 1) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

const { positional, flags } = parseArgs(process.argv.slice(2));
const [command, id] = positional;
if (!command || flags.help) die(USAGE, command ? 0 : 1);

const dataDir = () => process.env.PACIOLI_DATA_DIR?.trim() || path.join(os.homedir(), '.pacioli');

// #46: which company (an id as the server's folders have them; main is the
// installation's own company, today's file).
const company = flags.company === undefined ? 'main' : String(flags.company);
if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(company))
  die(`--company: a company id (lowercase letters, digits and hyphens, at most 40), not "${company}"\n` + USAGE);

function readToken() {
  if (company !== 'main') {
    // A further company's own token, made with it (POST /api/companies).
    const file = path.join(dataDir(), 'companies', company, 'approver.token');
    try {
      return fs.readFileSync(file, 'utf8').trim();
    } catch {
      die(`No approver token for company ${company}: ${file} can't be read. Is the id right, and PACIOLI_DATA_DIR the installation's data folder?`);
    }
  }
  const fromEnv = process.env.PACIOLI_APPROVER_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  const file =
    process.env.PACIOLI_APPROVER_TOKEN_FILE?.trim() ||
    path.join(dataDir(), 'approver.token');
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
        // #46: the server checks it names the token's company.
        ...(flags.company !== undefined ? { 'x-pacioli-company': company } : {}),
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

// A cancel's and (#53) a confirm's snapshot is { action, document: <content> }.
const contentOf = (a) => (a.action === 'cancel' || a.action === 'confirm' ? a.snapshot?.document : a.snapshot) ?? {};
const actionLabel = (a) => (a.action === 'cancel' ? 'CANCEL' : a.action === 'confirm' ? 'confirm' : 'post');

// #42 P4: a line's or posting row's cost centre and project, when set.
const dims = (r) =>
  [r.costCenter ? `cost centre ${r.costCenter}` : null, r.project ? `project ${r.project}` : null]
    .filter(Boolean)
    .map((x) => `  ${x}`)
    .join('');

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

/**
 * #87 (lead r164): what the signature check says, in words. A decision
 * signed with an earlier approver key (or none recorded) can't be checked
 * with today's: it is not said as INVALID, and it posts nothing.
 */
function signatureText(d) {
  switch (d.signatureCheck) {
    case 'valid':
      return 'valid';
    case 'invalid':
      return 'INVALID';
    case 'earlierKey':
      return "not checked: decided with an earlier approver key, replaced since (approve it again to post)";
    case 'noKey':
      return "not checked: no approver key recorded with it (approve it again to post)";
    default:
      // A server before #87 gives signatureValid only.
      return d.signatureValid === true ? 'valid' : d.signatureValid === false ? 'INVALID' : 'not checked';
  }
}

// Task ac1 (#245): a payment with a write-off is named by the money that
// moved; its amount is the debt it settles.
const offWords = (p) =>
  p ? `  (${p.writtenOff} written off, ${p.settled} settled)` : '';

function line(a) {
  const c = contentOf(a);
  const who = a.decision ? `${a.decision.decision} by ${a.decision.approverId} (${a.decision.approverKind})` : '';
  return [
    a.id.padEnd(9),
    a.effectiveStatus.padEnd(10),
    actionLabel(a).padEnd(6),
    `${a.schemaName} ${a.name}`.padEnd(26),
    `${String(c.party ?? '')}`.padEnd(22),
    String(a.overview?.payment?.moved ?? c.grandTotal ?? c.amount ?? jeTotal(c)).padStart(14),
    `${offWords(a.overview?.payment)}  by ${a.requestedBy}`,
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
      : a.action === 'confirm'
      ? `action: confirm this purchase order (posts nothing); its total in the company currency is ${a.snapshot?.document?.companyTotal ?? 'unknown'}`
      : 'action: post this draft to the ledger'
  );
  out.push(`requested by ${a.requestedBy} at ${a.requestedAt}: ${a.requestReason}`);
  if (a.decision) {
    out.push(
      `decision: ${a.decision.decision} by ${a.decision.approverId} (${a.decision.approverKind}) at ${a.decision.decidedAt}: ${a.decision.reason}  signature ${signatureText(a.decision)}`
    );
  }
  if (a.posted) out.push(`${a.action === 'cancel' ? 'cancelled' : a.action === 'confirm' ? 'confirmed' : 'posted'} at ${a.posted.at} by ${a.posted.by}`);
  if (a.unused) out.push(`unused: ${a.unused.message}`);
  out.push(`content hash ${a.contentHash}${a.current ? '' : `  (document as it would post now: ${a.currentContentHash ?? 'missing'})`}`);
  if (a.snapshotValid === false) {
    out.push('WARNING: the content below does NOT hash to the content hash; this approval row was changed outside Pacioli. Do not approve.');
  }
  out.push('');
  if (a.schemaName === 'Payment') {
    const p = a.overview?.payment;
    const figures = p
      ? `${p.moved} ${s.currency ?? ''}${offWords(p)}`
      : `${s.amount} ${s.currency ?? ''}`;
    out.push(`${s.paymentType} ${figures}  party ${s.party}  date ${s.date}  method ${s.paymentMethod}`);
    out.push(`from ${s.account} → to ${s.paymentAccount}`);
    for (const f of s.for ?? []) out.push(`  against ${f.referenceType} ${f.referenceName}: ${f.amount}`);
  } else if (a.schemaName === 'JournalEntry') {
    out.push(`${s.entryType}  date ${s.date}  reference ${s.referenceNumber ?? '-'}${s.referenceDate ? ` (${s.referenceDate})` : ''}`);
    if (s.userRemark) out.push(`remark: ${s.userRemark}`);
    for (const r of s.accounts ?? []) {
      out.push(
        `  ${String(r.account).padEnd(32)} debit ${String(r.debit).padStart(14)}  credit ${String(r.credit).padStart(14)}${r.isExchangeDifference ? '  (exchange difference, generated)' : ''}`
      );
      // A line's party, and the invoice it settles (Spike 06 WP10).
      const last = out.length - 1;
      if (r.party) out[last] += `  party ${r.party}`;
      if (r.referenceName) {
        out[last] += `  settles ${r.referenceType} ${r.referenceName}`;
      }
      out[last] += dims(r);
    }
    if (a.imbalance) {
      out.push(
        `WARNING: debit ${a.imbalance.debit} and credit ${a.imbalance.credit} differ; this entry cannot be posted. Do not approve.${a.imbalance.cause ? ` Cause: ${a.imbalance.cause}.` : ''}`
      );
    }
  } else {
    out.push(`party ${s.party}  date ${s.date}  account ${s.account}  currency ${s.currency ?? ''}`);
    for (const it of s.items ?? []) {
      out.push(`  ${String(it.item).padEnd(28)} ${String(it.quantity).padStart(6)} × ${String(it.rate).padStart(12)} = ${String(it.amount).padStart(14)}  tax ${it.tax ?? '-'}  → ${it.account}${dims(it)}`);
    }
    out.push(`  net ${s.netTotal}`);
    for (const t of s.taxes ?? []) out.push(`  tax ${t.account} @ ${t.rate}%: ${t.amount}`);
    out.push(`  grand total ${s.grandTotal}`);
  }
  // #42 P4: when what it posts is split by cost centre or project, each
  // row, so the split approved is the split shown.
  if ((a.posting ?? []).some((r) => r.costCenter || r.project)) {
    out.push('posts:');
    for (const r of a.posting) {
      out.push(
        `  ${String(r.account).padEnd(32)} debit ${String(r.debit).padStart(14)}  credit ${String(r.credit).padStart(14)}${r.party ? `  party ${r.party}` : ''}${dims(r)}`
      );
    }
  }
  return out.join('\n');
}

const isBatch = (id) => /^APB-\d+$/.test(id);

function batchLine(b) {
  const who = b.decision ? `${b.decision.decision} by ${b.decision.approverId} (${b.decision.approverKind})` : '';
  const kinds = Object.entries(b.summary.bySchema).map(([k, n]) => `${n} ${k}`).join(', ');
  return [
    b.id.padEnd(9),
    b.effectiveStatus.padEnd(13),
    'BATCH ',
    `${kinds}`.padEnd(48),
    `${b.summary.dateRange.from ?? ''}..${b.summary.dateRange.to ?? ''}`.padEnd(22),
    `  by ${b.requestedBy}`,
    who ? `  ${who}` : '',
  ].join(' ');
}

function showBatch(b) {
  const out = [];
  out.push(`${b.id}  BATCH of ${b.documents} documents  status=${b.status}  effective=${b.effectiveStatus}  posted ${b.posted}/${b.documents}`);
  out.push('action: post every document below to the ledger, each exactly as listed when requested');
  out.push(`requested by ${b.requestedBy} at ${b.requestedAt}: ${b.requestReason}`);
  if (b.decision) {
    out.push(
      `decision: ${b.decision.decision} by ${b.decision.approverId} (${b.decision.approverKind}) at ${b.decision.decidedAt}: ${b.decision.reason}  signature ${signatureText(b.decision)}`
    );
  }
  out.push(`batch hash ${b.batchHash}`);
  if (!b.integrity.ok) out.push(`WARNING: ${b.integrity.problem}. Do not approve.`);
  if (b.notCurrent?.length) {
    out.push(`WARNING: ${b.notCurrent.length} documents changed since the request; approving will be refused:`);
    for (const n of b.notCurrent.slice(0, 10)) out.push(`  ${n.schemaName} ${n.name}: ${n.status}`);
  }
  const sm = b.summary;
  out.push('');
  out.push(`documents: ${Object.entries(sm.bySchema).map(([k, n]) => `${n} ${k}`).join(', ')}   dates ${sm.dateRange.from} .. ${sm.dateRange.to}`);
  out.push(`${'account'.padEnd(40)} ${'debit'.padStart(20)} ${'credit'.padStart(20)}`);
  for (const a of sm.accounts) out.push(`${String(a.account).padEnd(40)} ${a.debit.padStart(20)} ${a.credit.padStart(20)}`);
  out.push(`${'total'.padEnd(40)} ${sm.totals.debit.padStart(20)} ${sm.totals.credit.padStart(20)}`);
  if (sm.balanced === false) out.push('WARNING: total debit and total credit differ.');
  if (sm.unbalanced?.length) {
    out.push(`WARNING: ${sm.unbalanced.length} journal entries do not balance and cannot be posted. Do not approve; reject and have them drafted again:`);
    for (const u of sm.unbalanced.slice(0, 10)) {
      out.push(`  ${u.schemaName} ${u.name}: debit ${u.debit}, credit ${u.credit}${u.cause ? ` (${u.cause})` : ''}`);
    }
  }
  if (sm.settles?.length) {
    out.push(`settles ${sm.settles.length} invoices from amounts on account:`);
    for (const x of sm.settles.slice(0, 20)) {
      const party = x.party ? ` (${x.party})` : '';
      out.push(
        `  ${x.name}: ${x.invoice.schemaName} ${x.invoice.name}${party} ${x.amount}`
      );
    }
  }
  if (sm.partial.length) {
    out.push(`note: ${sm.partial.length} documents are summarised in part:`);
    for (const p of sm.partial.slice(0, 10)) out.push(`  ${p.schemaName} ${p.name}: ${p.note}`);
  }
  if (b.items) {
    out.push('');
    for (const i of b.items) {
      out.push(`  ${String(i.position).padStart(5)}  ${i.schemaName} ${i.name}  ${i.contentHash.slice(0, 16)}…${i.posted ? `  posted ${i.posted.at}` : ''}`);
    }
  }
  return out.join('\n');
}

async function main() {
  if (command === 'list') {
    const params = new URLSearchParams();
    if (flags.status) params.set('status', flags.status);
    else if (!flags.all) params.set('status', 'pending');
    const res = await call('GET', `/api/approvals?${params}`);
    params.set('kind', 'batch');
    const batches = await call('GET', `/api/approvals?${params}`);
    if (flags.json) return console.log(JSON.stringify({ ...res, batches: batches.batches }, null, 2));
    if (!res.approvals.length && !batches.batches.length) return console.log('No approvals.');
    for (const b of batches.batches) console.log(batchLine(b));
    for (const a of res.approvals) console.log(line(a));
    return;
  }

  if (!id) die(USAGE);

  if (command === 'show' && isBatch(id)) {
    const res = await call('GET', `/api/approvals/${encodeURIComponent(id)}${flags.items ? '?items=1' : ''}`);
    return console.log(flags.json ? JSON.stringify(res, null, 2) : showBatch(res.batch));
  }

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
    console.log(isBatch(id) ? showBatch(res.batch) : show(res.approval));
    console.log(`\n${res.replayed ? 'Already decided (no change)' : `Recorded: ${command} by ${approverId} (${approverKind})`}.`);
    return;
  }

  die(USAGE);
}

await main();
