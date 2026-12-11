-- Categories stay private with the draft until the existing publication transaction finishes.
create table public.product_draft_categories (
  draft_id uuid not null references public.product_drafts(id) on delete cascade,
  category_id uuid not null references public.retail_categories(id) on delete cascade,
  position integer not null check (position >= 0),
  primary key (draft_id, category_id)
);
create index product_draft_categories_category_idx on public.product_draft_categories(category_id);
alter table public.product_draft_categories enable row level security;
revoke all on public.product_draft_categories from public, anon, authenticated;
grant select, insert, delete on public.product_draft_categories to authenticated;
create policy product_draft_categories_admin on public.product_draft_categories for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Serialize competing assignments, including a draft being published with its own code.
create function public.check_intake_barcode() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  normalized text;
begin
  if tg_op = 'UPDATE' and new.barcode is not distinct from old.barcode then return new; end if;
  new.barcode := nullif(btrim(new.barcode), '');
  if new.barcode is null then return new; end if;
  if length(new.barcode) > 80 or new.barcode ~ '[[:cntrl:]]' then
    raise exception 'Revisá el código escaneado.';
  end if;
  normalized := lower(new.barcode);
  perform pg_advisory_xact_lock(hashtextextended(normalized, 0));
  if exists (select from public.products p where p.id <> new.id and lower(p.barcode) = normalized)
    or exists (select from public.product_admin_details a where a.product_id <> new.id and lower(a.sku) = normalized)
    or exists (select from public.product_drafts d where d.id <> new.id
      and (lower(d.barcode) = normalized or lower(d.sku) = normalized)) then
    raise exception 'Ese código ya identifica otro producto.' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function public.check_intake_barcode() from public, anon, authenticated;
create trigger check_intake_barcode before insert or update of barcode on public.products
  for each row execute function public.check_intake_barcode();
create trigger check_intake_barcode before insert or update of barcode on public.product_drafts
  for each row execute function public.check_intake_barcode();

create function public.admin_complete_catalog_identification(
  p_id uuid, p_barcode text, p_category_ids uuid[], p_expected_categories uuid[]
) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  current_code text;
  scanned text := nullif(btrim(p_barcode), '');
  current_categories uuid[];
begin
  if not public.is_admin() then raise exception 'Se requiere una cuenta de administración.'; end if;
  select nullif(btrim(p.barcode),'') into current_code from public.products p where p.id=p_id for update;
  if not found then raise exception 'El producto ya no existe. Actualizá la lista.'; end if;
  if current_code is not null and current_code is distinct from scanned then
    raise exception 'Otra persona ya cargó el código. Actualizá la lista.';
  end if;
  if p_category_ids is not null then
    select coalesce(nullif(array(select c.category_id from public.retail_product_categories c
                                where c.product_id=p_id), '{}'), array_remove(array[a.retail_category_id], null))
      into current_categories from public.product_admin_details a where a.product_id=p_id for update;
    if not found then raise exception 'Falta la ficha de administración del producto.'; end if;
    if not (current_categories @> p_category_ids and current_categories <@ p_category_ids) then
      if p_expected_categories is null or not (current_categories @> p_expected_categories and current_categories <@ p_expected_categories) then
        raise exception 'Las categorías cambiaron. Actualizá la lista.';
      end if;
      perform public.admin_set_retail_product_categories(p_id, p_category_ids);
    end if;
  end if;
  if current_code is null and scanned is not null then
    update public.products set barcode=scanned where id=p_id;
  end if;
end;
$$;
revoke all on function public.admin_complete_catalog_identification(uuid,text,uuid[],uuid[]) from public, anon;
grant execute on function public.admin_complete_catalog_identification(uuid,text,uuid[],uuid[]) to authenticated;

CREATE OR REPLACE FUNCTION public.admin_save_product_draft(p_id uuid, p_revision integer, p_values jsonb, p_publish boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  if p_values ? 'category_ids' then
    delete from public.product_draft_categories where draft_id = d.id;
    insert into public.product_draft_categories (draft_id, category_id, position)
    select d.id, item.id::uuid, min(item.ord)::integer - 1
      from jsonb_array_elements_text(p_values->'category_ids') with ordinality as item(id, ord)
      group by item.id::uuid;
  end if;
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
  if exists (select from public.product_draft_categories where draft_id=d.id) then
    perform public.admin_set_retail_product_categories(d.id, array(
      select category_id from public.product_draft_categories where draft_id=d.id order by position, category_id
    ));
  end if;
  delete from public.product_drafts where id=d.id;
  return 0;
end;
$function$;
