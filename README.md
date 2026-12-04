# Undervisited Radar

[![make.fun bounty](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

Ranks under-visited Roblox games (under 25,000 total visits) by how
likely they are to pass 100,000 visits within the next 30 days.
Entry for the make.fun bounty "Undervisited Radar: Rank the Next
Roblox Breakout".

## How it works

Each snapshot is a JSON file listing games with their total visits,
favorites, average session length, age, and daily visits for the
last 14 days. The program reads every `*.in` snapshot in
`MAKEFUN_INPUT_DIR` (default `/input`) and writes `{"ranked": [...]}`
to the matching `.out` file in `MAKEFUN_OUTPUT_DIR` (default
`/output`) — at most ten game ids, likeliest breakout first.

Three ideas drive the ranking:

- **Per-game probability.** A logistic model scores each eligible
  game from 27 features of its recent trajectory: three 30-day
  projections of total visits under a decaying log trend (slope
  shrunk by fit quality), the current daily rate against the rate
  the 100k target requires, spike/fade shape (one-day spike share, a
  peak that already faded, an oversized launch day), and
  staying-power proxies (favorites share, session length). Weights
  were fitted by gradient descent with L2 regularization on the
  kit's twelve labeled practice snapshots, with two one-parameter
  refinements (a softened raw-slope weight and a raised normal-week
  probability floor) chosen by sweeps that improved practice scores
  without lowering any case.
- **Week classification.** Snapshots arrive as quiet, normal, viral,
  or no-breakout weeks. The flavor shows in platform drift — the
  median log trend of established games (25,000+ visits). Viral
  weeks drift up, quiet weeks drift down, no-breakout weeks drift
  down further (the eligible games' median trend breaks the tie in
  the ambiguous band).
- **Shortlist shape follows the week.** No-breakout weeks answer
  with an empty list (the only scoring answer there). Quiet weeks
  name at most four games (probability floor 0.28, at least two),
  normal weeks at most seven (floor 0.21, at least three), viral
  weeks ten. Games younger than the 14-day window are scored on
  their lived days only (pre-release zeros carry no signal).

Ordering is probability descending with id ascending as tiebreak, so
output is byte-identical across runs.

## Practice results

Scores from the kit's official checker on the 13 public examples
(pass bar 0.4; ex1 requires exactly `["g114"]`): ex1 1.0000,
p01 0.0000, p02 1.0000, p03 0.7654, p04 0.5617, p05 0.6844,
p06 0.6646, p07 0.7137, p08 1.0000, p09 0.9149, p10 1.0000,
p11 1.0000, p12 1.0000 — 12 of 13 pass the 0.4 bar, 11 of 13 clear
0.6, and the three no-breakout weeks (p10–p12) correctly return
empty lists. Per-case runtime measured 210–724 ms including Node
startup (limit 2 s), with identical output bytes on repeated runs.

The one miss, p01, is a quiet week whose two breakouts (a fading
launch that later surged, and a slow climber just under the
eligibility ceiling) sit outside the model's top picks.
One-parameter sweeps found no change that rescues it without
lowering other cases, so it is left as a known blind spot rather
than overfit.

## Run

```
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```

Each `*.in` snapshot in the input directory gets a
`{"ranked": [...]}` answer in the matching `.out` file. No
dependencies, no network; runs on Node 22's built-in TypeScript
support.

## Layout

- `main.ts` — batch entrypoint (file I/O per the kit contract).
- `lib/model.ts` — feature extraction, logistic scorer, week gate,
  shortlist rules.

## License

MIT
