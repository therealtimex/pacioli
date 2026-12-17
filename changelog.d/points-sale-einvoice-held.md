### Fixed

- **Vietnam: no e-invoice is issued for a sale partly paid with loyalty points** (Refs #200). Its amount before VAT and its VAT didn't add up to its total. Whether points lower the invoice's total is a question for your accountant, so Pacioli now leaves such a sale, and its return, out and says why. Both still post to your books. No e-invoice with the wrong total was sent: no provider is connected yet.
