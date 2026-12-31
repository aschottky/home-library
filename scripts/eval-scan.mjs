#!/usr/bin/env node
/**
 * Cost/quality experiment for the AI endpoints. Hits a running deployment.
 *
 *   node scripts/eval-scan.mjs --base https://home-library.app --fixtures /path/to/fixtures --cookie "lib_session=..." [--only identify,assess,wall] [--configs ...]
 *
 * The API needs a signed-in session: copy the lib_session cookie from your browser after logging in.
 * The account must be listed in ADMIN_EMAILS, or the server ignores --configs and uses its defaults.
 *
 * Fixtures dir must contain: cover.jpg, spines.jpg + spines_truth.json, wall.jpg.
 * Prints a table of tokens, cost, latency and a quality score per configuration.
 * Every run spends real API money.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) => (a.startsWith("--") ? [a.slice(2), arr[i + 1] ?? true] : [])).filter((x) => x.length));
const BASE = args.base ?? "http://localhost:3000";
const FIX = args.fixtures;
const only = (args.only ?? "identify,assess,wall").split(",");
if (!FIX) throw new Error("--fixtures required");

const CONFIGS = (args.configs
  ? args.configs.split(",")
  : ["claude-opus-5-5/high", "claude-opus-5-5/low", "claude-sonnet-5-5/high", "claude-sonnet-5-5/low", "claude-sonnet-5-5/low/nothink", "claude-haiku-4-5"]
).map((spec) => {
  const [model, effort, flag] = spec.split("/");
  return { spec, ai: { model, effort: effort || undefined, thinking: flag === "nothink" ? "off" : "adaptive" } };
});
const DIMS = (args.dims ?? "1568").split(",").map(Number);

async function img(file, maxDim) {
  const buf = await sharp(path.join(FIX, file)).resize({ width: maxDim, height: maxDim, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  return { mediaType: "image/jpeg", base64: buf.toString("base64") };
}
async function post(route, body) {
  const t = Date.now();
  const r = await fetch(`${BASE}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(args.cookie ? { Cookie: args.cookie } : {}) },
    body: JSON.stringify(body),
  });
  const d = await r.json();
  return { ...d, _ms: Date.now() - t, _status: r.status };
}
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function recall(found, truth) {
  let hit = 0;
  for (const t of truth) {
    const tt = norm(t.title);
    if (found.some((f) => norm(f.title).includes(tt) || tt.includes(norm(f.title)))) hit++;
  }
  return hit / truth.length;
}
const row = (cells) => console.log(cells.map((c, i) => String(c).padEnd(i === 0 ? 34 : 9)).join(" "));

if (only.includes("identify")) {
  const truth = JSON.parse(fs.readFileSync(path.join(FIX, "spines_truth.json"), "utf8"));
  console.log("\n== identify: spines.jpg (16 books, ground truth) ==");
  row(["config", "dim", "in", "out", "$", "ms", "found", "recall", "extra"]);
  for (const dim of DIMS) {
    const image = await img("spines.jpg", dim);
    for (const c of CONFIGS) {
      const d = await post("/api/identify", { images: [image], ai: c.ai, enrich: false });
      if (d.error) { row([c.spec, dim, "ERR", d.error.slice(0, 60)]); continue; }
      const u = d.usage[0];
      const found = d.books;
      row([c.spec, dim, u.inputTokens, u.outputTokens, u.costUsd.toFixed(4), d._ms, found.length, (recall(found, truth) * 100).toFixed(0) + "%", Math.max(0, found.length - truth.length)]);
    }
  }
  console.log("\n== identify: cover.jpg (1 book) ==");
  row(["config", "dim", "in", "out", "$", "ms", "title", "conf"]);
  const image = await img("cover.jpg", DIMS[0]);
  for (const c of CONFIGS) {
    const d = await post("/api/identify", { images: [image], ai: c.ai, enrich: false });
    if (d.error) { row([c.spec, DIMS[0], "ERR", d.error.slice(0, 60)]); continue; }
    const u = d.usage[0];
    row([c.spec, DIMS[0], u.inputTokens, u.outputTokens, u.costUsd.toFixed(4), d._ms, (d.books[0]?.title ?? "-").slice(0, 28), d.books[0]?.confidence ?? "-"]);
  }
  if (args.verbose) {
    console.log("\n== identify: verbose schema vs lean (opus/high, spines) ==");
    for (const verbose of [false, true]) {
      const d = await post("/api/identify", { images: [await img("spines.jpg", DIMS[0])], ai: CONFIGS[0].ai, enrich: false, verbose });
      const u = d.usage?.[0];
      row([verbose ? "verbose" : "lean", DIMS[0], u?.inputTokens, u?.outputTokens, u?.costUsd.toFixed(4), d._ms, d.books?.length]);
    }
  }
}

if (only.includes("assess")) {
  const books = [
    { title: "American Psycho", authors: ["Bret Easton Ellis"], genre: "Fiction" },
    { title: "Charlotte's Web", authors: ["E. B. White"], genre: "Children" },
    { title: "Fifty Shades of Grey", authors: ["E. L. James"], genre: "Romance" },
    { title: "The Road", authors: ["Cormac McCarthy"], genre: "Fiction" },
    { title: "Harry Potter and the Philosopher's Stone", authors: ["J. K. Rowling"], genre: "Fantasy" },
    { title: "Sapiens", authors: ["Yuval Noah Harari"], genre: "History" },
  ];
  // expected: key -> set of book indexes that should be flagged
  const expect = { violence: [0, 3], sexual: [0, 2], horror: [0], occult: [4], lgbtq: [], language: [0, 2] };
  const flagKeys = Object.keys(expect);
  console.log(`\n== assess: ${books.length} books x ${flagKeys.length} flags ==`);
  row(["config", "", "in", "out", "$", "ms", "agree", "", ""]);
  for (const c of CONFIGS) {
    const d = await post("/api/assess", { books, ai: c.ai, flagKeys });
    if (d.error) { row([c.spec, "", "ERR", d.error.slice(0, 60)]); continue; }
    const u = d.usage[0];
    let agree = 0, total = 0;
    d.assessments.forEach((a, i) => {
      for (const r of a.results) {
        total++;
        if (r.applies === expect[r.key].includes(i)) agree++;
      }
    });
    row([c.spec, "", u.inputTokens, u.outputTokens, u.costUsd.toFixed(4), d._ms, `${agree}/${total}`]);
  }
}

if (only.includes("wall")) {
  console.log("\n== wall: wall.jpg (4 shelves, 1 column) ==");
  row(["config", "dim", "in", "out", "$", "ms", "shelves", "frac", ""]);
  for (const dim of DIMS) {
    const image = await img("wall.jpg", dim);
    for (const c of CONFIGS) {
      const d = await post("/api/walls/analyze", { image, knownWidthMm: 3000, ai: c.ai });
      if (d.error) { row([c.spec, dim, "ERR", d.error.slice(0, 60)]); continue; }
      const u = d.usage[0];
      row([c.spec, dim, u.inputTokens, u.outputTokens, u.costUsd.toFixed(4), d._ms, d.shelves.length, d.shelves.map((s) => s.widthFraction.toFixed(2)).join("/").slice(0, 20)]);
    }
  }
}
