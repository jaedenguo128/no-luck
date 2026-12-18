do $test$ declare r nl_private.group_rooms; m nl_private.matches; u uuid; a jsonb; b jsonb;
begin
select q.* into r from nl_private.group_rooms q where q.mode='buckshot' and exists(select 1 from nl_private.group_seats s where s.room_id=q.id) limit 1;
if not found then raise exception 'No Buckshot room for snapshot test';end if;
select uid into u from nl_private.group_seats where room_id=r.id limit 1;
r.deck:=array[0,0,1];a:=nl_private.group_snapshot(r,u);
r.deck:=array[1,1,1,0,1];b:=nl_private.group_snapshot(r,u);
if a is null or a<>b or a ?| array['hazards','safe','anomalies','deck','remaining'] or not (a ? 'known' and a ? 'items') then raise exception 'Multiplayer chamber leak or missing item information';end if;
m.host:=u;m.mode:='buckshot';m.deck:=array[0,0,1];m.known:=array[1,-1];a:=nl_private.snapshot(m,u);
m.deck:=array[1,1,0,1];b:=nl_private.snapshot(m,u);
if a is null or a<>b or a ?| array['hazards','safe','anomalies','deck','remaining'] or a->>'known'<>'1' then raise exception 'Legacy chamber leak or missing item information';end if;
end $test$;
select 'Both online snapshots conceal the chamber while retaining private clues' as result;