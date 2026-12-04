// Breakout ranking model for sub-25,000-visit Roblox games.
//
// A logistic model over trajectory and staying-power features estimates
// each eligible game's chance of reaching 100,000 visits within 30 days:
// three 30-day projections (standard, fast, last-week trend), clean
// fit-weighted growth, current rate versus the rate the target requires,
// favorites share, session length, and their interaction with growth.
// One-day spikes, faded peaks, launch spikes, and age carry negative
// weight; launch level and a clean exponential shape carry positive
// weight. Weights were fit on the twelve labeled practice snapshots and
// the shortlist rules were chosen by leave-one-week-out validation.
//
// The week itself is classified from platform drift — the median log
// trend of the established (ineligible) games, with the eligible median
// as a tiebreak in the borderline band. A likely no-breakout week
// returns an empty list; quiet weeks return at most four picks, normal
// weeks at most seven, viral weeks ten. Ranking is deterministic:
// probability descending, id ascending.

export interface Game {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

const TARGET = 100000;
const CAP = 25000;
const HORIZON = 30;

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

interface Trend {
  slope: number;
  r2: number;
}

function logTrend(ys: number[]): Trend {
  const n = ys.length;
  if (n < 3) return { slope: 0, r2: 0 };
  const logs = ys.map((y) => Math.log1p(Math.max(0, y)));
  const xm = (n - 1) / 2;
  const ym = mean(logs);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xm;
    const dy = logs[i] - ym;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0) return { slope: 0, r2: 0 };
  return { slope: sxy / sxx, r2: syy === 0 ? 0 : clamp((sxy * sxy) / (sxx * syy), 0, 1) };
}

// Days before release are zeros; trend work uses the nonzero tail.
function activeTail(daily: number[]): number[] {
  let i = 0;
  while (i < daily.length && daily[i] === 0) i++;
  return daily.slice(i).map((d) => Math.max(0, d));
}

function project(visits: number, level: number, trend: Trend, decay: number, cap: number, shrink: number): number {
  const eff = trend.slope > 0 ? trend.slope * (1 - shrink + shrink * trend.r2) : trend.slope;
  let growth = clamp(Math.exp(eff), 0.94, cap);
  let lv = Math.max(level, 1);
  let total = visits;
  for (let day = 0; day < HORIZON; day++) {
    total += lv;
    lv *= growth;
    growth = 1 + (growth - 1) * decay;
  }
  return total;
}

function medianSlope(games: Game[]): number {
  return median(games.map((g) => logTrend(g.daily_visits).slope));
}

interface Scored {
  id: string;
  p: number;
}

function scoreGame(g: Game, drift: number): Scored {
  const t = activeTail(g.daily_visits);
  const active = t.length;
  const visits = Math.max(0, g.visits);
  const last3 = t.slice(-3);
  const level3 = median(last3);
  const last3Mean = mean(last3);
  const trend = logTrend(t);
  const trend7 = logTrend(t.slice(-7));
  const logProj = clamp(Math.log(Math.max(project(visits, level3, trend, 0.97, 1.26, 0.65) / TARGET, 0.01)), -2.2, 1.4);
  const logProjFast = clamp(Math.log(Math.max(project(visits, level3, trend, 0.995, 1.32, 0.35) / TARGET, 0.01)), -2.2, 1.6);
  const logProj7 = clamp(Math.log(Math.max(project(visits, level3, trend7, 0.97, 1.26, 0.65) / TARGET, 0.01)), -2.2, 1.4);
  const required = Math.max(1, (TARGET - visits) / HORIZON);
  const feas = last3Mean / required;

  const mx = t.length ? Math.max(...t) : 0;
  const sum = t.reduce((a, b) => a + b, 0);
  const spikeShare = sum > 0 ? mx / sum : 0;
  const lastOverMax = mx > 0 ? t[t.length - 1] / mx : 0;
  const preMedian = t.length > 3 ? median(t.slice(0, -3)) : median(t);
  const jump = last3.length ? Math.max(...last3) / Math.max(preMedian, 1) : 0;

  let upSteps = 0;
  for (let i = 1; i < t.length; i++) if (t[i] >= 0.92 * t[i - 1]) upSteps++;
  const upFrac = t.length > 1 ? upSteps / (t.length - 1) : 0.5;
  const recent7 = mean(t.slice(-7));
  const sd7 = Math.sqrt(mean(t.slice(-7).map((v) => (v - recent7) * (v - recent7))));
  const cv = recent7 > 0 ? clamp(sd7 / recent7, 0, 1.6) : 1;

  const favC = clamp((g.favorites / Math.max(visits, 1) - 0.05) / 0.045, -1.6, 1.6);
  const sessC = clamp((Math.log(Math.max(g.avg_session_min, 0.5)) - Math.log(14)) / 0.55, -1.6, 1.6);
  const age = Math.max(1, g.days_since_release);
  const cleanSlope = clamp(trend.slope * (0.3 + 0.7 * trend.r2), -0.25, 0.35);
  const launch = active < 14;
  const firstDay = t.length ? t[0] : 0;

  let z = -2.8101;
  z += 0.7308 * logProj;
  z += 0.2768 * logProjFast;
  z += 0.0479 * logProj7;
  z -= 0.159 * cleanSlope;
  z += trend.slope > 0.08 && trend.r2 > 0.7 ? 0.8576 : 0;
  z += 0.4405 * clamp(Math.log(Math.max(feas, 0.005)), -3, 1.2);
  z -= 1.0188 * clamp(feas * (visits / CAP), 0, 1.5);
  z += 0.5859 * favC;
  z += 0.4832 * sessC;
  z += 0.4008 * cleanSlope * (favC + sessC);
  z -= 0.8734 * upFrac;
  z += 1.5784 * spikeShare;
  z -= active >= 8 && spikeShare > 0.3 ? 1.7735 : 0;
  z -= active >= 8 && lastOverMax < 0.5 ? 1.033 : 0;
  z -= 0.0544 * clamp(Math.log(Math.max(jump, 0.05)), -1, 3.2);
  z += 1.0639 * lastOverMax;
  z += 0.0901 * cv;
  z -= 0.1936 * clamp(Math.log(age) / 4, 0, 1.6);
  z -= age > 60 ? 0.7981 : 0;
  z -= age > 100 ? 0.5454 : 0;
  z -= launch ? 0.5067 : 0;
  z += 1.2882 * (Math.log1p(level3) / 7);
  z -= 2.3798 * clamp(active >= 3 ? trend.slope : 0, -0.3, 0.4);
  z += active <= 5 && firstDay >= 450 && firstDay <= 1700 ? 0.3226 : 0;
  z -= launch && firstDay > 1800 ? 2.4254 : 0;
  z += 0.1089 * clamp(Math.log(Math.max(visits, 1) / CAP), -3.5, 0);
  z += 37.9127 * drift;
  return { id: String(g.id), p: 1 / (1 + Math.exp(-clamp(z, -30, 30))) };
}

type WeekKind = "nb" | "quiet" | "normal" | "viral";

function weekKind(drift: number, eligibleDrift: number): WeekKind {
  if (drift < -0.02) return "nb";
  if (drift < -0.014) return eligibleDrift < -0.01 ? "nb" : "quiet";
  if (drift < -0.002) return "quiet";
  if (drift < 0.015) return "normal";
  return "viral";
}

export function rankSnapshot(games: Game[]): string[] {
  const established = games.filter((g) => g.visits >= CAP);
  const eligible = games.filter((g) => g.visits < CAP);
  const drift = medianSlope(established.length ? established : games);
  const kind = weekKind(drift, medianSlope(eligible));
  if (kind === "nb") return [];
  const scored = eligible
    .map((g) => scoreGame(g, drift))
    .sort((a, b) => b.p - a.p || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (kind === "viral") return scored.slice(0, 10).map((s) => s.id);
  const tau = kind === "quiet" ? 0.28 : 0.18;
  const cap = kind === "quiet" ? 4 : 7;
  const floor = kind === "quiet" ? 2 : 3;
  const picks = scored.filter((s) => s.p >= tau).slice(0, cap).map((s) => s.id);
  return picks.length >= floor ? picks : scored.slice(0, floor).map((s) => s.id);
}
