begin;
do $test$
declare a uuid;b uuid;m jsonb;n jsonb;rid uuid;old int;v int;k int;tu uuid;act text; pot int;
begin
 if nl_private.holdem_name(array[1,10,11,12,13,15,29])<>'Straight flush' then raise exception 'Seven-card rank incorrect';end if;
 select id into a from nl_private.players where credits>=300 and not exists(select 1 from nl_private.solo_rounds where uid=players.id and result is null) limit 1;
 select id into b from nl_private.players where credits>=300 and id<>a limit 1;
 if a is null or b is null then raise exception 'Need test accounts';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 m:=public.nl_solo('status');old:=(m->>'credits')::int;
 m:=public.nl_solo('start',jsonb_build_object('mode','holdem','stake',10,'previous',m->'round'->>'id'));
 rid:=(m->'round'->>'id')::uuid;
 if jsonb_array_length(m->'round'->'hand')<>2 or jsonb_array_length(m->'round'->'dealer')<>0 or (m->>'credits')::int<>old-10 then raise exception 'Solo deal';end if;
 for k in 1..4 loop
  v:=(m->'round'->>'version')::int;act:=case when (m->'round'->>'to_call')::int>0 then 'call' else 'check' end;
  m:=public.nl_solo(act,jsonb_build_object('id',rid,'version',v));
  if k<4 and jsonb_array_length(m->'round'->'board')<>k+2 then raise exception 'Board length';end if;
 end loop;
 if m->'round'->>'result' is null or jsonb_array_length(m->'round'->'dealer')<>2 then raise exception 'No showdown';end if;
 if (m->>'credits')::int<>old-(m->'round'->>'contributed')::int+(m->'round'->>'payout')::int then raise exception 'Solo balance';end if;
 if public.nl_solo(act,jsonb_build_object('id',rid,'version',v))<>m then raise exception 'Duplicate settlement';end if;
 m:=public.nl_group('create','{"mode":"holdem"}');rid:=(m->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',b::text,true);n:=public.nl_group('join',jsonb_build_object('code',m->>'code'));
 perform set_config('request.jwt.claim.sub',a::text,true);m:=public.nl_group('start',jsonb_build_object('id',rid));
 if jsonb_array_length(m->'hand')<>2 or jsonb_array_length(m->'players'->1->'hand')<>0 then raise exception 'Multiplayer hidden card issue';end if;
 m:=public.nl_group('bet',jsonb_build_object('id',rid,'version',m->>'version'));
 perform set_config('request.jwt.claim.sub',b::text,true);n:=public.nl_group('get',jsonb_build_object('id',rid));
 if (n->>'to_call')::int<>25 then raise exception 'Call amount';end if;
 n:=public.nl_group('raise',jsonb_build_object('id',rid,'version',n->>'version'));
 perform set_config('request.jwt.claim.sub',a::text,true);m:=public.nl_group('get',jsonb_build_object('id',rid));
 m:=public.nl_group('call',jsonb_build_object('id',rid,'version',m->>'version'));
 if (m->>'round')::int<>2 or jsonb_array_length(m->'dealer')<>3 or (m->>'pot')::int<>200 then raise exception 'Flop or pot mismatch %',m;end if;
 for k in 2..4 loop
  perform set_config('request.jwt.claim.sub',a::text,true);m:=public.nl_group('get',jsonb_build_object('id',rid));m:=public.nl_group('check',jsonb_build_object('id',rid,'version',m->>'version'));
  perform set_config('request.jwt.claim.sub',b::text,true);n:=public.nl_group('get',jsonb_build_object('id',rid));n:=public.nl_group('check',jsonb_build_object('id',rid,'version',n->>'version'));
 end loop;
 if n->>'state'<>'finished' or jsonb_array_length(n->'dealer')<>5 then raise exception 'Showdown issue';end if;
 select sum(payout) into pot from nl_private.group_seats where room_id=rid;
 if pot<>200 then raise exception 'Pot not conserved';end if;
end $test$;
select 'PASS: seven-card hand ranking, private hole cards, preflop/flop/turn/river, solo balance and replay, multiplayer bet/raise/call and conserved pot' result;
rollback;