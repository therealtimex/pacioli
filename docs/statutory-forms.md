# Statutory forms (#32)

Many countries prescribe the form of their financial statements: fixed lines, line codes and order. Vietnam's TT133 forms (B01a-DNN, B02-DNN), India's Schedule III, France's Plan Comptable Général and others each have one.

In Pacioli such a form is **data in the regional pack**, evaluated by **one engine**:
- the format: [`regional/forms/types.ts`](../regional/forms/types.ts);
- the registry: [`regional/forms/index.ts`](../regional/forms/index.ts);
- the engine: [`agent-tools/forms/engine.ts`](../agent-tools/forms/engine.ts);
- the checks: [`agent-tools/forms/validate.ts`](../agent-tools/forms/validate.ts).

Agents read forms with `list_statutory_forms` and `get_statutory_form`. The approval UI reads them through `GET /api/view/statutory-forms` and `GET /api/view/statutory-form` ([VIEW.md](../agent-tools/VIEW.md)).

## What the engine reads

A form never reads the ledger its own way:
- **Account lines** take their figures from **`get_trial_balance`**: live rows only (a cancelled document and its reversal drop out), amounts in the company currency, both ends of a period inclusive. The engine asks for it **by party** where a term splits balances per party. For a period form that says so, it leaves **closing entries** out (`excludeClosingEntries`), so a closed year still shows its income and expenses. Those are entries typed "Closing Entry" (`create_draft_closing_entries`) and, with `closingAccounts`, every journal entry with a row on an account the chart uses only to close (TT133's 911). That covers a close posted as ordinary journal entries, monthly or yearly, or imported with the books. A journal entry with a row on a closing account is left out **whole**: right where the account is used only to close (TT133's 911), but a journal entry that mixed a close with an ordinary row would lose that row from the form too, so keep closes in entries of their own. `closingAccounts` is refused without `excludeClosingEntries`, and a code or name that matches no account is refused, naming the field.
- **Statement lines** take a figure from a statement tool's result: `get_profit_and_loss`, `get_balance_sheet`, `get_cash_flow_statement` or `get_changes_in_equity`. So a form can carry those statements' figures (a cash flow form such as Vietnam's B03-DNN can read #28's lines) without computing them again.
- **Formula lines** add and subtract other lines.

## The definition

```ts
{
  id: 'VN-B02-DNN', country: 'Vietnam',
  name: { local: 'Báo cáo kết quả hoạt động kinh doanh (Mẫu số B02-DNN)', en: 'Income statement (form B02-DNN)' },
  basis: 'Thông tư 133/2016/TT-BTC, Phụ lục 1, Mẫu số B02-DNN',
  status: 'preview',              // until a local accountant has reviewed the mapping
  statusNote: '…',
  kind: 'period',                 // 'position': at a date (asOf); 'period': fromDate..toDate
  columns: ['current', 'comparative'],
  columnLabels: { current: { local: 'Năm nay', en: 'This year' }, comparative: { local: 'Năm trước', en: 'Last year' } },
  excludeClosingEntries: true,
  closingAccounts: ['911'],       // journal entries through 911 are closes too
  csvHeaders: { label: 'CHỈ TIÊU', code: 'Mã số', note: 'Thuyết minh' },
  coverage: { rootTypes: ['Income', 'Expense'] },
  appliesTo: { country: 'Vietnam', accountCodes: ['911', '4212'] },
  lines: [
    { code: '01', label: { local: '1. Doanh thu …', en: '1. Revenue …' }, level: 1,
      source: { kind: 'accounts', terms: [{ prefixes: ['511'], measure: 'creditMovement', side: 'net' }] } },
    { code: '10', label: …, source: { kind: 'formula', expression: '01 - 02' } },
    { code: '60', label: …, top: true, source: { kind: 'formula', expression: '50 - 51' } },
    …
  ],
}
```

### Columns

| Kind | Column | Dates |
|---|---|---|
| position (`asOf`) | `current` | at asOf |
| | `opening` | at the day before the fiscal year that contains asOf starts: the previous year's closing (TT133's *Số đầu năm*) |
| | `comparative` | the same date a year earlier (a month's last day stays its last day) |
| period (`fromDate`, `toDate`) | `current` | the period |
| | `comparative` | the same dates a year earlier (*Năm trước*); the period can be at most a year |

A statement line in a position column reads its statement for the fiscal year up to that date. The balance sheet is read at the date.

### Line sources

- **`accounts`:** the sum of its terms. A term chooses accounts by any of the following, with `exclude` code prefixes left out:
  - `prefixes`: codes starting with them (`accountNumber`; `112` takes `1121`, `1122-07`, …). An account with no `accountNumber` (e.g. a bank account created under 112 without a code) is matched by its **nearest numbered ancestor's** code, so it counts where its parent does; its trace shows `accountNumber: null` and `mappedAs: "112"`. Only an account with no numbered ancestor at all is unmapped;
  - `accounts`: exact names, for charts without codes;
  - `groups`: accounts under these groups (by name), at any depth, the group itself included. For charts without codes (India), where a company adds its own accounts under the chart's groups: a bank under "Bank Accounts" lands on the bank line;
  - `rootTypes`.

  `excludeAccounts` leaves out accounts by name, with everything under them (as `exclude` does by code).

  Then it takes:

  | `measure` | from the trial balance |
  |---|---|
  | `balance` | the closing balance (at the column's date, or at the end of its period) |
  | `openingBalance` | the balance at the start of the column's period |
  | `movement` | the period's debits − credits |
  | `debitMovement`, `creditMovement` | the period's gross debits or credits (always positive; side `net`) |

  | `side` | |
  |---|---|
  | `net` | debit − credit, signed |
  | `debit` | only debit amounts, as positive: per account, or per party with `byParty: true` (a receivable's customers who owe) |
  | `credit` | only credit amounts, as positive (its customers who paid in advance) |

  `sign: -1` subtracts the term. Use it for credit-natured lines, such as capital (`net` with sign −1, shown positive), and for contra lines (*), which a form prints in brackets.
- **`formula`:** `"110 + 120 - 124"`, line codes joined by `+` and `-`.
- **`statement`:** `{ statement, path, sign? }`. The path is dotted keys, with `[key=value]` to pick an array element: `netProfit.total`, `equity.profitForPeriod`, `operating.netProfit.total`, `rows[row=profitClosed].amounts.retainedEarnings`.
- **`none`:** a line the form has but Pacioli cannot fill yet, with the reason (B02's line 23, interest within 635). It prints empty.

### Other fields

- **`top`** marks a total no other line refers to (B01a's 200 and 500, B02's 60).
- **`memo`** marks a line shown for information ("of which").
- **`level`** is the display indent.
- **`note`** is the form's notes column (*thuyết minh*), when it prints one.
- **`checks`** declares the ties the form must hold: `{ id, label, lines: [a, b] }`, two lines whose amounts must be equal in every column. B01a declares `assets-equal-sources`, `200 = 500`. A page shows any form's checks from the result, with no rule of its own.

### What the result shows

Every line has:
- its amounts per column;
- its `source` as defined;
- **`trace`**: per column, the accounts (and parties) and amounts it was built from, the formula, or the statement path and value.

So an accountant can check each line's mapping.

The result also gives:
- **`checks`**: each declared tie, as `{ id, label, lines, ties, difference, byColumn }`. `ties` is true when every column ties; `difference` is lines[0] − lines[1] in the current column; `byColumn` gives `{ column, ties, difference }` for each. A check that does not tie usually means an account no line takes: look at `leftOut` and `coverage`;
- **`coverage`** (see below) and **`leftOut`**: the accounts no line takes that have figures in a column, with the figure;
- **`form.status`**: `preview` until a local accountant has reviewed the mapping.

`format: "csv"` gives the form in its own layout and language:
1. a title line (with "PREVIEW" while it is one);
2. the dates and currency;
3. a header (`csvHeaders` and the column labels);
4. one row per line: label, code, note, amounts.

## Checks

**`validateDefinition` (run on every evaluation)** checks that:
- codes are unique;
- the columns fit the kind;
- formulas are well formed, over existing lines, and without cycles;
- every line is reachable (a formula refers to it, or it is `top` or `memo`);
- terms choose accounts;
- a gross measure takes side `net`;
- a position form takes balances only.
- each check names two different lines the form has, and no check id is used twice.

**`coverageOf`** checks the company's chart: the leaf accounts of the form's `coverage.rootTypes` (minus `exclude`) that no term takes (`unmapped`), that two terms take on the same side (`overlapping`, counted twice), or that are taken on one side only (`oneSided`: a both-sided account whose credit balances go nowhere). A both-sided account is mapped twice on purpose: once with side `debit` and once with side `credit`.

## Adding a country's form

1. **Write the definition** in `regional/forms/<country>.ts` (types from `regional/forms/types.ts`). Take each line's code and label from the official form, and its accounts from the official instructions for that code. Keep `status: 'preview'` and a `statusNote` until someone who practises in that country has reviewed it.
2. **Register it** in `regional/forms/index.ts`. Set `appliesTo` (the country, and the account codes, or for a chart without codes the account names, the chart must have), so `list_statutory_forms` says when it applies.
3. **Test it on a synthetic company** with that chart (see `agent-tools/tests/testVnStatutoryForms.spec.ts`):
   - `validateDefinition` returns no issue;
   - the coverage lists only the accounts you expect;
   - the totals tie (assets = liabilities + equity, profit = `get_profit_and_loss`);
   - the lines tie to the trial balance;
   - the comparative columns equal the prior period's current ones;
   - the CSV's layout is pinned.
4. **Document what is not filled** (lines with source `none`) and what the review must confirm.

The engine's own behaviour is tested on synthetic forms that use every source kind (`agent-tools/tests/testFormEngine.spec.ts`).

## Vietnam: B01a-DNN and B02-DNN (#27), preview

`regional/forms/vnTT133.ts`, for a TT133 chart (with 911 and 4212):
- **B01a-DNN** (*Báo cáo tình hình tài chính*, at a date: *Số cuối năm*, *Số đầu năm*):
  - lines 110 to 500, with each line's accounts from the circular's instructions;
  - 131 and 331 are split by sign **per party**, and 333, 334, 338 and 1388 per account (a customer who paid in advance is 312, not less receivable). The core takes a party only on receivable and payable accounts, so 1388, 338 and 334 balances on both sides are split by sub-account: keep one per object where that matters;
  - contra lines (*) are negative;
  - **417** = 421 + 911 + the profit not yet closed (until `create_draft_closing_entries`), so it is the same before and after the year is closed.
- **B02-DNN** (*Báo cáo kết quả hoạt động kinh doanh*, for a period: *Năm nay*, *Năm trước*):
  - lines 01 to 60. Revenue (01) is 511's gross credits and deductions (02) its gross debits, both **without closing entries**: those typed "Closing Entry", and every journal entry through 911 (`closingAccounts`), so a hand-made or imported kết chuyển does not turn into deductions and costs;
  - 60 equals `get_profit_and_loss`;
  - **line 23** (interest within 635) is empty: TT133 has no interest sub-account to read it from.
- **Coverage on the TT133 chart:**
  - B01a takes every account;
  - B02 leaves 611 and 631 (periodic inventory) unmapped: TT133 transfers them to inventory or 632 at the period end, rather than reporting them.
- **Not built yet:** the signature block, the notes (B09-DNN), F01-DNN beyond `get_trial_balance_tt133`, the HTKK/eTax XML, and B03-DNN (it can read #28's cash flow lines through `statement` sources).
- **Status: preview, needs local review.** The accountant's review goes through the Human.

## India: Schedule III, Division I (#33), preview

`regional/forms/inScheduleIII.ts`, for the India chart of accounts (its root groups "Application of Funds (Assets)" and "Source of Funds (Liabilities)"). The chart has no codes, so every line chooses accounts by **group**; line codes follow the schedule's numbering (`I.1.a` is I (1)(a)).

- **`IN-SCH3-BS`, the balance sheet** (at a date: the current and the previous reporting period's end):
  - I. Equity and liabilities: shareholders' funds (share capital from "Shareholders Funds"; reserves and surplus from the rest of "Capital Account", any Equity account and the profit not yet closed), non-current liabilities, current liabilities;
  - II. Assets: non-current (property, plant and equipment net of accumulated depreciation, investments, long-term loans and advances), current (inventories, trade receivables, cash and cash equivalents, short-term loans and advances, other current assets);
  - accounts that can be on either side are split by side: receivables and payables per party (advances from customers and to suppliers move across), tax accounts (GST, TDS) in credit are other current liabilities and in debit other current assets, a bank in credit is a short-term borrowing;
  - **its check:** `I.T = II.T`.
- **`IN-SCH3-PL`, the statement of profit and loss** (for a period, with the previous period): revenue from operations ("Direct Income"), other income, the expense lines, profit before tax, tax expense, profit for the period; closing entries left out;
  - **its check:** `XV` (profit for the period) = `PL`, a memo line read from `get_profit_and_loss`.
- **Coverage on the India chart:** both forms take every account.
- **Choices the chart cannot make, for the local review** (each is a line note):
  - every loan account but "Bank Overdraft Account" is a long-term borrowing; "Securities and Deposits" are long-term loans and advances;
  - finance costs are accounts named "Interest Expense" or "Finance Costs", current tax "Income Tax Expense" or "Current Tax", deferred tax "Deferred Tax" (the chart has none: create them under Indirect Expenses and Duties and Taxes);
  - cost of goods sold (perpetual inventory) is shown as purchases of stock-in-trade, with no separate change in inventories;
  - trade payables are every account under "Accounts Payable" but "Payroll Payable", per party, so a payable account a company adds there is a trade payable and its debit side an advance to the supplier (Payroll Payable is an other current liability);
  - "Exchange Gain/Loss" and "Gain/Loss on Asset Disposal", which the chart puts under Indirect Expenses, count by the side of the period's movement: a net gain is other income (II), a net loss other expenses (IV.g).
- **Not built:** the notes, Division II (Ind AS), earnings per share (the number of shares is not in the books), XBRL filing.
- **Status: preview, needs local review** (an Indian accountant, through the Human).
