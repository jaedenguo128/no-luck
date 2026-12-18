create table nl_private.group_rooms (
 id uuid primary key default gen_random_uuid(), code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
 host uuid not null references nl_private.players(id), mode text not null check(mode in ('buckshot','experiment','blackjack')),
 state text not null default 'waiting' check(state in ('waiting','active','finished','cancelled')),
 turn int, round int not null default 1, version int not null default 1,
 deck int[] not null default '{}', dealer int[] not null default '{}',
 event text not null default 'Room created.', history text[] not null default '{}', updated timestamptz not null default now()
);
create table nl_private.group_seats (
 room_id uuid not null references nl_private.group_rooms(id) on delete cascade, seat int not null check(seat between 1 and 6),
 uid uuid not null references nl_private.players(id), hp int not null default 5,
 items text[] not null default '{}', known int not null default -1, boost boolean not null default false, skip boolean not null default false,
 hand int[] not null default '{}', status text not null default 'ready', result text, payout int not null default 0,
 primary key(room_id,seat), unique(room_id,uid)
);
create index group_seats_uid on nl_private.group_seats(uid);
alter table nl_private.group_rooms enable row level security;
alter table nl_private.group_seats enable row level security;
revoke all on nl_private.group_rooms,nl_private.group_seats from public,anon,authenticated;
create function nl_private.bj_value(cards int[]) returns int language plpgsql immutable set search_path='' as $$
declare n int; total int:=0; aces int:=0; rank int;
begin
 foreach n in array cards loop
  rank:=1+((n-1)%13); total:=total+least(rank,10); if rank=1 then aces:=aces+1;end if;
 end loop;
 if aces>0 and total+10<=21 then total:=total+10;end if;
 return total;
end $$;
create function nl_private.group_snapshot(r nl_private.group_rooms,u uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',r.id,'code',r.code,'mode',r.mode,'state',r.state,'host',r.host=u,'seat',s.seat,'your_turn',r.turn=s.seat,
 'round',r.round,'version',r.version,'event',r.event,'history',r.history,'cap',case when r.mode='experiment' then 3 else 5 end,
 'hp',s.hp,'items',s.items,'known',s.known,'boost',s.boost,'hand',s.hand,'total',nl_private.bj_value(s.hand),
 'result',s.result,'payout',s.payout,'turn_seat',r.turn,'can_timeout',r.state='active' and now()-r.updated>interval '5 minutes' and r.turn<>s.seat,
 'hazards',case when r.mode<>'blackjack' then cardinality(array_positions(r.deck,1)) else 0 end,
 'safe',case when r.mode<>'blackjack' then cardinality(array_positions(r.deck,0)) else 0 end,
 'anomalies',case when r.mode='experiment' then cardinality(array_positions(r.deck,2)) else 0 end,
 'dealer',case when r.state='finished' then r.dealer else r.dealer[1:1] end,
 'dealer_total',case when r.state='finished' then nl_private.bj_value(r.dealer) else nl_private.bj_value(r.dealer[1:1]) end,
 'players',(select jsonb_agg(jsonb_build_object('seat',x.seat,'name',p.name,'hp',x.hp,'status',x.status,'items',cardinality(x.items),'hand',x.hand,'total',nl_private.bj_value(x.hand),'result',x.result,'payout',x.payout) order by x.seat)
 from nl_private.group_seats x join nl_private.players p on p.id=x.uid where x.room_id=r.id))
 from nl_private.group_seats s where s.room_id=r.id and s.uid=u
$$;
create function nl_private.group_dispatch(action text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); r nl_private.group_rooms; s nl_private.group_seats; t nl_private.group_seats; x nl_private.group_seats;
 pname text; chosen text; idx int; target int; nextseat int; livecount int; countseat int; shell int; dmg int; n int; score int; dealer_score int;
 outcome text; prize int; retain boolean:=false; finish boolean:=false; ev text; cap int;
begin
 if u is null then raise exception 'Sign in first'; end if;
 perform pg_advisory_xact_lock(7312861);
 -- Reuse the existing account initialization/validation.
 perform nl_private.dispatch('profile','{}'::jsonb);
 select name into pname from nl_private.players where id=u;
 if action='resume' then
  select q.* into r from nl_private.group_rooms q join nl_private.group_seats z on z.room_id=q.id where z.uid=u and q.state in ('active','waiting') order by q.updated desc limit 1;
  if not found then return 'null'::jsonb;end if;return nl_private.group_snapshot(r,u);
 end if;
 if action in ('create','join') then
  if exists(select 1 from nl_private.group_rooms q join nl_private.group_seats z on z.room_id=q.id where z.uid=u and q.state in ('waiting','active')) or exists(select 1 from nl_private.matches where (host=u or guest=u) and state in ('waiting','active')) then raise exception 'Leave your current room first';end if;
  if (select credits from nl_private.players where id=u)<50 then raise exception 'You need 50 game credits';end if;
  if action='create' then
   chosen:=payload->>'mode';if chosen is null or chosen not in ('buckshot','experiment','blackjack') then raise exception 'Choose a game mode';end if;
   insert into nl_private.group_rooms(host,mode) values(u,chosen) returning * into r;
   insert into nl_private.group_seats(room_id,seat,uid,hp) values(r.id,1,u,case when chosen='experiment' then 3 else 5 end);
  else
   select * into r from nl_private.group_rooms where code=upper(trim(payload->>'code')) and state='waiting' for update;
   if not found then raise exception 'Room not found or already started';end if;
   select min(k) into idx from generate_series(1,6) k where not exists(select 1 from nl_private.group_seats where room_id=r.id and seat=k);
   if idx is null then raise exception 'Room is full (6 players)';end if;
   insert into nl_private.group_seats(room_id,seat,uid,hp) values(r.id,idx,u,case when r.mode='experiment' then 3 else 5 end);
   r.event:=pname||' joined.';r.version:=r.version+1;r.updated:=now();
   update nl_private.group_rooms set event=r.event,version=r.version,updated=r.updated where id=r.id;
  end if;
  return nl_private.group_snapshot(r,u);
 end if;
 select * into r from nl_private.group_rooms where id=(payload->>'id')::uuid for update;
 if not found then raise exception 'Room not found';end if;
 select * into s from nl_private.group_seats where room_id=r.id and uid=u;
 if not found then raise exception 'You are not in this room';end if;
 if action='get' then return nl_private.group_snapshot(r,u);end if;
 if action='leave' and r.state='waiting' then
  if r.host=u then update nl_private.group_rooms set state='cancelled',version=version+1,event='Host closed the room.' where id=r.id;
  else delete from nl_private.group_seats where room_id=r.id and uid=u; update nl_private.group_rooms set version=version+1,event=pname||' left.' where id=r.id;end if;
  return 'null'::jsonb;
 end if;
 if action='start' then
  if r.host<>u or r.state<>'waiting' then raise exception 'Only the host can start a waiting room';end if;
  select count(*) into countseat from nl_private.group_seats where room_id=r.id;
  if countseat<2 then raise exception 'At least 2 players needed';end if;
  if exists(select 1 from nl_private.group_seats z join nl_private.players p on p.id=z.uid where z.room_id=r.id and p.credits<50) then raise exception 'A player has fewer than 50 credits';end if;
  update nl_private.players set credits=credits-50 where id in(select uid from nl_private.group_seats where room_id=r.id);
  r.state:='active';r.turn:=1;r.round:=1;
  if r.mode='blackjack' then
   select array_agg(k order by random()) into r.deck from generate_series(1,208) k;
   for x in select * from nl_private.group_seats where room_id=r.id order by seat loop
    update nl_private.group_seats set hand=r.deck[1:2],status=case when nl_private.bj_value(r.deck[1:2])=21 then 'stood' else 'playing' end where room_id=r.id and seat=x.seat;
    r.deck:=r.deck[3:cardinality(r.deck)];
   end loop;
   r.dealer:=r.deck[1:2];r.deck:=r.deck[3:cardinality(r.deck)];
   select min(seat) into r.turn from nl_private.group_seats where room_id=r.id and status='playing';
   finish:=r.turn is null or nl_private.bj_value(r.dealer)=21;
   ev:='Cards dealt. Hit or Stand.';
  else
   cap:=case when r.mode='experiment' then 3 else 5 end;
   r.deck:=nl_private.deck(r.mode);
   update nl_private.group_seats set hp=cap,items=nl_private.supply('{}',r.mode),status='playing' where room_id=r.id;
   select seat into r.turn from nl_private.group_seats where room_id=r.id order by random() limit 1;
   ev:='The chamber is sealed. Round 1 begins.';
  end if;
 elsif r.state='active' then
  if action in ('leave','timeout') then
   if action='timeout' then
    if r.turn=s.seat or now()-r.updated<=interval '5 minutes' then raise exception 'Turn is not timed out';end if;
    target:=r.turn;
   else target:=s.seat;end if;
   select * into t from nl_private.group_seats where room_id=r.id and seat=target;
   if t.status<>'playing' then raise exception 'Player already finished';end if;
   update nl_private.group_seats set hp=0,status='out',result='loss' where room_id=r.id and seat=target;
   ev:=case when action='timeout' then 'Timed-out player eliminated.' else pname||' forfeits.' end;
   retain:=target<>r.turn;
  else
   if r.turn<>s.seat or s.status<>'playing' or coalesce((payload->>'version')::int,-1)<>r.version then raise exception 'Wait for your turn or refresh';end if;
   if r.mode='blackjack' then
    if action='hit' then
     s.hand:=array_append(s.hand,r.deck[1]);r.deck:=r.deck[2:cardinality(r.deck)];score:=nl_private.bj_value(s.hand);
     s.status:=case when score>21 then 'bust' when score=21 then 'stood' else 'playing' end;
     retain:=s.status='playing';ev:=pname||' hits: '||score||case when score>21 then ' — bust!' else '.' end;
    elsif action='stand' then s.status:='stood';ev:=pname||' stands.';else raise exception 'Choose Hit or Stand';end if;
    update nl_private.group_seats set hand=s.hand,status=s.status where room_id=r.id and seat=s.seat;
   else
    if action='item' then
     idx:=(payload->>'slot')::int;if idx is null or idx<1 or idx>cardinality(s.items) then raise exception 'Invalid item';end if;
     chosen:=s.items[idx];s.items[idx]:=null;s.items:=array_remove(s.items,null);retain:=true;ev:=pname||' uses '||chosen||'.';
     if chosen in ('Lens','Forecast') then s.known:=r.deck[1];
     elsif chosen in ('Eject','Purge') then r.deck:=r.deck[2:cardinality(r.deck)];update nl_private.group_seats set known=-1 where room_id=r.id;s.known:=-1;
     elsif chosen in ('Saw','Amplifier') then s.boost:=true;
     elsif chosen in ('Cuffs','Jam') then
      target:=(payload->>'target')::int;if target is null or target=s.seat or not exists(select 1 from nl_private.group_seats where room_id=r.id and seat=target and status='playing') then raise exception 'Choose a living opponent';end if;
      update nl_private.group_seats set skip=true where room_id=r.id and seat=target;
     elsif chosen in ('Heal','Stabilizer') then
      if (r.mode='buckshot' and s.hp<3) or s.hp>=(case when r.mode='experiment' then 3 else 5 end) then raise exception 'Healing unavailable';end if;s.hp:=s.hp+1;
     elsif chosen in ('Invert','Phase') then
      if r.deck[1]=2 then raise exception 'Anomalies cannot be inverted';end if;r.deck[1]:=1-r.deck[1];update nl_private.group_seats set known=-1 where room_id=r.id;s.known:=-1;
     end if;
     update nl_private.group_seats set hp=s.hp,items=s.items,known=s.known,boost=s.boost where room_id=r.id and seat=s.seat;
    elsif action='shoot' then
     target:=(payload->>'target')::int;
     select * into t from nl_private.group_seats where room_id=r.id and seat=target and status='playing';
     if not found then raise exception 'Choose a living player';end if;
     shell:=r.deck[1];r.deck:=r.deck[2:cardinality(r.deck)];dmg:=case when s.boost then 2 else 1 end;
     update nl_private.group_seats set known=-1 where room_id=r.id;update nl_private.group_seats set boost=false where room_id=r.id and seat=s.seat;
     ev:=pname||' targets '||(select name from nl_private.players where id=t.uid)||': ';
     if shell=1 then update nl_private.group_seats set hp=greatest(0,hp-dmg),status=case when hp-dmg<=0 then 'out' else status end where room_id=r.id and seat=target;ev:=ev||'HAZARD! -'||dmg||' charge.';
     elsif shell=0 then ev:=ev||'Safe.';retain:=target=s.seat;
     else update nl_private.group_seats set items=nl_private.supply(items,r.mode) where room_id=r.id and seat=s.seat;ev:=ev||'Anomaly! Extra supplies.';retain:=target=s.seat;end if;
    else raise exception 'Unknown move';end if;
   end if;
  end if;
  select count(*) into livecount from nl_private.group_seats where room_id=r.id and status='playing';
  finish:=case when r.mode='blackjack' then livecount=0 else livecount<=1 end;
  if not finish and r.mode<>'blackjack' and cardinality(r.deck)=0 then
   r.round:=r.round+1;r.deck:=nl_private.deck(r.mode);
   update nl_private.group_seats set items=nl_private.supply(items,r.mode),known=-1,boost=false where room_id=r.id and status='playing';
   ev:=ev||' Round '||r.round||': new supplies.';
  end if;
  if not finish and not retain then
   select seat into nextseat from nl_private.group_seats where room_id=r.id and status='playing' order by (seat<=r.turn),seat limit 1;
   if r.mode<>'blackjack' then
    for n in 1..6 loop
     exit when not (select skip from nl_private.group_seats where room_id=r.id and seat=nextseat);
     update nl_private.group_seats set skip=false where room_id=r.id and seat=nextseat;
     select seat into nextseat from nl_private.group_seats where room_id=r.id and status='playing' order by (seat<=nextseat),seat limit 1;
    end loop;
   end if;r.turn:=nextseat;
  end if;
 else raise exception 'Match not active';end if;
 if finish then
  r.state:='finished';r.turn:=null;
  if r.mode='blackjack' then
   while nl_private.bj_value(r.dealer)<17 and cardinality(r.deck)>0 loop r.dealer:=array_append(r.dealer,r.deck[1]);r.deck:=r.deck[2:cardinality(r.deck)];end loop;
   dealer_score:=nl_private.bj_value(r.dealer);
   for x in select * from nl_private.group_seats where room_id=r.id loop
    score:=nl_private.bj_value(x.hand);
    if x.status='out' or score>21 then outcome:='loss';prize:=0;
    elsif dealer_score=21 and cardinality(r.dealer)=2 then
     if score=21 and cardinality(x.hand)=2 then outcome:='push';prize:=50;else outcome:='loss';prize:=0;end if;
    elsif score=21 and cardinality(x.hand)=2 then outcome:='win';prize:=125;
    elsif dealer_score>21 or score>dealer_score then outcome:='win';prize:=100;
    elsif score=dealer_score then outcome:='push';prize:=50;
    else outcome:='loss';prize:=0;end if;
    update nl_private.group_seats set result=outcome,payout=prize where room_id=r.id and seat=x.seat;
    update nl_private.players set credits=credits+prize,wins=wins+case when outcome='win' then 1 else 0 end,losses=losses+case when outcome='loss' then 1 else 0 end where id=x.uid;
   end loop;
   ev:='Dealer resolves at '||dealer_score||case when dealer_score>21 then ' — bust!' else '.' end;
  else
   select count(*) into countseat from nl_private.group_seats where room_id=r.id;
   for x in select * from nl_private.group_seats where room_id=r.id loop
    outcome:=case when x.status='playing' then 'win' else 'loss' end;prize:=case when outcome='win' then 50*countseat else 0 end;
    update nl_private.group_seats set result=outcome,payout=prize where room_id=r.id and seat=x.seat;
    update nl_private.players set credits=credits+prize,wins=wins+case when outcome='win' then 1 else 0 end,losses=losses+case when outcome='loss' then 1 else 0 end where id=x.uid;
   end loop;ev:=ev||' Match finished.';
  end if;
 end if;
 r.event:=ev;r.history:=array_append(r.history,ev);r.history:=r.history[greatest(1,cardinality(r.history)-19):cardinality(r.history)];r.version:=r.version+1;r.updated:=now();
 update nl_private.group_rooms set state=r.state,turn=r.turn,round=r.round,version=r.version,deck=r.deck,dealer=r.dealer,event=r.event,history=r.history,updated=r.updated where id=r.id;
 return nl_private.group_snapshot(r,u);
end $$;
revoke all on function nl_private.bj_value(int[]),nl_private.group_snapshot(nl_private.group_rooms,uuid),nl_private.group_dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function nl_private.group_dispatch(text,jsonb) to authenticated;
create function public.nl_group(action text,payload jsonb default '{}'::jsonb) returns jsonb language sql security invoker set search_path='' as $$select nl_private.group_dispatch(action,payload)$$;
revoke all on function public.nl_group(text,jsonb) from public,anon;
grant execute on function public.nl_group(text,jsonb) to authenticated;
