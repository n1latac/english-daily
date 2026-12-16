# brand/ — шрифты, иконки, OG-картинка

Исходники того, что лежит в `app/public/`. Готовые файлы закоммичены, пересобирать нужно только после правки исходников.

| Исходник | Результат | Команда |
|---|---|---|
| `og.svg` | `public/og.png` 1200×630 (превью ссылки в мессенджерах и соцсетях) | `node brand/render.mjs` |
| `icon.svg` | `public/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (180) | `node brand/render.mjs` |
| `icon-maskable.svg` | `public/icon-maskable-512.png` (мотив внутри безопасной зоны 80 %) | `node brand/render.mjs` |
| Golos Text, Literata (Google Fonts, OFL) | `public/fonts/golos-text.woff2`, `literata.woff2` | `bash brand/subset-fonts.sh` |

Команды запускаются из `app/`. `render.mjs` рендерит SVG в headless Chrome (путь можно задать через `CHROME=`), `subset-fonts.sh` ставит fonttools во временный venv.

## Шрифты

- Свои копии вместо Google Fonts: нет двух сторонних доменов (DNS + TLS + CSS → woff2), файлы с того же домена и закешированы вместе с сайтом.
- Один вариативный файл на семейство: латиница + кириллица (ru, uk) + типографская пунктуация. Ось веса урезана до 400–700, у Literata оптический размер до 12–48 (это все размеры в стилях). Golos ≈ 45 КБ, Literata ≈ 80 КБ; у Google было ≈ 194 КБ в четырёх файлах.
- `@font-face` и `<link rel="preload">` — в `app/index.html`, `font-display: swap`. Курсивного файла нет (как и раньше): единственный курсив в стилях (`.done-note`) браузер синтезирует.
- Символов вне subset в интерфейсе и контенте нет (проверено по `app/src` и `content/`). Если появятся, они покажутся системным шрифтом; расширь `U=` в скрипте.
- Лицензии: `public/fonts/OFL-*.txt`.
