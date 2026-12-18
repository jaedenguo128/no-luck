
create table if not exists nl_private.buck_solo (
 uid uuid primary key references nl_private.players(id) on delete cascade,
 id uuid not null default gen_random_uuid(), stake int not null check(stake between 1 and 10000), version int not null default 1,
 round int not null default 1, turn int not null default 1, hp int[] not null default array[5,5],
 recovery boolean[] not null default array[false,false], boost boolean[] not null default array[false,false], skip boolean[] not null default array[false,false],
 p_items text[] not null default array_fill(null::text,array[8]), a_items text[] not null default array_fill(null::text,array[8]),
 deck int[] not null default '{}', known int[] not null default array[-1,-1], p_intel jsonb not null default '{}', a_intel jsonb not null default '{}',
 seen int[] not null default '{}', flipped boolean not null default false, ai_used int not null default 0,
 result text, payout int not null default 0, event jsonb not null default '{}'
);
alter table nl_private.buck_solo enable row level security;
revoke all on nl_private.buck_solo from public,anon,authenticated;

create or replace function nl_private.buck_solo_reload(r nl_private.buck_solo) returns nl_private.buck_solo
language plpgsql set search_path='' as $$
declare n int:=4+floor(random()*case when r.round=1 then 3 else 6 end)::int; h int:=1+floor(random()*(n-1))::int; cnt int:=1+floor(random()*case when r.round=1 then 3 else 4 end)::int; pool text[]:=array['eject','lens','surge','restraint','repair','flip','borrow','receiver','serum'];i int;j int; k text;
begin
 select array_agg(case when x<=h then 1 else 0 end order by random()) into r.deck from generate_series(1,n) x;
 r.known:=array[-1,-1];r.p_intel:='{}';r.a_intel:='{}';r.seen:='{}';r.flipped:=false;
 for i in 1..cnt loop
  j:=array_position(r.p_items,null);if j is not null then r.p_items[j]:=pool[1+floor(random()*9)::int];end if;
  j:=array_position(r.a_items,null);if j is not null then r.a_items[j]:=pool[1+floor(random()*9)::int];end if;
 end loop;return r;
end $$;
create or replace function nl_private.buck_solo_usable(r nl_private.buck_solo, side int,k text) returns boolean
language plpgsql stable set search_path='' as $$
declare opp text[]:=case when side=1 then r.a_items else r.p_items end; t text;
begin
 if k is null then return false; end if;
 if k in ('repair','serum') then return not r.recovery[side] and r.hp[side] between 3 and 4;
 elsif k='surge' then return not r.boost[side];
 elsif k='restraint' then return not r.skip[3-side];
 elsif k='lens' then return r.known[side]<0 and cardinality(r.deck)>0;
 elsif k='borrow' then
  foreach t in array opp loop if t is not null and t<>'borrow' and nl_private.buck_solo_usable(r,side,t) then return true;end if;end loop;return false;
 else return k in ('eject','flip','receiver') and cardinality(r.deck)>0;end if;
end $$;
create or replace function nl_private.buck_solo_risk(r nl_private.buck_solo) returns double precision
language plpgsql stable set search_path='' as $$
declare n int;h int;a int;b int;v int;w double precision;weights double precision:=0; total double precision:=0; p double precision;
begin
 if r.known[2]>=0 then return r.known[2];end if;
 for n in 4..(case when r.round=1 then 6 else 9 end) loop
  if n<=cardinality(r.seen) then continue;end if;
  for h in 1..n-1 loop
   a:=h;b:=n-h;w:=1.0/(n-1);
   foreach v in array r.seen loop
    if (v=1 and a=0) or (v=0 and b=0) then w:=0;exit;end if;
    if v=1 then w:=w*a/(a+b);a:=a-1;else w:=w*b/(a+b);b:=b-1;end if;
   end loop;
   if w>0 then weights:=weights+w;total:=total+w*a/(a+b);end if;
  end loop;
 end loop;
 p:=case when weights>0 then total/weights else .5 end;return case when r.flipped then 1-p else p end;
end $$;
create or replace function nl_private.buck_solo_score(r nl_private.buck_solo,k text) returns double precision
language plpgsql stable set search_path='' as $$
declare p double precision:=nl_private.buck_solo_risk(r); kn int:=r.known[2];
begin
 if not nl_private.buck_solo_usable(r,2,k) or k='borrow' then return 0;end if;
 return case k when 'repair' then case when r.hp[2]=3 then 13 else 10 end
 when 'serum' then case when r.hp[2]=3 and r.hp[1]>=3 and not ('repair'=any(array_remove(r.a_items,null))) then 4.2 else 0 end
 when 'lens' then 8.8 when 'receiver' then case when kn<0 then 4.8 else 2.7 end
 when 'flip' then case when kn=0 and r.hp[1]<=case when r.boost[2] then 2 else 1 end then 12 when kn=0 and r.boost[2] then 8 else 0 end
 when 'surge' then case when r.hp[1]>1 and kn=1 then 10 when r.hp[1]>1 and p>=.68 then 6 else 0 end
 when 'restraint' then case when kn=1 then 7.2 when kn<0 and p>=.35 then 5.7 else 0 end
 when 'eject' then case when r.boost[2] and kn=0 then 6.5 else 0 end else 0 end;
end $$;
create or replace function nl_private.buck_solo_pop(r nl_private.buck_solo) returns nl_private.buck_solo
language plpgsql set search_path='' as $$
declare v int:=r.deck[1];
begin
 r.seen:=array_append(r.seen,case when r.flipped then 1-v else v end);r.flipped:=false;r.deck:=r.deck[2:cardinality(r.deck)];r.known:=array[-1,-1];
 select coalesce(jsonb_object_agg((key::int-1)::text,value),'{}') into r.p_intel from jsonb_each(r.p_intel) where key::int>1;
 select coalesce(jsonb_object_agg((key::int-1)::text,value),'{}') into r.a_intel from jsonb_each(r.a_intel) where key::int>1;
 r.known[1]:=coalesce((r.p_intel->>'1')::int,-1);r.known[2]:=coalesce((r.a_intel->>'1')::int,-1);return r;
end $$;
create or replace function nl_private.buck_solo_snapshot(r nl_private.buck_solo) returns jsonb
language sql stable set search_path='' as $$
 select case when r.id is null then null else jsonb_build_object('id',r.id,'stake',r.stake,'version',r.version,'round',r.round,'turn',r.turn,'hp',r.hp,'recovery',r.recovery,'boost',r.boost,'skip',r.skip,'p_items',r.p_items,'a_items',r.a_items,'known',r.known[1],'intel',r.p_intel,'result',r.result,'payout',r.payout,'event',r.event) end
$$;
create or replace function nl_private.buck_solo_dispatch(action text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); r nl_private.buck_solo; p nl_private.players; side int;who text; opp int; slot int; target int; steal int; k text; what text; v int; damage int:=0; pos int; i int; best double precision:=0; sc double precision; borrow_score double precision:=0; borrow_slot int; retain_turn boolean:=false; detail text; ev jsonb; st int; award int;
begin
 if u is null then raise exception 'Sign in first';end if;
 perform pg_advisory_xact_lock(7312861);perform nl_private.dispatch('profile','{}');
 select * into p from nl_private.players where id=u for update;
 select * into r from nl_private.buck_solo where uid=u for update;
 if action='status' then return jsonb_build_object('credits',p.credits,'wins',p.wins,'round',nl_private.buck_solo_snapshot(r));end if;
 if action='start' then
  if r.id is not null and (r.result is null or coalesce(payload->>'previous','')<>r.id::text) then return jsonb_build_object('credits',p.credits,'wins',p.wins,'round',nl_private.buck_solo_snapshot(r));end if;
  st:=(payload->>'stake')::int;if st is null or st<1 or st>10000 or p.credits<st then raise exception 'Invalid wager or insufficient tokens';end if;
  update nl_private.players set credits=credits-st where id=u;
  insert into nl_private.buck_solo(uid,stake) values(u,st) on conflict(uid) do update set id=gen_random_uuid(),stake=excluded.stake,version=1,round=1,turn=1,hp=array[5,5],recovery=array[false,false],boost=array[false,false],skip=array[false,false],p_items=array_fill(null::text,array[8]),a_items=array_fill(null::text,array[8]),deck='{}',known=array[-1,-1],p_intel='{}',a_intel='{}',seen='{}',flipped=false,ai_used=0,result=null,payout=0,event='{}' returning * into r;
  r:=nl_private.buck_solo_reload(r);r.event:=jsonb_build_object('kind','start','message','The chamber is sealed.');
 else
  if r.id is null or payload->>'id' is distinct from r.id::text then raise exception 'Round not found';end if;
  if r.result is not null then return jsonb_build_object('credits',p.credits,'wins',p.wins,'round',nl_private.buck_solo_snapshot(r));end if;
  if coalesce((payload->>'version')::int,-1)<>r.version then raise exception 'Stale move; reconnect';end if;
  side:=r.turn;opp:=3-side;who:=case when side=1 then 'You' else 'Dealer' end;
  if action='forfeit' then r.result:='loss';r.event:=jsonb_build_object('kind','forfeit','message','You forfeited the stake.');
  else
   if (action='ai' and side<>2) or (action<>'ai' and side<>1) then raise exception 'Wait for your turn';end if;
   if action='ai' then
    if r.ai_used<3 then
     for i in 1..8 loop sc:=nl_private.buck_solo_score(r,r.p_items[i]);if sc>borrow_score then borrow_score:=sc;borrow_slot:=i;end if;end loop;
     for i in 1..8 loop
      k:=r.a_items[i];sc:=case when k='borrow' and borrow_score>0 then borrow_score+1.1 else nl_private.buck_solo_score(r,k) end;
      if sc>best and sc>=4 then best:=sc;slot:=i;end if;
     end loop;
    end if;
    if slot is not null then what:='item';steal:=borrow_slot;r.ai_used:=r.ai_used+1;
    else what:='shoot';target:=case when r.known[2]=0 then 2 when r.known[2]=1 then 1 when nl_private.buck_solo_risk(r)>=case when r.hp[2]<=2 then .18 when r.hp[1]<=case when r.boost[2] then 2 else 1 end then .25 when r.skip[1] then .46 else .39 end then 1 else 2 end;end if;
   elsif action='item' then what:='item';slot:=(payload->>'slot')::int;steal:=(payload->>'steal')::int;
   elsif action='shoot' then what:='shoot';target:=case payload->>'target' when 'self' then 1 when 'opponent' then 2 else null end;
   else raise exception 'Unknown move';end if;
   if what='item' then
    if slot is null or slot<1 or slot>8 then raise exception 'Invalid slot';end if;
    k:=case when side=1 then r.p_items[slot] else r.a_items[slot] end;
    if not nl_private.buck_solo_usable(r,side,k) then raise exception 'Item unavailable';end if;
    if side=1 then r.p_items[slot]:=null;else r.a_items[slot]:=null;end if;
    if k='borrow' then
     if steal is null or steal<1 or steal>8 then raise exception 'Choose an opposing item';end if;
     k:=case when side=1 then r.a_items[steal] else r.p_items[steal] end;
     if k='borrow' or not nl_private.buck_solo_usable(r,side,k) then raise exception 'Item unavailable';end if;
     if side=1 then r.a_items[steal]:=null;else r.p_items[steal]:=null;end if;
    end if;
    detail:=who||' uses '||k||'.';
    if k='eject' then v:=r.deck[1];r:=nl_private.buck_solo_pop(r);detail:=case when v=1 then 'Hazard discarded.' else 'Safe result discarded.' end;
    elsif k='lens' then r.known[side]:=r.deck[1];detail:=case when side=1 then case when r.known[1]=1 then 'Current token: HAZARD.' else 'Current token: SAFE.' end else 'Dealer gains private information.' end;
    elsif k='surge' then r.boost[side]:=true;detail:='Next hazard doubles damage.';
    elsif k='restraint' then r.skip[opp]:=true;detail:='Opponent skips their next turn.';
    elsif k='repair' then r.hp[side]:=least(5,r.hp[side]+1);detail:='One life restored.';
    elsif k='flip' then r.deck[1]:=1-r.deck[1];r.flipped:=not r.flipped;
     for i in 1..2 loop if r.known[i]>=0 then r.known[i]:=1-r.known[i];end if;end loop;
     if r.p_intel ? '1' then r.p_intel:=jsonb_set(r.p_intel,'{1}',to_jsonb(1-(r.p_intel->>'1')::int));end if;
     if r.a_intel ? '1' then r.a_intel:=jsonb_set(r.a_intel,'{1}',to_jsonb(1-(r.a_intel->>'1')::int));end if;detail:='Current polarity reversed.';
    elsif k='receiver' then pos:=case when cardinality(r.deck)>1 then 2+floor(random()*(cardinality(r.deck)-1))::int else 1 end;v:=r.deck[pos];
     if side=1 then r.p_intel:=r.p_intel||jsonb_build_object(pos::text,v);detail:='Position '||pos||': '||case when v=1 then 'HAZARD.' else 'SAFE.' end;
     else r.a_intel:=r.a_intel||jsonb_build_object(pos::text,v);detail:='Dealer gains a private clue.';end if;if pos=1 then r.known[side]:=v;end if;
    elsif k='serum' then if random()<.5 then r.hp[side]:=least(5,r.hp[side]+2);detail:='Tonic restores up to two lives.';else r.hp[side]:=greatest(0,r.hp[side]-1);detail:='Tonic backfires: one life lost.';end if;
    end if;
    retain_turn:=true;ev:=jsonb_build_object('kind','item','side',side,'key',k,'message',detail);
   else
    if target is null or target not in (1,2) then raise exception 'Choose a target';end if;
    v:=r.deck[1];r:=nl_private.buck_solo_pop(r);if v=1 then damage:=case when r.boost[side] then 2 else 1 end;r.hp[target]:=greatest(0,r.hp[target]-damage);end if;r.boost[side]:=false;retain_turn:=v=0 and target=side;
    ev:=jsonb_build_object('kind','shot','side',side,'target',target,'outcome',v,'damage',damage,'message',case when v=1 then 'Hazard — '||damage||' life lost.' else 'Safe — no damage.' end);
   end if;
   for i in 1..2 loop if r.hp[i]<3 then r.recovery[i]:=true;end if;end loop;
   if r.hp[1]<=0 then r.result:='loss';elsif r.hp[2]<=0 then r.result:='win';end if;
   if r.result is null then
    if not retain_turn then
     if r.skip[opp] then r.skip[opp]:=false;ev:=ev||jsonb_build_object('skipped',opp);else r.turn:=opp;end if;
    end if;
    if what='shoot' then r.ai_used:=0;end if;
    if cardinality(r.deck)=0 then r.round:=r.round+1;r:=nl_private.buck_solo_reload(r);end if;
   end if;
   r.event:=ev;
  end if;
  if r.result='win' then award:=greatest(0,least(2*r.stake,2147000000-p.credits));r.payout:=award;update nl_private.players set credits=credits+award where id=u;end if;
  r.version:=r.version+1;
 end if;
 update nl_private.buck_solo set id=r.id,stake=r.stake,version=r.version,round=r.round,turn=r.turn,hp=r.hp,recovery=r.recovery,boost=r.boost,skip=r.skip,p_items=r.p_items,a_items=r.a_items,deck=r.deck,known=r.known,p_intel=r.p_intel,a_intel=r.a_intel,seen=r.seen,flipped=r.flipped,ai_used=r.ai_used,result=r.result,payout=r.payout,event=r.event where uid=u;
 select * into p from nl_private.players where id=u;
 return jsonb_build_object('credits',p.credits,'wins',p.wins,'round',nl_private.buck_solo_snapshot(r));
end $$;
revoke all on function nl_private.buck_solo_dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function nl_private.buck_solo_dispatch(text,jsonb) to authenticated;
create or replace function public.nl_buck_solo(action text,payload jsonb default '{}'::jsonb) returns jsonb language sql set search_path='' as $$select nl_private.buck_solo_dispatch(action,payload)$$;
revoke all on function public.nl_buck_solo(text,jsonb) from public,anon,authenticated;
grant execute on function public.nl_buck_solo(text,jsonb) to authenticated;
