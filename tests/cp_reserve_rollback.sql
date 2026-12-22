begin;
do $test$
declare u uuid;s jsonb;t jsonb;evt jsonb;v int;before_credit int;before_count int;k int;c nl_private.cp_shared_cabinet;
begin
 select id into u from nl_private.players where credits>=10 order by id limit 1;
 perform pg_advisory_xact_lock(7312861);perform set_config('request.jwt.claim.sub',u::text,true);
 update nl_private.cp_shared_cabinet set active_uid=u,active_at=clock_timestamp(),ready_at=clock_timestamp()-interval '1 second',paid_total=0,paid_out=0,payout_reserve=0 where id=1;
 insert into nl_private.coin_pusher(uid,bonus) values(u,0) on conflict(uid) do update set bonus=0;
 for k in 1..8 loop
  update nl_private.cp_shared_cabinet set ready_at=clock_timestamp()-interval '1 second' where id=1;
  update nl_private.coin_pusher set bonus=0 where uid=u;
  s:=public.nl_coin_pusher('status','{}');v:=(s->>'version')::int;before_credit:=(s->>'credits')::int;before_count:=jsonb_array_length(s->'coins');
  t:=public.nl_coin_pusher('drop',jsonb_build_object('version',v,'x',case when k%2=0 then .4 else 3.5 end));evt:=t->'event';
  if (t->>'credits')::int<>before_credit-1+(evt->>'award')::int or jsonb_array_length(t->'coins')+jsonb_array_length(evt->'fall')+jsonb_array_length(evt->'lost')<>before_count+1 then raise exception 'Conservation failed';end if;
  if (evt->>'award')::int+(evt->>'overflow')::int<>jsonb_array_length(evt->'fall') then raise exception 'Overflow mismatch';end if;
 end loop;
 select * into c from nl_private.cp_shared_cabinet where id=1;
 if c.paid_total<>8 or c.paid_out>7 or c.payout_reserve<>7.60-c.paid_out then raise exception 'Reserve constraint incorrect';end if;
end $test$;
select 'Pusher paid-drop conservation, loss pockets and cumulative reserve passed' as result;
rollback;