begin;
do $test$
declare u uuid; outsider uuid:=gen_random_uuid(); s jsonb; a jsonb; original int; n int; v int; before_count int; total int:=0; t int; blocked boolean:=false; r int;
begin
 select id into u from auth.users where email='quan@no-luck.example.com';
 if u is null then raise exception 'Beta account missing';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 begin perform public.nl_coin_pusher('status','{}');exception when others then blocked:=true;end;
 if not blocked then raise exception 'Beta access failed';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 update nl_private.players set credits=1000 where id=u;
 s:=public.nl_coin_pusher('enter','{}');before_count:=jsonb_array_length(s->'coins');if before_count<100 then raise exception 'Dense bed not filled';end if;original:=(s->>'credits')::int;
 if not exists(select 1 from jsonb_array_elements(s->'coins') c where (c->>3)::int>0) then raise exception 'No initial stacked coins';end if;
 for n in 1..60 loop
  update nl_private.coin_pusher set next_drop_at=now()-interval '1 second' where uid=u;
  v:=(s->>'version')::int;s:=public.nl_coin_pusher('drop',jsonb_build_object('version',v,'x',.50+mod(n,7)*.93));
  r:=(s->'event'->>'award')::int;total:=total+r;
  if (s->>'credits')::int<>original-n+total then raise exception 'Balance mismatch %',s;end if;
  if jsonb_array_length(s->'coins')<>before_count+n-total then raise exception 'Coin conservation error';end if;
 if exists(select 1 from jsonb_array_elements(s->'coins') c where jsonb_array_length(c)<>4 or (c->>3)::int not between 0 and 3) then raise exception 'Invalid coin height';end if;
  a:=public.nl_coin_pusher('drop',jsonb_build_object('version',v,'x',3.5));
  if a<>s then raise exception 'Duplicate drop charged';end if;
 end loop;
 if total<1 then raise exception 'No coin passed edge after 60 pushes';end if;
 update nl_private.coin_pusher set spins=1,next_drop_at=now()-interval '1 second' where uid=u;
 s:=public.nl_coin_pusher('spin',jsonb_build_object('version',(s->>'version')::int));
 if (s->>'spins')::int<>0 or jsonb_array_length(s->'event'->'reels')<>3 then raise exception 'Spin settlement failed';end if;
 if (s->>'bonus')::int<>0 and not (s->'event'->'reels'->>0=s->'event'->'reels'->>1 and s->'event'->'reels'->>1=s->'event'->'reels'->>2) then raise exception 'Award on nonmatch';end if;
 update nl_private.coin_pusher set bonus=1,next_drop_at=now()-interval '1 second' where uid=u;
 t:=(s->>'credits')::int;s:=public.nl_coin_pusher('bonus',jsonb_build_object('version',(s->>'version')::int));
 if (s->>'credits')::int<>t+(s->'event'->>'award')::int or (s->>'bonus')::int<>0 then raise exception 'Bonus not free';end if;
 a:=public.nl_coin_pusher('leave','{}');s:=public.nl_coin_pusher('enter','{}');if a->'coins'<>s->'coins' then raise exception 'Reset duplicated coins';end if;
 raise notice '60 drops, % coins collected, % on bed',total,jsonb_array_length(s->'coins');
end $test$;
select 'private access, physics conservation, debit, replay, spin, free bonus and persistence passed' as result;
rollback;