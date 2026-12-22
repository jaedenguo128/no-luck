CREATE OR REPLACE FUNCTION nl_private.daily_edge(g text)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d date:=(now() at time zone 'UTC')::date; rate int;
begin
 if g in ('multi_holdem','multi_buckshot') then return 0;end if;
 if g not in ('blackjack','roulette','holdem','buckshot','chicken','coin_pusher') then raise exception 'Unknown game';end if;
 select bps into rate from nl_private.game_daily_edge where day=d and game=g;
 if found then return rate;end if;
 rate:=floor(random()*2001)::int-1000;
 insert into nl_private.game_daily_edge(day,game,bps) values(d,g,rate) on conflict(day,game) do nothing;
 select bps into rate from nl_private.game_daily_edge where day=d and game=g;
 return rate;
end $function$;

CREATE OR REPLACE FUNCTION nl_private.payout_terms()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g text; b int; result jsonb:='{}';
begin
 if auth.uid() is null then raise exception 'Sign in first';end if;
 foreach g in array array['blackjack','roulette','holdem','buckshot','coin_pusher'] loop
  b:=nl_private.daily_edge(g);
  result:=result||jsonb_build_object(g,case when g='roulette' then (37.0/18)*(1+b/10000.0) when g='buckshot' then 2*(1+b/10000.0) else 1+b/10000.0 end);
 end loop;
 return result||jsonb_build_object('multi_holdem',1,'multi_buckshot',1);
end $function$;

CREATE OR REPLACE FUNCTION nl_private.group_dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); r nl_private.group_rooms; s nl_private.group_seats; t nl_private.group_seats; x nl_private.group_seats;
 pname text; chosen text; wanted int; listing jsonb; idx int; target int; nextseat int; livecount int; countseat int; shell int; dmg int; n int; score int; dealer_score int;
 outcome text; prize int; retain boolean:=false; finish boolean:=false; ev text; cap int; slots int[]; top_score int; tied int; remainder int;
begin
 if u is null then raise exception 'Sign in first'; end if;
 perform pg_advisory_xact_lock(7312861);
 -- Reuse the existing account initialization/validation.
 perform nl_private.dispatch('profile','{}'::jsonb);
 select name into pname from nl_private.players where id=u;
 if action='rooms' then
  select coalesce(jsonb_agg(to_jsonb(q) order by q.host_name),'[]'::jsonb) into listing from (
   select r0.id,r0.mode,r0.stake,p.name host_name,count(z.seat)::int player_count
   from nl_private.group_rooms r0 join nl_private.players p on p.id=r0.host join nl_private.group_seats z on z.room_id=r0.id
   where r0.state='waiting' and r0.party_open and r0.host_seen>now()-interval '5 minutes' and not u=any(r0.kicked) and r0.mode in ('buckshot','holdem')
   group by r0.id,p.name having count(z.seat)<6 order by r0.host_seen desc limit 50
  ) q;
  return listing;
 end if;
 if action='resume' then
  select q.* into r from nl_private.group_rooms q join nl_private.group_seats z on z.room_id=q.id where z.uid=u and (q.state in ('active','waiting') or (q.state='finished' and q.party_open)) order by q.updated desc limit 1;
  if not found then return 'null'::jsonb;end if;return nl_private.group_snapshot(r,u);
 end if;
 if action in ('create','join') then
  if exists(select 1 from nl_private.group_rooms q join nl_private.group_seats z on z.room_id=q.id where z.uid=u and (q.state in ('waiting','active') or (q.state='finished' and q.party_open))) or exists(select 1 from nl_private.matches where (host=u or guest=u) and state in ('waiting','active')) then raise exception 'Leave your current room first';end if;
  if action='create' then
   chosen:=payload->>'mode';if chosen is null or chosen not in ('buckshot','holdem') then raise exception 'Choose a game mode';end if;
   wanted:=coalesce((payload->>'stake')::int,50);if wanted<1 or wanted>1000000 then raise exception 'Stake must be 1–1,000,000 tokens';end if;
   if (select credits from nl_private.players where id=u)<wanted then raise exception 'Insufficient tokens for stake';end if;
   insert into nl_private.group_rooms(host,mode,stake) values(u,chosen,wanted) returning * into r;
   insert into nl_private.group_seats(room_id,seat,uid,hp,ready) values(r.id,1,u,5,true);
  else
   select * into r from nl_private.group_rooms where id=(payload->>'id')::uuid and state='waiting' and party_open and host_seen>now()-interval '5 minutes' for update;
   if not found then raise exception 'Room not found or already started';end if;
   if u=any(r.kicked) then raise exception 'The host removed you from this party';end if;
   if (payload->>'stake')::int is distinct from r.stake then raise exception 'Stake changed; refresh the rooms list';end if;
   if (select credits from nl_private.players where id=u)<r.stake then raise exception 'Insufficient tokens for stake';end if;
   if r.mode in ('blackjack','poker','experiment') then raise exception 'This mode is retired; create a Buckshot or Texas Hold’em room';end if;
   select min(k) into idx from generate_series(1,6) k where not exists(select 1 from nl_private.group_seats where room_id=r.id and seat=k);
   if idx is null then raise exception 'Room is full (6 players)';end if;
   insert into nl_private.group_seats(room_id,seat,uid,hp,ready) values(r.id,idx,u,5,true);
   r.event:=pname||' joined.';r.version:=r.version+1;r.updated:=now();
   update nl_private.group_rooms set event=r.event,version=r.version,updated=r.updated where id=r.id;
  end if;
  return nl_private.group_snapshot(r,u);
 end if;
 select * into r from nl_private.group_rooms where id=(payload->>'id')::uuid for update;
 if not found then raise exception 'Room not found';end if;
 select * into s from nl_private.group_seats where room_id=r.id and uid=u;
 if not found or not r.party_open and r.state<>'active' then
  if action='get' or action='leave' then return 'null'::jsonb;end if;
  raise exception 'You are not in this room';
 end if;
 if action='get' then
  if r.host=u and r.state='waiting' and r.host_seen<now()-interval '30 seconds' then update nl_private.group_rooms set host_seen=now() where id=r.id;end if;
  return nl_private.group_snapshot(r,u);
 end if;
 if action='rematch' then
  if r.state='waiting' then return nl_private.group_snapshot(r,u);end if;
  if r.state<>'finished' or (payload->>'match_no')::int is distinct from r.match_no then raise exception 'Wait until the current match finishes';end if;
  if r.mode not in ('buckshot','holdem') then raise exception 'Retired game mode';end if;
  update nl_private.group_seats set hp=5,items='{}',known=-1,boost=false,skip=false,hand='{}',status='ready',result=null,payout=0,paid=0,contributed=0,ready=(uid=u) where room_id=r.id;
  update nl_private.group_rooms set state='waiting',turn=null,round=1,version=version+1,match_no=match_no+1,deck='{}',dealer='{}',event='Rematch lobby opened. Confirm your stake.',history='{}',updated=now(),host_seen=now(),pot=0,street_bet=0,raises=0,initial_live=null,initial_blank=null,last_shot=null,next_action_at=now() where id=r.id returning * into r;
  return nl_private.group_snapshot(r,u);
 end if;
 if action='stake' or action='ready' or action='kick' then
  if r.state<>'waiting' then raise exception 'Party settings are locked during a match';end if;
  if action='stake' then
   if r.host<>u then raise exception 'Only the host can change the stake';end if;
   wanted:=(payload->>'stake')::int;if wanted is null or wanted<1 or wanted>1000000 then raise exception 'Stake must be 1–1,000,000 tokens';end if;
   if wanted=r.stake then return nl_private.group_snapshot(r,u);end if;
   if (select credits from nl_private.players where id=u)<wanted then raise exception 'Insufficient tokens for stake';end if;
   update nl_private.group_seats set ready=(uid=u) where room_id=r.id;
   r.stake:=wanted;r.event:='Stake changed; players must confirm again.';
  elsif action='ready' then
   if (payload->>'stake')::int is distinct from r.stake then raise exception 'Stake changed; confirm the new amount';end if;
   if (select credits from nl_private.players where id=u)<r.stake then raise exception 'Insufficient tokens for stake';end if;
   update nl_private.group_seats set ready=true where room_id=r.id and uid=u;r.event:=pname||' is ready.';
  else
   if r.host<>u then raise exception 'Only the host can remove players';end if;
   target:=(payload->>'seat')::int;select * into t from nl_private.group_seats where room_id=r.id and seat=target and uid<>u;
   if not found then raise exception 'Choose another player';end if;
   delete from nl_private.group_seats where room_id=r.id and seat=target;
   r.kicked:=array_append(r.kicked,t.uid);r.event:='A player was removed by the host.';
  end if;
  update nl_private.group_rooms set stake=r.stake,kicked=r.kicked,event=r.event,version=version+1,updated=now() where id=r.id returning * into r;
  return nl_private.group_snapshot(r,u);
 end if;
 if action='leave' and r.state in ('waiting','finished') then
  if r.host=u then update nl_private.group_rooms set state=case when r.state='waiting' then 'cancelled' else 'finished' end,party_open=false,version=version+1,event='Host closed the room.' where id=r.id;
  else delete from nl_private.group_seats where room_id=r.id and uid=u; update nl_private.group_rooms set version=version+1,event=pname||' left.' where id=r.id;end if;
  return 'null'::jsonb;
 end if;
 if action='start' then
  if r.host<>u or r.state<>'waiting' then raise exception 'Only the host can start a waiting room';end if;
  if exists(select 1 from nl_private.group_seats where room_id=r.id and not ready) then raise exception 'All players must confirm the stake';end if;
  if (payload->>'stake')::int is distinct from r.stake then raise exception 'Confirm the current stake';end if;
 end if;
 if r.mode='holdem' then return nl_private.holdem_group(action,payload,r,u);end if;
 if action='start' then
  if r.host<>u or r.state<>'waiting' then raise exception 'Only the host can start a waiting room';end if;
  select count(*) into countseat from nl_private.group_seats where room_id=r.id;
  if countseat<2 then raise exception 'At least 2 players needed';end if;
  if exists(select 1 from nl_private.group_seats z join nl_private.players p on p.id=z.uid where z.room_id=r.id and p.credits<r.stake) then raise exception 'A player has insufficient tokens for the stake';end if;
  update nl_private.players set credits=credits-r.stake where id in(select uid from nl_private.group_seats where room_id=r.id);
  r.edge_bps:=null;r.state:='active';r.turn:=1;r.round:=1;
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
   r.deck:=nl_private.deck(r.mode);r.initial_live:=cardinality(array_positions(r.deck,1));r.initial_blank:=cardinality(array_positions(r.deck,0));r.last_shot:=null;
   update nl_private.group_seats set hp=cap,items=nl_private.supply('{}',r.mode),status='playing',contributed=r.stake where room_id=r.id;
   select seat into r.turn from nl_private.group_seats where room_id=r.id order by random() limit 1;
   ev:='The chamber is sealed. Round 1 begins.';
  end if;
 elsif r.state='active' then
  r.last_shot:=null;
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
   if now()<r.next_action_at then raise exception 'Wait for the table animation to finish';end if;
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
     r.last_shot:=jsonb_build_object('actor',s.seat,'target',target,'hazard',shell=1,'damage',case when shell=1 then least(t.hp,dmg) else 0 end,'version',r.version+1);ev:=pname||' targets '||(select name from nl_private.players where id=t.uid)||': ';
     if shell=1 then update nl_private.group_seats set hp=greatest(0,hp-dmg),status=case when hp-dmg<=0 then 'out' else status end where room_id=r.id and seat=target;ev:=ev||'HAZARD! -'||dmg||' charge.';
     elsif shell=0 then ev:=ev||'Safe.';retain:=target=s.seat;
     else update nl_private.group_seats set items=nl_private.supply(items,r.mode) where room_id=r.id and seat=s.seat;ev:=ev||'Anomaly! Extra supplies.';retain:=target=s.seat;end if;
    else raise exception 'Unknown move';end if;
   end if;
  end if;
  select count(*) into livecount from nl_private.group_seats where room_id=r.id and status='playing';
  finish:=case when r.mode in ('blackjack','poker') then livecount=0 else livecount<=1 end;
  if not finish and r.mode not in ('blackjack','poker') and cardinality(r.deck)=0 then
   r.round:=r.round+1;r.deck:=nl_private.deck(r.mode);r.initial_live:=cardinality(array_positions(r.deck,1));r.initial_blank:=cardinality(array_positions(r.deck,0));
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
    update nl_private.players set credits=least(2147000000::bigint,credits::bigint+prize)::int,wins=wins+(outcome='win')::int,losses=losses+(outcome='loss')::int where id=x.uid;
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
    update nl_private.players set credits=least(2147000000::bigint,credits::bigint+prize)::int,wins=wins+case when outcome='win' then 1 else 0 end,losses=losses+case when outcome='loss' then 1 else 0 end where id=x.uid;
   end loop;
   ev:='Dealer resolves at '||dealer_score||case when dealer_score>21 then ' — bust!' else '.' end;
  else
   select count(*) into countseat from nl_private.group_seats where room_id=r.id;
   for x in select * from nl_private.group_seats where room_id=r.id loop
    outcome:=case when x.status='playing' then 'win' else 'loss' end;prize:=case when outcome='win' then r.stake*countseat else 0 end;
    update nl_private.group_seats set result=outcome,payout=prize where room_id=r.id and seat=x.seat;
    update nl_private.players set credits=least(2147000000::bigint,credits::bigint+prize)::int,wins=wins+case when outcome='win' then 1 else 0 end,losses=losses+case when outcome='loss' then 1 else 0 end where id=x.uid;
   end loop;ev:=ev||' Match finished.';
  end if;
 end if;
 r.next_action_at:=now()+case when action='start' or ev like '%new supplies.%' then interval '5 seconds' when action='shoot' then interval '4 seconds' else interval '1.5 seconds' end;
 r.event:=ev;r.history:=array_append(r.history,ev);r.history:=r.history[greatest(1,cardinality(r.history)-19):cardinality(r.history)];r.version:=r.version+1;r.updated:=now();
 update nl_private.group_rooms set edge_bps=r.edge_bps,state=r.state,turn=r.turn,round=r.round,version=r.version,deck=r.deck,dealer=r.dealer,event=r.event,history=r.history,updated=r.updated,initial_live=r.initial_live,initial_blank=r.initial_blank,last_shot=r.last_shot,next_action_at=r.next_action_at where id=r.id;
 return nl_private.group_snapshot(r,u);
end $function$;

CREATE OR REPLACE FUNCTION nl_private.holdem_group(action text, payload jsonb, r nl_private.group_rooms, u uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s nl_private.group_seats; x nl_private.group_seats; n int; due int; cost int; remaining int; active_count int; winner_score int; tied int; prize int; rem int; outcome text; ev text; target int; actor_name text;
begin
 if auth.uid() is distinct from u or u is null then raise exception 'Sign in first';end if;
 select * into s from nl_private.group_seats where room_id=r.id and uid=u;
 if not found then raise exception 'Not seated';end if;
 select name into actor_name from nl_private.players where id=u;
 if action='start' then
  if r.host<>u or r.state<>'waiting' then raise exception 'Only the host can start';end if;
  select count(*) into n from nl_private.group_seats where room_id=r.id;
  if n<2 then raise exception 'At least two players required';end if;
  if exists(select 1 from nl_private.group_seats z join nl_private.players p on p.id=z.uid where z.room_id=r.id and p.credits<r.stake) then raise exception 'A player has insufficient points';end if;
  update nl_private.players set credits=credits-r.stake where id in(select uid from nl_private.group_seats where room_id=r.id);
  select array_agg(k order by gen_random_uuid()) into r.deck from generate_series(1,52) k;
  r.edge_bps:=null;r.dealer:='{}';r.pot:=r.stake*n;r.street_bet:=0;r.raises:=0;r.round:=1;r.state:='active';
  for x in select * from nl_private.group_seats where room_id=r.id order by seat loop
   update nl_private.group_seats set hand=r.deck[1:2],status='playing',paid=0,contributed=r.stake where room_id=r.id and seat=x.seat;
   r.deck:=r.deck[3:cardinality(r.deck)];
  end loop;
  select min(seat) into r.turn from nl_private.group_seats where room_id=r.id;
  ev:='Preflop: two private cards dealt. '||r.stake||'-token ante.';
 elsif r.state='active' then
  if action='timeout' then
   if r.turn=s.seat or now()-r.updated<=interval '5 minutes' then raise exception 'Player not timed out';end if;target:=r.turn;ev:='Timed-out player folds.';
  elsif action='leave' then target:=s.seat;ev:=actor_name||' folds.';
  else
   if r.turn<>s.seat or s.status<>'playing' or coalesce((payload->>'version')::int,-1)<>r.version then raise exception 'Wait for your turn or refresh';end if;
   target:=s.seat;due:=r.street_bet-s.paid;
   if action='fold' then ev:=actor_name||' folds.';
   elsif action='check' and due=0 then ev:=actor_name||' checks.';
   elsif action='call' and due>0 then cost:=due;ev:=actor_name||' calls '||cost||'.';
   elsif action='bet' and r.street_bet=0 then cost:=greatest(1,r.stake/2);r.street_bet:=cost;ev:=actor_name||' bets '||cost||'.';
   elsif action='raise' and r.street_bet>0 and r.raises=0 then cost:=due+greatest(1,r.stake/2);r.street_bet:=r.street_bet+greatest(1,r.stake/2);r.raises:=1;ev:=actor_name||' raises '||greatest(1,r.stake/2)||'.';
   else raise exception 'Invalid betting action';end if;
   if coalesce(cost,0)>0 then
    update nl_private.players set credits=credits-cost where id=u and credits>=cost;
    if not found then raise exception 'Not enough points; fold instead';end if;
    update nl_private.group_seats set paid=paid+cost,contributed=contributed+cost where room_id=r.id and seat=s.seat;
    r.pot:=r.pot+cost;
   end if;
   if action in ('bet','raise') then update nl_private.group_seats set status='playing' where room_id=r.id and seat<>s.seat and status='stood';end if;
  end if;
  if action in ('fold','leave','timeout') then
   if not exists(select 1 from nl_private.group_seats where room_id=r.id and seat=target and status<>'out') then raise exception 'Already folded';end if;
   update nl_private.group_seats set status='out' where room_id=r.id and seat=target;
  else update nl_private.group_seats set status='stood' where room_id=r.id and seat=s.seat;end if;
  select count(*) into active_count from nl_private.group_seats where room_id=r.id and status<>'out';
  select count(*) into remaining from nl_private.group_seats where room_id=r.id and status='playing';
  if active_count<=1 or (remaining=0 and r.round=4) then
   r.state:='finished';r.turn:=null;
   select max(nl_private.holdem_rank(hand||r.dealer)) into winner_score from nl_private.group_seats where room_id=r.id and status<>'out';
   select count(*) into tied from nl_private.group_seats where room_id=r.id and status<>'out' and nl_private.holdem_rank(hand||r.dealer)=winner_score;
   rem:=case when tied>0 then r.pot%tied else 0 end;
   for x in select * from nl_private.group_seats where room_id=r.id order by seat loop
    prize:=0;outcome:='loss';
    if x.status<>'out' and nl_private.holdem_rank(x.hand||r.dealer)=winner_score then
     prize:=r.pot/tied+case when rem>0 then 1 else 0 end;rem:=greatest(0,rem-1);
     outcome:=case when prize>x.contributed then 'win' when prize=x.contributed then 'push' else 'loss' end;
    end if;
    update nl_private.group_seats set result=outcome,payout=prize where room_id=r.id and seat=x.seat;
    update nl_private.players set credits=least(2147000000::bigint,credits::bigint+prize)::int,wins=wins+(outcome='win')::int,losses=losses+(outcome='loss')::int where id=x.uid;
   end loop;
   ev:=ev||case when active_count=1 then ' Last player wins the pot.' else ' Showdown: best five-card hand wins.' end;
  elsif remaining=0 then
   r.round:=r.round+1;
   if r.round=2 then r.dealer:=r.deck[2:4];r.deck:=r.deck[5:cardinality(r.deck)];else r.dealer:=array_append(r.dealer,r.deck[2]);r.deck:=r.deck[3:cardinality(r.deck)];end if;
   r.street_bet:=0;r.raises:=0;
   update nl_private.group_seats set paid=0,status='playing' where room_id=r.id and status<>'out';
   select min(seat) into r.turn from nl_private.group_seats where room_id=r.id and status='playing';
   ev:=ev||' '||(array['Preflop','Flop','Turn','River'])[r.round]||' revealed.';
  elsif target=r.turn then
   select seat into r.turn from nl_private.group_seats where room_id=r.id and status='playing' order by (seat<=target),seat limit 1;
  end if;
 else raise exception 'Round not active';end if;
 r.event:=ev;r.history:=array_append(r.history,ev);r.history:=r.history[greatest(1,cardinality(r.history)-29):cardinality(r.history)];r.version:=r.version+1;r.updated:=now();
 update nl_private.group_rooms set edge_bps=r.edge_bps,state=r.state,turn=r.turn,round=r.round,version=r.version,deck=r.deck,dealer=r.dealer,event=r.event,history=r.history,updated=r.updated,pot=r.pot,street_bet=r.street_bet,raises=r.raises where id=r.id;
 return nl_private.group_snapshot(r,u);
end $function$;

CREATE OR REPLACE FUNCTION nl_private.edge_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); d date:=(now() at time zone 'UTC')::date; g text; result jsonb;
begin
 if u is null or not exists(select 1 from nl_private.players p join auth.users a on a.id=p.id where p.id=u and p.name='quan' and a.email='quan@no-luck.example.com') then raise exception 'Not authorized';end if;
 foreach g in array array['blackjack','roulette','holdem','buckshot','chicken','coin_pusher'] loop perform nl_private.daily_edge(g);end loop;
 select jsonb_agg(jsonb_build_object('game',g0.game,'bps',case when g0.game like 'multi_%' then null else e.bps end,'today',coalesce(to_jsonb(s),'{}'::jsonb),'lifetime',coalesce(to_jsonb(t),'{}'::jsonb)) order by g0.game) into result
 from unnest(array['blackjack','roulette','holdem','buckshot','chicken','coin_pusher','multi_holdem','multi_buckshot']) g0(game) left join nl_private.game_daily_edge e on e.game=g0.game and e.day=d left join nl_private.game_daily_stats s on s.game=g0.game and s.day=d
 left join lateral (select sum(rounds) rounds,sum(wins) wins,sum(losses) losses,sum(pushes) pushes,sum(staked) staked,sum(paid) paid from nl_private.game_daily_stats where game=g0.game) t on true;
 return jsonb_build_object('day',d,'games',result,'history',(select coalesce(jsonb_agg(to_jsonb(x) order by x.day desc,x.game),'[]'::jsonb) from (select coalesce(e0.day,s0.day) as day,coalesce(e0.game,s0.game) as game,case when coalesce(e0.game,s0.game) like 'multi_%' and coalesce(e0.day,s0.day)=d then null else e0.bps end as bps,s0.rounds,s0.wins,s0.losses,s0.pushes,s0.staked,s0.paid from nl_private.game_daily_edge e0 full join nl_private.game_daily_stats s0 using(day,game) where coalesce(e0.day,s0.day)>=d-30 and coalesce(e0.day,s0.day)<=d) x));
end $function$;