### Fixed

- **A purchase can be paid when the supplier is also your customer** (Refs #271). The invoice now decides which way the money goes: a purchase is paid out, a sale comes in, and a refund goes the other way. Before, the payment of such a purchase was refused.
  - **Payments with no invoice:** the accounts decide. A refund you pay to a customer now reads as paid out, and one a supplier pays you as received. Before, each was named the wrong way round, though it posted correctly.
  - **From a bank line:** when the other side is both a customer and a supplier, Pacioli asks which one the money is for. It no longer picks for you.
  - **Payments already posted** keep the name they were signed with, so an older one can still read the wrong way round on its paper, in the statement's words and in the figures on how invoices get paid. What it posted is right. If a payment waiting to be posted was named the wrong way round, ask for its approval again.
