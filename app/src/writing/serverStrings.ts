// Texts of the free check on our server. Loaded with the writing screen, not with the app (i18n.ts).
import type { UiLang } from "../types";

const S = {
  "p.proxy": { ru: "ИИ", uk: "ШІ", en: "AI" },
  "p.claude": { ru: "Свой ключ", uk: "Свій ключ", en: "Own key" },
  hint: {
    ru: "Бесплатно для тех, кто вошёл: объяснения на твоём языке, уровень текста и полезные фразы. Текст уходит через сервер English Daily в Anthropic (модель Claude). Сервер его не хранит.",
    uk: "Безкоштовно для тих, хто ввійшов: пояснення твоєю мовою, рівень тексту й корисні фрази. Текст іде через сервер English Daily до Anthropic (модель Claude). Сервер його не зберігає.",
    en: "Free for signed-in learners: explanations in your language, the text's level and useful phrases. The text goes through the English Daily server to Anthropic (the Claude model). Our server does not keep it.",
  },
  left: { ru: "Бесплатных проверок сегодня: {n} из {of}", uk: "Безкоштовних перевірок сьогодні: {n} з {of}", en: "Free checks today: {n} of {of}" },
  signin: { ru: "Войди в аккаунт, и текст бесплатно проверит ИИ. Или выбери другой способ.", uk: "Увійди в акаунт, і текст безкоштовно перевірить ШІ. Або обери інший спосіб.", en: "Sign in and AI will check your text for free. Or pick another way." },
  daily: { ru: "Бесплатные проверки на сегодня закончились. Новые будут {when}. Текст сохранён.", uk: "Безкоштовні перевірки на сьогодні закінчилися. Нові будуть {when}. Текст збережено.", en: "You have used today's free checks. New ones come {when}. Your text is saved." },
  full: { ru: "Сегодня слишком много желающих. Бесплатные проверки вернутся {when}. Текст сохранён.", uk: "Сьогодні забагато охочих. Безкоштовні перевірки повернуться {when}. Текст збережено.", en: "Too many people are checking texts today. Free checks are back {when}. Your text is saved." },
  setup: { ru: "Бесплатная проверка пока не работает: сервис ещё настраивают. Текст сохранён.", uk: "Безкоштовна перевірка поки не працює: сервіс ще налаштовують. Текст збережено.", en: "The free check isn't available yet: the service is still being set up. Your text is saved." },
  refused: { ru: "Этот текст ИИ проверить не может. Измени его или выбери другой способ.", uk: "Цей текст ШІ перевірити не може. Зміни його або обери інший спосіб.", en: "AI can't check this text. Change it or pick another way." },
  goSignin: { ru: "Войти", uk: "Увійти", en: "Sign in" },
  goLt: { ru: "Проверить в LanguageTool", uk: "Перевірити в LanguageTool", en: "Check with LanguageTool" },
  goKey: { ru: "Проверить своим ключом", uk: "Перевірити своїм ключем", en: "Check with my key" },
  addKey: { ru: "Добавить свой ключ", uk: "Додати свій ключ", en: "Add my own key" },
  at: { ru: "в {time}", uk: "о {time}", en: "at {time}" },
  tomorrow: { ru: "завтра в {time}", uk: "завтра о {time}", en: "tomorrow at {time}" },
  soon: { ru: "завтра", uk: "завтра", en: "tomorrow" },
} satisfies Record<string, Record<UiLang, string>>;

export type ServerKey = keyof typeof S;
export const SERVER_KEYS = Object.keys(S) as ServerKey[];
export const serverText = (lang: UiLang, k: ServerKey, vars: Record<string, string | number> = {}) =>
  S[k][lang].replace(/\{(\w+)\}/g, (_, v: string) => String(vars[v] ?? ""));

const LOCALE: Record<UiLang, string> = { ru: "ru-RU", uk: "uk-UA", en: "en-GB" };
/** When the limit resets, on the learner's own clock. */
export function resetText(lang: UiLang, resetAt?: string, now = new Date()): string {
  const at = resetAt ? new Date(resetAt) : null;
  if (!at || Number.isNaN(at.getTime())) return serverText(lang, "soon");
  const time = new Intl.DateTimeFormat(LOCALE[lang], { hour: "2-digit", minute: "2-digit" }).format(at);
  return serverText(lang, at.toDateString() === now.toDateString() ? "at" : "tomorrow", { time });
}
