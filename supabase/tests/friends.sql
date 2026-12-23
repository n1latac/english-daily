-- Who can do and see what in 0004_friends.sql. Run through run.sh.
\set VERBOSITY terse
\pset format unaligned
\pset tuples_only on
create schema t;
grant usage on schema t to anon, authenticated;
create table t.vars (k text primary key, v text);
grant all on t.vars to anon, authenticated;
create function t.id(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.ok(cond boolean, what text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok  %', what; end $$;
-- runs a statement that must fail with this text in the error
create function t.no(stmt text, want text, what text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then
    if sqlerrm !~ want then raise exception 'FAILED: % — other error: %', what, sqlerrm; end if;
    raise notice 'ok  %', what; return;
  end;
  raise exception 'FAILED: % — it was allowed', what;
end $$;
create function t.set(key text, val text) returns void language sql as $$ insert into t.vars values (key, val) on conflict (k) do update set v = excluded.v $$;
create function t.get(key text) returns text language sql stable as $$ select v from t.vars where k = key $$;
-- becomes user n (0 = not signed in) with the role the API would use
create function t.as_user(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when n = 0 then '{}' else json_build_object('sub', t.id(n), 'role', 'authenticated')::text end, false);
  perform set_config('role', case when n = 0 then 'anon' else 'authenticated' end, false);
end $$;
create function t.friend_names() returns text language sql as $$
  select coalesce(string_agg(f ->> 'name', ',' order by f ->> 'name'), '') from jsonb_array_elements(public.friends_overview() -> 'friends') f $$;
create function t.invite(g uuid default null) returns text language sql as $$ select public.friends_invite_create(g) ->> 'token' $$;
create function t.today() returns date language sql as $$ select (now() at time zone 'UTC')::date $$;
grant execute on all functions in schema t to anon, authenticated;

insert into auth.users select t.id(n), 'user' || n || '@example.com' from generate_series(1, 80) n;
insert into public.profiles (user_id, data) values (t.id(1), '{"id":"p1","level":"B1"}');
insert into public.days (user_id, day, data) values (t.id(1), t.today(), '{"note":"SECRET-NOTE"}');

-- ===== closed doors =====
select t.as_user(0);
select t.no('select * from public.friend_profiles', 'permission denied', 'anon: no friend_profiles');
select t.no('select * from public.friend_invites', 'permission denied', 'anon: no friend_invites');
select t.no('select public.friends_overview()', 'permission denied', 'anon: no overview');
select t.no('select public.friends_invite_accept(''x'', ''Eve'')', 'permission denied', 'anon: no accept');
select t.no('select public.friends_invite_create()', 'permission denied', 'anon: no invite');
select t.ok(public.friends_invite_preview('nonsense') = '{"status":"gone"}', 'anon: a wrong token says only «gone»');
select t.as_user(1);
do $$ declare x text; begin
  foreach x in array array['friend_profiles','friend_links','friend_blocks','friend_groups','friend_group_members','friend_invites','friend_reactions'] loop
    perform t.no('select * from public.' || x, 'permission denied', 'signed in: no direct read of ' || x);
    perform t.no('delete from public.' || x, 'permission denied', 'signed in: no direct delete in ' || x);
    perform t.no('insert into public.' || x || ' default values', 'permission denied', 'signed in: no direct insert into ' || x);
  end loop;
end $$;
select t.no('select public.friends_linked(t.id(1), t.id(2))', 'permission denied', 'signed in: helpers are not callable');
select t.no('select public.friends_view(null)', 'permission denied', 'signed in: friends_view is not callable');
reset role;
select t.ok((select bool_and(relrowsecurity) from pg_class where relnamespace = 'public'::regnamespace and relname like 'friend\_%' and relkind = 'r'), 'RLS is on for every new table');
select t.ok((select count(*) = 0 from information_schema.role_table_grants where table_schema = 'public' and table_name like 'friend\_%' and grantee in ('anon', 'authenticated', 'PUBLIC')), 'no table grants');
select t.ok((select count(*) = 1 from pg_proc p where pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute') and proname like 'friends\_%'), 'anon can call exactly one friends function');
select t.ok((select bool_and('search_path=""' = any (proconfig)) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'friends\_%'), 'every function has an empty search_path');
select t.ok((select count(*) = 16 from pg_policies where schemaname = 'public'), 'the 0001 policies are as they were');

-- ===== opt-in, names =====
select t.as_user(1);
select t.ok(public.friends_overview() -> 'me' = 'null', 'off until turned on');
select t.ok(not public.friends_publish(3, t.today(), 0, array[t.today()]), 'figures are not stored while off');
select t.no('select public.friends_invite_create()', 'friends_off', 'no invite while off');
select t.no('select public.friends_save_name(''   '')', 'friends_name', 'empty name');
select t.no('select public.friends_save_name(repeat(''a'', 25))', 'friends_name', 'long name');
select t.no('select public.friends_save_name(''me@mail.com'')', 'friends_name', 'an address as a name');
select t.no('select public.friends_save_name(''https://x'')', 'friends_name', 'a link as a name');
select t.no('select public.friends_save_name(''<b>x'')', 'friends_name', 'markup as a name');
select t.no('select public.friends_save_name(E''a\u202Eb'')', 'friends_name', 'invisible characters in a name');
select public.friends_save_name(E'  Аня \n Л.  ');
select t.ok(public.friends_overview() -> 'me' ->> 'name' = 'Аня Л.', 'the name is trimmed, Cyrillic works');
select public.friends_save_name('Anna');

-- ===== figures =====
select t.no('select public.friends_publish(-1, null, 0, ''{}'')', 'friends_bad', 'negative streak');
select t.no('select public.friends_publish(1, null, 9999, ''{}'')', 'friends_bad', 'impossible offset');
select t.no('select public.friends_publish(1, null, 0, (select array_agg(t.today() - n) from generate_series(1, 99) n))', 'friends_bad', 'too many dates');
select t.ok(public.friends_publish(12, t.today() + 1, 0, array[t.today(), t.today(), t.today() + 3, t.today() - 400]), 'publish');
select t.ok(public.friends_overview() -> 'me' @> '{"streak":12,"today":true,"week":1}', 'future, old and repeated dates are dropped');
select public.friends_publish(12, t.today() - 1, 0, array[t.today() - 1]);
select t.ok(public.friends_overview() -> 'me' @> '{"streak":0,"today":false}', 'a streak past its last day is not shown');
-- «today» is the learner's: one instant, two calendars
reset role;
select t.ok(public.friends_day(840) - public.friends_day(-720) in (1, 2), 'UTC+14 and UTC−12 are on different days');
select t.as_user(1);
select public.friends_publish(5, null, 840, array[(now() at time zone 'UTC' + interval '14 hours')::date]);
select t.ok((public.friends_overview() -> 'me' ->> 'today')::boolean, 'studied today in UTC+14 counts as today');
select public.friends_publish(5, null, -720, array[(now() at time zone 'UTC' - interval '12 hours')::date]);
select t.ok((public.friends_overview() -> 'me' ->> 'today')::boolean, 'studied today in UTC−12 counts as today');
select public.friends_publish(5, t.today() + 1, 0, array[t.today()]);

-- ===== invite: preview, accept =====
select t.set('inv', t.invite());
select t.ok(length(t.get('inv')) = 22, 'the token has 22 characters');
select t.ok(public.friends_invite_preview(t.get('inv')) ->> 'status' = 'own', 'own link');
select t.ok(public.friends_invite_accept(t.get('inv'), 'Anna') ->> 'status' = 'own', 'own link can not be accepted');
reset role;
select t.ok((select count(*) = 0 from public.friend_invites where token_hash = t.get('inv')), 'the token itself is not stored');
select t.as_user(0);
select t.ok(public.friends_invite_preview(t.get('inv')) = '{"status":"ok","name":"Anna","group":null}', 'anon with the link: the name and nothing else');
select t.as_user(2);
select t.ok(public.friends_invite_accept('wrong', 'Boris') ->> 'status' = 'gone', 'a guessed token');
select t.ok(public.friends_overview() -> 'me' = 'null', 'a failed accept does not turn friends on');
select t.no(format('select public.friends_invite_accept(%L, '''')', t.get('inv')), 'friends_name', 'accept needs a name');
select t.ok(public.friends_invite_accept(t.get('inv'), 'Boris') ->> 'status' = 'ok', 'accept');
select t.ok(public.friends_invite_accept(t.get('inv'), 'Boris') ->> 'status' = 'already', 'accept twice: already');
select t.ok(t.friend_names() = 'Anna', 'Boris sees Anna');
select t.ok((select array_agg(k order by k) from jsonb_object_keys(public.friends_overview() -> 'friends' -> 0) k) = array['id','name','reacted','streak','today','week'], 'a friend is six fields');
select t.ok(public.friends_overview()::text !~ 'example.com|SECRET|B1|offset|days', 'no email, note, level, zone or dates in the answer');
select t.ok((select count(*) from public.days) = 0, 'a friend''s days table stays closed');
select t.ok((select count(*) from public.profiles) = 0, 'a friend''s profile stays closed');
select t.as_user(1);
select t.ok(t.friend_names() = 'Boris', 'Anna sees Boris');

-- ===== a stranger =====
select t.as_user(3);
select public.friends_save_name('Stranger');
select t.ok(t.friend_names() = '', 'a stranger sees nobody');
select t.no('select public.friends_react(t.id(1), ''star'')', 'friends_unknown', 'a stranger can not react');
select t.no('select public.friends_block(t.id(1))', 'friends_unknown', 'a stranger can not be blocked by id');
select t.no('select public.friends_block(t.id(999))', 'friends_unknown', 'a made-up id gives the same answer');
select t.no('select public.friends_block(null)', 'friends_unknown', 'null id');
select public.friends_remove(t.id(1));
select t.as_user(1);
select t.ok(t.friend_names() = 'Boris', 'a stranger''s «remove» changes nothing');

-- ===== reactions =====
select t.as_user(2);
select t.no('select public.friends_react(t.id(1), ''you are bad'')', 'friends_bad', 'only the fixed set');
select t.no('select public.friends_react(t.id(2), ''star'')', 'friends_unknown', 'not to myself');
select public.friends_react(t.id(1), 'star');
select public.friends_react(t.id(1), 'sun');
select t.ok(public.friends_overview() -> 'friends' -> 0 ->> 'reacted' = 'sun', 'my reaction is shown back');
select t.as_user(1);
select t.ok(jsonb_array_length(public.friends_overview() -> 'reactions') = 1, 'one reaction per day, the last one');
select t.ok(public.friends_overview() -> 'reactions' -> 0 @> '{"name":"Boris","kind":"sun","seen":false}', 'received');
select public.friends_reactions_seen();
select t.ok((public.friends_overview() -> 'reactions' -> 0 ->> 'seen')::boolean, 'seen');
select t.as_user(2);
select public.friends_react(t.id(1), 'sun');
select t.as_user(1);
select t.ok((public.friends_overview() -> 'reactions' -> 0 ->> 'seen')::boolean, 'the same reaction again does not ping');
select t.as_user(2);
select public.friends_react(t.id(1), null);
select t.as_user(1);
select t.ok(public.friends_overview() -> 'reactions' = '[]', 'taken back');

-- ===== revoked and expired links, a new link replaces the old =====
select t.set('inv2', t.invite());
select t.ok(public.friends_invite_preview(t.get('inv')) ->> 'status' = 'gone', 'a new link stops the old one');
select public.friends_invite_revoke();
select t.as_user(3);
select t.ok(public.friends_invite_accept(t.get('inv2'), 'Stranger') ->> 'status' = 'gone', 'revoked');
select t.as_user(1);
select t.set('inv3', t.invite());
reset role;
update public.friend_invites set expires_at = now() - interval '1 second' where not revoked;
select t.as_user(0);
select t.ok(public.friends_invite_preview(t.get('inv3')) = '{"status":"expired"}', 'expired: no name');
select t.as_user(3);
select t.ok(public.friends_invite_accept(t.get('inv3'), 'Stranger') ->> 'status' = 'expired', 'expired can not be accepted');

-- ===== an ex-friend =====
select t.as_user(1);
select t.set('inv4', t.invite());
select public.friends_remove(t.id(2));
select t.ok(t.friend_names() = '', 'removed for Anna');
select t.as_user(2);
select t.ok(t.friend_names() = '', 'and for Boris');
select t.no('select public.friends_react(t.id(1), ''star'')', 'friends_unknown', 'an ex-friend can not react');
select t.ok(public.friends_invite_accept(t.get('inv4'), 'Boris') ->> 'status' = 'gone', 'an ex-friend can not come back through the open link');

-- ===== groups =====
select t.no('select public.friends_group_create(''G'', t.today() + 30)', 'friends_bad', 'a start too far away');
select t.no('select public.friends_group_create(''http://x'', t.today())', 'friends_name', 'a link as a group name');
select t.as_user(1);
select t.set('g', public.friends_group_create('Декабрь вместе', t.today())::text);
select t.ok((public.friends_overview() -> 'groups' -> 0 -> 'members' -> 0 ->> 'done')::int = 1, 'today already counts');
select t.set('ginv', t.invite(t.get('g')::uuid));
select t.as_user(4);
select t.no(format('select public.friends_invite_create(%L)', t.get('g')), 'friends_off', 'an outsider without a profile can not invite');
select public.friends_save_name('Dan');
select t.no(format('select public.friends_invite_create(%L)', t.get('g')), 'friends_unknown', 'an outsider can not invite into a group');
select t.no(format('select public.friends_group_close(%L)', t.get('g')), 'friends_unknown', 'an outsider can not close it');
select t.no(format('select public.friends_group_remove(%L, t.id(1))', t.get('g')), 'friends_unknown', 'an outsider can not remove people');
select t.ok(public.friends_overview() -> 'groups' = '[]', 'an outsider does not see the group');
select t.ok(public.friends_invite_preview(t.get('ginv')) @> '{"status":"ok","name":"Anna","group":"Декабрь вместе"}', 'group preview');
select t.ok(public.friends_invite_accept(t.get('ginv'), 'Dan') ->> 'group' = t.get('g'), 'joined');
select t.ok(jsonb_array_length(public.friends_overview() -> 'groups' -> 0 -> 'members') = 2, 'sees both members');
select t.ok(t.friend_names() = '', 'a group-mate is not a friend');
select t.ok(not (public.friends_overview() -> 'groups' -> 0 -> 'members' -> 0) ? 'streak', 'a group-mate''s streak is not shown');
select public.friends_react(t.id(1), 'heart');
select t.no(format('select public.friends_group_close(%L)', t.get('g')), 'friends_unknown', 'a member can not close it');
select t.no(format('select public.friends_group_remove(%L, t.id(1))', t.get('g')), 'friends_unknown', 'a member can not remove people');
select t.as_user(1);
select t.no(format('select public.friends_group_leave(%L)', t.get('g')), 'friends_bad', 'the creator closes, not leaves');
select public.friends_group_remove(t.get('g')::uuid, t.id(4));
select t.as_user(4);
select t.ok(public.friends_overview() -> 'groups' = '[]', 'a removed member does not see the group');
select t.ok(public.friends_invite_accept(t.get('ginv'), 'Dan') ->> 'status' = 'gone', 'and can not come back through the same link');
select t.no('select public.friends_react(t.id(1), ''star'')', 'friends_unknown', 'nor react');
-- progress is counted inside the 30 days only, and a finished challenge keeps its number
reset role;
update public.friend_groups set start_date = t.today() - 60;
update public.friend_group_members set done = 17;
select t.as_user(1);
select public.friends_publish(5, t.today() + 1, 0, array[t.today(), t.today() - 40]);
select t.ok((public.friends_overview() -> 'groups' -> 0 -> 'members' -> 0 ->> 'done')::int = 17, 'an old challenge keeps its result');
reset role;
update public.friend_groups set start_date = t.today() - 40;
select t.as_user(1);
select public.friends_publish(5, t.today() + 1, 0, array[t.today(), t.today() - 41, t.today() - 40, t.today() - 11, t.today() - 10]);
select t.ok((public.friends_overview() -> 'groups' -> 0 -> 'members' -> 0 ->> 'done')::int = 2, 'only days 1 to 30 count');

-- ===== a blocked user =====
select t.set('ginv', t.invite(t.get('g')::uuid));
select t.set('inv5', t.invite());
select t.as_user(5);
select public.friends_invite_accept(t.get('inv5'), 'Eve');
select public.friends_invite_accept(t.get('ginv'), 'Eve');
select public.friends_react(t.id(1), 'star');
select t.set('eg', public.friends_group_create('Eve group', t.today())::text);
select t.set('eginv', t.invite(t.get('eg')::uuid));
select t.as_user(1);
select public.friends_invite_accept(t.get('eginv'), 'Anna');
select public.friends_block(t.id(5));
select t.ok(t.friend_names() = '' and public.friends_overview() -> 'reactions' = '[]', 'a blocked friend is gone with their reactions');
select t.ok(jsonb_array_length(public.friends_overview() -> 'groups') = 1 and jsonb_array_length(public.friends_overview() -> 'groups' -> 0 -> 'members') = 1, 'they left my group, I left theirs');
select t.ok(public.friends_overview() -> 'blocked' -> 0 ->> 'name' = 'Eve', 'the list of blocked people');
select t.as_user(5);
select t.ok(t.friend_names() = '', 'the blocked one sees nobody');
select t.ok(public.friends_overview() -> 'blocked' = '[]', 'and is not told');
select t.no('select public.friends_react(t.id(1), ''star'')', 'friends_unknown', 'the blocked one can not react');
select t.ok(public.friends_invite_accept(t.get('inv5'), 'Eve') = '{"status":"gone"}', 'nor use a working link');
select t.ok(public.friends_invite_accept(t.get('ginv'), 'Eve') = '{"status":"gone"}', 'nor a group link');
select public.friends_off();
select t.ok(public.friends_invite_accept(t.get('inv5'), 'Eve 2') = '{"status":"gone"}', 'nor after turning friends off and on');
select public.friends_save_name('Eve');
select t.set('einv', t.invite());
select t.as_user(1);
select t.ok(public.friends_invite_preview(t.get('einv')) ->> 'status' = 'blocked', 'my own block is explained to me');
-- both in a third person's group: neither sees the other
select t.as_user(6);
select public.friends_save_name('Fay');
select t.set('fg', public.friends_group_create('Fay group', t.today())::text);
select t.set('fginv', t.invite(t.get('fg')::uuid));
select t.as_user(1); select public.friends_invite_accept(t.get('fginv'), 'Anna');
select t.as_user(5); select public.friends_invite_accept(t.get('fginv'), 'Eve');
select t.ok((select string_agg(m ->> 'name', ',' order by m ->> 'name') from jsonb_array_elements(public.friends_overview() -> 'groups' -> 0 -> 'members') m) = 'Eve,Fay', 'hidden from each other in a shared group');
select t.no('select public.friends_react(t.id(1), ''star'')', 'friends_unknown', 'and no reactions there');
select t.as_user(1);
select public.friends_unblock(t.id(5));
select t.ok(public.friends_invite_preview(t.get('einv')) ->> 'status' = 'ok', 'unblocked');

-- ===== limits =====
select t.as_user(7);
select public.friends_save_name('Gus');
do $$ begin for n in 1..20 loop perform public.friends_invite_create(); end loop; end $$;
select t.no('select public.friends_invite_create()', 'friends_rate', 'twenty links a day');
select t.as_user(8);
select public.friends_save_name('Hub');
do $$ begin
  for n in 1..5 loop perform public.friends_group_create('G' || n, t.today()); end loop;
  perform t.no('select public.friends_group_create(''G6'', t.today())', 'friends_limit', 'five groups');
end $$;
select t.set('hinv', t.invite());
do $$ begin
  for n in 11..20 loop perform t.as_user(n); perform public.friends_invite_accept(t.get('hinv'), 'U' || n); end loop;
  perform t.as_user(21);
  perform t.ok(public.friends_invite_accept(t.get('hinv'), 'U21') ->> 'status' = 'full', 'ten people per link');
end $$;
reset role;
insert into public.friend_profiles (user_id, name) select t.id(n), 'U' || n from generate_series(21, 80) n on conflict do nothing;
insert into public.friend_links (a, b) select t.id(8), t.id(n) from generate_series(21, 60) n;
select t.as_user(8);
select t.no('select public.friends_invite_create()', 'friends_limit', 'fifty friends');
select t.set('hg', public.friends_overview() -> 'groups' -> 0 ->> 'id');
select t.set('hginv', t.invite(t.get('hg')::uuid));
do $$ begin
  for n in 61..71 loop perform t.as_user(n); perform public.friends_invite_accept(t.get('hginv'), 'U' || n); end loop;
  perform t.as_user(72);
  perform t.ok(public.friends_invite_accept(t.get('hginv'), 'U72') ->> 'status' = 'full', 'twelve people in a group');
end $$;

-- ===== leaving, turning off, deleting the account =====
select t.as_user(61);
select public.friends_group_leave(t.get('hg')::uuid);
select t.ok(public.friends_overview() -> 'groups' = '[]', 'left the group');
select t.as_user(11);
select public.friends_react(t.id(8), 'heart');
select public.friends_off();
select t.ok(public.friends_overview() -> 'me' = 'null', 'turned off');
reset role;
select t.ok((select count(*) = 0 from public.friend_links where t.id(11) in (a, b)) and (select count(*) = 0 from public.friend_reactions where from_user = t.id(11)), 'turning off clears both sides');
select t.as_user(8);
select public.delete_my_account();
reset role;
select t.ok((select count(*) = 0 from auth.users where id = t.id(8))
  and (select count(*) = 0 from public.friend_profiles where user_id = t.id(8))
  and (select count(*) = 0 from public.friend_links where t.id(8) in (a, b))
  and (select count(*) = 0 from public.friend_groups where owner = t.id(8))
  and (select count(*) = 0 from public.friend_group_members where group_id = t.get('hg')::uuid)
  and (select count(*) = 0 from public.friend_invites where owner = t.id(8)), 'deleting the account removes it all, for both sides');
select t.as_user(12);
select t.ok(t.friend_names() = '', 'the friend of a deleted account sees nobody');
select t.no('select public.friends_react(t.id(8), ''star'')', 'friends_unknown', 'nor can react to them');
reset role;
select 'ALL PASSED';
