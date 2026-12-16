# Тест уровня (P1-3)

Адаптивный тест уровня английского. Чистый TypeScript: без React, без DOM, без `Math.random`. Банк вопросов лежит в `content/placement.json`, схема в `content/schema/placement.schema.json`.

## Как подключить в онбординге (P1-4)

```ts
import bank from "../../../content/placement.json";
import {
  startPlacement, nextQuestion, answer, result, progress, resumePlacement,
  type PlacementBank,
} from "../placement";

let state = startPlacement(bank as PlacementBank, profile.id); // seed: id профиля
const q = nextQuestion(state);        // null → тест закончен
// …показать q, пользователь выбрал вариант i (или «Не знаю» → null)
state = answer(state, q.id, i);       // новый state, старый не меняется
const { asked, max } = progress(state); // для полосы прогресса
```

Когда `nextQuestion(state)` вернул `null`:

```ts
const r = result(state);
profile.level = r.level;   // главное: уровень в профиль
```

Тест заканчивается сам: не раньше 25 и не позже 35 вопросов, раньше 35, если уровень определён с вероятностью ≥ 0,85. Параметры меняются третьим аргументом: `startPlacement(bank, seed, { minQuestions, maxQuestions, stopConfidence })`.

### Как показывать вопрос

Над вопросом показать инструкцию `bank.instructions[q.format][uiLang]`.

| `q.format` | Что на экране |
|---|---|
| `choice` | `q.prompt` (пропуск — `___`) и варианты `q.options` |
| `error` | `q.prompt` — предложение с одной ошибкой; `q.options` — его части по порядку, выбрать неверную. Удобно показывать предложение как ряд кнопок из частей |
| `reading` | `q.passage`, под ним `q.prompt` и варианты |
| `listening` | кнопка «Слушать», `q.prompt` и варианты. Текст `q.audio` **не показывать** до ответа |

Озвучка для `listening`:

```ts
const u = new SpeechSynthesisUtterance(q.audio!);
u.lang = "en-US";
u.rate = q.level === "A1" || q.level === "A2" ? 0.85 : 1;
speechSynthesis.cancel();
speechSynthesis.speak(u);
```

Повторять можно сколько угодно. Если в браузере нет `speechSynthesis` или английского голоса, вопросы на слух лучше пропустить: создать банк без них, `{ ...bank, questions: bank.questions.filter(q => q.skill !== "listening") }`. Тогда `bySkill.listening.asked` будет 0, а `level` — `null`.

Кнопка «Не знаю» → `answer(state, q.id, null)`: ответ считается неверным, но не даёт случайно угадать, и уровень точнее.

После ответа можно показать `q.explanation[uiLang]` и верный вариант `q.options[q.answer]`, но обычно в тесте уровня это делают только на экране итогов.

### Сохранение посреди теста

`state` — обычные данные. Достаточно сохранить `seed` и `state.answers.map(({ id, choice }) => ({ id, choice }))`, а после перезагрузки:

```ts
state = resumePlacement(bank, seed, savedAnswers);
```

С тем же seed и ответами получится ровно тот же state и тот же следующий вопрос.

## Что в результате

```ts
result(state) → {
  level: "A1" | "A2" | "B1" | "B2" | "C1", // → profile.level
  confidence: number,   // 0…1, вероятность, что уровень верный
  theta: number,        // способность по внутренней шкале
  asked, correct: number,
  done: boolean,
  bySkill: { grammar, vocab, reading, listening }: { asked, correct, level | null, theta },
  weakSpots: Skill[],   // навыки заметно ниже общего уровня, сначала самые слабые
  strongSpots: Skill[], // навыки заметно выше общего уровня
  missedTags: string[], // темы ошибок на уровне ученика и ниже: "present-perfect", "phrasal-verbs"…
}
```

Что с этим делать в онбординге:

- `profile.level = r.level`. Если `r.confidence < 0.6`, показать на экране итогов «скорее всего B1, но может быть и A2» и дать выбрать соседний уровень вручную.
- `targetLevel` по умолчанию предложить на уровень выше.
- `weakSpots` и `strongSpots` показать на экране итогов («аудирование отстаёт», «словарь сильный»). В профиле для них пока нет поля; когда движок научится их учитывать (P3-2), их можно сохранить, например, чтобы добавить больше `listen` и `shadow` при слабом `listening`.
- `missedTags` пригодятся позже для подбора грамматических тем.

`scorePlacement(bank, answers)` — то же самое за один вызов для уже готового списка ответов.

## Как это работает

- У каждого вопроса сложность по уровню. Модель: `P(верно) = c + (1 − c) · logistic(1.5 · (θ − b))`, где `c = 1 / число вариантов` (угадывание), `b` = −2.5 для A1 … 1.5 для C1. Полосы уровней по θ: A1 < −1.5 ≤ A2 < −0.5 ≤ B1 < 0.5 ≤ B2 < 1.5 ≤ C1.
- После каждого ответа считается апостериорное распределение θ на сетке (априорное N(0; 1,25²)). Уровень — полоса с наибольшей вероятностью, `confidence` — эта вероятность.
- Первый вопрос всегда B1. Дальше берётся вопрос уровня, где сейчас оценка, поэтому тест идёт вверх после верных ответов и вниз после ошибок. Если вопросы этого уровня кончились, берётся соседний уровень.
- Внутри уровня — навык, который спрашивали реже всего, и среди его вопросов выбор по seed. Так каждый навык получает 6–9 вопросов.
- Навык считается слабым, если его отдельная оценка ниже общей на 0,6 и больше (при 3+ вопросах), сильным — если выше на столько же.

## Тесты

```bash
npx vitest run src/placement
```

Проверяют банк (количество, согласованность), «идеального» ученика (C1), «ничего не знающего» (A1), «чистых» учеников каждого уровня, «B1 с провалом в аудировании» (B1 + weakSpot `listening`), детерминированность, восстановление из ответов и точность на 200 зашумлённых учениках.
