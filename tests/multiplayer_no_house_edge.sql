begin;
do $test$
declare ids uuid[]; u uuid; v uuid; quan_id uuid; r jsonb; rid uuid; g text; st bigint; pd bigint; prior_st bigint; prior_pd bigint; d date:=(now() at time zone 'UTC')::date;
begin
 select array_agg(id) into ids from (select p.id from nl_private.players p where p.credits>=500 and not exists(select 1 from nl_private.group_seats z join nl_private.group_rooms q on q.id=z.room_id where z.uid=p.id and (q.state in ('waiting','active') or q.state='finished' and q.party_open)) and not exists(select 1 from nl_private.matches m where (m.host=p.id or m.guest=p.id) and m.state in ('waiting','active')) limit 2) x;
 if coalesce(cardinality(ids),0)<2 then raise exception 'Not enough eligible test accounts';end if;u:=ids[1];v:=ids[2];
 foreach g in array array['buckshot','holdem'] loop
  perform set_config('request.jwt.claim.sub',u::text,true);
  r:=public.nl_group('create',jsonb_build_object('mode',g,'stake',100));rid:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',v::text,true);perform public.nl_group('join',jsonb_build_object('id',rid,'stake',100));
  perform set_config('request.jwt.claim.sub',u::text,true);
  select coalesce((select staked from nl_private.game_daily_stats where day=d and game='multi_'||g),0),coalesce((select paid from nl_private.game_daily_stats where day=d and game='multi_'||g),0) into prior_st,prior_pd;
  r:=public.nl_group('start',jsonb_build_object('id',rid,'stake',100));
  if (select edge_bps from nl_private.group_rooms where id=rid) is not null then raise exception 'Room has a daily setting';end if;
  -- Simulate a match that was already running under an old adjustment.
  update nl_private.group_rooms set edge_bps=-1000 where id=rid;
  perform set_config('request.jwt.claim.sub',v::text,true);r:=public.nl_group('leave',jsonb_build_object('id',rid));
  select staked,paid into st,pd from nl_private.game_daily_stats where day=d and game='multi_'||g;
  if st<>prior_st+200 or pd<>prior_pd+200 then raise exception 'Full pot settlement mismatch: %',g;end if;
  perform set_config('request.jwt.claim.sub',u::text,true);perform public.nl_group('leave',jsonb_build_object('id',rid));
 end loop;
 if (public.nl_payout_terms()->>'multi_buckshot')::numeric<>1 or (public.nl_payout_terms()->>'multi_holdem')::numeric<>1 then raise exception 'Incorrect payout terms';end if;
 select p.id into quan_id from nl_private.players p join auth.users a on a.id=p.id where p.name='quan' and a.email='quan@no-luck.example.com';
 perform set_config('request.jwt.claim.sub',quan_id::text,true);r:=public.nl_edge_admin();
 if (select count(*) from jsonb_array_elements(r->'games') x where x->>'game' like 'multi_%' and x->'bps'='null'::jsonb and (x->'today'->>'staked')::bigint>=200)<>2 then raise exception 'Multiplayer analytics missing or daily settings still present';end if;
end $test$;
rollback;
select 'Both multiplayer modes paid the full pot even for legacy rate; daily setting absent; analytics retained; changes rolled back' as result;