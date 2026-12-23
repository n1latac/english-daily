# Supabase: аккаунты и синхронизация (P2-2)

Аккаунт в English Daily необязателен. Без него всё хранится только в браузере, как раньше. С аккаунтом те же данные дополнительно лежат в Supabase: это резервная копия и синхронизация между устройствами.

Проект: `https://crrtlvzrtfxsnejbbftv.supabase.co` (регион Frankfurt, eu-central-1). URL и publishable-ключ лежат в `app/.env.production` и `app/.env.development`. Ключ публичный по замыслу: без входа он ничего не открывает, доступ к данным дают только вход и политики RLS ниже. Secret/service_role-ключ приложению не нужен и в репозитории его нет.

## Что лежит в базе

| Таблица | Строка | Что внутри |
|---|---|---|
| `profiles` | одна на пользователя | профиль: уровень, цель, расписание, история настроек плана |
| `days` | одна на день | отмеченные задания, минуты, заметка, фразы дня, текст проверки письма |
| `cards` | одна на карточку | карточка фразы и её состояние повторения (удалённая карточка остаётся маленькой меткой `deleted`) |
| `app_state` | одна на ключ | награды (`awards`), настройки колоды (`deck`), неделя отчёта (`week_seen`), настройки проверки письма без ключа (`writing_prefs`), `adapt_hint` |

Ключ Claude не отправляется никогда: в коде нет пути, который его читает для синхронизации, плюс отдельная проверка перед отправкой и запрет имён `claude`/`secret`/`token`/`password` в `app_state.key`.

У каждой строки есть `updated_at` (время изменения на устройстве, по нему выбирается более свежая копия) и `server_at` (время записи на сервере, по нему устройство подтягивает только новое). Ограничения: размер JSON (день до 64 КБ, карточка до 8 КБ, профиль до 256 КБ), не больше 5000 дней, 10 000 карточек и 32 ключей `app_state` на пользователя, `updated_at` не дальше 10 минут в будущем.

## Шаг 1. Выполнить SQL

1. Открой [supabase.com/dashboard](https://supabase.com/dashboard) → проект → слева **SQL Editor** → **New query**.
2. Открой файл `supabase/migrations/0001_accounts.sql`, скопируй всё содержимое и вставь в редактор.
3. Нажми **Run** (или Ctrl/Cmd + Enter).
4. Должно получиться `Success. No rows returned`. Повторный запуск безопасен: файл идемпотентный.

Если Supabase спросит про «destructive operation» (из-за `drop policy if exists` / `drop trigger if exists`), подтверди: удаляются только старые версии этих же политик и триггеров, данные не трогаются.

## Шаг 2. Настройки входа

**Authentication → Sign In / Providers → Email**: включён (уже). Подтверждение почты можно оставить включённым: вход по ссылке и есть подтверждение.

**Authentication → URL Configuration**:

- Site URL: `https://n1latac.github.io/english-daily/`
- Redirect URLs: `https://n1latac.github.io/english-daily/**` и `http://localhost:5173/**`

Бесплатный почтовый сервер Supabase отправляет всего несколько писем в час. Для друзей этого хватит; если письма перестанут приходить, подключи свой SMTP в **Authentication → Emails → SMTP Settings**.

**Authentication → Sign In / Providers → Email**: проверь, что **Email OTP Length** = `6` (приложение ждёт ровно 6 цифр), **Email OTP Expiration** = `3600` секунд (1 час).

## Шаг 3. Проверить

### В SQL Editor

Каждый блок вставляй и запускай отдельно.

Таблицы на месте, RLS включена:

```sql
select relname, relrowsecurity as rls
from pg_class
where relnamespace = 'public'::regnamespace and relname in ('profiles', 'days', 'cards', 'app_state');
-- 4 строки, rls = true у всех
```

Политики: по четыре на таблицу, все для `authenticated`:

```sql
select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public' order by tablename, cmd;
-- 16 строк: own_select / own_insert / own_update / own_delete
```

Права: только `authenticated`, у `anon` ничего нет:

```sql
select grantee, table_name, string_agg(privilege_type, ', ' order by privilege_type) as rights
from information_schema.role_table_grants
where table_schema = 'public' and table_name in ('profiles', 'days', 'cards', 'app_state')
  and grantee in ('anon', 'authenticated')
group by grantee, table_name order by table_name;
-- 4 строки, все с grantee = authenticated: DELETE, INSERT, SELECT, UPDATE
```

Аноним не видит таблицы и не может вызвать удаление аккаунта:

```sql
begin;
set local role anon;
select count(*) from public.days;
rollback;
-- ERROR: permission denied for table days
```

```sql
begin;
set local role anon;
select public.delete_my_account();
rollback;
-- ERROR: permission denied for function delete_my_account
```

Вошедший пользователь не может записать строку от чужого имени (id выдуманные):

```sql
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into public.days (user_id, day, data) values ('00000000-0000-0000-0000-000000000002', '2026-12-01', '{}');
rollback;
-- ERROR: new row violates row-level security policy for table "days"
```

И не видит чужих строк:

```sql
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select count(*) from public.days;
rollback;
-- 0
```

### Снаружи, с publishable-ключом

```bash
curl -s "https://crrtlvzrtfxsnejbbftv.supabase.co/rest/v1/days?select=*" \
  -H "apikey: sb_publishable_PUIr6zcIE0ASM9e-QjAcRQ_UTG5-7Ic"
```

Должна вернуться ошибка `permission denied for table days` (код `42501`), а не список строк.

### В приложении

Настройки → «Аккаунт» (первый раздел) → ввести почту → «Получить код» → вписать 6 цифр из письма → «Ты на маршруте!», затем «Всё сохранено в облаке». В Supabase → **Table Editor** → `days` появятся строки с твоим `user_id`.

## Шаг 3½. Своя почта: Resend + домен englishdaily.help

Нужна, чтобы письма шли от `English Daily <login@englishdaily.help>` и можно было менять шаблоны. Resend бесплатно: 3000 писем в месяц, 100 в день.

1. **Resend** (resend.com) → зарегистрируйся → **Domains → Add Domain** → `englishdaily.help`, регион **Ireland (eu-west-1)**, ближе к нашей базе в ЕС.
2. Resend покажет DNS-записи. Добавь их в **Porkbun → Domain Management → englishdaily.help → DNS**. В поле **Host** пиши только начало, домен Porkbun допишет сам. Значения копируй из Resend кнопкой копирования: на экране они обрезаны `[…]`. Сейчас (декабрь 2026) Resend просит:
   - **TXT**, host `resend._domainkey`: длинный ключ `p=MIGf…QIDAQAB` (DKIM);
   - **CNAME**, host `rsend`: `rsend-eu…mta.net`;
   - **CNAME**, host `send`: `send.for…mta.net`;
   - **TXT**, host `_dmarc`: `v=DMARC1; p=none;` (рекомендуется).
   У CNAME не может быть соседей с тем же host: если на `send` уже есть MX или TXT, удали их.
   Записи парковки Porkbun (ALIAS/CNAME на `pixie.porkbun.com`) можно удалить, они не нужны.
3. В Resend нажми **Verify DNS Records**. Обычно домен становится **Verified** за 5–30 минут, иногда до нескольких часов.
4. **Resend → API Keys → Create API Key**: имя `supabase`, права **Sending access**, домен `englishdaily.help`. Ключ показывается один раз. Скопируй его сразу в Supabase (следующий пункт) и никуда больше не вставляй, никому не пересылай, в репозиторий не клади.
5. **Supabase → Authentication → Emails → SMTP Settings → Enable custom SMTP**:
   - Sender email: `login@englishdaily.help`, Sender name: `English Daily`;
   - Host `smtp.resend.com`, Port `465`, Username `resend`, Password — ключ из пункта 4 → Save.
6. **Authentication → Rate Limits**: после своего SMTP можно поднять «emails per hour» (например, до 100).
7. Дальше шаг 4: шаблоны теперь редактируются.

## Шаг 4. Письма с кодом (шаблоны)

Шаблоны записаны только ASCII-символами (кириллица — HTML-сущностями `&#1050;…`): так текст не ломается, как бы ни копировался. Править текст удобнее в браузере: открой файл, посмотри, затем меняй.

Приложение входит по 6-значному коду из письма: ссылка в установленном на iPhone приложении открывается в Safari, а код вписывается прямо там, где человек. Ссылка в письме остаётся запасным вариантом, старые ссылки тоже работают.

**Важно: на бесплатном тарифе со встроенной почтой Supabase шаблоны менять нельзя** («Set up custom SMTP to edit templates»). Стандартное письмо содержит только ссылку, без цифр. Приложение это переживает: на шаге кода написано «впиши 6 цифр или нажми на ссылку», а ссылка возвращает в приложение (если оно открыто в другой вкладке того же браузера, вкладка с кодом войдёт сама). Цифры в письме появятся, как только подключишь свой SMTP (**Authentication → Emails → SMTP Settings**) и вставишь шаблоны ниже.

Готовые шаблоны лежат в `supabase/templates/`: `magic-link.html` (вход) и `confirm-signup.html` (первый вход новой почты). Код крупно, ссылка ниже мелко, ru/uk/en в одном письме, без картинок и внешних шрифтов.

1. **Authentication → Emails → Templates** → вкладка **Magic Link**.
   - **Subject**: `English Daily: код для входа · Your sign-in code`
   - **Body** (переключатель **Source**, если есть): удали всё и вставь целиком содержимое `supabase/templates/magic-link.html`.
   - **Save changes**.
2. Там же вкладка **Confirm signup**.
   - **Subject**: `English Daily: код для первого входа · Your code to get started`
   - **Body**: содержимое `supabase/templates/confirm-signup.html`.
   - **Save changes**.
3. Проверь: в приложении введи свою почту → «Получить код». В письме крупно 6 цифр, ниже ссылка «Войти по ссылке». Если пришла только ссылка без цифр — шаблон не сохранился или сохранён не в той вкладке.

`{{ .Token }}` и `{{ .ConfirmationURL }}` в шаблонах — переменные Supabase, их не меняй.

## Шаг 5. Вход через Google (когда захочешь)

Кнопка «Войти через Google» в приложении скрыта, пока в `app/.env.production` стоит `VITE_AUTH_GOOGLE=0`. Сначала настрой Google и Supabase, потом флаг переключим на `1`.

**Client Secret вставляется только в Supabase.** Не присылай его никому, в том числе в чат, и не клади в репозиторий. Client ID не секретный, но и он нужен только Supabase.

### В Google Cloud Console

1. Открой [console.cloud.google.com](https://console.cloud.google.com/) и войди своим Google-аккаунтом.
2. Вверху слева выбор проекта → **New project** → имя `English Daily` → **Create**. Убедись, что выбран именно этот проект.
3. Меню ☰ → **APIs & Services** → **OAuth consent screen** (в новом интерфейсе — **Google Auth Platform** → **Branding**) → **Get started**.
   - App name: `English Daily`, User support email: твоя почта.
   - Audience: **External**.
   - Contact information: твоя почта → согласись с правилами → **Create**.
4. **Data Access** (или **Scopes**) → **Add or remove scopes** → отметь только `.../auth/userinfo.email`, `.../auth/userinfo.profile` и `openid` → **Update** → **Save**. Больше ничего не добавляй: тогда Google не требует проверки приложения.
5. **Audience** → **Publish app** (Publishing status: **In production**), чтобы входить мог любой, а не только тестовые пользователи.
6. **Clients** (или **APIs & Services → Credentials → Create credentials → OAuth client ID**):
   - Application type: **Web application**, имя `English Daily (Supabase)`.
   - **Authorized JavaScript origins**: `https://n1latac.github.io`
   - **Authorized redirect URIs**: `https://crrtlvzrtfxsnejbbftv.supabase.co/auth/v1/callback`
   - **Create**. Появится окно с **Client ID** и **Client Secret** — оставь его открытым (или скачай JSON себе на компьютер).

### В Supabase

7. **Authentication → Sign In / Providers → Google** → включи **Enable Sign in with Google**.
8. Вставь **Client ID** и **Client Secret** из шага 6 → **Save**.
9. Проверь **Authentication → URL Configuration**: в Redirect URLs есть `https://n1latac.github.io/english-daily/**` (шаг 2). Google вернёт человека именно туда.

### Включить кнопку

10. Напиши, что Google настроен: в `app/.env.production` поставим `VITE_AUTH_GOOGLE=1`, после деплоя кнопка появится в разделе «Аккаунт». Проверка: «Войти через Google» → выбор аккаунта Google → возврат в приложение → «Всё сохранено в облаке».

## Не дать базе уснуть (keep-alive)

Бесплатный проект ставится на паузу, если за неделю в нём почти нет запросов. Документация Supabase говорит только про «достаточную активность базы пользователями за неделю»: что именно считается, в ней не расписано, и подтверждения, что автоматические пинги засчитываются, нет. Поэтому каждые два дня работает `.github/workflows/keepalive.yml`: он вызывает `public.ping()` (файл `supabase/migrations/0002_ping.sql`), это настоящий запрос к базе. Публичный URL и publishable-ключ он берёт из `app/.env.production`; секретных ключей и паролей в нём нет.

Что сделать владельцу (один раз):

1. Supabase → проект → **SQL Editor** → **New query**: вставь всё из `supabase/migrations/0002_ping.sql` → **Run**. Должно быть `Success. No rows returned`.
2. GitHub → репозиторий → вкладка **Actions** → «Keep Supabase awake» → **Run workflow** → **Run workflow**. Это первый запуск вручную.

Как понять, что работает:

- В Actions запуск с зелёной галочкой; открой его → шаг «Ping the database» → строка `Supabase answered 200`.
- Раз в два дня появляется новый запуск. Если он красный, GitHub присылает письмо владельцу. Обычно это значит, что проект на паузе: восстанови его в дашборде Supabase, потом перезапусти workflow.

Ограничение GitHub: в публичном репозитории запланированные запуски отключаются, если в репозитории 60 дней не было активности. Тогда во вкладке Actions появится предупреждение. Чтобы включить снова: Actions → «Keep Supabase awake» → **Enable workflow** (или `gh workflow enable keepalive.yml`). Искусственные коммиты ради обхода не делаем.

## Удаление аккаунта

В приложении: Настройки → «Аккаунт» → «Удалить аккаунт». Функция `delete_my_account()` удаляет все строки пользователя во всех таблицах и саму запись в `auth.users`. Данные на устройстве остаются.

Вручную (если пользователь попросил): **Authentication → Users** → пользователь → **Delete user**. Строки в таблицах удалятся каскадом (`on delete cascade`).
