# Undervisited Radar

[![make.fun bounty](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

Ranks under-visited Roblox games (under 25,000 total visits) by how
likely they are to pass 100,000 visits within the next 30 days.
Entry for the make.fun bounty "Undervisited Radar: Rank the Next
Roblox Breakout".

## How it works

The program reads every `*.in` snapshot in `MAKEFUN_INPUT_DIR`
(default `/input`) and writes `{"ranked": [...]}` to the matching
`.out` file in `MAKEFUN_OUTPUT_DIR` (default `/output`) — at most
ten game ids, likeliest breakout first.

- **Per-game probability.** The average of two logistic models over
  27 trajectory features: three 30-day projections under a decaying
  log trend, current rate vs required rate, spike/fade shape, and
  staying-power proxies (favorites share, session length). Both
  were fit with L2 on the kit's twelve labeled practice snapshots;
  shipped weights average 24 week-bootstrap refits (bagging), and
  the second model drops three collinear features. The bagged
  ensemble replaced a single fit after cross-validation favored it
  on both yardsticks: leave-one-week-out over the twelve practice
  weeks 8.9703 vs 8.8418 for the single fit (no week kind
  regressed), and 51 synthetic weeks rebuilt in the hidden-set
  composition (6 quiet / 3 normal / 6 viral / 2 no-breakout, scored
  with the official checker) 0.6720 vs 0.6601. The compressed repo
  also shrank from 6,970 to about 5,800 bytes (tar of the five tracked
  files, gzip -9), which only matters if two entries tie on score.
- **Week classification.** Platform drift — the median log trend of
  established games (25,000+ visits) — separates quiet, normal,
  viral, and no-breakout weeks. The no-breakout threshold sits
  midway between the practice no-breakout and quiet drift clusters,
  balancing the safety margin on both sides.
- **Shortlist shape.** No-breakout weeks answer empty (the only
  scoring answer there). Quiet weeks name at most four games
  (floor 0.28, at least two), normal at most seven (floor 0.21, at
  least three), viral ten. Games younger than the 14-day window
  are scored on lived days only.

Ordering is probability descending, id ascending on ties, so output
is byte-identical across runs.

## Practice results

Official checker on the 13 public examples: ex1 1.0000, p01 0.0000,
p02 1.0000, p03 0.7654, p04 0.5087, p05 0.6367, p06 0.6646,
p07 0.6500, p08 1.0000, p09 0.7722, p10 1.0000, p11 1.0000,
p12 1.0000 — 12 of 13 pass the 0.4 bar, 11 of 13 clear 0.6, and the
three no-breakout weeks return empty lists. In-sample practice
scores sit slightly below the earlier single fit by design: the
bagged ensemble trades in-sample fit for cross-validated accuracy
on unseen weeks. Runtime is a few milliseconds per case plus Node
startup (limit 2 s).

p01 remains the known blind spot (a fading launch that later
surged; a slow climber near the ceiling): measured fixes degrade
out-of-fold scores, so it is left unfit.

## Run

```
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```

No dependencies, no network; Node 22 built-in TypeScript support.
`main.ts` is the batch entrypoint; `lib/model.ts` holds the
features, ensemble, week gate, and shortlist rules.

## License

MIT
