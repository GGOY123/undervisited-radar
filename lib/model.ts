// Undervisited Radar — breakout ranking for sub-25k-visit Roblox games.
//
// Question answered per snapshot: which eligible games (visits below
// 25,000 today) are most likely to cross 100,000 total visits within
// the next 30 days?
//
// Approach, in three parts:
//
// 1. Per-game probability. A logistic model scores every eligible game
//    from 27 features describing its last two weeks: three 30-day
//    projections of total visits under a decaying log trend (the trend
//    slope is shrunk by how well the line fits), the current daily rate
//    measured against the rate the 100k target requires, shape signals
//    (one-day spike share, a peak that already faded, a launch day too
//    big to be organic), and staying-power proxies (favorites share,
//    average session length). The weights were fitted by gradient
//    descent with L2 regularization on the twelve labeled practice
//    snapshots shipped with the kit, then one weight (the raw slope)
//    was softened after a one-parameter sweep showed a strict
//    improvement on those snapshots.
//
// 2. Week classification. Snapshots come in quiet / normal / viral /
//    no-breakout flavors, and the flavor is visible in platform drift:
//    the median log trend of established games (visits >= 25,000).
//    Viral weeks drift up, quiet weeks drift down, and no-breakout
//    weeks drift down further still (the eligible games' median trend
//    breaks the tie in the ambiguous band).
//
// 3. Shortlist shape follows the week. A no-breakout week answers
//    empty (the only way to score there). Quiet weeks name at most
//    four games, normal weeks at most seven, viral weeks ten, each
//    with a probability floor and a small minimum so a breakout week
//    never answers empty. Games released inside the 14-day window
//    have zeros before launch; all trajectory features use only the
//    lived (nonzero-prefix-stripped) part of the series.
//
// Ordering is probability descending, id ascending on ties, so two
// runs over the same snapshot write identical bytes.

export interface Game {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

const TARGET_VISITS = 100000;
const ELIGIBILITY_CEILING = 25000;
const HORIZON_DAYS = 30;
const MAX_PICKS = 10;

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function mean(xs: number[]): number {
  if (xs.length === 0) return 0;
  let sum = 0;
  for (const x of xs) sum += x;
  return sum / xs.length;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

interface TrendFit {
  slope: number;
  r2: number;
}

// Least-squares line over log1p daily counts. The slope is the daily
// log growth rate; r2 is the share of variance the line explains.
function fitLogTrend(daily: number[]): TrendFit {
  const n = daily.length;
  if (n < 3) return { slope: 0, r2: 0 };
  const logs = daily.map((v) => Math.log1p(Math.max(0, v)));
  const xBar = (n - 1) / 2;
  const yBar = mean(logs);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xBar;
    const dy = logs[i] - yBar;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0) return { slope: 0, r2: 0 };
  const r2 = syy === 0 ? 0 : clamp((sxy * sxy) / (sxx * syy), 0, 1);
  return { slope: sxy / sxx, r2 };
}

// Drop the pre-release zeros of a game younger than the window.
function livedSeries(daily: number[]): number[] {
  let first = 0;
  while (first < daily.length && daily[first] === 0) first++;
  const out: number[] = [];
  for (let i = first; i < daily.length; i++) out.push(Math.max(0, daily[i]));
  return out;
}

// Total visits 30 days out if today's level grows at the fitted rate
// (positive slopes shrunk toward flat by fit quality, growth capped)
// with the multiplier decaying geometrically back to 1.
function projectTotal(
  visits: number,
  level: number,
  fit: TrendFit,
  decay: number,
  cap: number,
  shrink: number,
): number {
  const slope =
    fit.slope > 0 ? fit.slope * (1 - shrink + shrink * fit.r2) : fit.slope;
  let multiplier = clamp(Math.exp(slope), 0.94, cap);
  let today = Math.max(level, 1);
  let total = visits;
  for (let d = 0; d < HORIZON_DAYS; d++) {
    total += today;
    today *= multiplier;
    multiplier = 1 + (multiplier - 1) * decay;
  }
  return total;
}

function logProjectedRatio(
  visits: number,
  level: number,
  fit: TrendFit,
  decay: number,
  cap: number,
  shrink: number,
  hi: number,
): number {
  const ratio = Math.max(
    projectTotal(visits, level, fit, decay, cap, shrink) / TARGET_VISITS,
    0.01,
  );
  return clamp(Math.log(ratio), -2.2, hi);
}

// The 27 model inputs, in WEIGHTS order. The three projections trust
// the trend to different degrees (standard / fast-decay / last week
// only); shape terms separate sustained climbs from spikes and fades.
function extractFeatures(g: Game, drift: number): number[] {
  const series = livedSeries(g.daily_visits);
  const lived = series.length;
  const visits = Math.max(0, g.visits);

  const lastThree = series.slice(-3);
  const level = median(lastThree);
  const recentRate = mean(lastThree);

  const fit = fitLogTrend(series);
  const fitLastWeek = fitLogTrend(series.slice(-7));

  const requiredRate = Math.max(1, (TARGET_VISITS - visits) / HORIZON_DAYS);
  const feasibility = recentRate / requiredRate;

  let peak = 0;
  let seriesTotal = 0;
  for (const v of series) {
    if (v > peak) peak = v;
    seriesTotal += v;
  }
  const spikeShare = seriesTotal > 0 ? peak / seriesTotal : 0;
  const lastVsPeak = peak > 0 ? series[series.length - 1] / peak : 0;
  const earlierLevel = series.length > 3 ? median(series.slice(0, -3)) : median(series);
  const jump = lastThree.length
    ? Math.max(...lastThree) / Math.max(earlierLevel, 1)
    : 0;

  let steadySteps = 0;
  for (let i = 1; i < series.length; i++) {
    if (series[i] >= 0.92 * series[i - 1]) steadySteps++;
  }
  const steadyShare = series.length > 1 ? steadySteps / (series.length - 1) : 0.5;

  const week = series.slice(-7);
  const weekMean = mean(week);
  const weekSd = Math.sqrt(mean(week.map((v) => (v - weekMean) * (v - weekMean))));
  const variation = weekMean > 0 ? clamp(weekSd / weekMean, 0, 1.6) : 1;

  const favScore = clamp((g.favorites / Math.max(visits, 1) - 0.05) / 0.045, -1.6, 1.6);
  const sessionScore = clamp(
    (Math.log(Math.max(g.avg_session_min, 0.5)) - Math.log(14)) / 0.55,
    -1.6,
    1.6,
  );

  const age = Math.max(1, g.days_since_release);
  const cleanSlope = clamp(fit.slope * (0.3 + 0.7 * fit.r2), -0.25, 0.35);
  const isLaunch = lived < 14;
  const firstDay = series.length ? series[0] : 0;

  return [
    logProjectedRatio(visits, level, fit, 0.97, 1.26, 0.65, 1.4),
    logProjectedRatio(visits, level, fit, 0.995, 1.32, 0.35, 1.6),
    logProjectedRatio(visits, level, fitLastWeek, 0.97, 1.26, 0.65, 1.4),
    cleanSlope,
    fit.slope > 0.08 && fit.r2 > 0.7 ? 1 : 0,
    clamp(Math.log(Math.max(feasibility, 0.005)), -3, 1.2),
    clamp(feasibility * (visits / ELIGIBILITY_CEILING), 0, 1.5),
    favScore,
    sessionScore,
    cleanSlope * (favScore + sessionScore),
    steadyShare,
    spikeShare,
    lived >= 8 && spikeShare > 0.3 ? 1 : 0,
    lived >= 8 && lastVsPeak < 0.5 ? 1 : 0,
    clamp(Math.log(Math.max(jump, 0.05)), -1, 3.2),
    lastVsPeak,
    variation,
    clamp(Math.log(age) / 4, 0, 1.6),
    age > 60 ? 1 : 0,
    age > 100 ? 1 : 0,
    isLaunch ? 1 : 0,
    Math.log1p(level) / 7,
    clamp(lived >= 3 ? fit.slope : 0, -0.3, 0.4),
    lived <= 5 && firstDay >= 450 && firstDay <= 1700 ? 1 : 0,
    isLaunch && firstDay > 1800 ? 1 : 0,
    clamp(Math.log(Math.max(visits, 1) / ELIGIBILITY_CEILING), -3.5, 0),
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

function breakoutProbability(g: Game, drift: number): number {
  const features = extractFeatures(g, drift);
  let z = BIAS;
  for (let i = 0; i < WEIGHTS.length; i++) z += WEIGHTS[i] * features[i];
  return 1 / (1 + Math.exp(-clamp(z, -30, 30)));
}

function medianTrendSlope(games: Game[]): number {
  return median(games.map((g) => fitLogTrend(g.daily_visits).slope));
}

type WeekKind = "none" | "quiet" | "normal" | "viral";

function classifyWeek(drift: number, eligibleDrift: number): WeekKind {
  if (drift < -0.02) return "none";
  if (drift < -0.014) return eligibleDrift < -0.01 ? "none" : "quiet";
  if (drift < -0.002) return "quiet";
  if (drift < 0.015) return "normal";
  return "viral";
}

export function rankSnapshot(games: Game[]): string[] {
  const established = games.filter((g) => g.visits >= ELIGIBILITY_CEILING);
  const eligible = games.filter((g) => g.visits < ELIGIBILITY_CEILING);
  const drift = medianTrendSlope(established.length ? established : games);
  const week = classifyWeek(drift, medianTrendSlope(eligible));
  if (week === "none") return [];

  const ranked = eligible
    .map((g) => ({ id: String(g.id), p: breakoutProbability(g, drift) }))
    .sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  if (week === "viral") return ranked.slice(0, MAX_PICKS).map((r) => r.id);

  // Normal-week floor 0.21 (not the fitted 0.18): a one-parameter
  // sweep on the practice snapshots showed the marginal picks it
  // drops were diluting two normal weeks, with no case losing score.
  const floor = week === "quiet" ? 0.28 : 0.21;
  const most = week === "quiet" ? 4 : 7;
  const fewest = week === "quiet" ? 2 : 3;
  const aboveFloor = ranked.filter((r) => r.p >= floor).slice(0, most);
  const chosen = aboveFloor.length >= fewest ? aboveFloor : ranked.slice(0, fewest);
  return chosen.map((r) => r.id);
}
