### Fixed

- **A request opens again when its goods have gone elsewhere** (Refs #215). Where goods waiting to go out, or back to a supplier, were sold meanwhile, the approval, its batch and the document gave an error, and so did rejecting the approval, though the rejection was saved. They open now and say why it can't be posted and what to do, and it opens as normal once it can post again. Approving and posting it are refused as before. Approving now asks the same check as the request and posting, so it is also refused where posting would be: where, under FIFO, a later sale took the goods an earlier-dated shipment or transfer needs, and where posting would leave the goods worth less than nothing (issue 208).
  - **An approved batch says what posts before it stops.**
  - **A draft in an approved batch can be discarded** once posting it was refused, as the rule always said. That failed with the same error.
