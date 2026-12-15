-- Synthetic, isolated fixture only. The existing POS RPC consumes the same reservation.
begin;
do $test$
declare
  cashier uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid();
  inactive uuid:=gen_random_uuid(); team uuid:=gen_random_uuid(); till uuid:=gen_random_uuid();
  turn uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); request uuid:=gen_random_uuid();
  payment uuid:=gen_random_uuid(); items jsonb; number1 bigint; body jsonb; receipt jsonb;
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
    values(prod,'Auto QA','auto-qa',5,15000,45000,55000,'01234567');
  update public.product_admin_details set track_inventory=true,publish_to_retail=false,publish_to_resellers=true where product_id=prod;
  items:=jsonb_build_array(jsonb_build_object('id',prod,'qty',2,'base',45000,'price',60000,'commission',999999));
  perform set_config('test.actor',seller::text,true);
  begin perform public.web_resale_search('seller','QA'); assert false; exception when raise_exception then null; end;
  begin perform public.web_create_resale(request,'Cliente QA','0981000000',items,seller); assert false; exception when raise_exception then null; end;
  perform set_config('test.actor',cashier::text,true);
  assert jsonb_array_length(public.web_resale_search('seller','Vendedor'))=1;
  assert public.web_resale_search('seller','0981 234567')#>>'{0,code}'='REV-0099';
  assert not ((public.web_resale_search('seller','REV-0099')->0) ? 'phone');
  assert public.web_resale_search('product','01234567')#>>'{0,base}'='45000';
  assert not ((public.web_resale_search('product','Auto')->0) ? 'cost_price');
  begin perform public.web_create_pickup(request,'Cliente QA','0981000000',items); assert false; exception when raise_exception then null; end;
  begin perform public.web_create_resale(request,'Cliente QA','0981000000',items,inactive); assert false; exception when raise_exception then null; end;
  begin perform public.web_create_resale(request,'Cliente QA','0981000000',jsonb_set(items,'{0,price}','40000'),seller); assert false; exception when raise_exception then null; end;
  begin perform public.web_create_resale(request,'Cliente QA','0981000000',jsonb_set(items,'{0,base}','30000'),seller); assert false; exception when raise_exception then null; end;
  begin perform public.web_create_resale(request,'Cliente QA','0981000000',jsonb_set(items,'{0,qty}','6'),seller); assert false; exception when raise_exception then null; end;
  assert not exists(select from public.sales);
  set local role authenticated;
  number1:=public.web_create_resale(request,'Cliente QA','0981000000',items,seller);
  assert public.web_cashier_pickups('',0)#>>'{0,reseller}'='Vendedor QA';
  assert public.web_resale_search('seller','REV-0099')#>>'{0,name}'='Vendedor QA';
  reset role;
  assert public.web_create_resale(request,'Cliente QA','0981000000',items,seller)=number1;
  begin perform public.web_create_resale(request,'Otro cliente','0981000000',items,seller); assert false; exception when raise_exception then null; end;
  assert (select count(*)=1 from public.sales);
  assert (select reseller_id=seller and sale_type='reseller' and created_by=cashier and total_collected=120000
    and reseller_commission=30000 and camaraza_net_profit=60000 and status='confirmed' from public.sales);
  assert (select available_stock_quantity=3 and reserved_stock_quantity=2 from public.products);
  assert not exists(select from public.financial_movements);
  assert public.web_cashier_pickups('0981000000',0)#>>'{0,reseller}'='Vendedor QA';
  perform set_config('test.actor',peer::text,true);
  assert public.web_cashier_pickups('',0)='[]'::jsonb;
  begin perform public.web_create_resale(request,'Cliente QA','0981000000',items,seller); assert false; exception when raise_exception then null; end;
  perform set_config('test.actor',team::text,true);
  assert (select count(*)=1 from public.web_pickup_orders());
  perform set_config('test.actor',cashier::text,true);
  insert into public.cash_sessions(id,financial_account_id,opened_by) values(turn,till,cashier);
  assert (public.pos_lookup_order(turn,number1)->>'amount')::numeric=120000;
  body:=jsonb_build_object('channel','pickup','order',number1,'expected',120000,'tender',150000,'bank',0);
  receipt:=public.pos_checkout(turn,payment,body);
  assert public.pos_checkout(turn,payment,body)=receipt;
  assert receipt->>'client_code'='RE' and (receipt->>'change')::numeric=30000;
  assert (select status='delivered_paid' and reseller_commission=30000 and reseller_id=seller from public.sales);
  assert (select count(*)=1 and sum(amount)=120000 from public.financial_movements);
  assert (select stock_quantity=3 and reserved_stock_quantity=0 from public.products);
  assert not has_function_privilege('anon','public.web_create_resale(uuid,text,text,jsonb,uuid)','execute');
  assert not has_function_privilege('anon','public.web_resale_search(text,text)','execute');
  assert not has_function_privilege('anon','public.web_cashier_pickups(text,integer)','execute');
end $test$;
rollback;
