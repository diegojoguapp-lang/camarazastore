-- Opt in only after independently verifying the authorized Staging project.
-- Creates two committed sales so separate web sessions can see them. Always
-- finish with staging-c02-reseller-web-cleanup.sql. Sale numbers may advance.
begin;
set local statement_timeout='30s';
do $$
declare
  product_key constant uuid := 'f02c0000-0000-4000-8000-000000000001';
  cash_key constant uuid := 'f02c0000-0000-4000-8000-000000000002';
  admin_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('C02-WEB-AB',0));
  select id into strict admin_id from public.profiles where role='admin' and is_active;
  if not exists(select 1 from public.products where name='Drone QA' and stock_quantity=10 and reserved_stock_quantity=0)
     or (select count(distinct full_name) from public.profiles where full_name in ('Revendedor QA A','Revendedor QA B') and role='reseller' and is_active)<>2
     or exists(select 1 from public.sales where admin_notes in ('C02-WEB-AB-A','C02-WEB-AB-B'))
     or exists(select 1 from public.products where id=product_key or slug='c02-web-ab-ficticio')
     or exists(select 1 from public.financial_accounts where id=cash_key or name='C02 WEB AB Caja ficticia') then
    raise exception 'QA baseline or fixture collision; inspect before continuing';
  end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
  insert into public.products(id,slug,name,wholesale_price,suggested_price,cost_price,stock_quantity)
    values(product_key,'c02-web-ab-ficticio','C02 WEB AB Producto ficticio',100000,150000,48000,0);
  insert into public.financial_accounts(id,name,account_type,initial_balance,is_cash_account,created_by)
    values(cash_key,'C02 WEB AB Caja ficticia','cash',0,true,admin_id);
end $$;
set local role authenticated;
do $$
declare
  product_key constant uuid := 'f02c0000-0000-4000-8000-000000000001';
  cash_key constant uuid := 'f02c0000-0000-4000-8000-000000000002';
  fixture record;
  seller_id uuid;
  sale_id uuid;
begin
  perform public.admin_create_inventory_movement(product_key,'opening_balance',3,'C02-WEB-AB opening',null,null,null,'manual',null);
  for fixture in select * from (values ('A',1,150000,50000),('B',2,170000,140000)) as f(tag,qty,price,commission) loop
    select id into strict seller_id from public.profiles where role='reseller' and is_active and full_name='Revendedor QA '||fixture.tag;
    sale_id := public.admin_save_sale_v2(null,jsonb_build_object(
      'sale_type','reseller','reseller_id',seller_id,'status','confirmed','customer_name','Cliente ficticio C02 WEB '||fixture.tag,
      'payment_method','cash','financial_account_id',cash_key,'fulfillment_type','pickup','payment_timing','on_delivery',
      'items',jsonb_build_array(jsonb_build_object('product_id',product_key,'quantity',fixture.qty,'unit_sale_price',fixture.price)),
      'admin_notes','C02-WEB-AB-'||fixture.tag,'reseller_visible_notes','Prueba ficticia C02 WEB '||fixture.tag));
    if not exists(select 1 from public.sales s where s.id=sale_id and s.customer_id is null and s.reseller_id=seller_id
      and s.operation_date=(now() at time zone 'America/Asuncion')::date and s.status='confirmed'
      and s.total_collected=fixture.qty*fixture.price and s.reseller_commission=fixture.commission) then
      raise exception 'Unexpected fixture sale values';
    end if;
  end loop;
  if not exists(select 1 from public.products where id=product_key and stock_quantity=3 and reserved_stock_quantity=3) then
    raise exception 'Unexpected initial reservation totals';
  end if;
end $$;
select admin_notes as fixture,sale_number,status,reseller_commission from public.sales
where admin_notes in ('C02-WEB-AB-A','C02-WEB-AB-B') order by admin_notes;
commit;
