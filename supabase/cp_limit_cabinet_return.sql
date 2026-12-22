CREATE OR REPLACE FUNCTION nl_private.cp_shared_dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); c nl_private.cp_shared_cabinet; prior nl_private.cp_shared_cabinet; p nl_private.players; s nl_private.coin_pusher;
 t timestamptz; ms bigint; stroke bigint; v int; x double precision; r double precision; sym text; reels text[]; peg jsonb;
 gate_kind text:='normal'; k int; paid boolean; sim jsonb; reward int; award int; spin_result jsonb; position int; queue_names jsonb; evt jsonb;
begin
 if u is null or not exists(select 1 from nl_private.players where id=u) then raise exception 'Sign in first';end if;
 perform pg_advisory_xact_lock(7312861);
 select * into prior from nl_private.cp_shared_cabinet where id=1 for update;
 if not prior.open_all and not exists(select 1 from auth.users a join nl_private.players p0 on p0.id=a.id where a.id=u and a.email='quan@no-luck.example.com' and p0.name='quan') then raise exception 'Coin Pusher beta is not available to this account';end if;
 if action not in ('status','enter','leave','kick','drop','bonus','spin') then raise exception 'Unknown cabinet action';end if;
 t:=clock_timestamp();v:=(payload->>'version')::int;
 c:=nl_private.cp_queue_turn(u,action,payload);
 select * into p from nl_private.players where id=u;
 select * into s from nl_private.coin_pusher where uid=u;
 if action='kick' and c.active_uid=u and prior.active_uid is distinct from u and prior.active_uid is not null and prior.version=v and c.version=v+1 and prior.active_at>t-interval '30 seconds' and prior.ready_at<=t then
  evt:=jsonb_build_object('kind','kick','cost',100);
 elsif action in ('drop','bonus','spin') then
  if c.active_uid is distinct from u then raise exception 'Wait for your turn';end if;
  if v=c.version then
   if t<c.ready_at then raise exception 'Wait for the cabinet cycle';end if;
   insert into nl_private.coin_pusher(uid) values(u) on conflict(uid) do nothing;
   select * into s from nl_private.coin_pusher where uid=u for update;
   if action='spin' then
    if s.spins<=0 or s.bonus>0 then raise exception 'No bonus spin ready';end if;
    reels:='{}';
    for k in 1..3 loop
     r:=random();sym:=case when r<.45 then 'skull' when r<.73 then 'diamond' when r<.90 then 'crown' when r<.98 then 'seven' else 'black' end;reels:=array_append(reels,sym);
    end loop;
    spin_result:=nl_private.cp_reel_reward(reels);reward:=(spin_result->>'reward')::int;s.spins:=s.spins-1;s.bonus:=reward;
    evt:=jsonb_build_object('kind','spin','reels',reels,'reward',reward,'match',spin_result->>'match','symbol',spin_result->>'symbol');
    c.ready_at:=clock_timestamp()+interval '1.5 seconds';
   else
    paid:=action='drop';
    if paid then
     if s.bonus>0 then raise exception 'Finish dropping your bonus tokens first';end if;
     if p.credits<1 then raise exception 'You need one token to drop';end if;
     x:=(payload->>'x')::double precision;if x is null or not(x>=.29 and x<=6.71) then raise exception 'Invalid drop position';end if;
     peg:=jsonb_build_array(round(x::numeric,3));
     for k in 1..6 loop
      x:=greatest(.29,least(6.71,x+(case when random()<.5 then -.34 else .34 end)+(random()-.5)*.14));peg:=peg||to_jsonb(round(x::numeric,3));
     end loop;
     gate_kind:=nl_private.cp_gate(x);if gate_kind='spin' then s.spins:=least(20,s.spins+1);elsif gate_kind='extra' then s.bonus:=1;end if;s.spent:=s.spent+1;
    else
     if s.bonus<=0 then raise exception 'No free bonus tokens queued';end if;x:=.32+random()*6.36;peg:='[]';s.bonus:=s.bonus-1;
    end if;
    sim:=nl_private.cp_shared_push(c.coins,x,c.next_id);
    select * into p from nl_private.players where id=u for update;
    if paid then c.paid_total:=c.paid_total+1;c.payout_reserve:=c.payout_reserve+.95;end if;
    award:=least(jsonb_array_length(sim->'fall'),floor(c.payout_reserve),greatest(0,2147000000::bigint-p.credits+case when paid then 1 else 0 end))::int;
    c.paid_out:=c.paid_out+award;c.payout_reserve:=c.payout_reserve-award;
    update nl_private.players set credits=credits-(case when paid then 1 else 0 end)+award where id=u and (not paid or credits>=1) returning * into p;
    if not found then raise exception 'Not enough tokens';end if;
    c.coins:=sim->'coins';s.collected:=s.collected+award;
    ms:=floor(extract(epoch from clock_timestamp())*1000)::bigint;stroke:=((ms+1050+5399)/5400)*5400;
    evt:=jsonb_build_object('kind','drop','paid',paid,'id',c.next_id,'x',round(x::numeric,3),'path',peg,'spin_earned',paid and gate_kind='spin','lane_bonus',case when paid and gate_kind='extra' then 1 else 0 end,'gate',gate_kind,'frames',sim->'frames','fall',sim->'fall','lost',sim->'lost','award',award,'overflow',jsonb_array_length(sim->'fall')-award,'stroke_ms',stroke);
    c.next_id:=c.next_id+1;c.ready_at:=to_timestamp((stroke+3050)/1000.0);
   end if;
   c.version:=c.version+1;c.active_at:=clock_timestamp();
   update nl_private.coin_pusher set spins=s.spins,bonus=s.bonus,spent=s.spent,collected=s.collected,last_action=evt,version=c.version where uid=u;
   update nl_private.cp_shared_cabinet set coins=c.coins,next_id=c.next_id,version=c.version,active_at=c.active_at,ready_at=c.ready_at,paid_total=c.paid_total,paid_out=c.paid_out,payout_reserve=c.payout_reserve where id=1;
  end if;
 end if;
 select count(*)+1 into position from nl_private.cp_waitlist where queued and ticket<(select ticket from nl_private.cp_waitlist where uid=u and queued);
 if not exists(select 1 from nl_private.cp_waitlist where uid=u and queued) then position:=null;end if;
 select coalesce(jsonb_agg(name order by ticket),'[]'::jsonb) into queue_names from (select q.ticket,p0.name from nl_private.cp_waitlist q join nl_private.players p0 on p0.id=q.uid where q.queued order by q.ticket limit 30) a;
 return jsonb_build_object('available',true,'entered',coalesce(c.active_uid=u,false),'active_name',(select name from nl_private.players where id=c.active_uid),'queue',queue_names,'position',position,'credits',p.credits,'coins',c.coins,'spins',coalesce(s.spins,0),'bonus',coalesce(s.bonus,0),'spent',coalesce(s.spent,0),'collected',coalesce(s.collected,0),'version',c.version,'event',evt,'server_ms',floor(extract(epoch from clock_timestamp())*1000)::bigint,'ready_ms',floor(extract(epoch from c.ready_at)*1000)::bigint,'expires_ms',floor(extract(epoch from c.active_at+interval '30 seconds')*1000)::bigint);
end $function$;
