-- Run against a test database with an active admin and two store categories. All fixture rows roll back.
begin;
select set_config('request.jwt.claim.sub',(select id::text from public.profiles where role='admin' and is_active limit 1),true);
set local role authenticated;
do $test$
declare
  id1 uuid := gen_random_uuid();
  id2 uuid := gen_random_uuid();
  code text := '0'||replace(id2::text,'-','');
  cats uuid[] := array(select id from public.retail_categories where is_active order by id limit 2);
  vals jsonb := '{"cost_price":100,"retail_price":200,"retail":true,"trade":false,"resale":false}'::jsonb;
  revision integer;
begin
  if not public.is_admin() or cardinality(cats)<>2 then raise exception 'contexto de prueba'; end if;
  insert into public.product_drafts(id,name,sku,slug) values(id1,'Prueba transaccional de identificación',id1::text,'verificacion-'||id1);
  revision := public.admin_save_product_draft(id1,1,vals || jsonb_build_object('category_ids',cats),false);
  if revision<>2 or (select count(*) from public.product_draft_categories where draft_id=id1)<>2 then raise exception 'guardar categorías'; end if;
  if exists(select from public.products where id=id1) then raise exception 'publicación prematura'; end if;
  perform public.admin_save_product_draft(id1,2,vals,true);
  if not exists(select from public.products where id=id1 and barcode is null) or exists(select from public.product_drafts where id=id1)
    or (select count(*) from public.retail_product_categories where product_id=id1)<>2 then raise exception 'publicación categorías'; end if;
  insert into public.product_drafts(id,name,sku,slug,barcode) values(id2,'Otro borrador',id2::text,'verificacion-'||id2,code);
  begin
    perform public.admin_complete_catalog_identification(id1,code,array[cats[2]],cats);
    raise exception 'aceptó código de otro borrador';
  exception when unique_violation then null; end;
  if (select count(*) from public.retail_product_categories where product_id=id1)<>2 then raise exception 'guardado parcial'; end if;
  perform public.admin_complete_catalog_identification(id1,null,array[cats[2]],cats);
  if (select retail_category_id from public.product_admin_details where product_id=id1) is distinct from cats[2] then raise exception 'categoría principal'; end if;
  begin
    perform public.admin_complete_catalog_identification(id1,null,'{}',cats);
    raise exception 'aceptó categorías obsoletas';
  exception when raise_exception then if sqlerrm not like 'Las categorías cambiaron%' then raise; end if; end;
  perform public.admin_complete_catalog_identification(id1,code||'0',null,null);
  perform public.admin_complete_catalog_identification(id1,code||'0',null,null);
  if not exists(select from public.products where id=id1 and barcode=code||'0' and stock_quantity=0 and cost_price=100)
    or not exists(select from public.product_admin_details where product_id=id1 and publish_to_retail and retail_price=200) then raise exception 'datos del producto original'; end if;
  begin
    perform public.admin_complete_catalog_identification(id1,code||'1',null,null);
    raise exception 'sobrescribió código';
  exception when raise_exception then if sqlerrm not like 'Otra persona ya cargó%' then raise; end if; end;
  if has_function_privilege('anon','public.admin_complete_catalog_identification(uuid,text,uuid[],uuid[])','execute')
    or has_table_privilege('anon','public.product_draft_categories','select') then raise exception 'permiso anónimo'; end if;
end;
$test$;
reset role;
select 'pruebas correctas' as resultado;
rollback;
