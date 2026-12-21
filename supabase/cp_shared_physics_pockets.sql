CREATE OR REPLACE FUNCTION nl_private.cp_shared_push(old_coins jsonb, drop_x double precision, new_id integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare xs double precision[]:='{}';ys double precision[]:='{}';zs integer[]:='{}';ids int[]:='{}';
 ox double precision[];oy double precision[];support int[];heads int[];links int[];
 c jsonb;n int;i int;j int;k int;tick int;pass int;cx int;cy int;gx int;gy int;bucket int;
 dx double precision;dy double precision;d2 double precision;d double precision;correction double precision;plate double precision;best double precision;lift int;low int;
 frame jsonb;frames jsonb:='[]';out_ids jsonb:='[]';lost_ids jsonb:='[]';end_coins jsonb:='[]';
begin
 for c in select value from jsonb_array_elements(old_coins) loop
  ids:=array_append(ids,(c->>0)::int);xs:=array_append(xs,(c->>1)::double precision);ys:=array_append(ys,(c->>2)::double precision);zs:=array_append(zs,greatest(0,least(3,coalesce((c->>3)::int,0))));
 end loop;
 ids:=array_append(ids,new_id);xs:=array_append(xs,greatest(.29,least(6.71,drop_x)));ys:=array_append(ys,.48);zs:=array_append(zs,0);n:=cardinality(ids);
 if n>240 then raise exception 'The cabinet is jammed; contact the beta developer';end if;
 for tick in 1..14 loop
  plate:=.10+2.35*tick/14.0;ox:=xs;oy:=ys;support:=array_fill(0,array[n]);
  -- Determine real supports beneath the layers before driving the plate.
  for k in 1..3 loop
   for i in 1..n loop
    if zs[i]<>k or ys[i]>=6.89 then continue;end if;
    best:=.43*.43;
    for j in 1..n loop
     if zs[j]<>k-1 or ys[j]>=7.23 then continue;end if;
     dx:=xs[i]-xs[j];dy:=ys[i]-ys[j];if abs(dx)>.43 or abs(dy)>.43 then continue;end if;d2:=dx*dx+dy*dy;
     if d2<best then best:=d2;support[i]:=j;end if;
    end loop;
    if support[i]=0 then zs[i]:=zs[i]-1;end if;
   end loop;
  end loop;
  -- Tiny motor vibration on the sloped bed and slip of coins on other coins.
  for i in 1..n loop
   if ys[i]<7.23 then ys[i]:=ys[i]+case when zs[i]>0 then .018 else .006 end;end if;
  end loop;
  for pass in 1..4 loop
   for i in 1..n loop
    if ys[i]<7.23 then ys[i]:=greatest(ys[i],plate+.29);end if;
   end loop;
   -- Rebuild broad phase for every collision pass; only adjacent cells interact.
   heads:=array_fill(0,array[100]);links:=array_fill(0,array[n]);
   for i in 1..n loop
    if ys[i]>=7.23 then continue;end if;
    cx:=greatest(0,least(9,floor(xs[i]/.76)::int));cy:=greatest(0,least(9,floor(ys[i]/.76)::int));
    bucket:=1+cx+10*cy;links[i]:=heads[bucket];heads[bucket]:=i;
   end loop;
   for i in 1..n loop
    if ys[i]>=7.23 then continue;end if;
    cx:=greatest(0,least(9,floor(xs[i]/.76)::int));cy:=greatest(0,least(9,floor(ys[i]/.76)::int));
    for gy in greatest(0,cy-1)..least(9,cy+1) loop
     for gx in greatest(0,cx-1)..least(9,cx+1) loop
      j:=heads[1+gx+10*gy];
      while j<>0 loop
       if j>i and ys[j]<7.23 and zs[i]=zs[j] then
        dx:=xs[j]-xs[i];dy:=ys[j]-ys[i];
        if abs(dx)<.58 and abs(dy)<.58 then
         d2:=dx*dx+dy*dy;
         if d2<.3364 then
          if pass=1 and d2<.105 and zs[i]<3 and abs(dy)>.12 and mod(ids[i]+ids[j]+tick,19)=0 and greatest(ys[i],ys[j])<6.85 then
           lift:=case when ys[i]<ys[j] then i else j end;low:=case when lift=i then j else i end;
           zs[lift]:=zs[lift]+1;xs[lift]:=xs[low]+(xs[lift]-xs[low])*.56;ys[lift]:=ys[low]+(ys[lift]-ys[low])*.56;support[lift]:=low;
          else
           if d2<.000001 then dx:=.004;dy:=.008;d2:=dx*dx+dy*dy;end if;
           d:=sqrt(d2);correction:=(.58-d)/d;
           xs[i]:=xs[i]-dx*correction*.5;xs[j]:=xs[j]+dx*correction*.5;
           if dy>0 then ys[i]:=ys[i]-dy*correction*.22;ys[j]:=ys[j]+dy*correction*.78;
           else ys[i]:=ys[i]-dy*correction*.78;ys[j]:=ys[j]+dy*correction*.22;end if;
          end if;
         end if;
        end if;
       end if;
       j:=links[j];
      end loop;
     end loop;
    end loop;
   end loop;
   if pass=1 then
    for k in 1..3 loop
     for i in 1..n loop
      j:=support[i];if zs[i]<>k or j=0 or ys[i]>=7.23 then continue;end if;
      xs[i]:=xs[i]+greatest(-.10,least(.10,(xs[j]-ox[j])*.72));
      ys[i]:=ys[i]+greatest(-.09,least(.16,(ys[j]-oy[j])*.72));
     end loop;
    end loop;
   end if;
   for i in 1..n loop
    xs[i]:=greatest(.29,least(6.71,xs[i]));
    -- The front lip resists ground-layer discs. Elevated coins can ride over.
    if ys[i]>=4.45 and ys[i]<=5.60 and (xs[i]<=.48 or xs[i]>=6.52) then
     lost_ids:=lost_ids||jsonb_build_array(jsonb_build_array(ids[i],xs[i],ys[i]));ys[i]:=8.5;
    elsif zs[i]=0 and ys[i]>=6.89 and ys[i]<8.5 then
     if ys[i]>=7.055 then zs[i]:=1;else ys[i]:=least(ys[i],6.90);end if;
    end if;
   end loop;
  end loop;
  -- Unsupported discs settle from the bottom up; no invisible extra coins.
  for k in 1..3 loop
   for i in 1..n loop
    if zs[i]<>k or ys[i]>=6.89 then continue;end if;
    best:=.44*.44;
    for j in 1..n loop
     if zs[j]<>k-1 or ys[j]>=7.23 then continue;end if;
     dx:=xs[i]-xs[j];dy:=ys[i]-ys[j];if abs(dx)>.44 or abs(dy)>.44 then continue;end if;d2:=dx*dx+dy*dy;
     if d2<best then best:=d2;end if;
    end loop;
    if best>=.44*.44 then zs[i]:=zs[i]-1;end if;
   end loop;
  end loop;
  if tick in (3,7,10,14) then
   frame:='[]';for i in 1..n loop
    if ys[i]<8.5 then frame:=frame||jsonb_build_array(jsonb_build_array(ids[i],round(xs[i]::numeric,3),round(ys[i]::numeric,3),zs[i]));end if;
   end loop;frames:=frames||jsonb_build_array(frame);
  end if;
 end loop;
 for i in 1..n loop
  if ys[i]>=8.5 then continue;elsif ys[i]>=7.23 then out_ids:=out_ids||to_jsonb(ids[i]);
  else end_coins:=end_coins||jsonb_build_array(jsonb_build_array(ids[i],round(xs[i]::numeric,3),round(ys[i]::numeric,3),zs[i]));end if;
 end loop;
 return jsonb_build_object('coins',end_coins,'frames',frames,'fall',out_ids,'lost',lost_ids);
end $function$;
revoke all on function nl_private.cp_shared_push(jsonb,double precision,integer) from public,anon,authenticated;
