begin;
do $test$
declare u uuid;s jsonb;t jsonb;v bigint;b int;
begin
 select id into u from nl_private.players where credits>=10 order by id limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);s:=public.nl_chicken('status','{}');b:=(s->>'credits')::int;v:=(s->>'version')::bigint;
 if s->>'state'='active' then raise exception 'Test account already playing';end if;
 t:=public.nl_chicken('start',jsonb_build_object('version',v,'mode','easy','stake',10));
 if t->>'state'<>'active' or (t->>'credits')::int<>b-10 then raise exception 'Debit failed';end if;
 s:=public.nl_chicken('start',jsonb_build_object('version',v,'mode','easy','stake',10));if s<>t then raise exception 'Duplicate stake';end if;
 update nl_private.chicken_rounds set last_move=clock_timestamp()-interval '1 second' where uid=u;
 v:=(s->>'version')::bigint;t:=public.nl_chicken('step',jsonb_build_object('version',v));
 s:=public.nl_chicken('step',jsonb_build_object('version',v));if s<>t then raise exception 'Duplicate step';end if;
 if t->>'state'='active' then
  v:=(t->>'version')::bigint;s:=public.nl_chicken('cashout',jsonb_build_object('version',v));
  if (s->>'credits')::int<>b-10+(s->>'payout')::int or s->>'state'<>'cashed' then raise exception 'Cashout failed';end if;
  if public.nl_chicken('cashout',jsonb_build_object('version',v))<>s then raise exception 'Duplicate payout';end if;
 elsif t->>'state'<>'crashed' or (t->>'credits')::int<>b-10 then raise exception 'Crash failed';end if;
end $test$;
select 'Chicken debit, lane resolution, settlement and replay passed' as result;
rollback;