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
    next_mult:=greatest(previous+.04,round(previous*growth*case when i=1 then .96 else 1 end,2),case when i=1 then ceil((1+r.edge_bps/10000.0+.01)*100)/100 else 0 end);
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
