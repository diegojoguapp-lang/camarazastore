-- Opt-in cleanup for the exact committed setup. Use only in verified Staging.
-- Never erases other sales, movement history, test identities, or sequences.
begin;
set local statement_timeout='30s';
do $$
declare
  product_key constant uuid := 'f02c0000-0000-4000-8000-000000000001';
  cash_key constant uuid := 'f02c0000-0000-4000-8000-000000000002';
  admin_id uuid;
  buffer_id uuid;
  sales_ids uuid[];
  item_ids uuid[];
  sale record;
begin
  perform pg_advisory_xact_lock(hashtextextended('C02-WEB-AB',0));
  if not exists(select 1 from public.products where id=product_key)
     and not exists(select 1 from public.financial_accounts where id=cash_key)
     and not exists(select 1 from public.sales where admin_notes in ('C02-WEB-AB-A','C02-WEB-AB-B')) then
    return;
  end if;
  perform 1 from public.products where id=product_key and slug='c02-web-ab-ficticio'
    and name='C02 WEB AB Producto ficticio' and main_image_url is null for update;
  if not found then raise exception 'Expected fixture product'; end if;
  perform 1 from public.financial_accounts where id=cash_key and name='C02 WEB AB Caja ficticia' and initial_balance=0 for update;
  if not found then raise exception 'Expected fixture account'; end if;
  perform 1 from public.sales where financial_account_id=cash_key order by id for update;
  select array_agg(s.id order by s.id) into sales_ids from public.sales s join public.profiles p on p.id=s.reseller_id
    where s.admin_notes in ('C02-WEB-AB-A','C02-WEB-AB-B') and s.financial_account_id=cash_key
    and p.full_name='Revendedor QA '||right(s.admin_notes,1) and p.role='reseller'
    and s.customer_name_snapshot='Cliente ficticio C02 WEB '||right(s.admin_notes,1)
    and s.customer_id is null and not s.commission_paid and s.commission_payment_id is null;
  if cardinality(sales_ids) is distinct from 2
    or (select count(distinct s.admin_notes) from public.sales s where s.id=any(sales_ids))<>2
    or exists(select 1 from public.sales where (financial_account_id=cash_key or product_id=product_key) and id<>all(sales_ids))
    or exists(select 1 from public.commission_payment_items where sale_id=any(sales_ids))
    or exists(select 1 from public.commission_adjustments where sale_id=any(sales_ids))
    or exists(select 1 from public.product_images where product_id=product_key)
    or exists(select 1 from public.retail_product_categories where product_id=product_key)
    or exists(select 1 from public.business_settings where default_cash_account_id=cash_key or default_transfer_account_id=cash_key)
    then raise exception 'Unexpected fixture identity, use or commission settlement'; end if;
  select array_agg(i.id) into item_ids from public.sale_items i where i.sale_id=any(sales_ids) and i.product_id=product_key;
  if cardinality(item_ids) is distinct from 2 or exists(select 1 from public.sale_items
    where (product_id=product_key or sale_id=any(sales_ids)) and id<>all(item_ids)) then
    raise exception 'Unexpected sale items'; end if;

  select id into strict admin_id from public.profiles where role='admin' and is_active;
  -- Scalar subquery: zero rows => no buffer, two rows => refuse cleanup.
  select (select m.id from public.inventory_movements m where m.product_id=product_key
    and m.movement_type='manual_entry' and m.reason='C02-WEB-AB retry buffer'
    and m.quantity_delta=3 and m.source_type='manual' and m.source_id is null
    and m.created_by=admin_id) into buffer_id;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
  for sale in select id,status from public.sales where id=any(sales_ids) order by id loop
    if sale.status='delivered_paid' then
      perform public.admin_transition_sale_status(sale.id,'returned','C02-WEB-AB cleanup',null,null);
    elsif sale.status not in ('cancelled','returned') then
      perform public.admin_cancel_sale(sale.id,'order_error','C02-WEB-AB cleanup');
    end if;
  end loop;
  if not exists(select 1 from public.products where id=product_key
      and stock_quantity=(case when buffer_id is null then 3 else 6 end) and reserved_stock_quantity=0)
    or exists(select 1 from public.financial_movements where account_id=cash_key and
      (source_type<>'sale' or source_id is null or source_id<>all(sales_ids) or movement_type not in ('sale_income','reversal')))
    or coalesce((select sum(case direction when 'income' then amount else -amount end)
      from public.financial_movements where account_id=cash_key),0)<>0
    or exists(select 1 from public.inventory_movements where product_id=product_key and not (
      (movement_type='opening_balance' and reason='C02-WEB-AB opening' and quantity_delta=3)
      or (buffer_id is not null and id=buffer_id)
      or (movement_type in ('sale_delivery','sale_return') and source_type='sale_item'
          and source_id is not null and source_id=any(item_ids))))
    then raise exception 'Unexpected residue after official return/cancellation'; end if;
  -- sale_events, sale_items and sale_stock_reservations cascade from sales.
  delete from public.sales where id=any(sales_ids);
  delete from public.financial_movements where account_id=cash_key and source_type='sale' and source_id=any(sales_ids) and is_reversal;
  delete from public.financial_movements where account_id=cash_key and source_type='sale' and source_id=any(sales_ids) and movement_type='sale_income';
  delete from public.inventory_movements where product_id=product_key
    and ((movement_type='opening_balance' and reason='C02-WEB-AB opening' and quantity_delta=3)
      or (buffer_id is not null and id=buffer_id)
      or (movement_type in ('sale_delivery','sale_return') and source_type='sale_item' and source_id=any(item_ids)));
  delete from public.products where id=product_key; -- fixture SKU/details cascade
  delete from public.financial_accounts where id=cash_key;
end $$;
commit;
