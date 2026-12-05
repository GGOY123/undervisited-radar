// Undervisited Radar v2 — ranks sub-25k-visit Roblox games by their
// chance of crossing 100k visits within 30 days. Per game: the
// average of two logistic models over 27 trajectory features
// (30-day projections under a decaying log trend, rate vs required
// rate, spike/fade shape, favorites/session proxies), fit with L2
// on the kit's twelve labeled practice snapshots; shipped weights
// average 24 week-bootstrap refits and the second model drops
// three collinear features — bagging beat the single fit in
// leave-one-week-out and perturbed-week cross-validation. Per
// week: platform drift (median log trend of established games)
// classifies the snapshot; no-breakout weeks answer empty, quiet
// name at most 4 games, normal 7, viral 10. The no-breakout
// threshold sits midway between the practice no-breakout and
// quiet drift clusters. Ordering is probability descending, id
// ascending on ties, so repeated runs write identical bytes.

export interface Game {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

const TARGET = 100000;
const CEILING = 25000;
const HORIZON = 30;

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

type Fit = { slope: number; r2: number };

function fitLogTrend(daily: number[]): Fit {
  const n = daily.length;
  if (n < 3) return { slope: 0, r2: 0 };
  const logs = daily.map((v) => Math.log1p(Math.max(0, v)));
  const xBar = (n - 1) / 2;
  const yBar = mean(logs);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xBar, dy = logs[i] - yBar;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  if (!sxx) return { slope: 0, r2: 0 };
  return { slope: sxy / sxx, r2: syy ? clamp((sxy * sxy) / (sxx * syy), 0, 1) : 0 };
}

function livedSeries(daily: number[]): number[] {
  let first = 0;
  while (first < daily.length && daily[first] === 0) first++;
  return daily.slice(first).map((v) => Math.max(0, v));
}

function projectTotal(visits: number, level: number, fit: Fit, decay: number, cap: number, shrink: number): number {
  const slope = fit.slope > 0 ? fit.slope * (1 - shrink + shrink * fit.r2) : fit.slope;
  let mult = clamp(Math.exp(slope), 0.94, cap), today = Math.max(level, 1), total = visits;
  for (let d = 0; d < HORIZON; d++) { total += today; today *= mult; mult = 1 + (mult - 1) * decay; }
  return total;
}

function logProj(visits: number, level: number, fit: Fit, decay: number, cap: number, shrink: number, hi: number): number {
  return clamp(Math.log(Math.max(projectTotal(visits, level, fit, decay, cap, shrink) / TARGET, 0.01)), -2.2, hi);
}

function features(g: Game, drift: number): number[] {
  const s = livedSeries(g.daily_visits);
  const lived = s.length;
  const visits = Math.max(0, g.visits);
  const last3 = s.slice(-3);
  const level = median(last3);
  const rate = mean(last3);
  const fit = fitLogTrend(s);
  const fit7 = fitLogTrend(s.slice(-7));
  const feasibility = rate / Math.max(1, (TARGET - visits) / HORIZON);
  let peak = 0, total = 0;
  for (const v of s) { if (v > peak) peak = v; total += v; }
  const spikeShare = total > 0 ? peak / total : 0;
  const lastVsPeak = peak > 0 ? s[s.length - 1] / peak : 0;
  const earlier = s.length > 3 ? median(s.slice(0, -3)) : median(s);
  const jump = last3.length ? Math.max(...last3) / Math.max(earlier, 1) : 0;
  let steady = 0;
  for (let i = 1; i < s.length; i++) if (s[i] >= 0.92 * s[i - 1]) steady++;
  const week = s.slice(-7);
  const weekMean = mean(week);
  const weekSd = Math.sqrt(mean(week.map((v) => (v - weekMean) * (v - weekMean))));
  const fav = clamp((g.favorites / Math.max(visits, 1) - 0.05) / 0.045, -1.6, 1.6);
  const sess = clamp((Math.log(Math.max(g.avg_session_min, 0.5)) - Math.log(14)) / 0.55, -1.6, 1.6);
  const age = Math.max(1, g.days_since_release);
  const cleanSlope = clamp(fit.slope * (0.3 + 0.7 * fit.r2), -0.25, 0.35);
  const launch = lived < 14;
  const firstDay = s.length ? s[0] : 0;
  return [
    logProj(visits, level, fit, 0.97, 1.26, 0.65, 1.4),
    logProj(visits, level, fit, 0.995, 1.32, 0.35, 1.6),
    logProj(visits, level, fit7, 0.97, 1.26, 0.65, 1.4),
    cleanSlope,
    fit.slope > 0.08 && fit.r2 > 0.7 ? 1 : 0,
    clamp(Math.log(Math.max(feasibility, 0.005)), -3, 1.2),
    clamp(feasibility * (visits / CEILING), 0, 1.5),
    fav,
    sess,
    cleanSlope * (fav + sess),
    s.length > 1 ? steady / (s.length - 1) : 0.5,
    spikeShare,
    lived >= 8 && spikeShare > 0.3 ? 1 : 0,
    lived >= 8 && lastVsPeak < 0.5 ? 1 : 0,
    clamp(Math.log(Math.max(jump, 0.05)), -1, 3.2),
    lastVsPeak,
    weekMean > 0 ? clamp(weekSd / weekMean, 0, 1.6) : 1,
    clamp(Math.log(age) / 4, 0, 1.6),
    age > 60 ? 1 : 0,
    age > 100 ? 1 : 0,
    launch ? 1 : 0,
    Math.log1p(level) / 7,
    clamp(lived >= 3 ? fit.slope : 0, -0.3, 0.4),
    lived <= 5 && firstDay >= 450 && firstDay <= 1700 ? 1 : 0,
    launch && firstDay > 1800 ? 1 : 0,
    clamp(Math.log(Math.max(visits, 1) / CEILING), -3.5, 0),
    drift,
  ];
}

const BIAS_A = -2.6462;
const WA = [0.7492, 0.2904, 0.0746, -0.1638, 0.8683, 0.4375, -1.0676, 0.581, 0.477, 0.5652, -1.0168, 1.4652, -1.7624, -1.0366, -0.0723, 1.0602, 0.0816, -0.199, -0.7821, -0.5286, -0.5022, 1.2436, -2.1729, 0.3295, -2.3553, 0.1134, 37.7623];
const BIAS_B = -2.5336;
const WB = [0.7522, 0.262, 0, -1.3545, 0.7975, 0.4928, -1.0734, 0.5706, 0.4795, 0.5492, -1.1242, 0, -1.7838, -1.0348, -0.1154, 1.1926, 0.6201, -0.4613, -0.7618, -0.4986, -0.4717, 1.3799, 0, 0.5155, -2.2624, 0.0649, 37.8951];

const sigmoid = (z: number) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));

function dot(bias: number, weights: number[], f: number[]): number {
  let z = bias;
  for (let i = 0; i < weights.length; i++) z += weights[i] * f[i];
  return z;
}

function probability(g: Game, drift: number): number {
  const f = features(g, drift);
  return (sigmoid(dot(BIAS_A, WA, f)) + sigmoid(dot(BIAS_B, WB, f))) / 2;
}

export function rankSnapshot(games: Game[]): string[] {
  const established = games.filter((g) => g.visits >= CEILING);
  const eligible = games.filter((g) => g.visits < CEILING);
  const drift = median((established.length ? established : games).map((g) => fitLogTrend(g.daily_visits).slope));
  if (drift < -0.0168) return [];
  const ranked = eligible
    .map((g) => ({ id: String(g.id), p: probability(g, drift) }))
    .sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (drift >= 0.015) return ranked.slice(0, 10).map((r) => r.id);
  const quiet = drift < -0.002;
  const floor = quiet ? 0.28 : 0.21;
  const most = quiet ? 4 : 7;
  const fewest = quiet ? 2 : 3;
  const above = ranked.filter((r) => r.p >= floor).slice(0, most);
  return (above.length >= fewest ? above : ranked.slice(0, fewest)).map((r) => r.id);
}
