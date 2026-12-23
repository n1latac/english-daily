// Texts of the AI conversation. Kept out of i18n.ts so they load with the screen, not with the app.
import type { UiLang } from "../types";

const S = {
  title: { ru: "Разговор", uk: "Розмова", en: "Conversation" },
  lead: {
    ru: "Поболтай по-английски на своём уровне ({level}). До {n} ответов, а в конце короткий разбор.",
    uk: "Побалакай англійською на своєму рівні ({level}). До {n} відповідей, а в кінці короткий розбір.",
    en: "Chat in English at your level ({level}). Up to {n} answers, then a short review.",
  },
  back: { ru: "Назад", uk: "Назад", en: "Back" },
  // ---- start ----
  pick: { ru: "С чего начнём?", uk: "З чого почнемо?", en: "Where shall we start?" },
  "s.topic": { ru: "Тема недели", uk: "Тема тижня", en: "This week's topic" },
  "s.smalltalk": { ru: "Новый коллега", uk: "Новий колега", en: "A new colleague" },
  "s.cafe": { ru: "В кафе", uk: "У кафе", en: "At a café" },
  "s.hotel": { ru: "Заселение в отель", uk: "Заселення в готель", en: "Hotel check-in" },
  "s.interview": { ru: "Собеседование", uk: "Співбесіда", en: "Job interview" },
  "s.free": { ru: "О чём хочешь", uk: "Про що хочеш", en: "Anything you like" },
  "d.topic": { ru: "Вопросы по теме, один за другим", uk: "Запитання за темою, одне за одним", en: "Questions on the topic, one by one" },
  "d.smalltalk": { ru: "Лёгкая болтовня на офисной кухне", uk: "Легка балачка на офісній кухні", en: "Small talk in the office kitchen" },
  "d.cafe": { ru: "Сделай заказ и попроси счёт", uk: "Зроби замовлення й попроси рахунок", en: "Order something and ask for the bill" },
  "d.hotel": { ru: "Получи ключ и реши проблему с номером", uk: "Отримай ключ і розв'яжи проблему з номером", en: "Get your key and sort out a problem with the room" },
  "d.interview": { ru: "Расскажи о себе и своей работе", uk: "Розкажи про себе й свою роботу", en: "Talk about yourself and your work" },
  "d.free": { ru: "Тему выбираешь ты", uk: "Тему обираєш ти", en: "You choose the subject" },
  left: { ru: "Бесплатных разговоров сегодня: {n} из {of}", uk: "Безкоштовних розмов сьогодні: {n} з {of}", en: "Free conversations today: {n} of {of}" },
  ownKey: { ru: "Работает на твоём ключе Anthropic", uk: "Працює на твоєму ключі Anthropic", en: "Running on your own Anthropic key" },
  useKey: { ru: "Взять свой ключ", uk: "Взяти свій ключ", en: "Use my own key" },
  useServer: { ru: "Вернуться к бесплатным", uk: "Повернутися до безкоштовних", en: "Back to the free ones" },
  aloud: { ru: "Читать ответы вслух", uk: "Читати відповіді вголос", en: "Read replies aloud" },
  aloudHint: { ru: "Выключено: можно нажать на динамик у нужной реплики.", uk: "Вимкнено: можна натиснути на динамік біля потрібної репліки.", en: "Off: tap the speaker next to a line when you want to hear it." },
  aloudOnHint: { ru: "Каждая новая реплика прозвучит сама.", uk: "Кожна нова репліка прозвучить сама.", en: "Every new line is read out on its own." },
  about: {
    ru: "Собеседник — нейросеть Claude, она может ошибаться. Твои реплики уходят в Anthropic, чтобы она ответила. Не пиши личное: адреса, пароли, документы. Сам разговор хранится только на этом устройстве.",
    uk: "Співрозмовник — нейромережа Claude, вона може помилятися. Твої репліки йдуть до Anthropic, щоб вона відповіла. Не пиши особисте: адреси, паролі, документи. Сама розмова зберігається лише на цьому пристрої.",
    en: "Your partner is Claude, an AI, and it can be wrong. Your lines go to Anthropic so it can answer. Keep private things out: addresses, passwords, documents. The conversation itself stays on this device only.",
  },
  more: { ru: "Подробнее", uk: "Докладніше", en: "More" },
  lastReview: { ru: "Прошлый разбор", uk: "Попередній розбір", en: "Last review" },
  // ---- the conversation ----
  opening: { ru: "Собеседник подходит…", uk: "Співрозмовник підходить…", en: "Your partner is on the way…" },
  thinking: { ru: "Собеседник думает…", uk: "Співрозмовник думає…", en: "Your partner is thinking…" },
  progress: { ru: "Ответов: {n} из {of}", uk: "Відповідей: {n} з {of}", en: "Answers: {n} of {of}" },
  partner: { ru: "Собеседник", uk: "Співрозмовник", en: "Partner" },
  you: { ru: "Ты", uk: "Ти", en: "You" },
  log: { ru: "Разговор", uk: "Розмова", en: "Conversation" },
  input: { ru: "Твой ответ по-английски", uk: "Твоя відповідь англійською", en: "Your answer in English" },
  placeholder: { ru: "По-английски…", uk: "Англійською…", en: "Answer in English…" },
  send: { ru: "Отправить", uk: "Надіслати", en: "Send" },
  hint: { ru: "Как начать?", uk: "Як почати?", en: "How to begin?" },
  hintUse: { ru: "Начать с «{x}»", uk: "Почати з «{x}»", en: "Begin with “{x}”" },
  listen: { ru: "Послушать: {x}", uk: "Послухати: {x}", en: "Listen: {x}" },
  finish: { ru: "Закончить", uk: "Закінчити", en: "Finish" },
  leave: { ru: "Выйти", uk: "Вийти", en: "Leave" },
  ended: { ru: "Разговор окончен. Посмотрим, что получилось?", uk: "Розмову закінчено. Подивимося, що вийшло?", en: "That's the end. Shall we see how it went?" },
  toReview: { ru: "Показать разбор", uk: "Показати розбір", en: "Show the review" },
  reviewing: { ru: "Собираю разбор…", uk: "Збираю розбір…", en: "Putting the review together…" },
  noReview: { ru: "Закончить без разбора", uk: "Закінчити без розбору", en: "Finish without a review" },
  // ---- voice ----
  mic: { ru: "Сказать голосом", uk: "Сказати голосом", en: "Say it" },
  micStop: { ru: "Хватит, записал", uk: "Досить, записано", en: "Stop listening" },
  micOn: { ru: "Слушаю. Говори по-английски", uk: "Слухаю. Говори англійською", en: "Listening. Speak English" },
  micAsk: {
    ru: "Речь распознаёт твой браузер. Для этого он может отправить звук своему разработчику, например Google или Apple. English Daily звук не получает. Текст сначала появится в поле, его можно поправить.",
    uk: "Мовлення розпізнає твій браузер. Для цього він може надіслати звук своєму розробнику, наприклад Google чи Apple. English Daily звук не отримує. Текст спершу з'явиться в полі, його можна виправити.",
    en: "Your browser recognises the speech. To do that it may send the audio to its maker, such as Google or Apple. English Daily never gets the audio. The text appears in the box first, so you can correct it.",
  },
  micYes: { ru: "Понятно, включить", uk: "Зрозуміло, увімкнути", en: "Got it, turn it on" },
  micNo: { ru: "Не сейчас", uk: "Не зараз", en: "Not now" },
  "mic.denied": { ru: "Браузер не пускает к микрофону. Разреши доступ в настройках сайта или ответь текстом.", uk: "Браузер не пускає до мікрофона. Дозволь доступ у налаштуваннях сайту або відповідай текстом.", en: "The browser blocks the microphone. Allow it in the site settings, or type your answer." },
  "mic.service": { ru: "Здесь браузер не умеет распознавать речь. Нажми микрофон на клавиатуре телефона или ответь текстом.", uk: "Тут браузер не вміє розпізнавати мовлення. Натисни мікрофон на клавіатурі телефона або відповідай текстом.", en: "The browser can't recognise speech here. Tap the microphone on your phone's keyboard, or type your answer." },
  "mic.none": { ru: "Ничего не слышно. Попробуй ещё раз или ответь текстом.", uk: "Нічого не чути. Спробуй ще раз або відповідай текстом.", en: "I couldn't hear anything. Try again, or type your answer." },
  "mic.fail": { ru: "Распознать речь не получилось. Ответь текстом.", uk: "Розпізнати мовлення не вдалося. Відповідай текстом.", en: "Speech recognition didn't work. Type your answer instead." },
  // ---- what went wrong and what to do ----
  retry: { ru: "Попробовать ещё раз", uk: "Спробувати ще раз", en: "Try again" },
  rewrite: { ru: "Изменить ответ", uk: "Змінити відповідь", en: "Change my answer" },
  signIn: { ru: "Войти", uk: "Увійти", en: "Sign in" },
  again: { ru: "Начать новый", uk: "Почати нову", en: "Start a new one" },
  "e.offline": { ru: "Нет сети. Разговор сохранён, продолжим, когда она появится.", uk: "Немає мережі. Розмову збережено, продовжимо, коли вона з'явиться.", en: "You're offline. The conversation is saved; we'll go on when you're back." },
  "e.network": { ru: "Не получилось связаться с собеседником. Проверь сеть и попробуй ещё раз.", uk: "Не вдалося зв'язатися зі співрозмовником. Перевір мережу й спробуй ще раз.", en: "Couldn't reach your partner. Check the connection and try again." },
  "e.busy": { ru: "Собеседник не смог ответить. Обычно помогает попробовать ещё раз.", uk: "Співрозмовник не зміг відповісти. Зазвичай допомагає спробувати ще раз.", en: "Your partner couldn't answer. Trying again usually helps." },
  "e.tooLong": { ru: "Реплика слишком длинная. Скажи короче.", uk: "Репліка задовга. Скажи коротше.", en: "That line is too long. Say it shorter." },
  "e.refused": { ru: "На это собеседник ответить не может. Скажи по-другому или смени тему.", uk: "На це співрозмовник відповісти не може. Скажи інакше або зміни тему.", en: "Your partner can't answer that. Put it another way or change the subject." },
  "e.auth": { ru: "Нужно войти ещё раз: вход устарел.", uk: "Потрібно ввійти ще раз: вхід застарів.", en: "Your sign-in has expired. Please sign in again." },
  "e.daily": { ru: "На сегодня бесплатные разговоры закончились. Новые появятся {when}.", uk: "На сьогодні безкоштовні розмови закінчилися. Нові з'являться {when}.", en: "That's all the free conversations for today. New ones arrive {when}." },
  "e.full": { ru: "Сегодня желающих поговорить больше, чем мест. Бесплатные разговоры вернутся {when}.", uk: "Сьогодні охочих поговорити більше, ніж місць. Безкоштовні розмови повернуться {when}.", en: "Too many people are talking today. Free conversations are back {when}." },
  "e.over": { ru: "Ответы в этом разговоре закончились. Можно посмотреть разбор.", uk: "Відповіді в цій розмові закінчилися. Можна переглянути розбір.", en: "This conversation has no answers left. You can see the review." },
  "e.gone": { ru: "Этот разговор начался слишком давно, продолжить его нельзя.", uk: "Ця розмова почалася надто давно, продовжити її не можна.", en: "This conversation started too long ago to go on." },
  "e.setup": { ru: "Бесплатные разговоры пока не работают: сервис ещё настраивают.", uk: "Безкоштовні розмови поки не працюють: сервіс ще налаштовують.", en: "Free conversations aren't available yet: the service is still being set up." },
  "e.key": { ru: "Anthropic не принимает этот ключ. Проверь его или вставь другой.", uk: "Anthropic не приймає цей ключ. Перевір його або встав інший.", en: "Anthropic doesn't accept this key. Check it or paste another one." },
  "e.credit": { ru: "Anthropic не выполнил запрос. Чаще всего на счёте ключа закончились деньги: проверь баланс в консоли Anthropic.", uk: "Anthropic не виконав запит. Найчастіше на рахунку ключа закінчилися гроші: перевір баланс у консолі Anthropic.", en: "Anthropic turned the request down. Usually the key's account is out of credit: check the balance in the Anthropic console." },
  whenAt: { ru: "в {time}", uk: "о {time}", en: "at {time}" },
  whenTomorrow: { ru: "завтра в {time}", uk: "завтра о {time}", en: "tomorrow at {time}" },
  whenSoon: { ru: "завтра", uk: "завтра", en: "tomorrow" },
  // ---- no way to talk yet ----
  "g.signTitle": { ru: "Войди, чтобы поговорить", uk: "Увійди, щоб поговорити", en: "Sign in to talk" },
  "g.sign": { ru: "С аккаунтом каждый день доступно несколько бесплатных разговоров. Прогресс заодно сохранится в облаке.", uk: "З акаунтом щодня доступно кілька безкоштовних розмов. Прогрес заразом збережеться в хмарі.", en: "An account gives you a few free conversations every day, and keeps your progress in the cloud too." },
  "g.keyTitle": { ru: "Нужен свой ключ", uk: "Потрібен свій ключ", en: "You need your own key" },
  "g.key": { ru: "Бесплатных разговоров пока нет, но с ключом Anthropic всё работает уже сейчас.", uk: "Безкоштовних розмов поки немає, але з ключем Anthropic усе працює вже зараз.", en: "There are no free conversations yet, but with an Anthropic key it all works right now." },
  "k.title": { ru: "Свой ключ Anthropic", uk: "Свій ключ Anthropic", en: "Your own Anthropic key" },
  "k.text": {
    ru: "Без дневного лимита, платишь Anthropic напрямую: на модели Haiku разговор стоит около цента или меньше. Ключ хранится только в этом браузере.",
    uk: "Без денного ліміту, платиш Anthropic напряму: на моделі Haiku розмова коштує близько цента або менше. Ключ зберігається лише в цьому браузері.",
    en: "No daily limit; you pay Anthropic directly. On the Haiku model a conversation costs about a cent or less. The key stays in this browser only.",
  },
  "k.label": { ru: "Ключ API", uk: "Ключ API", en: "API key" },
  "k.save": { ru: "Сохранить ключ", uk: "Зберегти ключ", en: "Save key" },
  "k.get": { ru: "Где взять ключ", uk: "Де взяти ключ", en: "Where to get a key" },
  // ---- the review ----
  "r.title": { ru: "Разбор", uk: "Розбір", en: "Review" },
  "r.sub": { ru: "{x}. Ответов: {n}", uk: "{x}. Відповідей: {n}", en: "{x}. Answers: {n}" },
  "r.good": { ru: "Получилось хорошо", uk: "Вийшло добре", en: "What went well" },
  "r.fixes": { ru: "Скажи лучше так", uk: "Скажи краще так", en: "Better ways to say it" },
  "r.said": { ru: "Было", uk: "Було", en: "You said" },
  "r.better": { ru: "Лучше", uk: "Краще", en: "Better" },
  "r.clean": { ru: "Исправлять нечего. Отличный разговор!", uk: "Виправляти нічого. Чудова розмова!", en: "Nothing to correct. Great conversation!" },
  "r.phrases": { ru: "Забери с собой", uk: "Забери із собою", en: "Take these with you" },
  "r.phrasesHint": { ru: "Нажми, и фраза станет карточкой.", uk: "Натисни, і фраза стане карткою.", en: "Tap a phrase to make it a card." },
  "r.add": { ru: "Добавить в карточки: {x}", uk: "Додати до карток: {x}", en: "Add to cards: {x}" },
  "r.added": { ru: "В карточках: {x}", uk: "У картках: {x}", en: "In your cards: {x}" },
  "r.addAll": { ru: "Добавить все", uk: "Додати всі", en: "Add all" },
  "r.marked": { ru: "Задание «{x}» отмечено", uk: "Завдання «{x}» позначено", en: "“{x}” is marked as done" },
  "r.stats": { ru: "Ошибки учтены: если грамматика хромает, в плане её станет чуть больше.", uk: "Помилки враховано: якщо граматика кульгає, у плані її стане трохи більше.", en: "Your mistakes are counted: if grammar needs work, the plan will add a little more of it." },
  "r.text": { ru: "Весь разговор", uk: "Уся розмова", en: "The whole conversation" },
  "r.today": { ru: "К плану дня", uk: "До плану дня", en: "Back to today" },
  "r.new": { ru: "Ещё разговор", uk: "Ще розмова", en: "Talk again" },
  "r.delete": { ru: "Удалить разговор", uk: "Видалити розмову", en: "Delete this conversation" },
  "r.deleted": { ru: "Разговор удалён с устройства", uk: "Розмову видалено з пристрою", en: "The conversation is deleted from this device" },
  "c.grammar": { ru: "Грамматика", uk: "Граматика", en: "Grammar" },
  "c.spelling": { ru: "Написание", uk: "Написання", en: "Spelling" },
  "c.style": { ru: "Выбор слов", uk: "Вибір слів", en: "Word choice" },
} satisfies Record<string, Record<UiLang, string>>;

export type TalkKey = keyof typeof S;
export const TALK_KEYS = Object.keys(S) as TalkKey[];
export const talkT = (lang: UiLang) => (k: TalkKey, vars: Record<string, string | number> = {}) =>
  S[k][lang].replace(/\{(\w+)\}/g, (_, v) => String(vars[v] ?? ""));
export type TalkT = ReturnType<typeof talkT>;

const LOCALE: Record<UiLang, string> = { ru: "ru-RU", uk: "uk-UA", en: "en-GB" };
/** When the limit resets, on the learner's own clock: «в 02:00», «завтра в 01:00». */
export function whenText(t: TalkT, lang: UiLang, resetAt: string | undefined, now = new Date()): string {
  const at = resetAt ? new Date(resetAt) : null;
  if (!at || Number.isNaN(at.getTime())) return t("whenSoon");
  const time = new Intl.DateTimeFormat(LOCALE[lang], { hour: "2-digit", minute: "2-digit" }).format(at);
  return t(at.toDateString() === now.toDateString() ? "whenAt" : "whenTomorrow", { time });
}
