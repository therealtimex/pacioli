### Fixed

- **Vietnam: "New purchase invoice" now offers all the fixed asset accounts your company added itself** (Refs #381). It left out an account whose name doesn't start with its number, such as 2118 "Xe tải nhẹ"; your agent could use it all the same. For agents, `get_company_context` lists these accounts in the new field `fixedAssetAccounts`.
