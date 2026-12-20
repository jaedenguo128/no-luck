-- Height-aware, bounded position-based token dynamics.
create or replace function nl_private.cp_push(old_coins jsonb, drop_x double precision, new_id int)
returns jsonb language plpgsql set search_path='' as $fn$
declare xs double precision[]:='{}';ys double precision[]:='{}';zs integer[]:='{}';ids int[]:='{}';
 ox double precision[];oy double precision[];support int[];c jsonb;n int;i int;j int;k int;tick int;pass int;
 dx double precision;dy double precision;d2 double precision;d double precision;correction double precision;plate double precision;best double precision;lift int;lower int;
 frame jsonb;frames jsonb:='[]';out_ids jsonb:='[]';end_coins jsonb:='[]';
begin
 for c in select value from jsonb_array_elements(old_coins) loop
  ids:=array_append(ids,(c->>0)::int);xs:=array_append(xs,(c->>1)::double precision);ys:=array_append(ys,(c->>2)::double precision);zs:=array_append(zs,greatest(0,least(2,coalesce((c->>3)::int,0))));
 end loop;
 ids:=array_append(ids,new_id);xs:=array_append(xs,greatest(.45,least(6.55,drop_x)));ys:=array_append(ys,.63);zs:=array_append(zs,0);n:=cardinality(ids);
 if n>115 then raise exception 'The cabinet is jammed; contact the beta developer';end if;
 -- Fixed stroke. Each tick tracks supports before applying the plate impulse.
 for tick in 1..12 loop
  plate:=.10+1.85*tick/12.0;ox:=xs;oy:=ys;support:=array_fill(0,array[n]);
  for i in 1..n loop
   if zs[i]=0 or ys[i]>=7.23 then continue;end if;
   best:=.67*.67;
   for j in 1..n loop
    if zs[j]<>zs[i]-1 or ys[j]>=7.23 then continue;end if;
    d2:=(xs[i]-xs[j])^2+(ys[i]-ys[j])^2;
    if d2<best then best:=d2;support[i]:=j;end if;
   end loop;
   if support[i]=0 then zs[i]:=zs[i]-1;end if;
  end loop;
  for pass in 1..2 loop
   for i in 1..n loop
    if ys[i]<7.23 then ys[i]:=greatest(ys[i],plate+.45);end if;
   end loop;
   for i in 1..n-1 loop
    if ys[i]>=7.23 then continue;end if;
    for j in i+1..n loop
     if ys[j]>=7.23 or zs[i]<>zs[j] then continue;end if;
     dx:=xs[j]-xs[i];dy:=ys[j]-ys[i];
     if abs(dx)>=.9 or abs(dy)>=.9 then continue;end if;
     d2:=dx*dx+dy*dy;
     if d2>=.81 then continue;end if;
     -- A compressed rear coin occasionally rides up its neighbor instead
     -- of forcing both discs apart. Layers are physical supports, not extra coins.
     if pass=1 and d2<.42 and zs[i]<2 and abs(dy)>.20 and mod(ids[i]+ids[j]+tick,5)=0 and greatest(ys[i],ys[j])<6.78 then
      lift:=case when ys[i]<ys[j] then i else j end;lower:=case when lift=i then j else i end;
      zs[lift]:=zs[lift]+1;xs[lift]:=xs[lower]+(xs[lift]-xs[lower])*.53;ys[lift]:=ys[lower]+(ys[lift]-ys[lower])*.53;support[lift]:=lower;
      continue;
     end if;
     if d2<.000001 then dx:=.006;dy:=.012;d2:=dx*dx+dy*dy;end if;
     d:=sqrt(d2);correction:=(.9-d)*.51/d;
     xs[i]:=xs[i]-dx*correction;xs[j]:=xs[j]+dx*correction;ys[i]:=ys[i]-dy*correction;ys[j]:=ys[j]+dy*correction;
    end loop;
   end loop;
   if pass=1 then
    -- Ride on the support as it slides. Later collisions can knock a rider off.
    for k in 1..2 loop
     for i in 1..n loop
      j:=support[i];if zs[i]<>k or j=0 or ys[i]>=7.23 then continue;end if;
      xs[i]:=xs[i]+greatest(-.15,least(.15,(xs[j]-ox[j])*.60));
      ys[i]:=ys[i]+greatest(-.12,least(.19,(ys[j]-oy[j])*.60));
     end loop;
    end loop;
   end if;
   for i in 1..n loop
    xs[i]:=greatest(.45,least(6.55,xs[i]));
    if zs[i]=0 and ys[i]>=6.91 and ys[i]<7.23 then ys[i]:=greatest(6.88,ys[i]-.021);end if;
   end loop;
  end loop;
  -- Gravity: a layer is retained only if there is a real coin under it.
  for k in reverse 2..1 loop
   for i in 1..n loop
    if zs[i]<>k or ys[i]>=7.23 then continue;end if;
    best:=.70*.70;support[i]:=0;
    for j in 1..n loop
     if zs[j]<>k-1 or ys[j]>=7.23 then continue;end if;
     d2:=(xs[i]-xs[j])^2+(ys[i]-ys[j])^2;
     if d2<best then best:=d2;support[i]:=j;end if;
    end loop;
    if support[i]=0 then zs[i]:=zs[i]-1;end if;
   end loop;
  end loop;
  if tick in (3,6,9,12) then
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
  -- One persistent starter bed: not regenerated when leaving or restarting.
  for rownum in 0..5 loop
   for colnum in 0..6 loop
    x:=.53+colnum*.97+(random()-.5)*.06;
    y:=1.67+rownum*.93+(random()-.5)*.06;
    level:=0;if mod(rownum*7+colnum,9)=4 and colnum>0 and rownum<5 then x:=x-.73;level:=1;end if;
    s.coins:=s.coins||jsonb_build_array(jsonb_build_array(s.next_id,round(x::numeric,3),round(y::numeric,3),level));s.next_id:=s.next_id+1;
   end loop;
  end loop;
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
    if x is null or not (x>=.45 and x<=6.55) then raise exception 'Invalid drop position';end if;
    peg:=jsonb_build_array(round(x::numeric,3));
    for k in 1..6 loop
     x:=greatest(.45,least(6.55,x+(case when random()<.5 then -.34 else .34 end)+(random()-.5)*.14));
     peg:=peg||to_jsonb(round(x::numeric,3));
    end loop;
    if x between 2.95 and 4.05 then s.spins:=least(20,s.spins+1);end if;
    s.spent:=s.spent+1;
   else
    if s.bonus<=0 then raise exception 'No free bonus tokens queued';end if;
    x:=.5+random()*6;peg:='[]';s.bonus:=s.bonus-1;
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

-- Preserve IDs and token counts, but give a few flat-bed coins an existing
-- support. Do not alter credits, reward counters, tokens at the payout edge,
-- or existing already-layered games.
select pg_advisory_xact_lock(7312861);
with converted as (
 select t.uid,
 jsonb_agg(
 case when mod(c.ord,8)=4 and (c.val->>2)::numeric < 5.7 and nb.val is not null then
 jsonb_build_array(c.val->0,round((nb.val->>1)::numeric+((c.val->>1)::numeric-(nb.val->>1)::numeric)*.30,3),round((nb.val->>2)::numeric+((c.val->>2)::numeric-(nb.val->>2)::numeric)*.30,3),1)
 else jsonb_build_array(c.val->0,c.val->1,c.val->2,0) end order by c.ord) coins
 from nl_private.coin_pusher t cross join lateral jsonb_array_elements(t.coins) with ordinality c(val,ord)
 left join lateral (
  select d.val from jsonb_array_elements(t.coins) with ordinality d(val,ord)
  where d.ord<>c.ord and mod(d.ord,8)<>4 and (d.val->>2)::numeric<5.7
    and ((d.val->>1)::numeric-(c.val->>1)::numeric)^2+((d.val->>2)::numeric-(c.val->>2)::numeric)^2<1.5
  order by ((d.val->>1)::numeric-(c.val->>1)::numeric)^2+((d.val->>2)::numeric-(c.val->>2)::numeric)^2 limit 1
 ) nb on true
 where not exists(select 1 from jsonb_array_elements(t.coins) z where jsonb_array_length(z)>3)
 group by t.uid
)
update nl_private.coin_pusher t set coins=converted.coins,version=t.version+1,last_action=null from converted where t.uid=converted.uid;
