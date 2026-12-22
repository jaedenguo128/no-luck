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
   r.edge_bps:=nl_private.daily_edge(chosen);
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
  if r.result='win' and r.edge_bps is not null then
   if r.mode='roulette' then r.payout:=round(r.stake*37.0/18*(1+r.edge_bps/10000.0))::int;
   else r.payout:=nl_private.edge_payout(r.payout,r.edge_bps)::int;end if;
  end if;
  r.payout:=least(r.payout, greatest(0,2147000000-(select credits from nl_private.players where id=u)));
  update nl_private.players set credits=credits+r.payout,wins=wins+(r.result='win')::int,losses=losses+(r.result='loss')::int where id=u;
 end if;
 if r.id is not null and action<>'status' then
  update nl_private.solo_rounds set edge_bps=r.edge_bps,hand=r.hand,dealer=r.dealer,deck=r.deck,result=r.result,payout=r.payout,version=r.version,pocket=r.pocket,choice=r.choice,board=r.board,street=r.street,pot=r.pot,contributed=r.contributed,to_call=r.to_call,bot_event=r.bot_event where uid=u;
 end if;
 select * into p from nl_private.players where id=u;
 return jsonb_build_object('credits',p.credits,'wins',p.wins,'losses',p.losses,'round',
  case when r.id is null then null else jsonb_build_object('id',r.id,'mode',r.mode,'stake',r.stake,'board',r.board,'street',r.street,'pot',r.pot,'contributed',r.contributed,'to_call',r.to_call,'bot_event',r.bot_event,'version',r.version,'hand',r.hand,'dealer',case when r.result is null and r.mode in ('poker','holdem') then '{}'::int[] when r.result is null then r.dealer[1:1] else r.dealer end,'hand_name',case when r.mode='holdem' then nl_private.holdem_name(r.hand||r.board) when r.mode='poker' then nl_private.poker_name(r.hand) else '' end,'dealer_name',case when r.mode='holdem' and r.result is not null then nl_private.holdem_name(r.dealer||r.board) when r.mode='poker' and r.result is not null then nl_private.poker_name(r.dealer) else '' end,'result',r.result,'payout',r.payout,'pocket',r.pocket,'choice',r.choice) end);
end $function$;

CREATE OR REPLACE FUNCTION nl_private.buck_solo_dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  r.edge_bps:=nl_private.daily_edge('buckshot');r:=nl_private.buck_solo_reload(r);r.event:=jsonb_build_object('kind','start','message','The chamber is sealed.');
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
  if r.result='win' then award:=greatest(0,least(nl_private.edge_payout(2*r.stake,r.edge_bps),2147000000-p.credits));r.payout:=award;update nl_private.players set credits=credits+award where id=u;end if;
  r.version:=r.version+1;
 end if;
 update nl_private.buck_solo set edge_bps=r.edge_bps,id=r.id,stake=r.stake,version=r.version,round=r.round,turn=r.turn,hp=r.hp,recovery=r.recovery,boost=r.boost,skip=r.skip,p_items=r.p_items,a_items=r.a_items,deck=r.deck,known=r.known,p_intel=r.p_intel,a_intel=r.a_intel,seen=r.seen,flipped=r.flipped,ai_used=r.ai_used,result=r.result,payout=r.payout,event=r.event where uid=u;
 select * into p from nl_private.players where id=u;
 return jsonb_build_object('credits',p.credits,'wins',p.wins,'round',nl_private.buck_solo_snapshot(r));
end $function$;

CREATE OR REPLACE FUNCTION nl_private.chicken_dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();p nl_private.players;r nl_private.chicken_rounds;
 v bigint;bet int;mode_in text;chance numeric;next_mult numeric;ladder_out numeric[];i int;growth numeric;previous numeric;take int;now_at timestamptz:=clock_timestamp();
begin
 if u is null then raise exception 'Sign in first';end if;
 select * into p from nl_private.players where id=u for update;
 if not found then raise exception 'Sign in first';end if;
 insert into nl_private.chicken_rounds(uid) values(u) on conflict(uid) do nothing;
 select * into r from nl_private.chicken_rounds where uid=u for update;
 if action not in ('status','start','step','cashout') then raise exception 'Unknown action';end if;
 v:=(payload->>'version')::bigint;
 if action<>'status' and v=r.version then
  if action='start' then
   if r.state='active' then raise exception 'Finish your current run';end if;
   bet:=(payload->>'stake')::int;mode_in:=payload->>'mode';
   if bet is null or bet<1 or bet>10000 or bet>p.credits then raise exception 'Choose a valid stake (1–10000 tokens)';end if;
   if mode_in is null or mode_in not in ('easy','medium','hard','daredevil') then raise exception 'Invalid difficulty';end if;
   update nl_private.players set credits=credits-bet where id=u returning * into p;
   r.edge_bps:=nl_private.daily_edge('chicken');r.stake:=bet;r.mode:=mode_in;r.lane:=0;r.state:='active';r.multiplier:=1;r.payout:=0;
   chance:=case r.mode when 'easy' then .88 when 'medium' then .77 when 'hard' then .65 else .52 end;
   r.ladder:='{}';previous:=1;
   for i in 1..10 loop
    growth:=(.96+random()*.08)::numeric/chance;
    next_mult:=greatest(previous+.04,round(previous*growth*case when i=1 then .96 else 1 end,2),case when i=1 then 1+r.edge_bps/10000.0+.01 else 0 end);
    r.ladder:=array_append(r.ladder,next_mult);previous:=next_mult;
   end loop;
  elsif r.state<>'active' then raise exception 'Start a run first';
  elsif action='step' then
   if now_at-r.last_move<interval '0.35 seconds' then raise exception 'Wait for the lane animation';end if;
   chance:=case r.mode when 'easy' then .88 when 'medium' then .77 when 'hard' then .65 else .52 end;
   if cardinality(r.ladder)=10 then
    next_mult:=r.ladder[r.lane+1];
    chance:=least(1,case when r.lane=0 then coalesce(1+r.edge_bps/10000.0,.96) else r.multiplier end/next_mult);
   else
    -- Rounds already running before this update retain their old odds and multiplier schedule.
    next_mult:=trunc(.96/power(chance,r.lane+1),2);
   end if;
   if random()>=chance then r.state:='crashed';r.payout:=0;
   else
    r.lane:=r.lane+1;r.multiplier:=next_mult;
    if r.lane=10 then r.state:='finished';end if;
   end if;
  elsif action='cashout' then
   if r.lane=0 then raise exception 'Cross one lane first';end if;
   r.state:='cashed';
  end if;
  if r.state in ('cashed','finished') then
   take:=least(floor(r.stake*r.multiplier)::bigint,greatest(0,2147000000::bigint-p.credits))::int;
   r.payout:=take;update nl_private.players set credits=credits+take where id=u returning * into p;
  end if;
  r.version:=r.version+1;r.last_move:=now_at;
  update nl_private.chicken_rounds set edge_bps=r.edge_bps,version=r.version,mode=r.mode,stake=r.stake,lane=r.lane,state=r.state,multiplier=r.multiplier,payout=r.payout,last_move=r.last_move,ladder=r.ladder where uid=u;
 end if;
 ladder_out:=r.ladder;
 if cardinality(ladder_out)<>10 and r.state<>'idle' then
  chance:=case r.mode when 'easy' then .88 when 'medium' then .77 when 'hard' then .65 else .52 end;
  ladder_out:=array(select trunc(.96/power(chance,n),2) from generate_series(1,10) n order by n);
 end if;
 return jsonb_build_object('ladder',to_jsonb(ladder_out),'credits',p.credits,'version',r.version,'mode',r.mode,'stake',r.stake,'lane',r.lane,'state',r.state,'multiplier',r.multiplier,'payout',r.payout,'cashout',case when r.state='active' and r.lane>0 then least(floor(r.stake*r.multiplier)::bigint,greatest(0,2147000000::bigint-p.credits)) else 0 end);
end $function$;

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
    if paid then c.paid_total:=c.paid_total+1;c.payout_reserve:=c.payout_reserve+1+nl_private.daily_edge('coin_pusher')/10000.0;end if;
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
  r.edge_bps:=case when r.mode='buckshot' then nl_private.daily_edge('multi_buckshot') else null end;r.state:='active';r.turn:=1;r.round:=1;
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
    outcome:=case when x.status='playing' then 'win' else 'loss' end;prize:=case when outcome='win' then nl_private.edge_payout(r.stake*countseat,r.edge_bps)::int else 0 end;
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
  r.edge_bps:=nl_private.daily_edge('multi_holdem');r.dealer:='{}';r.pot:=r.stake*n;r.street_bet:=0;r.raises:=0;r.round:=1;r.state:='active';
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
   rem:=case when tied>0 then nl_private.edge_payout(r.pot,r.edge_bps)%tied else 0 end;
   for x in select * from nl_private.group_seats where room_id=r.id order by seat loop
    prize:=0;outcome:='loss';
    if x.status<>'out' and nl_private.holdem_rank(x.hand||r.dealer)=winner_score then
     prize:=nl_private.edge_payout(r.pot,r.edge_bps)/tied+case when rem>0 then 1 else 0 end;rem:=greatest(0,rem-1);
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