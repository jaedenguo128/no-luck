begin;
do $test$
declare u uuid; initial_credits int; initial_wins int; a jsonb; b jsonb; v int; rid uuid; trial int:=0;
begin
 select id into u from nl_private.players where credits>=100 limit 1;
 if u is null then raise exception 'No testable account';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 a:=public.nl_solo('status');
 if a->'round'->>'result' is null and a->'round'->>'id' is not null then raise exception 'Account has active solo round';end if;
 loop
  initial_credits:=(a->>'credits')::int;initial_wins:=(a->>'wins')::int;
  a:=public.nl_solo('start',jsonb_build_object('previous',a->'round'->>'id','mode','blackjack','stake',10));
  trial:=trial+1;
  exit when a->'round'->>'result' is null;
  if trial>15 then raise exception 'No active hand';end if;
 end loop;
 rid:=(a->'round'->>'id')::uuid;v:=(a->'round'->>'version')::int;
 if (a->>'credits')::int<>initial_credits-10 or jsonb_array_length(a->'round'->'dealer')<>1 or a->'round' ? 'deck' then raise exception 'Debit or hidden information failure';end if;
 b:=public.nl_solo('start',jsonb_build_object('mode','blackjack','stake',100));
 if b<>a then raise exception 'Duplicate start changed state';end if;
 -- private fixture: known 20 versus dealer 17.
 update nl_private.solo_rounds set hand=array[10,23],dealer=array[10,7] where uid=u;
 a:=public.nl_solo('stand',jsonb_build_object('id',rid,'version',v,'payout',99999,'result','loss'));
 if a->'round'->>'result'<>'win' or (a->>'credits')::int<>initial_credits+10 or (a->>'wins')::int<>initial_wins+1 then raise exception 'Win settlement incorrect: %',a;end if;
 b:=public.nl_solo('stand',jsonb_build_object('id',rid,'version',v));
 if b<>a then raise exception 'Duplicate payout';end if;
 b:=public.nl_api('profile');
 if b->>'credits'<>a->>'credits' or b->>'wins'<>a->>'wins' then raise exception 'Profile mismatch';end if;
 a:=public.nl_solo('start',jsonb_build_object('previous',rid,'mode','roulette','stake',10));
 rid:=(a->'round'->>'id')::uuid;v:=(a->'round'->>'version')::int;
 b:=public.nl_solo('spin',jsonb_build_object('id',rid,'version',v,'choice','red','pocket',1));
 if b->'round'->>'result' not in ('win','loss') or (b->'round'->>'pocket')::int not between 0 and 36 then raise exception 'Roulette invalid';end if;
 if public.nl_solo('spin',jsonb_build_object('id',rid,'version',v,'choice','black'))<>b then raise exception 'Roulette duplicate settlement';end if;
 perform set_config('request.jwt.claim.sub','',true);
 begin perform public.nl_solo('status');raise exception 'Unauthenticated call succeeded';exception when others then if sqlerrm<>'Sign in first' then raise;end if;end;
end $test$;
select 'PASS: debit, concealed cards, win settlement, duplicate replay, shared profile, roulette, authentication' as outcome;
rollback;