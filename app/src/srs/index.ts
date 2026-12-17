// Built-in phrase cards with spaced repetition (P2-3). Pure functions; the screen is screens/PhrasesView.tsx.
export * from "./types";
export * from "./sm2";
export * from "./deck";
export * from "./csv";
export * from "./starter";

/** Plan activities that are «review your phrase cards»: the day shows how many wait and links to the screen. */
export const SRS_ACTIVITIES = ["vocab-anki"];
