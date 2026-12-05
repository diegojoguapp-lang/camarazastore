-- Run in the isolated register fixture database with auth.uid() bound to test.actor.
begin;
do $test$
declare
  cashier uuid:=gen_random_uuid(); owner_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); reseller uuid:=gen_random_uuid();
  till uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid(); turn uuid:=gen_random_uuid(); product uuid:=gen_random_uuid();
  key uuid:=gen_random_uuid(); body jsonb; ticket jsonb; view_data jsonb; reserve numeric; rejected boolean;
begin
  insert into public.financial_accounts(id,name,account_type,is_active,is_cash_account,initial_balance) values
    (till,'Tesorería QA','cash',true,true,1250000),(bank,'Banco QA','bank',true,false,2600000);
  insert into public.business_settings values(true,bank);
  insert into public.profiles(id,full_name,role,is_active,cash_account_id) values
    (cashier,'Caja QA','cashier',true,till),(other_id,'Otro QA','cashier',true,till),
    (owner_id,'Admin QA','admin',true,null),(reseller,'Reventa QA','reseller',true,null);
  insert into public.inventory_locations(id,is_active,is_default) values(gen_random_uuid(),true,true);
  insert into public.products(id,name,internal_status,barcode,trade_price,cost_price,stock_quantity,reserved_stock_quantity,available_stock_quantity,main_image_url)
    values(product,'Áuto deportivo a control','active','0012345678999',50000,30000,24,0,24,'/auto-qa.png');
  insert into public.product_admin_details(product_id,retail_price,sku,track_inventory,publish_to_retail) values(product,100000,'QA-AUTO',true,true);
  perform set_config('test.actor',cashier::text,true);
  perform public.cashier_register('open',turn,300000);
  perform public.cashier_register('open',turn,300000);
  assert (select count(*) from public.financial_movements)=0;
  assert (select main_image_url from public.pos_find_with_photo(turn,'counter','auto a control',false))='/auto-qa.png';
  assert (select count(*) from public.pos_find_with_photo(turn,'counter','0012345678999',true))=1;
  perform set_config('test.actor',owner_id::text,true);
  select in_drawer into strict reserve from public.admin_drawer_funds() where session_id=turn;
  assert commercial_private.account_cash_total(till)-reserve=950000;
  rejected:=false;
  begin insert into public.financial_movements(account_id,direction,amount,movement_type,description) values(till,'expense',960000,'manual_expense','Prueba');
  exception when others then rejected:=sqlerrm like '%efectivo disponible%'; end;
  assert rejected;
  perform set_config('test.actor',cashier::text,true);
  body:=jsonb_build_object('channel','counter','bank',0,'tender',1000000,'expected',1000000,
    'items',jsonb_build_array(jsonb_build_object('id',product,'qty',10,'quoted',100000)));
  ticket:=public.pos_checkout(turn,key,body);
  assert not (ticket ? 'transfer_slip') and public.pos_checkout(turn,key,body)=ticket;
  key:=gen_random_uuid();
  body:=jsonb_build_object('channel','counter','bank',100000,'payer','Comprador QA','confirmed_at',now(),'tender',0,'expected',100000,
    'items',jsonb_build_array(jsonb_build_object('id',product,'qty',1,'quoted',100000)));
  rejected:=false;
  begin perform public.pos_checkout(turn,key,body-'payer');
  exception when others then rejected:=sqlerrm like '%nombre del cliente%'; end;
  assert rejected;
  rejected:=false;
  begin perform public.pos_checkout(turn,key,body-'confirmed_at');
  exception when others then rejected:=sqlerrm like '%recepción%'; end;
  assert rejected;
  ticket:=public.pos_checkout(turn,key,body);
  assert not ((ticket->'transfer_slip') ? 'reference');
  assert public.pos_checkout(turn,key,body)=ticket and (ticket#>>'{transfer_slip,amount}')::numeric=100000;
  assert ticket#>>'{transfer_slip,bank}'='Banco QA' and ticket#>>'{transfer_slip,payer}'='Comprador QA';
  assert (select count(*) from public.drawer_transfers(turn))=1;
  assert (select count(*) from public.financial_movements)=2 and (select stock_quantity from public.products where id=product)=13;
  assert commercial_private.account_cash_total(till)=2250000 and commercial_private.account_cash_total(bank)=2700000;
  view_data:=public.cashier_register();
  assert (view_data->>'expected')::numeric=1300000 and (view_data->>'bank')::numeric=100000;
  perform set_config('test.actor',other_id::text,true);
  assert (select count(*) from public.drawer_transfers(turn))=0 and public.cashier_register()->>'state'='busy';
  perform set_config('test.actor',owner_id::text,true);
  assert (select count(*) from public.drawer_transfers(turn))=1;
  assert (select in_drawer from public.admin_drawer_funds() where session_id=turn)=1300000;
  perform public.admin_close_cash_session(turn,1300000);
  assert (select count(*) from public.admin_drawer_funds())=0 and commercial_private.account_cash_total(till)=2250000;
  assert (select count(*) from public.financial_movements)=2;
  turn:=public.admin_open_cash_session(till,300000);
  body:=jsonb_set(jsonb_set(body,'{bank}','40000'),'{tender}','60000');
  ticket:=public.pos_checkout(turn,gen_random_uuid(),body);
  assert (ticket#>>'{transfer_slip,amount}')::numeric=40000 and (ticket->>'cash')::numeric=60000;
  assert not ((ticket->'transfer_slip') ? 'reference');
  assert (select in_drawer from public.admin_drawer_funds() where session_id=turn)=360000;
  perform public.admin_close_cash_session(turn,359000,false,'Faltante QA');
  assert commercial_private.account_cash_total(till)=2309000;
  assert (select count(*) from public.financial_movements where movement_type='cash_adjustment')=1;
  perform set_config('test.actor',reseller::text,true);
  assert (select price from public.trade_catalog() where id=product)=50000;
  update public.profiles set is_active=false where id=reseller;
  assert (select count(*) from public.trade_catalog())=0;
  perform set_config('test.actor','',true);
  assert (select count(*) from public.trade_catalog())=0;
  assert not has_function_privilege('anon','public.drawer_transfers(uuid)','execute');
end $test$;
rollback;
