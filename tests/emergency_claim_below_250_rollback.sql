begin;
do $test$
declare u uuid; r jsonb; balance int; i int; blocked boolean;
begin
 perform pg_advisory_xact_lock(7312861);
 select id into u from nl_private.players limit 1;
 if u is null then raise exception 'No test account available'; end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform public.nl_shop('status','{}');
 update nl_private.daily_rewards set claims=0 where uid=u;
 foreach balance in array array[250,251] loop
  update nl_private.players set credits=balance where id=u;
  blocked:=false;
  begin perform public.nl_shop('claim','{}'); exception when raise_exception then
   if sqlerrm <> 'Emergency tokens require a balance below 250' then raise; end if;
   blocked:=true;
  end;
  if not blocked then raise exception 'Claim accepted at %',balance; end if;
 end loop;
 i:=0;
 foreach balance in array array[249,100,0] loop
  update nl_private.players set credits=balance where id=u;
  r:=public.nl_shop('claim','{}'); i:=i+1;
  if (r->>'credits')::int<>balance+500 or (r->>'claims')::int<>i then
   raise exception 'Incorrect reward or claim count: %',r;
  end if;
 end loop;
 update nl_private.players set credits=249 where id=u;
 blocked:=false;
 begin perform public.nl_shop('claim','{}'); exception when raise_exception then
  if sqlerrm <> 'All three emergency claims have been used today' then raise; end if;
  blocked:=true;
 end;
 if not blocked then raise exception 'Fourth claim accepted'; end if;
end $test$;
select '250 and above blocked; 249, 100 and 0 granted 500; fourth claim blocked' as result;
rollback;
