alter table nl_private.group_rooms drop constraint group_rooms_mode_check;
alter table nl_private.group_rooms add constraint group_rooms_mode_check check(mode in ('buckshot','experiment','blackjack','poker','holdem'));
alter table nl_private.solo_rounds drop constraint solo_rounds_mode_check;
alter table nl_private.solo_rounds add constraint solo_rounds_mode_check check(mode in ('blackjack','roulette','poker','holdem'));
alter table nl_private.group_rooms add column if not exists pot int not null default 0, add column if not exists street_bet int not null default 0, add column if not exists raises int not null default 0;
alter table nl_private.group_seats add column if not exists paid int not null default 0, add column if not exists contributed int not null default 0;
alter table nl_private.solo_rounds add column if not exists board int[] not null default '{}', add column if not exists street int not null default 1, add column if not exists pot int not null default 0, add column if not exists contributed int not null default 0, add column if not exists to_call int not null default 0, add column if not exists bot_event text not null default '';
create or replace function nl_private.holdem_rank(h int[]) returns int language sql immutable set search_path='' as $$
select coalesce(max(nl_private.poker_rank(array[h[a],h[b],h[c],h[d],h[e]])),0) from generate_subscripts(h,1) a cross join generate_subscripts(h,1) b cross join generate_subscripts(h,1) c cross join generate_subscripts(h,1) d cross join generate_subscripts(h,1) e where a<b and b<c and c<d and d<e
$$;
create or replace function nl_private.holdem_name(h int[]) returns text language sql immutable set search_path='' as $$
select case when cardinality(h)<5 then 'Hole cards' else (array['High card','One pair','Two pair','Three of a kind','Straight','Flush','Full house','Four of a kind','Straight flush'])[1+nl_private.holdem_rank(h)/759375] end
$$;
create or replace function nl_private.holdem_group(action text,payload jsonb,r nl_private.group_rooms,u uuid) returns jsonb language plpgsql set search_path='' as $$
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
  if exists(select 1 from nl_private.group_seats z join nl_private.players p on p.id=z.uid where z.room_id=r.id and p.credits<50) then raise exception 'A player has insufficient points';end if;
  update nl_private.players set credits=credits-50 where id in(select uid from nl_private.group_seats where room_id=r.id);
  select array_agg(k order by gen_random_uuid()) into r.deck from generate_series(1,52) k;
  r.dealer:='{}';r.pot:=50*n;r.street_bet:=0;r.raises:=0;r.round:=1;r.state:='active';
  for x in select * from nl_private.group_seats where room_id=r.id order by seat loop
   update nl_private.group_seats set hand=r.deck[1:2],status='playing',paid=0,contributed=50 where room_id=r.id and seat=x.seat;
   r.deck:=r.deck[3:cardinality(r.deck)];
  end loop;
  select min(seat) into r.turn from nl_private.group_seats where room_id=r.id;
  ev:='Preflop: two private cards dealt. 50-point ante.';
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
   elsif action='bet' and r.street_bet=0 then cost:=25;r.street_bet:=25;ev:=actor_name||' bets 25.';
   elsif action='raise' and r.street_bet>0 and r.raises=0 then cost:=due+25;r.street_bet:=r.street_bet+25;r.raises:=1;ev:=actor_name||' raises 25.';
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
    update nl_private.players set credits=credits+prize,wins=wins+(outcome='win')::int,losses=losses+(outcome='loss')::int where id=x.uid;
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
 update nl_private.group_rooms set state=r.state,turn=r.turn,round=r.round,version=r.version,deck=r.deck,dealer=r.dealer,event=r.event,history=r.history,updated=r.updated,pot=r.pot,street_bet=r.street_bet,raises=r.raises where id=r.id;
 return nl_private.group_snapshot(r,u);
end $$;
revoke all on function nl_private.holdem_rank(int[]),nl_private.holdem_name(int[]),nl_private.holdem_group(text,jsonb,nl_private.group_rooms,uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION nl_private.group_snapshot(r nl_private.group_rooms, u uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object('id',r.id,'code',r.code,'mode',r.mode,'state',r.state,'host',r.host=u,'seat',s.seat,'your_turn',r.turn=s.seat,
 'pot',r.pot,'street_bet',r.street_bet,'to_call',greatest(0,r.street_bet-s.paid),'raises',r.raises,'contributed',s.contributed,'round',r.round,'version',r.version,'event',r.event,'history',r.history,'cap',case when r.mode='experiment' then 3 else 5 end,
 'hp',s.hp,'items',s.items,'known',s.known,'boost',s.boost,'hand',s.hand,'total',case when r.mode in ('poker','holdem') then 0 else nl_private.bj_value(s.hand) end,'hand_name',case when r.mode='holdem' then nl_private.holdem_name(s.hand||r.dealer) when r.mode='poker' then nl_private.poker_name(s.hand) else '' end,
 'result',s.result,'payout',s.payout,'turn_seat',r.turn,'can_timeout',r.state='active' and now()-r.updated>interval '5 minutes' and r.turn<>s.seat,
 'hazards',case when r.mode not in ('blackjack','poker','holdem') then cardinality(array_positions(r.deck,1)) else 0 end,
 'safe',case when r.mode not in ('blackjack','poker','holdem') then cardinality(array_positions(r.deck,0)) else 0 end,
 'anomalies',case when r.mode='experiment' then cardinality(array_positions(r.deck,2)) else 0 end,
 'dealer',case when r.mode='holdem' then r.dealer when r.state='finished' then r.dealer else r.dealer[1:1] end,
 'dealer_total',case when r.state='finished' then nl_private.bj_value(r.dealer) else nl_private.bj_value(r.dealer[1:1]) end,
 'players',(select jsonb_agg(jsonb_build_object('seat',x.seat,'name',p.name,'hp',x.hp,'status',x.status,'items',cardinality(x.items),'hand',case when r.mode not in ('poker','holdem') or r.state='finished' or x.uid=u then x.hand else '{}'::int[] end,'total',case when r.mode in ('poker','holdem') then 0 else nl_private.bj_value(x.hand) end,'contributed',x.contributed,'hand_name',case when r.mode='holdem' and (r.state='finished' or x.uid=u) then nl_private.holdem_name(x.hand||r.dealer) when r.mode='poker' and (r.state='finished' or x.uid=u) then nl_private.poker_name(x.hand) else '' end,'result',x.result,'payout',x.payout) order by x.seat)
 from nl_private.group_seats x join nl_private.players p on p.id=x.uid where x.room_id=r.id))
 from nl_private.group_seats s where s.room_id=r.id and s.uid=u
$function$
;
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
   chosen:=payload->>'mode';if chosen is null or chosen not in ('buckshot','experiment','holdem') then raise exception 'Choose a game mode';end if;
   insert into nl_private.group_rooms(host,mode) values(u,chosen) returning * into r;
   insert into nl_private.group_seats(room_id,seat,uid,hp) values(r.id,1,u,case when chosen='experiment' then 3 else 5 end);
  else
   select * into r from nl_private.group_rooms where code=upper(trim(payload->>'code')) and state='waiting' for update;
   if not found then raise exception 'Room not found or already started';end if;
   if r.mode in ('blackjack','poker') then raise exception 'This mode is retired; create a Texas Hold’em room';end if;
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

CREATE OR REPLACE FUNCTION nl_private.solo_dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); r nl_private.solo_rounds; p nl_private.players;
 chosen text; amount integer; player_total integer; dealer_total integer; is_natural boolean; settle boolean:=false; slots int[]; idx int; cost int; bot_cost int; strength int;
begin
 if u is null then raise exception 'Sign in first'; end if;
 -- Existing room settlement uses this same transaction lock.
 perform pg_advisory_xact_lock(7312861);
 perform nl_private.dispatch('profile','{}'::jsonb);
 select * into p from nl_private.players where id=u;
 select * into r from nl_private.solo_rounds where uid=u for update;
 if action='start' then
  if r.id is not null and r.result is null then
   -- Resume rather than allowing abandoned wagers or multiple open rounds.
   null;
  elsif (payload->>'previous')::uuid is not distinct from r.id then
   chosen:=payload->>'mode'; amount:=(payload->>'stake')::integer;
   if chosen is null or chosen not in ('blackjack','roulette','holdem') then raise exception 'Unknown solo mode'; end if;
   if amount is null or amount<1 or amount>10000 or amount>p.credits then raise exception 'Invalid wager or insufficient points'; end if;
   update nl_private.players set credits=credits-amount where id=u;
   insert into nl_private.solo_rounds(uid,id,mode,stake,version,hand,dealer,deck,result,payout,pocket,choice)
   values(u,gen_random_uuid(),chosen,amount,1,'{}','{}','{}',null,0,null,null)
   on conflict(uid) do update set id=excluded.id,mode=excluded.mode,stake=excluded.stake,version=1,hand='{}',dealer='{}',deck='{}',result=null,payout=0,pocket=null,choice=null,board='{}',street=1,pot=0,contributed=0,to_call=0,bot_event=''
   returning * into r;
   if chosen='holdem' then
    select array_agg(k order by gen_random_uuid()) into r.deck from generate_series(1,52) k;
    r.hand:=r.deck[1:2];r.dealer:=r.deck[3:4];r.deck:=r.deck[5:52];r.board:='{}';r.street:=1;r.pot:=2*amount;r.contributed:=amount;r.to_call:=0;r.bot_event:='Dealer checks.';
    if random()<0.3 then r.to_call:=amount;r.pot:=r.pot+amount;r.bot_event:='Dealer bets '||amount||'.';end if;
   elsif chosen='poker' then
    select array_agg(k order by gen_random_uuid()) into r.deck from generate_series(1,52) k;
    r.hand:=r.deck[1:5];r.dealer:=r.deck[6:10];r.deck:=r.deck[11:52];
   elsif chosen='blackjack' then
    select array_agg(k order by gen_random_uuid()) into r.deck from generate_series(1,52) k;
    r.hand:=r.deck[1:2]; r.dealer:=r.deck[3:4]; r.deck:=r.deck[5:52];
    settle:=nl_private.bj_value(r.hand)=21 or nl_private.bj_value(r.dealer)=21;
   end if;
  end if;
 elsif action='status' then
  null;
 elsif action in ('hit','stand','spin','forfeit','draw','check','bet','call','raise','fold') then
  if r.id is null then raise exception 'No solo round'; end if;
  if (payload->>'id')::uuid is distinct from r.id then raise exception 'Round changed; refresh'; end if;
  -- Duplicate and stale requests return current state without another move or payout.
  if r.result is null and (payload->>'version')::int is not distinct from r.version then
   if action='forfeit' then r.result:='loss'; r.payout:=0; settle:=true;
   elsif r.mode='holdem' then
    if action='fold' then r.result:='loss';r.payout:=0;settle:=true;r.bot_event:='You fold.';
    else
     cost:=0;bot_cost:=0;
     if action='check' and r.to_call=0 then r.bot_event:='You check.';
     elsif action='call' and r.to_call>0 then cost:=r.to_call;r.bot_event:='You call.';
     elsif action='bet' and r.to_call=0 then cost:=r.stake;bot_cost:=r.stake;
     elsif action='raise' and r.to_call>0 then cost:=r.to_call+r.stake;bot_cost:=r.stake;
     else raise exception 'Invalid betting action';end if;
     if cost>0 then
      update nl_private.players set credits=credits-cost where id=u and credits>=cost;
      if not found then raise exception 'Not enough points; check or fold';end if;
      r.contributed:=r.contributed+cost;r.pot:=r.pot+cost;
     end if;
     if bot_cost>0 then
      strength:=nl_private.holdem_rank(r.dealer||r.board)/759375;
      if random()<(case when strength>=2 then 0.05 when strength=1 then 0.22 else 0.4 end) then
       r.result:='win';r.payout:=r.pot;r.bot_event:='Dealer folds. You win the pot.';settle:=true;
      else r.pot:=r.pot+bot_cost;r.bot_event:='Dealer calls.';end if;
     end if;
     if not settle then
      r.to_call:=0;
      if r.street=4 then
       player_total:=nl_private.holdem_rank(r.hand||r.board);dealer_total:=nl_private.holdem_rank(r.dealer||r.board);
       r.result:=case when player_total>dealer_total then 'win' when player_total=dealer_total then 'push' else 'loss' end;
       r.payout:=case when r.result='win' then r.pot when r.result='push' then r.pot/2 else 0 end;
       r.bot_event:=r.bot_event||' Showdown.';settle:=true;
      else
       r.street:=r.street+1;
       if r.street=2 then r.board:=r.deck[2:4];r.deck:=r.deck[5:cardinality(r.deck)];else r.board:=array_append(r.board,r.deck[2]);r.deck:=r.deck[3:cardinality(r.deck)];end if;
       strength:=nl_private.holdem_rank(r.dealer||r.board)/759375;
       r.bot_event:=r.bot_event||' '||(array['Preflop','Flop','Turn','River'])[r.street]||' revealed. ';
       if random()<(case when strength>=2 then 0.65 when strength=1 then 0.40 else 0.18 end) then
        r.to_call:=r.stake;r.pot:=r.pot+r.stake;r.bot_event:=r.bot_event||'Dealer bets '||r.stake||'.';
       else r.bot_event:=r.bot_event||'Dealer checks.';end if;
      end if;
     end if;
    end if;
   elsif r.mode='poker' and action='draw' then
    slots:=nl_private.poker_slots(payload);
    foreach idx in array slots loop r.hand[idx]:=r.deck[1];r.deck:=r.deck[2:cardinality(r.deck)];end loop;
    slots:=nl_private.poker_bot_slots(r.dealer);
    foreach idx in array slots loop r.dealer[idx]:=r.deck[1];r.deck:=r.deck[2:cardinality(r.deck)];end loop;
    player_total:=nl_private.poker_rank(r.hand);dealer_total:=nl_private.poker_rank(r.dealer);
    r.result:=case when player_total>dealer_total then 'win' when player_total=dealer_total then 'push' else 'loss' end;
    r.payout:=case when r.result='win' then 2*r.stake when r.result='push' then r.stake else 0 end;
    settle:=true;
   elsif r.mode='blackjack' and action in ('hit','stand') then
    if action='hit' then
     r.hand:=array_append(r.hand,r.deck[1]); r.deck:=r.deck[2:cardinality(r.deck)];
     settle:=nl_private.bj_value(r.hand)>=21;
    else settle:=true; end if;
   elsif r.mode='roulette' and action='spin' then
    chosen:=payload->>'choice';
    if chosen is null or chosen not in ('red','black') then raise exception 'Choose red or black'; end if;
    r.choice:=chosen; r.pocket:=floor(random()*37)::int;
    r.result:=case when r.pocket<>0 and ((r.pocket=any(array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]))=(chosen='red')) then 'win' else 'loss' end;
    r.payout:=case when r.result='win' then 2*r.stake else 0 end;
    settle:=true;
   else raise exception 'Invalid move for this mode'; end if;
   r.version:=r.version+1;
  end if;
 else raise exception 'Unknown solo action'; end if;
 if settle then
  if r.result is null then
   player_total:=nl_private.bj_value(r.hand);
   is_natural:=player_total=21 and cardinality(r.hand)=2;
   if player_total<=21 and not is_natural and not (cardinality(r.dealer)=2 and nl_private.bj_value(r.dealer)=21) then
    while nl_private.bj_value(r.dealer)<17 loop
     r.dealer:=array_append(r.dealer,r.deck[1]);r.deck:=r.deck[2:cardinality(r.deck)];
    end loop;
   end if;
   dealer_total:=nl_private.bj_value(r.dealer);
   if player_total>21 then r.result:='loss';r.payout:=0;
   elsif dealer_total=21 and cardinality(r.dealer)=2 then
    r.result:=case when is_natural then 'push' else 'loss' end;r.payout:=case when is_natural then r.stake else 0 end;
   elsif is_natural then r.result:='win';r.payout:=r.stake+(r.stake*3)/2;
   elsif dealer_total>21 or player_total>dealer_total then r.result:='win';r.payout:=r.stake*2;
   elsif player_total=dealer_total then r.result:='push';r.payout:=r.stake;
   else r.result:='loss';r.payout:=0;end if;
  end if;
  update nl_private.players set credits=credits+r.payout,wins=wins+(r.result='win')::int,losses=losses+(r.result='loss')::int where id=u;
 end if;
 if r.id is not null and action<>'status' then
  update nl_private.solo_rounds set hand=r.hand,dealer=r.dealer,deck=r.deck,result=r.result,payout=r.payout,version=r.version,pocket=r.pocket,choice=r.choice,board=r.board,street=r.street,pot=r.pot,contributed=r.contributed,to_call=r.to_call,bot_event=r.bot_event where uid=u;
 end if;
 select * into p from nl_private.players where id=u;
 return jsonb_build_object('credits',p.credits,'wins',p.wins,'losses',p.losses,'round',
  case when r.id is null then null else jsonb_build_object('id',r.id,'mode',r.mode,'stake',r.stake,'board',r.board,'street',r.street,'pot',r.pot,'contributed',r.contributed,'to_call',r.to_call,'bot_event',r.bot_event,'version',r.version,'hand',r.hand,'dealer',case when r.result is null and r.mode in ('poker','holdem') then '{}'::int[] when r.result is null then r.dealer[1:1] else r.dealer end,'hand_name',case when r.mode='holdem' then nl_private.holdem_name(r.hand||r.board) when r.mode='poker' then nl_private.poker_name(r.hand) else '' end,'dealer_name',case when r.mode='holdem' and r.result is not null then nl_private.holdem_name(r.dealer||r.board) when r.mode='poker' and r.result is not null then nl_private.poker_name(r.dealer) else '' end,'result',r.result,'payout',r.payout,'pocket',r.pocket,'choice',r.choice) end);
end $function$
;