create table if not exists nl_private.cosmetic_inventory (
 uid uuid not null references nl_private.players(id) on delete cascade,
 item_id text not null,
 purchased_at timestamptz not null default now(),
 primary key(uid,item_id)
);
alter table nl_private.cosmetic_inventory enable row level security;
revoke all on nl_private.cosmetic_inventory from public, anon, authenticated;
create or replace function nl_private.cosmetic_catalog()
returns table(item_id text,slot text,title text,price int,rarity text,tone text,rotation int)
language sql immutable set search_path to '' as $$
 values ('santa-cap','hat','Santa Cap',200,'Festive','#b8323c',0),
 ('knit-evergreen','shirt','Evergreen Knit',450,'Festive','#326d4d',0),
 ('snow-kicks','shoes','Snow Kicks',300,'Rare','#a9d7e2',0),
 ('midnight-fedora','hat','Midnight Fedora',650,'Epic','#36343e',0),
 ('gold-foil','shirt','Gold Foil Jacket',1200,'Legendary','#c59a42',0),
 ('frost-beanie','hat','Frost Beanie',240,'Festive','#507da2',1),
 ('candy-knit','shirt','Candy Cane Knit',425,'Festive','#b3354c',1),
 ('ruby-boots','shoes','Ruby Boots',600,'Epic','#a52d3e',1),
 ('starlight-crown','hat','Starlight Crown',1500,'Legendary','#e2ba54',1),
 ('night-runner','shoes','Night Runners',350,'Rare','#697083',1),
 ('antler-cap','hat','Reindeer Cap',350,'Festive','#a76a3d',2),
 ('ginger-knit','shirt','Gingerbread Knit',500,'Festive','#b87842',2),
 ('ice-boots','shoes','Glacier Boots',750,'Epic','#65bfcf',2),
 ('neon-cap','hat','Neon Cap',280,'Rare','#8a54c4',2),
 ('midnight-suit','shirt','Midnight Suit',900,'Epic','#393b56',2)
$$;
revoke all on function nl_private.cosmetic_catalog() from public, anon, authenticated;