// Strings of the account section. Kept out of i18n.ts so they load with the section, not with the app.
import type { UiLang } from "../types";

const S = {
  title: { ru: "Аккаунт", uk: "Акаунт", en: "Account" },
  lead: {
    ru: "Необязательно. Без аккаунта всё работает как сейчас и хранится только в этом браузере. С аккаунтом прогресс сохраняется в облаке и появляется на других твоих устройствах.",
    uk: "Необов'язково. Без акаунта все працює як зараз і зберігається лише в цьому браузері. З акаунтом прогрес зберігається в хмарі й з'являється на інших твоїх пристроях.",
    en: "Optional. Without an account everything works as it does now and stays in this browser. With one, your progress is kept in the cloud and shows up on your other devices.",
  },
  email: { ru: "Почта", uk: "Пошта", en: "Email" },
  send: { ru: "Прислать ссылку для входа", uk: "Надіслати посилання для входу", en: "Email me a sign-in link" },
  sending: { ru: "Отправляю…", uk: "Надсилаю…", en: "Sending…" },
  sent: {
    ru: "Ссылка ушла на {email}. Открой письмо и нажми на ссылку, можно на этом или другом устройстве. Письма нет пару минут — загляни в «Спам».",
    uk: "Посилання надіслано на {email}. Відкрий лист і натисни на посилання, можна на цьому або іншому пристрої. Листа немає кілька хвилин — заглянь у «Спам».",
    en: "The link is on its way to {email}. Open the email and tap the link, on this device or another one. Nothing after a couple of minutes? Check your spam folder.",
  },
  again: { ru: "Другая почта или ещё раз", uk: "Інша пошта або ще раз", en: "Another email, or send again" },
  "err.rate": { ru: "Слишком много писем за короткое время. Попробуй через несколько минут.", uk: "Забагато листів за короткий час. Спробуй за кілька хвилин.", en: "Too many emails in a short time. Try again in a few minutes." },
  "err.send": { ru: "Не получилось отправить письмо: {x}", uk: "Не вдалося надіслати лист: {x}", en: "Couldn't send the email: {x}" },
  "err.link": { ru: "Ссылка устарела или уже использована. Пришли себе новую.", uk: "Посилання застаріло або вже використане. Надішли собі нове.", en: "That link has expired or was already used. Send yourself a new one." },
  signedIn: { ru: "Ты вошёл как {email}", uk: "Ти ввійшов як {email}", en: "Signed in as {email}" },
  "st.syncing": { ru: "Синхронизирую…", uk: "Синхронізую…", en: "Syncing…" },
  "st.synced": { ru: "Синхронизировано", uk: "Синхронізовано", en: "Synced" },
  "st.syncedAt": { ru: "Синхронизировано в {time}", uk: "Синхронізовано о {time}", en: "Synced at {time}" },
  "st.offline": { ru: "Офлайн: изменения сохранены здесь и уйдут, когда появится сеть", uk: "Офлайн: зміни збережено тут, вони підуть, коли з'явиться мережа", en: "Offline: changes are saved here and will go up when you're back online" },
  "st.error": { ru: "Ошибка синхронизации, попробую ещё раз сам", uk: "Помилка синхронізації, спробую ще раз сам", en: "Sync error, will retry on its own" },
  syncNow: { ru: "Синхронизировать", uk: "Синхронізувати", en: "Sync now" },
  signOut: { ru: "Выйти", uk: "Вийти", en: "Sign out" },
  signOutSure: { ru: "Выйти на этом устройстве? Данные останутся и здесь, и в облаке.", uk: "Вийти на цьому пристрої? Дані залишаться і тут, і в хмарі.", en: "Sign out on this device? Your data stays both here and in the cloud." },
  signedOut: { ru: "Ты вышел из аккаунта", uk: "Ти вийшов з акаунта", en: "Signed out" },
  delete: { ru: "Удалить аккаунт", uk: "Видалити акаунт", en: "Delete account" },
  deleteSure: {
    ru: "Удалить аккаунт и все данные в облаке? Это нельзя отменить. На этом устройстве всё останется.",
    uk: "Видалити акаунт і всі дані в хмарі? Це не можна скасувати. На цьому пристрої все залишиться.",
    en: "Delete your account and all data in the cloud? This can't be undone. Everything on this device stays.",
  },
  deleteYes: { ru: "Удалить навсегда", uk: "Видалити назавжди", en: "Delete for good" },
  deleted: { ru: "Аккаунт удалён", uk: "Акаунт видалено", en: "Account deleted" },
  cancel: { ru: "Отмена", uk: "Скасувати", en: "Cancel" },
  "choice.title": { ru: "В облаке другой профиль", uk: "У хмарі інший профіль", en: "The cloud has another profile" },
  "choice.lead": {
    ru: "Профиль на этом устройстве и в аккаунте разный. Какой оставить? Дни занятий и карточки объединятся в любом случае.",
    uk: "Профіль на цьому пристрої й в акаунті різний. Який залишити? Дні занять і картки об'єднаються в будь-якому разі.",
    en: "This device and your account have different profiles. Which one stays? Study days and cards are merged either way.",
  },
  "choice.local": { ru: "С этого устройства", uk: "З цього пристрою", en: "This device's" },
  "choice.remote": { ru: "Из облака", uk: "З хмари", en: "The cloud's" },
  "choice.side": { ru: "{level} → {target}, с {date}, дней занятий: {days}", uk: "{level} → {target}, від {date}, днів занять: {days}", en: "{level} → {target}, since {date}, study days: {days}" },
  where: { ru: "Данные хранятся в Supabase, сервер во Франкфурте (ЕС).", uk: "Дані зберігаються в Supabase, сервер у Франкфурті (ЄС).", en: "Data is kept with Supabase, on a server in Frankfurt (EU)." },
  privacy: { ru: "Что хранится и как удалить", uk: "Що зберігається і як видалити", en: "What is stored and how to delete it" },
  "page.title": { ru: "Вход в аккаунт", uk: "Вхід в акаунт", en: "Sign in" },
  "page.lead": { ru: "Войди, и твой прогресс с других устройств появится здесь.", uk: "Увійди, і твій прогрес з інших пристроїв з'явиться тут.", en: "Sign in and your progress from other devices shows up here." },
  "page.back": { ru: "Начать без аккаунта", uk: "Почати без акаунта", en: "Start without an account" },
  "page.loading": { ru: "Загружаю твои данные…", uk: "Завантажую твої дані…", en: "Loading your data…" },
  "page.empty": { ru: "В аккаунте пока нет профиля. Пройди короткую настройку, и он сохранится в облаке.", uk: "В акаунті поки немає профілю. Пройди коротке налаштування, і він збережеться в хмарі.", en: "Your account has no profile yet. Go through the short setup and it will be saved to the cloud." },
  "page.start": { ru: "К настройке", uk: "До налаштування", en: "Go to setup" },
} satisfies Record<string, Record<UiLang, string>>;

export type AccKey = keyof typeof S;
export const accT = (lang: UiLang) => (k: AccKey, vars: Record<string, string | number> = {}) =>
  S[k][lang].replace(/\{(\w+)\}/g, (_, v) => String(vars[v] ?? ""));
