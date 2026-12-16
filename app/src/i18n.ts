import type { DayKind, L10n, UiLang, WeekendStyle } from "./types";
import { parseKey } from "./engine/date";

// Minimal dictionary for P1-1. Full i18n (all strings, plural rules per locale) is P1-7.
const S = {
  tagline: { ru: "{level} → {target} · {min} мин в день", uk: "{level} → {target} · {min} хв на день", en: "{level} → {target} · {min} min a day" },
  lead: {
    ru: "Твой план английского: задания на каждый день под уровень, цель и время. Всё хранится в этом браузере.",
    uk: "Твій план англійської: завдання на кожен день під рівень, мету і час. Усе зберігається в цьому браузері.",
    en: "Your English plan: daily tasks for your level, goal and time. Everything stays in this browser.",
  },
  "st.day": { ru: "день плана", uk: "день плану", en: "plan day" },
  "st.streak": { ru: "дней подряд", uk: "днів поспіль", en: "day streak" },
  "st.days": { ru: "дней занимался", uk: "днів занять", en: "days studied" },
  "st.hours": { ru: "часов всего", uk: "годин усього", en: "hours total" },
  "st.phrases": { ru: "фраз выучено", uk: "фраз вивчено", en: "phrases learned" },
  "st.best": { ru: "лучшая серия", uk: "найкраща серія", en: "best streak" },
  "st.full": { ru: "дней весь план", uk: "днів увесь план", en: "full days" },
  "tab.today": { ru: "Сегодня", uk: "Сьогодні", en: "Today" },
  "tab.calendar": { ru: "Календарь", uk: "Календар", en: "Calendar" },
  "tab.stats": { ru: "Статистика", uk: "Статистика", en: "Stats" },
  "tab.plan": { ru: "План", uk: "План", en: "Plan" },
  "kind.study": { ru: "Учебный день", uk: "Навчальний день", en: "Study day" },
  "kind.light": { ru: "Лёгкий день", uk: "Легкий день", en: "Light day" },
  "kind.review": { ru: "Повторение и письмо", uk: "Повторення і письмо", en: "Review and writing" },
  "kind.rest": { ru: "Выходной", uk: "Вихідний", en: "Rest day" },
  today: { ru: "Сегодня", uk: "Сьогодні", en: "Today" },
  dayN: { ru: "день {n}", uk: "день {n}", en: "day {n}" },
  min: { ru: "{n} мин", uk: "{n} хв", en: "{n} min" },
  topicWeek: { ru: "Тема недели", uk: "Тема тижня", en: "Topic of the week" },
  prompts: { ru: "Вопросы для разговора", uk: "Питання для розмови", en: "Questions to talk about" },
  "pill.full": { ru: "весь план · {n} мин", uk: "увесь план · {n} хв", en: "all done · {n} min" },
  "pill.none": { ru: "ещё не отмечено", uk: "ще не відмічено", en: "not marked yet" },
  "pill.miss": { ru: "пропуск", uk: "пропуск", en: "missed" },
  "pill.before": { ru: "до старта", uk: "до старту", en: "before start" },
  "pill.rest": { ru: "отдых", uk: "відпочинок", en: "rest" },
  restText: {
    ru: "Сегодня по плану отдых. Можно просто послушать что-нибудь на английском.",
    uk: "Сьогодні за планом відпочинок. Можна просто послухати щось англійською.",
    en: "Rest day. You could still listen to something in English.",
  },
  phrasesLabel: { ru: "Новые фразы дня", uk: "Нові фрази дня", en: "New phrases of the day" },
  noteLabel: { ru: "Заметка", uk: "Нотатка", en: "Note" },
  week: { ru: "Эта неделя", uk: "Цей тиждень", en: "This week" },
  streakPill: { ru: "{n} {days} подряд", uk: "{n} {days} поспіль", en: "{n}-day streak" },
  yearTitle: { ru: "Год плана", uk: "Рік плану", en: "Plan year" },
  yearCaption: { ru: "{n} {days} с занятиями", uk: "{n} {days} із заняттями", en: "{n} {days} with practice" },
  "lg.full": { ru: "весь план", uk: "увесь план", en: "all done" },
  "lg.part": { ru: "частично", uk: "частково", en: "partly" },
  "lg.miss": { ru: "пропуск", uk: "пропуск", en: "missed" },
  "lg.rest": { ru: "отдых", uk: "відпочинок", en: "rest" },
  prevMonth: { ru: "Предыдущий месяц", uk: "Попередній місяць", en: "Previous month" },
  nextMonth: { ru: "Следующий месяц", uk: "Наступний місяць", en: "Next month" },
  pickDay: { ru: "Нажми на день, чтобы увидеть и отметить задания.", uk: "Натисни на день, щоб побачити й відмітити завдання.", en: "Tap a day to see and mark its tasks." },
  byWeek: { ru: "По неделям", uk: "По тижнях", en: "By week" },
  weekOf: { ru: "с {d}", uk: "з {d}", en: "from {d}" },
  byKind: { ru: "Минуты по видам заданий", uk: "Хвилини за видами завдань", en: "Minutes by activity" },
  nothingYet: { ru: "Пока пусто: отметь первое задание на вкладке «Сегодня».", uk: "Поки порожньо: відміть перше завдання на вкладці «Сьогодні».", en: "Nothing yet: mark your first task on the Today tab." },
  stagesTitle: { ru: "Этапы до {target}", uk: "Етапи до {target}", en: "Stages to {target}" },
  stageNow: { ru: "сейчас", uk: "зараз", en: "now" },
  stageRange: { ru: "{from} → {to} · ~{w} нед.", uk: "{from} → {to} · ~{w} тиж.", en: "{from} → {to} · ~{w} wk" },
  planProgress: { ru: "день {n} из ~{total} · цель к {eta}", uk: "день {n} з ~{total} · мета до {eta}", en: "day {n} of ~{total} · target by {eta}" },
  targetReached: { ru: "Цель достигнута — поставь новую в настройках.", uk: "Мету досягнуто — постав нову в налаштуваннях.", en: "Target reached — set a new one in settings." },
  typicalWeek: { ru: "Неделя по плану", uk: "Тиждень за планом", en: "Week by plan" },
  upcomingTopics: { ru: "Темы следующих недель", uk: "Теми наступних тижнів", en: "Upcoming topics" },
  weekN: { ru: "Неделя {n}", uk: "Тиждень {n}", en: "Week {n}" },
  profile: { ru: "Профиль", uk: "Профіль", en: "Profile" },
  profileNote: {
    ru: "Пока это профиль по умолчанию. Настройка появится в онбординге и «Настройках».",
    uk: "Поки це профіль за замовчуванням. Налаштування з'явиться в онбордингу та «Налаштуваннях».",
    en: "This is a default profile for now. Onboarding and Settings will let you change it.",
  },
  "p.level": { ru: "Уровень", uk: "Рівень", en: "Level" },
  "p.minutes": { ru: "Время в день", uk: "Час на день", en: "Time a day" },
  "p.schedule": { ru: "Дни занятий", uk: "Дні занять", en: "Study days" },
  "p.weekend": { ru: "Выходные", uk: "Вихідні", en: "Weekends" },
  "p.goals": { ru: "Цели", uk: "Цілі", en: "Goals" },
  "p.start": { ru: "Старт", uk: "Старт", en: "Start" },
  "ws.same": { ru: "как будни", uk: "як будні", en: "like weekdays" },
  "ws.light": { ru: "лёгкие", uk: "легкі", en: "light" },
  "ws.review": { ru: "повторение и письмо", uk: "повторення і письмо", en: "review and writing" },
  "ws.off": { ru: "без занятий", uk: "без занять", en: "off" },
  reset: { ru: "Сбросить данные", uk: "Скинути дані", en: "Reset data" },
  resetConfirm: {
    ru: "Удалить профиль и все отметки в этом браузере?",
    uk: "Видалити профіль і всі відмітки в цьому браузері?",
    en: "Delete the profile and all marks in this browser?",
  },
  planDay: { ru: "План дня", uk: "План дня", en: "Today's plan" },
  minOf: { ru: "из {n} мин", uk: "з {n} хв", en: "of {n} min" },
  dayDone: { ru: "День засчитан. {n} {days} подряд.", uk: "День зараховано. {n} {days} поспіль.", en: "Day complete. {n}-day streak." },
  streakShort: { ru: "{days} подряд", uk: "{days} поспіль", en: "{days} in a row" },
  streakAria: { ru: "Серия: {n} {days} подряд", uk: "Серія: {n} {days} поспіль", en: "Streak: {n} days in a row" },
  mark: { ru: "Отметить: {x}", uk: "Відмітити: {x}", en: "Mark: {x}" },
  timer: { ru: "Таймер", uk: "Таймер", en: "Timer" },
  more: { ru: "Подробнее", uk: "Докладніше", en: "Details" },
  theme: { ru: "Сменить тему", uk: "Змінити тему", en: "Switch theme" },
  month: { ru: "Месяц", uk: "Місяць", en: "Month" },
  year: { ru: "Год", uk: "Рік", en: "Year" },
  view: { ru: "Вид", uk: "Вигляд", en: "View" },
  calendar: { ru: "Календарь", uk: "Календар", en: "Calendar" },
  yesterday: { ru: "Вчера", uk: "Учора", en: "Yesterday" },
  tomorrow: { ru: "Завтра", uk: "Завтра", en: "Tomorrow" },
  close: { ru: "Закрыть", uk: "Закрити", en: "Close" },
  levelTitle: { ru: "Уровень: {level} → цель {target}", uk: "Рівень: {level} → мета {target}", en: "Level: {level} → target {target}" },
  levelNote: { ru: "Уровень меряем коротким тестом, а не числом дней.", uk: "Рівень міряємо коротким тестом, а не кількістю днів.", en: "Your level comes from a short test, not from the number of days." },
  openPlan: { ru: "Открыть план", uk: "Відкрити план", en: "Open plan" },
  "lg.fullRun": { ru: "весь план; полоса — серия подряд", uk: "увесь план; смуга — серія поспіль", en: "all done; the band is a streak" },
  daysWith: { ru: "{n} {days}", uk: "{n} {days}", en: "{n} {days}" },
  futureDay: { ru: "Этот день ещё впереди.", uk: "Цей день ще попереду.", en: "This day is still ahead." },
  loading: { ru: "Загрузка…", uk: "Завантаження…", en: "Loading…" },
  // ---------- data transfer (P1-6) ----------
  "dt.title": { ru: "Данные", uk: "Дані", en: "Your data" },
  "dt.lead": {
    ru: "Всё хранится только в этом браузере. Скачай копию, чтобы не потерять записи, или перенеси их на телефон.",
    uk: "Усе зберігається лише в цьому браузері. Завантаж копію, щоб не втратити записи, або перенеси їх на телефон.",
    en: "Everything lives only in this browser. Download a copy so nothing gets lost, or move it to your phone.",
  },
  "dt.download": { ru: "Скачать копию", uk: "Завантажити копію", en: "Download a copy" },
  "dt.upload": { ru: "Загрузить копию", uk: "Відкрити копію", en: "Restore a copy" },
  "dt.device": { ru: "Перенести на другое устройство", uk: "Перенести на інший пристрій", en: "Move to another device" },
  "dt.legacy": { ru: "Перенести из старого трекера", uk: "Перенести зі старого трекера", en: "Import the old tracker" },
  "dt.importTitle": { ru: "Импортировать данные?", uk: "Імпортувати дані?", en: "Import data?" },
  "dt.src.backup": { ru: "Копия English Daily", uk: "Копія English Daily", en: "English Daily copy" },
  "dt.src.legacy": { ru: "Старый трекер: уровень A2, цель B2, 60 мин в день", uk: "Старий трекер: рівень A2, мета B2, 60 хв на день", en: "Old tracker: level A2, target B2, 60 min a day" },
  "dt.preview": { ru: "{days} с записями", uk: "{days} із записами", en: "{days} with entries" },
  "dt.period": { ru: "{from} — {to}", uk: "{from} — {to}", en: "{from} – {to}" },
  "dt.previewEmpty": { ru: "Отмеченных дней в копии нет, только профиль.", uk: "Відмічених днів у копії немає, лише профіль.", en: "No marked days in this copy, only the profile." },
  "dt.mode": { ru: "Как загрузить", uk: "Як завантажити", en: "How to import" },
  "dt.replace": { ru: "Заменить", uk: "Замінити", en: "Replace" },
  "dt.merge": { ru: "Объединить", uk: "Об'єднати", en: "Merge" },
  "dt.replaceHint": {
    ru: "Профиль и все дни возьмутся из копии. То, что сейчас в этом браузере ({n} {days}), пропадёт.",
    uk: "Профіль і всі дні візьмуться з копії. Те, що зараз у цьому браузері ({n} {days}), зникне.",
    en: "Profile and all days come from the copy. What this browser has now ({n} {days}) will be gone.",
  },
  "dt.replaceHintEmpty": { ru: "Профиль и все дни возьмутся из копии.", uk: "Профіль і всі дні візьмуться з копії.", en: "Profile and all days come from the copy." },
  "dt.mergeHint": {
    ru: "Профиль останется этот, дни из копии добавятся. Если день есть в обоих местах, отметки и фразы сложатся.",
    uk: "Профіль залишиться цей, дні з копії додадуться. Якщо день є в обох місцях, відмітки й фрази складуться.",
    en: "This profile stays; days from the copy are added. If a day exists on both sides, marks and phrases are combined.",
  },
  "dt.import": { ru: "Импортировать", uk: "Імпортувати", en: "Import" },
  "dt.cancel": { ru: "Не сейчас", uk: "Не зараз", en: "Not now" },
  "dt.err.empty": { ru: "Файл пустой.", uk: "Файл порожній.", en: "The file is empty." },
  "dt.err.notJson": { ru: "Это не файл копии: внутри не JSON.", uk: "Це не файл копії: всередині не JSON.", en: "This isn't a backup file: it isn't JSON." },
  "dt.err.unknownFormat": {
    ru: "Не похоже на копию English Daily или старого трекера.",
    uk: "Не схоже на копію English Daily або старого трекера.",
    en: "This doesn't look like an English Daily or old tracker copy.",
  },
  "dt.err.newerVersion": {
    ru: "Копию сделала более новая версия приложения. Обнови страницу и попробуй ещё раз.",
    uk: "Копію зробила новіша версія застосунку. Онови сторінку й спробуй ще раз.",
    en: "This copy was made by a newer version of the app. Reload the page and try again.",
  },
  "dt.err.badProfile": { ru: "Профиль в копии повреждён.", uk: "Профіль у копії пошкоджено.", en: "The profile in this copy is damaged." },
  "dt.err.read": { ru: "Не получилось прочитать файл.", uk: "Не вдалося прочитати файл.", en: "Couldn't read the file." },
  "dt.errTitle": { ru: "Не получилось", uk: "Не вийшло", en: "That didn't work" },
  "dt.qrTitle": { ru: "На другое устройство", uk: "На інший пристрій", en: "To another device" },
  "dt.qrSub": {
    ru: "Наведи камеру телефона на код. Откроется эта страница и предложит импортировать данные.",
    uk: "Наведи камеру телефона на код. Відкриється ця сторінка й запропонує імпортувати дані.",
    en: "Point your phone's camera at the code. This page opens and offers to import your data.",
  },
  "dt.qrAria": { ru: "QR-код со ссылкой для переноса данных", uk: "QR-код із посиланням для перенесення даних", en: "QR code with a link that carries your data" },
  "dt.qrWait": { ru: "Готовлю код…", uk: "Готую код…", en: "Preparing the code…" },
  "dt.qrTooBig": {
    ru: "Записей уже слишком много для QR-кода. Скачай копию и открой её на телефоне через «Загрузить копию» или отправь себе ссылку.",
    uk: "Записів уже забагато для QR-коду. Завантаж копію й відкрий її на телефоні через «Відкрити копію» або надішли собі посилання.",
    en: "There's too much data for a QR code now. Download a copy and open it on your phone with “Restore a copy”, or send yourself the link.",
  },
  "dt.copyLink": { ru: "Скопировать ссылку", uk: "Скопіювати посилання", en: "Copy link" },
  "dt.copied": { ru: "Ссылка скопирована", uk: "Посилання скопійовано", en: "Link copied" },
  "dt.share": { ru: "Отправить ссылку", uk: "Надіслати посилання", en: "Send link" },
  "dt.linkWarn": {
    ru: "В ссылке все записи и заметки. Отправляй её только себе.",
    uk: "У посиланні всі записи й нотатки. Надсилай його лише собі.",
    en: "The link carries all your entries and notes. Only send it to yourself.",
  },
} satisfies Record<string, L10n>;

export type MsgKey = keyof typeof S;

const LOCALE: Record<UiLang, string> = { ru: "ru-RU", uk: "uk-UA", en: "en-GB" };
const DAY_WORDS: Record<UiLang, Record<string, string>> = {
  ru: { one: "день", few: "дня", many: "дней", other: "дня" },
  uk: { one: "день", few: "дні", many: "днів", other: "дня" },
  en: { one: "day", other: "days" },
};

export function makeT(lang: UiLang) {
  const locale = LOCALE[lang];
  const pr = new Intl.PluralRules(locale);
  const t = (key: MsgKey, vars: Record<string, string | number> = {}) =>
    S[key][lang].replace(/\{(\w+)\}/g, (_, v) => String(vars[v] ?? ""));
  const days = (n: number) => DAY_WORDS[lang][pr.select(n)] ?? DAY_WORDS[lang].other;
  const l = (x: L10n) => x[lang] || x.en || x.ru;
  const fmt = (k: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, opts).format(parseKey(k));
  const dayTitle = (k: string) => fmt(k, { day: "numeric", month: "long", weekday: "long" });
  const weekdayDay = (k: string) => fmt(k, { weekday: "short", day: "numeric" });
  const short = (k: string) => fmt(k, { day: "numeric", month: "short" });
  const monthTitle = (d: Date) => {
    const s = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  // Monday-first weekday names
  const dows = (style: "short" | "long" = "short") =>
    [1, 2, 3, 4, 5, 6, 7].map((i) => new Intl.DateTimeFormat(locale, { weekday: style }).format(new Date(2024, 0, i)));
  const monthShort = (m: number) => new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(2024, m, 1));
  const weekdayShort = (k: string) => fmt(k, { weekday: "short" });
  const weekdayLong = (k: string) => { const s = fmt(k, { weekday: "long" }); return s.charAt(0).toUpperCase() + s.slice(1); };
  const dayMonth = (k: string) => fmt(k, { day: "numeric", month: "long" });
  const monthLong = (m: number) => { const s = new Intl.DateTimeFormat(locale, { month: "long" }).format(new Date(2024, m, 1)); return s.charAt(0).toUpperCase() + s.slice(1); };
  const kind = (k: DayKind) => t(`kind.${k}` as MsgKey);
  const ws = (w: WeekendStyle) => t(`ws.${w}` as MsgKey);
  const hours = (min: number) => (Math.round(min / 6) / 10).toLocaleString(locale);
  return { t, days, l, dayTitle, weekdayDay, weekdayShort, weekdayLong, dayMonth, monthLong, short, monthTitle, dows, monthShort, kind, ws, hours, locale };
}

export type T = ReturnType<typeof makeT>;
