# Oxford demonstration script (~4 minutes)

One coherent operational story: **see the peak coming, understand why, approve
a real fix, watch the risk clear, audit the decision.**

## Before the session

```bash
cd backend && rm -f data/symbioos.db* && npm start     # terminal 1
cd mobile && npm start                                  # terminal 2 → press i
```

Sign in as **manager@symbioos.dev / symbio-manager**.

Everything runs on one laptop; no venue network is needed.

## Minute-by-minute

**0:00 — The problem, in one screen.**
Shift Pulse opens. Say: *"Commercial laundries shed plastic microfibres with
every wash. Our membrane captures them — but only at 20 litres a minute. When
synthetic-heavy batches drain together, the holding tank overflows and
untreated water bypasses to the sewer. SymbioOS forecasts that peak and moves
production before it happens — Microplastic Demand Response."*

**0:30 — Start the pilot replay.**
System tab → *Start replay*. Point at the purple banner: a documented pilot
dataset streaming through the same ingestion pipeline as live telemetry —
original values and timestamps preserved, checksum-pinned, and clearly
labelled a constructed demonstration dataset until the physical pilot.

**1:00 — Read the peak.**
Back on Shift Pulse: the tank-level curve crosses the red capacity line; the
hero card names the peak window and the projected untreated bypass (≈700 L
carrying grams of microfibre). Drag across the chart — every 15-minute bucket
shows tank level, headroom, fibre inflow with coefficient bounds, and bypass.

**1:30 — Show the evidence.**
Tap a driver batch → its predicted fibre release wears an `ESTIMATED` badge
with an engineering range. Tap the value → the evidence chain: formula v1,
literature-cited coefficient versions (De Falco 2019, Napper & Thompson 2016),
documented assumptions, and the append-only raw record with its original
dataset timestamp. *"Every number in this product can do this."*

**2:00 — The decision.**
Open the recommendation. Real constraints: two hospital thermal-disinfect
loads are pinned to 30-minute delivery windows — the optimizer works around
them. Note the honest caveat: the optimizer re-runs on approval; the sketch
may change or prove infeasible.

**2:30 — Approve.**
Tap *Approve & run optimizer*. The backend runs the real scheduler and the
result screen shows only what the server returned: status `OPTIMAL`, bypass
≈700 L → 0 L, the applied moves, and the measured runtimes (optimizer ~30 ms,
round trip). Nothing was animated before the backend confirmed.

**3:00 — The risk is gone, honestly.**
Shift Pulse: peak cleared. Control Strip: moved batches show ghost outlines at
their original slots; the risk ribbon under the lanes is green. The replay
banner now discloses divergence: recorded telemetry after the intervention
describes a day that no longer happened, so SymbioOS withholds it rather than
fake it.

**3:30 — Close on the audit trail.**
Ledger tab: `replay.started` → `recommendation.approved` → `schedule.applied`,
hash-chained and verified in the header. System tab: gateway calibrations and
the lab-review workflow that will turn the membrane's *assumed* 90 % capture
efficiency into a *verified* number during the pilot.

**Closing line:**
*"Monitoring tells you what you polluted. SymbioOS is control: it coordinates
production with remediation capacity before the peak — and every claim it
makes carries its evidence."*

## Failure modes rehearsed

- **Backend killed mid-demo** → the app shows "Backend unreachable", explains
  that data may be stale and that nothing is invented; restart `npm start`.
- **Approve raced by schedule drift** → a 422 `optimizer_infeasible` renders
  the honest infeasible card with the constraint reasons; no change applied.
- **No replay started** → every screen shows a meaningful empty state telling
  you exactly what is missing and where to get it.
