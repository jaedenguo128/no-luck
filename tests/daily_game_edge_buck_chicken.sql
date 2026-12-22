begin;
do $test$
declare u uuid; s jsonb; t jsonb; b int; d date:=(now() at time zone 'UTC')::date; base bigint;
begin
 select p.id into u from nl_private.players p left join nl_private.buck_solo r on r.uid=p.id left join nl_private.chicken_rounds c on c.uid=p.id where p.credits>=200 and (r.id is null or r.result is not null) and coalesce(c.state,'idle')<>'active' limit 1;
 if u is null then raise exception 'No suitable account';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 s:=public.nl_buck_solo('status','{}');
 select coalesce((select staked from nl_private.game_daily_stats where day=d and game='buckshot'),0) into base;
 s:=public.nl_buck_solo('start',jsonb_build_object('stake',100,'previous',s->'round'->>'id'));
 t:=public.nl_buck_solo('forfeit',jsonb_build_object('id',s->'round'->>'id','version',(s->'round'->>'version')::int));
 if t->'round'->>'result'<>'loss' or (select staked from nl_private.game_daily_stats where day=d and game='buckshot')<>base+100 then raise exception 'Buckshot tracking failed';end if;
 s:=public.nl_chicken('status','{}');s:=public.nl_chicken('start',jsonb_build_object('mode','easy','stake',100,'version',s->'version'));
 b:=nl_private.daily_edge('chicken');
 if (select edge_bps from nl_private.chicken_rounds where uid=u)<>b or jsonb_array_length(s->'ladder')<>10 then raise exception 'Chicken rate not pinned';end if;
 if (s->'ladder'->>0)::numeric<1+b/10000.0 then raise exception 'Chicken first multiplier invalid';end if;
 if not (public.nl_payout_terms() ? 'multi_holdem') then raise exception 'Public payout terms missing';end if;
end $test$;
rollback;
select 'Buckshot settlement, chicken pinned rate and public terms passed' as result;