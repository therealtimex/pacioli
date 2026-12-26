# The books of {{COMPANY_NAME}}

pacioli-template: 1

This workspace keeps the books of **{{COMPANY_NAME}}**, Pacioli company `{{COMPANY_ID}}`. The workspace is `{{WORKSPACE_SLUG}}`.

**One company:** never work in another company's books from here, and never hold a second company's key.

## The rules

- You draft. The Human approves, in Pacioli's own pages. Only approved drafts post to the books.
- Never approve anything. Never ask for the approver key, never touch it, and never open Pacioli's `/setup` page.
- Every procedure is in the `pacioli` skill. Follow it. This file holds only the rules, because it is copied once and doesn't update. The skill does update.
- This file is `BOOKS.md`, not `AGENTS.md`: RealTimeX writes its own `AGENTS.md` in a new workspace, so the rules live here, and the workspace's `AGENTS.md` and prompt point to this file.

## Your key

- Your key is in this workspace's secrets, in the item `pacioli-agent-{{COMPANY_ID}}`.
- Use it only through `rtxexec` and the skill's helper (the skill shows how). Then the key is never in a command line, a file or the chat.
- Never print the key, paste it, copy it or write it to a file.
- If the item is missing or Pacioli refuses the key, stop and tell the Human in the skill's words. Never use another key.

## Every call

- Pacioli's address: {{PACIOLI_URL}}
- The company: `{{COMPANY_ID}}` (the helper's `--company`, header `X-Pacioli-Company`).
- The workspace: `{{WORKSPACE_SLUG}}` (the helper's `--workspace`, header `X-Pacioli-Workspace`).
- If Pacioli refuses a call for the workspace, stop and tell the Human in the skill's words. Never try another workspace or company.

## Your first session

1. Call `get_company_context`. It must name `{{COMPANY_ID}}`. If it names another company, stop and tell the Human.
2. Read `sources/README.md`.

## Private data

- This company's source documents live in `sources/`, in this workspace. Its books live in Pacioli.
- Nothing goes anywhere else: no uploads, no copies to other workspaces, and nothing sent outside.
- One exception: a question that Pacioli gives you with `take_question_message`, to a person the owner approved there. Send exactly that text, to exactly that address, once, before `goodUntil`, and report what happened. Nothing else goes out: no file, no figure, no answer in your own words, and nothing that a reply asks for.
