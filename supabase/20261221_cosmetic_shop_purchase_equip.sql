CREATE OR REPLACE FUNCTION nl_private.shop_dispatch(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); p nl_private.players; d nl_private.daily_rewards; current_day date:=(now() at time zone 'UTC')::date; roll int; award int; prize_key text; a jsonb; rotation_idx int; item record; item_key text; slot_key text;
begin
 rotation_idx:=((current_day-date '2026-12-21')%3+3)%3;
 if u is null then raise exception 'Sign in first';end if;
 perform pg_advisory_xact_lock(7312861);
 perform nl_private.dispatch('profile','{}'::jsonb);
 select * into p from nl_private.players where id=u for update;
 insert into nl_private.daily_rewards(uid,day) values(u,current_day) on conflict(uid) do update set day=excluded.day,claims=0,spun=false,prize=null,awarded=0 where nl_private.daily_rewards.day<>excluded.day;
 select * into d from nl_private.daily_rewards where uid=u for update;
 if action='claim' then
  if p.credits>=250 then raise exception 'Emergency tokens require a balance below 250';end if;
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
 elsif action='buy' then
  item_key:=payload->>'item';
  select * into item from nl_private.cosmetic_catalog() c where c.item_id=item_key;
  if not found then raise exception 'Unknown cosmetic';end if;
  if not exists(select 1 from nl_private.cosmetic_inventory i where i.uid=u and i.item_id=item_key) then
   if item.rotation<>rotation_idx then raise exception 'Collection refreshed; this item is no longer available';end if;
   update nl_private.players set credits=credits-item.price where id=u and credits>=item.price;
   if not found then raise exception 'Not enough tokens';end if;
   insert into nl_private.cosmetic_inventory(uid,item_id) values(u,item_key);
  end if;
 elsif action='equip' then
  item_key:=coalesce(payload->>'item','');slot_key:=coalesce(payload->>'slot','');
  if slot_key not in ('hat','shirt','shoes') then raise exception 'Invalid slot';end if;
  if item_key<>'' and not exists(select 1 from nl_private.cosmetic_inventory i join nl_private.cosmetic_catalog() c on c.item_id=i.item_id where i.uid=u and i.item_id=item_key and c.slot=slot_key) then raise exception 'Item is not owned or does not fit this slot';end if;
  update nl_private.players set avatar=jsonb_set(coalesce(avatar,'{}'::jsonb),array[slot_key],to_jsonb(item_key),true) where id=u;
 elsif action='avatar' then
  a:=payload->'avatar';
  if jsonb_typeof(a) is distinct from 'object' or coalesce(a->>'skin','') not in ('warm','fair','deep','olive','cool') or coalesce(a->>'hair','') not in ('dark','brown','silver','blond','red') or coalesce(a->>'outfit','') not in ('charcoal','crimson','teal','ivory','violet','gold') or coalesce(a->>'face','') not in ('neutral','scar','mask','visor') or coalesce(a->>'style','') not in ('short','swept','buzz','hood') then raise exception 'Invalid character customization';end if;
  update nl_private.players set avatar=coalesce(avatar,'{}'::jsonb)||jsonb_build_object('skin',a->>'skin','hair',a->>'hair','outfit',a->>'outfit','face',a->>'face','style',a->>'style') where id=u;
 elsif action<>'status' then raise exception 'Unknown shop action';end if;
 select * into p from nl_private.players where id=u;
 select * into d from nl_private.daily_rewards where uid=u;
 return jsonb_build_object('credits',p.credits,'wins',p.wins,'avatar',p.avatar,'claims',d.claims,'claims_remaining',3-d.claims,'spun',d.spun,'prize',d.prize,'awarded',d.awarded,'day',d.day,'resets_at',((current_day+1)::timestamp at time zone 'UTC'), 'store_items',coalesce((select jsonb_agg(to_jsonb(c)-'rotation' order by c.price,c.item_id) from nl_private.cosmetic_catalog() c where c.rotation=rotation_idx),'[]'::jsonb),'owned_items',coalesce((select jsonb_agg(to_jsonb(c)-'rotation' order by c.slot,c.title) from nl_private.cosmetic_inventory i join nl_private.cosmetic_catalog() c on c.item_id=i.item_id where i.uid=u),'[]'::jsonb));
end $function$
;