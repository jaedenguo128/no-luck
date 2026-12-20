begin;
do $test$
declare u uuid; s jsonb; q jsonb; e jsonb; k int; b int; v int; initial int; seen_extra boolean:=false;
begin
 if nl_private.cp_reel_reward(array['skull','diamond','skull'])->>'reward'<>'2' or nl_private.cp_reel_reward(array['skull','black','black'])->>'reward'<>'12' or nl_private.cp_reel_reward(array['seven','seven','seven'])->>'reward'<>'35' or nl_private.cp_reel_reward(array['diamond','crown','skull'])->>'reward'<>'0' then raise exception 'Incorrect reel payouts';end if;
 if nl_private.cp_gate(1.8)<>'extra' or nl_private.cp_gate(5.2)<>'extra' or nl_private.cp_gate(3.5)<>'spin' or nl_private.cp_gate(2.6)<>'normal' then raise exception 'Wrong lane rules';end if;
 select id into u from auth.users where email='quan@no-luck.example.com';
 perform set_config('request.jwt.claim.sub',u::text,true);update nl_private.players set credits=1000 where id=u;
 s:=public.nl_coin_pusher('enter','{}');
 for k in 1..12 loop
  update nl_private.coin_pusher set spins=1,bonus=0,next_drop_at=now()-interval '1 second' where uid=u;
  s:=public.nl_coin_pusher('status','{}');v:=(s->>'version')::int;b:=(s->>'credits')::int;
  s:=public.nl_coin_pusher('spin',jsonb_build_object('version',v));e:=s->'event';
  q:=nl_private.cp_reel_reward(array(select jsonb_array_elements_text(e->'reels')));
  if (e->>'reward')::int<>(q->>'reward')::int or e->>'match'<>q->>'match' or (s->>'bonus')::int<>(q->>'reward')::int or (s->>'credits')::int<>b then raise exception 'Spin settlement incorrect';end if;
  if public.nl_coin_pusher('spin',jsonb_build_object('version',v))<>s then raise exception 'Spin replay duplicated reward';end if;
 end loop;
 for k in 1..36 loop
  update nl_private.coin_pusher set bonus=0,next_drop_at=now()-interval '1 second' where uid=u;
  s:=public.nl_coin_pusher('status','{}');b:=(s->>'credits')::int;initial:=jsonb_array_length(s->'coins');
  s:=public.nl_coin_pusher('drop',jsonb_build_object('version',(s->>'version')::int,'x',1.8));e:=s->'event';
  if (s->>'credits')::int<>b-1+(e->>'award')::int or jsonb_array_length(s->'coins')+jsonb_array_length(e->'fall')<>initial+1 then raise exception 'Drop accounting failed';end if;
  if e->>'gate'='extra' then
   if (s->>'bonus')::int<>1 or (e->>'lane_bonus')::int<>1 then raise exception 'Extra gate reward missing';end if;
   update nl_private.coin_pusher set next_drop_at=now()-interval '1 second' where uid=u;
   b:=(s->>'credits')::int;initial:=jsonb_array_length(s->'coins');
   s:=public.nl_coin_pusher('bonus',jsonb_build_object('version',(s->>'version')::int));e:=s->'event';
   if (s->>'bonus')::int<>0 or (e->>'lane_bonus')::int<>0 or (e->>'spin_earned')::boolean or (s->>'credits')::int<>b+(e->>'award')::int or jsonb_array_length(s->'coins')+jsonb_array_length(e->'fall')<>initial+1 then raise exception 'Free drop duplicated reward or charged tokens';end if;
   seen_extra:=true;exit;
  end if;
 end loop;
 if not seen_extra then raise exception 'No extra lane encountered in test';end if;
end $test$;
select 'pair, triple, nonmatch, spin replay, side gate and free drop accounting passed' as result;
rollback;