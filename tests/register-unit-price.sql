-- Isolated POS fixture only.
begin;
do $test$
declare
  cashier uuid:=gen_random_uuid(); buyer uuid:=gen_random_uuid(); till uuid:=gen_random_uuid();
  turn uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid(); request uuid:=gen_random_uuid();
  body jsonb; receipt jsonb; bad numeric;
begin
  if current_setting('camaraza.test_fixture',true) is distinct from 'isolated' then raise exception 'Requires isolated fixture'; end if;
  insert into auth.users(id) values(cashier),(buyer);
  insert into public.financial_accounts(id,name,is_cash_account) values(till,'Caja QA',true);
  insert into public.profiles(id,full_name,role,cash_account_id,email) values
    (cashier,'Caja QA','cashier',till,null),(buyer,'Mayorista QA','wholesaler',null,'buyer@example.test');
  insert into public.inventory_locations(name,is_default) values('Local QA',true);
  insert into public.cash_sessions(id,financial_account_id,opened_by) values(turn,till,cashier);
  insert into public.products(id,name,slug,stock_quantity,cost_price,trade_price)
    values(prod,'Auto QA','auto-qa',8,15000,40000);
  update public.product_admin_details set track_inventory=true,retail_price=60000,publish_to_retail=true where product_id=prod;
  perform set_config('test.actor',cashier::text,true);
  body:=jsonb_build_object('channel','counter','expected',110000,'tender',120000,'bank',0,'items',
    jsonb_build_array(jsonb_build_object('id',prod,'qty',2,'catalog_price',60000,'quoted',55000)));
  set local role authenticated;
  -- A stale list price or a stale legacy cart must not pass as an intentional change.
  begin perform public.pos_checkout(turn,request,body#-'{items,0,catalog_price}'); assert false; exception when raise_exception then null; end;
  begin perform public.pos_checkout(turn,request,jsonb_set(body,'{items,0,catalog_price}','59000')); assert false; exception when raise_exception then null; end;
  foreach bad in array array[0,-5,55000.5,1000000000000] loop
    begin perform public.pos_checkout(turn,request,jsonb_set(jsonb_set(body,'{items,0,quoted}',to_jsonb(bad)),'{expected}',to_jsonb(bad*2)));
      assert false; exception when raise_exception then null; end;
  end loop;
  receipt:=public.pos_checkout(turn,request,body);
  assert public.pos_checkout(turn,request,body)=receipt;
  assert (receipt#>>'{lines,0,price}')::numeric=55000 and (receipt#>>'{lines,0,subtotal}')::numeric=110000;
  assert (receipt->>'change')::numeric=10000;
  reset role;
  assert (select count(*)=1 and sum(amount)=110000 from public.financial_movements);
  assert (select total_collected=110000 and camaraza_net_profit=80000 and reseller_commission=0 from public.sales);
  assert (select stock_quantity=6 from public.products);
  assert (select retail_price=60000 from public.product_admin_details);
  -- Higher web price, wholesale override and an untouched legacy quote.
  body:=jsonb_set(body,'{channel}','"web"') || '{"expected":130000,"tender":130000}'::jsonb;
  perform public.pos_checkout(turn,gen_random_uuid(),jsonb_set(body,'{items,0,quoted}','65000'));
  body:=body || '{"channel":"wholesale","buyer":"buyer@example.test","expected":90000}'::jsonb;
  perform public.pos_checkout(turn,gen_random_uuid(),jsonb_set(jsonb_set(body,'{items,0,catalog_price}','40000'),'{items,0,quoted}','45000'));
  assert (select trade_price=40000 from public.products);
  body:=(body#-'{items,0,catalog_price}') || '{"channel":"counter","expected":120000}'::jsonb;
  perform public.pos_checkout(turn,gen_random_uuid(),jsonb_set(body,'{items,0,quoted}','60000'));
  assert (select count(*)=4 and sum(amount)=450000 from public.financial_movements);
end $test$;
rollback;
