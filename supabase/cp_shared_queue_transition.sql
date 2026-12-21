CREATE OR REPLACE FUNCTION nl_private.cp_queue_turn(u uuid, action text, payload jsonb)
 RETURNS nl_private.cp_shared_cabinet
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c nl_private.cp_shared_cabinet; t timestamptz:=clock_timestamp(); next_uid uuid; old_uid uuid;
begin
 select * into c from nl_private.cp_shared_cabinet where id=1 for update;
 update nl_private.cp_waitlist set queued=false where queued and seen_at<t-interval '40 seconds';
 update nl_private.cp_waitlist set seen_at=t where uid=u and queued and seen_at<t-interval '8 seconds';
 if c.active_uid is not null and c.active_at<=t-interval '30 seconds' then c.active_uid:=null;c.active_at:=null;c.version:=c.version+1;end if;
 if action='leave' then
  update nl_private.cp_waitlist set queued=false where uid=u and queued;
  if c.active_uid=u then c.active_uid:=null;c.active_at:=null;c.version:=c.version+1;end if;
 elsif action='enter' and c.active_uid is distinct from u then
  insert into nl_private.cp_waitlist(uid,seen_at,queued) values(u,t,true)
   on conflict(uid) do update set ticket=excluded.ticket,seen_at=excluded.seen_at,queued=true where not nl_private.cp_waitlist.queued;
 end if;
 if c.active_uid is null then
  select uid into next_uid from nl_private.cp_waitlist where queued order by ticket limit 1;
  if next_uid is not null then
   update nl_private.cp_waitlist set queued=false where uid=next_uid;
   c.active_uid:=next_uid;c.active_at:=t;c.version:=c.version+1;
  end if;
 end if;
 if action='kick' and c.active_uid is distinct from u and c.active_uid is not null
 and (payload->>'version')::int=c.version and t>=c.ready_at
 and exists(select 1 from nl_private.cp_waitlist where uid=u and queued) then
  update nl_private.players set credits=credits-100 where id=u and credits>=100;
  if not found then raise exception 'You need 100 tokens';end if;
  old_uid:=c.active_uid;
  update nl_private.cp_waitlist set queued=false where uid=u;
  insert into nl_private.cp_waitlist(uid,seen_at,queued) values(old_uid,t,true)
    on conflict(uid) do update set ticket=excluded.ticket,seen_at=excluded.seen_at,queued=true;
  c.active_uid:=u;c.active_at:=t;c.version:=c.version+1;
 end if;
 update nl_private.cp_shared_cabinet set active_uid=c.active_uid,active_at=c.active_at,version=c.version where id=1 and (active_uid,active_at,version) is distinct from (c.active_uid,c.active_at,c.version);
 return c;
end $function$;
revoke all on function nl_private.cp_queue_turn(uuid,text,jsonb) from public,anon,authenticated;
