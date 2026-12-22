begin;
do $test$
declare u uuid; s jsonb; t jsonb;
begin
 select p.id into u from nl_private.players p left join nl_private.chicken_rounds r on r.uid=p.id where p.credits>=1 and coalesce(r.state,'idle')<>'active' limit 1;
 if u is null then raise exception 'No eligible test account';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 s:=public.nl_chicken('status','{}');
 begin
  perform public.nl_chicken('start',jsonb_build_object('version',s->'version','stake',0,'mode','easy'));
  raise exception 'Unexpected zero stake accepted';
 exception when others then
  if sqlerrm not like 'Choose a valid stake%' then raise;end if;
 end;
 t:=public.nl_chicken('start',jsonb_build_object('version',s->'version','stake',1,'mode','easy'));
 if (t->>'stake')::int<>1 or t->>'state'<>'active' or (t->>'credits')::int<>(s->>'credits')::int-1 then raise exception 'Positive stake did not start correctly';end if;
end $test$;
rollback;
select 'Zero stake rejected and one-token stake accepted; changes rolled back' as result;