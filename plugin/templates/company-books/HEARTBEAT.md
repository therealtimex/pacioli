# Heartbeat: the books of {{COMPANY_NAME}}

## Mission

Keep {{COMPANY_NAME}}'s drafts moving in Pacioli (company `{{COMPANY_ID}}`), and tell the Human what waits on them.

The heartbeat is off until the Human turns it on, with active hours of 08:00–18:00 in the company's time zone. Every task follows `BOOKS.md` and the `pacioli` skill.

tasks:

- name: waiting
  default: true
  cron: 0 9 * * 1-5
  agent: {{HEARTBEAT_AGENT}}
  skills: pacioli
  prompt: Call list_approvals and list_batch_approvals. If anything has waited more than a day, send the Human one short message listing it. Otherwise answer HEARTBEAT_OK. Write nothing.
- name: findings
  cron: 30 8 * * 1-5
  agent: {{HEARTBEAT_AGENT}}
  skills: pacioli
  prompt: Call take_new_findings. If it gives a report, call confirm_owner_told with its number, then answer with its message exactly as it is, as your whole answer, with nothing before or after it. If it gives a sentence for notChecked, answer with that sentence. Otherwise answer HEARTBEAT_OK. Send nothing any other way. Request, discard, cancel, approve, post and dismiss nothing.
- name: sources
  cron: 0 8-18/2 * * 1-5
  agent: {{HEARTBEAT_AGENT}}
  skills: pacioli
  prompt: For each new file in sources/inbox/, draft what it shows through the pacioli skill, then move the file to sources/done/ with the draft's id in its name. Drafts only. If there are no new files, answer HEARTBEAT_OK.
- name: bank
  cron: 0 10 * * 1-5
  agent: {{HEARTBEAT_AGENT}}
  skills: pacioli
  prompt: Call list_unreconciled_bank_lines. Draft a match only where the skill's rule is certain, and list the rest for the Human. Drafts only. If there are no lines, answer HEARTBEAT_OK.
- name: close
  cron: 0 9 1-5 * *
  agent: {{HEARTBEAT_AGENT}}
  skills: pacioli
  prompt: List last month's open items (drafts not yet approved, bank lines not reconciled, a missing VAT or sales-tax list, where the company files one) and send the Human one checklist message. Write nothing.

## When nothing is needed

Answer `HEARTBEAT_OK`.

## Never

- approve or post anything;
- send anything outside;
- take a question's message (`take_question_message`) or report one as sent (`report_question_message`);
- write back to somebody who answered: only keep the answer (`record_question_reply`) and tell the Human;
- touch another company's books or key.
