// Batch entrypoint for the Undervisited Radar entry.
//
// Every *.in file in MAKEFUN_INPUT_DIR ("/input" unless overridden)
// holds one snapshot; the answer for it lands in the same-named .out
// file under MAKEFUN_OUTPUT_DIR ("/output" unless overridden) as
// {"ranked": [...]}. Files are handled in sorted name order and each
// answer depends only on its snapshot, so repeated runs produce
// identical bytes. A snapshot that fails to parse ranks empty rather
// than aborting the batch.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rankSnapshot, type Game } from "./lib/model.ts";

function gamesIn(file: string): Game[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (parsed !== null && typeof parsed === "object") {
      const games = (parsed as { games?: unknown }).games;
      if (Array.isArray(games)) return games as Game[];
    }
  } catch {
    // fall through to the empty ranking
  }
  return [];
}

function run(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outputDir, { recursive: true });
  const inputs = readdirSync(inputDir)
    .filter((name) => name.endsWith(".in"))
    .sort();
  for (const name of inputs) {
    const ranked = rankSnapshot(gamesIn(join(inputDir, name)));
    writeFileSync(join(outputDir, name.slice(0, -3) + ".out"), JSON.stringify({ ranked }) + "\n");
  }
}

run();
