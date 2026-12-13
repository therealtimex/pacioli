# Adding a country (#34)

Pacioli ships charts of accounts for 13 countries and a standard chart for everyone else. Vietnam, India and the United States go further, with regional records, fields, statements or tax reports.

This guide lists what a country pack can contain and where each part goes in the code. A country needs only the parts its companies ask for. Most begin with the chart and the setup facts.

## Before you start

- **Open an issue for the country** and link it from [#34](https://github.com/therealtimex/pacioli/issues/34). Say who will use it, which statements and returns they need, and who will review it.
- **Have someone who practises in that country confirm the rules.** The entries under [Candidates](#candidates) are starting points, not checked rules. Anything statutory keeps `status: 'preview'` and says so until that review is done.
- **Synthetic data only.** Tests, fixtures, examples and issues use made-up companies, parties, tax numbers and figures, never a real company's.
- **Read-only.** Statements and returns are reports in the official layout. Pacioli never files to a government portal and never posts on its own: every posting still goes through an approval.

## The parts of a country pack

| Part | Where | Example |
|---|---|---|
| [Setup facts](#1-setup-facts) | `fixtures/countryInfo.json`, `server/companySetup.ts` | every country |
| [Chart of accounts](#2-chart-of-accounts) | `fixtures/verified/<code>.json`, `getCOAList` | `vn.json`, `fr.json` |
| [Statement classification](#3-statement-classification) | `models/statements/classification.ts` | TT133 by account number |
| [Regional records](#4-regional-records) | `regional/<code>.ts`, `regional/index.ts` | Vietnam's VAT templates |
| [Regional fields](#5-regional-fields-and-models) | `schemas/regional/<code>/`, `models/regionalModels/<code>/` | India's GSTIN, the US 1099 fields |
| [Addresses](#6-addresses) | `agent-tools/addressFormat.ts` | the postal line order |
| [Statutory statements](#7-statutory-statements) | `regional/forms/<code>.ts` | TT133 B01a-DNN, Schedule III |
| [Tax registers and returns](#8-tax-registers-and-returns) | `reports/<code>/`, `agent-tools/tools/` | GSTR-1/3B, US sales tax, 1099 |
| [Docs and tests](#9-docs-and-tests) | `docs/`, the specs | `docs/vietnam-pack.md` |

The country code is the lowercase ISO 3166-1 code that `fixtures/countryInfo.json` gives the country (`vn`, `in`, `us`). `getCountryCodeFromCountry` (`utils/misc.ts`) maps the country's name to it, and the company stores both: the name in `AccountingSettings.country`, the code in `SystemSettings.countryCode`.

## 1. Setup facts

**`fixtures/countryInfo.json`** holds what setup reads for each country:
- the currency, and its symbol and fraction;
- the date format;
- the fiscal year's start and end;
- the time zones;
- the locale.

Check the entry against the country's practice: a fiscal year that isn't the calendar year (India's April to March), or a local date order.

- **Currency decimals** come from `fixtures/iso4217MinorUnits.json` (`utils/currency.ts`): VND has none, and amounts are rounded to the currency.
- **The date format a company is created with** is chosen in `server/companySetup.ts` (`storedDateFormat`). Vietnam's and Singapore's are set there, and applied by their regional setup (`regional/vn.ts`, `regional/sg.ts`).
- **Setup accepts only currencies of known countries** (`knownCurrencies`), so a new country's currency comes with its entry.

## 2. Chart of accounts

**The pack** is `fixtures/verified/<code>.json`: a tree of groups and accounts, each with its `rootType` and, where it matters, its `accountType` and `accountNumber`. **Register it** in `getCOAList` (`models/baseModels/SetupWizard/SetupWizard.ts`) with the country code and a name. Setup loads it through `getCOAPack` (`setup/createCOA.ts`), and the standard chart is the fallback.

- **Types must fit their root.** A Payable account sits under Liability, a Bank account under Asset. `agent-tools/accountTypeRoots.ts` lists the mismatches.
- **Inventory defaults:** the chart's goods accounts, where their meaning is clear (`ensureChartInventoryDefaults` in `models/inventory/stockAccounts.ts`). Otherwise leave them empty.
- **Account numbers:** a chart with official codes (TT133, the French PCG) should carry them, because forms, classification and the agent tools (`account` by code) can then use the codes instead of names.
- **Test:** `tests/testChartPacks.spec.ts` sets up a company on every pack in `getCOAList`. A pack that can't be set up fails the suite. Checking the type mismatches and inventory defaults is in the same spec.

`docs/vietnam-pack.md` describes a full chart pack: sub-accounts, accounts whose balance can be on either side, and default accounts.

## 3. Statement classification

**The cash flow statement and the changes in equity** (#28, #29) need to know what each balance-sheet account is: cash, receivables, fixed assets, borrowings, capital, retained earnings. `models/statements/classification.ts` maps that:
- **by name** for the standard chart and the charts built on it (`CASH_FLOW_BY_NAME`, `EQUITY_BY_NAME`; India's and Singapore's (#120) charts are mapped this way). The maps are shared, so a name another chart also has changes it too: check every pack (Singapore's `Share Capital` is also the UAE chart's, which it moved from Other equity to Capital);
- **by account-number prefix** for TT133 (`CASH_FLOW_BY_NUMBER`, `EQUITY_BY_NUMBER`).

An account the map doesn't place still keeps the totals tied, but each statement shows it differently:
- **the cash flow statement** shows its movement in an `unclassified` section and lists it;
- **the changes in equity** puts an unplaced account under the Equity root in the **Other equity** column, with its movements as "other" (`source: 'equityRoot'` in the classification). Nothing flags it.

**For a new chart,** add its map: by number if the chart has official codes, by name otherwise. Then check both statements with a synthetic company:
- nothing lands in the cash flow's `unclassified`;
- no account you meant as capital, reserves or retained earnings is in Other equity with `source: 'equityRoot'`.

## 4. Regional records

**What a new company of that country needs** beyond its chart: tax templates, default accounts (round-off, write-off, exchange gain and loss). `createRegionalRecords` (`regional/index.ts`) calls the country's function at setup:
- **Vietnam:** `createVietnamRecords` (`regional/vn.ts`): VAT templates for each rate, output and input, and default accounts by TT133 code.
- **India:** `createIndianRecords` (`regional/inRecords.ts`): the GST templates.
- **Singapore:** `createSingaporeRecords` (`regional/sg.ts`): the date format and, on Singapore's chart, one GST template per IRAS code: SR, ZR, ES33, ESN33, OS, SRLVG and SRCA-S on `GST-Output`; TX, ZP, EP, OP, NR and ME on `GST-Input`; SR, SRLVG and TX at 9% (#120 SG4; SRLVG, SRCA-S and ME since SG9a); and TXCA in two rows, GST-Input at 9% and GST-Output at −9% (#120 SG9b). TXRC-TS, in the same two rows, isn't made at setup: the agent adds it on request. The template's name is the code. In a Singapore company those templates are kept as setup makes them (`agent-tools/tools/taxTemplates.ts`); a company made before SG4, or on the standard chart, has none and may make the codes itself. Each invoice takes its own side's codes (`models/baseModels/Invoice/singaporeInvoice.ts`). With discounting on, an invoice-level discount before tax, or a discount after tax with any discount, is refused (`SG_INVOICE_DISCOUNT_BEFORE_TAX`, `SG_DISCOUNT_AFTER_TAX`; #120 SG4b), because the invoice would charge GST on more than the discounted price and IRAS counts a supply at its discounted price; a line's discount before tax is the way out. A country whose tax is on the discounted price needs the same until the core spreads an invoice-level discount over the lines' tax. TX is for purchases that go to taxable supplies; a company that also makes exempt supplies needs IRAS's TX-E33, TX-N33 and TX-RE, not made yet.

Templates can also be made later with the tax template tools (#8). Records made at setup are only the ones every company of the country needs.

## 5. Regional fields and models

**Fields a country adds to a document** (a tax number, a registration, a party's classification) are schema stubs in `schemas/regional/<code>/`. They are registered by country code in `schemas/regional/index.ts`, and merged into the base schema for companies of that country only:
- **Switzerland:** `AccountingSettings.taxId`;
- **India:** the GSTIN and the party's and address's fields;
- **Vietnam:** invoice fields;
- **Singapore:** `AccountingSettings.taxId`, labelled "UEN", and `AccountingSettings.gstRegistrationNumber` (#120 SG5). Only the owner sets them, with `sgIdentifiers` on `POST /api/approvals/settings` (Settings). A value that doesn't look like one is saved with a warning, not refused, so the check is in `agent-tools/sgIdentifiers.ts` rather than a regional model;
- **United States:** the 1099 fields on `Party`, and the sales tax jurisdiction; for nonprofits, `Account.contribution` (contribution accounts) and the donor acknowledgment records (#91, below); and `AccountingSettings.taxId`, the organisation's EIN, which donor letters print (task 91b). Prints label a company's tax id by its country (`taxIdLabel` in `agent-tools/print/language.ts`): the local name alone in the country's own language (US "EIN" and Singapore "UEN" in English, Vietnam "MST" in Vietnamese, Poland "NIP" in Polish), and in any other language the print language's word with the local name in brackets ("Tax code (MST)", "Mã số thuế (EIN)"); other countries get the print language's word. A new country with its own name for it adds one entry there.

**Checks on those fields** go in a regional model, `models/regionalModels/<code>/`, returned by `getRegionalModels` (`models/index.ts`) for that country code.

Take care:
- **No base meta field names** (`createdBy`, `modified` and the like), and no names a `Doc` getter already uses (`schemaName`). A collision breaks opening the company, and a schema-only test misses it, so test with a company that opens.
- **Old company files:** a company made before the field existed must still open, and read the field as empty. Test that with a file made on the commit before yours.
- **Secrets** (a tax ID the agent must not see in full): declare the tool's input in `secretInputs`, so the tool-call log masks it and its request hash is keyed, and return only its last four. #31's TIN is the example.
- **Printing:** `agent-tools/print/printModel.ts` prints the company's regional tax field (India's GSTIN, Switzerland's tax ID). A new country's field goes there too if it belongs on an invoice.

## 6. Addresses

`agent-tools/addressFormat.ts` prints an address's lines in its country's postal order, from a template per country (`%A` street lines, `%C` city, `%S` state, `%Z` postal code, `%n` a new line). The countries with a chart pack and other frequent ones have one already; any other country gets a generic order. Check the country's template against its postal convention, add or correct it, and pin it in `agent-tools/tests/testAddressFormat.spec.ts`.

## 7. Statutory statements

**Statements in an official layout** (fixed lines, codes and order) are data on the form engine (#32). There's no new code: a definition in `regional/forms/<code>.ts`, registered in `regional/forms/index.ts`. `docs/statutory-forms.md` describes the format, the checks, and the steps under [Adding a country's form](statutory-forms.md#adding-a-countrys-form). The Vietnamese (#27) and Indian (#33) forms are the examples.

## 8. Tax registers and returns

**A tax return** is a read-only report in the return's layout, from the live ledger, plus a read tool:
- **The report:** `reports/<code>/` (`reports/in/gstReturns.ts`, `reports/us/salesTaxLiability.ts`, `reports/us/form1099.ts`).
- **The tool:** `agent-tools/tools/`. It refuses companies of other countries with `BUSINESS_RULE_VIOLATION`, from the company's `AccountingSettings.country` (`requireIndia` in `agent-tools/tools/gst.ts`). Register it in `agent-tools/registry.ts`. Its description starts with the country and `(preview)` and names what it counts and what it doesn't.
- **A view** for the approval UI, if the return should be read there: `agent-tools/viewHttp.ts`, documented in `agent-tools/VIEW.md`.
- **Into a form:** a return's figures can feed a statutory form through a statement source, so the form doesn't compute them again (GSTR-3B reads India's GST register, `gstr3b`).

What every return here does:
- **reads live ledger rows only**, so a cancelled document and its reversal drop out;
- **dates by the posting date**, or the date the law uses (1099 totals use the payment date);
- **gives `warnings` or `issues`** for what a filer must fix (a missing tax number, an unknown place of supply), instead of guessing;
- **states its source:** the regulation and its revision, and the year of any threshold. A year it has no figures for must be given them or is refused;
- **keeps a CSV in the return's column order** where the return is typed in by hand.

## 9. Docs and tests

- **A spec on a synthetic company of that country,** for each part: `agent-tools/tests/testVnStatutoryForms.spec.ts`, `testIndiaGst.spec.ts`, `testUsSalesTax.spec.ts` and `testUs1099.spec.ts` are the patterns. Pin the totals against the trial balance and the official layout (codes, order, CSV headers). A new spec file under a `tests/` folder joins the full run by itself; the run's floor is every spec git tracks.
- **Docs:**
  - a `docs/<country>-pack.md` once a country has more than a chart;
  - its statements and returns in `docs/statutory-forms.md`;
  - its tools in `agent-tools/README.md`;
  - an entry in `changelog.d/` (see its `README.md`).

## A reporting pack: the US nonprofit chart (#89)

A pack can be a second chart for a country, chosen at setup, that changes the chart and the statements' words but never their rows or figures. The first is the **US nonprofit pack** (FASB ASC 958), for a 501(c) association or charity.

- **Choosing it:** the setup page offers *United States - Nonprofit (net assets)* next to the Standard chart, which stays the US default. Agents and the setup API give `chartOfAccounts: "us-nonprofit"` (or the chart's name); any other country is refused. Setup stores `AccountingSettings.reportingPack = "us-nonprofit"`. An existing company is never converted.
- **The chart** (`fixtures/verified/us-nonprofit.json`, names number first, `3100 - Net assets without donor restrictions`): 1xxx assets, 2xxx liabilities, **3xxx net assets** (3100 without donor restrictions, 3200 with donor restrictions; no Capital Stock, Retained Earnings or Opening Balance Equity), 4xxx revenue and support (41 contributions, with 4140 government grants; 42 program service revenue; 43 special events, gross: 4310 registrations, 4320 sponsorships, 4330 event merchandise and other sales, 4340 raffles and other gaming; 4800 net assets released from restrictions, for #90; 49 other income), and expenses by function: 5xxx program services, 6xxx management and general, 7xxx fundraising, 8xxx direct costs of special events and gaming (8300 event prizes and other direct costs, 8400 gaming prizes and direct costs, apart for the Form 990's gaming lines), 9xxx other expenses (cost of goods sold, stock adjustment). The hundreds are groups: add your own accounts inside a group's hundred. The pack file names setup's write-off, round-off and discount accounts by number (`defaults`), numbers setup's bank account (`bankAccountNumber`: *1021 - Bank* under 1020) and names the till's over/short account (`tillDefaults`: 6970 *Cash over/short*, under Management and general). The statements list each group's accounts in number order.
- **Choosing it, the help:** under the chart field, for the United States, the setup page and New company say what the nonprofit chart is and that it can't be changed later.
- **The words:** for a pack company the pages, the agent tools and their CSVs say *Statement of Activities* (the profit and loss), *Statement of Financial Position* (the balance sheet), *Change in net assets* (net profit), *Net assets* (equity), *Total liabilities and net assets*, *Total revenue and support*, *Total expenses*, and *Statement of Changes in Net Assets* with the columns *Without donor restrictions* then *With donor restrictions* (no owner rows unless an entry is made directly to net assets), in English, Vietnamese and Polish. The server's words are in `models/statements/packWords.ts`; the pages' are the `np.` keys of `ui/src/locales/*.ts`, which `t()` reads first for a pack company. The tools' JSON keys stay the generic ones (see `agent-tools/README.md`, Financial statements).
- **Classification:** by account number (`models/statements/classification.ts`): 3100 is the retained earnings component (the year's result), 3200 other equity; the cash flow lines by number and account type.
- **Year-end closing** posts every revenue and expense account into 3100. 3200 is left alone.
- **Not yet:** donor restrictions and their releases (#90: restricted revenue, *Net assets released from restrictions*, and the with/without columns on the Statement of Activities, keyed on `netAssetClass` in `packWords.ts`), donor acknowledgments (#91) and the Form 990 summary (#94). There is no printable (PDF) statement yet; the CSV carries the pack's words.

Example (synthetic): an association's festival takes 42,500 in registrations (4310), sponsorships (4320) and event sales (4330) and spends 40,000 on the venue (8100), food (8200) and event prizes (8300). Its Statement of Activities reads **Change in net assets 2,500**; its Statement of Financial Position balances with net assets of 2,500; after the year-end close 3100 holds the 2,500.

## Candidates

From [#34](https://github.com/therealtimex/pacioli/issues/34). These countries have a chart pack and nothing more. Each needs its own issue, opened when a company or a contributor from that country asks. Confirm the current rules with a local accountant first.

| Country | Chart | Statements | Tax returns and exports |
|---|---|---|---|
| France | `fr` | the bilan and compte de résultat in the Plan Comptable Général formats | the TVA return (CA3); the FEC (Fichier des écritures comptables) export |
| Netherlands | `nl` | the Book 2, Title 9 formats; small-company filing to the Chamber of Commerce (SBR/XBRL) | the BTW return |
| Switzerland | `ch` (has `taxId`) | the minimum structure in the Code of Obligations (art. 959a/959b) | the VAT (MWST) return |
| Mexico | `mx` | SAT electronic accounting: the chart and trial balance as XML, with the SAT's grouping codes | DIOT |
| Canada | `ca` | GIFI codes for the corporate tax return | the GST/HST return |
| Singapore | `sg` (has `taxId`, the UEN) | under way in [#120](https://github.com/therealtimex/pacioli/issues/120) | the GST F5 return and an audit file, in #120 (IRAS's record-keeping guides of 30 Jan 2026 no longer list the IAF) |
| United Arab Emirates | `ae` | | the VAT 201 return; the FTA audit file |
| Hungary | `hu` | the statutory format | VAT returns; the NAV online invoice data |
| Indonesia | `id` | statements under SAK | the VAT return (SPT Masa PPN) |
| Guatemala, Nicaragua | `gt`, `ni` | the statutory statements | VAT (IVA) returns |

**Covered:**
- **Vietnam:** TT133 chart and VAT; the Bảng cân đối số phát sinh and VAT invoice lists; B01a-DNN and B02-DNN (#27).
- **India:** GST reports and returns (#24); Schedule III, Division I (#33).
- **Singapore (#120, under way):** the financial year (1 January by default) and the dd/MM/yyyy date format at setup (SG1); every account of Singapore's chart placed in the cash flow and the changes in equity (SG2); the company's UEN and GST registration number, set by the owner in Settings and printed as "UEN" (SG5); the GST codes at setup, a sale taking only supply codes and a purchase only purchase codes, and SR and TX only with a GST registration number (SG4); an invoice may not charge GST on more than the discounted price (SG4b); the GST F5 return as a preview, for the agent and on its page, Reports → GST F5 return (SG7). The rest is planned in #120.
- **United States:** sales tax by jurisdiction (#30); 1099 totals (#31); nonprofit donor acknowledgments and quid pro quo disclosures (#91, preview: `set_account_contribution`, `set_contribution_value`, `get_donor_contributions`, `get_donor_acknowledgment_check`, `print_donor_letter` and the Donors page, IRS Publication 1771; a gift without an invoice is a journal entry line on a contribution account naming the donor; in-kind letters are a follow-up; see `agent-tools/README.md`). The general statements (#2, #3, #28, #29) cover the presentation.
