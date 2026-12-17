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
- **Statement lines** take a figure from a statement tool's result: `get_profit_and_loss`, `get_balance_sheet`, `get_cash_flow_statement` or `get_changes_in_equity`. So a form can carry those statements' figures (a cash flow form such as Vietnam's B03-DNN can read #28's lines) without computing them again. A tax return reads its register the same way: `gstr3b` is India's GST register summed for GSTR-3B (#24, below).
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
| | `opening` | at the day before the fiscal year that contains asOf starts: the previous year's closing (TT133's *Số đầu năm*), with the Opening Entries that start the books on the year's first day (core2 r124: a company brought onto Pacioli opens that day; no live row before them, #85's rule; nothing else dated that day) |
| | `comparative` | the same date a year earlier (a month's last day stays its last day) |
| period (`fromDate`, `toDate`) | `current` | the period |
| | `comparative` | the same dates a year earlier (*Năm trước*); the period can be at most a year |
| period, a movement table (#108) | `periodOpening`, `increase`, `decrease`, `periodClosing` | all the period: the balance at its start, the movements on the account's increasing and decreasing sides, the balance at its end. Its terms take measure `byColumn` |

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
  | `openingBalance` | the balance at the start of the column's period, as a position form's `opening` column reads it (the Opening Entries that start the books on the period's first day included; core2 r124) |
  | `movement` | the period's debits − credits |
  | `debitMovement`, `creditMovement` | the period's gross debits or credits (always positive; side `net`) |
  | `byColumn` (#108) | a movement table's column: the balance at the start (`periodOpening`) or the end (`periodClosing`), or the gross movement on the term's `nature` side (`increase`: debits for `nature: "debit"`, the default, credits for `"credit"`) or the other side (`decrease`). Balances are signed so the nature is positive (depreciation's 214 shows positive with `nature: "credit"`). Side `net` |

  With `byColumn`, `groupNet: true` nets the term's accounts first and puts the net in `increase` if positive, in `decrease` if negative: the year's profit not yet closed is one increase of retained earnings, not the gross income and expense (B09-DNN V.13).

  | `side` | |
  |---|---|
  | `net` | debit − credit, signed |
  | `debit` | only debit amounts, as positive: per account, or per party with `byParty: true` (a receivable's customers who owe) |
  | `credit` | only credit amounts, as positive (its customers who paid in advance) |

  `sign: -1` subtracts the term. Use it for credit-natured lines, such as capital (`net` with sign −1, shown positive), and for contra lines (*), which a form prints in brackets.
- **`formula`:** `"110 + 120 - 124"`, line codes joined by `+` and `-`.
- **`statement`:** `{ statement, path, sign? }`. The path is dotted keys, with `[key=value]` to pick an array element: `netProfit.total`, `equity.profitForPeriod`, `operating.netProfit.total`, `rows[row=profitClosed].amounts.retainedEarnings`.
- **`cashFlow`** (#108): parts of `get_cash_flow_statement` (#28) over the column's period, so a form lays the cash flow statement out in its own lines (B03-DNN). Each term reads from one of:
  - a section of lines: `adjustments` and `workingCapital` (operating), `investing`, `financing`, or `unclassified` (its accounts). `lines` (line keys, such as `depreciation` or `borrowings`) or `excludeLines` pick lines; `prefixes` and `exclude` pick the accounts within them by code (an account's own code, or its nearest numbered ancestor's); `side: "in"` or `"out"` keeps only the receipts (positive parts) or payments (negative parts), per account. A line with no accounts (an adjustment such as `realisedExchangeOnCash`) is one part with no code: `prefixes` leave it out, `exclude` keeps it;
  - a figure: `netProfit`, `exchangeEffect`, `openingCash`, `openingBalances`, `closingCash`, `netCashFromActivities`.

  `sign: -1` subtracts the term. Its trace is a statement trace (`statement: "cashFlow"`, the terms as `path`, the value) with each term's parts (line, account, amount) in `cashFlowTerms`. #28 gives each account's net for the period. A form with `cashLines` (Vietnam's B03; task vn10) reads #28's lines re-sorted by entry first, so a loan taken and part repaid in one year is two figures (`agent-tools/forms/cashLines.ts`); each term's `moved` lists the entries and amounts it moved, with the rule.
- **`none`:** a line the form has but Pacioli cannot fill yet, with the reason (B02's line 23, interest within 635). It prints empty.

### Other fields

- **`top`** marks a total no other line refers to (B01a's 200 and 500, B02's 60).
- **`memo`** marks a line shown for information ("of which").
- **`checkOnly`** (#108) marks a figure only a check reads (B03-DNN's `K110`, B01a-DNN's 110 to compare 70 with): it is in the result with `checkOnly: true`, and the CSV and the PDF leave it out.
- **`onlyColumns`** (#108) fills a line in those columns only; in the others it is zero, its trace says `none: "not on this column"`, and the CSV and the PDF leave the cell blank (B09-DNN V.5's net book value: at the start and the end, not its movements).
- **`onlyWithBalance`** (task vn10) is for a line the printed form doesn't have: it is in the result, the page, the CSV and the PDF only when its figure, unrounded, isn't zero in every column. Totals and checks read it either way (B09-DNN V.2's line for 228).
- **`fill`** (core2 r127, on a line with no source): who fills the line, in words, from its reason (`regional/forms/fill.ts`): "Kế toán viết phần thuyết minh này." for a narrative section, the accountant's table, related parties, the 10% detail, or "Xem VN-B09-DNN-V05." for a table in its own form. The result carries it; the CSV prints it under Ghi chú, after the line's own note, with the figure columns blank (core2 r132, the bookkeeper's v0.4.9 note), and the PDF in the row's first figure column instead of a figure. A transposed table (B09-DNN's equity table) has no Ghi chú: its CSV keeps the words in the first column. A pointer to a note's own form reads, in the CSV, as the page says it, with the form's id: "Xem thuyết minh V.3 (Các khoản phải thu), VN-B09-DNN-V03." (core2 r132b). Section headings and B03's empty lines have none.
- **`layout: "transposed"`** (#108, on the form) prints the lines as columns and the columns as rows in the CSV and the PDF, as B09-DNN V.13 is laid out; the result keeps lines × columns.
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
- **`warnings`**: what a statement the form reads flags for the preparer, each with its `column` and `statement` (GSTR-3B: journal entries on the GST accounts, and the GST register's issues); empty for the other forms;
- **`form.status`**: `preview` until a local accountant has reviewed the mapping.

`format: "csv"` gives the form in its own layout and language:
1. a title line (with "PREVIEW" while it is one);
2. the dates and currency;
3. a header (`csvHeaders` and the column labels);
4. one row per line: label, code, note, amounts.

`print_statutory_form` (and `GET /api/view/statutory-form.pdf`, approver only) gives the same form as a PDF in the same columns (#108): the company, the form's name, "BẢN XEM TRƯỚC, CẦN KẾ TOÁN RÀ SOÁT / PREVIEW, NEEDS LOCAL REVIEW" while it is a preview, the dates and currency, the table (its header on every page) and the checks. A4, landscape when it has more than three amount columns.

### Account tables (#108)

A form that is a table of accounts rather than lines (Vietnam's F01-DNN) is an `AccountTableDefinition` (`regional/forms/types.ts`), registered in `ACCOUNT_TABLE_FORMS`. It reads a country's trial balance (so far `tt133TrialBalance`, `get_trial_balance_tt133`) down to `maxLevel`, and `get_statutory_form` gives it in the same shape as a lines form:
- `lines`: one per account with a balance or a movement, in code order (`code` the account number, `label` its name, `level` as in the chart, `source: { kind: "trialBalance", account }`), then the total, `TC`;
- `columns`: the six, `openingDebit`, `openingCredit`, `periodDebit`, `periodCredit`, `closingDebit`, `closingCredit`;
- `checks`: two columns of the total that must be equal, `{ id, label, lines: ["TC", "TC"], columns: [debit, credit], ties, difference, byColumn: [{ column, against, ties, difference }] }`;
- `form.layout: "accountTable"`, and the same in `list_statutory_forms`.
- `bothSides` (#108, r121): accounts not netted across objects, as B01a-DNN takes them: `byParty` (131, 331: each party's balance on its own side) and `byAccount` (1388, 333, 334, 338: each account under the code on its own side). A parent row sums its children's sides; the total sums the level-1 rows. The others net as the trial balance does.

Its CSV is the account number, the name and the six amounts, the total last.

## Checks

**`validateDefinition` (run on every evaluation)** checks that:
- codes are unique;
- the columns fit the kind;
- formulas are well formed, over existing lines, and without cycles;
- every line is reachable (a formula refers to it, or it is `top`, `memo` or `checkOnly`);
- terms choose accounts;
- a gross measure takes side `net`;
- a position form takes balances only;
- a movement table (#108) has the four movement columns only, including `periodClosing`; its terms are `byColumn` with side `net`, and `byColumn`, `nature` and `groupNet` are used nowhere else; `onlyColumns` names the form's columns;
- each check names two different lines the form has, and no check id is used twice;
- a `cashFlow` line is on a period form, and its terms filter sections only (a figure takes no lines, codes or side).

**`coverageOf`** checks the company's chart: the leaf accounts of the form's `coverage.rootTypes` (minus `exclude`) that no term takes (`unmapped`), that two terms take on the same side (`overlapping`, counted twice), or that are taken on one side only (`oneSided`: a both-sided account whose credit balances go nowhere). A both-sided account is mapped twice on purpose: once with side `debit` and once with side `credit`.

## Adding a country's form

A form is one part of a country pack; [`adding-a-country.md`](adding-a-country.md) lists the others.

1. **Write the definition** in `regional/forms/<country>.ts` (types from `regional/forms/types.ts`). Take each line's code and label from the official form, and its accounts from the official instructions for that code. Keep `status: 'preview'` and a `statusNote` until someone who practises in that country has reviewed it.
2. **Register it** in `regional/forms/index.ts`. Set `appliesTo` (the country, and the account codes, or for a chart without codes the account names, the chart must have), so `list_statutory_forms` says when it applies. `exceptOrganizationTypes` keeps a form from companies of those organization types, and `organizationTypes` (#110) gives the only types it is for (a company with no stored type is refused it too); `get_statutory_form` and `print_statutory_form` refuse the others with `FORM_NOT_FOR_ORGANIZATION_TYPE`, naming the company's own forms. `exceptHiddenChart` (task 112b) keeps it from every type that keeps TT133's chart hidden underneath (`hiddenChart` in `models/organizationType.ts`: household, micro); Circular 133's DNN forms and books carry it, and a book so marked is refused by address with `BOOK_NOT_FOR_ORGANIZATION_TYPE`. A read by address is judged by the type in force on its own day (`organizationTypeOn` at `asOf` or `toDate`); the lists, with no period, by today's.
3. **Test it on a synthetic company** with that chart (see `agent-tools/tests/testVnStatutoryForms.spec.ts`):
   - `validateDefinition` returns no issue;
   - the coverage lists only the accounts you expect;
   - the totals tie (assets = liabilities + equity, profit = `get_profit_and_loss`);
   - the lines tie to the trial balance;
   - the comparative columns equal the prior period's current ones;
   - the CSV's layout is pinned.
4. **Document what is not filled** (lines with source `none`) and what the review must confirm.

The engine's own behaviour is tested on synthetic forms that use every source kind (`agent-tools/tests/testFormEngine.spec.ts`).

## Vietnam: B01a-DNN, B01b-DNN, B02-DNN, B03-DNN, B09-DNN and F01-DNN (#27, #108), preview

`regional/forms/vnTT133.ts`, for a TT133 chart (with 911 and 4212):
- **B01a-DNN** (*Báo cáo tình hình tài chính*, at a date: *Số cuối năm*, *Số đầu năm*):
  - lines 110 to 500, with each line's accounts from the circular's instructions;
  - 131 and 331 are split by sign **per party**, and 333, 334, 338 and 1388 per account (a customer who paid in advance is 312, not less receivable). The core takes a party only on receivable and payable accounts, so 1388, 338 and 334 balances on both sides are split by sub-account: keep one per object where that matters;
  - contra lines (*) are negative;
  - **417** = 421 + 911 + the profit not yet closed (until `create_draft_closing_entries`), so it is the same before and after the year is closed.
- **B02-DNN** (*Báo cáo kết quả hoạt động kinh doanh*, for a period: *Năm nay*, *Năm trước*):
  - lines 01 to 60. Revenue (01) is 511's gross credits and deductions (02) its gross debits, both **without closing entries**: those typed "Closing Entry", and every journal entry through 911 (`closingAccounts`), so a hand-made or imported kết chuyển does not turn into deductions and costs;
  - 60 equals `get_profit_and_loss`;
  - **line 23** (interest within 635) is empty until the owner ticks the accounts that hold it (issue 205, below): TT133 has no interest sub-account to read it from.
- **Coverage on the TT133 chart:**
  - B01a takes every account;
  - B02 leaves 611 and 631 (periodic inventory) unmapped: TT133 transfers them to inventory or 632 at the period end, rather than reporting them.
- **B03-DNN** (*Báo cáo lưu chuyển tiền tệ, phương pháp gián tiếp*, for a period: *Năm nay*, *Năm trước*; #108). #28's cash flow statement laid out in the circular's lines with `cashFlow` sources:
  - **01** profit before tax (income and expense without 821, without closing entries) equals B02's 50;
  - **03** depreciation, **04** provisions, **05** revaluation differences (unrealised, on cash too), **06** gains and losses on disposals; **08** the other adjustments: #78's realised exchange differences, restricted gifts for long-lived assets, and the science and technology fund (356), which is the only one §2.4.4.1.2 names for 08: **for the review**;
  - **09 = 10 + … + 18**, and **20 = 01 + 02 + 09**, as the instructions write them and the printed form groups them: "3. … 09" heads 10–18 as "2. … 02" heads 03–08. The Vietnamese label keeps the circular's heading, *Lợi nhuận từ hoạt động kinh doanh trước thay đổi vốn lưu động*. The English label says what the line adds, "Changes in working capital and other operating cash flows (09 = 10 + … + 18)" (core2 r127). **For the review**;
  - **10** receivables (131, 133, 136, 138, 141), **11** inventories (15x), **12** payables (33x without 3334), **13** prepaid (242), **14** trading securities (121), **16** income tax paid (821's charge less 3334's increase), **17** and **18** every other operating account and the unclassified ones, receipts and payments. 131 and 331 are not split by party, so a customer's advance stays in 10 and a supplier's in 12;
  - **21** fixed assets bought, **22** sold, **23** and **24** loans made and investments, paid and recovered; **31** and **32** capital received and returned, **33** and **34** borrowings received and repaid, **35** dividends and profit paid. These show cash that moved, received and paid apart (`cashLines`, task vn10): a loan of 200 part repaid by 50 in the same year is 200 on 33 and −50 on 34.
    - An asset bought on credit or given as capital is on no line (Điều 81 §2.4.1.7; Circular 99 1.7) until it is paid for. What is paid then goes to 21 (`agent-tools/forms/assetPayments.ts`): the asset's share of a payment linked to its invoice, and what is paid to a supplier owed for an asset recorded by journal entry. An asset bought with a staff advance (141) is on 21.
    - **Advances:** one to a building contractor (a bill on 241) is on 21 in the period it is paid, as the text says ("Số tiền đã ứng trước cho nhà thầu XDCB nhưng chưa nghiệm thu khối lượng"), once the bill is posted. So a form for an earlier period changes when that bill comes: the amount moves from payables to 21, in that period and in the next year's last-year column, never in the next year itself. Both name the advance, the bill and the amount (`CASH_LINES_advanceBilledLater`). Until the bill comes, the form names the advance (`CASH_LINES_openAdvance`). A payment first taken to have paid another bill is an advance only from the later entry that shows it didn't, so the contractor's bill puts it on 21 in that entry's period, where it came off, and the form names that entry (`CASH_LINES_advanceFreed`): line 21 up to any day is never more than the supplier had been paid by then. One to a supplier of finished assets, on which the text says nothing, is on 21 with the bill.
    - A loan the bank pays straight to a supplier is on 33 and on what it paid for (§2.4.1.10; 1.10), and one set against a customer's debt shows both sides (§2.4.1.11; 1.11).
    - Profit declared on 3388 is on 35 when paid, up to what was declared for that party. A 3388 balance brought in by an opening entry can't be told from other payables, so its payment stays on 12.
    - **Date order:** each supplier's entries are read by date, and a later one never changes what an earlier one was given, so a filed form stays as it was filed (but for a contractor's advance, above). When a later link, credit note, refund or advance set against a bill shows that an unlinked payment was for something else, line 21 is put right in that later period, and the form names the entry (`CASH_LINES_correctedHere`).
    - **Stakes in other companies (221, 222, 228; issue 207):** bought on credit, what is paid later is on 25 (23 on B03-DNN), matched as for fixed assets: the text has "kể cả tiền chi trả nợ để mua công cụ vốn từ kỳ trước" and names 331. One paid for with bonds is on no line ("đầu tư dưới hình thức phát hành cổ phiếu hoặc trái phiếu"); one paid straight by a loan is on no line either, and is named, because the text doesn't settle it.
    - **What a sale brings in:** where a stake or an investment property is sold for cash in one entry with its gain (515, 711; 511 too for property), all the cash is on 26 (24), or 22, and the gain or loss is on 05 (06). Interest booked to 515 in that same entry is taken for a gain, unless its account is ticked as interest received. Where the cost is written off in an entry of its own, or the sale is on credit, the books don't link the cash to it: it stays in operating and the entry is named.
    - **Bond issue costs:** cash paid on 343 while the account owes nothing can't be a repayment, so it comes off 33. Paid while bonds are owed, it stays on 34, and is named if bonds were issued in the same period.
    - **Loan interest (issue 205):** the accounts are the owner's `interestAccounts` (`CitReturnChoice`, saved on the CIT page or on the form; `agent-tools/forms/interest.ts`), never read from a name. With some ticked, B02's 23 (24) and the notes' row are their expense, without the exchange differences Pacioli posted itself, as in the interest cap; B03's 07 (06) is the same figure added back, 15 (14) what was paid, and 335 and 242 leave their lines for the interest in them, so 20 doesn't move. Interest accrued on 335, or owed on 331 or 338, is followed to its payment: while the account (and party) also holds other debts, those in the opening balance too, a payment that could be for either stays on payables and is named (`CASH_LINES_interestUnclear`), and so is interest paid in advance through 242. With none ticked, each form is as it was. The result's `interest.accounts` names what was counted; `list_statutory_forms` gives `loanInterest` on the forms that have such lines. A form in VND from books in another currency leaves the lines empty. The owner's `interestIncomeAccounts` (515) are no gain where a stake or a property is sold.
    - **Sides:** `cashLines` gives each investing and financing part its side (`CashPart.side`), so a refund or a correction stays with the payments it comes off, whatever its sign.
    - **A condensed form** (`fullForm` in its definition) says whose line numbers its notices use, and leaves out those that only move between two lines inside one of its totals (`INSIDE_A_TOTAL`).
    - Where the books don't say what cash paid for, it stays on the line #28 gave it, and the form's `warnings` name the entry (`CASH_LINES_…`; the reasons and their words are in `cashLines.ts`, `UNPLACED_WORDS`).
  - **07** and **15** (interest) are empty until the owner ticks the accounts that hold it (issue 205, below); **25** (interest and dividends received) is empty, with the reason: #28 keeps what is received in operating;
  - **50 = 20 + 30 + 40**, **60** opening cash, **61** the effect of exchange rates, **70 = 50 + 60 + 61**;
  - **its checks:** `50 = K50` (the cash flow statement's net cash from activities, so every line of #28 lands somewhere) and `70 = K110` (B01a-DNN's 110, 111 + 112, at the period's end), both `checkOnly`; and (core2 r124) `60 = K60`, B01a-DNN's opening 110 (`openingBalance`). It doesn't tie when the books start after the period does: #28 counts that opening in 60, and B01a has no opening.
  - The direct method, B03-DNN's other layout, is not built: #28 is indirect.
- **F01-DNN** (*Bảng cân đối tài khoản*, for a period; #108): an account table (see above) from `get_trial_balance_tt133`, levels 1 and 2, closing entries included. Columns *Số dư đầu năm*, *Số phát sinh trong năm*, *Số dư cuối năm*, each *Nợ* and *Có*, and the total (*Tổng cộng*). **Its checks:** debits equal credits in each of the three pairs. **Its opening follows B01** (core2 r125, agreed with core-dev): when the books start on the period's first day with an Opening Entry (#85's rule), that entry is *Số dư đầu năm*, not the year's movement; the closing is unchanged. (`get_trial_balance_tt133` itself keeps it as the period's: `bookStartOpening` is F01's option.) The instructions (Điều 83) head columns 3–4 "Số phát sinh trong tháng" while describing the year's movements; the form says *trong năm*.
  - **Two-sided accounts** (r121): 131 and 331 show each party's balance on its own side (a customer who owes on *Nợ*, one who paid in advance on *Có*), and 1388, 333, 334 and 338 each account's, as B01a-DNN takes them. Điều 83 says nothing on it; the accounts' own rules do: Điều 17.2 (131) and Điều 40.2 (331, and the same for 333, 334, 338, 138) take the balance per object "để ghi cả hai chỉ tiêu", and Điều 73.5 offsets an asset and a liability only for the same object. The other accounts net as the trial balance nets them.
- **B01b-DNN** (*Báo cáo tình hình tài chính*, the short- and long-term layout; r121): the layout a going-concern SME may use instead of B01a-DNN (Điều 71.1), assets and liabilities split into short and long term (Điều 73.3), lines 100 to 600 from Điều 81 mục 2.2.2. Each line takes B01a-DNN's matching line's accounts, so **300 = B01a's 200 and 600 = B01a's 500** (tested). Pacioli keeps no term (a due date or maturity) on a balance, so the long-term lines that need one (211, 212, 214, 215, 253, 260, 421, 422, 424, 425, 426) are empty with the reason and their balances are on the short-term lines; 213 (1361), 220 (211, 214 without 2147), 230 (217, 2147), 240 (241), 251 (228), 252 (2292), 423 (3361) and 427 (356) are long-term by account. **Its check:** 300 = 600.
- **B09-DNN** (*Bản thuyết minh báo cáo tài chính*; r121): the notes. **VN-B09-DNN** is the outline, every section a heading that says whether Pacioli fills it (and which form) or the accountant writes it: I–IV, V.14–16, VII and VIII are narrative. The tables it fills, V.1 to V.13 and VI, are forms of their own. In them, a line the books can't tell apart is empty and says who fills it.
  - `VN-B09-DNN-V01` cash (111, 112; cash equivalents are the accountant's: a short deposit is in 128). **Check:** the total = 11x (B01b-DNN's 110).
  - `VN-B09-DNN-V02` investments: a) 121, in total only; b) 1281 and 1288. TT133 keeps loans made in 1288, and Pacioli can't tell them from the rest of it, so they are in b); the circular shows them under V.3 c), and the accountant moves them (Điều 81); c) the provisions 2291 and 2292, as positive amounts. Two lines are Pacioli's own: a)'s total, and investments in other entities (228), shown only with a balance. **Checks:** b) = 128, c) = 229 less 2293 and 2294.
  - `VN-B09-DNN-V04` inventories, 151 to 157, before the provision. **Check:** the total = 15x (141).
  - `VN-B09-DNN-V06` investment property's movements, 217 and 2147, all of it together (lines Pacioli adds): the chart doesn't tell property that is let from property held to gain value.
  - `VN-B09-DNN-V07` construction in progress, 2411 to 2413. **Check:** the total = 241 (240).
  - `VN-B09-DNN-V08` other assets: prepaid expenses (242), and what the State owes (133 and the debit balances of 333, by account). Together B01b-DNN's 150 and 260.
  - `VN-B09-DNN-V12` provisions, 3521, 3522 and 3524. **Check:** the total = 352 (417).
  - In these, a company's own sub-account counts in its parent's line, and one that fits no line fails the check.
  - **An account no line takes** (`coverage.underRead`, every B09-DNN table with figures): a note names each leaf account, under one it reads, that none of its lines takes, with its balance. Its checks take that account too, so they fail, with the account in `byColumn[].leftOut`; two that cancel out fail them as well. This also catches a code that doesn't start like its parent's (900 under 156), which the lines and the checks would both miss. The PDF (before the checks) and the CSV list them under "Chưa có trong bảng này / Not in this table".
  - **The limit:** V.3, V.6, V.8, V.9 and V.13 have no check. In V.2 no check reads 121 or 228, and in VI only revenue and account 642 are checked. An account missed there is named, as a warning above the form on the page and in the PDF and CSV, but nothing fails. An account put directly under 411 is named by no note, because V.13 reads only 4111, 4112 and 4118.
  - **Loans made (issue 198).** TT133 keeps them in 1288, and Điều 81 shows them under other receivables. The forms move them once they have an account of their own: number 12883, with "cho vay" or "loan" in the name it is shown by. It can be opened under 128 (1288 takes no sub-account once it has entries), and the loans are moved to it by a journal entry that a person approves. Then B01a-DNN has them on 134 instead of 122, B01b-DNN on 133 instead of 123, and the notes in V.3 c) instead of V.2 b). The result's `loansMade` names the account, `counted` or not; so do the page, the PDF and the CSV. Every account under it, one per borrower for example, goes with it. With another name, a third deposit for example, the account stays with the investments, and the form says the accountant moves it if it is loans: a name can't be changed once the account is used. Last year's column keeps the loans where they were, and the long-term part (B01b-DNN 214) is for the accountant. The cash flow statement is unchanged.
  - **V03** receivables (at a date: *Cuối năm*, *Đầu năm*): a) customers (131 by party, debit), b) advances to suppliers (331 by party, debit), c) other (as B01a's 134), d) shortages (1381); related parties and bad debts (đ) are for the accountant;
  - **V05** fixed asset movements (a movement table): A tangible (2111, 2141), B intangible (2113, 2143), C finance-leased (2112, 2142), each cost, accumulated depreciation and net book value (at the start and the end only). Increases and decreases are the period's debits and credits on cost, credits and debits on depreciation, whatever the entry. **Its checks:** cost A + B + C = 211, depreciation A + B + C = 214 without 2147, in every column;
  - **V09** payables: a) suppliers (331 by party, credit), b) advances from customers (131 by party, credit), c) other (as B01a's 315); related parties and overdue debts (d) are for the accountant;
  - **V10** taxes (a movement table, the form's *Đầu năm*, *Số phải nộp trong năm*, *Số đã thực nộp trong năm*, *Cuối năm*): 3331 to 3339, each credits payable and debits paid, so VAT offset against 133 counts as paid. **Its check:** the total = 333;
  - **V11** borrowings (*Cuối năm*, *Tăng*, *Giảm*, *Đầu năm*, the form's order): a) 3411, b) long-term empty (no term), c) 3412. **Its check:** the total = 341;
  - **V13** owners' equity, *Bảng đối chiếu biến động của vốn chủ sở hữu* (transposed: the components across, *Số dư đầu năm*, *Tăng*, *Giảm*, *Số dư cuối năm* down): 4111, 4112, 4118, 419, 413, and 421 + 418 with the year's profit as one increase (or a loss one decrease), closing entries left out. A transfer between 4211 and 4212 shows as both an increase and a decrease. Its total equals B01a's 400 at both ends (tested);
  - **VI** the income statement's notes (*Năm nay*, *Năm trước*): revenue per 5111, 5112, 5113, 5118; deductions, cost of sales, financial income and expense, other income and expense, and current CIT as B02-DNN's 02, 11, 21, 22, 31, 32, 51; business administration as 6422 (a) and 6421 (b). TT133 has no accounts for the deductions' kinds or interest, so those are their totals or empty. **Its checks:** revenue = B02's 01, administration = B02's 24.
- **Sources:** B03-DNN and F01-DNN: TT133 Điều 81 §2.4 and Điều 83; B01b-DNN: Điều 71, 73 and 81 mục 2.2.2; F01's two-sided accounts: Điều 17.2, 40.2 and 73.5; all read on a published copy of the circular's text (caselaw.vn), a secondary source. The printed forms in Phụ lục 1 were not readable there. B09-DNN's table layouts come from a copy of the printed form (Phụ lục 2) on an accounting training site (ketoanthienung.net), also secondary: the circular's text (mục 2.5) gives the sections, not the tables. The review should check every label and layout against the Ministry's forms.
- **Not built yet:** the signature block, B09-DNN's related-party and bad-debt lines, the HTKK/eTax XML, B03-DNN's direct method (the accounting books are built: see [below](#vietnam-accounting-books-sổ-kế-toán-under-tt133-108-part-3-preview)).
- **Status: preview, needs local review.** The accountant's review goes through the Human.

## Vietnam: Circular 99, B01-DN, B02-DN and B03-DN (#110), preview

`regional/forms/vnTT99.ts`, for a company on Circular 99/2025/TT-BTC (organization type `tt99`, with 911 and 4212), the annual statements of an enterprise meeting the going-concern assumption (Art. 17, Appendix IV). A TT133 company is refused them, and a tt99 company is refused TT133's.
- **B01-DN** (*Báo cáo tình hình tài chính*, at a date: *Số cuối năm*, *Số đầu năm*): the printed form's 126 Mã số in order, from 100 to 440 with 411a/411b and 420a/420b, each line's accounts from the appendix's method text. **Its check:** 280 = 440.
  - Pacioli keeps no term on a balance, so every amount is on its short-term line, and the long-term lines that need a term (211, 212, 214–216, 236–238, 251, 265, 266, 271, 273, 274, 331–334, 336–339, 343) are empty with the reason, as B01b-DNN.
  - 112 (cash equivalents) is empty: deposits of up to 3 months are not told from the rest of 128, which is on 123. 2281 is on 263, the line of its name; 125 (its part that is a BCC contract due within 12 months) is empty. 2292 is on 264. 341 (preference shares as a liability) is empty; 41112 is on 411b.
  - 420b takes 4212, 911 and the year not yet closed. From the year start (core r100: 4212 → 4211 on the next fiscal year's first day), last year's profit is on 420a; the opening column (the year before's end) keeps it on 420b.
- **B02-DN** (*Báo cáo kết quả hoạt động kinh doanh*, for a period: *Năm nay*, *Năm trước*; closing entries left out): 01 = 511's credits, 02 = 521 and 511's debits, 11 = 632, 22/23 = 515/635, 25/26 = 641/642, 31/32 = 711/811, 51 = 8211, 52 = 8212, and the form's sums (30 = 20 + 21 + 22 − (23 + 25 + 26), 60 = 50 − 51 − 52). 21 (investment property sold), 24 (interest), 70 and 71 (earnings per share) are empty with their reasons.
- **B03-DN** (*Báo cáo lưu chuyển tiền tệ, phương pháp gián tiếp*): #28's cash flow statement in B03-DNN's lines, under B03-DN's codes. 08 = 01 + … + 07 and 20 = 08 + … + 17; investing splits loans and debt instruments (23/24) from equity investments in 221, 222 and 228 (25/26), and investment property (217) is on 21/22, as on B03-DNN; 35 is finance lease principal (3412); 36 is dividends paid, those through 332 included; 15 is 8211 and 3334 only, deferred tax (8212) being set against 243 and 347. 21 to 36 show cash that moved (`cashLines`), as on B03-DNN. Cash on 171 (bonds under a promise to buy back, on 16/17) and on 41112 (preferred shares, on 31/32) is named in `warnings`, as `CASH_LINES_bondRepo` and `CASH_LINES_preferredShares`, because the line depends on what the company agreed; once the company classifies the account with `set_statement_classification`, the form follows and stops asking. Every `CASH_LINES_…` notice, on B03-DNN too, is also on the PDF (above its checks) and in the CSV (above the table): `cashNoticeWords` in `agent-tools/forms/cells.ts`, one short bilingual line per notice and column, with its entries. 06, 14 and 27 are empty. **Its checks:** 50 = the cash flow statement's net change; 70 = B01-DN's 110; 60 = B01-DN's opening 110 (core2 r124). When the books start inside the year, after its first day, that check says so: "the books start on …, after the year's start: 60 can't be compared with B01's beginning of year" (`booksStartLateNote`, core2 r125; B03-DNN's check the same). Over such a span (core2 116-3, `openingBroughtIn` on B03-DNN and B03-DN), the opening entry that starts the books is brought in once, on 60, as the cash flow statement reads it: the account lines (01's profit before tax, 16's tax paid; B03-DN's 01 and 15) leave its rows out, so 50 and 70 tie. B02 over the same span keeps them (the year's revenue).
- **Sources (secondary):** Appendix IV's printed forms and method text, as reproduced on a private legal host, not the Official Gazette.
- **B09-DN** (*Bản thuyết minh Báo cáo tài chính*, `regional/forms/vnTT99Notes.ts`, core2 r125), as B09-DNN: the outline `VN-B09-DN` lists the printed form's sections (I–V, V.1–V.32, VII–X; the form has no VI), each naming the table Pacioli fills or left for the accountant. The tables:
  - `VN-B09-DN-V01` cash (111, 112, 113; cash equivalents empty, as B01-DN 112). **Check:** total = B01-DN's 110.
  - `VN-B09-DN-V03` receivables from customers (131's debit balances by party) and `VN-B09-DN-V17` payables to suppliers (331's credit balances by party): carrying amounts only, all short-term; provisions, the parties of 10% or more, overdue and related parties are for the accountant.
  - `VN-B09-DN-V09` one table for V.9, V.10, V.11 and V.13: cost and depreciation of 211/2141, 213/2143, 212/2142 and 217/2147, their opening, the year's debits and credits, and closing. **Checks:** cost = 211, 212, 213, 217; depreciation = 214. The form's rows by cause and columns by kind of asset are for the accountant.
  - `VN-B09-DN-V16` borrowings (3411; long-term empty) and finance leases (3412), the end printed first. **Check:** = 341.
  - `VN-B09-DN-V19` taxes, a) per 333 account (payable = credits, paid = debits); b) (receivable) left for the accountant, a tax the State owes being negative in a). **Check:** = 333.
  - `VN-B09-DN-V27` V.27 a), the equity reconciliation, this year, transposed as B09-DNN V.13: 4111, 4112, 4113, 4118, 412, 413, 421 with 414, 418 and the year's profit, 419. Its closing total is B01-DN's 400.
  - `VN-B09-DN-VII` the income statement's notes, from the accounts as B02-DN reads them (511's sub-accounts for revenue; the other sub-items are their totals; 4 and 10 left for the accountant). **Check:** revenue = B02-DN 01.
  - **The rest of part V the books fill** (`regional/forms/vnTT99Tables.ts`, task vn10). Neighbours with the same columns share a form. The printed form's provision columns are lines. What the books can't tell is a line for the accountant, with the reason; V.24 and V.28 ask for words only. Each table is checked against its accounts or its line of B01-DN, so an account of the company's own that fits no line makes the check fail:
    - `VN-B09-DN-V02` V.2 investments: 121 in total with 2291; 1281, 1282, 1283 and 1288; 221, 222 and 2281 with all of 2292 (as B01-DN 264);
    - `VN-B09-DN-V04` V.4 other receivables (141 and wages paid over on the employees' line, 244, 1388 and 338's debit balances) and V.5 shortages (1381 in total);
    - `VN-B09-DN-V07` V.7 inventories (151 to 158, with 2294 in total) and V.8 construction in progress (2411 to 2414);
    - `VN-B09-DN-V12` V.12.1 biological assets (2152, 2153, 21511, with 2295) and `VN-B09-DN-V12B` V.12.2 grown livestock (215121 and 215122, what moved in the year);
    - `VN-B09-DN-V14` V.14 prepaid expenses (242) and V.15 other assets (2288);
    - `VN-B09-DN-V18` V.18 dividends (332), V.20 accrued expenses (335), V.21 other payables (338 by sub-account, with 3389 in the others; 344; 1388's credit balances) and V.22 unearned revenue (3387);
    - `VN-B09-DN-V23` V.23 bonds (3431 in total; 3432 on a line Pacioli adds, only with a balance) and V.26 deferred tax (243 and 347 in total);
    - `VN-B09-DN-V25` V.25 provisions (352 by sub-account, what moved in the year). A cancelled entry counts on neither side. One that moves a provision from one kind to another is a decrease of the first and an increase of the second, and in the total of each;
    - `VN-B09-DN-V29` V.29 exchange differences (413, on the row for other causes).
- **An account no line takes** (`coverage.underRead`, every note with figures): a note names the leaf accounts under one it reads that none of its lines takes, with their balances. A code that doesn't start like its parent's (900 under 156) would be missed by the line and by its check alike, so the check takes it too and fails, with the account and its balance in `byColumn[].leftOut`. Two that cancel out fail it as well. The PDF (before the checks) and the CSV list them under "Chưa có trong bảng này / Not in this table".
  - **The limit:** V.3, V.17 and V.27 have no check. No check reads 121, 2291 or 2292 in V.2, 2294 in V.7 or 2295 in V.12.1, and in VII only revenue is checked. An account put directly under 229 (2299) is named by no note, because each reads only its own of 2291 to 2295; B01-DN names it and stops balancing. An account missed there is named, as a warning above the form on the page and in the PDF and CSV, but nothing fails. The same goes for one directly under 411: V.27 reads only 4111, 4112, 4113 and 4118.
- **In the page's list,** a form's notes are together under one heading, with short names (`formChoices`, `ui/src/lib/reports.ts`).
- **Not built yet:** the direct method, the statements for an enterprise not meeting the going-concern assumption (B01/CDHĐ-DN and the rest), and the term of a balance.
- **Status: preview, needs local review.**

## Vietnam: accounting books (sổ kế toán) under TT133 (#108 part 3), preview

The books are views over the ledger, not forms: `list_accounting_books`, `get_accounting_book` (json or csv) and `print_accounting_book` (a PDF, drawn by the forms' renderer); views `accounting-books`, `accounting-book` and `accounting-book.pdf` (an approver's and a viewer's read is recorded, #95; a viewer reads the two JSON views, as the ledgers and F01 they repeat, lead core2-task r123, but not the PDF). Definitions in `regional/books/vnTT133.ts`, one engine in `agent-tools/books/engine.ts`. Read-only: nothing is stored or posted.

| Book | Reads | Sections | Notes |
|---|---|---|---|
| **S03a-DNN** Sổ Nhật ký chung | every live ledger row | one | entry by entry, debit rows first, one row per account (H); E "x"; G the line number; *Cộng* (no pages) |
| **S03b-DNN** Sổ Cái | every account | per level-1 account | *Số dư đầu năm* (or *đầu kỳ* when the period does not start the fiscal year) in Nợ or Có; per month its total, closing and the total from the quarter's start (quarters from the fiscal year's start); E blank (no pages), G = S03a-DNN's line |
| **S04a-DNN** Sổ quỹ tiền mặt | 1111 | per cash fund | receipt (C) or payment (D) number by side; *Tồn* at each day's end, on the day's last row |
| **S04b-DNN** Sổ kế toán chi tiết quỹ tiền mặt | 1111 | per cash fund | S04a with the contra account (F), the balance after each row |
| **S05-DNN** Sổ tiền gửi ngân hàng | 1121 | per bank account | contra (E), *Thu (gửi vào)*, *Chi (rút ra)*, *Còn lại* after each row |
| **S09-DNN** Sổ tài sản cố định | the fixed asset register | per asset account | the assets in use at some time in the period; B/C the increase entry, 2 and 3 the straight-line rate and charge a year, 4 the depreciation written off at the disposal, I/K/L the disposal's entry, date and remark (L only in the company's own words: Pacioli's own disposal remark, in English, leaves it blank); E blank; an asset with no increase entry sorts by its month in use |
| **S12-DNN** Sổ chi tiết thanh toán với người mua (người bán) | 131, 331 | per account and party | contra (E); 1 (discount term) blank; the balance after each row on its side (4 Nợ, 5 Có) |

- **The opening follows B01** (core2 r125, agreed with core-dev): when the books start on the period's first day with an Opening Entry (#85's rule), its rows are the books' *Số dư đầu năm* (or *đầu kỳ*), not rows of the period: S03a-DNN leaves them out, and the other books' sections open with them. The quarter to date (S03b-DNN) leaves them out when the quarter starts on their day. An Opening Entry after earlier rows, or after the period's first day, is a row like any other; so is core r100's year-start Closing Entry.
- **One book-start rule** (core2 r127, the lead's 12-09 ruling): the same holds for `get_trial_balance_tt133` (its opening, not the period's debits and credits; F01-DNN already read it so) and for every period form's accounts: B09's movement tables open with it (no increase), and B03-DNN's 16 (CIT paid) and B03-DN's 15 no longer read an opening 3334 balance as tax paid (the bookkeeper's v0.4.8 finding: 50 and 70 then missed K50 and K110 by that amount). The lines B03 takes from the cash flow statement already set the entry apart.
- **Contra accounts:** a row that is its entry's only one on its side is split by contra account, each line with the contra row's amount (a sale's 131 row reads 5111 and 33311 apart); otherwise the contra column lists the other side's accounts.
- **Checks:** S03a-DNN's debits = its credits = `get_trial_balance`'s movements; every section of the other ledger books = `get_trial_balance`'s opening, movements and closing for the same account (by party for S12-DNN); S09-DNN = the register's ties to the asset and depreciation accounts (depreciation posted without naming the asset shows as a difference).
- **S09-DNN's increase entry:** the first posted entry whose line names the asset and debits its account; else a live entry debiting its account with exactly its cost on or before it was put in use (the agent tools' purchases do not name the asset). Every asset is matched once, whatever the period or account read: from the last put in use back, each takes the latest such entry not yet taken and not named by another asset's line, so two assets of one cost take the entries in their own order, never crossed, never shared (r123).
- **Source: secondary.** The layouts, fixed rows and column letters are from Phụ lục 4 of a consolidated copy of TT133 with its appendices on VCCI's legal database (`vanban.vcci.com.vn`, the .docx), not the Official Gazette; the signed text's body (Điều 88.2, caselaw.vn) names Phụ lục 4. TT133 numbers these books S04a/S04b/S05/S09/S12 (S07, S08 and S21 are other books there).
- **Not built:** the special journals (S03a1–S03a4: Pacioli keeps none, so every entry is in S03a-DNN), the books of receivables and payables in a foreign currency (S13-DNN), the inventory books (S06–S08), S10, S11, S14–S27, the signature block and page numbering.
- **Status: preview, needs local review.**
- **Not for a company on Circular 99** (core2 r131): like TT133's forms, these books leave out organization type `tt99`, which keeps Circular 99's (below); `get_accounting_book` refuses one to it in words.

### Vietnam: Circular 99's accounting books (#110, core2 r131), preview

`regional/books/vnTT99.ts`, for a company on Circular 99 (organization type `tt99`) only. **Art. 12(2):** the enterprise "tham khảo để áp dụng" the forms of Phụ lục III and may design its own under its internal accounting rules; otherwise the forms apply as printed. Each form below, read from its printed PDF, has the TT133 book's columns, letters and fixed rows, so the book is the TT133 book's reading under Circular 99's code, name and basis (`Thông tư 99/2025/TT-BTC, Điều 12 khoản 2, Phụ lục III`):

| Book | As |
|---|---|
| **S03a-DN** Sổ Nhật ký chung | S03a-DNN |
| **S03b-DN** Sổ Cái (dùng cho hình thức Nhật ký chung) | S03b-DNN |
| **S07-DN** Sổ quỹ tiền mặt | S04a-DNN |
| **S07a-DN** Sổ kế toán chi tiết quỹ tiền mặt | S04b-DNN |
| **S08-DN** Sổ tiền gửi không kỳ hạn | S05-DNN (TT133: "Sổ tiền gửi ngân hàng") |
| **S21-DN** Sổ tài sản cố định | S09-DNN |
| **S31-DN** Sổ chi tiết thanh toán với người mua (người bán) | S12-DNN |

- **Source: secondary.** Phụ lục III and its forms' PDFs as reproduced on expertis.vn, not the Official Gazette.
- **Not built** (Phụ lục III lists 41 forms for four bookkeeping systems): the other systems' books (S01-DN Nhật ký – Sổ Cái; S02a, S02b, S02c1, S02c2 Chứng từ ghi sổ; S04-DN, S04a1–S04a10, S04b1–S04b11 and S05-DN Nhật ký – Chứng từ), the special journals S03a1–S03a4, S06-DN (a trial balance: `get_trial_balance`), and S10, S11, S12 (stock), S22, S23 (assets), S32, S33 (foreign currency), S34 (loans), S35 (sales), S36, S37 (costs), S38 (any account), S41a–S45 (investments), S51, S52 and S61–S63.
- **Status: preview, needs local review.**

### Vietnam: a micro-enterprise's books under TT58 (#116 round 116-2), preview

`regional/books/vnTT58.ts`, for a company of organization type `micro` (`appliesTo.organizationTypes`; TT133's chart underneath, hidden). The micro pack (`regional/vnMicro.ts`, 116-1) says which tax group keeps which book.
- **Kept by the group's days** (`agent-tools/books/microSpans.ts`). The tax group is dated to any day (TT58 Art. 4(1)), and so is the organization type. Since tools r147, a group can't be set from a day before the company's first Circular 58 fiscal year (one starting on or after 2026-07-01; `TT132_YEAR`), or before its books start (the fiscal year of the earlier of its first live ledger row and the year it was set up for; `BEFORE_BOOKS_START`). Either is refused in words naming the first day it may apply from (`details.earliestFrom`, also the settings' `microTaxGroup.earliestFrom`). A row recorded from an earlier day (before r147, e.g. in a Circular 132 year) stays as recorded and applies only from that first day: each row's `appliesFrom` is the later of its `effectiveFrom` and that day, and every reader (the books, the forms, `list_accounting_books`, the settings) goes by it (tools r147c, the lead's call). The Books page opens a micro book only when its `kept` is true (the group on the day keeps it); one it doesn't open says "From {date}" (kept by the group set for the first day), "No tax group yet", or the group that doesn't keep it. A book opened by its address over a period the server refuses (`BOOK_NOT_KEPT`) shows those words instead of the refusal, without CSV or PDF; the agent tool's refusal is unchanged. On a day before that first day, the micro block (`list_accounting_books`) and the settings' `microTaxGroup` give `earliestFrom` and `next`, the first group set from it (null while none is); `missing` asks for a group from that day, and is absent once one is set (tools r147b). A micro book is read only over the days the company is micro and its group in force keeps the book (S4a–S4d: every group). A period is cut where the type or the group changes, and each span is read on its own. A span that doesn't start the period opens at the ledger's balance on its first day, the balance carried in (Art. 11(2)): the books are views over one ledger, so nothing is copied. When the book is kept for part of the period only, its sections' headings say "Từ ngày … đến ngày …" and `micro.note` names the days. A book kept on no day of the period is refused (`BOOK_NOT_KEPT`, with the groups that keep it and the spans). Each span carries its fiscal year's regime (`micro.spans[].regime`): a year that started before 2026-07-01 is on TT132, and its span carries Q-116-2's note. The figures are shown; refusing to print is 116-5's job.
- **S1-DNSN, S2a-DNSN, S3a-DNSN**, Sổ doanh thu bán hàng hóa, dịch vụ (Art. 5(2), 6(2) a, 7(2) a; kind a). These are #112's `revenue` kind, read by document (`lines: 'document'`), with one group per business line as S2a-HKD has.
  - Groups: S1 numbers its groups ("1. …"), S2a and S3a letter them ("A. …"). Each group's total is "Tổng cộng (n)".
  - Each group's tax row says the business line's rate is not set: S1 has VAT and CIT rows, S2a VAT only, S3a CIT only. The rates are read in the micro pack, but which one a free-text business line takes is not.
  - The **tax due** (`taxDue`) comes from the ledger: 33311 for VAT (S1, S2a) and 3334 for CIT (S1, S3a), as credit − debit. The balance before the period is *còn phải nộp đầu kỳ (1)*. In the period, a debit is *đã nộp (3)* up to its entry's money credits (111, 112), so a fine paid with it (811) is not tax, unless the entry debits revenue (511, a sales return). The rest is *phải nộp trong kỳ (2)*. Then *(4) = (1) + (2) − (3)*.
  - S2a and S3a show (1) and *Số phát sinh trong kỳ* before the groups and (2)–(4) after them. S1 has only the two "Tổng số thuế … phải nộp" rows, (2) for each tax.
  - Checks: #112's two revenue checks, plus `tax-due-equals-trial-balance` (each tax's opening and closing).
- **S2d-DNSN** Sổ chi tiết tiền (Art. 6(2) d; kind e): a book of accounts in **parts** (`parts`), cash (111, a section per fund) and non-term deposits (112, a section per bank account). Monetary gold (1113, 1123) and term deposits (128) are left out. Columns A Số hiệu, B Ngày tháng, C Diễn giải, 1 Thu/Gửi vào, 2 Chi/Rút ra. The form has no balance column, so a section's *tồn đầu kỳ* and *tồn cuối kỳ* are in column 1. The money in and the money out of the period are each a row (*Tổng tiền thu vào / chi ra*, *gửi vào / rút ra trong kỳ*). Check: each section = `get_trial_balance`.
- **S3b-DNSN** Sổ theo dõi nghĩa vụ thuế GTGT (Art. 7(2) b; kind b, `reads.kind: 'vat'`, `agent-tools/books/vat.ts`): the position is 133 − 33311.
  - Each document's input VAT (133, debit − credit) goes in column 1 and its output VAT (33311, credit − debit) in column 2, so a return lowers its own column.
  - Each entry is read by amount (core2 r126b). The deduction is its 33311 debits against its 133 credits, up to the smaller. It's in no column; an entry that is only a deduction is listed in `alsoReads`.
  - A payment is the rest of its 33311 debits, up to its money credits (111, 112), listed under *đã nộp (3)* in column 2. A fine paid with it (811) is not tax. An entry that debits revenue (511) is a sales return, and lowers output instead.
  - A refund is the rest of its 133 credits, up to its money debits, listed under *được hoàn (4)* in column 1. An entry that credits anything else is a purchase return, and lowers input instead.
  - *Phải nộp trong kỳ (2)* = output − input, in column 2; when input is more, the difference goes in column 1.
  - The opening and the closing are two rows each: carried forward (column 1) and payable (column 2).
  - Check: the opening and closing position = `get_trial_balance`'s, with the book-start opening as B01's.
- **S2b-DNSN** Sổ chi tiết doanh thu, chi phí (Art. 6(2) b; kind c, `reads.kind: 'costs'`, `agent-tools/books/costs.ts`; 116-3), groups 2 and 4. Columns A, B, C and 1 Số tiền.
  - *1. Doanh thu và thu nhập*: 511, 515 and 711, credit − debit, a line per document.
  - *2. Chi phí*: 632, 635, 642 and 811, debit − credit, a line per document in each of the form's kinds a, b, c, d, đ, e (`costKinds`), with each kind's total and the costs' total. TT133 posts costs by function and the form asks for them by nature, so a posting's kind comes from its other side, by 116-1's preview map (`microCostKindOf`, Q-116-6): the account credited for a cost (334 and the insurances: b; 214: c; 152–156: a; 331, money or 242: d), 635 is đ, 811 e, anything else e. A voucher with several accounts on its other side is shared by their amounts (each share takes its account's kind, the last the rest); a cost lowered (a credit) takes the kind of the account debited.
  - A cost whose kind is not one of the book's is on a section of its own (*Chi phí không thuộc các loại trên*), not lost: #112's S2c-HKD has five kinds, no "other".
  - Closing entries, and an opening entry that starts the books on the period's first day, are neither revenue nor cost (core2 r127's one book-start rule).
  - The CIT rows are 3334's tax due, as S3a's.
  - Checks: `revenue-equals-ledger` and `costs-equal-ledger` (the trial balance's movements, closing entries left out), and `tax-due-equals-trial-balance`.
- **S2c-DNSN** Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa (Art. 6(2) c; kind d, `reads.kind: 'stock'`, `agent-tools/books/stock.ts`; 116-3), groups 2 and 4, from the **stock ledger**: a section per item and store (*Tên vật liệu, dụng cụ, sản phẩm, hàng hóa*; *Kho*). Columns A, B, C, D Đơn vị tính, 1 Đơn giá, 2–3 Nhập (quantity, value), 4–5 Xuất, 6–7 Tồn, and Ghi chú; the printed form numbers 1–4 only, its instructions 1–7, which the book follows.
  - The opening is the stock ledger's quantity and value before the period, so each period opens at Pacioli's own value (FIFO or moving average), not at an earlier period's book closing.
  - A document in: its value, price = value / quantity. A document out: at the period's weighted average, the form's column 1 formula, per item: (opening value + value in) / (opening quantity + quantity in); each row's value is quantity × that, rounded to the minor unit. With nothing on hand or in, the ledger's own value.
  - *Chênh lệch giá xuất*: the book's value out less the ledger's own cost of what went out, a row of its own (116-3: shown, not hidden), so the book's closing plus it is the ledger's closing.
  - Check: `stock-value-equals-trial-balance`, the ledger's closing stock = the stock accounts' balance (`stockValueTie`); stock posted by a journal entry alone is not in the stock ledger, and the check says so.
- **Coverage** (#116's "done when"): `microBooksCoverage` gives, per span of one group, the group's books (and which are built) and every entry of the span that none of them takes, an opening that starts the books and closing entries excepted, with the optional book (S4a–S4d) that would hold it. S4b's rows are assets, so each section's `alsoReads` names the entries behind them (purchase, depreciation, disposal). `get_micro_untaken_entries` gives it to an agent, and the Accounting books page to the owner.
- **Size** (piece 6): `microSize` warns when the books are over Decree 80/2021's limits (revenue and capital both over; capital alone with no full year's revenue), for every sector or only the one with the lower limits. The regime is kept to the fiscal year's end and changes from the next (Art. 4(2)). A warning only: the company declares its own size (Điều 10).
- **Source: secondary.** The forms, their rows and the "Phương pháp ghi sổ" are from TT58 as reproduced on expertis.vn.
- **The optional books S4a–S4d** (Art. 9; 116-4): every group may keep them (*có thể sử dụng*).
  - **S4a-DNSN** Sổ chi tiết thanh toán công nợ: the debts TT58's instructions name (116-4b, the lead's ruling: the circular's text over the plan), by account and party, with the opening, the balance after each row and the closing. A receivable's section fills columns 1–3 (arising, collected, still due: debit − credit), a payable's 4–6 (arising, paid, still owed: credit − debit), each column only in its own sections (`BookColumnSpec.from`); an advance is negative in its side's balance. Receivables: 131, 141 (advances), 1386 (deposits given), 1388. Payables: 331, 334 (wages), 3335 (PIT, as TT58 says), 3382–3385 (contributions), 3386 (deposits received), 3388, 341 (loans). A section is the highest account the book takes (334, not 3341), so it ties to the trial balance by party. Loans given are left out: TT133 keeps them in 1288, which B01-DNSN puts in 150 (Q-116-11).
  - **S4b-DNSN** Sổ tài sản cố định: as S09-DNN reads them, the register by asset account (*Loại tài sản*). 3 is the depreciation of the period (the accumulated depreciation's growth, to the decrease if any; an asset brought in part-way starts from its opening), 4 the accumulated depreciation at the period's end or at the decrease. The printed form shows A, B and C; its instructions A–D, 1–4, E, G, H.
  - **S4c-DNSN** Sổ theo dõi nghĩa vụ thuế khác: 333 without 33311 (S3b), 3334 (S2b) and 3335 (PIT, in S4a; 116-4b), a section per tax account (*Loại thuế*), with the opening, the tax owed (credit, 1), paid or reduced (debit, 2), still owed (credit − debit, 3) and the closing. The form's columns 1–11 need a taxable quantity and base Pacioli does not keep: this layout is Pacioli's reading.
  - **S4d-DNSN** Sổ theo dõi vốn chủ sở hữu: in the form's three parts, 1. capital (411), 2. undistributed profit (421), 3. funds (418), in that order, each with *n.1 Số dư đầu kỳ*, *n.2 Phát sinh trong kỳ*, its rows (1 increase = credit, 2 decrease = debit) and *n.3 Số dư cuối kỳ*; the balance (3, credit − debit) on the opening and closing only (`balanceEach: 'none'`), no total row. The year's profit is in 421 once the year is closed.
  - Checks: each section = `get_trial_balance` (by party for S4a); S4b = the register's ties.
- **B01-DNSN and B02-DNSN** (Art. 10; 116-4), `regional/forms/vnTT58.ts`, on the form engine, for a micro company only.
  - **B01-DNSN** Báo cáo tình hình tài chính, *Số cuối năm* and *Số đầu năm*: 110 cash and non-term deposits (111, 112 without gold); 120 receivables (131 and 331 debit sides by party, 133, 136, 138, 141, 334/338 debit sides, less 2293); 130 inventories (151–157, less 2294); 140 net fixed assets (211 less 2141–2143); 150 every other asset (gold, 121, 128, 228, 2291–2292, 217, 2147, 241, 242, 333's debit side); 300 = 310 + 320; 310 payables (331 and 131 credit sides by party, 334, 338, 1388 credit sides, 335, 336, 341, 352, 353, 356); 320 taxes (333's credit side); 400 = 410 + 420 + 430; 410 capital (411, 413, less 419); 420 profit (421, 911 and the year's profit not yet closed); 430 funds (418). Check `assets-equal-sources`, 200 = 500.
  - **B02-DNSN** Báo cáo kết quả hoạt động kinh doanh, *Năm nay* and *Năm trước*: 01 = 511, 515, 711 (S2b's revenue), 02 = 632, 635, 642, 811 (S2b's costs), 03 = 01 − 02, 10 = 821, 20 = 03 − 10; closing entries (911) left out.
  - **Each line names its books** (`FormLine.books`, in the result's lines; `validateDefinition` refuses a book that isn't built), from TT58's *Phương pháp lập*: 110 S2d, 120 S4a and S3b, 130 S2c, 140 S4b, 310 S4a, 320 the revenue, VAT, costs, debts (PIT) and other-taxes books, 410–430 S4d, B02's S2b. The figure is the ledger's, which those books tie to.
  - **Due** (`microStatements`, `filing` in the result; `agent-tools/micro.ts microStatementsFiling`): for the tax group at the period's end, groups 2 and 4 submit within 90 days of the fiscal year's end (Art. 10(1)(a); `due` = the year end + 90 days); groups 1 and 3 submit none (Art. 10(1)(b): `required: false`, `due: null`, with words); with no group, `group: null` and words asking for one. The forms are not refused to groups 1 and 3: they may prepare them and keep them.
- **Not built yet:** the statements' signature block; TT58 says how to fill the year's end only, so *Số đầu năm* is the previous year's end, as B01a-DNN's.
- **Status: preview, needs local review.**

### One engine for other circulars' books (#116, #112)

A book is data: what it reads (every row; the rows of accounts named by code, in sections per level-1 account, per account or per account and party; or the fixed assets) and its columns from a fixed vocabulary (`BookColumn`), in the circular's order and letters. Accounts are named by **code**, so a company on a hidden TT133 chart (the plan for micro-enterprises under TT58, #116, and for households under TT152, #112) reads the same books, and a new circular's book is a definition in `regional/books`, checked by `bookIssues`:
- TT58's **S2d-DNSN** (money) is built (116-2, above), and so are **S4a-DNSN** (debts, as TT58 names them), **S4b-DNSN** (fixed assets) on S09-DNN's, **S4c-DNSN** (other taxes) and **S4d-DNSN** (equity, in parts) (116-4, above);
- the revenue and VAT books (TT58's S1, S2a, S3a, S3b; TT152's S1a-HKD, S2a-HKD) are built: the `revenue` kind (#112) with the tax due (#116), and the `vat` kind (#116); #116's "an entry no book takes is listed" is `microBooksCoverage` (above);
- the costs and stock books are built (116-3): the `costs` kind (S2b-DNSN; #112's S2c-HKD reads it with its five kinds) and the `stock` kind (S2c-DNSN; #112's S2d-HKD, the same weighted average), on the stock ledger.

### Vietnam: household businesses' revenue books under TT152 (#112 part 1), preview

`regional/books/vnTT152.ts`, for a company of organization type `household` (`appliesTo.organizationTypes`; TT133's chart underneath). The engine's new `reads` kind **`revenue`** (`agent-tools/books/revenue.ts`) reads the revenue accounts (511 and under it): credits − debits, so a return reduces it.
- **Lines:** `lines: 'tillDay'` gives one line a day for the till's sales (the invoices of till sessions) and one per other document. Q-112-3 is open: one line per day, or per till session.
- **Groups:** `groupBy: 'businessLine'` gives one section per business line (`Item.businessLine`, free text). An invoice's revenue is shared by its lines' amounts; revenue with no item, such as a journal entry, is "(chưa phân ngành nghề)".
- **S1a-HKD** (Art. 4): A Ngày tháng, B Diễn giải, 1 Số tiền, with one section per business location (one today: the company) and "Tổng cộng".
- **S2a-HKD** (Art. 5): A Số hiệu, B Ngày tháng, C Diễn giải, 1 Số tiền, in groups. Each group has "Tổng cộng (1)", "Thuế GTGT" and "Thuế TNCN", and the book ends with the totals payable. #134 (task hh2): the groups are the sector groups the owner chose for the year ("1. Nhóm ngành nghề: Phân phối, cung cấp hàng hóa (GTGT 1%, TNCN 0,5%)"), and the tax rows carry `get_household_tax`'s preview figures for the book's period (the year's tax to its last day less the year's to the day before it). A business line with no group keeps its own group "1. Ngành nghề: …" with "Chưa chọn nhóm ngành nghề" in its tax rows; with no group at all, the payable rows say so too. A year outside the rate table (2026 and 2027): "Năm ngoài bảng thuế suất (có năm 2026 và 2027)". In 2026 a row under the VAT payable says the temporary VAT cut isn't taken off (#188). The payable totals add "(chưa đủ: …)" when some revenue has no figure. A check: the groups' revenue (with the lines that have none) = the book's total.
- **Closing entries are not revenue** (task 112 v2): a Closing Entry, or a close through TT133's 911 (Nợ 511 / Có 911, monthly or yearly), is left out by the P&L's rule (`closingEntryNamesForStatements`), so a close never takes the threshold or the books down.
- **Checks:** `revenue-equals-ledger` (the total = the trial balance's 511 credits − debits, closing entries left out as above) and `revenue-equals-till-plus-other` (the total = the till's posted sales, read from the invoices' net totals, + the other revenue), with `tie: {till, other, total}`.
- **S2b–S2e-HKD** (Art. 6, VAT as a % of revenue and PIT on taxable income; core2 r131):
  - **S2b-HKD** Sổ doanh thu bán hàng hóa, dịch vụ: S2a-HKD's groups, each with "Tổng cộng (n)" and "Thuế GTGT" only, then "Tổng số thuế GTGT phải nộp"; #134: the VAT rows carry the preview's figures as S2a-HKD's do.
  - **S2c-HKD** Sổ chi tiết doanh thu, chi phí: "1. Doanh thu bán hàng hóa, dịch vụ" (511), "2. Chi phí hợp lý" in the form's six kinds a–đ, e (632, 635, 642, 811, each posting's kind from its other side, as S2b-DNSN), "3. Chênh lệch" = (1) − (2) (a loss is negative), and "4. Tổng số thuế TNCN phải nộp", which says the rate is not confirmed. Whether a cost is deductible is the tax law's (a fine in 811 is in e), and 515/711 are not in line 1: Q-112-6.
  - **S2d-HKD** Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa: S2c-DNSN's reading (per item and store, out at the period's weighted average, the difference from the ledger on its own row; Q-112-4). Columns 1–7 and 8 (Ghi chú) as the form.
  - **S2e-HKD** Sổ chi tiết tiền: S2d-DNSN's reading (cash, then non-term deposits per bank account, the balances in column 1), in the form's row words.
- **S3a-HKD** Sổ theo dõi nghĩa vụ thuế khác (Art. 7, on top of the status's books): 3332, 3333, 3336, 3337 and 33381, one section per tax, owed, paid or reduced and still owed: Pacioli's reading, as S4c-DNSN (the form's quantity, rates and price columns need figures Pacioli does not keep).
- **The tax preview** (#134, task hh2; regional/vnHouseholdTax.ts, agent-tools/householdTax.ts): VAT and PIT as a % of revenue for 2026 and 2027 (task vn12: 2027 read row by row on 12-16, team/task/vn12/law-2027.md), read from Law 48/2024 Art. 12(2), Circular 69/2025 Art. 5 and Appendix I, Law 109/2025 Art. 7(3) and Decree 68/2026 Art. 3, 4(3) and 8 (with Decree 141/2026's 1 billion), each read on its signed text in the Official Gazette (task vs1, 12-15: every rate and threshold agrees; team/task/vs1/plan.md). Seven sector groups (VAT %, PIT %): goods 1/0.5, services 5/2 (lodging read as a service, VN-Q4a), leasing 5/5, agents unconfirmed/5 (VN-Q4b; Decree 181/2025 Art. 9(1)(a) takes insurance and lottery agents selling at the set price out of VAT), production 3/1.5 (food and drink read here), digital 5/5, other 2/1. The reading (lead L-1): once the year's revenue is over 1 billion, VAT on all of it (so the crossing quarter carries the year's VAT so far, VN-Q1a) and PIT on the part above the allowance, spread as the owner chose or, by default, highest PIT rate first. The owner sets each business line's group and the spread (`householdTaxSetup`, APPROVALS.md); agents read `get_household_tax` and `get_household_tax_status.quarter`. Revenue with no group gets no figure (Circular 69 Art. 5(2) in words). Other years are refused. Nothing is posted or filed.
- **The temporary VAT cut** (#188, task vn12; agent-tools/householdVatCut.ts, householdVatCutOwner.ts): Decree 174/2025 Art. 1(2)(b) takes 20 % off the percentage for a household's eligible goods and services when the invoice shows it, to 31/12/2026 (Art. 2(1)). Pacioli can't tell which sales are eligible, so the owner enters, per return period and sector group, the revenue invoiced with it; VAT = the full rate less revenue × 20 % of the rate, cumulative with the year as the VAT is. An entry larger than the books' revenue stops counting and is said. On 01/CNKD [14] is after the cut and [19] holds none of it (**Pacioli's reading**, with the accountant); Form 01 of Appendix III is shown as a preview by sector group, where the form asks for each product or service.
- **The returns' figures** (#135, task hh3; regional/vnHouseholdReturns.ts, agent-tools/householdReturns.ts), a preview: the layouts read from Circular 50/2026 (01/CNKD, quarterly or monthly), Circular 89/2026 Appendix I (01/TKN-CNKD, the yearly notice at 1 billion or less) and Circular 18/2026 (01/BK-STK), and the due rules from Decree 68/2026 Art. 8, 10 and 13, all on expertis.vn reproductions (`kind: secondary`: the signed Gazette texts weren't reachable). VN-1's seven sector groups map to the forms' six rows (agents have none: the paying organization files, Art. 8(7)). The crossing period's 01/CNKD carries the year from 1 January (lead L-2, VN-Q1b); a year that goes back to 1 billion or less keeps every 01/CNKD from the first crossing, the period after the last one over gives the tax back as negative figures, and the yearly notice then asks nothing back (`givenBack`, VN-1's reading, VN-Q1c); monthly filing when last year's revenue was over 50 billion (L-4, Pacioli's reading). 01/BK-STK lists the Bank-type ledger accounts with details the owner (through an audited agent tool) records in `HouseholdPaymentAccount`; the numbers stay in the company's database, the whole number shown to the owner only. Not worked out: 01/BĐS (real-estate rent), [19] exemptions, new businesses' half-year notices, per-location lines, e-commerce [09]. Nothing is signed or filed.
- **Which book the owner sees** (task 112 v2, task 112b, core2 r131): the household page shows and prints the book of each tax status for its own days: S1a-HKD for not subject, S2a-HKD for % of revenue, S2b-HKD for taxable income (the status's books are S2b–S2e-HKD; `get_household_tax_status` names them). A period spanning a change is cut at the change (the view's `parts`), each part with its own book, ties and PDF. Under S2b-HKD, its status's other books (S2c, S2d and S2e-HKD, the view's `otherBooks`) link to Accounting books on that part's days (core2 r131b, Product/UX r131 S2-1: S2c-HKD's line 3 over a whole year would take in revenue from days under another status). On Accounting books, `list_accounting_books` gives each HKD book `kept` and `days` (the status's last span in the fiscal year), a status book opens on those days when the address has no period, and the books no status of the year keeps are folded. A till closing's entry, whose remark is Pacioli's English ("Till session … closing; cash out …"), reads "Kết thúc phiên bán hàng tại quầy …" in every Vietnamese book; a remark the company wrote is kept. With no status, it shows the revenue lines under a plain heading and no PDF. The owner sets the status on that page (the audited settings call).
- **Source:** the circular's text as reproduced on a private legal host, a second reproduction agreeing, not the Official Gazette: `secondary`. No firm or vendor is cited as a source (v0.4.8 milestone R1).
- **Not built:** the business location, and tax amounts (Decree 68/2026 not read).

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

## India: GST returns (#24), preview

GSTR-3B is a form here (`IN-GSTR-3B`, `regional/forms/inGstr3b.ts`); GSTR-1 lists invoices, so it is a tool of its own (`get_gstr1`). Both read **the GST register** (`get_gst_register`, `reports/in/gstRegister.ts`), and the register reads **the ledger**, as Vietnam's VAT list does:

- **One row per posted invoice and GST category:** `taxable` at the template's total rate, `nil` (a rate-0 template on a GST head: GST-0, IGST-0), `exempt` (the Exempt templates) or `nonGst` (a line with no tax template). Credit and debit notes count negative.
- **From the ledger:** each tax head (IGST, CGST, SGST/UTGST, Cess) is the invoice's movement on that head's accounts, the taxable value its movement on the party account less every tax account's. So the register equals the ledger's tax movement. The India chart has one IGST, one CGST and one SGST account for both output tax and input credit; the register tells them apart by the invoice (sales: output; purchases: input). Heads are found by name (the account's or a group's), so a company may split them ("Output CGST", "Input CGST").
- **Several rates on one invoice:** the invoice's tax rows merge rates per account, so its posted tax is split by category from its lines, rounded, and the cent left goes to the largest category. Each category is split again by HSN code and unit for table 12.
- **The taxable value is the value the tax was computed on** (the invoice's lines), so a row's tax is its rate × its value. What else is in the invoice value goes in `afterTaxAdjustment`, on the invoice's largest row: loyalty points redeemed, an invoice-level discount (the core does not reduce the tax for it), the round-off. Values + tax + `afterTaxAdjustment` = the invoice value; `AFTER_TAX_REDUCTION` in `issues` names an invoice where it is a rupee or more (verifier-2 r18).
- **Inter-state** by the tax charged (IGST, or CGST + SGST); for supplies with no tax, by the party's and the company's states. **Place of supply** (sales): the party's state (its address, else its GSTIN), else the company's for an intra-state supply. The company's state is its GSTIN's (`update_accounting_settings` `gstin`), else its address's (`set_company_contact`). A party's GSTIN is given at `create_party` (`gstin`, checked: state code, PAN, check character).
- **`issues`** lists what a return would need fixed: no place of supply, IGST between two parties in one state, CGST between two states, no HSN code, no company state.
  - **No HSN code** (`HSN_MISSING`): one issue per sales line that has a tax template but no HSN/SAC code, naming the invoice, the line and the item, in the message and as `line` (1-based) and `item`, so a page can word it itself.
  - GSTR-1 lists the register's issues, and GSTR-3B carries them as its warnings, so both show it.
  - Non-GST lines and purchases need no HSN code in a return.
- **HSN codes:** an invoice line stores its HSN code as an integer (Frappe Books' `InvoiceItem.hsnCode` is Int), so 0401 is kept as 401. HSN and SAC codes have an even number of digits, so an odd count gets its leading zero back.

**GSTR-1** (`get_gstr1`, `/api/view/gstr-1`): 4A B2B (to a party with a GSTIN), 5 B2CL (unregistered, inter-state, invoice value above ₹1,00,000; ₹2,50,000 before 2024-08-01), 6A EXP (exports, #52, below), 7 B2CS (the rest to unregistered persons, by place, rate and type, with their credit notes), 9B CDNR and CDNUR (credit notes to registered persons; and against a B2CL invoice or an export, with `urType` B2CL, EXPWP or EXPWOP), 8 nil/exempt/non-GST, 12 HSN. Every table together equals the register; `format: "csv"` with `table` gives one table in the portal's column order.

**GSTR-3B** (`get_statutory_form` `IN-GSTR-3B`): 3.1(a) outward taxable supplies (value and each tax), 3.1(b) zero-rated (exports, WPAY and WOPAY, net of their notes: value, integrated tax, cess), 3.1(c) nil rated and exempted, 3.1(e) non-GST; 4(A)(5) all other ITC and 4(C) net ITC; 5 exempt, nil and non-GST inward supplies, inter- and intra-state. Each column of a table is a line (`3.1.a.tv`, `3.1.a.igst`, …).

- **Left empty, with why:** supplies to SEZ, reverse charge, imports, ISD, e-commerce (Pacioli records none of them); 3.2 (in GSTR-1's B2CL and B2CS); 4(B) reversals and 4(D) ineligible ITC (not computed, so 4(C) is the ITC available); 5.1 interest and late fees; 6.1 the payment of tax (the order of utilisation of credit is the portal's).
- **Not in the returns:** journal entries on the GST accounts (a payment of tax, an adjustment). Only posted sales and purchase invoices are supplies. GSTR-3B's `warnings` says when there are any in the period (`GST_JOURNAL_ENTRIES`: the entries, their count, and the debit and credit of their rows on the GST accounts), so the preparer can check whether one belongs in the return; its `warnings` also carry the register's issues.
- **Place of supply** is the state of the party's billing address **as the invoice was posted with it** (its address snapshot, #50), so a later move does not change a past return; else the party's GSTIN's state. For an invoice posted before #50 (no snapshot) the register reads the address as it is now, so the core refuses a change of its place of supply (the address's state, or which address the party has) while the party has such posted invoices or notes: `PLACE_OF_SUPPLY_LOCKED` (through the tools `BUSINESS_RULE_VIOLATION` with `details.coreCode`), naming the count, in the India Address and Party models, so every path (`set_party_contact`, a CSV import, the UI) is covered. Another address field, or another country, is not refused (`models/regionalModels/in/placeOfSupply.ts`). Invoices posted with their address do not lock it: what an invoice carries is what the return reads, so a party can move and its earlier invoices stay in their state (the chosen rule; `LOCK_ONLY_WITHOUT_SNAPSHOT`).
- **A party's GSTIN** is read as it is when the return is run: invoices do not store it. So the core refuses to change the GSTIN of a party with posted (not cancelled) invoices or notes, which would move them between B2B and B2C in a past return: `GSTIN_LOCKED` (through the tools `BUSINESS_RULE_VIOLATION` with `details.coreCode`), naming the count, in the India Party model, so every path (`set_party_gst`, the UI) is covered; a change of GST type that clears the GSTIN counts. `set_party_gst` answers first, on its `gstin` field. Unregistered ↔ Consumer (no GSTIN either way) is allowed. For a new registration, create a new party (`models/regionalModels/in/gstinLock.ts`).
- **Not built:** GSTR-1's tables 6B/6C (SEZ, deemed exports), 11 (advances), 9A/9C/10 (amendments), 13 (documents issued) and 14/15; the e-invoice JSON; GSTR-2B reconciliation.
- **Status: preview, needs local review** (an Indian tax practitioner, through the Human).

### Exports (#52), preview

- **The invoice says whether it is an export:** `gstExport` on an Indian sales invoice, `WPAY` (with payment of IGST) or `WOPAY` (under a letter of undertaking or bond), empty for any other sale; the portal's codes. The company keeps its LUTs in the accounting settings (`exportLuts`: ARN, from, to; one per financial year) and a `defaultExportType`, which a new draft for a party whose billing address is abroad takes (the person drafting can change it). Credit and debit notes take their invoice's.
- **Refused at submit, in the core** (`models/regionalModels/in/exports.ts`, so every path: the tools, a CSV import, the UI):
  - `EXPORT_ADDRESS_NOT_FOREIGN`: the billing address the invoice posts with (its snapshot, #50) names no country, or India;
  - `EXPORT_TAX_MISMATCH`, naming the line: a line with no tax template, or one charging CGST or SGST/UTGST (an export is inter-state, IGST Act s.7(5)(a)); under WOPAY a rate above 0 (IGST-0 and Exempt-IGST-0 pass); under WPAY no IGST above 0;
  - `EXPORT_LUT_MISSING`: WOPAY with no LUT valid on the invoice's date (both ends inclusive), naming the LUTs recorded;
  - `EXPORT_RETURN_MISMATCH`: a note whose `gstExport` is not its invoice's.
  - A party abroad with no `gstExport` posts: a supply in India to a foreign party is possible. The register flags it (below).
- **Nothing new posts.** The tax templates decide: under LUT, Dr party / Cr sales; with IGST, the IGST output row as any inter-state sale. A refund (Rule 89 or 96) is a journal entry when it is booked (Q5).
- **The shipping bill is a record of its own** (`ShippingBill`: the invoice, port code of six letters or digits, bill number and date; FOB value, in the company currency, and customs rate optional), never on the invoice, so a bill filed after the invoice posted changes nothing an approval signed. One per invoice (a second is refused, `SHIPPING_BILL_EXISTS`, naming the first; correct the first instead); only on a posted export sales invoice: not a draft (a bill comes after the goods leave), not a note, not cancelled (`SHIPPING_BILL_INVOICE_INVALID`, naming which). An invoice cancelled later keeps its bill, which 6A then skips with the invoice; the invoice isn't deleted before its bill (`SHIPPING_BILL_ON_INVOICE`, naming the bill). It records who entered or last corrected it (`enteredBy` Agent or Human, `agentId`). No agent tool deletes a bill; the Human's delete is kept as an audit record (`ShippingBillDeleted`) with the bill as it was.
- **The register:** an export's lines are `zeroRated` (at their template's rate), place of supply `96-Other Countries`, inter-state, with `exportType` and the bill (`shippingBill`). `SHIPPING_BILL_MISSING` names a goods export (a line whose HSN/SAC is not a service code, 99…) with no bill; `PLACE_OF_SUPPLY_UNKNOWN` for a party abroad says to set `gstExport` if it is an export. A non-export IGST-0 line stays nil (table 8).
- **GSTR-1:** 6A `exp` per invoice and rate (export type, invoice, date, value, port code, bill number and date, rate, value and tax), the bill blank until recorded; their notes in 9B `cdnur` (`urType` EXPWP / EXPWOP). Exports are never in B2B, B2CL, B2CS or 8; they are in 12 (HSN). **GSTR-3B:** 3.1(b), and no longer in 3.1(a) or (c).
- **Values in INR at the invoice's rate** (its `exchangeRate`), as every return figure, so the return ties to the ledger. The bill's FOB and customs rate are recorded, not used (Q2).

#### For your CA (#52)

These are a tax practitioner's to answer. Until then Pacioli does what the right-hand column says. Tell us (an issue, or through the Human) if an answer differs.

| #   | Question                                                                                                                                                                              | What Pacioli does until answered                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Q1  | A buyer with an Indian billing address whose goods are shipped abroad (bill-to / ship-to, a merchant export): is it a 6A export?                                                      | Refused as an export (`EXPORT_ADDRESS_NOT_FOREIGN`).                                                 |
| Q2  | A foreign-currency export: is the 6A value and 3.1(b) in INR at the invoice's rate, or at the shipping bill's (the customs-notified rate, FOB)? For refunds, Rule 89(4)'s "lower of". | The invoice's rate (it ties to the ledger). The bill's rate and FOB are recorded if given, not used. |
| Q3  | May 6A be filed with the shipping bill blank, and filled by amendment (9A), or must the return wait for it?                                                                           | The invoice posts; 6A lists it with the bill blank, with `SHIPPING_BILL_MISSING`.                    |
| Q4  | WOPAY with no LUT recorded for the date: refuse, or warn?                                                                                                                             | Refuse (`EXPORT_LUT_MISSING`).                                                                       |
| Q5  | When is the IGST refund (WPAY) or the unused-credit refund (LUT) recognised: at filing, at sanction, or at receipt?                                                                   | Nothing posts; a journal entry at receipt.                                                           |
| Q6  | Services exports: the conditions of IGST Act s.2(6) (payment in convertible foreign exchange, within the RBI's period). Should Pacioli track receipt?                                 | Not tracked.                                                                                         |
| Q7  | 3.1(b) for WOPAY: the taxable value with 0 tax, alongside WPAY's?                                                                                                                     | Yes: both in 3.1(b), WOPAY with 0 tax.                                                               |
| Q8  | An export credit note under LUT: no tax effect, `cdnur` EXPWOP only?                                                                                                                  | Yes.                                                                                                 |


## United States: sales tax (#30), preview

`get_sales_tax_liability {fromDate, toDate, format?, table?}` and `GET /api/view/sales-tax?from&to&format&table` (`reports/us/salesTaxLiability.ts`, `agent-tools/tools/salesTax.ts`). US companies only. Read-only: Pacioli does not look up rates or file returns; the rates are the company's templates, and filing stays with the company or its tax service.

- **Jurisdictions are on the tax template rows.** A US company's `TaxDetail` rows carry `jurisdiction` (e.g. "California", "Los Angeles County") and `jurisdictionType` (State, County, City, District) (`schemas/regional/us`). A combined template (state 6% + county 2.5% + city 1%) splits one line three ways. A row without a jurisdiction is reported unassigned (`JURISDICTION_MISSING`). **One jurisdiction, one spelling** (tools-dev's review): the tools and the core (the `Tax` model, so the UI too) store a jurisdiction composed (NFC), trimmed and with runs of spaces collapsed, and one that matches a jurisdiction already on a template by its folded key (`jurisdictionKey`, the fold party and budget names use: "california " is "California") is stored as that one was first spelled. The report groups by the folded key too and shows that spelling, so a row written around the tools still lands in its jurisdiction's row; and on a used template a re-spelling is no change.
- **`jurisdictions`:** per jurisdiction, liability account and rate: the taxable sales (the lines that row taxed, so the tax is the rate × the value), the tax, credit notes apart (`taxableReturns`, `returnsTax`, negative) and the net (`taxable`, `tax`), with invoice and credit note counts.
- **The tax is the ledger's.** The core posts an invoice's tax per account, rounded once. When two jurisdictions post to one account on one invoice (two templates sharing it), that amount is split by the tax each row computed, the rounding cent to the largest share, so the jurisdictions always add up to the ledger. More than rounding apart means the template's rows are not what the invoice was posted with: `TAX_NOT_FROM_TEMPLATE` (only a write that bypasses the core can do that now; see below).
- **`accounts`:** per sales tax liability account (every account a jurisdiction row names, and every account the period's templates charge): opening balance, `invoiceTax` (what the period's sales invoices and credit notes put on it), `otherMovement` (payments to the state, journal entries, purchases; listed in `other`), `closing` (the tax owed), `byJurisdiction`, and `ties` (byJurisdiction = invoiceTax). `ties` overall is every account's.
- **Exempt and not taxed.** Untaxed lines are listed by the customer's state as the invoice was posted with it (its address snapshot, #50), at the measure a taxed line's base has (the line less a discount taken before tax, in the company currency), in two lists:
  - `exempt`: on an invoice made for a customer holding an exemption, with the certificates. A US customer's `salesTaxExempt` and `exemptionCertificate` are copied onto the sales invoice (`customerTaxExempt`, `exemptionCertificate`, read-only) when the draft is made and again on a real change of customer, as due dates are; a credit note takes its invoice's copy (`models/regionalModels/us/taxExemption.ts`). So a customer gaining or losing an exemption later moves no past period, and the party's flag can change freely. The copies are not in the posting content: they change no hash and make no approval stale.
  - `notTaxed`: other untaxed lines (out of state, no nexus, a non-taxable item).
  - An exempt customer's line taxed anyway is reported by its jurisdiction as posted, and named: `EXEMPT_CUSTOMER_TAXED`.
- **A used template is frozen in the core.** The `Tax` model's validation refuses a change to the rows (account, rate, payment account, jurisdiction) of a template a document line names, on every path (`TAX_TEMPLATE_IN_USE`; `update_tax_template` answers first): posted invoices and payments read their templates again, so a change would move tax already reported to another rate or jurisdiction. Make a new template instead. One exception (lead r20): a row's **empty** jurisdiction or jurisdiction type may be filled in on a used template (by `update_tax_template`, recorded as `TaxTemplateChanged` with before and after, or in the UI). That is how an existing US company names its old templates: tax reported as unassigned gets its jurisdiction, and nothing reported under one moves. A jurisdiction or type already set cannot be changed or cleared (`TAX_TEMPLATE_IN_USE`). The core and the tool share one comparison (`taxRowChange` in `models/baseModels/Tax/Tax.ts`).
- **CSV:** `format: "csv"` with `table` (`jurisdictions`, the default; `accounts`; `exempt`; `notTaxed`); columns pinned in `testUsSalesTax`.
- **Not built:** use tax on purchases, marketplace facilitator sales, rate lookup by address, filing formats. A customer's exemption is set on the party (the UI); there is no agent tool for it yet.
- **Status: preview, needs local review** (a US sales tax preparer, through the Human).

## United States: 1099 contractor totals (#31), preview

`get_1099_totals {year, thresholds?, format?}`, `set_party_1099 {party, is1099Payee, form?, box?, tin?}` and `GET /api/view/1099-totals?year&format&t.<box>` (`reports/us/form1099.ts`, `agent-tools/tools/us1099.ts`). US companies only. Read-only for the totals: Pacioli does not file with the IRS or print the forms; that stays with the company or its filing service.

- **The payee** is a supplier (role Supplier or Both) with `is1099Payee`, its form (`form1099`: NEC or MISC), its box (`box1099`: 1099-NEC 1a; 1099-MISC 1 rents, 2 royalties, 3 other income, 6 medical and health care, 10 gross proceeds paid to an attorney) and its TIN (`tin`, 9 digits) (`schemas/regional/us/Party.json`). The core checks them on every save (`models/regionalModels/us/payee1099.ts`): a payee needs its form and box, a box must be its form's, a TIN is 9 digits.
- **The TIN is a secret.** It is kept apart from `taxId`, which prints on documents. No tool, view, CSV or AuditRecord gives more than its last four (`tinLast4`; `*****1234` in the CSV). `set_party_1099` takes it as a **secret input** (`WriteTool.secretInputs`, `agent-tools/secretInputs.ts`): the tool-call log (`AgentToolCall.request`, which the activity log shows) keeps it masked, and `requestHash` takes it as an HMAC-SHA256 keyed by the company's `Misc.redactionKey` (32 random bytes made on first use, never returned), so a stored hash can't be reversed by trying every 9-digit number. The same TIN keeps the same hash, so an idempotent replay still matches. No message names it.
- **What counts as paid,** by payment date in the calendar year, from the live ledger (a cancelled payment drops out):
  - a **payment**'s cash side: credits less debits on its Cash and Bank accounts, the money that moved (a write-off left out). Money coming back from the payee (a refund) is netted, and shown per payee in `refunds`. The direction is the ledger's, not `paymentType` (which upstream resets from the party's role);
  - a **journal entry** with a row on a Cash or Bank account: its rows naming the payee, debits less credits, less what the **other parties'** nets on the other side offset (#62). Each party is netted within the entry first, so a party's own correction (Dr and Cr the same supplier) offsets nobody. A reclass to or from another supplier isn't a payment; a payment netted against another supplier counts its net; rows without a party (bank, cash, withholding) offset nothing, so withholding stays gross. Several parties on one side share another party's amount by their amounts. An entry without a Cash or Bank row (a contra, an offset) moves no money and doesn't count;
  - **invoices never count**: a January payment for a December invoice counts in January's year;
  - **card payments count too** (v1): the IRS has card processors report them on Form 1099-K, but Pacioli's payment methods don't mark a card;
  - **withholding**: totals are gross. No payment carries backup withholding in Pacioli today: a payment's `taxes` move tax between tax accounts, never through Cash or Bank.
- **Thresholds per box and year**, from the IRS's [Instructions for Forms 1099-MISC and 1099-NEC](https://www.irs.gov/instructions/i1099mec), revision 12/2026, for payments made in 2026: 1099-NEC box 1a $2,000; 1099-MISC box 1 $2,000, box 2 $10, box 3 $2,000, box 6 $2,000, box 10 $600 (`THRESHOLDS_1099`). Another year has no table (from 2027 the amounts may be adjusted for inflation, and the 12/2026 revision doesn't state 2025's), so `thresholds` must name each box in use (`{"NEC-1a": "2000.00"}`; the view: `t.NEC-1a=2000.00`), else `VALIDATION_ERROR` on `thresholds` naming them. A given threshold overrides the table.
- **The answer:** `reportable` (total at or over the box's threshold) and `belowThreshold`, each payee with form, box, `tinLast4`, `missingTin`, `threshold`, `total`, `payments`, `refunds` and its `documents`; `nonPayeesPaid` (suppliers paid in the year that aren't payees, so one not yet marked is noticed) and `nonPayeeTotals` (the same suppliers with what each was paid, refunds taken off); `warnings` (`TIN_MISSING` for a reportable payee, `CURRENCY_NOT_USD`, `NEGATIVE_TOTAL`); and `note`: check against the IRS instructions before filing. `format: "csv"`: one row per payee, columns pinned in `testUs1099`.
- **Not built:** a card payment method (a later issue), backup withholding, 1099-K, state filings, e-filing (FIRE/IRIS), the forms' print. The UI (a payee section on the party page, a 1099 page) is ui-dev's.
- **Status: preview, needs local review** (a US preparer, through the Human).

## United States: Form 990 summary (#94), preview

`get_form_990_summary {fiscalYear, firstTaxYear?, firstTaxYearShort?, statedGrossReceipts?, duesOnLine1b?, format?}`, `GET /api/view/form-990-summary?fiscalYear&firstTaxYear&firstTaxYearShort&format&stated.<year>&duesOnLine1b` and the form `US-990-PVIII` (`get_statutory_form`) (`regional/forms/us990.ts`, `agent-tools/tools/us990.ts`). Which Form 990 return a US tax-exempt organization files for a fiscal year, and the figures it rests on. Pacioli files nothing; every answer and the CSV start with "Preview: review with a US preparer. Not a filing."

- **Only a US nonprofit company:** one set up with the chart "United States - Nonprofit (net assets)" (`reportingPack: us-nonprofit`, #89). Any other company is refused with `BUSINESS_RULE_VIOLATION`, `details.reason: FORM_990_NOT_A_NONPROFIT`, and the message names the pack and how a company gets it (at setup; an existing company isn't converted).
- **Gross receipts** are the year's income: every income account, credits less debits, year-end closing entries left out. The books never net a cost into income (event and gaming costs and the cost of goods sold are expense accounts), so nothing is subtracted, as the IRS asks. A year only partly in the books (they start after its first day and it isn't the first tax year) gives a floor (`complete: false`, the year's source `books-floor`): it can prove 990, and it proves "not 990-N" when the years with it are already over the normally limit (`onFloor`); then the return is 990 at total assets of 500,000 or more, else 990-EZ, with the words "while the whole year's gross receipts stay under 200,000; 990 if they reach it". It never proves 990-N. The first tax year counts as in the books when they start within it (the organization began then); books that start after it don't have it, and it is stated.
- **The "normally $50,000 or less" test** goes by the organization's age, from `firstTaxYear`, not by how long its books have been in Pacioli: in its first tax year, 75,000 or less; in its second, an average of 60,000 or less over the first two; after that, an average of 50,000 or less over the three years ending with this one. The sum is compared with the limit times the years, so no rounding decides it. Each year comes from the books when it is wholly in them, else from `statedGrossReceipts` (`{fiscalYear, amount, source}`, e.g. from last year's return; refused for a year in the books, twice, before `firstTaxYear` or after `fiscalYear`). **A year nobody has is never taken as zero:** it is listed in `missing` (with `firstTaxYear` when that isn't given), the answer is `undetermined`, and `fromKnownYearsOnly` says what the years it has would give, labelled "Not the test".
- **The third tax year** (Appendix B goes by age: "between 1 and 3 years old", the first two tax years averaged; "three years old or more", the three years ending with this one). An organization formed after the first day of its first tax year is under three at the end of its third, and Appendix B doesn't say on which date the age counts. So in the third tax year, unless `firstTaxYearShort` is `false` (it existed on that day: the three-year rule), both rules are run (`normally.ageQuestion`): when they agree, the answer stands and says so; when they differ, the answer is `undetermined`, "the normally test's rule is the preparer's question", with both results. Pacioli doesn't choose.
- **The return:** 990 when this year's gross receipts reach 200,000. Else 990-N when gross receipts are normally within the limit, whatever the assets: the Instructions for Form 990 (General Instruction A) except an organization eligible for 990-N from the assets limit, so at total assets of 500,000 or more it may file 990 instead, not 990-EZ. Else 990 when total assets at the year's end reach 500,000, 990-EZ when not. Without the test, the answer is undetermined and says "990-N or 990" when assets reach 500,000. `reasons` say why; `mayInstead` names the bigger returns it may file; `assumes` lists what it takes for granted (not a private foundation, not a 509(a)(3) supporting organization, not a church or governmental unit).
- **The thresholds are data** (`FORM_990_THRESHOLDS`): each row has its limits, `effectiveFrom`, its IRS `source` and `checkedOn` (2026-12-08), so a change is a data edit and a test.
- **A private foundation** (#105-1): for a year the company's organization type is `private-foundation` on its first and last days, `returnType` is **990-PF** whatever its size, because "Private foundations exempt under section 501(a)" file it every year, electronically (Instructions for Form 990-PF (2025), "A. Who Must File" and "Required electronic filing"; `FORM_990PF_RETURN`, checked 2026-12-11). `privateFoundation` is true, `threshold` null, and `foundationSource` names the instructions. The Form 990 lines (Parts VIII and IX) are kept for reference under `formLinesNote` ("… Pacioli doesn't prepare its summary yet."), and `notCovered` names the foundations Pacioli doesn't cover: private operating foundations, exempt operating foundations and charitable trusts treated as foundations. A year that is a foundation's on one of those days only is `undetermined`, the preparer's question. A foundation's own accounts (4911, 4941, 4950) fall on Part VIII line 11d there; the 990-PF summary (#105-6) places them.
- **Part VIII, Statement of Revenue (column A)** is the form `US-990-PVIII` on the #32 engine, by account number, so a company's own sub-accounts land on their group's line. It applies only to a company on the nonprofit chart (it needs 4140, 4320, 4340 and 8400). Income is shown positive.
  - 1c fundraising events (contributions): 4320 Event sponsorships. 1e government grants: 4140. 1f all other contributions: the rest of 41xx, with 4130 In-kind on its own sub-line (1f.1) so the 1g memo (noncash contributions) reads it without counting 4130 twice. 1a and 1d have no account in the pack.
  - 2 program service revenue: 2a 4210 Program fees, 2b 4220 Membership dues, 2f the rest of 42xx; 2c–2e are empty in this preview.
  - **Membership dues are on line 2 by default** (members get benefits for them: program service revenue). When an account's dues give members no significant benefit, they are contributions, on **1b**: name the account in `duesOnLine1b` (`["4220"]`; the view: `duesOnLine1b=4220`). Only income accounts under 4100 or 4200 can go there, not 4130, 4140 or 4210. 4220 then leaves 2b, which says so.
  - 3 investment income: 4910. 8a fundraising events' gross income: 43xx except 4320 and 4340, less 8b their direct costs (81xx–83xx). 9a gaming: 4340 Raffles and other gaming, less 9b 84xx Gaming prizes and direct costs. 11 other revenue: 4920, 4930 (discounts, net, usually negative) and the rest of 49xx.
  - 4, 5, 6d, 7d and 10c have no account in the pack and say so. 10a–c stay empty until a sales-of-inventory account exists (9100 Cost of goods sold would be 10b).
  - 4800 (net assets released from restrictions, #90) is not revenue: a release debits and credits it, so it nets to zero; the coverage leaves it out.
  - **Line GR** is gross receipts as the IRS counts them, 12 + 8b + 9b (6b, 7b and 10b have no account). The summary's `partVIII.check` compares it with `grossReceipts` from the books. An income account no line takes (a company's own 4500) is in `partVIII.unmapped` and `leftOut`, and the check shows the difference.
- **Part IX, Statement of Functional Expenses** is in the summary (`partIX`), not a form: the engine's columns are dates, not functions. The column is the account's group: 5xxx (B) program services, 6xxx (C) management and general, 7xxx (D) fundraising; (A) is their total. The line is by account: x100 salaries and benefits on 7 (lines 5, 8 and 9 need a split the pack doesn't have), the payroll taxes 5110, 6110 and 7110 (#103) on 10, 6200 on 11g, 5200 and 7200 on 13, 5300 and 6300 on 16, 6400 on 22, and 5400, 7300 and 69xx on 24e. An expense account no line names goes on 24e under its column and is listed in `unmappedToLine`. Left out, in `notInPartIX` with where they go: 81xx–84xx (Part VIII 8b, 9b), 9100 (10b), 9200 and 9300 (stock), 6960 (exchange differences, which the preparer places). `partIX.check` ties line 25 to the year's expenses less those. Only Form 990 needs Part IX (`requiredFor: ["990"]`); it is always given, as information.
- **The CSV** (`format: "csv"`): the summary as `key,value` rows with the preview line first, then Part VIII (`part,line,label,amount,accounts,note`; an empty line has no amount and says why) and Part IX (`part,line,label,total,program,management,fundraising,accounts`), then any unmapped accounts and those left out of Part IX.
- **Not built yet:** the UI page (ui-dev); 990-EZ's own line layout; schedules (A, G), e-filing and state returns.

## United States: a homeowners' association's Form 1120-H (#104 P5), preview

A homeowners' or condo association may file Form 1120-H for a year when three tests are met (Instructions for Form 1120-H (2025), Items B–D, and Regulations section 1.528-4 for the homes test):
- **gross income:** at least 60% is exempt function income, what owners pay as owners, such as assessments, dues and fees;
- **expenditures:** at least 90% are for the association's property. Capital spending counts; transfers to funds held for future costs (such as the reserve) and investments don't;
- **homes:** at least 85% of the units' area is used as homes (a condominium), or 85% of the lots are zoned residential (a residential association).

`get_form_1120h_preview {fiscalYear}` reads the year from the books, with closing entries left out. Each account is classed by its number on the association chart: assessments (41xx), late fees (4200) and discounts (4930) are exempt function income; member use fees (4300) and interest (4910, 4950) aren't; income taxes (6800) aren't spending on the property. Each default with a question behind it carries a note beside its account, and an income account the defaults don't name is other income, listed for review. The units and the kind of association come from Settings, Association and the units list.

When the tests allow the form, the preview shows lines 1–20: gross income other than exempt function income by line, the directly connected deductions, the 100 specific deduction, taxable income and the tax at 30%. When a test fails, it says which, by how much, and that the association would file Form 1120 for the year; no Form 1120-H figures are shown. It also shows the due date (the 15th day of the 4th month after the year ends) and the yearly choice between Form 1120-H and Form 1120. Pacioli doesn't compare the two forms, and doesn't cover timeshare associations.

**The owner's choices (#104 P5b).** Which income is exempt function income, which line other income goes on, and which expenses are directly connected to the taxable income are the preparer's calls. The owner records the answer once, from a fiscal year on, in the approval page's settings, under Accounts on Form 1120-H (`POST /api/approvals/settings` `form1120hCount`):
- an income account counts as exempt function income, or as other income on a line 1–7;
- an expense account counts as spending for the association's property or not, and directly connected on a line 9–15, or not;
- or it goes back to Pacioli's default by number.

The preview follows the choice in force for its year, shows it beside the account with Pacioli's default ("Counts as exempt function income from 2026, as you recorded ('…'). Pacioli's default: other income, line 7."), and lists the choices in `counts`. An agent reads them and never records one. An account can't be split between classes: move the part into an account of its own.

## United States: a private foundation's excise tax (#105-4), preview

`get_form_990pf_excise_tax {fiscalYear}` and `GET /api/view/form-990pf-excise-tax?fiscalYear` (`regional/forms/us990pf.ts`, `agent-tools/tools/us990pf.ts`), with `set_account_investment_share {account, investmentShare}`. The excise tax on net investment income (Form 990-PF Part I column (b), Part IV, Part V), from the trial balance for the year, closing entries left out. Only for a year the company is a private foundation on its first and last days; otherwise it's refused in the owner's words (`EXCISE_NOT_A_FOUNDATION_YEAR`, or `EXCISE_PART_YEAR` for a year that is a foundation's only in part). Viewers read it, as they read the Form 990 summary.

- **Investment income:** 4910 and 4911, dividends and interest (Part I lines 3–4). Rents and royalties have no accounts yet. Other income accounts numbered 49xx, in the 4900 group or not, with a movement are listed in `unmapped` and not counted; 4920 and 4930 are not investment income.
- **Capital gains:** 4941 (line 7, Part IV). A net loss counts as 0: it doesn't reduce other investment income and isn't carried to another year (Instructions, Part IV). 4950, the unrealized gains and losses, never counts.
- **Investment expenses:** 6500 in full; each other account under 6000 at the part counted as an investment expense (`Account.form990pfInvestmentShare`, a percent to the hundredth, 0 unless set, the zero listed in `noShareNote`); 6600 never. The part is set by `set_account_investment_share`: master data, recorded (`AccountInvestmentShareChanged`), no approval, refused on an account not under 6000, on a group, on 6500 and 6600, and over 100. It isn't dated: every year's preview reads it.
- **Net investment income** (line 27b) never goes below 0. **The tax** is NII × the dated rate, half up to the cent: 1.39% for tax years beginning after 2019-12-20 (IRS, "Tax on net investment income"; Instructions for Form 990-PF (2025), Part V; `FOUNDATION_EXCISE_RATES`, checked 2026-12-11). An earlier year is refused (`EXCISE_RATE_NOT_ON_RECORD`).
- **Payments:** the year's debits to 2600 - Excise tax payable in entries that credit a bank or cash account (`paidInYear`). Other debits to 2600, such as an accrual corrected down, aren't payments (`otherDebitsOn2600`, 105-4b). They settle what 2600 owed at the year's start (`owedAtStart`, last year's tax) first (`settledPrior`), and the rest is the year's estimated tax (`estimatedPaid`). When 2600 owed nothing at the start, a payment of last year's tax can't be told apart, so `leftIsFloor` is true and the words say "at least" (Product/UX words-105-4 S3). Estimated tax is required when the tax is 500.00 or more; any underpayment penalty is figured on Form 2220, by the preparer.
- **Not built yet:** rents and royalties, the exempt operating foundation's exception, tax credits; the 990-PF summary (#105-6) and the UI page (ui-dev).
- **Status: preview, needs local review** (a US preparer, through the Human).

## United States: a private foundation's minimum distribution (#105-5), preview

`get_form_990pf_distribution {fiscalYear}` and `GET /api/view/form-990pf-distribution?fiscalYear` (`regional/forms/us990pfDistribution.ts`, `agent-tools/tools/us990pfDistribution.ts`), with the owner's `form990pfFigure` on `POST /api/approvals/settings` (`agent-tools/form990pfFigures.ts`). Form 990-PF Parts IX–XII for a year the company is a private foundation, from 2025 (Instructions for Form 990-PF (2025), www.irs.gov/instructions/i990pf; `FORM_990PF_DISTRIBUTION_YEARS`, checked 2026-12-12). Viewers read it.

- **Part IX:** 1a the average of the month-end investment values (#105-3a). A month without a value is in `missing.months` and the answer isn't `decided`; `fromKnownMonthsOnly` is a field with no words (Product/UX Q2). 1b the average over the months of (the cash, 1000, at the month's start + at its end) ÷ 2. 1c other assets and 2 acquisition indebtedness are the preparer's: 0 when no asset outside 1000, 1400 and 1900 (or no 2700) has a balance at a month end, otherwise undetermined until the owner records the figure. 4 is 1.5% of 3; 6 is 5% of 5, and for a short year × its days ÷ 365 (366 when it ends in a leap year).
- **Part X:** 6 less the year's excise tax (#105-4); 2b, 4 and 6 are 0 and the preparer's.
- **Part XI:** grants paid are 5500 less the change in 2500 Grants payable, less any grant reduced back to income (Dr 2500 / Cr 4920, an earlier year's grant the board withdrew), which pays nothing (tools r194, verifier-2 S2-1). The charitable expenses are 5xxx, and 6xxx less the investment share, 6400 depreciation, 6500 and 6600. They're turned to the cash basis by the year's change in 2010, 2100 and 2200 (the cash sentence by direction; the preparer confirms it). 7xxx and other expenses are listed, not counted.
- **Part XII:** the qualifying distributions go to last year's undistributed income first (4a), then this year (4d), the rest out of corpus (4e). Extra distributions of the five years before are applied oldest first (5); the oldest year's remainder ages out (8); 6f is what to distribute by the end of next year. Last year's figures come from Pacioli's own answer when that year is wholly in the books and a foundation's, from 2025; otherwise the owner records them once (`kind: opening`), refused for a year that comes from the books.
- **Warnings:** due (last year's amount, from 90 days before the year's end), late (on a closed year, naming the 30% tax), expiring (the oldest carryover, in the year in progress).
- **Not built yet:** the elections (4b, 4c, 7), program-related investments, set-asides, income tax on unrelated business income, blockage; the Grant record's own figures; the summary (#105-6) and the page (105-7).
- **Status: preview, needs local review** (a US preparer, through the Human).


## A foundation's grants, read (#105-2c)

`get_grants {fiscalYear?}`, `get_grant {name}` and `GET /api/view/grants?fiscalYear` or `?name` (`agent-tools/tools/grants.ts`), read from the Grant record (105-2a, `models/foundation/grants.ts`). Nothing is written.

- **The list:** a headline ("2 grants: 33,000.00 approved, 18,000.00 paid, 15,000.00 left to pay; …"), the totals, and each grant with its relationship and status in the form's order, its purpose and its history line.
  - The totals count grants whose commitment entry is posted, and posted payments and reductions only.
  - What waits for approval is shown, not counted.
  - With a fiscal year, the list adds Part XIV lines 3a and 3b.
- **One grant:** each entry, with its state (posted, waiting for approval, or cancelled and not counted), and Part XIV for each fiscal year it's in.
- **Readers (#95):** the owner, an approver and a viewer. A viewer's "none yet" has no "comes to you to approve", and each read is recorded.
- **Refused:** a name that isn't a grant (NOT_FOUND), and the list for a company that has never been a private foundation (NOT_A_FOUNDATION).

## Form 990-PF summary (#105-6, preview)

`get_form_990pf_summary {fiscalYear, format?}` and `GET /api/view/form-990pf-summary?fiscalYear` (`regional/forms/us990pfSummary.ts`, `agent-tools/tools/us990pfSummary.ts`). Lines from the Instructions for Form 990-PF (2025), Parts I and II (www.irs.gov/instructions/i990pf, checked 2026-12-12).

- **Part I.**
  - **Column (a)**, by number:
    - income: 41xx on line 1, 4910 on 3, 4911 on 4, 4941 on 6a, and 42xx, 43xx, 4920 and 4930 on 11;
    - expenses: salaries (5100, 6100, 7100) on 14, 6200 and 6500 on 16c, 6600 on 18, 6400 on 19, 5300 and 6300 on 20, other 5xxx–8xxx on 23, and 5500 on 25.
  - **4950** (unrealized gains and losses) is not on Part I.
  - **Other accounts** are listed in `unplaced` for the preparer.
  - **Column (b)** comes from `get_form_990pf_excise_tax`: 4910 and 4911, the counted share of shared 6xxx costs, 6500, and line 7's capital gain.
  - **Column (d)** is on the cash receipts and disbursements method, as Section I of the instructions directs. It comes from `get_form_990pf_distribution`'s Part XI: charitable expenses, the change in payables on line 23, and grants paid on 25.
  - **Column (c)** is left empty, with the words for when it's needed.
  - **`check`** compares Part I with the trial balance's revenue and expenses for the year.
- **Part II.**
  - **Book values:**
    - assets: 1010 on line 1, the rest of 1000 on 2, 1100 on 3 (1150 on 4), 1200 on 9, 1300 on 8, 1400 on 13, 1500 on 14, and others on 15;
    - liabilities: 2010, 2100 and 2200 on 17, 2500 on 18, 2400 on 19, 2700 on 21, and others on 22;
    - net assets: 29 = 16 − 23, with 3200's balance on 25.
  - **Column (c)** is cash at book, plus investments at the recorded year-end value (`get_investment_values`). Without one, it's empty, with where to record it.
- **The rest:**
  - Parts IV–V and IX–XII, as their tools;
  - Part XIV: grants paid and approved-but-unpaid in total (5500 less the change in 2500; 2500 at the year's end), and line by line from the Grant record (105-2a): 3a, each grant's payments in the year; 3b, each grant approved in the year with what's left at its end (not an older grant still unpaid). Grant payments that no Grant record holds are counted and named for the preparer (tools r194);
  - `dueDate`: the 15th day of the 5th month, with the weekend and holiday rule, and Form 8868 ("does not extend the time to pay tax", Instructions for Form 8868 (01/2026));
  - `notInSummary`.
- **`get_form_990_summary`** for a foundation's year gives `form990pfSummary: {route, fiscalYear}`.
- **Words that depend on the date** (105-6's follow-up): `dueWords` and the headline go into the past tense once the company's today is after the due date, or after the end of next year. `check.words` names what makes up the books' figures when more than Part I has them.
- **The CSV's Parts IX–XII rows** carry the form's printed titles (Form 990-PF (2025), pages 8–9). The form's face also confirms lines 24 and 26: "Total operating and administrative expenses" and "Total expenses and disbursements".

## United States: a private foundation's investment values (#105-3a), preview

The minimum distribution (Form 990-PF Part IX) needs the fair value of the foundation's investments at every month's end. The owner records each one from the custodian's statement, on the approver's settings (`investmentValuation`: the account, the month's last day, the value and where it comes from), and each recording is an approver action. The agent reads the statement and fills the card for the owner, but never writes a value. A correction is a later row for the same account and month: the latest is read, and each recording names its approver action ("Recorded as {id}.").

`get_investment_values {fiscalYear}` lists each month end up to today. For each investment account (a leaf under 1400 - Investments, but not 1490, which holds the difference between cost and value), it says whether the account held investments that month (a balance at the month end, the consistent valuation day of Treas. Reg. §53.4942(a)-2(c)(4)), gives its value, and names what's missing. Dividends, interest (4911) and realized gains (4941) are grouped by the custodian account their entry touches. Income in an entry that touches none, or more than one, is listed, so it can be recorded against the account it came into; the year's totals still count it. A value dated before the fiscal year the books were set up in is refused. Bringing the books to the recorded values (`draft_fair_value_adjustment`, 105-3b) is agent-dev's and comes later.

## United States: Schedule C summary (#99), preview

`get_schedule_c_summary {year, received1099?, format?}`, `GET /api/view/schedule-c-summary?year&format`, `set_account_schedule_c_line {account, line}` and the page Reports → Schedule C (`regional/forms/usScheduleC.ts`, `agent-tools/tools/usScheduleC.ts`). A US sole proprietor's or single-member LLC's year on Schedule C (Form 1040), Profit or Loss From Business. Pacioli files nothing; every answer and the CSV start with "Preview: review with a US preparer. Not a filing."

- **Only a `sole-proprietor` company** (#98's organization type; it has the Standard chart, and a change from `c-corp` keeps the chart). Any other company: `BUSINESS_RULE_VIOLATION`, `SCHEDULE_C_NOT_A_SOLE_PROPRIETOR`.
- **Only a year in the dated table** (`SCHEDULE_C_YEARS`): 2026, from the [2026 form](https://www.irs.gov/pub/irs-pdf/f1040sc.pdf) and the [2026 instructions](https://www.irs.gov/instructions/i1040sc), checked 2026-12-09. The lines are as that year's form prints them (16a/16b/16c, with 16b vehicle loan interest new for 2026; 27a energy efficient buildings, 27b other expenses). Other expenses are on **27b**: issue #99's text, written before the 2026 form, says 27a. Another year is refused on `year`, naming the years the table has.
- **Each income and expense account goes on one line:** the company's own (`Account.scheduleCLine`, set by `set_account_schedule_c_line`; a group's line for its sub-accounts), else its default: by type (cost of goods sold and stock types on 4, depreciation on 13), the Standard chart's accounts by name (Office Rent on 20b, Salary on 26, Entertainment Expenses outside), else words in a company's own account's name (meals on 24b, software and subscriptions on 18, …). An account nothing places is listed in `unmapped`, by name and amount, never guessed. `outside`: never on Schedule C (entertainment; the owner's own health insurance, which is Schedule 1 line 17).
- **Meals** (24b) at the year's percent (50%): the total, the deductible half and the other half are in `meals`; the 80% hours-of-service exception is listed, not applied.
- **Part III** from the stock accounts: 35 at the year's start, 41 at its end, 42 the line-4 accounts, 36 to 39 together as the difference.
- **Line 31 ties to the year's P&L** (closing entries left out): `tie.differences` names each gap (the meals not deductible, each account outside, each unmapped account); `ties` and `difference`. `ties` only means the arithmetic holds: while any account is unmapped, `complete` is false and `tie.unplaced` gives the count and what leaving them out does to line 31 (negative: lower, income left out), and line 31's note and the tie's say it isn't final (Product/UX, task 99 v2).
- **Listed, never decided:** line 30 (home office; amount null, line 31 is before it), the vehicle method (with the year's standard mileage rates), depreciation (the books' figure is the book figure; Form 4562 elections are the preparer's), self-employment tax (Schedule SE; a preview of it is below), the meals exception. The owner's draws (equity) are listed as never on Schedule C.
- **The 1099-NEC and 1099-K forms the owner received** are saved for the year (the owner on the Schedule C page, or the agent with `record_1099_received`; #174), or come with the tool's call (`received1099`, for that read only), matched against line 1, never booked.
- **The header (#172), stated by the owner, never assumed:** `header.lineF` (the accounting method: cash, accrual or other with words), `header.inventory471c` (the small business taxpayer's inventory treatment, from the 2026 instructions' Part III, "Exception for small business taxpayers": `inventory` keeps one and values it in Part III, `supplies` treats it as nonincidental materials and supplies, `books` follows the books' own financial accounting treatment) and `header.lineJ` (Forms 1099 filed, or to be filed). The owner saves them on the Schedule C page (POST /api/approvals/settings `scheduleCChoices`, owner only, one approver action; table `ScheduleCChoice`, append-only). Line F and 471(c) carry to later years until changed; line J is the year's own. Until stated, each says "not set". A read may pass `accountingMethod`, `inventory471c` or `filed1099` for that read only (`from: "argument"`). `header.lineI` is the books': yes when a supplier marked as a 1099 payee was paid at or above its box's threshold (`get_1099_totals`), otherwise no, from the marked suppliers only; line J is `asked` only when line I is yes. Part III's figures don't change with the 471(c) answer: that's the preparer's.
- **Status: preview, needs local review** (a US preparer, through the Human).

## United States: Schedule SE and Form 1040-ES's dates (#177), preview

`get_schedule_se_preview {year, asOf?}` and `GET /api/view/schedule-se-preview?year&asOf` (`regional/forms/usScheduleSE.ts`, `agent-tools/tools/usScheduleSE.ts`). What a US sole proprietor's books give Schedule SE (Form 1040), Self-Employment Tax, for a year to date. Schedule SE's only figure from the books is the business's line 31, so these are business figures. Pacioli files nothing, and gives no income tax, safe harbour or amount to pay.

- **Only a `sole-proprietor` company and only 2026** (`SCHEDULE_SE_YEARS`), checked 2026-12-15 against:
  - the [2026 form](https://www.irs.gov/pub/irs-pdf/f1040sse.pdf) and its [instructions](https://www.irs.gov/instructions/i1040sse);
  - SSA's notice for the $184,500 wage base ([90 FR 49047](https://www.federalregister.gov/d/2025-19763));
  - [Form 1040-ES (2026)](https://www.irs.gov/pub/irs-pdf/f1040es.pdf) for the payment dates.
- **Line 31 is the Schedule C summary's own,** from January 1 to `asOf`: today when left out, or December 31 once the year has ended. Nothing is annualized: the year's whole wage base is set against the profit so far.
- **The lines:** 4a is line 31 × 92.35%; 10 is 12.4% of that up to the wage base; 11 is 2.9% of all of it; 12 is their sum; 13 is half of 12. Each is rounded half up to the cent, and the next line reads the rounded one.
- **Net earnings under $400** (line 4c, to the cent): the form stops, so there's no tax figure. **A loss or zero:** no figure but line 31, and the words that there is no self-employment tax from this business.
- **While an account is on no Schedule C line,** `complete` is false, and `summary` itself starts "Not final" and never says there's no self-employment tax: income left out of line 31 could turn it into tax.
- **`leavesOut` names what the books don't have:** wages from a job (they use up the social security maximum first), other businesses, a spouse's business, the 0.9% Additional Medicare Tax, church employees, the optional methods, line 30 and tax depreciation, and income the tax doesn't apply to.
- **On the Schedule C page** (`/schedule-c`), a section under the sheet shows it, with its own read (`ui/src/components/ScheduleSeSection.vue`). A link under the year goes to it. It isn't in the print or the CSV, and it isn't shown where Schedule C is refused.
- **Form 1040-ES's four dates** are each payment's 15th, moved past a Saturday, Sunday or legal holiday to the next business day. A spec pins them to the dates the form prints.
- **Status: preview, needs local review** (a US preparer, through the Human).

## Vietnam: VAT return 01/GTGT (#109 part 1), preview

`get_vat_return {period, carriedForwardIn?, adjustmentDown?, adjustmentUp?, takenOver?, investmentOffset?, refundRequested?}` (`agent-tools/tools/vatReturn.ts`). This is the VAT return for the deduction method (*phương pháp khấu trừ*), read-only, for a month (`"2026-10"`) or a quarter (`"2026-Q4"`).
- **Pacioli never files or submits it.** Every answer starts with "Preview: a Vietnamese accountant must review this before it is used. Pacioli never files or submits a tax return." The refusals carry the same sentence in `details.preview`.
- **No page this round:** ui-dev adds one later.

### Sources

- **The form, read:** Mẫu số 01/GTGT, Appendix II of **Circular 89/2026/TT-BTC** (30/06/2026). I read the signed text (the Ministry of Finance's signature, 15/07/2026), pp. 241–243: the form and its notes 1–7. The copy is hosted by a commercial site (luatvietnam.vn's PDF of the official text), because the government portals (vbpl.vn, datafiles.chinhphu.vn) had no copy we could reach.
- **In force from 01/07/2026:**
  - Art. 99.1: in force from that date.
  - Art. 99.3: it repeals Circular 80/2021 and its amendments (94/2025, 21/2026).
  - Art. 100.1: returns for tax periods before 01/07/2026 keep the forms in force then.
- **Periods before 2026-07 are refused.** The earlier form (Circular 80 as amended) was not read from a primary source, so those periods get `BUSINESS_RULE_VIOLATION`, `details.reason: VAT_RETURN_FORM_NOT_VERIFIED`.
- **Monthly or quarterly**, Art. 19.1:
  - monthly is the rule;
  - quarterly is the company's choice when the previous year's revenue was 50 billion đồng or less;
  - one form for both, through [01b] "Tháng … /Quý …".
  - `declares` and `periodLabel` follow from `period`. Pacioli keeps no setting for it yet.
- **The 8% rate, secondary sources only.** The form has no 8% line.
  - **The rate itself:** Resolution 204/2025/QH15 and Decree 174/2025/NĐ-CP put 10% goods at 8% from 01/07/2025 to 31/12/2026. Task vn12 (12-16) read both signed texts in the Official Gazette (Công báo No. 849+850 and 895+896): the cut ends with 31/12/2026, and no extension to 2027 was found.
  - **On the return:** secondary practitioner guidance (not the signed text) says 8% sales go on [32]/[33] with the reduced tax, together with the decree's reduction appendix. That guidance dates from the Resolution 101/2023 period.
  - Pacioli does this, marks [32]/[33] `basis: "secondary"` when there are 8% sales, and gives the 10% and 8% parts in `reducedRate`. It does not produce the reduction appendix.

### The indicator map

| Indicator | Label (as printed) | Pacioli |
|---|---|---|
| [21] | Không phát sinh hoạt động mua, bán trong kỳ | `true` when the period has no sales and no purchase invoice. |
| [22] | Thuế GTGT còn được khấu trừ kỳ trước chuyển sang | `carriedForwardIn` (the last return's [43]). Else from the ledger: 1331's balance less 33311's on the day before the period, when more than zero (`source: "ledger"`). With a stated figure, the ledger's is shown beside it (`fromLedger`). |
| [23] / [24] | Giá trị và thuế GTGT của hàng hóa, dịch vụ mua vào | Every purchase invoice in the period's purchase VAT list (`get_vat_invoice_list kind purchase`, by posting date), every category. The VAT is what the invoices posted to 1331. |
| [23a] / [24a] | Trong đó: hàng hóa nhập khẩu | Not filled (`notFilled`): the books don't mark imports. VAT paid at customs (33312 → 1331) is on no purchase invoice, so it shows as a ledger difference. |
| [25] | Thuế GTGT … được khấu trừ kỳ này | = [24]. The books carry input VAT on 1331 only when it is deducted. VAT kept in the cost (an invoice with no VAT template) is in [23] but not [24]; `purchasesWithoutVat` lists those purchases by category. |

**VAT withheld for a foreign contractor** (agent r186, **secondary**; see "FCT VAT in [23]/[24]/[25]" below) is added to [23], [24] and [25] when the caller names the contractors in `fctContractors`.
| [26] | … không chịu thuế GTGT | KCT sales. |
| [29] | … thuế suất 0% | 0% sales. |
| [30] / [31] | … thuế suất 5% | 5% sales and their VAT. |
| [32] / [33] | … thuế suất 10% | 10% sales and their VAT, **plus 8%** with its reduced VAT (secondary, above). |
| [32a] | … không kê khai tính nộp thuế | KKKNT sales. |
| [32b] | … không tính vào giá tính thuế GTGT | Not filled (note 3): the books don't tell these apart; 0 in [27]. |
| [27] / [28] | … chịu thuế GTGT | [27]=[29]+[30]+[32]+[32a]-[32b]; [28]=[31]+[33], as printed. |
| [34a] | … không thuộc phạm vi điều chỉnh của pháp luật thuế GTGT | Not filled (note 4, Decree 181/2025 Art. 40.2); 0 in [34]. |
| [34] / [35] | Tổng doanh thu và thuế GTGT … bán ra | [34]=[26]+[27]+[34a]; [35]=[28]. |
| [36] | Thuế GTGT phát sinh trong kỳ | [35]-[25]. |
| [37] / [38] | Điều chỉnh giảm / tăng | `adjustmentDown` / `adjustmentUp` (note 5). Else 0, and listed in `notFilled`. |
| [39a] | Thuế GTGT nhận bàn giao được khấu trừ trong kỳ | `takenOver` (note 6: an investment project, a closed branch, a division or merger). Else 0, listed. |
| [40a] | … phải nộp của hoạt động sản xuất kinh doanh | ([36]-[22]+[37]-[38]-[39a]) when ≥ 0. |
| [40b] | … dự án đầu tư được bù trừ | `investmentOffset` (note 7, from 02/GTGT), at most [40a] (refused beyond). Else 0, listed. |
| [40] | Thuế GTGT còn phải nộp trong kỳ | [40a]-[40b]. |
| [41] | Thuế GTGT chưa khấu trừ hết kỳ này | The same expression when ≤ 0, **given as a positive amount**. The form prints it as "≤ 0", yet it also requires [42] ≤ [41] and [43]=[41]-[42]. |
| [42] | Thuế GTGT đề nghị hoàn | `refundRequested`, at most [41] (refused beyond). Else 0. |
| [43] | … còn được khấu trừ chuyển kỳ sau | [41]-[42]. |

### The ledger tie and issues

- **`ledger`** compares the period's movement on 33311 with [28], and on 1331 with [24].
  - **Left out and listed** (`settlementsLeftOut`): entries that only settle VAT. That is 33311 debited against 1331 (the offset, `kind: "offset"`), or against a bank or cash account (the payment, `"payment"`). Also, from r182, 1331 credited against bank or cash debits alone that sum exactly (a refund received, `"refund"`).
  - **Named as a difference** (`differences`): any other entry on either account, for example import VAT, or a journal entry posting VAT by hand. `ties` is then `false`, and `issues` has `LEDGER_DIFFERS`.
  - **The return itself still comes from the VAT lists.**
- **`issues`** also has `SALES_WITHOUT_VAT_CATEGORY`: sales lines with no VAT template, left out of every line and named.

### FCT VAT in [23]/[24]/[25] (agent r186), secondary

**Circular 89/2026's notes to 01/GTGT (pp. 241–243) were not read for this.** What is built rests on secondary practitioner guidance, not the signed text, written on Circular 80/2021 and on Circular 89/2026. It says [23]/[24] include the tax-payment vouchers (chứng từ nộp thuế). Task 109q read that the VAT withheld for a foreign contractor is deductible input, with the payment voucher (Circular 69/2025 Art. 6). An accountant should confirm the lines and the period against the circular's notes.

- **The input:** `fctContractors`, optional, with the same shape as `get_fct_return`'s `contractors`.
- **The figures:** for each month of the period, `get_fct_return`'s (7) for each decided contractor with VAT goes into [23], and its (9) into [24] and [25].
  - It goes **in the month the VAT is withheld**. The deduction needs the voucher for paying that VAT to the state, so a withholding not yet paid may belong in a later return. `fctInput.caveat` says so.
  - Each line shows its FCT part as `ofWhichFct`, with `basis: "secondary"`. `fctInput` gives the rows by month and contractor, the undecided contractors, `read` and `caveat`.
- **The tie:** a named contractor's entry (a document with the contractor on a payable line) is left out of the 33311 tie, because that VAT is declared on 01/NTNN, not in [28]. Its 1331 stays in the 1331 tie, against [24].
  - These entries are listed in `ledger.fct`.
  - `FCT_VAT_NOT_ON_1331` is raised when their 1331 isn't the FCT VAT in [24], meaning the deduction isn't booked as declared.
  - `FCT_UNDECIDED` names a contractor that isn't decided yet.
- **Without `fctContractors`:** a withholding stays a ledger difference. When such an entry credits 33311 and has a party on a payable line, `LEDGER_DIFFERS` names it and says to name the contractor.
- **Booking the deduction:** on an entry with the contractor's payable. For example, reclass the VAT out of the cost: Dr 1331 / Cr 331 (the contractor), Dr 331 (the contractor) / Cr expense.
- **[22] from the ledger assumes** the earlier returns' VAT was settled before the period starts. The line says so in its `caveat` and names the two cases where it isn't the last return's [43]; state `carriedForwardIn` for them:
  - **A refund asked for ([42]) and not yet received:** 1331 still holds it, so the ledger's figure is too high by it.
  - **An earlier payable still unpaid while a later period ended in credit:** 33311 still holds it, so the figure is too low by it.

### HTKK XML (not this round)

- The tax portal checks the XML that HTKK exports against an XSD. Its error is "Tờ khai không đúng định dạng với XSD" (secondary: dhtaxlaw.com.vn).
- HTKK 5.8.4 updated 01/GTGT and 02/GTGT, and is required from 19/11/2026 (Tạp chí Thuế–Hải quan, the Ministry of Finance's magazine).
- No published schema, version or element names were found. They would have to come from the HTKK install package or a file it exports.

### Not built yet, and status

- **Not built yet:**
  - the page (ui-dev);
  - the HTKK XML;
  - the reduction appendix for 8%;
  - attachments 01-2, 01-3, 01-6, 01-7 and 01-8/GTGT;
  - the forms before 2026-07;
  - a setting for monthly or quarterly;
  - marking a purchase as imported or as not deductible.
- **Status: preview, needs local review** (a Vietnamese accountant, through the Human).

## Vietnam: PIT withheld 05/KK-TNCN and the CIT quarters (#109 part 2), preview

> Bản xem trước, cần kế toán rà soát. Every answer carries the sentence
> "Preview: a Vietnamese accountant must review this before it is used.
> Pacioli never files or submits a tax return."

### Sources

Read in the signed text of **Circular 89/2026/TT-BTC** (the same PDF as part 1, sha256 `497962ba…216d`, a scan; pages rendered and read):

- **05/KK-TNCN, Appendix II, pp. 307–309:** the form, [01]–[45], and its notes. Its period is "[01] Kỳ tính thuế: Quý … năm …", **a quarter only**.
- **Art. 22.1(a), p. 49:** payers of wages declare the tax withheld by quarter and finalise it yearly ("khai theo quý và quyết toán năm"). Appendix I point 7.1(a.1), p. 207, lists 05/KK-TNCN (with 05-1/PBT-KK-TNCN for allocation to provinces) under the quarterly dossier. So `get_pit_return` refuses a month (`PIT_RETURN_QUARTERLY_ONLY`), even though the brief said "monthly or quarterly". It also refuses a quarter before 2026-Q3 (`PIT_RETURN_FORM_NOT_VERIFIED`; Art. 100.1).
- **Art. 21.1(a), p. 42:** CIT is paid provisionally by quarter and finalised yearly.
- **Art. 21.3, p. 45:**
  - (a) provisional payment follows **Art. 24 of Decree 252/2026/NĐ-CP**;
  - (b) each quarter's amount comes from that quarter's results;
  - (c) what was paid is set against the year's finalised tax.

  The circular states no share. No quarterly CIT return is filed in the general case.
- **Appendix I point 6.2(b), pp. 205–207:** the 03/TNDN dossier and its appendices (below).
- **Decree 252/2026/NĐ-CP**, the signed text (Official Gazette No. 401, 16 July 2026; printed pages 9, 22 and 49 read by the dev and the verifier):
  - Art. 24(2): each quarter is paid by the last day of the next quarter's first month;
  - Art. 24(3)(a): the four quarters' payments must reach 80% of the finalised tax;
  - Art. 24(3)(b): late-payment interest on what was short, from the day after the fourth quarter's last day until it is paid.

### When each return is due

`regional/vnTaxDeadlines.ts` (issue 109 F, task vn11), a dated table with the article of each rule. The server gives the date as `deadline`; no page works one out.

| What | Last day | Where |
|---|---|---|
| A return by month (01/GTGT) | the 20th of the next month | Decree 252/2026 Art. 10(2) |
| A return by quarter (01/GTGT, 05/KK-TNCN) | the last day of the next quarter's first month | Art. 10(3) |
| A finalisation (03/TNDN, 05/QTT-TNCN) | the last day of the third month after the period ends | Art. 10(5)(a) |
| Corporate tax by quarter | the last day of the next quarter's first month | Art. 24(2) |

- **The tax** on a return is due the same day (Law 108/2025 Art. 14(1)(a)).
- **A day off** moves it to the next working day (Art. 3(7)). Pacioli moves Saturdays and Sundays. It doesn't hold Tết or the compensated days, so the pages say that a holiday moves the day too.
- **The first quarter's last day is always a public holiday** (30 April, then 1 May). It is said in words, with no date (`onHoliday`, by the law's day: in 2033 both fall on a weekend, and Monday 2 May may be a compensated day off).
- **Periods that ended before 1 July 2026** have no date: the decree applies from that day (Art. 74(1)) and has no transition rule for them.
- **The period** of 03/TNDN is the accounting year and of 05/QTT-TNCN the calendar year (Art. 9(2)(đ)). Pacioli's CIT pages take calendar years only.
- **Not covered:** a return declared "by year" (Art. 10(4)), a household business (Art. 10(9): Decree 68/2026; its VAT and payroll tax returns show no date), and any extension the Government gives for a year.

### 05/KK-TNCN: the indicator map

The ledger posts payroll per account, never per employee, and an imported sheet is kept only as its hash. So the people come from the quarter's **runs**, passed as `calculate_vn_payroll` takes them and recalculated by #40's rules. The same code in two runs is the same person.

| Indicator | Label | Pacioli |
|---|---|---|
| [15] / [16] | Tổng số người lao động / Trong đó: cá nhân cư trú có hợp đồng lao động | Codes paid in the quarter / of them residents (#40 calculates contracts of three months or more only). |
| [17] = [18] + [19] | Tổng số cá nhân đã khấu trừ thuế | Codes with tax withheld, resident / non-resident. |
| [20] = [21] + [22] | Tổng thu nhập chịu thuế trả cho cá nhân | Gross − `taxExemptPay`, resident / non-resident. |
| [23], [45] | Insurance bought from insurers not set up in Vietnam | Not filled (0). |
| [24]–[28] | Thu nhập được miễn | Not filled: the runs don't tell exempt income by kind; `taxExemptPay` is outside [20]. |
| [29] = [30] + [31] | … thuộc diện phải khấu trừ thuế | Taxable income of the people withheld from. **Secondary**: the form doesn't define the phrase. |
| [32] = [33] + [34] | Thu nhập tính thuế | Assessable income (a non-resident's is the taxable income). |
| [35] | Số thuế TNCN phải khấu trừ trong kỳ | The runs' tax. |
| [36]–[41] | Số thuế được miễn | Not filled (0): the runs carry no exempt tax (note: Decree 253/2026 Art. 41–42). |
| [42] = [43] + [44] | Tổng số thuế TNCN đã khấu trừ | = [35], resident / non-resident. |

**Non-residents** (#40, r182): `resident: false` is taxed at 20% of the taxable income, with no family deduction (Luật Thuế TNCN Art. 25; the rule row is pending review under the 2025 law).

**The tie:** each month's tax from the runs is compared with the credits to 3335 from that payroll month's entries that post to 3341 (the payroll entry). An entry's month is the payroll period its payroll call was given (r183), or its posting month when no payroll call made it. One posted after its month is named (`PIT_POSTED_LATE`); one posted in the quarter for another quarter's payroll is named and left out (`PIT_OTHER_QUARTER`). Payments (Dr 3335 against bank or cash alone) are left out and listed. Any other entry on 3335, and any month that differs, is named (`LEDGER_DIFFERS`).

### The CIT quarters

`get_cit_quarters` reads 3334 for the year, and payments up to the end of the next year for the year's open amounts:
- **Set aside:** 3334 credited against 821, in the entry's quarter. 3334 debited against 821 is a reduction. From agent r186, only 821 counts: an entry against another expense is a difference, because it may be a foreign contractor's CIT that the company bears.
- **Paid:** 3334 debited against bank or cash alone. Payments settle the oldest amount first: the opening balance, then `priorYearInQ1` when it is given, then Q1, Q2 and so on. Each quarter shows what was paid, what of it after 31 December, and what is still unpaid. A payment after 31 December settles only this year's open amounts; the rest is marked `notThisYear`.
- **The last day:** each quarter's `dueOn`, and the fourth quarter's in `deadline.date` (see [when each return is due](#when-each-return-is-due)).
- **The year:** the provisional payments against `annualEstimate`, or `annualFinalised` when it is given. The 80% is measured on the last day to pay for the fourth quarter (`paidByDeadline`, `meetsShare`). Below it, `CIT_PROVISIONAL_SHORT` cites Decree 252/2026 Art. 24(3) and gives what was short on that day (`shortfall`), what has been paid since (`paidLate`) and what is left (`stillShort`). The rest of the year's tax, booked in the next year's first quarter, counts once the owner saved it as that year's `priorYearInQ1` (`restOfYear`); until then, if other tax was paid in that year, `stillShort` is null and `otherPaid` gives the amount. A late payment is never dropped: interest runs on the shortfall until it is paid. Pacioli doesn't work out the interest. No fixed share applies per quarter.
- **An earlier year's tax in Q1** (r183): a finalisation shortfall is usually booked Dr 821 / Cr 3334 in Q1. It isn't this year's provisional tax, but its payment would count toward the 80%. State it as `priorYearInQ1` to leave it out. Otherwise the 80% line carries a `caveat`, and `CIT_Q1_MAY_INCLUDE_PRIOR_YEAR` names Q1's set-asides.
- **CIT withheld for a foreign contractor** (agent r186, the 109q reading's S3-3): 3334 credited in a document with a party's payable line and no 821 line is the contractor's tax, declared on 01/NTNN. It is listed in `ledger.fct.withheld` and never set aside. A party's payable alone isn't enough (verify2 r119 M1): the company's own CIT, or its payment, in one entry with a supplier's is a difference, not the contractor's.
  - **Its payment to the state** is Dr 3334 / Cr bank, like the company's own CIT, so the ledger can't tell them apart. `fctPayments` names those payments by document: each a debit to 3334 against bank or cash alone, or against bank or cash and the contractor's payable (one voucher settling the contractor and the state). They are then left out of the quarters, the 80% and 03/TNDN's G2, and listed in `ledger.fct.payments`. An empty list says none of the payments is one.
  - **Unstated:** while the year withholds and `fctPayments` isn't given, `CIT_FCT_PAYMENTS_UNSTATED` says the payments may include the contractor's tax. 03/TNDN carries the issue in `provisional`.
  - **The views** take `fctPayments` comma-separated, and `none` means none. An empty value is dropped, as it is for every view.
- **The tie:** opening + set aside + FCT withheld − paid − FCT paid = closing. Any other entry on 3334 is named (`LEDGER_DIFFERS`) and left out of the quarters.

### 03/TNDN, the finalisation (r184)

`get_cit_return` gives 03/TNDN for a calendar year from 2026, by the form's indicators (Circular 89/2026, pp. 270–273, read), from the books:
- **A1**, the accounting profit before tax: B02-DNN line 50 (B02-DN on a Circular 99 company: see below).
- **B4**, non-deductible expenses: the year's amounts on the accounts named in `nonDeductibleAccounts`. The chart marks none, so a company opens sub-accounts (for example of 811 for fines) and names them. A code takes its sub-accounts; an account under two named codes (811 and 8111) counts once, and the later code says so (`alreadyCounted`).
- **B13 = A1 + B1 − B8**, all in B14 (real estate isn't told apart). **C4** is the taxable income; a loss gives 0, with `loss` for 03-2 in the following years.
- **The rate** (secondary): the general 20% in C7/C7a, or a stated `rate` in C8/C8a. `CIT_RATE_CHECK` is raised when net revenue is at most 50 billion đồng and no rate is stated.
- **C9 = C17 = E1 = E**, the tax.
- **G1**, an overpayment on 3334 at 1 January.
- **G2**, the provisional payments for the year, up to 31 March of the next year. That cutoff is the form's note 3, "từ ngày 01/01/2026 đến hết ngày 31/3/2027". The payments come from `get_cit_quarters`, settling the year's own amounts. A later one is named (`CIT_PAID_AFTER_FILING_DEADLINE`).
- **I1 = E1 + E5 − G1 − G2**, giving `result`: payable, overpaid or settled.

Every other indicator is in `notFilled`, with the reason; none of the appendices is filled. `provisional` carries `get_cit_quarters`' 80% check against E. A year before 2026 is refused (`CIT_RETURN_FORM_NOT_VERIFIED`), and so is a fiscal year that doesn't start on 1 January (`CIT_RETURN_CALENDAR_YEAR_ONLY`).

**Decree 141/2026's exemption, a note only (r185).** Decree 141/2026/NĐ-CP Art. 2 adds clause 15 to Art. 4 of Decree 320/2025. From the 2026 tax period (its Art. 4.3), an enterprise whose total revenue for the preceding year was at most 1 billion đồng is exempt from CIT.
- **The text:** read in the Vietnamese as reproduced on a private site (expertis.vn), not the gazette, so `basis: "reproduction"`.
- **Total revenue (point a):** goods and services net of deductions, plus financial revenue, plus other income. From the books, that's the prior year's B02-DNN lines 10 + 21 + 31.
- **What the tools give:** `get_cit_quarters` and `get_cit_return` give it as `exemption`, with the issue `CIT_MAY_BE_EXEMPT` when the total is at or below 1 billion. When the prior year has nothing booked, the issue is `CIT_EXEMPTION_CHECK` instead: a company new in the year goes by its expected revenue (point c).
- **The tax isn't changed.** A subsidiary or linked company whose linked enterprise doesn't qualify is excluded (point d), and only the owner knows that. A prior year shorter than 12 months is annualised (point b), which the books don't tell. The company and its accountant decide.

**Related-party transactions (#111, Appendix I of Decree 255/2026/NĐ-CP, a preview).** `get_related_party_transactions` and the page *Transactions with related parties* (opened from Related parties and from the CIT return) give a year from 2026 for sections I and III of the appendix, filed with 03/TNDN:
- **Section I:** each party related in the year, with every relationship of Art. 5(2) the owner ticked, its country (from its address) and tax ID. What is missing is said.
- **Section III, columns 3 and 7:** what was sold to and bought from each, before VAT, at the books' value: II the total, 1.1 goods that became fixed assets, 1.2 other goods, 2 services, of which 2.4.2 interest. The other columns are the accountant's.
- **To place by hand:** the services (the books don't say which of 2.1, 2.2, 2.3, 2.4.1 or 2.5 each is) and what has no row: a sale on 711, a discount on a whole invoice, other lines of an entry. They are in the total of row II, each with its document and the reason.
- **To check:** items on row 1.2 with no stock movement in the year may be services. They keep their row and aren't in the sum to place, but are named at the top and listed with their documents.
- **Interest:** the accounts ticked on the CIT return, or all of 635 and 515 when none is; the page says which (Q-REL-2).
- **Not transactions here:** payments and offsets, loan principal, capital, profit shares and investments. Loans and capital are listed apart, with their amounts and the reason (Q-REL-1).
- **Section II, line 2a:** the year's revenue and the related transactions (column 3 + column 7, instructions Đ.1) beside Art. 20(2)(a)'s 50 and 30 billion đồng. The law has other conditions and cases, so Pacioli never says the company needs no pricing file.
- **Who skips sections III and IV (H-111-3, answered):** Art. 20(1), a company whose related parties all pay CIT in Vietnam at the same rate, with no incentive in the period. The books don't know the other parties' rates, so it is the accountant's to say.

The dossier, from Appendix I 6.2(b) (pp. 205–207):
- 03/TNDN itself;
- 03-2 losses carried forward;
- 03-3A, 3C, 3D incentives;
- 03-4 tax paid abroad;
- 03-5 real-estate transfers;
- 03-6 the science and technology fund;
- 03-8, 8A, 8B, 8C allocation to provinces;
- 03-9 the provisional tax on real estate collected by progress (p. 298; r182 had it wrong as the year's provisional payments);
- the year's financial statements.

None of the appendices is filled from the books: an accountant prepares each one where it applies.

### Views

`GET /api/view/vat-return`, `POST /api/view/pit-return` (a JSON body, r183), `GET /api/view/cit-quarters` and `GET /api/view/cit-return` (r184) answer `{ vatReturn }`, `{ pitReturn }`, `{ citQuarters }` and `{ citReturn }`, each the tool's own answer. See [VIEW.md](../agent-tools/VIEW.md).

### A company on Circular 99 (tt99, agent r187)

Every Vietnamese tax preview answers a tt99 company (pinned in `server/tests/testTt99TaxPreviews.spec.ts`). They read accounts, and Circular 99's chart has them with the same codes: 33311, 1331, 3334, 3335, 3341, 331.
- **Where a form is read:** 03/TNDN's A1 and net revenue are its own B02-DN's lines 50 and 10 (core2 r123), not B02-DNN's.
- **The Decree 141 check** reads B02-DN's lines 10 + 22 + 31. On B02-DN, financial income is line 22, because line 21 is investment property.
- **Payroll:** unemployment insurance (BHTN) is 3386 on Circular 99, as on Circular 200; 3385 isn't in its chart. `create_draft_vn_payroll_entry` and the payroll import's `vn-tt133` preset take 3386 on a tt99 company.

## Vietnam: the PIT finalisation 05/QTT-TNCN and the foreign contractor tax 01/NTNN (#109 part 4), preview

> Bản xem trước, cần kế toán rà soát. Every answer carries the same preview sentence as parts 1–3: Pacioli never files or submits a tax return.

### Sources

**Circular 89/2026/TT-BTC**, the signed text (the same PDF as parts 1–3):
- **05/QTT-TNCN, Appendix II, pp. 312–314:**
  - [01] a calendar year; the note on p. 314 reads "theo năm dương lịch";
  - Part I [15]–[36], the payer's withholding;
  - Part II [37]–[45], settling on behalf of the people who authorise it.
- **05-1/BK-QTT-TNCN, p. 315:** the annex for residents on the progressive scale, one row per person ([06]–[25]) and the totals [26]–[39]. 05-2 (flat rate) and 05-3 (dependants) follow it.
- **Appendix I point 7.1, p. 208:** the finalisation dossier, 05/QTT-TNCN with 05-1, 05-2 and 05-3. 08/UQ-QTT-TNCN is a person's authorisation to settle on their behalf.
- **Art. 100.1, p. 199:** a period before 1 July 2026 keeps the old forms. The year 2026 ends after that date, so 2026 is the first year finalised here. An earlier year is refused (`PIT_FINALISATION_FORM_NOT_VERIFIED`).
- **Art. 30.2(a), pp. 72–73:** under the direct method, the Vietnamese party withholds the tax for a foreign contractor and declares it on each payment, or by month when it pays several times in the month. **Appendix I point 15.2, p. 229:** that dossier is 01/NTNN. **The form, pp. 475–477:** [01a] a payment, or [01b] a month; Part I has columns (1)–(14), one row per contractor and business line.
- **Art. 99.3(b), p. 197:** **Circular 103/2014 (the old foreign contractor circular, with its rate tables) is repealed** from 1 July 2026. Its rates no longer apply.

**The foreign contractor rates.** Each was read in a reproduction of the text on a private host, not in the gazette (as in `team/tools-dev/sources-wave3.md`):

| Rule | Text | Read in |
|---|---|---|
| VAT % on revenue, by group: goods 1%, services 5%, production, transport and construction with materials 3%, other 2% | Circular 69/2025/TT-BTC Art. 9.6(a) → VAT Law Art. 12.2(b) and Appendix I. In force 1 July 2025 (Art. 10.1). | The Công báo copy (No. 923+924, 18 July 2025) on vnuf.edu.vn |
| VAT base: the whole revenue before the taxes; a net price grossed up; an unsplit contract at the highest rate (construction with materials, or machinery with a service, at 3%) | Circular 69/2025 Art. 9.4–9.6 | Same |
| CIT % on revenue (below) | Decree 320/2025/NĐ-CP Art. 12.3(a)–(k), signed 15 December 2025, applying from the 2025 CIT period (Art. 24.1). Decree 141/2026 amends Art. 4 only. | luatnguyen.vn |
| CIT base: the whole revenue the contractor receives, before CIT and VAT are taken out; a net price grossed up; an unsplit machinery-and-service contract at 2% | Circular 20/2026/TT-BTC Art. 7.3–7.5, in force 12 March 2026 | expertis.vn |

The CIT rates by line, from Decree 320/2025 Art. 12.3:

| Line | Rate |
|---|---|
| (a) services | 5% |
| (a) management of restaurants, hotels and casinos | 10% |
| (a) services with goods, not split | 2% |
| (b) goods | 1% |
| (c) royalties | 10% |
| (d) leasing aircraft and ships | 2% |
| (đ) leasing machinery, equipment and vehicles | 5% |
| (e) interest | 5% |
| (g) securities transfers and reinsurance | 0.1% |
| (h) derivatives | 2% |
| (i) capital transfers | 2% |
| (k) construction, transport and other activities | 2% |

**One base, one gross-up.** Both taxes are on the revenue before them: Circular 69 Art. 9.4(a) for VAT, Circular 20 Art. 7.3 for CIT (which no longer takes the VAT out first, as Circular 103 did). Each circular grosses up a net price for its own tax: Circular 69 Art. 9.5(a) and Circular 20 Art. 7.4(a). Only one amount satisfies both: **base = net ÷ (1 − VAT% − CIT%)**. A secondary summary (I-GLOCAL, September 2026) reads it the same way.

### 05/QTT-TNCN: the indicator map

**The people** come from the year's **runs**, as for 05/KK, recalculated by #40's rules.

| Indicator | Pacioli |
|---|---|
| [15] / [16] | Codes paid in the year / of them residents. |
| [17] = [18] + [19] | Codes with tax withheld, resident / non-resident. |
| [21] | Residents with a family deduction. |
| [22] = [23] + [24] | Taxable income, resident / non-resident. |
| [30] = [31] + [32] | Taxable income of the people withheld from (**secondary**, as 05/KK's [29]). |
| [33] = [34] + [35] | Tax withheld, resident / non-resident. |
| [20], [25], [26]–[29], [36] | Not filled: treaty relief, foreign insurers and exempt income by kind aren't in the runs. |
| [37]–[45] (Part II) | **Not filled; a follow-up.** It needs each person's authorisation (08/UQ-QTT-TNCN) and the year's tax recomputed on the annual scale, whose rule hasn't been read. #40's brackets are also pending review under the 2025 law. |

**The annex 05-1** lists the residents by their anonymous code, never a name. [07]–[09] are left to the accountant. Each row has:
- [12] the taxable income;
- [15] the dependants;
- [16] the family deduction;
- [18] the compulsory insurance;
- [20] the assessable income;
- [21] the tax withheld.

The totals by code are [26]–[35]. [15] is the person's highest number of dependants in any run of the year, so a change in the middle of the year shows the larger number; the accountant corrects it where the registration says otherwise. The non-residents' annex 05-2 isn't built.

**The ties:**
- **The quarters:** each quarter's tax from the runs is compared with `filedQuarters`, the [42] figures as filed (`QUARTER_DIFFERS`). From 2026-Q3 the figure is `get_pit_return`'s [42]. Q1–Q2 2026 were declared on the earlier form.
- **3335:** the year's tax by payroll month is tied to 3335, as `get_pit_return` ties it (`LEDGER_DIFFERS`, `PIT_POSTED_LATE`). An entry posted in the year for another year's payroll is named and left out (`PIT_OTHER_YEAR`).

### 01/NTNN: what is read, and what is asked

**Asked of the caller.** The books can't say who is a foreign contractor (a party has no country), so the caller names each one in `contractors`, with what the books can't decide:
- `vatGroup`;
- `citLine`;
- `priceIncludesTax`;
- `treatyCitReliefPercent` (as notified on 01/HTQT).

A contractor missing any of them is listed in `undecided` (`FCT_UNDECIDED`) with its payments and no tax. A supplier in a foreign currency that was paid in the month but not named is listed in `possibleContractors`. Pacioli never puts it in the return.

**Read from the books.** For a month from 2026-07, each named contractor's posted documents dated in the month that debit its payable (a Payable line with the contractor as party):
- **A payment** also credits bank or cash: (5) the money paid, (6) the date.
- **A withholding** credits 3331 (or a sub-account) or 3334. That credit is the contractor's tax in the ledger.

**The columns.**
- **The base**, (7) and (10), is one figure:
  - when the price includes the taxes, it's the payable settled (paid plus withheld);
  - when it excludes them, it's the money paid, grossed up once.
- **The VAT and the CIT:** (8) and (11) are the rates; (9) and (13) are the taxes, rounded to whole đồng.
- **The treaty and the total:** (12) is the treaty relief; (14) = (9) + (13).

**Every named contractor is listed.** One with nothing on its payable in the month shows at zero, with `movement: false`, rather than being dropped (v2).

**An entry settling several contractors** (one payment for two invoices from different contractors, say) gives each its share of the money paid and of the 3331/3334 credits, in proportion to its payable line, in whole đồng with the remainder to the last. The row says `shared: true`, and `FCT_SHARED_ENTRY` names the entry: one contractor per entry keeps each one's figures exact (v2).

**The tie.** Per contractor, the credits on 3331 and 3334 are compared with (9) and (13) (`LEDGER_DIFFERS`). A 3334 credit in a journal entry that names no contractor and isn't against 821 is listed in `unattributed` (`FCT_TAX_UNATTRIBUTED`).

So that a contractor's tax ties, **put its payable on the entry**:
- **When the contractor bears the tax:** Dr 331 (the contractor) / Cr bank, Cr 33311, Cr 3334.
- **When the company bears it:** Dr expense / Cr 331 (the contractor), then Dr 331 (the contractor) / Cr 33311, Cr 3334.

**Refused:**
- a quarter or a year (`FCT_RETURN_MONTHLY_ONLY`);
- a month before 2026-07 (`FCT_RETURN_FORM_NOT_VERIFIED`).

**The page** (task vn11): Reports → Contractor tax return, `/contractor-return?period=2026-08`, for the owner and a named approver. It sends no `contractors`, so the saved terms decide. It opens on a month, with each payment's due date; `&payment=JournalEntry/JV-1004` is one payment's own return, the rule. When the price includes the taxes and the books don't say which tax is that payment's, it gives no figures, only the entries and what to do. The owner can save in which months the company declares by month (`fctDeclareByMonth`): that moves due dates, never a figure. A contractor decided to be a reinsurer isn't counted: 01/TBH, by quarter, which Pacioli doesn't prepare. It prints Part I's table with the headings as printed (pp. 475–476). Columns (2) to (4), the contractor's tax code in Vietnam and the contract's number and date, are left for the accountant.

**When it's due**, read in the signed texts and said on the page:

| Declared | The return | Where |
|---|---|---|
| for each payment (the rule) | the 10th day, counted from the day after the payment | Circular 89/2026 Art. 30.2(a), p. 73; Decree 252/2026 Art. 10(1), Gazette No. 401, p. 22 |
| by month, if the company pays several times in a month and has registered for it | the 20th of the next month | the same Art. 30.2(a); Art. 10(2) |

- **The tax** is due on the return's last day (Law 108/2025 Art. 14(1)(a), Gazette No. 38, p. 92).
- **A last day that is a day off** moves to the next working day (Decree 252/2026 Art. 3(7)).
- **By month, a month with nothing withheld** needs no return (Art. 11(8)).
- **Not found:** how a company registers to declare by month.

**A payment in one month and its tax in the next.** When the price includes the taxes, the base is what was paid with the tax recorded in the month, so neither month is worked out on the right amount. The page and the paper say so in the total's box: the first month's tax may be too low, and the second has tax and no payment, or, if it also has a payment of its own, may be too high. The page then says to look in the other month before anything is corrected or recorded again, for a price before tax too.

**Other forms.** Reinsurance is declared by quarter on 01/TBH (Art. 30.2(đ), Appendix I 15.6), foreign airlines on 01/HKNN and shipping lines on 01/VTNN. The CIT line `securitiesReinsurance` takes in both securities transfers and reinsurance, so the tool still counts it here, and the page says the total is too high if it's a reinsurer.

**Not built:**
- one payment's return on its own;
- Part II (foreign suppliers and non-residents on e-commerce platforms);
- 02/NTNN (the finalisation when the contract ends);
- the contractor's own filings under the deduction or hybrid methods (01/GTGT, 03/NTNN).

### Views

`POST /api/view/pit-finalisation` and `POST /api/view/fct-return` take a JSON body, as `pit-return` does, so pay and contract terms stay out of the URL. They answer `{ pitFinalisation }` and `{ fctReturn }`, each the tool's own answer. A viewer reads them too. See [VIEW.md](../agent-tools/VIEW.md).

## Singapore: GST F5 return (#120 SG7), preview

`get_gst_f5_return {period? | fromDate?, toDate?}` (`agent-tools/tools/sgGstF5.ts`). This is Singapore's GST return, the F5, read-only, for a month (`"2026-04"`), a calendar quarter (`"2026-Q2"`), or `fromDate` and `toDate` for GST quarters that follow the financial year end (a 31 March year end files February to April). Give `period` or the two dates, not both (`VALIDATION_ERROR`, with `details.field`).
- **Pacioli never files or submits it.** Every answer carries "Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return." The refusals carry it in `details.preview`.
- **The page:** Reports → GST F5 return (`/gst-f5-return`), for a Singapore company (see [The page](#the-page)). The answer is its data contract (Product/UX, `PRODUCTUX-sg7-sketch`, "The data contract"): the page computes no figure itself (see [The answer](#the-answer-the-pages-data-contract)).
- **Refused** (`BUSINESS_RULE_VIOLATION`, `details.reason`):
  - a company outside Singapore (`GST_F5_NOT_SINGAPORE`);
  - a period starting before 2024-01-01 (`GST_F5_PERIOD_BEFORE_2024`). GST was 8% in 2023 (Prevailing GST rate, S1), and only the rules from 2024 were read (plan-120 Q4).
- **A Singapore company without GST-Output or GST-Input** (on the standard chart, say) is not refused: the box read from the missing account is 0, and `GST_ACCOUNT_MISSING` names the account.

### Sources

- **The form:** IRAS, [Completing GST returns (F5/F8)](https://www.iras.gov.sg/taxes/goods-services-tax-(gst)/filing-gst/completing-gst-returns), updated 9 Dec 2026 (S4 in plan-120). It was first read through a summary of its body. The verifier then read the page itself (SG7, second round) and quoted:
  - the whole-dollar rule: "For all other boxes, omit the cents and report whole-dollar amounts" (all but Boxes 6 and 7);
  - Box 4's label: "Total value of boxes (1) + (2) + (3)";
  - Box 5: TX and ZP;
  - discounts: Box 1 is "Sale of goods to customers (at net discounted price if discount is given)", and Boxes 1 and 6 deduct "Discounts and rebates".

  The labels of Boxes 1 to 8 and 13 match the page. Those of Boxes 9 to 12 and 14 to 17 came only from the summary, to confirm.
- **The codes and their boxes:** IRAS, Guide on Recommended Digital Products/Features for ASR+, 4th ed., 30 Jan 2026, Appendices 1 and 2 (S3), the codes "with effect from 1 Jan 2024", as SG4 made them (`regional/sg.ts`).
- **The rate:** "Since 1 Jan 2024, the GST rate is 9%" (GST: General Guide for Businesses, 17th ed., 30 Jan 2026, S2).
- **Monthly or quarterly**, due "1 month after the end of your accounting period" (S4, S5); quarters may follow the financial year end (Changing GST accounting periods, S6).
- **The IGDS boxes (18 to 21),** for businesses approved under IGDS only: 19 "Deferred import GST payable" and 21 "Total value of goods imported under this scheme", as IRAS's e-Tax guide "GST: Import GST Deferment Scheme" (11th ed., 30 Jan 2026, Appendix D) names them. 18 ("Net GST per box 8 above") and 20 ("Total tax to be paid to or claimed from IRAS") weren't read anywhere: they are the section's earlier boxes' labels (14 to 17 before IRAS renumbered them in 2023), to confirm.
- **Not read:** the F8 (the final return).

### The boxes

Figures are in the company's currency, from submitted, not-cancelled sales and purchase invoices posted in the period (by posting date), by each line's IRAS code: a line's tax template is named by its code (SG4). Credit notes count negative. A line's value is the base its GST was computed on, excluding GST, at the invoice's exchange rate, summed per code per invoice and rounded to the cent. Drafts never count.

| Box | Label | Pacioli |
|---|---|---|
| 1 | Total value of standard-rated supplies | SR, SRLVG and SRCA-S lines (#120 SG9a), and TXCA and TXRC-TS purchases, whose output side (IRAS's SRCA-C and SRRC) is a supply (#120 SG9b). |
| 2 | Total value of zero-rated supplies | ZR lines. |
| 3 | Total value of exempt supplies | ES33 and ESN33 lines. |
| 4 | Total value of boxes (1) + (2) + (3) | Boxes 1 + 2 + 3 as entered (each already without its cents). |
| 5 | Total value of taxable purchases | TX, ZP, ME, TXCA and TXRC-TS lines. EP, OP and NR aren't in it. |
| 6 | Output tax due | GST-Output's movement in the period, credit − debit, settlements left out. A TXCA or TXRC-TS line's output GST is in it (#120 SG9b). |
| 7 | Input tax and refunds claimed | GST-Input's movement in the period, debit − credit, settlements left out. A TXCA or TXRC-TS line's input GST is in it (#120 SG9b). |
| 8 | Net GST to be paid to or claimed from IRAS | Box 6 − Box 7. |
| 9 | Total value of goods imported under the MES/ A3PL/ other approved schemes | ME lines (#120 SG9a). |
| 13 | Revenue | The income accounts' movement in the period, credit − debit, closing entries left out as `get_profit_and_loss` leaves them. **Preview** (plan-120 Q9): every income account as the books have it; IRAS asks for the main revenue, so the accountant takes out non-operating income such as gains on disposals and grants. Below zero, `BOX_13_NEGATIVE`: IRAS doesn't accept negative revenue. |
| 14 | Did you import services and/or Low-Value Goods subject to GST under reverse charge? | Only when the company has the TXRC-TS template in the pack's shape (#120 SG9b, preview): `answer` yes when a posted TXRC-TS line falls in the period (a debit note's too), else no; with yes, the TXRC-TS lines' value in whole dollars, negative with only a debit note, as Box 17 (IRAS, "How do I prepare my GST return?", 11th ed., 30 Jan 2026: "indicate 'Yes' for this box and state the value", the same amount also in Box 1). Without the template, not from the books. |
| 17 | Did you supply imported Low-Value Goods that is subject to GST? | `answer` yes when a posted SRLVG line falls in the period (a credit note's too), else no; with yes, the SRLVG lines' value in whole dollars, negative with only a credit note (#120 SG9a part 2; IRAS: "indicate 'Yes' and include the value"). |

- **Whole dollars** (IRAS: "omit the cents"): Boxes 1 to 5, 9 and 13, and Box 14's and Box 17's values, drop their cents, toward zero, not rounded: 300.50 is 300, and −100.75 is −100. Boxes 6, 7 and 8 are to the cent.
- **Not from the books:** Boxes 10 to 12, 14 to 16 and 18 to 21. The books don't tell them: tourist refunds, bad debt relief and reverse-charge refunds, pre-registration claims, reverse charge, electronic marketplaces and low-value goods, and the IGDS. None of their codes is made at setup. Box 14 is from the books once the company has the pack's TXRC-TS template (#120 SG9b, above); without it, its reason says that no reverse-charge code is set up. Answers the caller states for them are a later follow-up.
- **Discounts** (`INVOICE_DISCOUNT_GST`): IRAS counts a supply at its discounted price. A line discount before tax is already off the line's base. But the core computes GST before an invoice-level discount, and on the undiscounted line when the discount is after tax. So such an invoice's boxes include the undiscounted amount. Each one in the period is an issue (document, date, party, `discount`, `afterTax`, and the `boxes` its lines are in with the boxes made from them, e.g. 1, 4, 6 and 8 for SR), for the accountant to adjust. Pacioli doesn't adjust the boxes, and the core's invoice model is unchanged.
- **Loyalty points** (`INVOICE_LOYALTY_GST`; the lead, 12-12): a sale that redeems loyalty points (submitted, not cancelled, with points above 0) is charged GST on its full lines. If a business's own points, redeemed on its own supplies, count as a discount, IRAS would want GST on the price after the points; Pacioli hasn't confirmed that reading. Each one is an issue (document, date, party, `points`, `value` as posted on the loyalty expense account, or `null`, and its `boxes`), for the accountant to confirm and adjust those boxes if so (1, 4, 6 and 8 for SR). Nothing is adjusted or refused.
- **`byCode`**: each of the fifteen codes' base and GST and how many invoices carry it, with its box (OS, EP, OP and NR: `null`, not reported). TXCA and TXRC-TS add `outputGst` and `boxes` `[1, 5]`.
- **TXCA and TXRC-TS** (#120 SG9b, preview): two purchase codes that post output and input tax, each one template of two rows, GST-Input at +9% and GST-Output at −9%, so the supplier is owed the net (`regional/sg.ts` `sgGstCodeRows`). TXCA is customer accounting on the buyer's side, for prescribed goods over S$10,000 from a GST-registered supplier (GST: Customer Accounting for Prescribed Goods, 10th ed., 30 Jan 2026, 3.2.1); setup makes it. TXRC-TS is reverse charge on imported services and low-value goods, which applies only to a business not entitled to full input tax credit, or one that elects it (GST: Reverse charge, 4.1.2 and 4.5); setup doesn't make it: the agent adds it with `create_tax_template` when the owner says the company is under reverse charge, and the answer's note asks it to treat it as a preview until a Singapore accountant confirms who should use it. A line's value is in Boxes 1 and 5, its output GST in Box 6 and its input GST in Box 7 (IRAS's Example 1: memory cards of $10,500 give Box 1 $10,500, Box 6 $945, Box 5 $10,500, Box 7 $945, 7.3 and 7.4); TXRC-TS also in Box 14. Box 13 doesn't move: the lines are purchases. A debit note reverses both. Both codes need a GST registration number, as TX does (`SG_GST_NOT_REGISTERED`). A template so named counts as the code only in the pack's shape, its two rows in that order with no payment account (`sgTwoSidedPackCodes`): an own TXCA or TXRC-TS of another shape, which a company made before SG9b may have, is read as before SG9b, its lines uncoded (`LINE_NOT_SG_GST_CODE`, naming the template), out of Boxes 1, 5 and 14 and the tie's codes, in the F5 and the listings (sweep-3a2).

### The answer: the page's data contract

| Field | What it holds |
|---|---|
| `period` | `{ fromDate, toDate, ended }`. `ended` is true when `toDate` is before the company's today (its time zone). |
| `registered` | A GST registration number is stored, once trimmed (as SG4's invoice check reads it). The boxes are computed either way: the page decides what to show. |
| `boxes` | All 21 rows in IRAS's order, each `{ box, label, toEnter, exact, fromBooks, source }`. `toEnter` is the figure to type, a string: whole dollars for Boxes 1 to 5, 9 and 13, cents for 6 to 8. `exact` is the books' amount to the cent. Box 17 adds `answer`, `yes` or `no`; with yes, `toEnter` and `exact` are the SRLVG lines' value, with no null. Box 14 does the same with the TXRC-TS lines when the company has the pack's TXRC-TS template (#120 SG9b). For 10 to 12, 14 (without that template) to 16 and 18 to 21, `fromBooks` is false and `toEnter` and `exact` are null. `source` says where the figure comes from, or why the books don't tell it. Box 13's row adds `preview`, `caveat` and `closingEntriesLeftOut`. |
| `box8Direction` | `payable` (Box 8 above 0), `claimable` (below 0) or `nil`. Box 8's `toEnter` keeps its sign. |
| `tie` | Per account, GST-Output (Box 6) then GST-Input (Box 7): `{ account, box, code, codes, books, fromLines, difference, differences }`; `codes` are the codes whose GST is compared: SR, SRLVG, TXCA and TXRC-TS on GST-Output (the last two their output GST), TX, TXCA and TXRC-TS on GST-Input; TXCA and TXRC-TS are named only when the company has the template in the pack's shape, as Box 14 is read, so the list is the same in every period (#120 SG9b). Each difference is `{ schemaName, name, date, amount, label }`; `label` is the entry's number with a journal entry's remark, or the party (e.g. `JV-1001 (GST on a bank charge)`). |
| `uncodedLines` | Each line with no GST code, or with a template that isn't the side's IRAS code: `{ schemaName, name, date, party, line, item, tax, amount, status }`, and `namedAsCode: true` on a purchase line on an own TXCA or TXRC-TS of another shape (#120 sweep-3a2), where the page says the template has the code's name but isn't set up as that code. `status` is `posted` (submitted and not cancelled: left out of Boxes 1 to 5) or `draft` (a draft dated in the period: listed, never in the boxes). |
| `invoiceNow` | Only with a GST registration number: the InvoiceNow rule for the agent to tell the owner (Pacioli doesn't send invoice data). |
| `settlements`, `byCode`, `issues`, `note`, `preview`, `source`, `currency` | As described here. A sale on SRCA-S to a customer with no GST registration number is `SRCA_S_CUSTOMER_NOT_REGISTERED`; one whose SRCA-S lines come to S$10,000 or less is `SRCA_S_NOT_OVER_THRESHOLD`; an invoice that would raise both raises only the first. |

- **Line issues**, one per uncoded line (document, line, item, amount, `status`): `LINE_WITHOUT_GST_CODE` (no GST code) and `LINE_NOT_SG_GST_CODE` (a template that isn't one of the side's IRAS codes, such as an owner's own). A posted sale's line still counts in Box 13. Each says a way out that fits:
  - **a draft** can take its code before it is posted;
  - **a posted invoice** can't be edited: the agent corrects it with a credit note and a new invoice that gives the line its code, for the owner to approve.

### The tie and settlements

- **Settlements**, left out of Boxes 6 and 7 and listed in `settlements` (document, date, `kind`, `amount`, and what each GST account moved), as `get_vat_return` leaves out entries that only settle VAT: an entry other than an invoice that only debits GST-Output and credits GST-Input, against each other (`offset`) or against a bank or cash account (a `payment` to IRAS, a `refund` from it).
- **`tie`** checks Box 6 against the GST on the SR and SRLVG lines and the TXCA and TXRC-TS lines' output GST, and Box 7 against the GST on the TX, TXCA and TXRC-TS lines, as the invoices computed it, document by document. Any other document on either account stays in its box and is named in that account's `differences`, with its date, amount and label (for example, a journal entry crediting GST-Output, or one moving GST-Input against an expense). `issues` then has `GST_LEDGER_DIFFERS`.

### Views

`GET /api/view/gst-f5?period&fromDate&toDate` answers `{ gstF5Return }`, the tool's own answer; a refusal is the tool's envelope, `details.reason` with it. A viewer reads it too. Beside it, `invoiceNow` (#120, the InvoiceNow readiness check): `check_invoicenow_readiness` for the same dates (200 documents listed at most), only when the return is registered and the period ends on or after 1 November 2025 (`GST_F5_INVOICENOW_FROM`, IRAS e-Tax Guide 5.5(a): the voluntary start). The check reads the period from 1 November 2025 (#120 L23, below), so a quarter starting before it, such as 2025-Q4, lists and counts only its documents from that day, as the owner's page to confirm an older UEN does; it keeps the check's `readFrom` then (#120 L24), and the section says it was read from that day, documents dated before it being outside InvoiceNow (never the check's `readFromText`). It keeps `ready`, the counts, the company's lack codes and the listed documents (each with its `side` and `isReturn`, and its lacks' `code`, `level`, `lines` and `fixed`), never a lack's English `text`; it also keeps the check's `counts.reversed` and a document's `credits`, `reverses` and `reversed`, which the page doesn't show yet; a refusal or any error leaves it out, and the return stands. See [VIEW.md](../agent-tools/VIEW.md).

### The page

`ui/src/pages/GstF5Return.vue` and `ui/src/components/GstF5Sheet.vue` (`ui/src/lib/gstF5.ts`), after Product/UX's `PRODUCTUX-sg7-sketch`. Reports lists it, right after the VAT report, for a Singapore company only; a viewer reads it too. It formats the answer and computes no figure.

- **The period:** the financial year, by its dates, then a quarter, a month or other dates. The quarters start on the company's fiscal year start (1 January when none is set), each labelled by its dates, never "Q1". By default, the last quarter that has ended. The address keeps it (`?from=&to=`): one read on opening, one per change. The title carries the dates.
- **The state line**, the first that applies: no GST registration number (one sentence and the owner's link to the field in Settings, `?focus=gst-number`; no boxes, tie, Print or CSV); a period before 2024 (the refusal, in words); a period not ended (info); lines with no GST code (a warning with the count, linking down to the list); the things to look at, counted, with a button to "To look at" (#120 SG9a part 2; not printed). With a GST registration number, the InvoiceNow note follows (a quiet note, not printed, every period).
- **The boxes:** all 21 in IRAS's order. Boxes 1 to 5, 9 and 13 show the whole dollars to type, with the books' exact amount under them. Box 17 shows "Yes · {value}" with the books line under it, or "No"; so does Box 14 when the answer fills it (a company with the pack's TXRC-TS template), and the note above then leaves it out of the muted boxes (#120 SG9b). The tie's header names the codes compared, each code unbreakable so at 390 px it wraps only after a comma; its intro adds a sentence for TXCA and TXRC-TS, naming those the company has (#120 SG9b). Boxes 6 to 8 are to the cent; Box 8 shows no sign and says in words whether it is payable to IRAS, claimable from it, or nil. Boxes 10 to 12, 14 to 16 and 18 to 21 are muted and say "Not from the books", with one note above. Box 13 adds its caveat: IRAS asks for the main revenue, so the accountant takes out non-operating income. Below 480 px each box is a card.
- **Under the boxes:** how Boxes 6 and 7 tie to the books (each difference's label, linked to its entry; the settlements left out); the lines with no GST code, each a draft or posted, with its way out; the other issues, in the page's words, in English, Vietnamese and Polish.
- **Print** gives the preview line, the period's dates, the state line, the boxes and the tie. **The CSV** starts with the incomplete-lines sentence when there are uncoded lines, then box, label, figure to enter and the amount in the books. Box 8's label carries its direction and Box 17's (and a filled Box 14's) its answer.
- **InvoiceNow readiness** (#120, `ui/src/components/InvoiceNowReadiness.vue`): with the view's `invoiceNow`, the InvoiceNow note gets a second line, muted and not announced, the first that applies: the company's details and documents lack data, the company's only, documents only (the uncoded count beside it when the line stays within three lines at 390 px), only lines with no GST code ("See the lines"), ready (always with "The agent can make sales files; Pacioli sends none.", `gstF5.invoiceNow.status.ready`), or nothing in scope. When not ready, "See what's missing" (or "See them") moves the focus to "InvoiceNow data", after "To look at": a lead (the section only checks the data; the agent can make InvoiceNow files for some sales, and Pacioli sends nothing); (#120 L24) for a period starting before 1 November 2025, such as 2025-Q4, a muted line under it from the view's `readFrom`, "Read from 2025-11-01: documents dated before it are outside InvoiceNow." (the date as the page writes dates), none otherwise; "Your company", each lack with its way out (the UEN in Settings for the owner, the address and the Peppol ID through the agent, the Peppol ID said as what it is: "the ID your InvoiceNow Access Point registers for your company: usually 0195:SGUEN and your UEN"; a viewer reads who acts: "The owner adds it." for the UEN, "The owner asks the agent to add it." for the rest) and how many documents wait only on it; "Need a correction" (posted without data that can't be edited now: a credit note and a new invoice, a note's own line to ask the accountant; a purchase posted without its supplier's UEN; a document without its UUID, whose words say to report it), "Check the customer" (a sale lacking only its customer's address or UEN as posted: a private person needs no correction for now) and "Need details added" (a supplier's GST registration number, an address read now, a unit's code: added once, picked up at once; the group's line the agent's, unless (#120 L20) the agent can add nothing there; an older document's UEN, which only the owner confirms from the original invoice, next to one of these: its row says so, "You confirm it from the original invoice; your agent can't.", followed for the owner (#120 L20) by a "Confirm the UEN" link to the party's confirm page, a viewer reading "The owner confirms it from the original invoice." with no link; the same line on such a sale's row in "Check the customer"), then (#120, Product/UX's as-built S3-1) "Confirm older UENs", the last group: the documents whose only lack is that confirmation, one row per party and side (one confirmation covers a party's documents), laid out as "Check the customer", the lack once and no line on a row, the group's line the owner's once ("You confirm each UEN from the original invoice; your agent can't.", a viewer reading "The owner confirms each UEN from the original invoice."), each row ending, for the owner only (#120 L20), with a "Confirm the UEN" link to its party's page (`/invoicenow/confirm?party=<party>`, the party's id encoded; its accessible name "Confirm the UEN for <party>"), "Show all" past ten parties; each document is in one group. #120 L20 (readiness alignment): what the file's preparation refuses is said here too: a Peppol ID not in IMDA's form in "Your company" ("Your company's Peppol ID isn't in IMDA's form.", its way out the Peppol ID's words with the agent setting it again, not adding it), a line posted with GST at a rate other than its code's in "Need a correction" (the accountant saying which template the correction should use; the group's line opening "Posted with GST at a rate other than their codes'" when that is all it corrects, "Posted without it or with GST at a rate other than their codes'" beside rows posted without data), and a customer-accounting sale or credit note posted without the customer's GST registration number ("The customer's GST registration number wasn't kept with it when it was posted."): where the document also waits on its UEN's confirmation, in "Need details added" (or "Check the customer" beside an address it was posted with), with its own muted line, "A change to the customer now won't reach it: you confirm the number on the same page as the UEN." (a viewer reading "the owner confirms the number"), the UEN's link serving both, no link of its own, the group's line then saying the agent can't add these when it can add nothing there; otherwise (#120 L30: an identity stored, so nothing outside the document reaches it) in "Need a correction", as posted without it, the new invoice signing the number, a credit note with the accountant's line (`toCorrectOf` in `ui/src/lib/gstF5.ts` decides it for the group and both of the group's openers). Each row links the document, with its date, its party (not linked) and each lack in the page's words from its code, in the past tense once added; in "Check the customer" a row is a customer instead (#120 sweep-3a2), and in "Confirm older UENs" a party on one side, its sales linked inline by date, joined by ", ", a credit note marked "(credit note)", each reason once, the heading still counting the documents; ten rows, then "Show all" (customer rows in that group). The groups are 24 px apart, their rows 12 px. Then the documents the view didn't list, the uncoded, what is out of scope by reason and the drafts and cancelled not checked. Not printed, not in the CSV, not counted in "To look at". A viewer reads the same, with the owner's steps in a viewer's words. #120 L25: on a credit or debit note's row the rate's line says the fact only ("Line 2 was posted with GST at a rate other than its code's."), the note's own line asking the accountant once, while an invoice's keeps the accountant's words; a note listed by document is marked beside its number, "(credit note)" on a sale's and "(debit note)" on a purchase's (the rows by party now mark a supplier's debit note so too); "Need a correction"'s line opens "Posted without it" only where every row was posted without data or at another GST rate, and "Already posted, so they can't be edited." when a row lacks nothing (a negative price or quantity on an invoice). In English, Vietnamese and Polish.
- **Confirm older UENs, the owner's page** (#120, `/invoicenow/confirm?party=`): the owner confirms, from the original invoice, the UEN (or an individual) on one party's documents in "Confirm older UENs", both sides on one page, up to 200 at once, with a reason; for a business with sales listed, the customer's GST registration number too, optional and stored on the sales only; the line above Confirm says what will be stored and that it's final. Back goes to the GST F5 return. The owner's only. See [docs/invoicenow-stored-data.md](invoicenow-stored-data.md#the-owners-screen-confirm-older-invoices-uen). The InvoiceNow data section above links to it, for the owner only (#120 L20): from each "Confirm older UENs" row and from the owner's line on a "Need details added" or "Check the customer" row.
- **Dates** are shown in the app's format for the owner's language (ISO in English and Vietnamese, dd.mm.yyyy in Polish), not the company's dd/MM/yyyy: the page has no company date format to read yet.

### Not built yet, and status

- **Not built yet:** caller-stated answers for Boxes 9 to 12 and 14 to 21; adjusting the boxes for invoice-level discounts and discounts after tax (named in `INVOICE_DISCOUNT_GST` for now) and for loyalty points, if they count as a discount (`INVOICE_LOYALTY_GST`); the codes a one-account template can't post (BL, IM and IGDS, partial exemption; reverse charge and customer accounting on the buyer's side since #120 SG9b, as TXRC-TS and TXCA); the F8; periods before 2024.
- **Status: preview, needs local review** (a Singapore accountant, through the Human). The labels of Boxes 9 to 12 and 14 to 21 are still to confirm.

## Singapore: the tax invoice (#120 SG6)

- **A GST-registered Singapore company's sales invoice prints as a tax invoice** (`print_document`, `agent-tools/print/sgTaxInvoice.ts` and the PDF engine; IRAS Record Keeping Guide 5.1.1, 5.1.4 and 5.5.2). The model carries `sgTaxInvoice`: the GST registration number, each line's code and amount excluding GST (its discount before tax taken off; print sweep 2: a discount given as an amount is the amount off each unit since #133, so the line also carries `discountPerUnit` and the paper says "Discount {amount} per unit", as on every other print), the kinds when they mix, GST per rate with its base, the totals excluding and including GST, any discount and where it applies, the SGD totals of a foreign-currency invoice (as posted, or for a draft converted as the posting will), and a credit note's original invoice and date. The figures are the stored ones, placed so they add up; the kinds are the breakdown IRAS asks for, by the codes SG7 reads. When kinds mix and there is a discount on the whole invoice, or any discount after tax, each kind is less its share of it (its lines' GST bases), so "Standard-rated supplies" is the base on its GST row and the F5's: the paper starts with "Total before discount" (`totalBeforeDiscount`) and the discount, then the kinds, set in so the amounts still add straight down, then the total excluding GST. With the discount after tax the kinds can be a cent off that total, and more with many lines (up to about half a cent a line), because the GST inside the discount is rounded once and each line's share on its own; the difference is left, and a small line under the totals says each type is rounded separately (`kindsRounded`). The last of several credit notes on one invoice carries the rounding of those before it. IRAS's guide asks for "the gross total amount payable in respect of each type of supply" (GST: General Guide for Businesses, 17th ed., 7.1.4(k)) without saying how such a discount is split, so this is Pacioli's reading until an accountant confirms it. An invoice saved before #122 (its GST on the full price) keeps the lines' amounts. `simplified: true` gives a simplified tax invoice up to S$1,000 including GST (`baseGrandTotal`), refused for another document, a credit note, or an invoice in a currency other than SGD, since IRAS 5.1.9 asks a foreign-currency tax invoice for its totals in SGD (`SG_SIMPLIFIED_NOT_ALLOWED`), over the limit (`SG_SIMPLIFIED_OVER_LIMIT`), with a line that isn't standard-rated (SR or SRLVG), since the paper says the whole price includes GST: ZR, ES33, ESN33, OS or SRCA-S (`SG_SIMPLIFIED_NOT_STANDARD_RATED`), or with a line that has no Singapore GST code (`SG_SIMPLIFIED_UNCODED_LINES`, `details.lines`), in that order. `warnings` (the model's `lacks`) names what the paper still lacks and is never drawn: `SG_TAX_INVOICE_NO_COMPANY_ADDRESS`, `SG_TAX_INVOICE_NO_PARTY_ADDRESS` (`fixed` when the posted invoice keeps the addresses it was posted with, #50, so the way out is a credit note), `SG_TAX_INVOICE_UNCODED_LINES` (the lines SG7 lists), `SG_CREDIT_NOTE_NO_REASON` (a note saved before task rsn asked for a reason, so it has none) `SG_TAX_INVOICE_NO_PARTY_GST_NUMBER` (an SRCA-S invoice whose customer has no GST registration number, #120 SG9a), `SG_TAX_INVOICE_CUSTOMER_ACCOUNTING_MIXED` (an invoice mixing SRCA-S with other lines, for the agent) and `SG_TAX_INVOICE_GST_BEFORE_DISCOUNT` (an invoice saved before SG4b, as SG7's `INVOICE_DISCOUNT_GST`, or a credit note returning part of one; one returning all of it, every line, the whole quantity and the same totals, nets it to zero and lacks nothing, SG6b-2). The simplified paper is saved as `<number>-simplified.pdf`, and its `warnings` are its own (no customer's address). The document view's `simplifiedTaxInvoice` (`{ offered, refusal }`) gives the same check's answer, so the document page offers "Print simplified tax invoice" beside the full print on a posted invoice that allows one (SG6b-2).
- **The customer's GST registration number** (#120 SG9a, Product/UX S3-2): every tax invoice and credit note (the simplified one too) shows the customer's GST registration number (`sgTaxInvoice.customerGstRegistrationNumber`) in the Bill to block as "GST Reg. No.", with no other tax id row for the customer ("UEN", "Tax ID"); a customer with none has no row. The company's From block keeps its UEN and GST Reg. No. rows; quotes, purchase invoices, payments and an unregistered company's papers keep the party's own label. A party UEN field of its own waits for InvoiceNow. Print sweep 2: a posted invoice or credit note prints the number signed with it at posting (its posted legal snapshot, [InvoiceNow stored data](invoicenow-stored-data.md)), or the one the owner confirmed later from the original invoice (on the owner's confirm page), never the customer's now, so a number changed or removed since doesn't reach it. A draft prints the customer's Tax ID as it is now, the number posting will sign. A posted one with no number signed reads the customer's Tax ID as it is now: Pacioli can't tell one posted before it kept the number from one posted since for a customer with none (the stored snapshot and the signed content are the same), so a number added since reaches an older document's print. `SG_TAX_INVOICE_NO_PARTY_GST_NUMBER`'s words follow the case (a draft: add it before posting; a posted one: add it, then print again), and it is never `fixed`. Sweep 4b: on a posted one the owner's page Confirm older invoices' UEN lists (`olderIdentityOf`: no stored identity, dated from 1 November 2025, not cancelled, not a till sale, no prepared InvoiceNow file, in InvoiceNow's scope), the words also say that adding it prints the customer's number now, and that instead the owner can confirm the number from the original document, with the customer's UEN, on `/invoicenow/confirm?party=`, which Pacioli then keeps with the document for its print and its InvoiceNow file. Sweep 5 (L26): the lack then carries `confirmPage: true` (false otherwise, and when the page's read fails; a cancelled document or a till sale isn't looked up), and the document page's print words name that page too: the owner gets a link to it, anyone else the words that the owner confirms the number there. Without it, the page keeps its words: the agent can add the number, then print again.
- **Customer accounting** (#120 SG9a part 2; IRAS, GST: Customer Accounting for Prescribed Goods, 6.2): an invoice with an SRCA-S line prints SRLVG as standard-rated, each SRCA-S line's GST cell "Customer accounting" with the code under it, its kind "Supplies under customer accounting", no "Total including GST" row, and under the totals "Sale made under customer accounting. Customer to account for GST of {amount}." (English in every language; the SRCA-S lines' value at the GST rate on the invoice's date, in SGD on a foreign-currency invoice). Its credit note mirrors it, and under the totals prints IRAS's credit-note statement instead, "Customer accounting: Customer to account for output tax adjustment of -{amount} to IRAS." (IRAS, Customer Accounting for Prescribed Goods, 9.5.2 and 9.5.3(a); English in every language; the GST on the credit, in SGD on a foreign-currency note; print sweep 1). The rate (sweep 2, `sgGstRateOn`) is the one on the original invoice's date, for a credit note too: 7% to 31 Dec 2022, 8% in 2023, 9% from 1 Jan 2024 (IRAS's GST rate changes); the time-of-supply rules for a supply that straddles a rate change aren't modelled, so the rate follows the invoice's date. A document dated before 1 Jan 2019, when customer accounting began, or a credit note on one, states no rate and prints no statement, and its `warnings` say so (`SG_CUSTOMER_ACCOUNTING_BEFORE_2019`, for the agent). Neither statement is printed when its GST rounds to 0.00. A credit note that brings its original's SRCA-S value, in SGD as posted and net of the earlier posted credits, from over S$10,000 to S$10,000 or less, but not to 0.00 (the whole sale credited), warns the agent, never on paper (`SG_CREDIT_NOTE_CUSTOMER_ACCOUNTING_BELOW_THRESHOLD`, 9.5.3; sweep 2): IRAS then expects either the whole sale to be credited and a standard-rated tax invoice issued (9.5.3(a)), or one credit note to show both the supplier's and the customer's output tax adjustments (9.5.3(b), which Pacioli doesn't make), unless the supplier applies customer accounting to that customer regardless of value under IRAS's option, with a written agreement jointly notified to the Comptroller and the yearly conditions met (S23 §9.3.3). No simplified paper. A till refund of an SRCA-S sale prints no statement: a till receipt isn't a tax invoice.
- **A GST-registered Singapore company's Receipt** (#120 print sweep 1; IRAS, GST: General Guide for Businesses, 7.3): the A4 paper for a payment received shows the company's "GST Reg. No." in its From block, after its UEN, as the tax invoice does (`sgPaymentReceipt`). A payment made, and an unregistered company's papers, don't change.
- **A party's GST registration number** (#120 SG9a part 2): `set_party_gst_registration_number {party, gstRegistrationNumber}` (`agent-tools/tools/sgParty.ts`) sets `Party.taxId`, which for a Singapore party means the GST registration number wherever it is named (a separate party UEN field is to come). Trimmed and uppercased; one that fails SG5's shape check is saved with a warning. What a change reaches (sweep 4b): drafts and documents posted later. Posting keeps the customer's number with a sale, and a posted sale's tax invoice and InvoiceNow file use that one, never the party's later number. The party's number as it is now is still read for a sale posted with none kept (adding one reaches its tax invoice, which then loses `SG_TAX_INVOICE_NO_PARTY_GST_NUMBER`, but not its InvoiceNow file), for a purchase invoice's or a payment's print, for a sale's print while the company isn't GST-registered, by the InvoiceNow check (`SUPPLIER_NO_GST_NUMBER`) and by the GST F5 (`SRCA_S_CUSTOMER_NOT_REGISTERED`). A sale the owner's page Confirm older invoices' UEN lists (no stored identity, dated from 1 November 2025, not cancelled, not a till sale, no prepared InvoiceNow file, in InvoiceNow's scope) can take its number from the owner instead, confirmed from the original invoice with its UEN on `/invoicenow/confirm?party=`; Pacioli then keeps it with that sale. Adding a number to a party with none is always allowed, even with posted invoices. Changing or removing an existing number is refused while the party has posted invoices or notes, as some read it as it is now; the refusal says to tell the owner if the number is wrong. No approval; an AuditRecord (`PartyGstChanged`).

## Singapore: GST sales and purchase listings (#120 SG8), preview

`get_sg_gst_listings {period? | fromDate?, toDate?}` (`agent-tools/tools/sgGstListings.ts`), the F5's own period and input. IRAS's Record Keeping Guide (12th ed., 30 Jan 2026) asks that records can be produced "upon request by IRAS" as delimited text such as CSV (4.6, which names no fields; the IAF is gone), and sets the columns of the sales listing (5.11.1) and the purchase listing (5.12.1). So the tool answers both as CSV, read-only. Pacioli never sends them to IRAS.

- **Columns:** IRAS's verbatim and in its order. Sales: Invoice date, Invoice number, Name of customer, Description, Invoice amount excluding GST ($), GST ($), if applicable, Destination of goods (for exports). Purchases: Invoice date / Import permit date, Invoice number / Import permit number, Name of supplier, Supplier's GST registration number, Description, Invoice amount excluding GST ($) / Import CIF value ($), GST ($). Then on both: GST code, Currency, Amount excluding GST in currency (a foreign-currency invoice only) and Credits (the invoice a credit or debit note returns), so an accountant can tie the listing to the F5.
- **Rows:** one per line of each submitted, not-cancelled sales and purchase invoice dated in the period. A credit or debit note has its own date and number and negative amounts. Drafts and cancelled documents drop out, as from the F5.
- **Amounts:** IRAS's columns are in SGD as posted, read as the F5 reads them. Each document's rows add up exactly to what it posted excluding GST and its GST: the F5's per-code figures are split over their lines in proportion by largest remainder (each line's exact share truncated to the cent, the cents left over to the largest remainders, ties to the larger line, then the earlier), so no row goes against its line's sign when a document's lines all have its total's sign. Lines of mixed sign (a negative line on an invoice) aren't split in proportion, which would blow the rows up when they nearly cancel: each row starts from its line's own amount rounded to the cent, and only the difference is split, the same way, over the lines' sizes, so no row is further from its line's own rounded amount than its share of that difference. When the document posted another total, rounded to the cent (a conversion's per-row rounding, or an invoice-level discount saved before SG4b), that total is split over all its lines instead, the same way; a ledger with a fraction of a cent (an invoice posted before Pacioli rounded its postings) keeps the per-code split when it adds up to the cent. The foreign amount is split the same way in its currency's minor unit.
- **TXCA and TXRC-TS** (#120 SG9b, preview): the purchase listing has the line with its code and its input GST. Its output side, IRAS's supply code (SRCA-C for TXCA, SRRC for TXRC-TS), is a row of the sales listing with the same value and the output GST: the purchase's own date, number, description, currency and Credits, the supplier under Name of customer. S3 maps the codes to F5 boxes and IRAS's columns don't say where a buyer's own output tax goes, so this is the reading closest to the F5: the sales listing adds up to Boxes 1 and 6, the purchase listing to Boxes 5 and 7. To confirm with the accountant.
- **Against the F5:** for the same period the SR, SRLVG, SRCA-S, SRCA-C and SRRC rows are Box 1, ZR Box 2, ES33 and ESN33 Box 3, TX, ZP, ME, TXCA and TXRC-TS Box 5 (ME also Box 9), the SR, SRLVG, SRCA-C and SRRC rows' GST Box 6 and the purchase rows' GST Box 7, unless a document posted another total than the F5 counts (above: the discount is named in a warning, as the F5 names it; a conversion differs by cents, also named in a warning), or another entry moves a GST account (the F5's tie names it).
- **Assumed, not recorded:** the destination of goods is the country of the customer's address as the invoice was posted with it, on ZR lines only; Pacioli doesn't record where each shipment went, so the owner checks it for exports shipped elsewhere. The supplier's GST registration number is the party's Tax ID as it stands. Import permits aren't recorded, so the purchase listing holds invoices only. The general ledger 4.6 also lists is `get_general_ledger`.
- **Warnings** (`code`, `text`, `documents`, `parties`): a line with no GST code or on another template (its code empty; any GST another template posts to GST-Output or GST-Input still counts in Box 6 or 7), a ZR line whose customer's address has no country, a supplier with TX or TXCA purchases and no Tax ID (both need a GST-registered supplier; not TXRC-TS, whose overseas supplier usually has no Singapore GST number; the file never says so), an invoice with a discount the GST was computed before, a foreign-currency document whose rows for a code differ from the F5's figure because the ledger converted its lines to SGD one by one where the F5 converts each code's total (`SG_LISTINGS_CONVERSION_CENT`).
- **Refused:** a company outside Singapore (`SG_LISTINGS_NOT_SINGAPORE`), one with no GST registration number in Settings (`SG_LISTINGS_NO_GST_NUMBER`), a period before 2024 (`SG_LISTINGS_PERIOD_BEFORE_2024`).
- **CSV:** UTF-8 with a BOM, CRLF, RFC 4180 quoting, dates YYYY-MM-DD, amounts with two decimals and a dot.
- **Status: preview, needs local review** (a Singapore accountant, through the Human). No page yet: one would need Product/UX.

## Singapore: InvoiceNow readiness (issue 120)

`check_invoicenow_readiness {from, to, limit?}` (`agent-tools/tools/sgInvoiceNowReadiness.ts`, read-only) tells a GST-registered Singapore company whether a period's posted invoices, purchases and their notes have the data IRAS's InvoiceNow requires (IRAS e-Tax Guide on the GST InvoiceNow Requirement, 3rd ed., 7 Dec 2026). It only checks: it builds no InvoiceNow file and sends nothing to IRAS or an Access Point. The rule is a shared, pure check (`agent-tools/sgInvoiceNow/readiness.ts`) that `prepare_invoicenow_files` reuses on the documents it maps. In scope by a line's code (7.1 to 7.4): sales SR, SRLVG, SRCA-S, ZR, ES33, ESN33 and purchases TX, TXCA, ZP, a document with one in-scope line whole; out OS, reverse charge (SRRC, TXRC-TS), EP, OP, NR, BL and ME (import permits, provisionally, pending the accountant); a document with no in-scope line and a line with no code is listed as uncoded. Lacks: the company's UEN, Peppol ID and address (a document with none of its own waits on the company only for a lack it needs: the UEN or the Peppol ID, or the address on a document posted without keeping the company's), the party's name and address (the address the document was posted with), the supplier's GST registration number on a purchase, a line's code and item name, a negative price or quantity on an invoice, and a foreign-currency document's exchange rate; #120, from the stored InvoiceNow data (docs/invoicenow-stored-data.md), by IRAS's data specification (TX2 Annex 1.4.3) and its validation rules (IRASC5): the party's UEN as the document was posted with it, never the party now (the buyer's on a sale, IBT-047 and IRASC5-034; the seller's on a purchase, IBT-030; an overseas registration number counts; an individual lacks nothing: a customer files NA and its address isn't asked for, 9.7, and a sole proprietor supplier with no UEN gives its GST registration number, 11.19, which the supplier's GST registration number check covers): posted with neither is `PARTY_NO_LEGAL_ID` (fixed, a correction), posted before Pacioli kept it is `PARTY_LEGAL_ID_NOT_CONFIRMED` (the owner's one-time legacy confirmation, on the owner's page `/invoicenow/confirm?party=<party>` or with the owner's key, never an agent's); the company's Peppol ID (the seller's endpoint on a sale, IBT-034, the buyer's on a purchase, IBT-049 and IRASC5-027; the ID the company's Access Point registers, IMDA's format `0195:SGUEN<UEN>` for a business with a UEN), `COMPANY_NO_PEPPOL_ID`; a posted document's UUID (BT-SG-003, IRASC5-008), `DOCUMENT_NO_UUID`, a fault to report; and each line's unit code (IBT-130, IRASC5-061), `LINE_NO_UNIT_CODE`, read live (a line with no unit is in Unit, which defaults to C62); #120 L20, the three things the file's preparation refuses: a Peppol ID set but not in IMDA's form (`0195:` then SGUEN, SGUXN or SGGST and the number), `COMPANY_PEPPOL_ID_FORM`, by prepare's own rule (`PEPPOL_ID_SHAPE`, its shape only, not whether the number is the company's UEN); a customer-accounting sale or credit note (a line on SRCA-S) posted without the customer's GST registration number signed with it (IBT-048, 11.21), `CUSTOMER_GST_NUMBER_NOT_SIGNED` (fixed: a change to the customer won't reach it; on a document also flagged `PARTY_LEGAL_ID_NOT_CONFIRMED` the owner confirms the number with its UEN on the same page, which stores it in the document's snapshot under the key posting writes, where readiness reads it as the file does; otherwise the document stays refused and no InvoiceNow file is made for it, its way out a credit note and a new invoice, which signs the number when it is posted: the new invoice gets the file, and the original stays refused (for a credit note, ask the accountant how), while an ordinary sale posted without the number gets its file without it, IBT-048), read as the file's loader reads it; and a line posted at a GST rate other than its code's, `LINE_RATE_MISMATCH` with its lines (fixed, a correction), by the file's own rule on the lines' posted GST. Drafts aren't checked; the pure check gives a draft SRCA-S sale whose customer has no number `CUSTOMER_NO_GST_NUMBER` (add it before posting) for a caller that checks drafts; the customer's details aren't checked on till sales (point-of-sale, 9.7, provisionally: IRAS lets point-of-sale sales go as daily totals, and Pacioli makes no InvoiceNow file for a till sale), and are on every other sale, however small: a simplified tax invoice is exempt only where one is issued (9.7 footnote 11; 7.12 has a regular tax invoice's data go per transaction), and Pacioli doesn't record which paper was. The answer also names what Pacioli can't hold yet (a supplier's Peppol ID, which a purchase received through Peppol, IRAS's Type 1B, needs) and when the company must comply. Refused outside Singapore and without a GST registration number. #120 L23, InvoiceNow's date floor: documents dated before 1 November 2025 are outside InvoiceNow, the earliest date the requirement applies to any business (a newly incorporated company that registers for GST voluntarily, 5.5(a)); every other business joins later. The floor is one constant, `INVOICENOW_FROM` in the shared check. A period ending before it is refused (`INVOICENOW_PERIOD_BEFORE_START`, nothing read); one starting before it is read from 2025-11-01 and the answer says so (`readFrom`, and `readFromText` in words); one starting on or after it is read as before. So the words that name the owner's page are only given for documents the page lists, and `prepare_invoicenow_files` follows the same rule ([InvoiceNow files](invoicenow-files.md)). Reversed documents: an invoice listed in scope with posted, uncancelled credit or debit notes linked to it (`returnAgainst`, at any date) carries `credits`: the notes by date, the invoice's currency and total, what they credit and what is not yet credited (`left`, never below 0.00), and `full`, compared by grand totals in the invoice's own currency, each to the cent. A draft note counts for nothing, and cancelling a note brings the invoice back as it was. Only an invoice that needs a correction and that its notes reverse in full is reversed: one with a lack nothing outside the document clears, as on the page's "Need a correction", and not a sale whose only such lacks are its customer's address or UEN as posted. It is marked `reversed` and counted in `counts.reversed`, and so is each of its notes listed (marked `reverses`, with the invoice's name, whatever the note lacks). An invoice with a lack the owner or the agent can still clear stays as it is. Reversed documents keep their lacks and get no file while those stand: `prepare_invoicenow_files` still refuses them. `ready` leaves them out only because the answer then names them in `reversedText`, ready or not, such as "Ready, except 2 reversed documents that get no InvoiceNow file". The agent reads `credits` before suggesting a correction again. A note dated in a later period than its original is listed in that period as it is, not as reversed. Its page is the GST F5 page's InvoiceNow note and "InvoiceNow data" (above, The page).

## Singapore: Form C-S headline figures (issue 120), preview

`get_sg_form_cs_headline {fiscalYearEnd?}` (`agent-tools/tools/sgFormCsHeadline.ts`, read-only; sources, quotes, labels and default words in `agent-tools/sgCit.ts`) gives a Singapore company the figures it types into Form C-S for one financial year, and which form its revenue points to. It prepares figures only: it never files, submits or sends anything, makes no network call, and gives no tax figure (no rate, chargeable income, exemption, rebate or tax payable). Its answer carries the F5's preview line.

- **The financial year** is the company's own, from `models/fiscalYear.ts` (AccountingSettings' stated year, later years 12 months on), never assumed to end in December. `fiscalYearEnd` must be the last day of one of them; left out, the latest year that ended before the company's today. The year of assessment is the year after the financial year ends (IRAS's Explanatory Notes to Form C-S for YA 2026, Part A: "the basis period for any YA is the financial year ending in the year preceding the YA"); IRAS's due date is 30 November of it (FAQs on Filing of Form C-S/ Form C-S (Lite), updated 15 May 2026, question 5). Only YA 2026 and YA 2027 are answered: the YA 2026 notes were read, and YA 2027 uses them with a warning.
- **Revenue and the form:** Item 24 is the accounts under Direct Income. It is tested against $200,000 and $5 million on the exact amount to the cent, "or below" (FAQ question 1), never on the rounded figure. $200,000 or below: Form C-S (Lite) or Form C-S, if the owner's answers allow it; up to $5 million: Form C-S if they allow it; above: Form C unless the one-year concession applies (FAQ question 4). Anything else is Form C ("All companies that do not meet the above qualifying conditions are required to file Form C."). Books not in SGD aren't compared, as the limits are in Singapore dollars: `withinRevenue` and `aboveCsThreshold` are null, `summary` is `not-sgd`, and the words ask for the year's revenue in Singapore dollars.
- **Owner questions,** never answered from the books: incorporated in Singapore; only income taxed at the normal rate; none of the four claims (carry-back, group relief, investment allowance, foreign tax credit and tax deducted at source); an investment holding company (its revenue is its investment income); dormant, by IRAS's definition ("A dormant company is one that does not carry on business and has no income for the whole of the basis period."; such a company "can file Form C-S or Form for Dormant Company instead", IRAS's Overview of Form C-S/ Form C-S (Lite)/ Form C); and, above $5 million or when the books aren't in SGD, whether it filed Form C-S the year before.
- **The items,** each with the figure to enter in whole dollars (rounded half away from zero) and the exact amount to the cent, the accounts read and those left out: 1 the profit for the year plus Tax Expenses; 24 Direct Income (other income left out and listed); 25 revenue less Expenses-Direct; 26 Directors Fees; 27 Salaries, Bonuses, CPF, Incentives and Staff Commission Paid (SDF, FWL and Staff Welfare left out); 28 Medical Expenses as in the financial statements, no cap applied; 29 Travel Expenses and Staff Transport; 30 Entertainment Expenses (Staff Meals left out); 31 and 32 the year-end balances on Stock and Receivable accounts (card receivables left out). Each default is listed in `defaults` with the accountant's question it assumes an answer to (CIT-1, 2, 6, 7, 8, 14 and 17; CIT-15 when the books aren't in SGD). Closing entries are left out, as the statements leave them. Part B items 2 to 20, items 21 to 23 (the unutilised capital allowances, losses and donations carried forward, which IRAS's user guide lists among the lines myTax computes) and Part C items 33 to 48 are listed as not filled, so every item from 1 to 48 is either answered or listed. The labels are those of the YA 2026 notes; Form C-S (Lite)'s own field list hasn't been read, so nothing here says which of these items Form C-S (Lite) asks for.
- **Warnings:** a year not yet ended (figures to date), YA 2027 on the YA 2026 notes, a year under 12 months, the due date passed, books not in SGD, a default account renamed or removed (that part counts 0 and is named), income left out of revenue, the Tax Expenses accounts item 1 adds back, named for the owner to confirm they hold only income tax (property tax, stamp duty or GST that can't be claimed booked there would make item 1 too high), and medical expenses (item 28) above 1% of the remuneration in item 27, the cap IRAS's notes put on deducting them (`MEDICAL_ABOVE_ONE_PERCENT`, CIT-7: a hint for the tax computation; no figure moves).
- **Refused:** a company outside Singapore (`SG_FORM_CS_NOT_SINGAPORE`), a date that isn't a year end (`SG_FORM_CS_NOT_A_YEAR_END`, naming the nearest), no year ended yet (`SG_FORM_CS_NO_ENDED_YEAR`), a first year over 12 months, by its dates, not a rounded month count (`SG_FORM_CS_YEAR_OVER_12_MONTHS`; IRAS's notes have the company attribute such a year to two years of assessment, which the accountant does), a year of assessment other than 2026 or 2027 (`SG_FORM_CS_YA_NOT_READ`), and a year with no posted entry, drafts and cancelled documents left out (`SG_FORM_CS_NO_POSTED_ENTRIES`). That last refusal never calls the company dormant: it points to the owner question.
- **Status: preview, needs local review** (a Singapore accountant, through the Human). No page yet.

## Singapore: Form C-S tax adjustments (issue 120), preview

`get_sg_form_cs_tax_adjustments {fiscalYearEnd?, nonDeductibleAccounts?, nonTaxableAccounts?, separateSourceAccounts?, stated?}` (`agent-tools/tools/sgFormCsTaxAdjustments.ts`, read-only; labels, quotes and default words in `agent-tools/sgCit.ts`; the year, the refusals and item 1 shared with the headline figures in `agent-tools/sgCitBooks.ts`) gives a Singapore company Part B of Form C-S, the tax adjustments, items 1 to 20, for one financial year. It prepares figures only: it never files, submits, sends or saves anything, makes no network call, and gives no tax figure (no exempt amount, rate, rebate or tax payable). Item 20, "Total Income/ Losses (after Donations)", is the last figure, with its form label only. Its answer carries the F5's preview line.

- **The year and the refusals** are the headline figures': the same six refusals, with the same reasons. A first year over 12 months also cites IRAS's FAQ question 9, which has the company attribute it to two years of assessment.
- **From the books** (the profit and loss, closing entries left out): item 1, the profit plus Tax Expenses (CIT-2); item 2, the interest under Interest Income and the accounts named separate-source (CIT-18); item 3, the accounts named non-taxable only (0 from the books when none is named, and the answer says so); item 4, the expenses added back: depreciation (the Depreciation group, other expense accounts of its type and each fixed asset's depreciation expense account), Donations and Loss on Disposal of FA always, and the accounts named non-deductible, none under Tax Expenses, which item 1 adds back (CIT-3); item 15, the interest under Interest Income, gross and at least 0 (CIT-18). Each account counts once; an account named in a list says so, and the owner's list wins over a default. A default account renamed or removed counts 0 and is named (`ACCOUNT_NOT_IN_CHART`).
- **The owner's three account lists** (`nonDeductibleAccounts`, `nonTaxableAccounts`, `separateSourceAccounts`): a list passed in the call is used for that answer; a list left out is the one the owner saved, if any; a list neither passed nor saved is none, with `NO_OWNER_CHOICES` naming what the defaults can't see. A group takes the accounts under it; `[]` means none (and, passed, wins over a saved list). Refused, with the field and the way out: a name not in the chart (`NOT_FOUND`), an account of the wrong kind, Tax Expenses or a group holding it as non-deductible (item 1 adds it back already), Direct Income or an account in it as non-taxable or separate-source, and an account reached by two lists, whether passed or saved. A refusal at a saved list (an account since deleted, say) adds `details.savedChoice` and says to pass that list or have the owner save a new one; the account never counts as 0. `choices` reports each list as `{value, from}`, `from` being `argument`, `saved` (with `savedOn` and `actionId`) or `none`.
- **Saving the lists (the owner only):** `POST /api/approvals/settings` `{sgCitChoices: {nonDeductibleAccounts?, nonTaxableAccounts?, separateSourceAccounts?}, approverId, approverKind, reason}` (`agent-tools/sgCitChoices.ts`). Only the lists given change; `null` or `[]` clears one; names are kept trimmed, each once, in the owner's order. The save runs the read's checks on the lists in force after it, the saved ones not given included, so a saved set is never one the read refuses; a refusal at a saved list not given says to give it in the same save. Each save is one approver action, `set_sg_cit_choices`, written in one transaction with the `SgCitChoice` rows that carry its id (append-only: the latest row per list is in force, the earlier ones stay as the history). A save that changes nothing records nothing; every refusal ends "Nothing was saved." A named approver, a viewer and the agent key are refused, as on every settings change, and so is a company outside Singapore; there is no agent tool that saves. `GET /api/approvals/settings` gives `sgCitChoices` (the three saved lists, `[]` when none) and `sgCitChoicesSavedOn` (the day each was saved, in the company's zone; `null` when none) for a Singapore company. A save's refusal at a list also carries `details.refusal` (`notInChart`, `notExpense`, `notIncome`, `taxExpenses`, `directIncome` or `twoLists`), `details.account` and, for two lists, `details.otherList`, so Settings says it in the owner's language. Nothing is signed or posted.
- **In Settings (task cs1):** the Tax group's "Form C-S account lists" row shows each list's names and the day it was saved. The owner changes them there: a box per list offers only the accounts that list may hold, a ticked group shows the accounts under it ticked, an account another list holds is disabled and says which, and a saved name the chart no longer has can be left out. One save is one approver action. A named approver or a viewer reads the lines only (`ui/src/components/SgCitListsRow.vue`, `ui/src/lib/sgCitLists.ts`).
- **Stated items:** 6, 7, 8, 10, 11, 12, 13, 14a, 14b, 16, 18, 19a and 19b are given in `stated` (each once, 0 or more, to the cent; `"0"` is an answer; `from` is echoed back) or left not filled. myTax shows 0 in every Part B field until an amount is entered, so an item not filled has no figure: `exact` and `toEnter` are null, never 0, and `stillNeeded` says where its amount comes from (IRAS's pre-fill and View Donations, the capital allowance schedule, or the accountant).
- **Worked out:** items 5, 9, 14c (at least 0), 17 and 20, by IRAS's formulas. A total with an item it uses not known is null and names it in `missing`: no partial total is given. The figure to enter is worked out from the whole dollars of the items it uses, as myTax does, and the exact amount from their cents (CIT-21); `how` says when the two differ. When the amounts set off are more than the income before them (items 11 to 13 for item 17, items 18 and 19 for item 20), that total is null with `SET_OFF_MORE_THAN_INCOME` (CIT-20): IRAS carries the rest forward, and the accountant works it out. `complete` is true when items 9, 17 and 20 all have a figure; otherwise `ITEMS_NOT_FILLED` lists the items without one. IRAS's worked example in the notes' annex gives item 17 = 145,630 and item 20 = 143,780; the spec rebuilds it.
- **Books not in SGD:** items 1 to 5 in the books' currency, taken to be the company's functional currency, with no figure to enter; items 6 to 20 are left to the accountant, and `stated` is refused, because IRAS asks for the return's amounts in Singapore dollars (CIT-15, `BOOKS_NOT_SGD`). Revenue isn't compared with the $5 million limit either, so `REVENUE_ABOVE_FORM_CS` isn't given; `BOOKS_NOT_SGD` says so.
- **Warnings** beside the year's: `TAX_EXPENSES_ADDED_BACK`, `SEPARATE_SOURCE_COMES_BACK` (income other than interest taken out in item 2 is entered again in items 14a or 16, as IRAS's notes say), `GRANTS_NOT_ADJUSTED` (CIT-4), `EXCHANGE_DIFFERENCES_NOT_ADJUSTED` (CIT-5), `OTHER_INCOME_TREATED_AS_TRADE` (CIT-19), `REVENUE_ABOVE_FORM_CS` (CIT-1) and `MEDICAL_ABOVE_ONE_PERCENT` (CIT-6 and CIT-7). Each adds only its own default to `defaults`.
- **Medical expenses above 1% of remuneration:** the headline figures (above) now warn `MEDICAL_ABOVE_ONE_PERCENT` too, when item 28 is more than 1% of item 27, quoting IRAS's notes on the cap. It is a hint for the tax computation: item 28 stays as in the financial statements, and no figure moves in either answer.
- **Not in this answer** (`notInThisAnswer`): the tax itself, items 21 to 23, and Part C.
- **Status: preview, needs local review** (a Singapore accountant, through the Human). No Form C-S page yet: the owner saves the lists in Settings › Tax (or through the route above).
