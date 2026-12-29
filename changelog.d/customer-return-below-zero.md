### Fixed

- **At average cost, a customer's return moves the stock account the right way also after dear goods went back to the supplier** (Refs #451). When goods that go back to the supplier bring the cost of an earlier sale below zero, a customer's return of that sale raised the stock account where it should lower it, and the cost of goods sold was too low by as much, for good. What was posted before stays as it is.
