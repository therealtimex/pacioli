### Changed

- **An approved cancellation now waits if an answer came after you approved it** (Refs #310). If somebody answered a question about the document, and whoever approved cancelling it wasn't shown the answer, your agent can't cancel until it says that a Human has heard the answer and then said to cancel as approved. Until then the document stays posted. Posting already worked like this. Before, the cancellation went through, and Home stopped counting the answer even if nobody had read it.
