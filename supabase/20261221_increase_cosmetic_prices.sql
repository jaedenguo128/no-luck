CREATE OR REPLACE FUNCTION nl_private.cosmetic_catalog()
 RETURNS TABLE(item_id text, slot text, title text, price integer, rarity text, tone text, rotation integer)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 values ('santa-cap','hat','Santa Cap',1000,'Festive','#b8323c',0),
 ('knit-evergreen','shirt','Evergreen Knit',2250,'Festive','#326d4d',0),
 ('snow-kicks','shoes','Snow Kicks',1500,'Rare','#a9d7e2',0),
 ('midnight-fedora','hat','Midnight Fedora',3250,'Epic','#36343e',0),
 ('gold-foil','shirt','Gold Foil Jacket',6000,'Legendary','#c59a42',0),
 ('frost-beanie','hat','Frost Beanie',1200,'Festive','#507da2',1),
 ('candy-knit','shirt','Candy Cane Knit',2125,'Festive','#b3354c',1),
 ('ruby-boots','shoes','Ruby Boots',3000,'Epic','#a52d3e',1),
 ('starlight-crown','hat','Starlight Crown',7500,'Legendary','#e2ba54',1),
 ('night-runner','shoes','Night Runners',1750,'Rare','#697083',1),
 ('antler-cap','hat','Reindeer Cap',1750,'Festive','#a76a3d',2),
 ('ginger-knit','shirt','Gingerbread Knit',2500,'Festive','#b87842',2),
 ('ice-boots','shoes','Glacier Boots',3750,'Epic','#65bfcf',2),
 ('neon-cap','hat','Neon Cap',1400,'Rare','#8a54c4',2),
 ('midnight-suit','shirt','Midnight Suit',4500,'Epic','#393b56',2)
$function$;
revoke all on function nl_private.cosmetic_catalog() from public, anon, authenticated;
