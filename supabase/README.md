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

Письмо со ссылкой можно перевести на русский в **Authentication → Emails → Magic Link** (необязательно). Ссылка в шаблоне — `{{ .ConfirmationURL }}`, её не меняй.

Бесплатный почтовый сервер Supabase отправляет всего несколько писем в час. Для друзей этого хватит; если письма перестанут приходить, подключи свой SMTP в **Authentication → Emails → SMTP Settings**.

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

Настройки → «Аккаунт» → ввести почту → «Прислать ссылку» → открыть письмо → ссылка вернёт в приложение, вверху раздела появится «Синхронизировано». В Supabase → **Table Editor** → `days` появятся строки с твоим `user_id`.

## Удаление аккаунта

В приложении: Настройки → «Аккаунт» → «Удалить аккаунт». Функция `delete_my_account()` удаляет все строки пользователя во всех таблицах и саму запись в `auth.users`. Данные на устройстве остаются.

Вручную (если пользователь попросил): **Authentication → Users** → пользователь → **Delete user**. Строки в таблицах удалятся каскадом (`on delete cascade`).
