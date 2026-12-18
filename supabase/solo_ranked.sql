create table if not exists nl_private.solo_rounds (
 uid uuid primary key references nl_private.players(id) on delete cascade,
 id uuid not null default gen_random_uuid(),
 mode text not null check(mode in ('blackjack','roulette')),
 stake integer not null check(stake between 1 and 10000),
 version integer not null default 1,
 hand integer[] not null default '{}',
 dealer integer[] not null default '{}',
 deck integer[] not null default '{}',
 result text check(result in ('win','loss','push')),
 payout integer not null default 0,
 pocket integer check(pocket between 0 and 36),
 choice text check(choice in ('red','black'))
);
alter table nl_private.solo_rounds enable row level security;
revoke all on nl_private.solo_rounds from public, anon, authenticated;

create or replace function nl_private.solo_dispatch(action text,payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); r nl_private.solo_rounds; p nl_private.players;
 chosen text; amount integer; player_total integer; dealer_total integer; is_natural boolean; settle boolean:=false;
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
   if chosen is null or chosen not in ('blackjack','roulette') then raise exception 'Unknown solo mode'; end if;
   if amount is null or amount<1 or amount>10000 or amount>p.credits then raise exception 'Invalid wager or insufficient points'; end if;
   update nl_private.players set credits=credits-amount where id=u;
   insert into nl_private.solo_rounds(uid,id,mode,stake,version,hand,dealer,deck,result,payout,pocket,choice)
   values(u,gen_random_uuid(),chosen,amount,1,'{}','{}','{}',null,0,null,null)
   on conflict(uid) do update set id=excluded.id,mode=excluded.mode,stake=excluded.stake,version=1,hand='{}',dealer='{}',deck='{}',result=null,payout=0,pocket=null,choice=null
   returning * into r;
   if chosen='blackjack' then
    select array_agg(k order by gen_random_uuid()) into r.deck from generate_series(1,52) k;
    r.hand:=r.deck[1:2]; r.dealer:=r.deck[3:4]; r.deck:=r.deck[5:52];
    settle:=nl_private.bj_value(r.hand)=21 or nl_private.bj_value(r.dealer)=21;
   end if;
  end if;
 elsif action='status' then
  null;
 elsif action in ('hit','stand','spin','forfeit') then
  if r.id is null then raise exception 'No solo round'; end if;
  if (payload->>'id')::uuid is distinct from r.id then raise exception 'Round changed; refresh'; end if;
  -- Duplicate and stale requests return current state without another move or payout.
  if r.result is null and (payload->>'version')::int is not distinct from r.version then
   if action='forfeit' then r.result:='loss'; r.payout:=0; settle:=true;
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
  update nl_private.solo_rounds set hand=r.hand,dealer=r.dealer,deck=r.deck,result=r.result,payout=r.payout,version=r.version,pocket=r.pocket,choice=r.choice where uid=u;
 end if;
 select * into p from nl_private.players where id=u;
 return jsonb_build_object('credits',p.credits,'wins',p.wins,'losses',p.losses,'round',
  case when r.id is null then null else jsonb_build_object('id',r.id,'mode',r.mode,'stake',r.stake,'version',r.version,'hand',r.hand,'dealer',case when r.result is null then r.dealer[1:1] else r.dealer end,'result',r.result,'payout',r.payout,'pocket',r.pocket,'choice',r.choice) end);
end $$;
revoke all on function nl_private.solo_dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function nl_private.solo_dispatch(text,jsonb) to authenticated;
create or replace function public.nl_solo(action text,payload jsonb default '{}'::jsonb)
returns jsonb language sql set search_path='' as $$select nl_private.solo_dispatch(action,payload)$$;
revoke all on function public.nl_solo(text,jsonb) from public,anon,authenticated;
grant execute on function public.nl_solo(text,jsonb) to authenticated;
