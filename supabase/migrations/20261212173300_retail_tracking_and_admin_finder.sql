-- The browser retains a random key. WhatsApp only carries its SHA-256-derived
-- request UUID, which can be imported by the existing admin_save_web_request.
create schema if not exists retail_tracking;
revoke all on schema retail_tracking from public;
grant usage on schema retail_tracking to anon, authenticated;

create or replace function retail_tracking.lookup(p_key text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p_key ~ '^[0-9a-f]{64}$' then (
    select jsonb_build_object(
      'stage', case
        when s.returned_at is not null or s.status='returned' then 'returned'
        when s.cancelled_at is not null or s.status='cancelled' then 'cancelled'
        when s.status='delivered_paid' then 'delivered'
        when s.status='out_for_delivery' then 'out_for_delivery'
        when s.status='failed_delivery' then 'failed'
        when s.status='preparing' then 'preparing'
        when s.status='confirmed' then 'confirmed' else 'registered' end,
      'fulfillment',s.fulfillment_type,
      'number',s.sale_number)
    from public.sales s
    where s.web_request_id = left(encode(sha256(convert_to(p_key,'UTF8')),'hex'),32)::uuid
    and s.register_origin='web'
  ) end
$$;
revoke all on function retail_tracking.lookup(text) from public, anon, authenticated;
grant execute on function retail_tracking.lookup(text) to anon, authenticated;

create or replace function public.retail_order_progress(p_key text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select retail_tracking.lookup(p_key)
$$;
revoke all on function public.retail_order_progress(text) from public,anon,authenticated;
grant execute on function public.retail_order_progress(text) to anon,authenticated;

-- Keep existing people, order and payment lookups. Only admin sessions may
-- request these extra groups. Queries on commercial tables keep caller RLS.
create or replace function public.admin_catalog_search(p_term text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  term text := left(btrim(coalesce(p_term,'')),80);
  needle text := regexp_replace(translate(lower(term),'áéíóúüñ','aeiouun'),'[^a-z0-9]','','g');
  result jsonb;
begin
  if not coalesce(public.is_admin(),false) then
    raise exception 'Solo administración.' using errcode='42501';
  end if;
  if length(term)<2 or needle='' then return '[]'::jsonb; end if;
  with hits as (
    select 'producto' as result_type, p.id as result_id, p.name as title,
      concat_ws(' · ',nullif(d.sku,''),v.name,case when d.track_inventory is not false then greatest(0,p.available_stock_quantity)::text || ' disp.' end) as subtitle,
      '/admin/productos?ficha='||p.id as path, p.main_image_url as photo,
      case when needle in (regexp_replace(lower(d.sku),'[^a-z0-9]','','g'),lower(p.barcode)) then 0
           when lower(p.name) like lower(term)||'%' then 1 else 2 end as priority
    from public.products p left join public.product_admin_details d on d.product_id=p.id
    left join public.suppliers v on v.id=d.supplier_id
    where strpos(regexp_replace(translate(lower(concat_ws(' ',p.name,p.barcode,p.brand,p.model,d.sku,v.name)),'áéíóúüñ','aeiouun'),'[^a-z0-9]','','g'),needle)>0
    union all
    select 'proveedor',v.id,v.name,'Ver inventario','/admin/inventario?proveedor='||v.id,null,1
    from public.suppliers v
    where strpos(regexp_replace(translate(lower(v.name),'áéíóúüñ','aeiouun'),'[^a-z0-9]','','g'),needle)>0
    union all
    select 'compra',b.id,'COM-'||upper(left(b.id::text,8))||' · '||coalesce(v.name,'Sin proveedor'),
      to_char(b.purchase_date,'DD/MM/YYYY')||' · '||case b.status when 'confirmed' then 'Recibida' when 'draft' then 'Borrador' else 'Cancelada' end,
      '/admin/compras?compra='||b.id,null,3
    from public.purchases b left join public.suppliers v on v.id=b.supplier_id
    where strpos(regexp_replace(translate(lower(concat_ws(' ','com'||left(b.id::text,8),v.name,to_char(b.purchase_date,'DD/MM/YYYY'))),'áéíóúüñ','aeiouun'),'[^a-z0-9]','','g'),needle)>0
    or exists (select 1 from public.purchase_items i where i.purchase_id=b.id
      and strpos(regexp_replace(translate(lower(i.product_name_snapshot),'áéíóúüñ','aeiouun'),'[^a-z0-9]','','g'),needle)>0)
  ), ranked as (
    select h.*,row_number() over(partition by result_type order by priority,title,result_id) as rn from hits h
  )
  select coalesce(jsonb_agg(to_jsonb(r)-'rn'-'priority' order by priority,title),'[]'::jsonb)
    into result from ranked r where rn<=12;
  return result || coalesce(public.admin_business_search(term),'[]'::jsonb);
end
$$;
revoke all on function public.admin_catalog_search(text) from public,anon,authenticated;
grant execute on function public.admin_catalog_search(text) to authenticated;
