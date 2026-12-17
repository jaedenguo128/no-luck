create schema nl_private;
revoke all on schema nl_private from public,anon,authenticated;
grant usage on schema nl_private to authenticated;
create table nl_private.players (
 id uuid primary key references auth.users(id) on delete cascade,
 name text not null, credits integer not null default 1000 check(credits>=0),
 wins integer not null default 0, losses integer not null default 0
);
create table nl_private.matches (
 id uuid primary key default gen_random_uuid(), code text unique not null default upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
 host uuid not null references nl_private.players(id), guest uuid references nl_private.players(id),
 mode text not null check(mode in ('buckshot','experiment')),
 state text not null default 'waiting', turn uuid, winner uuid,
 hp integer[] not null default array[5,5], cap integer not null default 5,
 deck integer[] not null default '{}', a text[] not null default '{}', b text[] not null default '{}',
 known integer[] not null default array[-1,-1], boost boolean[] not null default array[false,false],
 skip boolean[] not null default array[false,false], round integer not null default 1,
 version integer not null default 1, event text not null default 'Room opened.',
 history text[] not null default '{}', updated timestamptz not null default now()
);
create index matches_host on nl_private.matches(host,state);
create index matches_guest on nl_private.matches(guest,state);
alter table nl_private.players enable row level security;
alter table nl_private.matches enable row level security;
revoke all on all tables in schema nl_private from public,anon,authenticated;
create function nl_private.deck(mode text) returns integer[] language sql volatile set search_path='' as $$
 select array_agg(v order by random()) from (
 select 1 as v from generate_series(1,2+floor(random()*3)::int)
 union all select 0 from generate_series(1,2+floor(random()*3)::int)
 union all select 2 where mode='experiment'
 ) q
$$;
create function nl_private.supply(items text[], mode text) returns text[] language plpgsql volatile set search_path='' as $$
declare pool text[]:=case when mode='experiment' then array['Forecast','Purge','Amplifier','Jam','Stabilizer','Phase'] else array['Lens','Eject','Saw','Cuffs','Heal','Invert'] end; k int;
begin
 for k in 1..least(8-cardinality(items),1+floor(random()*3)::int) loop
 items:=array_append(items,pool[1+floor(random()*cardinality(pool))::int]);
 end loop;
 return items;
end $$;
create function nl_private.snapshot(m nl_private.matches,u uuid) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',m.id,'code',m.code,'mode',m.mode,'state',m.state,'your_turn',m.turn=u,
 'you',case when m.host=u then h.name else g.name end,'opponent',case when m.host=u then g.name else h.name end,
 'hp',m.hp[case when m.host=u then 1 else 2 end],'opponent_hp',m.hp[case when m.host=u then 2 else 1 end],
 'cap',m.cap,'round',m.round,'version',m.version,'event',m.event,'history',m.history,
 'items',case when m.host=u then m.a else m.b end,'opponent_items',cardinality(case when m.host=u then m.b else m.a end),
 'known',m.known[case when m.host=u then 1 else 2 end],'boost',m.boost[case when m.host=u then 1 else 2 end],
 'hazards',cardinality(array_positions(m.deck,1)),'safe',cardinality(array_positions(m.deck,0)),'anomalies',cardinality(array_positions(m.deck,2)),
 'won',m.winner=u,'timeout',m.state='active' and m.turn<>u and m.updated<now()-interval '5 minutes')
 from nl_private.players h left join nl_private.players g on g.id=m.guest where h.id=m.host and (m.host=u or m.guest=u)
$$;
create function nl_private.dispatch(action text, payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); m nl_private.matches; p nl_private.players; i integer; j integer; slot integer; item text; inv text[]; shell integer; target integer; damage integer; keep_turn boolean:=false; opponent uuid; win uuid; mode text; event text; rawname text; board jsonb;
begin
 if u is null then raise exception 'Sign in first'; end if;
 -- Serialize room membership and settlement; individual actions are atomic.
 perform pg_advisory_xact_lock(7312861);
 select coalesce(nullif(raw_user_meta_data->>'username',''),'Player') into rawname from auth.users where id=u;
 insert into nl_private.players(id,name) values(u,coalesce(nullif(left(regexp_replace(rawname,'[^a-zA-Z0-9_ -]','','g'),22),''),'Player')||'#'||left(u::text,4)) on conflict(id) do nothing;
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
   mode:=payload->>'mode'; if mode not in ('buckshot','experiment') or mode is null then raise exception 'Unknown mode'; end if;
   insert into nl_private.matches(host,mode) values(u,mode) returning * into m;
  else
   select * into m from nl_private.matches where code=upper(trim(payload->>'code')) and state='waiting' for update;
   if not found then raise exception 'Room not found or already full'; end if;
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
end $$;
revoke all on all functions in schema nl_private from public,anon,authenticated;
grant execute on function nl_private.dispatch(text,jsonb) to authenticated;
create function public.nl_api(action text,payload jsonb default '{}'::jsonb) returns jsonb language sql security invoker set search_path='' as $$select nl_private.dispatch(action,payload)$$;
revoke all on function public.nl_api(text,jsonb) from public,anon;
grant execute on function public.nl_api(text,jsonb) to authenticated;
