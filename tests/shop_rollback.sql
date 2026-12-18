begin;
do $test$
declare u uuid; s jsonb; a jsonb; before_spin int; i int; rejected boolean; saved jsonb;
begin
 select id into u from nl_private.players limit 1;
 if u is null then raise exception 'No existing account to test';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 update nl_private.players set credits=0 where id=u;
 delete from nl_private.daily_rewards where uid=u;
 for i in 1..3 loop
  s:=public.nl_shop('claim','{}');
  if (s->>'credits')::int<>500 or (s->>'claims_remaining')::int<>3-i then raise exception 'Claim failed';end if;
  rejected:=false;begin perform public.nl_shop('claim','{}');exception when others then rejected:=true;end;
  if not rejected then raise exception 'Nonzero claim accepted';end if;
  update nl_private.players set credits=0 where id=u;
 end loop;
 rejected:=false;begin perform public.nl_shop('claim','{}');exception when others then rejected:=true;end;
 if not rejected then raise exception 'Fourth claim accepted';end if;
 update nl_private.players set credits=1000 where id=u;
 s:=public.nl_shop('spin','{}');a:=public.nl_shop('spin','{}');
 if s<>a or not (s->>'spun')::boolean or (s->>'credits')::int<>1000+(s->>'awarded')::int or (s->>'awarded')::int not in (100,500,1000,9000) then raise exception 'Spin/idempotence failed';end if;
 saved:=jsonb_build_object('skin','deep','hair','silver','style','hood','outfit','teal','face','visor');
 s:=public.nl_shop('avatar',jsonb_build_object('avatar',saved));
 if s->'avatar'<>saved then raise exception 'Avatar not saved';end if;
 rejected:=false;begin perform public.nl_shop('avatar','{"avatar":{"skin":"invalid"}}');exception when others then rejected:=true;end;
 if not rejected then raise exception 'Invalid avatar accepted';end if;
 update nl_private.daily_rewards set day=day-1 where uid=u;
 s:=public.nl_shop('status','{}');
 if (s->>'claims_remaining')::int<>3 or (s->>'spun')::boolean then raise exception 'Day reset failed';end if;
 if has_function_privilege('anon','public.nl_shop(text,jsonb)','EXECUTE') or has_table_privilege('authenticated','nl_private.daily_rewards','UPDATE') then raise exception 'Reward permissions unsafe';end if;
 if position('p.avatar' in pg_get_functiondef('nl_private.group_snapshot(nl_private.group_rooms,uuid)'::regprocedure))=0 then raise exception 'Avatar missing from rooms';end if;
end $test$;
select 'All reward/character assertions passed; rolling back' as result;
rollback;