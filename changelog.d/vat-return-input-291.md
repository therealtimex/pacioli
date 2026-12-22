### Fixed

- **The VAT return counts purchase VAT on 1332 (fixed assets) and purchase VAT held until a bill is paid** (Vietnam; Refs #291). Both were missing from [24] and [25], and [23] was too high by the same amount. Held VAT, such as on 1388, counts in the month of the bill; paying the bill changes nothing in the return. The return still names bills that hold VAT, in case it is held for another reason. For a bill with a reverse charge, or with VAT on imports paid at customs (33312), [23] is now what the supplier is paid.
