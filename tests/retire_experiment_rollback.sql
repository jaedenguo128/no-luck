begin;
do $test$ declare u uuid; r jsonb; rejected boolean; m text; before_profile jsonb; after_profile jsonb;
begin
select p.id into u from nl_private.players p where credits>=50 and not exists(select 1 from nl_private.group_seats s join nl_private.group_rooms q on q.id=s.room_id where s.uid=p.id and q.state in ('waiting','active')) and not exists(select 1 from nl_private.matches q where (q.host=p.id or q.guest=p.id) and q.state in ('waiting','active')) limit 1;
if u is null then raise exception 'No free account for rollback test';end if;
perform set_config('request.jwt.claim.sub',u::text,true);
before_profile:=nl_private.dispatch('profile','{}');
rejected:=false;begin perform nl_private.group_dispatch('create','{"mode":"experiment"}');exception when others then if sqlerrm='Choose a game mode' then rejected:=true;else raise;end if;end;
if not rejected then raise exception 'Retired group mode accepted';end if;
rejected:=false;begin perform nl_private.dispatch('create','{"mode":"experiment"}');exception when others then if sqlerrm='Unknown mode' then rejected:=true;else raise;end if;end;
if not rejected then raise exception 'Retired duel accepted';end if;
foreach m in array array['buckshot','holdem'] loop
 r:=nl_private.group_dispatch('create',jsonb_build_object('mode',m));
 if r->>'mode'<>m or r->>'state'<>'waiting' then raise exception 'Supported room failed';end if;
 perform nl_private.group_dispatch('leave',jsonb_build_object('id',r->>'id'));
end loop;
after_profile:=nl_private.dispatch('profile','{}');if before_profile<>after_profile then raise exception 'Profile changed';end if;
end $test$;
select 'Experiment retired; Buckshot and Holdem create/leave unchanged; profile unchanged' as result;
rollback;