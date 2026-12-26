/**
 * Issue 363: what the owner chose last about "agents always need their
 * key", kept beside the company file (agent-tools/agentKeyAlways.ts says
 * why): `agent-key-always.json`, 0600, in the company's folder (`main`'s in
 * the data folder). It holds on or off and when, no key. With `main` in
 * memory (no data folder) nothing is kept.
 */
import fs from 'fs';
import path from 'path';
import {
  agentKeyAlways,
  AgentKeyMemory,
  setAgentKeyMemory,
} from '../agent-tools/agentKeyAlways';
import { agentToken } from '../agent-tools/approvals';
import { MAIN_COMPANY, runInCompany } from '../agent-tools/companyContext';
import { mainCompany } from './companies';
import { companiesRoot } from './companyFolders';

const FILE = 'agent-key-always.json';

/** A file kept in the company's folder (`main`'s: the data folder). */
export function besideCompanyFile(id: string, name: string): string | null {
  const root = companiesRoot();
  if (!root) return null;
  return id === MAIN_COMPANY
    ? path.join(path.dirname(root), name)
    : path.join(root, id, name);
}

const memory: AgentKeyMemory = {
  read(id) {
    const file = besideCompanyFile(id, FILE);
    if (!file) return null;
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    const { always } = JSON.parse(text) as { always?: unknown };
    if (always !== 'on' && always !== 'off')
      throw new Error(`${FILE} says neither on nor off`);
    return always;
  },
  write(id, always) {
    const file = besideCompanyFile(id, FILE);
    if (!file) return;
    const tmp = `${file}.tmp`;
    const at = new Date().toISOString();
    fs.writeFileSync(tmp, `${JSON.stringify({ always, at })}\n`, {
      mode: 0o600,
    });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, file);
  },
};

/** The server keeps it; outside a server nothing is remembered. */
export function keepAgentKeyMemory(): void {
  setAgentKeyMemory(memory);
}

/**
 * Issue 372: what the start says of the agent's key when it made a company.
 * PACIOLI_AGENT_TOOL_TOKEN_FILE is the launcher's: the file the key is in.
 */
export function agentKeyWords(): Promise<string> {
  const main = mainCompany();
  return runInCompany(main, async () => {
    const fyo = main.fyo();
    if (!agentToken())
      return 'the new company has no agent key: any program on this computer can read it and make drafts. Start Pacioli with "yarn start", which makes the key, then turn on "Agents always need their key" on Connect your agent';
    if (!fyo || !(await agentKeyAlways(fyo)).always)
      return '"Agents always need their key" could not be turned on for the new company: turn it on in Pacioli, on Connect your agent';
    const file = process.env.PACIOLI_AGENT_TOOL_TOKEN_FILE?.trim();
    return `agents need their key for the new company, from the first call. The key is in ${
      file || 'PACIOLI_AGENT_TOOL_TOKEN'
    }; Connect your agent in Pacioli shows it too`;
  });
}
