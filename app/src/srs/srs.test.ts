import { describe, expect, it } from "vitest";
import {
  addCard, answer, buildQueue, editCard, emptyDeck, mergeDecks, migrateDeck, newCard, nextDue, nextInterval, norm, parseLines,
  queueInfo, reconcileDay, removeCard, restoreCard, schedule, setPrefs, syncHistory, toAnkiCsv, MAX_INTERVAL, MIN_EASE,
  addCards, splitStarter, starterEntries, type StarterSets,
  type Card, type Deck, type Grade,
} from "./index";

const NOW = "2027-01-04T10:00:00.000Z";
const D = "2027-01-04";

function card(p: Partial<Card> = {}): Card {
  return { ...newCard([], "to get the hang of it", "", D, NOW), ...p };
}
const reviewCard = (interval: number, ease = 2.5) => card({ state: "review", interval, ease, reps: 3, due: D });

describe("SM-2 intervals", () => {
  it("new card: again stays today, hard 1 day, good 2, easy 4", () => {
    const c = card();
    expect(schedule(c, 1, D)).toMatchObject({ state: "learning", due: D, reps: 1 });
    expect(schedule(c, 2, D)).toMatchObject({ state: "review", interval: 1, due: "2027-01-05" });
    expect(schedule(c, 2, D).ease).toBeCloseTo(2.35);
    expect(schedule(c, 3, D)).toMatchObject({ state: "review", interval: 2, due: "2027-01-06", ease: 2.5 });
    expect(schedule(c, 4, D)).toMatchObject({ state: "review", interval: 4, due: "2027-01-08", ease: 2.65 });
  });

  it("review card: good multiplies by ease, hard by 1.2, easy adds a bonus", () => {
    const c = reviewCard(10);
    expect(schedule(c, 2, D)).toMatchObject({ interval: 12, due: "2027-01-16" });
    expect(schedule(c, 3, D)).toMatchObject({ interval: 25, due: "2027-01-29", ease: 2.5 });
    expect(schedule(c, 4, D).interval).toBe(Math.round(10 * 2.5 * 1.3));
    expect(schedule(c, 4, D).ease).toBeCloseTo(2.65);
  });

  it("every grade above again grows the interval by at least a day", () => {
    const c = reviewCard(1, MIN_EASE);
    for (const g of [2, 3, 4] as Grade[]) expect(schedule(c, g, D).interval).toBeGreaterThan(1);
    expect(schedule(c, 2, D).interval).toBeLessThanOrEqual(schedule(c, 3, D).interval);
    expect(schedule(c, 3, D).interval).toBeLessThan(schedule(c, 4, D).interval);
  });

  it("a lapse relearns today, cuts the interval in half and lowers ease", () => {
    const lapsed = schedule(reviewCard(20), 1, D);
    expect(lapsed).toMatchObject({ state: "learning", due: D, lapses: 1, interval: 10 });
    expect(lapsed.ease).toBeCloseTo(2.3);
    // answered right later in the session: back on the schedule at the halved interval
    expect(schedule(lapsed, 3, D)).toMatchObject({ state: "review", interval: 10, due: "2027-01-14" });
  });

  it("a relearned card: hard < good < easy, whatever the old interval", () => {
    for (const old of [1, 2, 3, 6, 20, 90, 400]) {
      const lapsed = schedule(reviewCard(old), 1, D);
      expect(lapsed.state).toBe("learning");
      const [h, g, e] = [2, 3, 4].map((x) => schedule(lapsed, x as Grade, D).interval);
      expect(h).toBeLessThan(g);
      expect(g).toBeLessThan(e);
      expect(h).toBeGreaterThanOrEqual(1);
    }
    // 10 days after the lapse: hard 8, good 10, easy 13
    expect([2, 3, 4].map((g) => nextInterval(schedule(reviewCard(20), 1, D), g as Grade))).toEqual([8, 10, 13]);
  });

  it("ease never drops below the floor and intervals stay capped", () => {
    let c = reviewCard(5, 1.35);
    for (let i = 0; i < 5; i++) c = schedule(schedule(c, 1, D), 2, D);
    expect(c.ease).toBe(MIN_EASE);
    expect(schedule(reviewCard(600), 4, D).interval).toBe(MAX_INTERVAL);
  });

  it("nextInterval previews the buttons", () => {
    expect([1, 2, 3, 4].map((g) => nextInterval(card(), g as Grade))).toEqual([0, 1, 2, 4]);
    expect(nextInterval(reviewCard(10), 3)).toBe(25);
  });
});

describe("phrases → cards", () => {
  it("splits lines and translations, skips blanks and repeats", () => {
    expect(parseLines("I'm running late — я опаздываю\n\n  to figure out = разобраться\nI'm running late.\n- a bullet\nwell-known")).toEqual([
      { front: "I'm running late", back: "я опаздываю", key: "i'm running late" },
      { front: "to figure out", back: "разобраться", key: "to figure out" },
      { front: "a bullet", back: "", key: "a bullet" },
      { front: "well-known", back: "", key: "well-known" },
    ]);
    expect(norm("  It’s   FINE!! ")).toBe("it's fine");
  });

  it("makes cards from a day's text and follows edits of untouched lines", () => {
    let d = reconcileDay(emptyDeck(), D, "I'm runing late\nto put off", NOW);
    expect(d.cards.map((c) => c.front)).toEqual(["I'm runing late", "to put off"]);
    expect(d.cards[0]).toMatchObject({ source: D, state: "new", due: D });
    // typo fixed, translation added: the untouched card follows the text
    d = reconcileDay(d, D, "I'm running late\nto put off — отложить", NOW);
    expect(d.cards.map((c) => [c.front, c.back])).toEqual([["to put off", "отложить"], ["I'm running late", ""]]);
    // same text again: nothing changes (same object)
    expect(reconcileDay(d, D, "I'm running late\nto put off — отложить", NOW)).toBe(d);
  });

  it("keeps reviewed or edited cards when their line is removed", () => {
    let d = reconcileDay(emptyDeck(), D, "a phrase\nanother one", NOW);
    d = answer(d, d.cards[0].id, 3, D, NOW);
    d = editCard(d, d.cards[1].id, { back: "ещё" }, NOW);
    d = reconcileDay(d, D, "", NOW);
    expect(d.cards).toHaveLength(2);
  });

  it("does not duplicate a phrase written on two days, nor bring back a deleted one", () => {
    let d = syncHistory(emptyDeck(), {
      "2027-01-01": { done: {}, minutes: 0, phrases: "to get used to" },
      "2027-01-02": { done: {}, minutes: 0, phrases: "To get used to.\nby the way" },
    }, NOW);
    expect(d.cards.map((c) => c.front)).toEqual(["to get used to", "by the way"]);
    d = removeCard(d, d.cards[1].id);
    d = reconcileDay(d, "2027-01-02", "by the way", NOW);
    expect(d.cards.map((c) => c.front)).toEqual(["to get used to"]);
    // adding it by hand again lifts the deletion
    d = addCard(d, "by the way", "кстати", D, NOW);
    expect(d.cards.map((c) => c.back)).toContain("кстати");
    expect(d.removed).toEqual([]);
  });

  it("ids are stable per phrase and unique", () => {
    const a = reconcileDay(emptyDeck(), D, "hello there", NOW).cards[0].id;
    const b = reconcileDay(emptyDeck(), "2027-02-01", "Hello there!", "x").cards[0].id;
    expect(a).toBe(b);
    const d = addCard(addCard(emptyDeck(), "x y", "", D, NOW), "x  y", "", D, NOW);
    expect(d.cards).toHaveLength(1);
  });

  it("undo puts a deleted card back", () => {
    const d = reconcileDay(emptyDeck(), D, "one", NOW);
    const c = d.cards[0];
    const back = restoreCard(removeCard(d, c.id), c);
    expect(back.cards).toEqual([c]);
    expect(back.removed).toEqual([]);
  });
});

describe("today's queue", () => {
  function deckWith(n: number, extra: Card[] = []): Deck {
    let d = emptyDeck();
    for (let i = 0; i < n; i++) d = { ...d, cards: [...d.cards, newCard(d.cards, `phrase ${i}`, "", D, `2027-01-04T10:00:${String(i).padStart(2, "0")}.000Z`)] };
    return { ...d, cards: [...d.cards, ...extra] };
  }

  it("due reviews first, then new cards up to the daily limit", () => {
    const due = card({ id: "r1", front: "old one", state: "review", interval: 3, due: "2027-01-02" });
    const later = card({ id: "r2", front: "later", state: "review", interval: 3, due: "2027-01-09" });
    const d = deckWith(15, [due, later]);
    const q = buildQueue(d, D);
    expect(q[0].id).toBe("r1");
    expect(q).toHaveLength(1 + 10);
    expect(q.slice(1).map((c) => c.front)).toEqual(Array.from({ length: 10 }, (_, i) => `phrase ${i}`));
    expect(queueInfo(d, D)).toEqual({ due: 1, fresh: 10, total: 11, reviewedToday: 0 });
  });

  it("new cards seen today count against the limit", () => {
    let d = setPrefs(deckWith(6), { newPerDay: 3 });
    expect(buildQueue(d, D)).toHaveLength(3);
    d = answer(d, d.cards[0].id, 3, D, NOW);
    d = answer(d, d.cards[1].id, 1, D, NOW); // again: still in today's queue as learning
    expect(d.log[D]).toEqual({ reviews: 2, fresh: 2 });
    const q = buildQueue(d, D);
    expect(q.map((c) => c.front)).toEqual(["phrase 1", "phrase 2"]);
    // answering the learning card again does not count as new
    d = answer(d, d.cards[1].id, 3, D, NOW);
    expect(d.log[D].fresh).toBe(2);
    // tomorrow the limit starts over; "good" on a new card is 2 days, so those two come back the day after
    expect(buildQueue(d, "2027-01-05").map((c) => c.front)).toEqual(["phrase 2", "phrase 3", "phrase 4"]);
    expect(buildQueue(d, "2027-01-06").map((c) => c.front).slice(0, 2)).toEqual(["phrase 0", "phrase 1"]);
  });

  it("a limit of 0 shows only due cards", () => {
    expect(buildQueue(setPrefs(deckWith(4), { newPerDay: 0 }), D)).toEqual([]);
  });

  it("new cards written for a later day wait for it", () => {
    const d = reconcileDay(emptyDeck(), "2027-01-06", "future me", NOW);
    expect(buildQueue(d, D)).toEqual([]);
    expect(buildQueue(d, "2027-01-06")).toHaveLength(1);
  });

  it("nextDue tells when the next cards come", () => {
    let d = deckWith(0, [card({ id: "r", front: "x", state: "review", interval: 3, due: "2027-01-07" })]);
    expect(nextDue(d, D)).toEqual({ day: "2027-01-07", count: 1 });
    d = deckWith(2, d.cards);
    expect(nextDue(d, D)).toEqual({ day: "2027-01-05", count: 2 });
    expect(nextDue(emptyDeck(), D)).toBeNull();
  });

  it("the answer log keeps about two months", () => {
    let d = deckWith(1);
    d = { ...d, log: { "2026-09-01": { reviews: 5, fresh: 1 }, "2026-12-20": { reviews: 2, fresh: 0 } } };
    d = answer(d, d.cards[0].id, 3, D, NOW);
    expect(Object.keys(d.log).sort()).toEqual(["2026-12-20", D]);
  });
});

describe("storage shape", () => {
  it("migrates nothing, a bare array and v1; refuses newer versions", () => {
    expect(migrateDeck(null, D)).toEqual(emptyDeck());
    const fromArray = migrateDeck([{ front: "hi", back: "привет" }, { front: "" }, 5], D)!;
    expect(fromArray.cards).toHaveLength(1);
    expect(fromArray.cards[0]).toMatchObject({ front: "hi", back: "привет", state: "new", due: D, ease: 2.5 });
    expect(fromArray.version).toBe(1);
    expect(migrateDeck({ version: 2, cards: [] }, D)).toBeNull();
    const d = reconcileDay(emptyDeck(), D, "a\nb", NOW);
    expect(migrateDeck(JSON.parse(JSON.stringify(d)), D)).toEqual(d);
  });

  it("cleans prefs", () => {
    expect(migrateDeck({ version: 1, prefs: { newPerDay: 900, voice: "fr", slow: "yes", mode: "say" } }, D)!.prefs)
      .toEqual({ newPerDay: 100, voice: "en-US", slow: false, mode: "say", autoSpeak: false });
  });

  it("autoSpeak is off for old data, survives a round trip and a sync row", () => {
    expect(emptyDeck().prefs.autoSpeak).toBe(false);
    // a deck saved before the setting existed
    expect(migrateDeck({ version: 1, prefs: { newPerDay: 10, voice: "en-GB", slow: true, mode: "say" } }, D)!.prefs.autoSpeak).toBe(false);
    expect(migrateDeck({ version: 1, prefs: { autoSpeak: "yes" } }, D)!.prefs.autoSpeak).toBe(false);
    const on = setPrefs(emptyDeck(), { autoSpeak: true });
    expect(on.prefs.autoSpeak).toBe(true);
    expect(migrateDeck(JSON.parse(JSON.stringify(on)), D)!.prefs.autoSpeak).toBe(true);
    // the deck row of account sync carries the prefs as they are
    const { removed, log, prefs } = on;
    expect(migrateDeck({ ...emptyDeck(), ...JSON.parse(JSON.stringify({ removed, log, prefs })) }, D)!.prefs.autoSpeak).toBe(true);
  });

  it("merge: newer copy wins, deletions stay deleted unless reviewed since", () => {
    let local = reconcileDay(emptyDeck(), D, "one\ntwo\nthree", NOW);
    let other = local;
    local = editCard(local, local.cards[0].id, { back: "один" }, "2027-01-05T00:00:00.000Z");
    other = editCard(other, other.cards[0].id, { back: "раз" }, "2027-01-04T12:00:00.000Z");
    other = removeCard(other, other.cards[1].id);
    other = addCard(other, "four", "", D, NOW);
    local = answer(local, local.cards[2].id, 3, D, NOW);
    other = removeCard(other, other.cards.find((c) => c.front === "three")!.id);
    const m = mergeDecks(local, other);
    expect(m.cards.map((c) => [c.front, c.back]).sort()).toEqual([["four", ""], ["one", "один"], ["three", ""]]);
    expect(m.prefs).toEqual(local.prefs);
  });
});

describe("Anki CSV", () => {
  it("writes header lines, quotes what needs quoting and adds tags", () => {
    const d = addCard(reconcileDay(emptyDeck(), D, "say \"hi\"; then go — скажи", NOW), "line\nbreak", "", D, NOW, ["work stuff", "it"]);
    expect(toAnkiCsv(d.cards)).toBe([
      "#separator:Semicolon", "#html:false", "#columns:Front;Back;Tags", "#tags column:3",
      '"say ""hi""; then go";скажи;english-daily',
      '"line\nbreak";;english-daily work_stuff it',
      "",
    ].join("\n"));
  });
});

describe("starter sets", () => {
  const sets: StarterSets = { levels: { A2: [
    { en: "By the way,", ru: "Кстати,", uk: "До речі,", example: "By the way, did you see the news?" },
    { en: "Take your time.", ru: "Не торопись.", uk: "Не поспішай.", example: "Take your time." },
    { en: "Never mind.", ru: "Ничего страшного.", uk: "Нічого страшного.", example: "Never mind." },
  ] } };

  it("backs are in the interface language; English falls back to the example", () => {
    expect(starterEntries(sets, "A2", "ru")[1]).toEqual({ front: "Take your time.", back: "Не торопись.", tags: ["starter", "a2"] });
    expect(starterEntries(sets, "A2", "uk")[1].back).toBe("Не поспішай.");
    expect(starterEntries(sets, "A2", "en")[1].back).toBe("Take your time.");
    expect(starterEntries(sets, "C1", "ru")).toEqual([]);
  });

  it("skips phrases already in the deck, whatever the case or end punctuation", () => {
    const deck = addCard(emptyDeck(), "by the way", "кстати", D, NOW);
    const entries = starterEntries(sets, "A2", "ru");
    expect(splitStarter(deck, entries)).toMatchObject({ have: 1, fresh: [{ front: "Take your time." }, { front: "Never mind." }] });
    const next = addCards(deck, entries, D, NOW);
    expect(next.cards.map((c) => c.front)).toEqual(["by the way", "Take your time.", "Never mind."]);
    expect(next.cards[1]).toMatchObject({ state: "new", due: D, tags: ["starter", "a2"], back: "Не торопись." });
    // a second press adds nothing and returns the very same deck
    expect(addCards(next, entries, D, NOW)).toBe(next);
    expect(splitStarter(next, entries)).toMatchObject({ have: 3, fresh: [] });
  });

  it("brings back a phrase that was deleted, and keeps the ids unique", () => {
    let deck = addCards(emptyDeck(), starterEntries(sets, "A2", "ru"), D, NOW);
    deck = removeCard(deck, deck.cards[0].id);
    expect(deck.removed).toContain("by the way");
    deck = addCards(deck, starterEntries(sets, "A2", "ru"), D, NOW);
    expect(deck.removed).not.toContain("by the way");
    expect(deck.cards).toHaveLength(3);
    expect(new Set(deck.cards.map((c) => c.id)).size).toBe(3);
  });
});
