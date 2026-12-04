// Entrypoint: rank every snapshot in the input directory.
//
// For each *.in file under MAKEFUN_INPUT_DIR (default /input), write
// {"ranked": [...]} to the same-named .out file under MAKEFUN_OUTPUT_DIR
// (default /output). Files are processed in name order and every answer
// is a deterministic function of its snapshot, so two runs over the same
// input write byte-identical output. A snapshot that cannot be parsed
// yields an empty ranking instead of failing the run.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rankSnapshot, type Game } from "./lib/model.ts";

function rankFile(path: string): string[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    const games =
      parsed !== null && typeof parsed === "object" && Array.isArray((parsed as { games?: unknown }).games)
        ? ((parsed as { games: Game[] }).games)
        : [];
    return rankSnapshot(games);
  } catch {
    return [];
  }
}

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outputDir, { recursive: true });
  const names = readdirSync(inputDir)
    .filter((name) => name.endsWith(".in"))
    .sort();
  for (const name of names) {
    const ranked = rankFile(join(inputDir, name));
    writeFileSync(join(outputDir, name.slice(0, -3) + ".out"), JSON.stringify({ ranked }) + "\n");
  }
}

main();
