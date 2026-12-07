#!/usr/bin/env node
/**
 * Pacioli (#83): call one agent tool with the company's agent key, without
 * the key ever being on a command line or in a file.
 *
 *   rtxexec --env PACIOLI_AGENT_TOOL_TOKEN=secret://pacioli-agent-<company id> -- \
 *     node <skill>/scripts/pacioli-call.js <tool> [input.json | -] \
 *       [--url http://127.0.0.1:<port>] [--company <id>] [--workspace <slug>]
 *
 *   ... node <skill>/scripts/pacioli-call.js --manifest [--url …] [--company …] [--workspace …]
 *
 * - `--manifest` (tools r115) reads the tool manifest (GET /api/agent-tools)
 *   with the key, in place of a tool call: no tool and no input with it.
 * - The key comes only from PACIOLI_AGENT_TOOL_TOKEN (rtxexec puts the
 *   secret there). There is no option for it.
 * - The input is a JSON file, `-` for standard input, or nothing for `{}`.
 * - `--company` sends X-Pacioli-Company and `--workspace` sends
 *   X-Pacioli-Workspace. Each can also come from PACIOLI_COMPANY and
 *   PACIOLI_WORKSPACE. `--url` (or PACIOLI_URL) is the app's address,
 *   http://127.0.0.1:7430 if not given. Pacioli is a Local App on this
 *   computer, so the key goes only to 127.0.0.1, localhost or ::1: any other
 *   host exits 2 before a connection is made (agent-dev r154 2b).
 * - Prints the answer's body, all of it, then ends (agent-dev r154 2a: an
 *   exit straight after a write to a pipe cut a large answer off). Exits 0
 *   when the call succeeded, 1 when it was refused or failed, and 2 when the
 *   command itself is wrong. The key never appears in what it prints.
 *
 * CommonJS, so that the host's plugin validator reads it as it reads plugin
 * code; it is a command the agent runs, not plugin code the host loads.
 */
// realtimex-plugin-validator: allow-process-env -- a command run under rtxexec, which hands it the workspace's secret in PACIOLI_AGENT_TOOL_TOKEN; no plugin configuration is read here
'use strict';
const fs = require('fs');

// Read first, so that every message can mask it (agent-dev r154 2c).
const key = (process.env.PACIOLI_AGENT_TOOL_TOKEN ?? '').trim();
const mask = (text) =>
  key ? String(text).split(key).join('[agent key]') : String(text);
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

function usage(message) {
  process.stderr.write(
    `pacioli-call: ${mask(message)}\n` +
      'usage: rtxexec --env PACIOLI_AGENT_TOOL_TOKEN=secret://<item> -- node pacioli-call.js <tool> [input.json | -] [--url <url>] [--company <id>] [--workspace <slug>]\n' +
      '       rtxexec --env PACIOLI_AGENT_TOOL_TOKEN=secret://<item> -- node pacioli-call.js --manifest [--url <url>] [--company <id>] [--workspace <slug>]\n'
  );
  process.exit(2);
}

const args = process.argv.slice(2);
const options = {
  url: process.env.PACIOLI_URL || 'http://127.0.0.1:7430',
  company: process.env.PACIOLI_COMPANY || '',
  workspace: process.env.PACIOLI_WORKSPACE || '',
};
const positional = [];
let manifest = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const name = /^--(url|company|workspace)$/.exec(a)?.[1];
  if (a === '--manifest') {
    manifest = true;
  } else if (name) {
    if (i + 1 >= args.length) usage(`${a} needs a value`);
    options[name] = args[++i];
  } else if (a.startsWith('--')) {
    usage(
      `unknown option ${a} (the key is never an option: rtxexec puts it in PACIOLI_AGENT_TOOL_TOKEN)`
    );
  } else {
    positional.push(a);
  }
}
const [tool, inputFrom] = positional;
if (manifest) {
  if (positional.length)
    usage('--manifest reads the tool manifest: name no tool and no input');
} else if (!tool || !/^[a-z][a-z0-9_]*$/.test(tool) || positional.length > 2)
  usage(
    'name one tool (lowercase letters, digits and _), and at most one input, or --manifest'
  );
let base;
try {
  base = new URL(options.url);
} catch {
  usage(`--url isn't an address: ${options.url}`);
}
if (base.protocol !== 'http:' && base.protocol !== 'https:')
  usage('--url must be http or https');
if (!LOOPBACK.has(base.hostname))
  usage(
    `--url must be Pacioli on this computer (127.0.0.1, localhost or ::1), not ${base.hostname}: the key goes nowhere else`
  );

if (!key)
  usage(
    'PACIOLI_AGENT_TOOL_TOKEN is empty: run this through rtxexec --env PACIOLI_AGENT_TOOL_TOKEN=secret://<item>, with the item the Human named'
  );

let body = '{}';
if (inputFrom) {
  try {
    body = fs.readFileSync(inputFrom === '-' ? 0 : inputFrom, 'utf8');
    JSON.parse(body);
  } catch (e) {
    usage(`the input isn't a JSON file: ${e.message}`);
  }
}

const headers = { authorization: `Bearer ${key}` };
if (!manifest) headers['content-type'] = 'application/json';
if (options.company) headers['x-pacioli-company'] = options.company.trim();
if (options.workspace)
  headers['x-pacioli-workspace'] = options.workspace.trim();

// A reader that stops early (| head) closes the pipe: that is not a failed
// call, so no stack trace for it (verifier r76 note 1). A reader started by
// another program (RealTimeX, a Node script) may hold a socket rather than a
// pipe; on macOS its close comes as ENOTCONN or ECONNRESET, not EPIPE.
const READER_GONE = new Set(['EPIPE', 'ENOTCONN', 'ECONNRESET']);
process.stdout.on('error', (e) => {
  if (e && READER_GONE.has(e.code)) return;
  process.exitCode = 1;
  process.stderr.write(`pacioli-call: ${mask(e && e.message)}\n`);
});

async function call() {
  try {
    // A redirect is never followed: the key stays at the address checked
    // above (verifier r76 note 2). Pacioli's agent tools never redirect.
    const res = await fetch(
      new URL(
        manifest ? '/api/agent-tools' : `/api/agent-tools/${tool}`,
        base
      ).toString(),
      manifest
        ? { method: 'GET', headers, redirect: 'manual' }
        : { method: 'POST', headers, body, redirect: 'manual' }
    );
    if (res.status >= 300 && res.status < 400) {
      process.exitCode = 1;
      process.stderr.write(
        `pacioli-call: ${base.origin} answered with a redirect (${res.status}), which isn't Pacioli: nothing more was sent\n`
      );
      return;
    }
    const text = await res.text();
    let ok = res.ok;
    try {
      ok = ok && JSON.parse(text).success !== false;
    } catch {
      // not JSON: the status decides
    }
    // No process.exit() here: it would drop what a pipe hasn't taken yet.
    process.exitCode = ok ? 0 : 1;
    process.stdout.write(`${mask(text)}\n`);
  } catch (e) {
    process.exitCode = 1;
    process.stderr.write(`pacioli-call: ${mask(e.message ?? e)}\n`);
  }
}
void call();
