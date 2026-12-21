-- Preserve any changes to the beta pile since staging, then activate the shared cabinet.
select pg_advisory_xact_lock(7312861);
update nl_private.cp_shared_cabinet c set coins=s.coins,next_id=s.next_id
from nl_private.coin_pusher s join nl_private.players p on p.id=s.uid
where c.id=1 and c.version=0 and p.name='quan' and jsonb_array_length(s.coins)>0;
create or replace function nl_private.cp_dispatch(action text,payload jsonb)
returns jsonb language sql security definer set search_path='' as $fn$
 select nl_private.cp_shared_dispatch(action,payload)
$fn$;
update nl_private.cp_shared_cabinet set open_all=true where id=1;
