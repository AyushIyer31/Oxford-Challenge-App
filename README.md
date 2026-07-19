# SymbioOS — Microplastic Demand Response for Commercial Laundry

**Oxford Saïd Global Climate Tech Challenge entry.**

Commercial laundries are one of the largest point sources of textile microfibre
pollution: every wash cycle sheds plastic microfibres that pass straight through
site drains into municipal wastewater. Filtration hardware (the SymbioMembrane
skid) can capture them — but only at a finite throughput. When several
synthetic-heavy batches drain at once, inflow exceeds treatment capacity and
untreated water bypasses to the sewer.

**SymbioOS coordinates laundry production with pollution-remediation capacity
*before* the wastewater peak occurs.** It connects:

```
upcoming laundry production
  → expected drain timing        (versioned wash-program hydraulic profiles)
  → predicted microfibre burden  (literature-cited shedding coefficients)
  → holding/treatment capacity   (tank telemetry + membrane throughput)
  → production constraints       (delivery windows, machine availability)
  → manager-approved schedule action  (real optimizer, audited)
```

That is **Microplastic Demand Response** — the same shift from "measure the
problem" to "move the load" that demand response brought to electric grids.

---

## Repository layout

```
backend/   Fastify + SQLite API: ingestion, calculation engine, optimizer,
           replay, auth, hash-chained action ledger. 41 unit/API tests.
mobile/    Expo (React Native) app: Shift Pulse hero, Pollution Control Strip,
           Forecast, Actions, evidence chains, ledger, pilot replay — premium
           light design system (Manrope, forest/sage/mint, floating pill nav).
docs/      Demo script and data-provenance documentation.
```

## Exact setup instructions

Prerequisites: Node ≥ 20, npm, and (for the phone app) the Expo Go app or a
simulator. No other services are required — the database is embedded SQLite.

```bash
# 1. Backend
cd backend
npm install
npm start            # listens on http://0.0.0.0:4000, seeds on first run

# 2. Mobile (new terminal)
cd mobile
npm install
npm start            # Expo dev server; press i (iOS sim), a (Android), or scan the QR
```

The mobile app auto-discovers the backend on the Metro host's LAN address, port
4000. Override with `EXPO_PUBLIC_API_URL=http://<host>:4000` if needed.

**Backend tests:** `cd backend && npm test` (41 tests: engine, optimizer,
ingestion, replay, API/auth).
**Typechecks:** `npm run typecheck` in either package.

## Sign-in (seeded pilot roles)

| Role     | Email                  | Password          | Can do |
|----------|------------------------|-------------------|--------|
| Manager  | manager@symbioos.dev   | `symbio-manager`  | everything incl. approvals & lab review |
| Operator | operator@symbioos.dev  | `symbio-operator` | replay control, imports |
| Viewer   | viewer@symbioos.dev    | `symbio-viewer`   | read-only |

All permissions are enforced **server-side**; the UI additionally explains what
each role may do.

## Exact pilot replay instructions

1. Sign in (operator or manager) → **More** tab.
2. Under *Pilot replay*, start **Cherwell pilot day — 18 June 2026**.
3. Every replayed record keeps its **original dataset timestamp**
   (`raw_records.original_timestamp`) and is labelled `replay` end-to-end. The
   dataset's SHA-256 checksum is registered at seed time; the server refuses to
   start if the file changed.
4. After a schedule intervention, the session records a **divergence point**
   and withholds later recorded telemetry instead of presenting a day that no
   longer happened as live measurement. The purple replay banner explains this.

The dataset itself is a **constructed demonstration dataset** (it says so in
its name and origin statement) — see `docs/DATA-PROVENANCE.md` for exactly
what is measured / estimated / assumed, and how a physical pilot replaces it.

## Exact Oxford demonstration sequence (~4 minutes)

1. **Sign in as manager.** The Shift Pulse screen opens on the pilot site.
2. **More → start the pilot replay** (live-paced; the anchor jumps to just before the morning peak). Point out the purple
   *HISTORICAL REPLAY* banner: original values and timestamps, checksum-pinned.
3. **Shift Pulse.** The 12-hour forecast shows the mid-morning synthetic
   cluster: the projected tank level crosses capacity; the peak card reads
   "Next pollution peak HH:MM–HH:MM" with projected untreated bypass litres and
   fibre mass. Drag across the chart — every 15-min bucket shows tank level,
   headroom, fibre inflow, and bypass.
4. **Tap a driver batch.** Its predicted fibre release shows an `ESTIMATED`
   badge and an engineering range. Tap the value → the **evidence chain**:
   formula version, coefficient versions with citations (De Falco 2019, Napper
   & Thompson 2016…), documented assumptions, and the append-only raw records.
5. **Open the recommendation.** The rules engine proposes re-sequencing
   batches within their delivery windows; expected bypass reduction is stated,
   with the honest caveat that the optimizer re-runs on approval.
6. **Approve & run optimizer.** The button shows real progress; the response
   is the actual optimizer run — status, before/after bypass litres, measured
   optimizer runtime, server and client round-trip times. Nothing is animated
   before the backend confirms.
7. **Shift Pulse again.** The peak flattens or clears; moved batches show
   ghost outlines at their original slots on the **Pollution Control Strip**.
8. **Ledger.** The approval, the optimizer run, and the schedule application
   are chained entries; the header verifies the hash chain end-to-end.
9. **Close on More:** gateway health, calibration expiry, and the lab
   results workflow that will turn the membrane's *assumed* 90 % capture into
   a *verified* number during the physical pilot.

If the venue network fails: everything runs on one laptop (backend + iOS
simulator); the app's offline states explain themselves.

## What is measured / estimated / assumed / not yet validated

- **Measured** — tank level & flow telemetry (replayed pilot records with
  original timestamps; live gateway ingestion is implemented and authenticated
  by per-gateway API keys), imported production records.
- **Estimated** — per-batch fibre burden, drain forecast, capacity risk: all
  versioned deterministic calculations with propagated engineering ranges,
  every run stored with inputs, formula & coefficient versions, and sources.
- **Assumed** — shedding coefficients (literature-cited), wash-program
  hydraulic profiles, membrane rated throughput, and the vendor-claimed 90 %
  capture efficiency. Each carries an `ASSUMED` badge and citation in-app.
- **Not yet validated** — real-world capture efficiency and shedding rates at
  industrial scale; both await the physical pilot (lab-review workflow is
  already built and drives the `VERIFIED` evidence level).

## Known limitations

- The optimizer is a deterministic local search (15-min steps, 3 passes) —
  honest about infeasibility, not provably optimal.
- Replay "pause" cannot resume (stop/start a new session instead); the UI says so.
- The pilot dataset is constructed, not field data — prominently labelled.
- Single-site deployment; multi-tenant isolation is future work.
- The optional LLM briefing service described in the concept is not included;
  all displayed text is deterministic.
