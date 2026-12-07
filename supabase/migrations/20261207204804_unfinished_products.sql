-- Private intake queue. Catalog and checkout continue to read only finished products.
create table public.product_drafts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  sku text not null check (sku = btrim(sku) and sku <> ''),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  brand text, model text, description text, image_url text,
  supplier_id uuid references public.suppliers(id),
  opening_stock integer not null default 0 check (opening_stock >= 0),
  cost_price numeric(14,0) check (cost_price >= 0),
  retail_price numeric(14,0) check (retail_price >= 0),
  trade_price numeric(14,0) check (trade_price >= 0),
  reseller_base numeric(14,0) check (reseller_base >= 0),
  suggested_price numeric(14,0) check (suggested_price >= 0),
  barcode text check (barcode = btrim(barcode) and length(barcode) between 1 and 80 and barcode !~ '[[:cntrl:]]'),
  retail boolean not null default false,
  trade boolean not null default false,
  resale boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now()
);
create unique index product_drafts_sku_key on public.product_drafts (lower(sku));
create unique index product_drafts_barcode_key on public.product_drafts (lower(barcode)) where barcode is not null;
alter table public.product_drafts enable row level security;
revoke all on public.product_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.product_drafts to authenticated;
create policy product_draft_admin on public.product_drafts for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create function public.admin_save_product_draft(
  p_id uuid, p_revision integer, p_values jsonb, p_publish boolean
) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  d public.product_drafts%rowtype;
begin
  if not public.is_admin() then raise exception 'Se requiere una cuenta de administración.'; end if;
  select * into d from public.product_drafts where id = p_id for update;
  if not found then
    if p_publish and exists (select from public.products where id = p_id) then return 0; end if;
    raise exception 'La ficha ya no está pendiente. Actualizá la lista.';
  end if;
  if d.revision is distinct from p_revision then
    raise exception 'Otra persona modificó esta ficha. Actualizá la lista antes de guardar.';
  end if;
  update public.product_drafts set
    cost_price = (p_values->>'cost_price')::numeric,
    retail_price = (p_values->>'retail_price')::numeric,
    trade_price = (p_values->>'trade_price')::numeric,
    reseller_base = (p_values->>'reseller_base')::numeric,
    suggested_price = (p_values->>'suggested_price')::numeric,
    barcode = nullif(btrim(p_values->>'barcode'), ''),
    retail = (p_values->>'retail')::boolean,
    trade = (p_values->>'trade')::boolean,
    resale = (p_values->>'resale')::boolean,
    revision = revision + 1
  where id = p_id returning * into d;
  if d.barcode is not null and exists (
    select from public.products p join public.product_admin_details a on a.product_id=p.id
    where lower(p.barcode)=lower(d.barcode) or lower(a.sku)=lower(d.barcode)
  ) then raise exception 'Ese código de barras ya identifica otro producto.'; end if;
  if not p_publish then return d.revision; end if;
  if not (d.retail or d.trade or d.resale) then raise exception 'Elegí al menos un canal.'; end if;
  if d.cost_price is null or d.cost_price <= 0 then raise exception 'Ingresá el costo de compra.'; end if;
  if d.retail and coalesce(d.retail_price,0) <= 0 then raise exception 'Falta el precio minorista.'; end if;
  if d.trade and coalesce(d.trade_price,0) <= 0 then raise exception 'Falta el precio mayorista.'; end if;
  if d.resale and (coalesce(d.reseller_base,0) <= 0 or coalesce(d.suggested_price, d.retail_price, 0) < d.reseller_base) then
    raise exception 'Revisá la base de reventa y el precio sugerido.';
  end if;
  if exists (select from public.products p join public.product_admin_details a on a.product_id=p.id
    where p.slug=d.slug or lower(a.sku)=lower(d.sku) or lower(p.barcode)=lower(d.sku))
  then raise exception 'Ya existe un producto con este código o enlace.'; end if;

  insert into public.products (id, name, slug, brand, model, long_description, main_image_url,
    stock_quantity, cost_price, wholesale_price, suggested_price, trade_price, draft_trade_price, barcode)
  values (d.id, d.name, d.slug, d.brand, d.model, d.description, d.image_url,
    0, d.cost_price, coalesce(d.reseller_base,0), coalesce(d.suggested_price,d.retail_price,0),
    case when d.trade then d.trade_price end, case when not d.trade then nullif(d.trade_price,0) end, d.barcode);
  -- The standard product trigger creates the admin detail row.
  update public.product_admin_details set sku=d.sku, supplier_id=d.supplier_id, retail_price=d.retail_price,
    publish_to_retail=d.retail, publish_to_resellers=d.resale where product_id=d.id;
  if d.opening_stock > 0 then
    perform public.admin_create_inventory_movement(d.id,'opening_balance',d.opening_stock,
      'Stock inicial al completar la ficha',null,null,d.cost_price,'product_draft',d.id);
  end if;
  delete from public.product_drafts where id=d.id;
  return 0;
end;
$$;
revoke all on function public.admin_save_product_draft(uuid, integer, jsonb, boolean) from public, anon;
grant execute on function public.admin_save_product_draft(uuid, integer, jsonb, boolean) to authenticated;
