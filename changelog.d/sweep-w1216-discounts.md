### Fixed

- **A line can be discounted 100%, and a credit note's print and posting match its discount** (Refs #167, #173).
  - **A line at 100% was refused:** "Discount Percent (100) cannot be greater than 100." It is now taken. The line posts no tax, and the discount takes back all of its income. 100.01 is still refused.
  - **A credit note after tax whose lines also carry a discount printed the invoice's whole discount.** It now prints the discount it posts, so its net, discount, tax and total add up.
  - **A note that completes a sale after tax can owe back a cent or two of discount,** when an earlier note rounded its tax up and so took a little too much. It credited that discount and left the difference in Round Off: 0.04 in India, from CGST and SGST. It now debits it back, and the sale and its notes net to 0 on every account. Notes posted before keep what they posted; their VND figures (Vietnam, books in another currency) follow what each note posted.
