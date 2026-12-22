### Fixed

- **Cancelling a supplier's bill whose discount is in the cost of goods already sold (Vietnam, #221).** When goods were received before the bill, and some were sold after it, the bill could be cancelled while those sales kept a cost that counted its discount. Recording the bill again then took part of the discount off the cost of sales twice, and left the goods in stock too expensive by the same amount. Pacioli now names the later documents to cancel first, in order. A sale that has to stay, as it is invoiced or in a closed period, keeps its cost, and the approver sees which.
