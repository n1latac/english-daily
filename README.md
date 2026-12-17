# English Daily

Личный план английского на каждый день. Человек проходит короткую настройку (уровень, цель, сколько минут в день, по каким дням), и сайт сам собирает задания на день, календарь, серию и путь до целевого уровня.

- **Без сервера.** Статический сайт, данные хранятся в браузере (localStorage). Хостинг — GitHub Pages.
- **План = движок + контент.** Код не знает конкретных тем и заданий: движок берёт профиль и JSON-библиотеку из `content/` и детерминированно собирает день. Новая тема или задание — это правка JSON, без кода.
- **Интерфейс на ru, uk, en**, mobile-first, дизайн «Маршрут»: путь до цели как линия метро.

Бэклог и контракт данных — в [`ROADMAP.md`](ROADMAP.md).

## Запуск

Нужен Node.js 22.

```bash
cd app
npm ci
npm run dev        # http://localhost:5173
```

| Команда (в `app/`) | Что делает |
|---|---|
| `npm run dev` | дев-сервер Vite с горячей перезагрузкой |
| `npm test` | юнит-тесты (Vitest): движок, тест уровня, хранилище, экраны |
| `npm run build` | проверка типов и прод-сборка в `app/dist/` |
| `npm run e2e` | сборка с `BASE_PATH=/english-daily/` и e2e-тесты Playwright против `vite preview` |
| `npm run preview` | раздаёт `app/dist/` локально, как на хостинге |
| `node ../content/scripts/validate-content.mjs` | проверка библиотеки контента по JSON Schema |

Сборка по умолчанию работает от корня (`/`). Для подпапки, как на GitHub Pages, задай `BASE_PATH`:

```bash
BASE_PATH=/english-daily/ SITE_URL=https://<user>.github.io/english-daily npm run build
```

`SITE_URL` нужен только для абсолютных ссылок в `og:url` и `og:image` (превью ссылки в мессенджерах).

### E2E-тесты (Playwright)

Сценарии в `app/e2e/`: онбординг целиком и «Пропустить», тест уровня, отметка дня и серия, календарь, правка дня и «болел», настройки (план меняется с сегодняшнего дня, прошлые дни нет), экспорт → импорт, язык и тема, «Поделиться» в чистом браузере, карточка фразы, офлайн после первого визита, `#calendar` и `404.html`, reduced-motion. Дата в браузере зафиксирована (`e2e/fixtures.ts`), так что планы одинаковы в любой день; `speechSynthesis` заглушена, звука нет.

```bash
npx playwright install chromium
```

```bash
npm run e2e
```

По умолчанию два профиля: Chromium и телефон (Pixel 7). WebKit по запросу: `E2E_PROJECTS=chromium,mobile,webkit npm run e2e` (на macOS 14 и старше браузер WebKit у Playwright заморожен и не запускается). Уже собранный `dist` можно проверить без сборки: `npm run e2e:only`. Селекторы — `data-testid` и `aria-*`, не вёрстка: при правке экранов сохраняйте их.

## Папки

```
app/                  приложение: Vite + React + TypeScript
  index.html          мета-теги, шрифты (preload + @font-face), тема до первой отрисовки
  vite.config.ts      BASE_PATH / SITE_URL, чанки, modulepreload контента, 404.html
  public/             как есть попадает в сборку: шрифты, иконки, og.png, manifest.webmanifest
  brand/              исходники иконок, OG-картинки и шрифтов + скрипты пересборки
  src/
    engine/           движок: buildDay, topicFor, stageFor, stats — чистые функции без DOM
    placement/        тест уровня: scorePlacement
    storage/          слой хранения (интерфейс + localStorage) и миграции профиля
    state/            состояние приложения и view-модели экранов
    screens/          экраны: Сегодня, Календарь, Статистика, План
    components/       компоненты интерфейса
    styles/           tokens.css (дизайн-токены), components.css, screens.css
    content/          единственная точка загрузки контента (loadContent)
    content-stub/     маленькая заглушка контента для тестов и разработки
content/              библиотека контента: темы, активности, этапы, тест уровня (JSON)
  schema/             JSON Schema для каждого файла
  scripts/            validate-content.mjs
design/               концепции дизайна, дизайн-система «Маршрут v3», скриншоты
docs/                 замеры и заметки (lighthouse.md)
site/                 старая личная страница-трекер (не входит в деплой)
.github/workflows/    сборка и деплой
```

## Деплой

`.github/workflows/deploy.yml`, GitHub Actions → GitHub Pages:

- **push в `main`** (и ручной запуск): проверка контента → `npm ci` → `npm test` → `npm run build` с `BASE_PATH` и `SITE_URL` из `actions/configure-pages` → e2e (Playwright, Chromium из кэша) → публикация `app/dist` через `actions/deploy-pages`.
- **pull request**: те же проверки, сборка и e2e, без публикации. При падении e2e трассы и отчёт лежат в артефакте `e2e-pr-<номер>`. Собранный `dist` прикладывается к запуску как артефакт на 7 дней (GitHub Pages не умеет отдельные превью для PR).

Публикуется только `app/dist`. Папки `site/`, `design/`, `docs/` на сайт не попадают, но лежат в репозитории: если репозиторий публичный, их видно в исходниках.

Включить один раз: Settings → Pages → Source: **GitHub Actions**. Свой домен: Settings → Pages → Custom domain; `configure-pages` сам отдаст пустой `base_path`, сборка пойдёт от корня.

Роутинг на хэшах (`#calendar`, `#stats`), поэтому серверные переписывания не нужны. На любой несуществующий путь GitHub Pages отдаёт `404.html`, он возвращает на корень приложения с сохранением хэша.

## Производительность

Цели: Lighthouse на телефоне ≥ 95, LCP < 1,5 с. Замер, что сделано и что осталось — [`docs/lighthouse.md`](docs/lighthouse.md).
