#!/usr/bin/env node
/**
 * Pacioli (#83): call one agent tool with the company's agent key, without
 * the key ever being on a command line or in a file.
 *
 *   rtxexec --env PACIOLI_AGENT_TOOL_TOKEN=secret://pacioli-agent-<company id> -- \
 *     node <skill>/scripts/pacioli-call.mjs <tool> [input.json | -] \
 *       [--url http://127.0.0.1:<port>] [--company <id>] [--workspace <slug>]
 *
 * - The key comes only from PACIOLI_AGENT_TOOL_TOKEN (rtxexec puts the
 *   secret there). There is no option for it.
 * - The input is a JSON file, `-` for standard input, or nothing for `{}`.
 * - `--company` sends X-Pacioli-Company and `--workspace` sends
 *   X-Pacioli-Workspace. Each can also come from PACIOLI_COMPANY and
 *   PACIOLI_WORKSPACE. `--url` (or PACIOLI_URL) is the app's address,
 *   http://127.0.0.1:7430 if not given.
 * - Prints the answer's body. Exits 0 when the call succeeded, 1 when it was
 *   refused or failed, and 2 when the command itself is wrong. The key never
 *   appears in what it prints.
 */
import fs from 'fs';

function usage(message) {
  process.stderr.write(
    `pacioli-call: ${message}\n` +
      'usage: rtxexec --env PACIOLI_AGENT_TOOL_TOKEN=secret://<item> -- node pacioli-call.mjs <tool> [input.json | -] [--url <url>] [--company <id>] [--workspace <slug>]\n'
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
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const name = /^--(url|company|workspace)$/.exec(a)?.[1];
  if (name) {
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
if (!tool || !/^[a-z][a-z0-9_]*$/.test(tool) || positional.length > 2)
  usage(
    'name one tool (lowercase letters, digits and _), and at most one input'
  );
let base;
try {
  base = new URL(options.url);
} catch {
  usage(`--url isn't an address: ${options.url}`);
}
if (base.protocol !== 'http:' && base.protocol !== 'https:')
  usage('--url must be http or https');

const key = (process.env.PACIOLI_AGENT_TOOL_TOKEN ?? '').trim();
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

const mask = (text) => text.split(key).join('[agent key]');
const headers = {
  'content-type': 'application/json',
  authorization: `Bearer ${key}`,
};
if (options.company) headers['x-pacioli-company'] = options.company.trim();
if (options.workspace)
  headers['x-pacioli-workspace'] = options.workspace.trim();

try {
  const res = await fetch(
    new URL(`/api/agent-tools/${tool}`, base).toString(),
    { method: 'POST', headers, body }
  );
  const text = await res.text();
  process.stdout.write(`${mask(text)}\n`);
  let ok = res.ok;
  try {
    ok = ok && JSON.parse(text).success !== false;
  } catch {
    // not JSON: the status decides
  }
  process.exit(ok ? 0 : 1);
} catch (e) {
  process.stderr.write(`pacioli-call: ${mask(String(e.message ?? e))}\n`);
  process.exit(1);
}
