-- Public API envelopes call narrowly granted entry points outside the API schema.
create schema storefront;
revoke all on schema storefront from public, anon, authenticated;
grant usage on schema storefront to anon, authenticated;
create table storefront.shops (
  owner_id uuid primary key references public.profiles(id),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,36}[a-z0-9]$'),
  name text not null check (length(name) between 2 and 60),
  phone text not null check (phone ~ '^[1-9][0-9]{8,14}$'),
  photo text check(length(photo) <= 100000 and photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$'),
  live boolean not null default false
);
create table storefront.listings (
  owner_id uuid references public.profiles(id),
  product_id uuid references public.products(id) on delete cascade,
  price bigint not null check(price between 1 and 999999999),
  primary key (owner_id,product_id)
);
create index on storefront.listings(product_id);
create table storefront.requests (
  request_id uuid primary key,
  ref text not null unique default ('T-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))),
  owner_id uuid not null references storefront.shops(owner_id),
  created_at timestamptz not null default now(),
  customer text not null,
  contact text not null,
  cart jsonb not null,
  lines jsonb not null,
  total bigint not null,
  declined boolean not null default false,
  sale_id uuid unique references public.sales(id)
);
create index on storefront.requests(owner_id,created_at desc);
create table storefront.lessons (
  owner_id uuid references public.profiles(id) on delete cascade,
  lesson text check(length(lesson) between 1 and 64),
  finished boolean not null default false,
  visited timestamptz not null default now(),
  primary key (owner_id,lesson)
);
create table storefront.discovery (
  product_id uuid primary key references public.products(id) on delete cascade,
  published timestamptz,
  gift boolean not null default false
);
-- Existing products predate publication tracking. Preserve their original order.
insert into storefront.discovery(product_id,published)
 select p.id,p.created_at from public.products p join public.product_admin_details d on d.product_id=p.id
 where p.internal_status='active' and d.publish_to_resellers;
create function storefront.first_publication() returns trigger language plpgsql security definer set search_path='' as $$
declare k uuid;
begin
  if tg_table_name='products' then k:=new.id; else k:=new.product_id; end if;
  if exists(select from public.products p join public.product_admin_details d on d.product_id=p.id
     where p.id=k and p.internal_status='active' and d.publish_to_resellers) then
    insert into storefront.discovery as a(product_id,published) values(k,now())
      on conflict(product_id) do update set published=now() where a.published is null;
  end if;
  return new;
end $$;
create trigger first_visible after insert or update of internal_status on public.products
for each row execute function storefront.first_publication();
create trigger first_resale after insert or update of publish_to_resellers on public.product_admin_details
for each row execute function storefront.first_publication();

alter table storefront.shops enable row level security;
alter table storefront.listings enable row level security;
alter table storefront.requests enable row level security;
alter table storefront.lessons enable row level security;
alter table storefront.discovery enable row level security;
revoke all on all tables in schema storefront from public, anon, authenticated;

-- Availability is shared by preview, public catalogue and both checkout checks.
create view storefront.offers with (security_invoker=true) as
 select l.owner_id,l.product_id,l.price,p.name,p.main_image_url,p.model,p.cost_price,d.sku,
   coalesce(d.track_inventory,true) tracked, p.wholesale_price base,
   case when d.track_inventory=false then 99 else least(99,coalesce(p.available_stock_quantity,p.stock_quantity-coalesce(p.reserved_stock_quantity,0),0)) end available
 from storefront.listings l join public.products p on p.id=l.product_id
 join public.product_admin_details d on d.product_id=p.id
 where p.internal_status='active' and d.publish_to_resellers and p.wholesale_price>0
 and l.price>=p.wholesale_price;
revoke all on storefront.offers from public, anon, authenticated;

create function storefront.catalog(k text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('name',s.name,'phone',s.phone,'photo',s.photo,'slug',s.slug,
   'products',coalesce((select jsonb_agg(jsonb_build_object('id',o.product_id,'name',o.name,
     'photo',o.main_image_url,'price',o.price,'available',o.available) order by o.name,o.product_id)
      from storefront.offers o where o.owner_id=s.owner_id and o.available>0),'[]'::jsonb))
 from storefront.shops s join public.profiles u on u.id=s.owner_id
 where s.slug=k and s.live and u.is_active and u.role='reseller'
$$;

create function storefront.validate_cart(owner_key uuid, cart jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare item record; lines jsonb:='[]';
begin
  if jsonb_typeof(cart) is distinct from 'array' or length(cart::text)>10000 or jsonb_array_length(cart) not between 1 and 50
    or exists(select from jsonb_to_recordset(cart) i(id uuid) group by id having count(*)>1) then
    raise exception 'Revisá los productos del carrito.'; end if;
  for item in select o.*,i.qty,i.price offered from jsonb_to_recordset(cart) i(id uuid,qty int,price bigint)
    join storefront.offers o on o.product_id=i.id and o.owner_id=owner_key
    order by o.product_id for update of o
  loop
    if item.offered is distinct from item.price or item.qty is null or item.qty not between 1 and item.available then
      raise exception 'Cambió el precio o la disponibilidad. Revisá el carrito.'; end if;
    lines:=lines||jsonb_build_object('id',item.product_id,'name',item.name,'price',item.price,'qty',item.qty,'base',item.base);
  end loop;
  if jsonb_array_length(lines)<>jsonb_array_length(cart) then
    raise exception 'Un producto ya no está disponible. Revisá el carrito.'; end if;
  return lines;
end $$;

create function storefront.place(k text, token uuid, buyer text, phone_number text, cart jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare seller uuid; r storefront.requests; checked jsonb; amount bigint;
begin
  if token is null or length(coalesce(btrim(buyer),'')) not between 2 and 80 or buyer ~ '[[:cntrl:]]'
    or coalesce(phone_number,'') !~ '^[1-9][0-9]{8,14}$' then raise exception 'Revisá tu nombre y WhatsApp.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(token::text,42));
  select s.owner_id into seller from storefront.shops s join public.profiles u on u.id=s.owner_id
   where s.slug=k and s.live and u.is_active and u.role='reseller' for update of s for share of u;
  if seller is null then raise exception 'La tienda no está disponible.'; end if;
  select * into r from storefront.requests where request_id=token;
  if found then
    if r.owner_id<>seller or r.customer<>btrim(buyer) or r.contact<>phone_number or r.cart is distinct from cart then
      raise exception 'Solicitud ya utilizada. Revisá el pedido.'; end if;
  else
    if (select count(*) from storefront.requests x where x.owner_id=seller and x.created_at>now()-interval '10 minutes'
          and x.contact=phone_number)>=5 or (select count(*) from storefront.requests x where x.owner_id=seller
          and x.created_at>now()-interval '1 minute')>=40 then raise exception 'Esperá unos minutos antes de volver a pedir.'; end if;
    checked:=storefront.validate_cart(seller,cart);
    select sum(i.price*i.qty) into amount from jsonb_to_recordset(checked) i(price bigint,qty int);
    if amount>99999999999 then raise exception 'Dividí el pedido en dos.'; end if;
    insert into storefront.requests(request_id,owner_id,customer,contact,cart,lines,total)
    values(token,seller,btrim(buyer),phone_number,cart,checked,amount) returning * into r;
  end if;
  return jsonb_build_object('ref',r.ref,'total',r.total);
end $$;

-- Only the owner can promote a request. It stays inert until this transaction commits.
create function storefront.resolve_request(owner_key uuid, payload jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare r storefront.requests; checked jsonb; sale public.sales; item record; item_id uuid;
  location_id uuid; n int:=0; mode text:=payload->>'mode'; city text:=nullif(btrim(payload->>'city'),'');
begin
  perform from storefront.shops where owner_id=owner_key for update;
  select * into r from storefront.requests where owner_id=owner_key and ref=payload->>'ref' for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if r.sale_id is not null then return jsonb_build_object('sale',r.sale_id); end if;
  if payload->>'decision'='decline' then
    update storefront.requests set declined=true where request_id=r.request_id;
    return '{}'::jsonb;
  end if;
  if r.declined or payload->>'decision' is distinct from 'accept' or not exists(
    select from storefront.shops where owner_id=owner_key and live) then raise exception 'Revisá el pedido y el estado de tu tienda.'; end if;
  if mode is null or mode not in ('delivery','pickup') or (mode='delivery' and (city is null or length(city)>80))
    then raise exception 'Elegí el retiro o indicá la ciudad para la entrega.'; end if;
  checked:=storefront.validate_cart(owner_key,r.cart);
  if checked<>r.lines then raise exception 'Cambió el producto o su base. Coordiná un nuevo pedido.'; end if;
  insert into public.sales(reseller_id,sale_type,register_origin,customer_name_snapshot,customer_phone_snapshot,
    product_name_snapshot,status,created_by,fulfillment_type,payment_timing,operation_date,delivery_city,reseller_visible_notes,admin_notes)
  values(owner_key,'reseller','web',r.customer,r.contact,'Pedido de tienda','confirmed',owner_key,mode,'on_delivery',
    (now() at time zone 'America/Asuncion')::date,case when mode='delivery' then city end,'Tienda · '||r.ref,
    'Tienda · '||r.ref||case when mode='delivery' then ' · Coordinar envío y costo con el cliente' else ' · Retiro en local' end)
  returning * into sale;
  for item in
    select o.*,i.qty from jsonb_to_recordset(checked) i(id uuid,qty int)
    join storefront.offers o on o.owner_id=owner_key and o.product_id=i.id order by o.product_id
  loop
    n:=n+1;
    insert into public.sale_items(sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,
      quantity,unit_sale_price,unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order,source_type)
    values(sale.id,item.product_id,item.name,item.model,item.sku,item.qty,item.price,coalesce(item.cost_price,0),item.price-item.base,
      item.price*item.qty,coalesce(item.cost_price,0)*item.qty,(item.price-item.base)*item.qty,n,'manual') returning id into item_id;
    if item.tracked then
      location_id:=coalesce(location_id,public.admin_default_inventory_location());
      insert into public.sale_stock_reservations(sale_id,sale_item_id,product_id,location_id,quantity,status)
      values(sale.id,item_id,item.product_id,location_id,item.qty,'active');
      perform public.recalculate_product_reserved_stock(item.product_id);
    end if;
  end loop;
  perform public.recalculate_sale_from_items(sale.id);
  update storefront.requests set sale_id=sale.id where request_id=r.request_id;
  return jsonb_build_object('sale',sale.id);
end $$;

create function storefront.workspace(action text, payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); person text; pid uuid; amount bigint;
  monday date:=date_trunc('week',now() at time zone 'America/Asuncion')::date;
begin
  if action in ('gift','set_gift') and me is not null and public.is_admin() then
    pid:=(payload->>'id')::uuid;
    if action='set_gift' then
      insert into storefront.discovery(product_id,gift) values(pid,(payload->>'gift')::boolean)
        on conflict(product_id) do update set gift=excluded.gift;
    end if;
    return jsonb_build_object('gift',coalesce((select gift from storefront.discovery where product_id=pid),false));
  end if;
  select full_name into person from public.profiles where id=me and is_active and role='reseller' for share;
  if not found then raise exception 'Necesitás una cuenta de reventa activa.'; end if;
  if action='profile' then
    if exists(select from storefront.shops where owner_id=me and slug is distinct from payload->>'slug')
      then raise exception 'El enlace de tu tienda es permanente.'; end if;
    begin
      insert into storefront.shops(owner_id,slug,name,phone,photo)
      values(me,payload->>'slug',btrim(payload->>'name'),payload->>'phone',nullif(payload->>'photo',''))
      on conflict(owner_id) do update set name=excluded.name,phone=excluded.phone,photo=excluded.photo,live=false;
    exception when unique_violation then raise exception 'Ese enlace ya existe. Elegí otro.';
      when check_violation or not_null_violation then raise exception 'Revisá nombre, foto, WhatsApp y enlace.'; end;
  elsif action='publish' then
    if (payload->>'live')::boolean and not exists(select from storefront.offers where owner_id=me and available>0)
      then raise exception 'Agregá un producto disponible antes de publicar.'; end if;
    update storefront.shops set live=(payload->>'live')::boolean where owner_id=me;
    if not found then raise exception 'Completá los datos de tu tienda.'; end if;
  elsif action='price' then
    pid:=(payload->>'id')::uuid;
    amount:=(payload->>'price')::bigint;
    if amount is null or amount not between 1 and 999999999 or not exists(
      select from public.get_reseller_catalog() p where p.id=pid and p.wholesale_price>0 and amount>=p.wholesale_price)
      then raise exception 'Revisá la disponibilidad y el precio base.'; end if;
    insert into storefront.listings(owner_id,product_id,price) values(me,pid,amount)
      on conflict(owner_id,product_id) do update set price=excluded.price;
  elsif action='remove' then
    delete from storefront.listings where owner_id=me and product_id=(payload->>'id')::uuid;
  elsif action='resolve' then
    return storefront.resolve_request(me,payload);
  elsif action='lesson' then
    insert into storefront.lessons as l(owner_id,lesson,finished) values(me,payload->>'lesson',coalesce((payload->>'finished')::boolean,false))
      on conflict(owner_id,lesson) do update set visited=now(),finished=l.finished or excluded.finished;
  elsif action='reference' then
    return jsonb_build_object('ref',(select r.ref from storefront.requests r where r.owner_id=me and r.sale_id=(payload->>'id')::uuid));
  elsif action='orders' then
    return coalesce((select jsonb_agg(jsonb_build_object('ref',r.ref,'customer',r.customer,'contact',r.contact,
        'lines',r.lines,'total',r.total,'created',r.created_at) order by r.created_at desc)
      from storefront.requests r where r.owner_id=me and not r.declined and r.sale_id is null),'[]');
  elsif action='week' then
    return jsonb_build_object('start',monday,'end',monday+6,'due',public.commission_payment_due(monday),
      'balances',public.commission_balances_v2(me),
      'confirmed',coalesce((select sum(s.reseller_commission) from public.sales s where s.reseller_id=me
        and s.sale_type='reseller' and s.status='delivered_paid' and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
        and (s.delivered_at at time zone 'America/Asuncion')::date between monday and monday+6),0),
      'lines',coalesce((select jsonb_agg(jsonb_build_object('sale',s.id,'date',(s.delivered_at at time zone 'America/Asuncion')::date,
          'name',i.product_name_snapshot,'qty',i.quantity,'per',i.unit_commission_snapshot,'total',i.line_commission_total,
          'photo',p.main_image_url) order by s.delivered_at desc,i.sort_order)
        from public.sales s join public.sale_items i on i.sale_id=s.id left join public.products p on p.id=i.product_id
        where s.reseller_id=me and s.sale_type='reseller' and s.status='delivered_paid'
        and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
        and (s.delivered_at at time zone 'America/Asuncion')::date between monday and monday+6),'[]'));
  elsif action='discover' then
    return (with counts as (
      select i.product_id, sum(i.quantity) filter(where s.delivered_at>=now()-interval '7 days') recent,
        sum(i.quantity) filter(where s.delivered_at<now()-interval '7 days') prior
      from public.sales s join public.sale_items i on i.sale_id=s.id
      where s.status='delivered_paid' and s.delivered_at between now()-interval '14 days' and now() group by 1
    ) select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('gift',d.gift,'published',d.published,
      'recent',coalesce(c.recent,0),'prior',coalesce(c.prior,0),'own',l.price)),'[]')
      from public.get_reseller_catalog() p left join storefront.discovery d on d.product_id=p.id
      left join counts c on c.product_id=p.id left join storefront.listings l on l.owner_id=me and l.product_id=p.id
      where p.wholesale_price>0);
  elsif action='item' then
    return jsonb_build_object('price',(select price from storefront.listings where owner_id=me and product_id=(payload->>'id')::uuid));
  elsif action not in ('read','summary') or action is null then raise exception 'Opción desconocida.';
  end if;
  if action in ('read','profile','publish','price','remove') then
    return jsonb_build_object('shop',(select to_jsonb(s)-'owner_id' from storefront.shops s where owner_id=me),
      'products',coalesce((select jsonb_agg(jsonb_build_object('id',l.product_id,'name',p.name,'photo',p.main_image_url,
        'price',l.price,'base',p.wholesale_price,'available',coalesce(o.available,0),'slug',p.slug) order by p.name)
        from storefront.listings l join public.products p on p.id=l.product_id
        left join storefront.offers o on o.product_id=l.product_id and o.owner_id=me where l.owner_id=me),'[]'));
  end if;
  return jsonb_build_object('name',person,'store',(select name from storefront.shops where owner_id=me),
    'requests',(select count(*) from storefront.requests where owner_id=me and sale_id is null and not declined),
    'lessons',coalesce((select jsonb_agg(jsonb_build_object('id',lesson,'done',finished) order by visited desc)
      from storefront.lessons where owner_id=me),'[]'));
end $$;

revoke execute on all functions in schema storefront from public, anon, authenticated;
grant execute on function storefront.workspace(text,jsonb) to authenticated;
grant execute on function storefront.catalog(text), storefront.place(text,uuid,text,text,jsonb) to anon, authenticated;
create function public.personal_store(k text) returns jsonb language sql stable security invoker set search_path=''
 as $$ select storefront.catalog(k) $$;
create function public.personal_order(k text,token uuid,buyer text,phone_number text,cart jsonb) returns jsonb language sql security invoker set search_path=''
 as $$ select storefront.place(k,token,buyer,phone_number,cart) $$;
create function public.seller_space(action text,payload jsonb default '{}') returns jsonb language sql security invoker set search_path=''
 as $$ select storefront.workspace(action,payload) $$;
revoke execute on function public.personal_store(text), public.personal_order(text,uuid,text,text,jsonb), public.seller_space(text,jsonb) from public, anon, authenticated;
grant execute on function public.personal_store(text), public.personal_order(text,uuid,text,text,jsonb) to anon,authenticated;
grant execute on function public.seller_space(text,jsonb) to authenticated;
