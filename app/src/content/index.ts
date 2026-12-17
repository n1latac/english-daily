import type { Activity, Content, Stage, Topic } from "../types";

/**
 * The only entry point for content: the library in /content at the repo root.
 * Each file is a dynamic import, so Vite puts it in its own chunk and the first
 * screen (and the onboarding's first steps) don't wait for it.
 *
 * content/*.json already has the shape of types.ts (checked by the JSON Schemas in
 * content/schema and by content.test.ts), so the adapter only narrows types:
 * - `goals` is string[] in JSON, `GoalId[] | ["*"]` in types;
 * - topic tags are a closed list in the schema, `string` in types (see TOPIC_TAGS in ../options).
 */
let pending: Promise<Content> | null = null;

export function adaptContent(raw: { topics: unknown; activities: unknown; stages: unknown }): Content {
  return {
    topics: raw.topics as Topic[],
    activities: raw.activities as Activity[],
    stages: raw.stages as Stage[],
  };
}

export function loadContent(): Promise<Content> {
  return (pending ??= Promise.all([
    import("../../../content/topics.json"),
    import("../../../content/activities.json"),
    import("../../../content/stages.json"),
  ]).then(([topics, activities, stages]) =>
    adaptContent({ topics: topics.default, activities: activities.default, stages: stages.default }),
  ).catch((e) => { pending = null; throw e; }));
}

/** Starter phrase sets for the flashcards: only the Phrases screen needs them. */
export function loadPhrases() {
  return import("../../../content/phrases.json").then((m) => m.default);
}

/** Placement test bank (P1-3): only the onboarding and settings need it. */
export function loadPlacementBank() {
  return import("../../../content/placement.json").then((m) => m.default);
}
