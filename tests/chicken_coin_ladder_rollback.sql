begin;
do $test$
declare u uuid;s jsonb;q jsonb;v bigint;i int;previous numeric:=1;current_mult numeric;oldcredit int;
begin
 select id into u from nl_private.players where credits>=10 and not exists(select 1 from nl_private.chicken_rounds r where r.uid=players.id and r.state='active') limit 1;
 if u is null then raise exception 'Need idle test user';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 s:=public.nl_chicken('status','{}');v:=(s->>'version')::bigint;oldcredit:=(s->>'credits')::int;
 s:=public.nl_chicken('start',jsonb_build_object('version',v,'mode','hard','stake',10));
 if jsonb_array_length(s->'ladder')<>10 or (s->>'credits')::int<>oldcredit-10 then raise exception 'Start invalid';end if;
 for i in 0..9 loop
  current_mult:=(s->'ladder'->>i)::numeric;
  if current_mult<=previous then raise exception 'Nonascending coin table';end if;
  previous:=current_mult;
 end loop;
 if public.nl_chicken('start',jsonb_build_object('version',v,'mode','hard','stake',10))<>s then raise exception 'Duplicate start';end if;
 update nl_private.chicken_rounds set last_move=clock_timestamp()-interval '1 second' where uid=u;
 v:=(s->>'version')::bigint;q:=public.nl_chicken('step',jsonb_build_object('version',v));
 if q->'ladder'<>s->'ladder' then raise exception 'Coin multiplier changed';end if;
 if q->>'state'='active' then
  if (q->>'multiplier')::numeric<>(q->'ladder'->>0)::numeric then raise exception 'Wrong landed multiplier';end if;
  v:=(q->>'version')::bigint;q:=public.nl_chicken('cashout',jsonb_build_object('version',v));
  if (q->>'credits')::int<>oldcredit-10+(q->>'payout')::int then raise exception 'Incorrect credit';end if;
 elsif q->>'state'<>'crashed' or (q->>'credits')::int<>oldcredit-10 then raise exception 'Incorrect crash';end if;
end $test$;
select 'Coin ladder monotonicity, RNG crossing, wallet and replay verified' as result;
rollback;