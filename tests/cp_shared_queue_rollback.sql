begin;
do $test$
declare a uuid;b uuid;c uuid;s jsonb;q jsonb;v int;oldcredit int;oldcoins jsonb;evt jsonb;
begin
 select id into a from nl_private.players where name='quan';
 select id into b from nl_private.players where id<>a and credits>=100 order by id limit 1;
 select id into c from nl_private.players where id<>a and id<>b and credits>=100 order by id limit 1;
 if c is null then raise exception 'Need three eligible accounts';end if;
 update nl_private.cp_shared_cabinet set open_all=true where id=1;
 perform set_config('request.jwt.claim.sub',a::text,true);s:=nl_private.cp_shared_dispatch('enter','{}');oldcoins:=s->'coins';
 if not(s->>'entered')::boolean then raise exception 'Enter failed';end if;
 perform set_config('request.jwt.claim.sub',b::text,true);q:=nl_private.cp_shared_dispatch('enter','{}');
 if (q->>'position')::int<>1 or q->'coins'<>oldcoins then raise exception 'Queue failed';end if;
 perform set_config('request.jwt.claim.sub',c::text,true);q:=nl_private.cp_shared_dispatch('enter','{}');
 if (q->>'position')::int<>2 then raise exception 'Queue order failed';end if;
 v:=(q->>'version')::int;oldcredit:=(q->>'credits')::int;
 q:=nl_private.cp_shared_dispatch('kick',jsonb_build_object('version',v));
 if not(q->>'entered')::boolean or (q->>'credits')::int<>oldcredit-100 then raise exception 'Takeover failed';end if;
 q:=nl_private.cp_shared_dispatch('kick',jsonb_build_object('version',v));
 if (q->>'credits')::int<>oldcredit-100 then raise exception 'Replay charged twice';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);q:=nl_private.cp_shared_dispatch('status','{}');
 if (q->>'position')::int<>2 then raise exception 'Back of queue failed';end if;
 update nl_private.cp_shared_cabinet set active_at=clock_timestamp()-interval '31 seconds' where id=1;
 perform set_config('request.jwt.claim.sub',b::text,true);q:=nl_private.cp_shared_dispatch('status','{}');
 if not(q->>'entered')::boolean or q->'coins'<>oldcoins then raise exception 'Timeout failed';end if;
end $test$;
select 'FIFO, paid takeover, replay protection, shared pile and inactivity verified' as result;
rollback;