-- Private bonus rules: independent reels, lower payouts for pairs, and
-- narrow extra-coin gates. Only paid drops may trigger gate rewards.
create function nl_private.cp_reel_reward(reels text[])
returns jsonb language plpgsql immutable set search_path='' as $fn$
declare symbol text; kind text:='none'; reward int:=0;
begin
 if cardinality(reels)<>3 or exists(select 1 from unnest(reels) r where r is null or r not in ('skull','diamond','crown','seven','black')) then raise exception 'Invalid reel symbols';end if;
 if reels[1]=reels[2] and reels[2]=reels[3] then
  symbol:=reels[1];kind:='triple';reward:=case symbol when 'skull' then 5 when 'diamond' then 10 when 'crown' then 20 when 'seven' then 35 else 50 end;
 elsif reels[1]=reels[2] or reels[1]=reels[3] or reels[2]=reels[3] then
  symbol:=case when reels[1]=reels[2] or reels[1]=reels[3] then reels[1] else reels[2] end;
  kind:='pair';reward:=case symbol when 'skull' then 2 when 'diamond' then 3 when 'crown' then 5 when 'seven' then 8 else 12 end;
 end if;
 return jsonb_build_object('match',kind,'reward',reward,'symbol',symbol);
end $fn$;
revoke all on function nl_private.cp_reel_reward(text[]) from public,anon,authenticated;

create function nl_private.cp_gate(x double precision)
returns text language sql immutable set search_path='' as $fn$
select case when x>=2.95 and x<=4.05 then 'spin'
 when (x>=1.45 and x<2.15) or (x>4.85 and x<=5.55) then 'extra'
 else 'normal' end
$fn$;
revoke all on function nl_private.cp_gate(double precision) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION nl_private.cp_dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); s nl_private.coin_pusher; p nl_private.players; rownum int; colnum int; level int;
 x double precision; y double precision; peg jsonb; r double precision; sym text; reels text[]; k int; reward int:=0;
 sim jsonb; paid boolean; falls int; award int; v int; evt jsonb; spin_result jsonb; gate_kind text:='normal';
begin
 -- Always verify the canonical account, never user-editable JWT metadata.
 if u is null or not exists(select 1 from auth.users a join nl_private.players p0 on p0.id=a.id where a.id=u and a.email='quan@no-luck.example.com' and p0.name='quan') then
  raise exception 'Coin Pusher beta is not available to this account';
 end if;
 perform pg_advisory_xact_lock(7312861);
 select * into p from nl_private.players where id=u for update;
 select * into s from nl_private.coin_pusher where uid=u for update;
 if not found then
  if action='status' then return jsonb_build_object('available',true,'entered',false,'credits',p.credits);end if;
  if action<>'enter' then raise exception 'Enter the cabinet first';end if;
  insert into nl_private.coin_pusher(uid) values(u) returning * into s;
  -- Seed a full cabinet just once; all later drops remain server-accounted.
  evt:=nl_private.cp_fill_bed('[]'::jsonb,1,125);s.coins:=evt->'coins';s.next_id:=(evt->>'next_id')::int;
  update nl_private.coin_pusher set coins=s.coins,next_id=s.next_id where uid=u;
 end if;
 if action='enter' then
  s.entered:=true;
 elsif action='leave' then
  s.entered:=false;
 elsif action='status' then
  null;
 elsif action in ('drop','bonus','spin') then
  if not s.entered then raise exception 'Enter the cabinet first';end if;
  v:=(payload->>'version')::int;
  if v is distinct from s.version then
   -- Return the committed snapshot, not a second debit or spin.
   return jsonb_build_object('available',true,'entered',s.entered,'credits',p.credits,'coins',s.coins,'spins',s.spins,'bonus',s.bonus,'spent',s.spent,'collected',s.collected,'version',s.version,'event',s.last_action);
  end if;
  if clock_timestamp()<s.next_drop_at then raise exception 'Wait for the cabinet cycle';end if;
  if action='spin' then
   if s.spins<=0 or s.bonus>0 then raise exception 'No bonus spin ready';end if;
   reels:='{}';
   for k in 1..3 loop
    r:=random();sym:=case when r<.45 then 'skull' when r<.73 then 'diamond' when r<.90 then 'crown' when r<.98 then 'seven' else 'black' end;
    reels:=array_append(reels,sym);
   end loop;
   spin_result:=nl_private.cp_reel_reward(reels);reward:=(spin_result->>'reward')::int;
   s.spins:=s.spins-1;s.bonus:=reward;s.last_action:=jsonb_build_object('kind','spin','reels',reels,'reward',reward,'match',spin_result->>'match','symbol',spin_result->>'symbol');
   s.next_drop_at:=clock_timestamp()+interval '1.5 seconds';
  else
   paid:=action='drop';
   if paid then
    if s.bonus>0 then raise exception 'Finish dropping your bonus tokens first';end if;
    if p.credits<1 then raise exception 'You need one shared token to drop';end if;
    x:=(payload->>'x')::double precision;
    if x is null or not (x>=.29 and x<=6.71) then raise exception 'Invalid drop position';end if;
    peg:=jsonb_build_array(round(x::numeric,3));
    for k in 1..6 loop
     x:=greatest(.29,least(6.71,x+(case when random()<.5 then -.34 else .34 end)+(random()-.5)*.14));
     peg:=peg||to_jsonb(round(x::numeric,3));
    end loop;
    gate_kind:=nl_private.cp_gate(x);
    if gate_kind='spin' then s.spins:=least(20,s.spins+1);
    elsif gate_kind='extra' then s.bonus:=1;end if;
    s.spent:=s.spent+1;
   else
    if s.bonus<=0 then raise exception 'No free bonus tokens queued';end if;
    x:=.32+random()*6.36;peg:='[]';s.bonus:=s.bonus-1;
   end if;
   sim:=nl_private.cp_push(s.coins,x,s.next_id);falls:=jsonb_array_length(sim->'fall');
   award:=least(falls,2147000000::bigint-p.credits+case when paid then 1 else 0 end)::int;
   update nl_private.players set credits=credits-(case when paid then 1 else 0 end)+award where id=u returning * into p;
   s.coins:=sim->'coins';s.collected:=s.collected+award;
   s.last_action:=jsonb_build_object('kind','drop','paid',paid,'id',s.next_id,'x',round(x::numeric,3),'path',peg,'spin_earned',paid and gate_kind='spin','lane_bonus',case when paid and gate_kind='extra' then 1 else 0 end,'gate',gate_kind,'frames',sim->'frames','fall',sim->'fall','award',award);
   s.next_id:=s.next_id+1;s.next_drop_at:=clock_timestamp()+interval '0.18 seconds';
  end if;
  s.version:=s.version+1;
 else raise exception 'Unknown cabinet action';end if;
 update nl_private.coin_pusher set coins=s.coins,next_id=s.next_id,version=s.version,spins=s.spins,bonus=s.bonus,spent=s.spent,collected=s.collected,entered=s.entered,last_action=s.last_action,next_drop_at=s.next_drop_at where uid=u;
 return jsonb_build_object('available',true,'entered',s.entered,'credits',p.credits,'coins',s.coins,'spins',s.spins,'bonus',s.bonus,'spent',s.spent,'collected',s.collected,'version',s.version,'event',s.last_action);
end $function$;
