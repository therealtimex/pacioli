### Changed

- **At average cost, a new return to a supplier posts differently when the goods stand in your books at another price than the supplier credits** (Refs #404, every country). The difference now goes to the cost of the goods that are gone. Until now it stayed in the stock's value, even with no goods left, or Pacioli refused the return.
  - Example: 10 units come in at 120,000 and 10 at 100,000, and you sell 15 at the average cost of 110,000 each. The last 5 go back to the delivery at 100,000: the supplier credits 500,000 before VAT, the stock goes down by 550,000 to 0, and the cost of goods sold goes up by 50,000. If they go back to the delivery at 120,000, the return now posts too, and the cost of goods sold goes down by 50,000.
  - With goods left, Pacioli moves only what would make them cheaper than the cheapest, or dearer than the dearest, price you bought them at.
  - The approval says what the supplier credits, what the books have, the difference and its account.
  - Beside a return to a supplier, approvals now show what the supplier credits. Until now they showed all that the return posts, which could be more. That changes the amount shown for some returns you have already approved; what they posted stays the same.
  - If the goods were only used, not sold, the difference goes to the account they were used on. If you used them for an asset, have more of them in another warehouse, date the return before the same goods moved again, or name a delivery whose goods had all left, the return can be refused, and Pacioli tells you what to do first. With more of them in another warehouse it can also post and leave the difference in the stock's value.
  - If the supplier credited goods with a debit note first, they then went back, and a new bill comes for the rest, that bill no longer leaves a part of its VAT or discount on goods received, not yet invoiced. After a return posted before this version it still can. So it can with two receipts of the same goods, when goods from the other receipt were still in stock as these went back.
  - Up to v0.4.67, a return that named a delivery whose goods had all left could post. Now it is refused where it would leave a wrong price: name the delivery that the goods came with.
  - An approval given before this version for such a return no longer covers what posts: Pacioli refuses it, and your agent asks again.
  - Returns you have already posted stay as they are. First in, first out doesn't change.
  - Once such a return is posted, an older version of Pacioli can't open the company file.
