# Vietnam pack (TT133)

Pacioli's regional pack for Vietnamese small and medium enterprises. It covers the chart of accounts of Circular 133/2016/TT-BTC (TT133), VAT templates and default accounts. A company created with country `Vietnam` gets it. In the setup wizard, the chart _Vietnam - Hệ thống tài khoản TT133_ is picked automatically.

## What is in it

| Part                                                            | Where                                                             |
| --------------------------------------------------------------- | ----------------------------------------------------------------- |
| Chart of accounts                                               | `fixtures/verified/vn.json`                                       |
| VAT templates and default accounts                              | `src/regional/vn/vn.ts` (run by `createRegionalRecords` at setup) |
| Invoice fields: series, number and date of the e-invoice        | `schemas/regional/vn/Invoice.json`                                |
| Fiscal year (calendar), currency (VND, 0 decimals), date format | `fixtures/countryInfo.json`, `fixtures/iso4217MinorUnits.json`    |

### Chart of accounts

- **Levels 1 and 2 of TT133's chart, as published,** with Vietnamese names. Level 3 is included where TT133 publishes it: `33311`, `33312`, `33381` and `33382`. There are 132 accounts under five roots: Tài sản, Nợ phải trả, Vốn chủ sở hữu, Doanh thu và thu nhập, and Chi phí.
- **Accounts are named `<code> - <name>`,** for example `1121 - Tiền Việt Nam`. The code is also stored in `Account.accountNumber`. Look accounts up by code with `getAccountByCode`, not by name.
- **Root types follow the account class:**
  - Asset: classes 1 and 2, including the contra accounts 214 and 229.
  - Liability: class 3.
  - Equity: class 4, plus 911, which is closed into 421.
  - Income: 511, 515, 711.
  - Expense: classes 6 and 8.
- **Account types used by the app:**
  - Cash: 111x.
  - Bank: 112x.
  - Receivable: 131.
  - Payable: 331.
  - Tax: 133x, 333x.
  - Fixed Asset: 211x.
  - Accumulated Depreciation: 214x.
  - Stock: 156x.
  - Cost of Goods Sold: 632.
  - Income Account and Expense Account: classes 5–8.
- **Customary level-2 accounts.** TT133 itself does not split these accounts, but Vietnamese software and practice commonly do, and they are kept because companies post to them. They are listed under `customary` in the JSON:
  - `1561`, `1562` and `1567` under 156;
  - `3341` and `3348` under 334;
  - `4131` and `4132` under 413.
- **Left out on purpose:**
  - codes that belong to TT200 or to vendor charts, not to TT133: `1211`, `1212`, `1521`, `1522`, `441`, `5117`, `6111`, `6112`, `8211` and `8212`;
  - off-balance-sheet accounts (`001`–`007`).
- **No bank account is created at setup.** `1121` is itself a Bank account. Each bank becomes a sub-account, such as `1121-01`.

### Sub-accounts

Sub-accounts are never part of the pack. A company creates its own with `createSubAccount` (`models/baseModels/Account/accountCode.ts`), for example `1121-01`, `3388-02`, or `642280` under `64228` under `6422`.

- A sub-account takes its parent's root type and account type.
- A leaf parent becomes a group when its first sub-account is created. A parent that already has ledger rows cannot take sub-accounts.
- A code is unique across all accounts.

### Balances on either side

Some accounts can carry a balance on either side: 131, 331, 333x, 338x and 421. A debit on 421 is an accumulated loss. The trial balance (_Bảng cân đối số phát sinh_) shows every account's net balance on the side where it falls, and each parent shows the net of its children.

### VAT

| Template                                                            | Rate        | Account            |
| ------------------------------------------------------------------- | ----------- | ------------------ |
| `VAT-10-OUT`, `VAT-8-OUT`, `VAT-5-OUT`, `VAT-0-OUT`                 | 10, 8, 5, 0 | 33311 (output VAT) |
| `VAT-KCT-OUT` (not subject), `VAT-KKKNT-OUT` (not declared or paid) | 0           | 33311              |
| `VAT-…-IN` (same six)                                               | same        | 1331 (input VAT)   |

The app's tax template has one account per line, used by sales and purchases alike, so there are two sets. Use `-OUT` on sales invoices and `-IN` on purchase invoices.

### Default accounts

- Round off and write off: 811.
- Exchange gain: 515. Exchange loss: 635.
- Revaluation of foreign-currency balances: 4131.

Set these in Accounting Settings to sub-accounts if the company uses them, for example 515-08.

## Checking the pack against a real trial balance

`node scripts/rta/pack-coverage.mjs [cdsps.csv]` checks that every level-1 and level-2 code used in a CĐSPS extract exists in the pack. It prints codes and counts only, so the extract itself stays outside the repository.
