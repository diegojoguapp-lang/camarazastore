-- Test database only. Use a synthetic active admin and an active location.
begin;
select set_config('request.jwt.claim.sub',
  (select id::text from public.profiles where role='admin' and is_active limit 1),true);
set local role authenticated;

do $test$
declare
  item uuid := gen_random_uuid();
  draft uuid := gen_random_uuid();
  round_id uuid := gen_random_uuid();
  request_id uuid := gen_random_uuid();
  result jsonb;
begin
  if public.is_admin() is not true then raise exception 'Missing test admin'; end if;
  insert into public.products (id, name, slug, stock_quantity, cost_price, wholesale_price, suggested_price)
    values (item, 'Producto de prueba', 'count-' || item, 5, 10, 20, 30);
  insert into public.product_drafts (id, name, sku, slug, opening_stock)
    values (draft, 'Borrador de prueba', draft::text, 'count-' || draft, 4);

  result := public.admin_record_stock_count(request_id,round_id,item,false,5,8,null);
  if result is distinct from public.admin_record_stock_count(request_id,round_id,item,false,5,8,null)
     or not exists (select from public.inventory_movements where product_id=item and source_id=request_id and quantity_delta=3)
    then raise exception 'Invalid adjustment or retry'; end if;
  perform public.admin_record_stock_count(gen_random_uuid(),round_id,item,false,8,8,null);
  begin
    perform public.admin_record_stock_count(gen_random_uuid(),round_id,item,false,5,7,null);
    raise exception 'Accepted stale stock';
  exception when sqlstate 'PT409' then null; end;
  perform public.admin_record_stock_count(gen_random_uuid(),round_id,item,false,8,0,null);
  if (select stock_quantity from public.products where id=item) is distinct from 0
    or (select count(*) from public.inventory_movements where product_id=item and source_type='inventory_count')<>2
    or (select count(*) from public.inventory_counts where item_id=item)<>3
    then raise exception 'Incorrect physical total or history'; end if;

  perform public.admin_record_stock_count(gen_random_uuid(),round_id,draft,true,4,0,1);
  begin
    perform public.admin_record_stock_count(gen_random_uuid(),round_id,draft,true,0,1,1);
    raise exception 'Accepted stale draft revision';
  exception when sqlstate 'PT409' then null; end;
  if not exists (select from public.product_drafts where id=draft and revision=2 and opening_stock=0)
     or exists (select from public.products where id=draft)
    then raise exception 'Unexpected draft changes'; end if;
end;
$test$;
rollback;
