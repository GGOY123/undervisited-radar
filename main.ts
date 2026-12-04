// Undervisited Radar entrypoint.
//
// Batch contract: every *.in file in the input directory holds one
// snapshot ({"snapshot_date": ..., "games": [...]}), and the answer
// for it is written to the same-named .out file in the output
// directory as {"ranked": [...]}. The directories come from
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR and default to /input and
// /output. Files are processed in sorted name order; each answer
// depends only on its own snapshot, so repeated runs write identical
// bytes. A snapshot that cannot be parsed ranks empty instead of
// aborting the batch.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rankSnapshot, type Game } from "./lib/model.ts";

function loadGames(path: string): Game[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (parsed !== null && typeof parsed === "object") {
      const games = (parsed as { games?: unknown }).games;
      if (Array.isArray(games)) return games as Game[];
    }
  } catch {
    // Unreadable snapshot: rank it empty and keep going.
  }
  return [];
}

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outputDir, { recursive: true });
  const inputs = readdirSync(inputDir)
    .filter((name) => name.endsWith(".in"))
    .sort();
  for (const name of inputs) {
    const ranked = rankSnapshot(loadGames(join(inputDir, name)));
    writeFileSync(
      join(outputDir, name.slice(0, -".in".length) + ".out"),
      JSON.stringify({ ranked }) + "\n",
    );
  }
}

main();
