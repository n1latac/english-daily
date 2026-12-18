#!/usr/bin/env node
// Validates content/*.json against content/schema/*.schema.json and runs
// cross-file checks (unique ids, coverage of every level and goal, translations).
// No dependencies: a small JSON Schema subset validator is built in.
//
//   node content/scripts/validate-content.mjs           # validate + coverage summary
//   node content/scripts/validate-content.mjs --links   # also request every resource URL
//
// Exit code 1 on any error. Warnings never fail the run.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCHEMA_DIR = join(ROOT, "schema");
const LEVELS = ["A1", "A2", "B1", "B2", "C1"];
const GOALS = ["speaking", "work-it", "work-general", "travel", "exam", "relocation", "study", "fun"];
const LANGS = ["ru", "uk", "en"];

/** Topic tags that serve each goal (used only for coverage checks; speaking takes any topic). */
const GOAL_TAGS = {
  speaking: null,
  "work-it": ["work-it", "tech"],
  "work-general": ["work-general"],
  travel: ["travel"],
  exam: ["exam", "study"],
  relocation: ["relocation"],
  study: ["study"],
  fun: ["fun", "culture"],
};

/** Coverage thresholds. */
const MIN_TOPICS_PER_LEVEL = 12;
const MIN_TOPICS_PER_LEVEL_GOAL = 5;
const MIN_ACTIVITIES_PER_LEVEL_GOAL = 10; // for a profile with no tools at all
// A 15-minute day (and a 10-minute light day) needs activities that fit in 5–10 minutes.
const SHORT_DAY_MAX_MIN = 10; // an activity is "short" if minutes.min ≤ this
const MIN_SHORT_ACTIVITIES_PER_LEVEL_GOAL = 8;
const MIN_SHORT_KINDS_PER_LEVEL_GOAL = 5;
const MIN_FIVE_MINUTE_ACTIVITIES_PER_LEVEL_GOAL = 4; // minutes.min = 5
const MIN_KINDS_PER_LEVEL_GOAL = 6;
const REQUIRED_KINDS = ["vocab", "listen", "speak", "read", "grammar", "review"];

const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);

// ---------- tiny JSON Schema (2020-12 subset) ----------

const schemaCache = new Map();
function loadSchema(file) {
  if (!schemaCache.has(file)) schemaCache.set(file, JSON.parse(readFileSync(join(SCHEMA_DIR, file), "utf8")));
  return schemaCache.get(file);
}

function resolveRef(ref, baseFile) {
  const [file, pointer = ""] = ref.split("#");
  const target = file || baseFile;
  let node = loadSchema(target);
  for (const part of pointer.split("/").filter(Boolean)) node = node[part];
  if (!node) throw new Error(`Cannot resolve $ref ${ref} from ${baseFile}`);
  return { node, file: target };
}

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
const typeMatches = (v, t) => t === typeOf(v) || (t === "number" && typeof v === "number");

/** Returns a list of "path: message" strings. */
function validate(value, schema, file, path = "$") {
  const out = [];
  if (schema.$ref) {
    const { node, file: f } = resolveRef(schema.$ref, file);
    out.push(...validate(value, node, f, path));
  }
  if (schema.type) {
    const types = [].concat(schema.type);
    if (!types.some((t) => typeMatches(value, t))) return [...out, `${path}: expected ${types.join("|")}, got ${typeOf(value)}`];
  }
  if ("const" in schema && value !== schema.const) out.push(`${path}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) out.push(`${path}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`);
  if (typeof value === "string") {
    if (schema.minLength != null && value.length < schema.minLength) out.push(`${path}: shorter than ${schema.minLength}`);
    if (schema.maxLength != null && value.length > schema.maxLength) out.push(`${path}: longer than ${schema.maxLength}`);
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) out.push(`${path}: ${JSON.stringify(value)} does not match /${schema.pattern}/`);
  }
  if (typeof value === "number") {
    if (schema.minimum != null && value < schema.minimum) out.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) out.push(`${path}: above ${schema.maximum}`);
    if (schema.exclusiveMinimum != null && value <= schema.exclusiveMinimum) out.push(`${path}: must be > ${schema.exclusiveMinimum}`);
    if (schema.multipleOf != null && value % schema.multipleOf !== 0) out.push(`${path}: must be a multiple of ${schema.multipleOf}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) out.push(`${path}: fewer than ${schema.minItems} items`);
    if (schema.maxItems != null && value.length > schema.maxItems) out.push(`${path}: more than ${schema.maxItems} items`);
    if (schema.uniqueItems) {
      const seen = new Set();
      value.forEach((v, i) => {
        const k = JSON.stringify(v);
        if (seen.has(k)) out.push(`${path}[${i}]: duplicate item ${k}`);
        seen.add(k);
      });
    }
    if (schema.items) value.forEach((v, i) => out.push(...validate(v, schema.items, file, `${path}[${i}]`)));
  }
  if (typeOf(value) === "object") {
    for (const k of schema.required ?? []) if (!(k in value)) out.push(`${path}: missing "${k}"`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties?.[k]) out.push(...validate(v, schema.properties[k], file, `${path}.${k}`));
      else if (schema.additionalProperties === false) out.push(`${path}: unknown field "${k}"`);
    }
  }
  if (schema.oneOf) {
    const passing = schema.oneOf.filter((s) => validate(value, s, file, path).length === 0).length;
    if (passing !== 1) out.push(`${path}: must match exactly one variant (matched ${passing})`);
  }
  if (schema.anyOf && !schema.anyOf.some((s) => validate(value, s, file, path).length === 0)) out.push(`${path}: matches no variant`);
  return out;
}

function loadAndValidate(name) {
  let data;
  try {
    data = JSON.parse(readFileSync(join(ROOT, `${name}.json`), "utf8"));
  } catch (e) {
    err(`${name}.json`, `cannot read or parse: ${e.message}`);
    return [];
  }
  for (const msg of validate(data, loadSchema(`${name}.schema.json`), `${name}.schema.json`)) {
    // Prefix the item id when there is one, so errors are easy to find.
    const m = msg.match(/^\$\[(\d+)\]/);
    const id = m && data[m[1]]?.id ? ` (${data[m[1]].id})` : "";
    err(`${name}.json${id}`, msg);
  }
  return Array.isArray(data) ? data : [];
}

// ---------- load ----------

const topics = loadAndValidate("topics");
const activities = loadAndValidate("activities");
const stages = loadAndValidate("stages");

// ---------- cross checks ----------

function uniqueIds(list, file) {
  const seen = new Set();
  for (const x of list) {
    if (seen.has(x.id)) err(file, `duplicate id "${x.id}"`);
    seen.add(x.id);
  }
}
uniqueIds(topics, "topics.json");
uniqueIds(activities, "activities.json");
const shared = topics.filter((t) => activities.some((a) => a.id === t.id));
for (const t of shared) warn("topics.json", `id "${t.id}" is also an activity id`);

/** Every L10n in an object tree, with a path. */
function* l10nIn(node, path) {
  if (!node || typeof node !== "object") return;
  if (!Array.isArray(node) && LANGS.every((l) => typeof node[l] === "string")) {
    yield { v: node, path };
    return;
  }
  for (const [k, v] of Object.entries(node)) yield* l10nIn(v, `${path}.${k}`);
}

const CYRILLIC = /[Ѐ-ӿ]/;
const RU_ONLY = /[ыэъё]/i;
const UK_ONLY = /[іїєґ]/i;
function checkTranslations(list, file) {
  list.forEach((item, i) => {
    const where = `${file} (${item.id ?? `${item.from}→${item.to}` ?? i})`;
    for (const { v, path } of l10nIn(item, "")) {
      for (const l of LANGS) if (!v[l]?.trim()) err(where, `${path}.${l} is empty`);
      if (CYRILLIC.test(v.en)) err(where, `${path}.en contains Cyrillic: "${v.en}"`);
      if (!CYRILLIC.test(v.ru) && v.ru !== v.en) warn(where, `${path}.ru has no Cyrillic: "${v.ru}"`);
      if (!CYRILLIC.test(v.uk) && v.uk !== v.en) warn(where, `${path}.uk has no Cyrillic: "${v.uk}"`);
      if (UK_ONLY.test(v.ru)) err(where, `${path}.ru contains Ukrainian letters: "${v.ru}"`);
      if (RU_ONLY.test(v.uk)) err(where, `${path}.uk contains Russian letters: "${v.uk}"`);
      if (v.ru === v.uk && v.ru.length > 20) warn(where, `${path}: ru and uk are identical`);
    }
  });
}
checkTranslations(topics, "topics.json");
checkTranslations(activities, "activities.json");
checkTranslations(stages, "stages.json");

for (const t of topics) {
  for (const p of t.prompts ?? []) if (CYRILLIC.test(p)) err(`topics.json (${t.id})`, `prompt is not English: "${p}"`);
}
const promptOwners = new Map();
for (const t of topics) for (const p of t.prompts ?? []) {
  const k = p.toLowerCase();
  if (promptOwners.has(k)) warn("topics.json", `prompt "${p}" appears in ${promptOwners.get(k)} and ${t.id}`);
  else promptOwners.set(k, t.id);
}

for (const a of activities) {
  const where = `activities.json (${a.id})`;
  const m = a.minutes;
  if (m && !(m.min <= m.default && m.default <= m.max)) err(where, `minutes must satisfy min ≤ default ≤ max, got ${m.min}/${m.default}/${m.max}`);
  const urls = new Set();
  for (const r of a.resources ?? []) {
    if (urls.has(r.url)) err(where, `resource URL listed twice: ${r.url}`);
    urls.add(r.url);
    if (!r.free) err(where, `resource "${r.title}" is not free; the library only lists free resources`);
    if (!r.levels.some((l) => a.levels.includes(l))) err(where, `resource "${r.title}" levels ${r.levels} do not overlap activity levels ${a.levels}`);
  }
  // A tool-only activity should have a tool-free alternative of the same kind on each of its levels.
  if (a.needsTool) {
    for (const l of a.levels) {
      const alt = activities.some((b) => b !== a && !b.needsTool && b.kind === a.kind && b.levels.includes(l));
      if (!alt) warn(where, `needs "${a.needsTool}" and has no tool-free "${a.kind}" alternative at ${l}`);
    }
  }
}

// Stages: exactly one per consecutive pair A1→A2 … B2→C1.
const stageKeys = new Set();
for (const s of stages) {
  const k = `${s.from}→${s.to}`;
  if (stageKeys.has(k)) err("stages.json", `duplicate stage ${k}`);
  stageKeys.add(k);
  if (LEVELS.indexOf(s.to) !== LEVELS.indexOf(s.from) + 1) err("stages.json", `stage ${k} must go to the next level`);
}
for (let i = 0; i < LEVELS.length - 1; i++) {
  const k = `${LEVELS[i]}→${LEVELS[i + 1]}`;
  if (!stageKeys.has(k)) err("stages.json", `missing stage ${k}`);
}

// ---------- coverage ----------

const goalOk = (a, g) => a.goals.includes("*") || a.goals.includes(g);
const topicForGoal = (t, g) => !GOAL_TAGS[g] || t.tags.some((tag) => GOAL_TAGS[g].includes(tag));

const table = [];
for (const level of LEVELS) {
  const lt = topics.filter((t) => t.levels.includes(level));
  if (lt.length < MIN_TOPICS_PER_LEVEL) err("coverage", `${level}: ${lt.length} topics, need ≥ ${MIN_TOPICS_PER_LEVEL}`);
  const row = { level, topics: lt.length, cells: {} };
  for (const goal of GOALS) {
    const gt = lt.filter((t) => topicForGoal(t, goal));
    // in-app activities are placed by their own rule, never picked to fill a day
    const all = activities.filter((a) => !a.inApp && a.levels.includes(level) && goalOk(a, goal));
    const noTools = all.filter((a) => !a.needsTool);
    const kinds = new Set(noTools.map((a) => a.kind));
    const short = noTools.filter((a) => a.minutes.min <= SHORT_DAY_MAX_MIN);
    const shortKinds = new Set(short.map((a) => a.kind));
    const fiveMin = noTools.filter((a) => a.minutes.min <= 5);
    row.cells[goal] = { topics: gt.length, acts: all.length, free: noTools.length };
    const where = `coverage ${level} × ${goal}`;
    if (gt.length < MIN_TOPICS_PER_LEVEL_GOAL) err(where, `${gt.length} topics, need ≥ ${MIN_TOPICS_PER_LEVEL_GOAL}`);
    if (noTools.length < MIN_ACTIVITIES_PER_LEVEL_GOAL) err(where, `${noTools.length} tool-free activities, need ≥ ${MIN_ACTIVITIES_PER_LEVEL_GOAL}`);
    if (kinds.size < MIN_KINDS_PER_LEVEL_GOAL) err(where, `${kinds.size} activity kinds without tools, need ≥ ${MIN_KINDS_PER_LEVEL_GOAL}`);
    for (const k of REQUIRED_KINDS) if (!kinds.has(k)) err(where, `no tool-free "${k}" activity`);
    if (short.length < MIN_SHORT_ACTIVITIES_PER_LEVEL_GOAL) err(where, `${short.length} tool-free activities with min ≤ ${SHORT_DAY_MAX_MIN} minutes, need ≥ ${MIN_SHORT_ACTIVITIES_PER_LEVEL_GOAL} for a 15-minute day`);
    if (shortKinds.size < MIN_SHORT_KINDS_PER_LEVEL_GOAL) err(where, `${shortKinds.size} kinds among short activities, need ≥ ${MIN_SHORT_KINDS_PER_LEVEL_GOAL}`);
    if (fiveMin.length < MIN_FIVE_MINUTE_ACTIVITIES_PER_LEVEL_GOAL) err(where, `${fiveMin.length} tool-free 5-minute activities, need ≥ ${MIN_FIVE_MINUTE_ACTIVITIES_PER_LEVEL_GOAL}`);
  }
  table.push(row);
}
const tagCount = {};
for (const t of topics) for (const tag of t.tags) tagCount[tag] = (tagCount[tag] ?? 0) + 1;
const kindCount = {};
for (const a of activities) kindCount[a.kind] = (kindCount[a.kind] ?? 0) + 1;

// ---------- links (optional) ----------

async function checkLinks() {
  const urls = [...new Set(activities.flatMap((a) => (a.resources ?? []).map((r) => r.url)))];
  const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";
  console.log(`\nChecking ${urls.length} links…`);
  const results = await Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(url, { redirect: "follow", headers: { "user-agent": UA }, signal: AbortSignal.timeout(20000) });
        return { url, status: res.status };
      } catch (e) {
        return { url, status: 0, note: e.cause?.code ?? e.name };
      }
    }),
  );
  for (const r of results) {
    if (r.status === 404 || r.status === 410) err("links", `${r.status} ${r.url}`);
    else if (r.status < 200 || r.status >= 400) warn("links", `${r.status || r.note} ${r.url} (site may block bots; check by hand)`);
  }
  console.log(`  ok: ${results.filter((r) => r.status >= 200 && r.status < 400).length}/${urls.length}`);
}
if (process.argv.includes("--links")) await checkLinks();

// ---------- starter phrase packs (phrases.json) ----------

{
  const file = "phrases.json";
  let data = null;
  try { data = JSON.parse(readFileSync(join(ROOT, file), "utf8")); } catch (e) { err(file, `cannot read or parse: ${e.message}`); }
  if (data) {
    for (const msg of validate(data, loadSchema("phrases.schema.json"), "phrases.schema.json")) err(file, msg);
    const seen = new Map();
    for (const level of LEVELS) {
      const list = data.levels?.[level] ?? [];
      if (list.length < 20 || list.length > 30) err(file, `${level}: ${list.length} phrases, need 20–30`);
      for (const [i, p] of list.entries()) {
        const where = `${file} (${level} #${i + 1})`;
        if (CYRILLIC.test(p.en) || CYRILLIC.test(p.example)) err(where, `English text contains Cyrillic: "${p.en}"`);
        if (!CYRILLIC.test(p.ru) || !CYRILLIC.test(p.uk)) err(where, `ru and uk must be in Cyrillic: "${p.en}"`);
        if (UK_ONLY.test(p.ru)) err(where, `ru contains Ukrainian letters: "${p.ru}"`);
        if (RU_ONLY.test(p.uk)) err(where, `uk contains Russian letters: "${p.uk}"`);
        const key = p.en.toLowerCase().replace(/[\s.!?…,;:]+$/u, "").trim();
        if (seen.has(key)) err(where, `duplicate phrase "${p.en}" (also in ${seen.get(key)})`);
        seen.set(key, level);
      }
    }
    console.log(`Phrase packs: ${LEVELS.map((l) => `${l} ${data.levels?.[l]?.length ?? 0}`).join(", ")}`);
  }
}

// ---------- report ----------

const pad = (s, n) => String(s).padEnd(n);
console.log(`\nContent: ${topics.length} topics, ${activities.length} activities, ${stages.length} stages`);
console.log(`Activity kinds: ${Object.entries(kindCount).map(([k, n]) => `${k} ${n}`).join(", ")}`);
console.log(`Topic tags: ${Object.entries(tagCount).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ")}`);
console.log(`\nCoverage per level × goal — topics / activities (of them tool-free)`);
const W = 14;
console.log(pad("level", 7) + pad("topics", 8) + GOALS.map((g) => pad(g, W)).join(""));
for (const row of table) {
  console.log(
    pad(row.level, 7) +
      pad(row.topics, 8) +
      GOALS.map((g) => {
        const c = row.cells[g];
        return pad(`${c.topics} / ${c.acts} (${c.free})`, W);
      }).join(""),
  );
}

if (warnings.length) {
  console.log(`\n${warnings.length} warning(s):`);
  for (const w of warnings) console.log(`  ⚠ ${w}`);
}
if (errors.length) {
  console.log(`\n${errors.length} error(s):`);
  for (const e of errors) console.log(`  ✗ ${e}`);
  process.exit(1);
}
console.log("\n✓ Content is valid.");
