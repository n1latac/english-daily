import type { Content } from "../types";

/**
 * The only entry point for content. Today it serves the stub from ../content-stub;
 * once the real library in /content is ready, change the three imports below.
 */
export async function loadContent(): Promise<Content> {
  const [topics, activities, stages] = await Promise.all([
    import("../content-stub/topics.json"),
    import("../content-stub/activities.json"),
    import("../content-stub/stages.json"),
  ]);
  return {
    topics: topics.default,
    activities: activities.default,
    stages: stages.default,
  } as Content;
}
