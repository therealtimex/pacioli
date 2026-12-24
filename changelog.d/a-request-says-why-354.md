### Fixed

- **A request says beforehand that it can't go through, and why** (Refs #354). What is refused doesn't change; the page and posting's refusal now name the real reason:
  - **An entry in another currency that can't post now,** for example because another entry took the money since: its page and its batch's page say so and give the reason in the page's language, instead of "It will post at …". Approve isn't offered until it is put right.
  - **A line without a rate whose account's rate has moved since the request:** the page and posting's refusal name the rate. Until now they said that the draft was edited or a tax template changed.
  - **Vietnam, a request from before v0.4.49 for a bill or a sale with a VAT invoice's series and number:** the page and posting's refusal say that an approval now covers these too, and that nobody edited the document. If the number may also have been entered after the request, they say that it is one of the two. A batch no longer names an earlier document that isn't posted as the likely cause.
  - **An approved batch** that no longer covers one of its documents for one of these reasons says so on its page. It still read "Approved" with nothing beside it.
