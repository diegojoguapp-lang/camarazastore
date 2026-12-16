-- Synthetic, isolated fixture only. The existing POS RPC consumes the same reservation.
begin;
do $test$
declare
  cashier uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid();
  inactive uuid:=gen_random_uuid(); team uuid:=gen_random_uuid(); till uuid:=gen_random_uuid();
  turn uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); request uuid:=gen_random_uuid();
  payment uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid(); ref uuid:=gen_random_uuid(); items jsonb; number1 bigint; body jsonb; receipt jsonb;
begin
  if current_setting('camaraza.test_fixture',true) is distinct from 'isolated' then raise exception 'Requires isolated test fixture'; end if;
  insert into auth.users(id,raw_app_meta_data) values(cashier,'{}'),(peer,'{}'),(seller,'{}'),(inactive,'{}'),(team,'{"sales_team":"Ventas web"}');
  insert into public.financial_accounts(id,name,is_cash_account) values(till,'Caja QA',true);
  insert into public.profiles(id,full_name,role,cash_account_id) values
    (cashier,'Caja QA','cashier',till),(peer,'Otra caja','cashier',till),(team,'Ventas QA','web_sales',null);
  insert into public.profiles(id,full_name,role,reseller_code,phone,is_active) values
    (seller,'Vendedor QA','reseller','REV-0099','595981234567',true),(inactive,'Vendedor anterior','reseller','REV-0098',null,false);
  insert into public.inventory_locations(name,is_default) values('Local QA',true);
  insert into public.products(id,name,slug,stock_quantity,cost_price,wholesale_price,suggested_price,barcode)
    values(prod,'Auto QA','auto-qa',30,15000,45000,55000,'01234567');
  update public.product_admin_details set track_inventory=true,publish_to_retail=false,publish_to_resellers=true where product_id=prod;
  insert into public.financial_accounts(id,name,account_type) values(bank,'Banco QA','bank');
  update public.product_admin_details set publish_to_retail=true,retail_price=70000 where product_id=prod;
  update public.products set trade_price=50000 where id=prod;
  body:=jsonb_build_object('sale_type','reseller','reseller_id',seller,'customer_name','Cliente QA','customer_phone','0981000000',
    'fulfillment_type','delivery','delivery_city','Asunción','delivery_charged',10000,'status','out_for_delivery',
    'operation_date','2026-12-17','admin_notes','Portón azul','payment_method','cash','financial_account_id',till,
    'cash_tendered_amount',150000,'items',jsonb_build_array(jsonb_build_object('product_id',prod,'quantity',2,'unit_sale_price',60000,
      'base',45000,'commission',1,'unit_cost_snapshot',1)));
  perform set_config('test.actor',seller::text,true);
  begin perform public.web_order_options('settings','{}'); assert false; exception when raise_exception then null; end;
  begin perform public.web_save_order(request,body); assert false; exception when raise_exception then null; end;
  perform set_config('test.actor',cashier::text,true);
  set local role authenticated;
  assert not ((public.web_order_options('settings','{}')#>'{accounts,0}') ? 'initial_balance');
  assert public.web_order_options('settings','{}')->>'default_cash_account_id'=till::text;
  items:=public.web_order_options('products','{"term":"01234567","channel":"reseller"}');
  assert items#>>'{0,name}'='Auto QA' and not ((items->0) ? 'cost_price');
  begin perform public.web_save_order(request,body||'{"status":"delivered_paid"}'); assert false; exception when raise_exception then null; end;
  begin perform public.web_save_order(request,body||'{"payment_method":"transfer"}'); assert false; exception when raise_exception then null; end;
  begin perform public.web_save_order(request,body||'{"delivery_city":""}'); assert false; exception when raise_exception then null; end;
  begin perform public.web_save_order(request,body||'{"fulfillment_type":"shipping"}'); assert false; exception when raise_exception then null; end;
  begin perform public.web_save_order(request,body||'{"cash_tendered_amount":120000}'); assert false; exception when raise_exception then null; end;
  begin perform public.web_save_order(request,jsonb_set(body,'{items,0,base}','30000')); assert false; exception when raise_exception then null; end;
  begin perform public.web_save_order(request,jsonb_set(body,'{items,0,quantity}','100')); assert false; exception when raise_exception then null; end;
  number1:=public.web_save_order(request,body);
  assert public.web_save_order(request,body)=number1;
  begin perform public.web_save_order(request,body||'{"delivery_charged":0}'); assert false; exception when raise_exception then null; end;
  reset role;
  assert (select count(*)=1 from public.sales);
  assert (select status='out_for_delivery' and delivery_city='Asunción' and delivery_charged=10000 and operation_date=date '2026-12-17'
    and admin_notes='Portón azul' and total_collected=130000 and cash_tendered_amount=150000 and reseller_commission=30000
    and product_cost=30000 and financial_account_id=till and customer_id is not null from public.sales);
  assert (select reserved_stock_quantity=2 from public.products);
  assert public.web_order_options('orders','{"term":"0981000000"}')#>>'{0,fulfillment_type}'='delivery';
  perform set_config('test.actor',peer::text,true);
  assert public.web_order_options('orders','{}')='[]'::jsonb;
  begin perform public.web_save_order(request,body); assert false; exception when raise_exception then null; end;
  perform set_config('test.actor',team::text,true);
  assert jsonb_array_length(public.web_order_options('orders','{}'))=1;
  items:=public.web_order_options('products',jsonb_build_object('channel','direct','reference',ref,'ids',jsonb_build_array(prod)));
  assert (items#>>'{0,admin_details,retail_price}')::numeric=70000;
  body:=jsonb_set(body,'{items,0,unit_sale_price}','70000')||jsonb_build_object('reseller_id',null,'sale_type','direct',
    'fulfillment_type','shipping','customer_document','12345','shipping_carrier_name','Envíos QA','payment_method','transfer',
    'financial_account_id',bank,'cash_tendered_amount',null,'web_request_id',ref,'status','confirmed','customer_phone','+595981000000');
  begin perform public.web_save_order(gen_random_uuid(),jsonb_set(body,'{items,0,unit_sale_price}','1')); assert false; exception when raise_exception then null; end;
  number1:=public.web_save_order(gen_random_uuid(),body);
  begin perform public.web_save_order(gen_random_uuid(),body); assert false; exception when raise_exception then null; end;
  assert (select count(*)=1 from public.customers);
  assert (select customer_document='12345' and shipping_carrier_name='Envíos QA' and financial_account_id=bank
    and payment_method='transfer' and total_collected=150000 and reseller_commission=0 from public.sales where sale_number=number1);
  body:=jsonb_set(body-'web_request_id','{items,0,unit_sale_price}','50000')||'{"sale_type":"wholesale","fulfillment_type":"pickup","delivery_charged":0}';
  begin perform public.web_save_order(gen_random_uuid(),body); assert false; exception when raise_exception then null; end;
  number1:=public.web_save_order(gen_random_uuid(),jsonb_set(body,'{items,0,quantity}','20'));
  assert (select is_wholesale and total_collected=1000000 and customer_document is null from public.sales where sale_number=number1);
  number1:=public.web_save_order(gen_random_uuid(),jsonb_set(body,'{items,0,unit_sale_price}','70000')||
    '{"sale_type":"direct","status":"cancelled","cancellation_reason":"price"}');
  assert (select status='cancelled' and cancelled_at is not null from public.sales where sale_number=number1);
  assert (select reserved_stock_quantity=24 from public.products);
  assert not exists(select from public.financial_movements);
  perform set_config('test.actor',cashier::text,true);
  body:=jsonb_set(body,'{items,0,unit_sale_price}','60000')||jsonb_build_object('sale_type','reseller','reseller_id',seller,'financial_account_id',till,'payment_method','cash');
  number1:=public.web_save_order(gen_random_uuid(),body);
  insert into public.cash_sessions(id,financial_account_id,opened_by) values(turn,till,cashier);
  assert (public.pos_lookup_order(turn,number1)->>'amount')::numeric=120000;
  receipt:=public.pos_checkout(turn,payment,jsonb_build_object('channel','pickup','order',number1,'expected',120000,'tender',150000,'bank',0));
  assert receipt->>'client_code'='RE' and (receipt->>'change')::numeric=30000;
  assert (select count(*)=1 and sum(amount)=120000 from public.financial_movements);
  assert (select stock_quantity=28 and reserved_stock_quantity=24 from public.products);
  assert not has_function_privilege('anon','public.web_order_options(text,jsonb)','execute');
  assert not has_function_privilege('anon','public.web_save_order(uuid,jsonb)','execute');
end $test$;
rollback;
