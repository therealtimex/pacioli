### Fixed

- **A return's line counts the same whether its quantity is entered as 1 or −1** (Refs #213). A line added to a return with a positive quantity had its tax worked out the wrong way round, and a discount added to the amount given back instead of taken off. The credit note tool, the till and the pages already entered it as negative, so only code that adds such a line itself was affected.
  - **A draft return saved with a positive quantity can't be posted any more**, whether or not it was approved. It says to delete the draft and make the return again. In a till session, discard the return on the session's page; the session can then be closed.
  - Returns already posted don't change. One posted with a positive quantity may have given back the wrong amount: cancel it and make it again.
