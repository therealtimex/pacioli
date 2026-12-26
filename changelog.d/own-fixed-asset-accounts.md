### Fixed

- **Vietnam: "New purchase invoice" now offers the fixed asset accounts your company added itself,** such as 2118 for vans (Refs #381). Until now only your agent could use them on a bill's line. `get_company_context` lists all of these accounts for agents, in the new field `fixedAssetAccounts`.
