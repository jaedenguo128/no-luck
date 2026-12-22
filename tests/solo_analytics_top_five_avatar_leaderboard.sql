begin;
do $test$
declare u uuid; a jsonb; board jsonb; expected jsonb;
begin
 select p.id into u from nl_private.players p join auth.users a on a.id=p.id where p.name='quan' and a.email='quan@no-luck.example.com';
 if u is null then raise exception 'Quan missing';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 a:=public.nl_edge_admin();
 if jsonb_array_length(a->'games')<>6 or exists(select 1 from jsonb_array_elements(a->'games') x where x->>'game' like 'multi_%') or exists(select 1 from jsonb_array_elements(a->'history') x where x->>'game' like 'multi_%') then raise exception 'Multiplayer analytics leaked';end if;
 board:=public.nl_api('leaderboard','{"sort":"wins"}');
 select coalesce(jsonb_agg(to_jsonb(t) order by t.credits desc,t.wins desc,t.name),'[]'::jsonb) into expected from (select name,credits,wins,losses,avatar from nl_private.players order by credits desc,wins desc,name limit 5) t;
 if board<>expected or jsonb_array_length(board)>5 or exists(select 1 from jsonb_array_elements(board) x where not(x ? 'avatar')) then raise exception 'Top-five avatar leaderboard mismatch';end if;
end $test$;
rollback;
select 'Solo analytics only; server top-five balance sort and avatar payload passed' as result;