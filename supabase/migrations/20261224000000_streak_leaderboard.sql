-- Streak leaderboard: how many days in a row each player has journaled.
-- Counted here from the synced journals. Only a username, a number and
-- what their Buddy wears ever leave this function: no entries, no dates, no ids, no emails.
--  * p_today is the caller's own day number (days since 1970 in their time zone),
--    kept within one day of the server's, so "today" is right everywhere.
--  * A streak is alive if its last day is today or yesterday, as in the game.
--  * Left out: players who switched it off (doc.hideRank), and accounts that never
--    chose a username (their automatic one could come from their email or real name).
--  * Returns the best 50, and always the caller's own row if they have a streak.
create or replace function public.streak_leaderboard(p_today integer default null)
returns table (place bigint, username text, streak integer, me boolean, wear jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  with clock as (
    select u.d as utc, least(greatest(coalesce(p_today, u.d), u.d - 1), u.d + 1) as today
    from (select floor(extract(epoch from now()) / 86400)::integer as d) u
  ),
  raw_days as (
    -- An odd or edited journal is skipped instead of breaking the board for everyone.
    select j.user_id,
      case when jsonb_typeof(e.item -> 'day') = 'number' then floor((e.item ->> 'day')::numeric) end as d
    from public.journals j
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(j.doc -> 'entries') = 'array' then j.doc -> 'entries' else '[]'::jsonb end
    ) as e(item)
    where coalesce(j.doc ->> 'hideRank', 'false') <> 'true'
  ),
  days as (
    select distinct r.user_id, r.d from raw_days r, clock c where r.d > 0 and r.d <= c.utc + 1
  ),
  runs as (
    select n.user_id, count(*)::integer as len, max(n.d) as last_day
    from (select d.user_id, d.d, d.d - row_number() over (partition by d.user_id order by d.d) as grp from days d) n
    group by n.user_id, n.grp
  ),
  best as (
    select r.user_id, max(r.len) as len from runs r, clock c where r.last_day >= c.today - 1 group by r.user_id
  ),
  ranked as (
    select rank() over (order by b.len desc) as place, p.username::text as username, b.len as streak, p.id = auth.uid() as me,
      -- The outfit, one short item id per slot (cut, so nobody can send something big to everybody).
      jsonb_strip_nulls(jsonb_build_object(
        'skin', left(j.doc #>> '{wardrobe,wear,skin}', 40), 'hat', left(j.doc #>> '{wardrobe,wear,hat}', 40),
        'glasses', left(j.doc #>> '{wardrobe,wear,glasses}', 40), 'shirt', left(j.doc #>> '{wardrobe,wear,shirt}', 40)
      )) as wear
    from best b join public.profiles p on p.id = b.user_id join public.journals j on j.user_id = b.user_id
    where p.username_set
  )
  select k.place, k.username, k.streak, k.me, k.wear from ranked k
  where auth.uid() is not null and (k.place <= 50 or k.me)
  order by k.place, k.me desc, k.username
  limit 101;
$$;

-- Signed-in players only.
revoke all on function public.streak_leaderboard(integer) from public, anon;
grant execute on function public.streak_leaderboard(integer) to authenticated;
