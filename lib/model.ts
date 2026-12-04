// Ranking model: which sub-25,000-visit Roblox games pass 100,000
// visits within 30 days?
//
// Each eligible game gets a probability from a logistic model whose
// inputs describe its recent trajectory (three 30-day projections under
// a decaying log trend, the current daily rate against the rate the
// target needs, spike and fade shape) and its staying power
// (favorites share, session length). The weights below were fitted by
// gradient descent with L2 regularization on the twelve labeled
// practice snapshots shipped with the bounty kit; the shortlist rules
// were picked by leave-one-week-out validation on the same snapshots.
//
// The snapshot's week type is read off platform drift: the median log
// trend of established games (visits >= 25,000), falling back to the
// eligible median in the ambiguous band. No-breakout weeks answer with
// an empty list, quiet weeks with at most four names, normal weeks
// with at most seven, viral weeks with ten. Ordering is probability
// descending with id ascending as the tiebreak, so output bytes are
// stable across runs.

export interface Game {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

const GOAL = 100000;
const ELIGIBLE_BELOW = 25000;
const DAYS_AHEAD = 30;

const between = (x: number, lo: number, hi: number): number =>
  x < lo ? lo : x > hi ? hi : x;

function avg(xs: number[]): number {
  if (xs.length === 0) return 0;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

function mid(xs: number[]): number {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

interface Fit {
  slope: number;
  r2: number;
}

// Least-squares line through log1p daily counts; r2 says how much of
// the wiggle the line explains.
function trendOf(ys: number[]): Fit {
  const n = ys.length;
  if (n < 3) return { slope: 0, r2: 0 };
  const logs = ys.map((y) => Math.log1p(Math.max(0, y)));
  const xMean = (n - 1) / 2;
  const yMean = avg(logs);
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xMean;
    const dy = logs[i] - yMean;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX === 0) return { slope: 0, r2: 0 };
  return { slope: cov / varX, r2: varY === 0 ? 0 : between((cov * cov) / (varX * varY), 0, 1) };
}

// A game younger than the 14-day window has zeros before its release
// day; only the lived part of the series carries signal.
function livedDays(daily: number[]): number[] {
  let start = 0;
  while (start < daily.length && daily[start] === 0) start++;
  const out: number[] = [];
  for (let i = start; i < daily.length; i++) out.push(Math.max(0, daily[i]));
  return out;
}

// Projected total visits 30 days out if the fitted daily growth,
// shrunk toward flat by fit quality and capped, decays geometrically
// back to 1.
function projectedTotal(visits: number, level: number, fit: Fit, decay: number, cap: number, shrink: number): number {
  const effectiveSlope = fit.slope > 0 ? fit.slope * (1 - shrink + shrink * fit.r2) : fit.slope;
  let multiplier = between(Math.exp(effectiveSlope), 0.94, cap);
  let today = Math.max(level, 1);
  let total = visits;
  for (let d = 0; d < DAYS_AHEAD; d++) {
    total += today;
    today *= multiplier;
    multiplier = 1 + (multiplier - 1) * decay;
  }
  return total;
}

function logProjection(visits: number, level: number, fit: Fit, decay: number, cap: number, shrink: number, hi: number): number {
  const ratio = Math.max(projectedTotal(visits, level, fit, decay, cap, shrink) / GOAL, 0.01);
  return between(Math.log(ratio), -2.2, hi);
}

// Feature order matches WEIGHTS. The three projections differ in how
// much they trust the trend (standard / fast / last-week-only). Shape
// features punish one-day spikes on mature series, peaks that already
// faded, and launch days so large they usually mark a one-off push;
// favorites share and session length stand in for staying power.
function featuresOf(g: Game, drift: number): number[] {
  const t = livedDays(g.daily_visits);
  const lived = t.length;
  const visits = Math.max(0, g.visits);
  const tail3 = t.slice(-3);
  const level = mid(tail3);
  const tailMean = avg(tail3);
  const fit = trendOf(t);
  const fitWeek = trendOf(t.slice(-7));

  const neededPerDay = Math.max(1, (GOAL - visits) / DAYS_AHEAD);
  const feasibility = tailMean / neededPerDay;

  let peak = 0;
  let seriesSum = 0;
  for (const v of t) {
    if (v > peak) peak = v;
    seriesSum += v;
  }
  const spikeShare = seriesSum > 0 ? peak / seriesSum : 0;
  const lastVsPeak = peak > 0 ? t[t.length - 1] / peak : 0;
  const earlierLevel = t.length > 3 ? mid(t.slice(0, -3)) : mid(t);
  const jump = tail3.length ? Math.max(...tail3) / Math.max(earlierLevel, 1) : 0;

  let steadySteps = 0;
  for (let i = 1; i < t.length; i++) if (t[i] >= 0.92 * t[i - 1]) steadySteps++;
  const steadyShare = t.length > 1 ? steadySteps / (t.length - 1) : 0.5;

  const week = t.slice(-7);
  const weekMean = avg(week);
  const weekSd = Math.sqrt(avg(week.map((v) => (v - weekMean) * (v - weekMean))));
  const variation = weekMean > 0 ? between(weekSd / weekMean, 0, 1.6) : 1;

  const favScore = between((g.favorites / Math.max(visits, 1) - 0.05) / 0.045, -1.6, 1.6);
  const sessionScore = between((Math.log(Math.max(g.avg_session_min, 0.5)) - Math.log(14)) / 0.55, -1.6, 1.6);
  const age = Math.max(1, g.days_since_release);
  const cleanSlope = between(fit.slope * (0.3 + 0.7 * fit.r2), -0.25, 0.35);
  const isLaunch = lived < 14;
  const firstDay = t.length ? t[0] : 0;

  return [
    logProjection(visits, level, fit, 0.97, 1.26, 0.65, 1.4),
    logProjection(visits, level, fit, 0.995, 1.32, 0.35, 1.6),
    logProjection(visits, level, fitWeek, 0.97, 1.26, 0.65, 1.4),
    cleanSlope,
    fit.slope > 0.08 && fit.r2 > 0.7 ? 1 : 0,
    between(Math.log(Math.max(feasibility, 0.005)), -3, 1.2),
    between(feasibility * (visits / ELIGIBLE_BELOW), 0, 1.5),
    favScore,
    sessionScore,
    cleanSlope * (favScore + sessionScore),
    steadyShare,
    spikeShare,
    lived >= 8 && spikeShare > 0.3 ? 1 : 0,
    lived >= 8 && lastVsPeak < 0.5 ? 1 : 0,
    between(Math.log(Math.max(jump, 0.05)), -1, 3.2),
    lastVsPeak,
    variation,
    between(Math.log(age) / 4, 0, 1.6),
    age > 60 ? 1 : 0,
    age > 100 ? 1 : 0,
    isLaunch ? 1 : 0,
    Math.log1p(level) / 7,
    between(lived >= 3 ? fit.slope : 0, -0.3, 0.4),
    lived <= 5 && firstDay >= 450 && firstDay <= 1700 ? 1 : 0,
    isLaunch && firstDay > 1800 ? 1 : 0,
    between(Math.log(Math.max(visits, 1) / ELIGIBLE_BELOW), -3.5, 0),
    drift,
  ];
}

const BIAS = -2.8101;
const WEIGHTS = [
  0.7308, 0.2768, 0.0479, -0.159, 0.8576, 0.4405, -1.0188, 0.5859, 0.4832,
  0.4008, -0.8734, 1.5784, -1.7735, -1.033, -0.0544, 1.0639, 0.0901,
  -0.1936, -0.7981, -0.5454, -0.5067, 1.2882, -1.4, 0.3226, -2.4254,
  0.1089, 37.9127,
];

function breakoutChance(g: Game, drift: number): number {
  const f = featuresOf(g, drift);
  let z = BIAS;
  for (let i = 0; i < WEIGHTS.length; i++) z += WEIGHTS[i] * f[i];
  return 1 / (1 + Math.exp(-between(z, -30, 30)));
}

function medianSlope(games: Game[]): number {
  return mid(games.map((g) => trendOf(g.daily_visits).slope));
}

type Week = "none" | "quiet" | "normal" | "viral";

function classifyWeek(drift: number, eligibleDrift: number): Week {
  if (drift < -0.02) return "none";
  if (drift < -0.014) return eligibleDrift < -0.01 ? "none" : "quiet";
  if (drift < -0.002) return "quiet";
  if (drift < 0.015) return "normal";
  return "viral";
}

export function rankSnapshot(games: Game[]): string[] {
  const established = games.filter((g) => g.visits >= ELIGIBLE_BELOW);
  const eligible = games.filter((g) => g.visits < ELIGIBLE_BELOW);
  const drift = medianSlope(established.length ? established : games);
  const week = classifyWeek(drift, medianSlope(eligible));
  if (week === "none") return [];

  const ranked = eligible
    .map((g) => ({ id: String(g.id), p: breakoutChance(g, drift) }))
    .sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  if (week === "viral") return ranked.slice(0, 10).map((r) => r.id);
  const threshold = week === "quiet" ? 0.28 : 0.18;
  const maxPicks = week === "quiet" ? 4 : 7;
  const minPicks = week === "quiet" ? 2 : 3;
  const above = ranked.filter((r) => r.p >= threshold).slice(0, maxPicks);
  const chosen = above.length >= minPicks ? above : ranked.slice(0, minPicks);
  return chosen.map((r) => r.id);
}
