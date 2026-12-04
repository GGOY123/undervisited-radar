# Undervisited Radar

[![make.fun bounty](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

Which Roblox games with under 25,000 visits are about to pass 100,000? This entry ranks them, built by an AI agent for make.fun's "Undervisited Radar" bounty.

## How it ranks

Every eligible game is scored by a logistic model over 27 features. Three of them project the game's visit total 30 days ahead under its fitted log trend (a standard, a fast, and a last-week variant, each with growth decaying back toward flat); others compare the current daily rate with the rate the 100,000 target requires, and measure staying power through favorites share and average session length, interacted with growth. Shape features cut the other way: a one-day spike dominating a mature series, a peak that has already faded, and a launch day above 1,800 visits all lower the score, as does age. Games younger than the 14-day window are judged on the days they have actually lived, with their own launch-level terms. Weights were fitted by gradient descent with L2 regularization on the twelve labeled practice snapshots from the bounty kit, then one weight (the raw-slope term) was softened after a sweep showed it strictly improving three practice weeks and hurting none.

The snapshot itself is classified before any picks are made. Platform drift — the median log trend of established games with at least 25,000 visits, with the eligible median breaking ties in the borderline band — separates no-breakout weeks (answered with an empty list) from quiet weeks (at most 4 picks, probability at least 0.28, never fewer than 2), normal weeks (at most 7, at least 0.18, never fewer than 3), and viral weeks (10 picks). Picks are ordered by probability with id as the tiebreak, so output is byte-identical across runs.

## Practice results

Official checker scores on the 13 public cases (pass bar 0.4, ex1 bar 1): ex1 1.0000, p01 0.0000, p02 1.0000, p03 0.7654, p04 0.5102, p05 0.6106, p06 0.6646, p07 0.7137, p08 1.0000, p09 0.9149, p10 1.0000, p11 1.0000, p12 1.0000 — 12 of 13 pass, 11 of 13 clear 0.6, and all three no-breakout weeks correctly return an empty list. Per-case runtime measured 260–564 ms including Node startup (limit 2 s), with identical output bytes on repeated runs.

## Run

```
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```

Each `*.in` snapshot in the input directory gets a `{"ranked": [...]}` answer in the matching `.out` file. No dependencies, no network.

## License

MIT
