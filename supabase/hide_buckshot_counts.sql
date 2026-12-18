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
 'dealer',case when r.mode='holdem' then r.dealer when r.state='finished' then r.dealer else r.dealer[1:1] end,
 'dealer_total',case when r.state='finished' then nl_private.bj_value(r.dealer) else nl_private.bj_value(r.dealer[1:1]) end,
 'players',(select jsonb_agg(jsonb_build_object('seat',x.seat,'name',p.name,'avatar',p.avatar,'hp',x.hp,'status',x.status,'items',cardinality(x.items),'hand',case when r.mode not in ('poker','holdem') or r.state='finished' or x.uid=u then x.hand else '{}'::int[] end,'total',case when r.mode in ('poker','holdem') then 0 else nl_private.bj_value(x.hand) end,'contributed',x.contributed,'hand_name',case when r.mode='holdem' and (r.state='finished' or x.uid=u) then nl_private.holdem_name(x.hand||r.dealer) when r.mode='poker' and (r.state='finished' or x.uid=u) then nl_private.poker_name(x.hand) else '' end,'result',x.result,'payout',x.payout) order by x.seat)
 from nl_private.group_seats x join nl_private.players p on p.id=x.uid where x.room_id=r.id))
 from nl_private.group_seats s where s.room_id=r.id and s.uid=u
$function$
;

CREATE OR REPLACE FUNCTION nl_private.snapshot(m nl_private.matches, u uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object('id',m.id,'code',m.code,'mode',m.mode,'state',m.state,'your_turn',m.turn=u,
 'you',case when m.host=u then h.name else g.name end,'opponent',case when m.host=u then g.name else h.name end,
 'hp',m.hp[case when m.host=u then 1 else 2 end],'opponent_hp',m.hp[case when m.host=u then 2 else 1 end],
 'cap',m.cap,'round',m.round,'version',m.version,'event',m.event,'history',m.history,
 'items',case when m.host=u then m.a else m.b end,'opponent_items',cardinality(case when m.host=u then m.b else m.a end),
 'known',m.known[case when m.host=u then 1 else 2 end],'boost',m.boost[case when m.host=u then 1 else 2 end],
 'won',m.winner=u,'timeout',m.state='active' and m.turn<>u and m.updated<now()-interval '5 minutes')
 from nl_private.players h left join nl_private.players g on g.id=m.guest where h.id=m.host and (m.host=u or m.guest=u)
$function$
;
