CREATE OR REPLACE FUNCTION nl_private.group_dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); r nl_private.group_rooms; s nl_private.group_seats; t nl_private.group_seats; x nl_private.group_seats;
 pname text; chosen text; idx int; target int; nextseat int; livecount int; countseat int; shell int; dmg int; n int; score int; dealer_score int;
 outcome text; prize int; retain boolean:=false; finish boolean:=false; ev text; cap int; slots int[]; top_score int; tied int; remainder int;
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
   chosen:=payload->>'mode';if chosen is null or chosen not in ('buckshot','holdem') then raise exception 'Choose a game mode';end if;
   insert into nl_private.group_rooms(host,mode) values(u,chosen) returning * into r;
   insert into nl_private.group_seats(room_id,seat,uid,hp) values(r.id,1,u,case when chosen='experiment' then 3 else 5 end);
  else
   select * into r from nl_private.group_rooms where code=upper(trim(payload->>'code')) and state='waiting' for update;
   if not found then raise exception 'Room not found or already started';end if;
   if r.mode in ('blackjack','poker','experiment') then raise exception 'This mode is retired; create a Buckshot or Texas Hold’em room';end if;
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
 if r.mode='holdem' then return nl_private.holdem_group(action,payload,r,u);end if;
 if action='start' then
  if r.host<>u or r.state<>'waiting' then raise exception 'Only the host can start a waiting room';end if;
  select count(*) into countseat from nl_private.group_seats where room_id=r.id;
  if countseat<2 then raise exception 'At least 2 players needed';end if;
  if exists(select 1 from nl_private.group_seats z join nl_private.players p on p.id=z.uid where z.room_id=r.id and p.credits<50) then raise exception 'A player has fewer than 50 credits';end if;
  update nl_private.players set credits=credits-50 where id in(select uid from nl_private.group_seats where room_id=r.id);
  r.state:='active';r.turn:=1;r.round:=1;
  if r.mode='poker' then
   select array_agg(k order by gen_random_uuid()) into r.deck from generate_series(1,52) k;
   for x in select * from nl_private.group_seats where room_id=r.id order by seat loop
    update nl_private.group_seats set hand=r.deck[1:5],status='playing' where room_id=r.id and seat=x.seat;
    r.deck:=r.deck[6:cardinality(r.deck)];
   end loop;
   select min(seat) into r.turn from nl_private.group_seats where room_id=r.id;
   ev:='Five cards dealt. Select up to three cards to exchange, or hold.';
  elsif r.mode='blackjack' then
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
   if r.mode='poker' then
    if action<>'draw' then raise exception 'Choose Draw or Hold';end if;
    slots:=nl_private.poker_slots(payload);
    foreach idx in array slots loop
     s.hand[idx]:=r.deck[1];r.deck:=r.deck[2:cardinality(r.deck)];
    end loop;
    update nl_private.group_seats set hand=s.hand,status='stood' where room_id=r.id and seat=s.seat;
    ev:=pname||case when cardinality(slots)=0 then ' holds.' else ' exchanges '||cardinality(slots)||' card(s).' end;
   elsif r.mode='blackjack' then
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
  finish:=case when r.mode in ('blackjack','poker') then livecount=0 else livecount<=1 end;
  if not finish and r.mode not in ('blackjack','poker') and cardinality(r.deck)=0 then
   r.round:=r.round+1;r.deck:=nl_private.deck(r.mode);
   update nl_private.group_seats set items=nl_private.supply(items,r.mode),known=-1,boost=false where room_id=r.id and status='playing';
   ev:=ev||' Round '||r.round||': new supplies.';
  end if;
  if not finish and not retain then
   select seat into nextseat from nl_private.group_seats where room_id=r.id and status='playing' order by (seat<=r.turn),seat limit 1;
   if r.mode not in ('blackjack','poker') then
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
  if r.mode='poker' then
   select count(*) into countseat from nl_private.group_seats where room_id=r.id;
   select max(nl_private.poker_rank(hand)) into top_score from nl_private.group_seats where room_id=r.id and status<>'out';
   select count(*) into tied from nl_private.group_seats where room_id=r.id and status<>'out' and nl_private.poker_rank(hand)=top_score;
   remainder:=case when tied>0 then (50*countseat)%tied else 0 end;
   for x in select * from nl_private.group_seats where room_id=r.id order by seat loop
    prize:=0;outcome:='loss';
    if x.status<>'out' and nl_private.poker_rank(x.hand)=top_score then
     prize:=(50*countseat)/tied+case when remainder>0 then 1 else 0 end;remainder:=greatest(0,remainder-1);
     outcome:=case when prize=50 then 'push' else 'win' end;
    end if;
    update nl_private.group_seats set result=outcome,payout=prize where room_id=r.id and seat=x.seat;
    update nl_private.players set credits=credits+prize,wins=wins+(outcome='win')::int,losses=losses+(outcome='loss')::int where id=x.uid;
   end loop;
   ev:='Showdown. Best five-card hand wins the pot.';
  elsif r.mode='blackjack' then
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
end $function$
;
CREATE OR REPLACE FUNCTION nl_private.dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); m nl_private.matches; p nl_private.players; i integer; j integer; slot integer; item text; inv text[]; shell integer; target integer; damage integer; keep_turn boolean:=false; opponent uuid; win uuid; mode text; event text; rawname text; board jsonb;
begin
 if u is null then raise exception 'Sign in first'; end if;
 -- Serialize room membership and settlement; individual actions are atomic.
 perform pg_advisory_xact_lock(7312861);
 select split_part(email,'@',1) into rawname from auth.users where id=u and email ~ '^[a-z0-9_]{3,22}@no-luck[.]example[.]com$';
 if rawname is null then raise exception 'Use a NO LUCK username account'; end if;
 insert into nl_private.players(id,name) values(u,rawname) on conflict(id) do nothing;
 select * into p from nl_private.players where id=u;
 if action='profile' then return jsonb_build_object('name',p.name,'credits',p.credits,'wins',p.wins,'losses',p.losses); end if;
 if action='leaderboard' then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) into board from (select name,credits,wins,losses from nl_private.players order by case when payload->>'sort'='wins' then wins else credits end desc, wins desc, name limit 50) t;
  return board;
 end if;
 if action='resume' then
  select * into m from nl_private.matches where (host=u or guest=u) and state in ('active','waiting') order by updated desc limit 1;
  if not found then return 'null'::jsonb; end if;
  return nl_private.snapshot(m,u);
 end if;
 if action in ('create','join') then
  if exists(select 1 from nl_private.matches where (host=u or guest=u) and state in ('active','waiting')) then raise exception 'Resume or leave your current room first'; end if;
  if p.credits<50 then raise exception 'You need 50 game credits for a ranked duel'; end if;
  if action='create' then
   mode:=payload->>'mode'; if mode <> 'buckshot' or mode is null then raise exception 'Unknown mode'; end if;
   insert into nl_private.matches(host,mode) values(u,mode) returning * into m;
  else
   select * into m from nl_private.matches where code=upper(trim(payload->>'code')) and state='waiting' for update;
   if not found then raise exception 'Room not found or already full'; end if;
   if m.mode='experiment' then raise exception 'This mode is retired; create a Buckshot room'; end if;
   if m.host=u then raise exception 'Cannot join your own room'; end if;
   if (select credits from nl_private.players where id=m.host)<50 then raise exception 'Host has insufficient credits'; end if;
   update nl_private.players set credits=credits-50 where id in (u,m.host);
   m.guest:=u; m.state:='active'; m.cap:=case when m.mode='experiment' then 3 else 5 end;
   m.hp:=array[m.cap,m.cap]; m.turn:=case when random()<0.5 then u else m.host end;
   m.deck:=nl_private.deck(m.mode); m.a:=nl_private.supply('{}',m.mode);m.b:=nl_private.supply('{}',m.mode);
   m.event:='The chamber is sealed. Round 1 begins.'; m.history:=array[m.event];m.updated:=now();m.version:=m.version+1;
   update nl_private.matches set guest=m.guest,state=m.state,cap=m.cap,hp=m.hp,turn=m.turn,deck=m.deck,a=m.a,b=m.b,event=m.event,history=m.history,updated=m.updated,version=m.version where id=m.id;
  end if;
  return nl_private.snapshot(m,u);
 end if;
 select * into m from nl_private.matches where id=(payload->>'id')::uuid and (host=u or guest=u) for update;
 if not found then raise exception 'Room not found'; end if;
 if action='get' then return nl_private.snapshot(m,u); end if;
 if action='cancel' and m.state='waiting' and m.host=u then
  update nl_private.matches set state='cancelled',updated=now() where id=m.id; return 'null'::jsonb;
 end if;
 if m.state<>'active' then raise exception 'Match is not active'; end if;
 i:=case when m.host=u then 1 else 2 end; j:=3-i; opponent:=case when i=1 then m.guest else m.host end;
 if action='forfeit' then win:=opponent; event:=p.name||' forfeits.';
 elsif action='timeout' then
  if m.turn=u or m.updated>=now()-interval '5 minutes' then raise exception 'Opponent has not timed out'; end if;
  win:=u;event:=p.name||' claims the timeout.';
 else
  if m.turn<>u then raise exception 'Wait for your turn'; end if;
  if coalesce((payload->>'version')::int,-1)<>m.version then raise exception 'Your view is stale. Try again'; end if;
  inv:=case when i=1 then m.a else m.b end;
  if action='item' then
   slot:=(payload->>'slot')::int; if slot is null or slot<1 or slot>cardinality(inv) then raise exception 'Invalid item'; end if;
   item:=inv[slot]; inv[slot]:=null; inv:=array_remove(inv,null);
   if i=1 then m.a:=inv; else m.b:=inv; end if;
   event:=p.name||' uses '||item||'.';
   if item in ('Lens','Forecast') then m.known[i]:=m.deck[1];
   elsif item in ('Eject','Purge') then m.deck:=m.deck[2:cardinality(m.deck)];m.known:=array[-1,-1];
   elsif item in ('Saw','Amplifier') then m.boost[i]:=true;
   elsif item in ('Cuffs','Jam') then m.skip[j]:=true;
   elsif item in ('Heal','Stabilizer') then
    if (m.mode='buckshot' and m.hp[i]<3) or m.hp[i]>=m.cap then raise exception 'Healing unavailable at this charge level'; end if;
    m.hp[i]:=m.hp[i]+1;
   elsif item in ('Invert','Phase') then
    if m.deck[1]=2 then raise exception 'Anomalies cannot be inverted'; end if;
    m.deck[1]:=1-m.deck[1];m.known:=array[-1,-1];
   end if;
   keep_turn:=true;
  elsif action='shoot' then
   if payload->>'target' not in ('self','opponent') or payload->>'target' is null then raise exception 'Choose a target'; end if;
   target:=case when payload->>'target'='self' then i else j end; shell:=m.deck[1];m.deck:=m.deck[2:cardinality(m.deck)];m.known:=array[-1,-1];
   damage:=case when m.boost[i] then 2 else 1 end;m.boost[i]:=false;
   event:=p.name||case when target=i then ' targets themselves: ' else ' targets their opponent: ' end;
   if shell=1 then m.hp[target]:=greatest(0,m.hp[target]-damage);event:=event||'HAZARD! -'||damage||' charge.';
   elsif shell=0 then event:=event||'Safe. No damage.';keep_turn:=target=i;
   else
    if i=1 then m.a:=nl_private.supply(m.a,m.mode); else m.b:=nl_private.supply(m.b,m.mode); end if;
    event:=event||'Anomaly! Extra supplies.'; keep_turn:=target=i;
   end if;
   if m.hp[i]=0 then win:=opponent; elsif m.hp[j]=0 then win:=u; end if;
  else raise exception 'Unknown action';
  end if;
  if win is null and cardinality(m.deck)=0 then
   m.round:=m.round+1;m.deck:=nl_private.deck(m.mode);m.a:=nl_private.supply(m.a,m.mode);m.b:=nl_private.supply(m.b,m.mode);m.known:=array[-1,-1];m.boost:=array[false,false];
   event:=event||' Round '||m.round||': fresh chamber and supplies.';
  end if;
  if not keep_turn and win is null then
   if m.skip[j] then m.skip[j]:=false;event:=event||' Opponent skips a turn.'; else m.turn:=opponent; end if;
  end if;
 end if;
 if win is not null then
  m.state:='finished';m.winner:=win;m.turn:=null;
  update nl_private.players set credits=credits+100,wins=wins+1 where id=win;
  update nl_private.players set losses=losses+1 where id=case when win=u then opponent else u end;
  event:=event||' Match ended.';
 end if;
 m.event:=event;m.history:=array_append(m.history,event);m.history:=m.history[greatest(1,cardinality(m.history)-19):cardinality(m.history)];
 m.version:=m.version+1;m.updated:=now();
 update nl_private.matches set state=m.state,turn=m.turn,winner=m.winner,hp=m.hp,deck=m.deck,a=m.a,b=m.b,known=m.known,boost=m.boost,skip=m.skip,round=m.round,version=m.version,event=m.event,history=m.history,updated=m.updated where id=m.id;
 return nl_private.snapshot(m,u);
end $function$
;