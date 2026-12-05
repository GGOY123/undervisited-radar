// Undervisited Radar entrypoint: each *.in snapshot in the input
// directory gets a {"ranked": [...]} answer in the matching .out
// file of the output directory (MAKEFUN_INPUT_DIR /
// MAKEFUN_OUTPUT_DIR, defaults /input and /output). Files run in
// sorted order, each answer depends only on its own snapshot, and
// an unparseable snapshot ranks empty instead of aborting.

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

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outputDir, { recursive: true });
for (const name of readdirSync(inputDir).filter((n) => n.endsWith(".in")).sort()) {
  const ranked = rankSnapshot(loadGames(join(inputDir, name)));
  writeFileSync(join(outputDir, name.slice(0, -3) + ".out"), JSON.stringify({ ranked }) + "\n");
}
