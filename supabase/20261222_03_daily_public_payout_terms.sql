create function nl_private.payout_terms() returns jsonb language plpgsql security definer set search_path='' as $$
declare g text; b int; result jsonb:='{}';
begin
 if auth.uid() is null then raise exception 'Sign in first';end if;
 foreach g in array array['blackjack','roulette','holdem','buckshot','coin_pusher','multi_holdem','multi_buckshot'] loop
  b:=nl_private.daily_edge(g);
  result:=result||jsonb_build_object(g,case when g='roulette' then (37.0/18)*(1+b/10000.0) when g='buckshot' then 2*(1+b/10000.0) else 1+b/10000.0 end);
 end loop;
 return result;
end $$;
create function public.nl_payout_terms() returns jsonb language sql set search_path='' as $$ select nl_private.payout_terms() $$;
revoke all on function nl_private.payout_terms(),public.nl_payout_terms() from public,anon,authenticated;
grant execute on function nl_private.payout_terms(),public.nl_payout_terms() to authenticated;
