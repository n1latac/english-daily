// Friends and groups (P2-6) against a server in memory (friendsServer.ts): nothing goes to the network.
// The feature is behind a flag; the tests turn it on the way the owner does, with the preview switch.
import type { BrowserContext, Page } from "@playwright/test";
import { dayPlan, expect, muteSpeech, at, skipOnboarding, stored, test, TODAY } from "./fixtures";
import { CODE, FriendsServer, uid } from "./friendsServer";

const ME = uid(1), ANNA = uid(2), BORIS = uid(3);

async function prepare(context: BrowserContext, server: FriendsServer, user: string, signedIn: boolean) {
  await server.serve(context, user);
  await context.addInitScript(([session]) => {
    localStorage.setItem("english-daily:friends-preview", "1");
    if (session && !sessionStorage.getItem("seeded")) localStorage.setItem("english-daily:auth", session);
    sessionStorage.setItem("seeded", "1");
  }, [signedIn ? JSON.stringify(server.session(user)) : ""]);
}
const openFriends = async (page: Page) => { await page.getByTestId("nav-friends").click(); await expect(page.getByTestId("friends")).toBeVisible(); };
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("an invite on a new device survives the sign-in and the setup, and both see each other", async ({ page, context }) => {
  const server = new FriendsServer();
  server.add(ANNA, { name: "Аня", streak: 12, today: true, week: 3 });
  const token = server.invite(ANNA);
  await prepare(context, server, ME, false);

  await page.goto(`./#/i/${token}`);
  const inv = page.getByTestId("invite-page");
  await expect(inv.getByRole("heading", { level: 1 })).toHaveText("Аня зовёт учить английский вместе");
  await expect(inv).toContainText("Никогда: почту, заметки");
  await inv.getByTestId("inv-signin").click();
  await page.getByTestId("acc-email").fill("new@example.com");
  await page.getByTestId("acc-send").click();
  await page.getByTestId("acc-code").fill(CODE);
  // the link in that email carries the invite too: it may open in another browser
  expect(server.otp[0].redirect).toContain(`?invite=${token}`);

  // a new learner: the account is empty, and the one button leads to the invite; the setup comes after it
  await expect(page.getByTestId("acc-arrived")).toContainText("Осталось принять приглашение");
  await expect(page.getByRole("link", { name: "К настройке" })).toHaveCount(0);
  await page.getByRole("link", { name: "Открыть приглашение" }).click();
  await expect(inv).toBeVisible();
  await inv.getByTestId("fr-name").fill("me@example.com");
  await inv.getByTestId("inv-accept").click();
  await expect(inv.getByRole("alert")).toContainText("без ссылок");
  await inv.getByTestId("fr-name").fill("Влад");
  await inv.getByTestId("inv-accept").click();
  await expect(inv).toHaveAttribute("data-status", "done");
  await expect(inv.getByRole("heading", { level: 1 })).toHaveText("Теперь вы вместе!");
  await expect(inv.getByTestId("inv-go")).toHaveText("Составить свой план");
  await inv.getByTestId("inv-go").click();
  await page.getByTestId("ob-skip").click();
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await openFriends(page);

  const friend = page.getByTestId("fr-friend");
  await expect(friend).toHaveCount(1);
  await expect(friend).toContainText("Аня");
  await expect(friend).toContainText("Серия: 12 дней");
  await expect(friend).toContainText("Сегодня есть занятие");
  await noSideScroll(page);

  // a day of study goes up as dates and numbers only
  await page.goto("./#today");
  await dayPlan(page).getByTestId("task").first().getByRole("checkbox").check();
  await expect.poll(() => server.people.get(ME)).toMatchObject({ name: "Влад", streak: 1, today: true, days: [TODAY] });
  const sent = server.calls.filter((c) => c.fn === "publish").at(-1)!.body;
  expect(Object.keys(sent).sort()).toEqual(["p_days", "p_offset", "p_streak", "p_until"]);
  // the invite does not come back
  await expect(page.getByTestId("screen-today")).toBeVisible();
});

const LEARNER = { version: 1, id: "cloud", uiLang: "ru", level: "B1", targetLevel: "B2", goals: [], interests: [], minutesPerDay: 30, schedule: [1, 2, 3, 4, 5], weekendStyle: "off", startDate: "2026-11-01", tools: [] };
/** Opens an invite and goes to the sign-in page, which says why it is there. */
async function toSignIn(page: Page, token: string) {
  await page.goto(`./#/i/${token}`);
  await page.getByTestId("inv-signin").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Приглашение ждёт тебя");
}
const askMail = async (page: Page) => {
  await page.getByTestId("acc-email").fill("new@example.com");
  await page.getByTestId("acc-send").click();
  await expect(page.getByTestId("acc-code")).toBeVisible();
};

test("the emailed link, whole way round: another browser, then the same link again", async ({ page, context, browser }) => {
  const server = new FriendsServer();
  server.add(ANNA, { name: "Аня" });
  const token = server.invite(ANNA);
  await prepare(context, server, ME, false);
  await toSignIn(page, token);
  await askMail(page);

  // a browser that has never seen the invite
  const theirs = await browser.newContext({ locale: "ru-RU", timezoneId: "UTC", baseURL: new URL(".", page.url()).href });
  await muteSpeech(theirs);
  await prepare(theirs, server, ME, false);
  const p2 = await theirs.newPage();
  await p2.clock.setFixedTime(at(TODAY));
  await p2.goto(server.emailLink());
  await expect(p2.getByTestId("acc-go")).toHaveText("Открыть приглашение");
  expect(p2.url()).toMatch(/\/english-daily\/#account$/);
  await p2.getByTestId("acc-go").click();
  await p2.getByTestId("fr-name").fill("Влад");
  await p2.getByTestId("inv-accept").click();
  await expect(p2.getByTestId("invite-page")).toHaveAttribute("data-status", "done");
  expect(server.links.size).toBe(1);
  await theirs.close();

  // the first browser opens the used link: what happened, that the invite still waits, and a way on
  await page.goto(server.emailLink());
  await expect(page.getByTestId("acc-note")).toContainText("Ссылка из письма устарела");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Приглашение ждёт тебя");
  await askMail(page);
  await page.getByTestId("acc-code").fill(CODE);
  await page.getByTestId("acc-go").click();
  await expect(page.getByTestId("invite-page")).toHaveAttribute("data-status", "already");
});

test("the emailed link in another tab: the tab with the code follows, and both lead to the invite", async ({ page, context }) => {
  const server = new FriendsServer();
  server.add(ANNA, { name: "Аня" });
  const token = server.invite(ANNA);
  await prepare(context, server, ME, false);
  server.profiles.set(ME, LEARNER);
  await toSignIn(page, token);
  await askMail(page);
  const p2 = await context.newPage();
  await p2.clock.setFixedTime(at(TODAY));
  await p2.goto(server.emailLink());
  await expect(p2.getByTestId("acc-go")).toHaveAttribute("href", `#/i/${token}`);
  await expect(page.getByTestId("acc-go")).toHaveAttribute("href", `#/i/${token}`);
  await p2.close();
  await page.getByTestId("acc-go").click();
  await expect(page.getByTestId("invite-page")).toHaveAttribute("data-status", "ok");
});

test("Google: cancelled, then signed in, with another plan in the cloud; the invite waits through it all", async ({ page, context }) => {
  const server = new FriendsServer();
  server.add(ANNA, { name: "Аня" });
  const token = server.invite(ANNA);
  await prepare(context, server, ME, false);
  server.profiles.set(ME, LEARNER);
  await skipOnboarding(page);
  await toSignIn(page, token);
  server.google = "denied";
  await page.getByTestId("acc-google").click();
  await expect(page.getByTestId("acc-note")).toContainText("Вход не завершился");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Приглашение ждёт тебя");
  server.google = "ok";
  await page.getByTestId("acc-google").click();
  await page.getByTestId("acc-choice-local").click();
  await expect(page.getByTestId("acc-go")).toHaveText("Открыть приглашение");
  await page.getByTestId("acc-go").click();
  await page.getByTestId("fr-name").fill("Влад");
  await page.getByTestId("inv-accept").click();
  await page.getByTestId("inv-go").click();
  await expect(page.getByTestId("fr-friend")).toContainText("Аня");
  // done with: today opens as today, not as the invite
  await page.goto("./#today");
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("screen-today")).toBeVisible();
});

test("an iPhone: copying that is refused says so; the installed app takes a pasted link", async ({ page, context }) => {
  const server = new FriendsServer();
  server.add(ANNA, { name: "Аня" }); server.add(ME, { name: "Влад" });
  const token = server.invite(ANNA);
  await prepare(context, server, ME, true);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15" });
    Object.defineProperty(navigator, "standalone", { get: () => true });
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    const w = window as unknown as { copyOk: boolean };
    w.copyOk = false;
    navigator.clipboard.writeText = async () => { if (!w.copyOk) throw new DOMException("no", "NotAllowedError"); };
    document.execCommand = () => false;
  });
  await skipOnboarding(page);
  await openFriends(page);
  await page.getByTestId("fr-invite-open").click();
  await page.getByTestId("fr-copy").click();
  await expect(page.getByTestId("fr-invite").getByRole("alert")).toContainText("Ссылка выделена");
  expect(await page.getByTestId("fr-link").evaluate((e: HTMLInputElement) => e.selectionEnd! - e.selectionStart! === e.value.length)).toBe(true);
  await page.evaluate(() => { (window as unknown as { copyOk: boolean }).copyOk = true; });
  await page.getByTestId("fr-copy").click();
  await expect(page.getByTestId("fr-invite").getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const paste = page.getByTestId("fr-paste");
  await paste.getByTestId("fr-paste-in").fill("https://example.com/");
  await paste.getByRole("button").click();
  await expect(paste.getByRole("alert")).toContainText("нет приглашения");
  await paste.getByTestId("fr-paste-in").fill(`Давай вместе https://n1latac.github.io/english-daily/#/i/${token}`);
  await paste.getByRole("button").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Аня зовёт учить английский вместе");
});

test("the link from the email opens in another browser: the invite is there", async ({ page, context }) => {
  const server = new FriendsServer();
  server.add(ANNA, { name: "Аня" });
  const token = server.invite(ANNA);
  await prepare(context, server, ME, false);
  server.profiles.set(ME, LEARNER);
  const s = server.session(ME);
  await page.goto(`./?invite=${token}#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_in=3600&token_type=bearer&type=magiclink`);
  expect(page.url()).not.toContain("invite=");
  await page.getByTestId("acc-go").click();
  await expect(page.getByTestId("invite-page")).toHaveAttribute("data-status", "ok");
  await page.getByTestId("inv-no").click();
  await expect(page.getByTestId("screen-today")).toBeVisible();
  expect(server.calls.some((c) => c.fn === "invite_accept")).toBe(false);
});

test("expired, revoked, own and already-friends links say so plainly", async ({ page, context }) => {
  const server = new FriendsServer();
  server.add(ANNA, { name: "Аня" }); server.add(BORIS, { name: "Боря" }); server.add(ME, { name: "Влад" });
  server.befriend(ME, BORIS);
  await prepare(context, server, ME, true);
  await skipOnboarding(page);
  const see = async (token: string, status: string, text: string) => {
    await page.goto(`./#/i/${token}`);
    await expect(page.getByTestId("invite-page")).toHaveAttribute("data-status", status);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(text);
    await expect(page.getByTestId("inv-accept")).toHaveCount(0);
  };
  await see(server.invite(ANNA, null, "expired"), "expired", "Приглашение устарело");
  await expect(page.getByTestId("invite-page")).not.toContainText("Аня");
  await see(server.invite(ANNA, null, "gone"), "gone", "Приглашение не работает");
  await see(server.invite(ME), "own", "Это твоя ссылка");
  await see(server.invite(BORIS), "already", "Вы уже друзья: Боря");
  await page.getByTestId("inv-go").click();
  await expect(page.getByTestId("fr-friend")).toContainText("Боря");
});

test("off by default: what friends will see comes first; then a link, copied and revoked", async ({ page, context }) => {
  const server = new FriendsServer();
  await prepare(context, server, ME, true);
  await skipOnboarding(page);
  await openFriends(page);
  await expect(page.getByTestId("fr-intro")).toContainText("Пока ты никого не позовёшь, тебя никто не видит");
  expect(server.people.size).toBe(0);
  await page.getByTestId("fr-name").fill("Влад");
  await page.getByTestId("fr-start").click();
  const link = page.getByTestId("fr-link");
  await expect(link).toHaveValue(/\/english-daily\/#\/i\/tok\d+$/);
  await expect(page.getByTestId("fr-invite")).toContainText("Действует до 23 декабря");
  const token = (await link.inputValue()).split("/").at(-1)!;
  expect(server.invites.get(token)?.state).toBe("ok");
  // the learner's days went up before the first look at the list: no «quiet for now» in between
  const order = server.calls.map((c) => c.fn), named = order.indexOf("save_name");
  expect(order.slice(named).indexOf("publish")).toBeGreaterThan(0);
  expect(order.slice(named).indexOf("publish")).toBeLessThan(order.slice(named).indexOf("overview"));
  await page.getByTestId("fr-revoke").click();
  await expect(page.getByTestId("fr-invite")).toHaveCount(0);
  expect(server.invites.get(token)?.state).toBe("gone");
  await noSideScroll(page);
});

test("remove a friend, block another, unblock, turn it all off", async ({ page, context }) => {
  const server = new FriendsServer();
  server.add(ME, { name: "Влад" }); server.add(ANNA, { name: "Аня" }); server.add(BORIS, { name: "Боря" });
  server.befriend(ME, ANNA); server.befriend(ME, BORIS);
  await prepare(context, server, ME, true);
  await skipOnboarding(page);
  await openFriends(page);
  const row = (name: string) => page.getByTestId("fr-friend").filter({ hasText: name });
  await row("Аня").getByTestId("fr-more").click();
  await page.getByTestId("fr-remove").click();
  await expect(page.getByTestId("fr-person")).toContainText("Аня не получит уведомления");
  await page.getByTestId("fr-yes").click();
  await expect(row("Аня")).toHaveCount(0);
  expect([...server.links]).toEqual([[ME, BORIS].sort().join()]);
  await row("Боря").getByTestId("fr-more").click();
  await page.getByTestId("fr-block").click();
  await page.getByTestId("fr-yes").click();
  await expect(page.getByTestId("fr-friend")).toHaveCount(0);
  const rest = page.getByTestId("fr-rest");
  await rest.locator("summary").click();
  await expect(rest).toContainText("Боря");
  await rest.getByRole("button", { name: "Разблокировать" }).click();
  await expect(rest).not.toContainText("Боря");
  await rest.getByTestId("fr-off").click();
  await rest.getByTestId("fr-yes").click();
  await expect(page.getByTestId("fr-intro")).toBeVisible();
  expect(server.people.has(ME)).toBe(false);
  // off means off: study after that sends nothing
  const before = server.calls.length;
  await page.goto("./#today");
  await dayPlan(page).getByTestId("task").first().getByRole("checkbox").check();
  await page.waitForTimeout(4500);
  expect(server.calls.slice(before).filter((c) => c.fn === "publish" && server.people.has(c.user!))).toEqual([]);
  expect((await stored(page)).history[TODAY]).toBeTruthy();
});

test("a group: create, invite, a second person joins and reacts, the dot tells, the creator removes them", async ({ page, context, browser }) => {
  const server = new FriendsServer();
  server.add(ME, { name: "Влад" }); server.add(ANNA, { name: "Аня", days: [TODAY], today: true, streak: 3, week: 1 });
  await prepare(context, server, ME, true);
  await skipOnboarding(page);
  await openFriends(page);
  await page.getByTestId("fr-group-new").click();
  await page.getByTestId("fr-group-name").fill("Декабрь вместе");
  await page.getByTestId("fr-group-make").click();
  const url = await page.getByTestId("fr-link").inputValue();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("fr-group")).toContainText("День 1 из 30");

  // the second person, in a browser of their own
  const theirs = await browser.newContext({ locale: "ru-RU", timezoneId: "UTC", baseURL: new URL(".", page.url()).href });
  await muteSpeech(theirs);
  await prepare(theirs, server, ANNA, true);
  const p2 = await theirs.newPage();
  await p2.clock.setFixedTime(at(TODAY));
  await skipOnboarding(p2);
  server.add(ANNA, { name: "Аня", days: [TODAY], today: true, streak: 3, week: 1 });
  await p2.goto(`./${new URL(url).hash}`);
  await expect(p2.getByRole("heading", { level: 1 })).toHaveText("Влад зовёт в группу «Декабрь вместе»");
  await p2.getByTestId("inv-accept").click();
  await p2.getByTestId("inv-go").click();
  await expect(p2.getByTestId("fr-member")).toHaveCount(2);
  const me = p2.getByTestId("fr-member").filter({ hasText: "Влад" });
  await me.getByTestId("fr-react").click();
  await p2.getByTestId("fr-k-flame").click();
  await expect(me.getByTestId("fr-react")).toHaveAccessibleName(/Так держать/);
  await theirs.close();

  // back here: a dot on the header, the reaction, and no dot once it has been seen
  // (the list is read at most once a minute, and the clock stands still in the tests)
  await page.clock.setFixedTime(at(TODAY).getTime() + 5 * 60_000);
  await page.goto("./#today");
  await page.reload();
  await expect(page.getByTestId("friends-dot")).toBeVisible();
  await openFriends(page);
  await expect(page.getByTestId("fr-got")).toContainText("Аня");
  await expect(page.getByTestId("fr-got")).toContainText("Так держать");
  await expect.poll(() => server.reactions[0].seen).toBe(true);
  await page.goto("./#today");
  await expect(page.getByTestId("friends-dot")).toHaveCount(0);

  await openFriends(page);
  await page.getByTestId("fr-member").filter({ hasText: "Аня" }).getByTestId("fr-more").click();
  await page.getByTestId("fr-kick").click();
  await page.getByTestId("fr-yes").click();
  await expect(page.getByTestId("fr-member")).toHaveCount(1);
  await page.getByTestId("fr-group-end").click();
  await page.getByTestId("fr-yes").click();
  await expect(page.getByTestId("fr-group")).toHaveCount(0);
  expect(server.groups).toEqual([]);
});

test("offline shows the last list; without the SQL the rest of the app works", async ({ page, context }) => {
  const server = new FriendsServer();
  server.add(ME, { name: "Влад" }); server.add(ANNA, { name: "Аня", streak: 5 }); server.befriend(ME, ANNA);
  await prepare(context, server, ME, true);
  await skipOnboarding(page);
  await openFriends(page);
  await expect(page.getByTestId("fr-friend")).toHaveCount(1);
  server.down = true;
  await page.goto("./#today");
  await openFriends(page);
  await expect(page.getByTestId("fr-note")).toContainText("Нет связи. Вот что было");
  await expect(page.getByTestId("fr-friend")).toContainText("Аня");
  server.down = false; server.missing = true;
  await page.goto("./#today");
  await page.reload();
  await openFriends(page);
  await expect(page.getByTestId("fr-note")).toHaveAttribute("data-fail", "missing");
  await page.goto("./#today");
  await expect(dayPlan(page).getByTestId("task").first()).toBeVisible();
});

test("signed out: the way in leads back to friends; signing out leaves no names on the device", async ({ page, context }) => {
  const server = new FriendsServer();
  server.add(ME, { name: "Влад" }); server.add(ANNA, { name: "Аня" }); server.befriend(ME, ANNA);
  await prepare(context, server, ME, false);
  await skipOnboarding(page);
  await openFriends(page);
  await page.getByTestId("fr-signin").click();
  await page.getByTestId("acc-email").fill("me@example.com");
  await page.getByTestId("acc-send").click();
  await page.getByTestId("acc-code").fill(CODE);
  await page.getByTestId("acc-go").click();
  await expect(page.getByTestId("fr-friend")).toContainText("Аня");
  await page.goto("./#settings");
  await page.getByTestId("acc-signout").click();
  await page.getByTestId("acc-signout-yes").click();
  await expect(page.getByTestId("acc-open")).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("english-daily:friends"))).toBeNull();
});

test("the flag is off: no button, no screen, an invite link just opens the app", async ({ page }) => {
  test.skip(process.env.VITE_FRIENDS === "1", "a build with friends on");
  await skipOnboarding(page);
  if (await page.getByTestId("nav-friends").count()) test.skip(true, "friends are on in this build");
  await page.goto("./#friends");
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await page.goto("./#/i/tok0000000000000000001");
  await expect(page.getByTestId("invite-page")).toHaveCount(0);
  // the owner's switch
  await page.goto("./#friends-on");
  await expect(page.getByTestId("friends")).toBeVisible();
  await page.goto("./#friends-off");
  await expect(page.getByTestId("nav-friends")).toHaveCount(0);
});

test("the privacy title is one long word and still fits a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("./#privacy");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Конфиденциальность");
  await noSideScroll(page);
});
