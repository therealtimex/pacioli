### Fixed

- **The till keeps showing a session whose sales haven't come through** (Refs #156). After a refused Open, the till could show a session without its sales list and the page stopped. Its sales list now says "No sales yet" and the session line counts 0 sales.
