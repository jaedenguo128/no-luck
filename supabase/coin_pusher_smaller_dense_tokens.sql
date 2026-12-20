-- A denser, fine-token cabinet. Every coin still has a unique server ID.
-- Fill empty positions and supported upper positions without touching the wallet.
create function nl_private.cp_fill_bed(old_coins jsonb, first_id integer, target integer)
returns jsonb language plpgsql set search_path='' as $fn$
declare coins jsonb:=old_coins; next_id int:=first_id; rownum int; colnum int; level int; c jsonb; q jsonb;
 x double precision;y double precision;allowed boolean; sources jsonb;
begin
 for rownum in 0..8 loop
  for colnum in 0..10 loop
   exit when jsonb_array_length(coins)>=target;
   x:=.36+colnum*.625+case when rownum%2=1 then .08 else 0 end;
   y:=1.66+rownum*.61;
   if x>6.71 then continue;end if;
   allowed:=not exists(select 1 from jsonb_array_elements(coins) t where coalesce((t->>3)::int,0)=0 and ((t->>1)::double precision-x)^2+((t->>2)::double precision-y)^2<.585*.585);
   if allowed then coins:=coins||jsonb_build_array(jsonb_build_array(next_id,round(x::numeric,3),round(y::numeric,3),0));next_id:=next_id+1;end if;
  end loop;
 end loop;
 for level in 1..3 loop
  sources:=coins;
  for c in select value from jsonb_array_elements(sources) order by mod((value->>0)::int*37,101) loop
   exit when jsonb_array_length(coins)>=target;
   if coalesce((c->>3)::int,0)<>level-1 or (c->>2)::double precision>6.5 then continue;end if;
   x:=greatest(.29,least(6.71,(c->>1)::double precision+.12*sin((c->>0)::int*2.4)));
   y:=(c->>2)::double precision+.10*cos((c->>0)::int*2.4);
   allowed:=not exists(select 1 from jsonb_array_elements(coins) t where coalesce((t->>3)::int,0)=level and ((t->>1)::double precision-x)^2+((t->>2)::double precision-y)^2<.585*.585);
   if allowed then coins:=coins||jsonb_build_array(jsonb_build_array(next_id,round(x::numeric,3),round(y::numeric,3),level));next_id:=next_id+1;end if;
  end loop;
 end loop;
 return jsonb_build_object('coins',coins,'next_id',next_id);
end $fn$;
revoke all on function nl_private.cp_fill_bed(jsonb,integer,integer) from public,anon,authenticated;

-- Broad-phase spatial buckets keep the dense pile affordable. Fine tokens
-- have radius .29, solid walls, four supported layers, and a raised front lip.
create or replace function nl_private.cp_push(old_coins jsonb, drop_x double precision, new_id int)
returns jsonb language plpgsql set search_path='' as $fn$
declare xs double precision[]:='{}';ys double precision[]:='{}';zs integer[]:='{}';ids int[]:='{}';
 ox double precision[];oy double precision[];support int[];heads int[];links int[];
 c jsonb;n int;i int;j int;k int;tick int;pass int;cx int;cy int;gx int;gy int;bucket int;
 dx double precision;dy double precision;d2 double precision;d double precision;correction double precision;plate double precision;best double precision;lift int;low int;
 frame jsonb;frames jsonb:='[]';out_ids jsonb:='[]';end_coins jsonb:='[]';
begin
 for c in select value from jsonb_array_elements(old_coins) loop
  ids:=array_append(ids,(c->>0)::int);xs:=array_append(xs,(c->>1)::double precision);ys:=array_append(ys,(c->>2)::double precision);zs:=array_append(zs,greatest(0,least(3,coalesce((c->>3)::int,0))));
 end loop;
 ids:=array_append(ids,new_id);xs:=array_append(xs,greatest(.29,least(6.71,drop_x)));ys:=array_append(ys,.48);zs:=array_append(zs,0);n:=cardinality(ids);
 if n>240 then raise exception 'The cabinet is jammed; contact the beta developer';end if;
 for tick in 1..14 loop
  plate:=.10+1.85*tick/14.0;ox:=xs;oy:=ys;support:=array_fill(0,array[n]);
  -- Determine real supports beneath the layers before driving the plate.
  for k in 1..3 loop
   for i in 1..n loop
    if zs[i]<>k or ys[i]>=7.23 then continue;end if;
    best:=.43*.43;
    for j in 1..n loop
     if zs[j]<>k-1 or ys[j]>=7.23 then continue;end if;
     dx:=xs[i]-xs[j];dy:=ys[i]-ys[j];if abs(dx)>.43 or abs(dy)>.43 then continue;end if;d2:=dx*dx+dy*dy;
     if d2<best then best:=d2;support[i]:=j;end if;
    end loop;
    if support[i]=0 then zs[i]:=zs[i]-1;end if;
   end loop;
  end loop;
  for pass in 1..3 loop
   for i in 1..n loop
    if ys[i]<7.23 then ys[i]:=greatest(ys[i],plate+.29);end if;
   end loop;
   -- Rebuild broad phase for every collision pass; only adjacent cells interact.
   heads:=array_fill(0,array[100]);links:=array_fill(0,array[n]);
   for i in 1..n loop
    if ys[i]>=7.23 then continue;end if;
    cx:=greatest(0,least(9,floor(xs[i]/.76)::int));cy:=greatest(0,least(9,floor(ys[i]/.76)::int));
    bucket:=1+cx+10*cy;links[i]:=heads[bucket];heads[bucket]:=i;
   end loop;
   for i in 1..n loop
    if ys[i]>=7.23 then continue;end if;
    cx:=greatest(0,least(9,floor(xs[i]/.76)::int));cy:=greatest(0,least(9,floor(ys[i]/.76)::int));
    for gy in greatest(0,cy-1)..least(9,cy+1) loop
     for gx in greatest(0,cx-1)..least(9,cx+1) loop
      j:=heads[1+gx+10*gy];
      while j<>0 loop
       if j>i and ys[j]<7.23 and zs[i]=zs[j] then
        dx:=xs[j]-xs[i];dy:=ys[j]-ys[i];
        if abs(dx)<.58 and abs(dy)<.58 then
         d2:=dx*dx+dy*dy;
         if d2<.3364 then
          if pass=1 and d2<.145 and zs[i]<3 and abs(dy)>.12 and mod(ids[i]+ids[j]+tick,7)=0 and greatest(ys[i],ys[j])<6.85 then
           lift:=case when ys[i]<ys[j] then i else j end;low:=case when lift=i then j else i end;
           zs[lift]:=zs[lift]+1;xs[lift]:=xs[low]+(xs[lift]-xs[low])*.56;ys[lift]:=ys[low]+(ys[lift]-ys[low])*.56;support[lift]:=low;
          else
           if d2<.000001 then dx:=.004;dy:=.008;d2:=dx*dx+dy*dy;end if;
           d:=sqrt(d2);correction:=(.58-d)*.52/d;
           xs[i]:=xs[i]-dx*correction;xs[j]:=xs[j]+dx*correction;ys[i]:=ys[i]-dy*correction;ys[j]:=ys[j]+dy*correction;
          end if;
         end if;
        end if;
       end if;
       j:=links[j];
      end loop;
     end loop;
    end loop;
   end loop;
   if pass=1 then
    for k in 1..3 loop
     for i in 1..n loop
      j:=support[i];if zs[i]<>k or j=0 or ys[i]>=7.23 then continue;end if;
      xs[i]:=xs[i]+greatest(-.10,least(.10,(xs[j]-ox[j])*.72));
      ys[i]:=ys[i]+greatest(-.09,least(.16,(ys[j]-oy[j])*.72));
     end loop;
    end loop;
   end if;
   for i in 1..n loop
    xs[i]:=greatest(.29,least(6.71,xs[i]));
    -- The front lip resists ground-layer discs. Elevated coins can ride over.
    if zs[i]=0 and ys[i]>=6.89 and ys[i]<7.23 then ys[i]:=greatest(6.86,ys[i]-.012);end if;
   end loop;
  end loop;
  -- Unsupported discs settle from the bottom up; no invisible extra coins.
  for k in 1..3 loop
   for i in 1..n loop
    if zs[i]<>k or ys[i]>=7.23 then continue;end if;
    best:=.44*.44;
    for j in 1..n loop
     if zs[j]<>k-1 or ys[j]>=7.23 then continue;end if;
     dx:=xs[i]-xs[j];dy:=ys[i]-ys[j];if abs(dx)>.44 or abs(dy)>.44 then continue;end if;d2:=dx*dx+dy*dy;
     if d2<best then best:=d2;end if;
    end loop;
    if best>=.44*.44 then zs[i]:=zs[i]-1;end if;
   end loop;
  end loop;
  if tick in (3,7,10,14) then
   frame:='[]';for i in 1..n loop
    frame:=frame||jsonb_build_array(jsonb_build_array(ids[i],round(xs[i]::numeric,3),round(ys[i]::numeric,3),zs[i]));
   end loop;frames:=frames||jsonb_build_array(frame);
  end if;
 end loop;
 for i in 1..n loop
  if ys[i]>=7.23 then out_ids:=out_ids||to_jsonb(ids[i]);
  else end_coins:=end_coins||jsonb_build_array(jsonb_build_array(ids[i],round(xs[i]::numeric,3),round(ys[i]::numeric,3),zs[i]));end if;
 end loop;
 return jsonb_build_object('coins',end_coins,'frames',frames,'fall',out_ids);
end $fn$;

create or replace function nl_private.cp_dispatch(action text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare u uuid:=auth.uid(); s nl_private.coin_pusher; p nl_private.players; rownum int; colnum int; level int;
 x double precision; y double precision; peg jsonb; r double precision; sym text; reels text[]; k int; reward int:=0;
 sim jsonb; paid boolean; falls int; award int; v int; evt jsonb;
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
   if reels[1]=reels[2] and reels[2]=reels[3] then
    reward:=case reels[1] when 'skull' then 5 when 'diamond' then 10 when 'crown' then 20 when 'seven' then 35 else 50 end;
   end if;
   s.spins:=s.spins-1;s.bonus:=reward;s.last_action:=jsonb_build_object('kind','spin','reels',reels,'reward',reward);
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
    if x between 2.95 and 4.05 then s.spins:=least(20,s.spins+1);end if;
    s.spent:=s.spent+1;
   else
    if s.bonus<=0 then raise exception 'No free bonus tokens queued';end if;
    x:=.32+random()*6.36;peg:='[]';s.bonus:=s.bonus-1;
   end if;
   sim:=nl_private.cp_push(s.coins,x,s.next_id);falls:=jsonb_array_length(sim->'fall');
   award:=least(falls,2147000000::bigint-p.credits+case when paid then 1 else 0 end)::int;
   update nl_private.players set credits=credits-(case when paid then 1 else 0 end)+award where id=u returning * into p;
   s.coins:=sim->'coins';s.collected:=s.collected+award;
   s.last_action:=jsonb_build_object('kind','drop','paid',paid,'id',s.next_id,'x',round(x::numeric,3),'path',peg,'spin_earned',paid and x between 2.95 and 4.05,'frames',sim->'frames','fall',sim->'fall','award',award);
   s.next_id:=s.next_id+1;s.next_drop_at:=clock_timestamp()+interval '0.18 seconds';
  end if;
  s.version:=s.version+1;
 else raise exception 'Unknown cabinet action';end if;
 update nl_private.coin_pusher set coins=s.coins,next_id=s.next_id,version=s.version,spins=s.spins,bonus=s.bonus,spent=s.spent,collected=s.collected,entered=s.entered,last_action=s.last_action,next_drop_at=s.next_drop_at where uid=u;
 return jsonb_build_object('available',true,'entered',s.entered,'credits',p.credits,'coins',s.coins,'spins',s.spins,'bonus',s.bonus,'spent',s.spent,'collected',s.collected,'version',s.version,'event',s.last_action);
end $fn$;


-- Exactly one beta cabinet top-up. Existing positions and IDs are preserved;
-- no direct balance credit, no reset, and no refill on page reload.
select pg_advisory_xact_lock(7312861);
with filled as (
 select uid,nl_private.cp_fill_bed(coins,next_id,125) as f
 from nl_private.coin_pusher where jsonb_array_length(coins)<125
)
update nl_private.coin_pusher t set coins=filled.f->'coins',next_id=(filled.f->>'next_id')::int,version=t.version+1,last_action=null
from filled where t.uid=filled.uid;
