begin;
do $test$
declare u uuid; admin_id uuid; s jsonb; v jsonb; b int; start_staked bigint; start_paid bigint; d date:=(now() at time zone 'UTC')::date;
begin
 select p.id into admin_id from nl_private.players p join auth.users a on a.id=p.id where p.name='quan' and a.email='quan@no-luck.example.com';
 if admin_id is null then raise exception 'Quan account missing';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 v:=public.nl_edge_admin();if jsonb_array_length(v->'games')<>8 then raise exception 'Missing game settings';end if;
 b:=nl_private.daily_edge('roulette');if b not between -1000 and 1000 or b<>nl_private.daily_edge('roulette') then raise exception 'Daily setting wrong';end if;
 select p.id into u from nl_private.players p left join nl_private.solo_rounds r on r.uid=p.id where p.id<>admin_id and p.credits>=100 and (r.id is null or r.result is not null) limit 1;
 if u is null then raise exception 'No suitable test account';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 begin perform public.nl_edge_admin();raise exception 'Admin access leaked';exception when others then if sqlerrm<>'Not authorized' then raise;end if;end;
 s:=public.nl_solo('status','{}');
 select coalesce((select staked from nl_private.game_daily_stats where day=d and game='roulette'),0),coalesce((select paid from nl_private.game_daily_stats where day=d and game='roulette'),0) into start_staked,start_paid;
 s:=public.nl_solo('start',jsonb_build_object('mode','roulette','stake',100,'previous',s->'round'->>'id'));
 v:=public.nl_solo('spin',jsonb_build_object('choice','red','id',s->'round'->>'id','version',(s->'round'->>'version')::int));
 if v->'round'->>'result'='win' and (v->'round'->>'payout')::int<>round(100*37.0/18*(1+b/10000.0))::int then raise exception 'Invalid roulette payout';end if;
 if (select staked from nl_private.game_daily_stats where day=d and game='roulette')<>start_staked+100 then raise exception 'Settlement tracking failed';end if;
 if (select paid from nl_private.game_daily_stats where day=d and game='roulette')<>start_paid+(v->'round'->>'payout')::int then raise exception 'Payout tracking failed';end if;
 perform public.nl_solo('spin',jsonb_build_object('choice','red','id',s->'round'->>'id','version',(s->'round'->>'version')::int));
 if (select staked from nl_private.game_daily_stats where day=d and game='roulette')<>start_staked+100 then raise exception 'Duplicate settlement';end if;
end $test$;
rollback;
select 'Daily setting, Quan authorization, roulette settlement, repeat protection and statistics passed' as result;