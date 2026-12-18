alter table nl_private.players add column if not exists avatar jsonb not null default '{"skin":"warm","hair":"dark","outfit":"charcoal","face":"neutral","style":"short"}'::jsonb;
create table if not exists nl_private.daily_rewards (
 uid uuid primary key references nl_private.players(id) on delete cascade,
 day date not null,
 claims int not null default 0 check(claims between 0 and 3),
 spun boolean not null default false,
 prize text,
 awarded int not null default 0
);
alter table nl_private.daily_rewards enable row level security;
revoke all on nl_private.daily_rewards from public,anon,authenticated;

create or replace function nl_private.shop_dispatch(action text,payload jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); p nl_private.players; d nl_private.daily_rewards; current_day date:=(now() at time zone 'UTC')::date; roll int; award int; prize_key text; a jsonb;
begin
 if u is null then raise exception 'Sign in first';end if;
 perform pg_advisory_xact_lock(7312861);
 perform nl_private.dispatch('profile','{}'::jsonb);
 select * into p from nl_private.players where id=u for update;
 insert into nl_private.daily_rewards(uid,day) values(u,current_day) on conflict(uid) do update set day=excluded.day,claims=0,spun=false,prize=null,awarded=0 where nl_private.daily_rewards.day<>excluded.day;
 select * into d from nl_private.daily_rewards where uid=u for update;
 if action='claim' then
  if p.credits<>0 then raise exception 'Emergency tokens can only be claimed at zero';end if;
  if d.claims>=3 then raise exception 'All three emergency claims have been used today';end if;
  update nl_private.players set credits=credits+500 where id=u;
  update nl_private.daily_rewards set claims=claims+1 where uid=u;
 elsif action='spin' then
  if not d.spun then
   roll:=floor(random()*100000)::int;
   if roll=0 then prize_key:='10x';award:=least(9::bigint*p.credits,2147000000::bigint-p.credits)::int;
   elsif roll<=4999 then prize_key:='1000';award:=1000;
   elsif roll<=29999 then prize_key:='500';award:=500;
   else prize_key:='100';award:=100;end if;
   award:=greatest(0,least(award,2147000000::bigint-p.credits))::int;
   update nl_private.players set credits=credits+award where id=u;
   update nl_private.daily_rewards set spun=true,prize=prize_key,awarded=award where uid=u;
  end if;
 elsif action='avatar' then
  a:=payload->'avatar';
  if jsonb_typeof(a) is distinct from 'object' or coalesce(a->>'skin','') not in ('warm','fair','deep','olive','cool') or coalesce(a->>'hair','') not in ('dark','brown','silver','blond','red') or coalesce(a->>'outfit','') not in ('charcoal','crimson','teal','ivory','violet','gold') or coalesce(a->>'face','') not in ('neutral','scar','mask','visor') or coalesce(a->>'style','') not in ('short','swept','buzz','hood') then raise exception 'Invalid character customization';end if;
  update nl_private.players set avatar=jsonb_build_object('skin',a->>'skin','hair',a->>'hair','outfit',a->>'outfit','face',a->>'face','style',a->>'style') where id=u;
 elsif action<>'status' then raise exception 'Unknown shop action';end if;
 select * into p from nl_private.players where id=u;
 select * into d from nl_private.daily_rewards where uid=u;
 return jsonb_build_object('credits',p.credits,'wins',p.wins,'avatar',p.avatar,'claims',d.claims,'claims_remaining',3-d.claims,'spun',d.spun,'prize',d.prize,'awarded',d.awarded,'day',d.day,'resets_at',((current_day+1)::timestamp at time zone 'UTC'));
end $$;
revoke all on function nl_private.shop_dispatch(text,jsonb) from public,anon,authenticated;
grant execute on function nl_private.shop_dispatch(text,jsonb) to authenticated;
create or replace function public.nl_shop(action text,payload jsonb default '{}'::jsonb) returns jsonb language sql set search_path='' as $$select nl_private.shop_dispatch(action,payload)$$;
revoke all on function public.nl_shop(text,jsonb) from public,anon,authenticated;
grant execute on function public.nl_shop(text,jsonb) to authenticated;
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
 'players',(select jsonb_agg(jsonb_build_object('seat',x.seat,'name',p.name,'avatar',p.avatar,'hp',x.hp,'status',x.status,'items',cardinality(x.items),'hand',case when r.mode not in ('poker','holdem') or r.state='finished' or x.uid=u then x.hand else '{}'::int[] end,'total',case when r.mode in ('poker','holdem') then 0 else nl_private.bj_value(x.hand) end,'contributed',x.contributed,'hand_name',case when r.mode='holdem' and (r.state='finished' or x.uid=u) then nl_private.holdem_name(x.hand||r.dealer) when r.mode='poker' and (r.state='finished' or x.uid=u) then nl_private.poker_name(x.hand) else '' end,'result',x.result,'payout',x.payout) order by x.seat)
 from nl_private.group_seats x join nl_private.players p on p.id=x.uid where x.room_id=r.id))
 from nl_private.group_seats s where s.room_id=r.id and s.uid=u
$function$
;
