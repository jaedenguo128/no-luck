-- Daily settings are generated once per UTC day, shared across all accounts.
create table nl_private.game_daily_edge (
 day date not null, game text not null, bps integer not null check (bps between -1000 and 1000),
 primary key(day,game)
);
create table nl_private.game_daily_stats (
 day date not null, game text not null, rounds bigint not null default 0, wins bigint not null default 0,
 losses bigint not null default 0, pushes bigint not null default 0, staked bigint not null default 0, paid bigint not null default 0,
 primary key(day,game)
);
alter table nl_private.game_daily_edge enable row level security;
alter table nl_private.game_daily_stats enable row level security;
revoke all on nl_private.game_daily_edge,nl_private.game_daily_stats from public,anon,authenticated;
alter table nl_private.solo_rounds add column edge_bps integer;
alter table nl_private.buck_solo add column edge_bps integer;
alter table nl_private.chicken_rounds add column edge_bps integer;
alter table nl_private.group_rooms add column edge_bps integer;
create function nl_private.daily_edge(g text) returns integer language plpgsql volatile set search_path='' as $$
declare d date:=(now() at time zone 'UTC')::date; rate int;
begin
 if g not in ('blackjack','roulette','holdem','buckshot','chicken','coin_pusher','multi_holdem','multi_buckshot') then raise exception 'Unknown game';end if;
 select bps into rate from nl_private.game_daily_edge where day=d and game=g;
 if found then return rate;end if;
 rate:=floor(random()*2001)::int-1000;
 insert into nl_private.game_daily_edge(day,game,bps) values(d,g,rate) on conflict(day,game) do nothing;
 select bps into rate from nl_private.game_daily_edge where day=d and game=g;
 return rate;
end $$;
create function nl_private.edge_payout(amount bigint, bps integer) returns bigint language sql immutable set search_path='' as $$
 select greatest(0,round(amount::numeric*(1+coalesce(bps,0)/10000.0)))::bigint
$$;
create function nl_private.record_game_stats(g text, n bigint, w bigint, l bigint, t bigint, st bigint, pd bigint) returns void language sql set search_path='' as $$
 insert into nl_private.game_daily_stats(day,game,rounds,wins,losses,pushes,staked,paid)
 values((now() at time zone 'UTC')::date,g,n,w,l,t,st,pd)
 on conflict(day,game) do update set rounds=game_daily_stats.rounds+excluded.rounds,wins=game_daily_stats.wins+excluded.wins,losses=game_daily_stats.losses+excluded.losses,pushes=game_daily_stats.pushes+excluded.pushes,staked=game_daily_stats.staked+excluded.staked,paid=game_daily_stats.paid+excluded.paid
$$;
create function nl_private.track_game_settlement() returns trigger language plpgsql set search_path='' as $$
declare g text; st bigint; pd bigint; result_key text; r nl_private.group_rooms;
begin
 if tg_table_name='cp_shared_cabinet' then
  if new.paid_total>old.paid_total or new.paid_out>old.paid_out then
   perform nl_private.record_game_stats('coin_pusher',new.paid_total-old.paid_total,0,0,0,new.paid_total-old.paid_total,new.paid_out-old.paid_out);
  end if;return new;
 elsif tg_table_name='chicken_rounds' then
  if old.state<>'active' or new.state not in ('cashed','crashed','finished') or new.stake<=0 then return new;end if;
  g:='chicken';st:=new.stake;pd:=new.payout;result_key:=case when pd>st then 'win' when pd=st then 'push' else 'loss' end;
 elsif tg_table_name='group_seats' then
  if old.result is not null or new.result is null then return new;end if;
  select * into r from nl_private.group_rooms where id=new.room_id;
  if r.mode not in ('buckshot','holdem') then return new;end if;
  g:='multi_'||r.mode;st:=greatest(new.contributed,r.stake);pd:=new.payout;result_key:=new.result;
 else
  if old.result is not null or new.result is null then return new;end if;
  if tg_table_name='buck_solo' then g:='buckshot';st:=new.stake;else g:=new.mode;st:=case when g='holdem' then greatest(new.stake,new.contributed) else new.stake end;end if;
  pd:=new.payout;result_key:=new.result;
 end if;
 perform nl_private.record_game_stats(g,1,(result_key='win')::int,(result_key='loss')::int,(result_key='push')::int,st,pd);
 return new;
end $$;
create trigger edge_track_solo after update on nl_private.solo_rounds for each row execute function nl_private.track_game_settlement();
create trigger edge_track_buck after update on nl_private.buck_solo for each row execute function nl_private.track_game_settlement();
create trigger edge_track_chicken after update on nl_private.chicken_rounds for each row execute function nl_private.track_game_settlement();
create trigger edge_track_group after update on nl_private.group_seats for each row execute function nl_private.track_game_settlement();
create trigger edge_track_cp after update on nl_private.cp_shared_cabinet for each row execute function nl_private.track_game_settlement();
create function nl_private.edge_admin() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); d date:=(now() at time zone 'UTC')::date; g text; result jsonb;
begin
 if u is null or not exists(select 1 from nl_private.players p join auth.users a on a.id=p.id where p.id=u and p.name='quan' and a.email='quan@no-luck.example.com') then raise exception 'Not authorized';end if;
 foreach g in array array['blackjack','roulette','holdem','buckshot','chicken','coin_pusher','multi_holdem','multi_buckshot'] loop perform nl_private.daily_edge(g);end loop;
 select jsonb_agg(jsonb_build_object('game',e.game,'bps',e.bps,'today',coalesce(to_jsonb(s),'{}'::jsonb),'lifetime',coalesce(to_jsonb(t),'{}'::jsonb)) order by e.game) into result
 from nl_private.game_daily_edge e left join nl_private.game_daily_stats s on s.game=e.game and s.day=d
 left join lateral (select sum(rounds) rounds,sum(wins) wins,sum(losses) losses,sum(pushes) pushes,sum(staked) staked,sum(paid) paid from nl_private.game_daily_stats where game=e.game) t on true where e.day=d;
 return jsonb_build_object('day',d,'games',result,'history',(select coalesce(jsonb_agg(to_jsonb(x) order by x.day desc,x.game),'[]'::jsonb) from (select e0.day,e0.game,e0.bps,s0.rounds,s0.wins,s0.losses,s0.pushes,s0.staked,s0.paid from nl_private.game_daily_edge e0 left join nl_private.game_daily_stats s0 using(day,game) where e0.day>=d-30 and e0.day<=d) x));
end $$;
create function public.nl_edge_admin() returns jsonb language sql set search_path='' as $$ select nl_private.edge_admin() $$;
revoke all on function nl_private.daily_edge(text),nl_private.edge_payout(bigint,integer),nl_private.record_game_stats(text,bigint,bigint,bigint,bigint,bigint,bigint),nl_private.track_game_settlement(),nl_private.edge_admin(),public.nl_edge_admin() from public,anon,authenticated;
grant execute on function nl_private.edge_admin(),public.nl_edge_admin() to authenticated;
