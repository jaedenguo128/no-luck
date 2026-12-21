begin;
do $test$
declare a uuid;b uuid;s jsonb;q jsonb;v int;before_credit int;before_count int;evt jsonb;
begin
 select id into a from nl_private.players where name='quan';
 select id into b from nl_private.players where id<>a order by id limit 1;
 update nl_private.cp_shared_cabinet set open_all=true where id=1;
 insert into nl_private.coin_pusher(uid,spins,bonus) values(a,3,0),(b,1,0) on conflict(uid) do update set spins=excluded.spins,bonus=0;
 perform set_config('request.jwt.claim.sub',a::text,true);s:=nl_private.cp_shared_dispatch('enter','{}');
 v:=(s->>'version')::int;before_credit:=(s->>'credits')::int;before_count:=jsonb_array_length(s->'coins');
 q:=nl_private.cp_shared_dispatch('drop',jsonb_build_object('version',v,'x',3.5));evt:=q->'event';
 if (q->>'credits')::int<>before_credit-1+(evt->>'award')::int or jsonb_array_length(q->'coins')+jsonb_array_length(evt->'fall')+jsonb_array_length(evt->'lost')<>before_count+1 then raise exception 'Conservation failed';end if;
 s:=nl_private.cp_shared_dispatch('drop',jsonb_build_object('version',v,'x',3.5));
 if s->'credits'<>q->'credits' or s->'coins'<>q->'coins' then raise exception 'Duplicate drop';end if;
 perform set_config('request.jwt.claim.sub',b::text,true);s:=nl_private.cp_shared_dispatch('enter','{}');
 if s->'coins'<>q->'coins' or (s->>'spins')::int<>1 then raise exception 'Shared state/individual spins failed';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);s:=nl_private.cp_shared_dispatch('leave','{}');
 update nl_private.cp_shared_cabinet set ready_at=clock_timestamp()-interval '1 second' where id=1;
 perform set_config('request.jwt.claim.sub',b::text,true);s:=nl_private.cp_shared_dispatch('status','{}');s:=nl_private.cp_shared_dispatch('spin',jsonb_build_object('version',(s->>'version')::int));
 if (s->>'spins')::int<>0 or jsonb_array_length(s->'event'->'reels')<>3 then raise exception 'Spin failed';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);s:=nl_private.cp_shared_dispatch('status','{}');
 if (s->>'spins')::int<3 or s->'event'<>'null'::jsonb then raise exception 'Spin privacy failed';end if;
end $test$;
select 'Drop conservation, wallet accounting, replay and private spins verified' as result;
rollback;