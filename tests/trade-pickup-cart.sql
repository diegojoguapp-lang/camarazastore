-- Only run in the isolated fixture. Exercise real reservation and payment triggers.
begin;
do $test$
declare
  buyer uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid();
  till uuid:=gen_random_uuid(); turn uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); second uuid:=gen_random_uuid();
  request uuid:=gen_random_uuid(); order_no bigint; receipt jsonb; items jsonb; attempt jsonb; rejected boolean;
begin
  if current_setting('camaraza.test_fixture',true) is distinct from 'isolated' then raise exception 'Requires isolated fixture'; end if;
  insert into auth.users(id) values(buyer),(seller),(cashier);
  insert into public.financial_accounts(id,name,is_cash_account) values(till,'Caja QA',true);
  insert into public.profiles(id,full_name,role,cash_account_id) values(buyer,'Mayorista QA','wholesaler',null),
    (seller,'Reventa QA','reseller',null),(cashier,'Caja QA','cashier',till);
  insert into public.inventory_locations(name,is_default) values('Local QA',true);
  insert into public.cash_sessions(id,financial_account_id,opened_by) values(turn,till,cashier);
  insert into public.products(id,name,slug,stock_quantity,cost_price,trade_price) values
    (prod,'Auto QA','auto-qa',6,15000,400000),(second,'Otro QA','otro-qa',1,10000,200000);
  update public.product_admin_details set track_inventory=true where product_id in (prod,second);
  items:=jsonb_build_array(jsonb_build_object('id',prod,'qty',2,'price',400000),jsonb_build_object('id',second,'qty',1,'price',200000));
  perform set_config('test.actor',buyer::text,true);
  assert (select count(*) from public.trade_catalog())=2;
  foreach attempt in array array[items-1,items||items,jsonb_set(items,'{0,price}','500000'),jsonb_set(items,'{0,qty}','7'),
    jsonb_set(items,'{0,qty}','1.2'),jsonb_set(items,'{1,id}',to_jsonb(gen_random_uuid()))] loop
    rejected:=false;
    begin perform public.trade_create_pickup(request,'0981000000',attempt); exception when raise_exception then rejected:=true; end;
    assert rejected;
  end loop;
  assert not exists(select from public.sales);
  perform set_config('test.actor',cashier::text,true);
  rejected:=false;
  begin perform public.trade_create_pickup(request,'0981000000',items); exception when raise_exception then rejected:=true; end;
  assert rejected;
  perform set_config('test.actor',buyer::text,true);
  set local role authenticated;
  order_no:=public.trade_create_pickup(request,'0981000000',items);
  assert public.trade_create_pickup(request,'0981000000',items)=order_no;
  reset role;
  assert (select count(*) from public.sales)=1 and (select count(*) from public.financial_movements)=0;
  assert (select available_stock_quantity from public.products where id=prod)=4;
  assert (select is_wholesale and total_collected=1000000 and reseller_commission=0 from public.sales where sale_number=order_no);
  perform set_config('test.actor',seller::text,true);
  rejected:=false;
  begin perform public.trade_create_pickup(request,'0981000000',items); exception when raise_exception then rejected:=true; end;
  assert rejected;
  assert public.trade_create_pickup(gen_random_uuid(),'0981000001',jsonb_set(items-1,'{0,qty}','3'))<>order_no;
  perform set_config('test.actor',cashier::text,true);
  assert (select number from public.pos_find_pickups(turn,'+595 981 000 000','phone'))=order_no;
  set local role authenticated;
  attempt := public.pos_lookup_order(turn,order_no);
  reset role;
  assert jsonb_array_length(attempt->'lines')=2 and attempt->>'customer'='Mayorista QA';
  assert attempt#>>'{lines,0,name}'='Auto QA' and attempt#>>'{lines,0,qty}'='2';
  assert (attempt#>>'{lines,0,price}')::numeric=400000 and (attempt#>>'{lines,0,subtotal}')::numeric=800000;
  assert attempt#>>'{lines,1,name}'='Otro QA' and (attempt#>>'{lines,1,subtotal}')::numeric=200000;
  assert attempt::text !~* 'commission|cost|profit|phone|wholesale_price';
  assert not has_function_privilege('anon','public.pos_lookup_order(uuid,bigint)','execute');
  receipt:=public.pos_checkout(turn,gen_random_uuid(),jsonb_build_object('channel','pickup','order',order_no,'expected',1000000,'tender',1000000,'bank',0));
  assert receipt->>'client_code'='MA' and jsonb_array_length(receipt->'lines')=2;
  assert (select count(*) from public.financial_movements)=1;
  assert not has_function_privilege('anon','public.trade_create_pickup(uuid,text,jsonb)','execute');
end $test$;
rollback;
