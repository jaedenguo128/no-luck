begin;
do $test$
declare u uuid; old_credits int; x jsonb; y jsonb; item record; old_avatar jsonb;
begin
 select p.id,p.credits,p.avatar into u,old_credits,old_avatar from nl_private.players p where p.credits>=2000 limit 1;
 if u is null then raise exception 'No suitable test account';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 x:=nl_private.shop_dispatch('status','{}');
 if jsonb_array_length(x->'store_items')<>5 then raise exception 'Daily count';end if;
 select c.* into item from nl_private.cosmetic_catalog() c where c.rotation=(( ((now() at time zone 'UTC')::date-date '2026-12-21')%3+3)%3) and not exists(select 1 from nl_private.cosmetic_inventory i where i.uid=u and i.item_id=c.item_id) order by price limit 1;
 if not found then raise exception 'No unowned cosmetic';end if;
 y:=nl_private.shop_dispatch('buy',jsonb_build_object('item',item.item_id));
 if (y->>'credits')::int<>(x->>'credits')::int-item.price then raise exception 'Wrong debit';end if;
 x:=nl_private.shop_dispatch('buy',jsonb_build_object('item',item.item_id));
 if x->>'credits'<>y->>'credits' then raise exception 'Duplicate debit';end if;
 y:=nl_private.shop_dispatch('equip',jsonb_build_object('item',item.item_id,'slot',item.slot));
 if y->'avatar'->>item.slot<>item.item_id then raise exception 'Equip failed';end if;
 x:=nl_private.shop_dispatch('avatar',jsonb_build_object('avatar',jsonb_build_object('skin','warm','hair','dark','style','short','outfit','charcoal','face','neutral')));
 if x->'avatar'->>item.slot<>item.item_id then raise exception 'Base customization removed cosmetic';end if;
 y:=nl_private.shop_dispatch('equip',jsonb_build_object('item','','slot',item.slot));
 if y->'avatar'->>item.slot<>'' then raise exception 'Unequip failed';end if;
 begin perform nl_private.shop_dispatch('equip','{"item":"not-owned","slot":"hat"}');raise exception 'unexpected success';exception when others then if sqlerrm='unexpected success' then raise;end if;end;
end $test$;
rollback;
select 'purchase, duplicate protection, equip, base avatar preservation, unequip and ownership test passed (rolled back)' as result;