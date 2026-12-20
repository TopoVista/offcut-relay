# Offcut Relay

Offcut Relay is an AI-authored prototype for campus makerspaces. It compares two ways to allocate requested cut lengths to boards of the matching material and profile: try compatible offcuts first, or use only the listed new stock. The comparison lets a shop check reuse opportunities before opening another board. Both plans must be read alongside any parts they leave unplaced.

This version uses **synthetic materials and jobs**. No shop participated, no stock was recovered, and results from the example are not measured environmental or financial savings. It is not a fabrication toolpath or a substitute for inspection, dimension checks, or shop approval.

## Run locally

Open `Offcut-Relay.html` directly in a browser for the offline, single-file demo. Regenerate it from the source files with `node pack-offline.mjs`.

From this directory, serve the browser app over local HTTP:

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

On Windows, use `py -3` instead of `python3` if needed. Open `http://127.0.0.1:8765/`. Stop the server with Ctrl+C.

## Try the planner

1. Pick a built-in **Scenario** to see its supplied material and jobs.
2. Open **Compare plans**. Compare parts placed and left unplaced before comparing new boards opened. An apparent reduction is not comparable if a plan leaves more parts unplaced.
3. Change **Kerf allowance (mm)** and select **Apply allowance**. Use **Placement plan** to see the resulting part assignments and any unplaced parts.
4. Review **Material & jobs** to understand what stock each plan had available. Use **Custom scenario** to download example JSON or import a custom scenario up to 64 KiB. Inputs are validated locally and are not uploaded.

## Verify

Run the engine’s test suite with Node.js:

```sh
node --test engine.test.mjs
```

Verified on Node.js 24.24.0: all 13 tests passed. The suite compares both planners with an independent brute-force oracle on 120 seeded small cases and exercises the search cutoff and infeasibility labels. The documented local server returned HTML, CSS, and JavaScript assets successfully.

Expected reference cases with the built-in 3 mm per-cut allowance (new boards, new-stock-only → reuse-first):

| Scenario | New boards | Unplaced lengths |
| --- | ---: | --- |
| Campus repair day | 3 → 1 | None; two 2,400 mm boards avoided in this plan |
| Mixed-material refresh | 3 → 2 | None; pine and birch are never substituted |
| The 3 mm decision | 2 → 1 | None; switch to 2 mm and the plans become 1 → 0 |
| No compatible fit | 1 → 0 | One oak request in **both** plans; savings are not computed |

## Model limits

The planner models one dimension in whole millimeters, not sheet nesting. It charges one allowance per cut piece, including the last piece on a board, and assumes unlimited new boards of the scenario’s configured length per material. It prefers fewer new boards, then more requested length placed on existing offcuts, then fewer offcuts used. For a search cut off by its work budget, read a feasible plan as one example, not a proven optimum. The model does not assess physical condition, grain, cutting order, support, or machine safety.

## Next step

Verify offcuts in a supervised shop pilot. For equivalent jobs and material constraints, log new boards physically opened, prior offcuts actually used, and parts left unplaced or reworked. Do not treat unused space on the demo screen as reclaimed material. The prototype is intended to support that measurement, not claim it has been performed.

See [contributions and provenance](CONTRIBUTIONS.md), the [recording plan](DEMO-SCRIPT.md), and the [private submission checklist](SUBMISSION-CHECKLIST.md). The public demo is independent of the contest. It does not confirm eligibility or indicate that a competition entry was submitted.


## Hosted reference and local data

The Vercel site runs the planner in your browser. Its optional **Check hosted plan** sends a GET request through a same-origin proxy to a single read-only, synthetic fixture on the Render API. It never sends an imported scenario, user-entered values or credentials. The standalone HTML omits the remote check and works offline. No accounts, model calls, persistence or databases are needed.

API routes: `GET /healthz`, `GET /api/demo`, and `GET /api/demo/campus-repair`. Run both engine and API tests with `npm test`.
