-- A drawer holds part of the cash account. The sale is posted once to the ledger.
-- Existing shifts keep their original reconciliation, including ones still open.
set local lock_timeout = '5s';
alter table public.cash_sessions add column uses_float boolean not null default false;
create index if not exists register_receipts_session_idx on commercial_private.register_receipts(session_id);

create function commercial_private.account_cash_total(p_account uuid) returns numeric
language sql stable set search_path='' as $$
 select a.initial_balance + coalesce(sum(case when m.direction='income' and m.movement_type<>'opening_balance' then m.amount
   when m.direction='expense' then -m.amount else 0 end),0)
 from public.financial_accounts a left join public.financial_movements m on m.account_id=a.id
 where a.id=p_account group by a.id,a.initial_balance
$$;

create function commercial_private.shift_totals(p_session uuid)
returns table(cash_sales numeric,bank_sales numeric,bank_count bigint)
language sql stable set search_path='' as $$
 select coalesce(sum((ticket->>'cash')::numeric),0),coalesce(sum((ticket->>'bank')::numeric),0),
 count(*) filter(where (ticket->>'bank')::numeric>0)
 from commercial_private.register_receipts where session_id=p_session
$$;

create function commercial_private.open_float(p_account uuid,p_session uuid,p_amount numeric,p_note text) returns uuid
language plpgsql set search_path='' as $$
begin
 perform 1 from public.financial_accounts where id=p_account and is_cash_account and is_active for update;
 if not found then raise exception 'Elegí una cuenta de efectivo activa.'; end if;
 if p_amount is null or p_amount<0 or p_amount<>trunc(p_amount) or p_amount>999999999999 then raise exception 'Ingresá un fondo inicial válido.'; end if;
 if exists(select 1 from public.cash_sessions where financial_account_id=p_account and status='open') then raise exception 'Esta caja ya tiene un turno abierto.'; end if;
 if p_amount>commercial_private.account_cash_total(p_account) then raise exception 'El fondo supera el efectivo disponible.'; end if;
 insert into public.cash_sessions(id,financial_account_id,opening_expected_balance,opening_counted_balance,opening_difference,status,opened_by,notes,uses_float)
 values(p_session,p_account,p_amount,p_amount,0,'open',auth.uid(),nullif(btrim(p_note),''),true);
 return p_session;
end $$;

create function commercial_private.close_float(p_turn public.cash_sessions,p_amount numeric,p_note text) returns uuid
language plpgsql set search_path='' as $$
declare expected numeric; difference numeric;
begin
 if p_amount is null or p_amount<0 or p_amount<>trunc(p_amount) or p_amount>999999999999 then raise exception 'Ingresá el efectivo contado.'; end if;
 select p_turn.opening_counted_balance + t.cash_sales into expected from commercial_private.shift_totals(p_turn.id) t;
 difference:=p_amount-expected;
 if difference<>0 and nullif(btrim(p_note),'') is null then raise exception 'Indicá el motivo de la diferencia.'; end if;
 update public.cash_sessions set status='closed',closed_at=now(),closed_by=auth.uid(),closing_expected_balance=expected,
 closing_counted_balance=p_amount,closing_difference=difference,notes=coalesce(nullif(btrim(p_note),''),notes)
 where id=p_turn.id and status='open';
 if not found then raise exception 'Este turno ya fue cerrado.'; end if;
 if difference<>0 then
   insert into public.financial_movements(account_id,movement_type,direction,amount,description,source_type,source_id,created_by)
   values(p_turn.financial_account_id,'cash_adjustment',case when difference>0 then 'income' else 'expense' end,abs(difference),
     'Diferencia de arqueo: '||left(btrim(p_note),300),'cash_session',p_turn.id,auth.uid());
 end if;
 return p_turn.id;
end $$;

revoke all on function commercial_private.account_cash_total(uuid),commercial_private.shift_totals(uuid),
 commercial_private.open_float(uuid,uuid,numeric,text),commercial_private.close_float(public.cash_sessions,numeric,text) from public,anon,authenticated;

-- The owner can spend treasury cash while a drawer is open, up to the unassigned balance.
create function commercial_private.protect_drawer_float() returns trigger
language plpgsql security definer set search_path='' as $$
declare reserve numeric;
begin
 if new.direction='expense' then
   perform 1 from public.financial_accounts where id=new.account_id and is_cash_account for update;
   if found then
     select s.opening_counted_balance + t.cash_sales into reserve from public.cash_sessions s
     cross join lateral commercial_private.shift_totals(s.id) t
     where s.financial_account_id=new.account_id and s.status='open' and s.uses_float;
     if found and new.amount>commercial_private.account_cash_total(new.account_id)-reserve then
       raise exception 'El egreso supera el efectivo disponible fuera del turno.';
     end if;
   end if;
 end if;
 return new;
end $$;
revoke all on function commercial_private.protect_drawer_float() from public,anon,authenticated;
create trigger drawer_float_before_outflow before insert on public.financial_movements for each row execute function commercial_private.protect_drawer_float();

create function public.admin_drawer_funds() returns table(session_id uuid,account_id uuid,opening_fund numeric,cash_sales numeric,bank_sales numeric,bank_count bigint,in_drawer numeric,uses_float boolean,account_total numeric)
language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.is_admin(),false) then raise exception 'Acceso exclusivo de administración.'; end if;
 return query select s.id,s.financial_account_id,s.opening_counted_balance,t.cash_sales,t.bank_sales,t.bank_count,case when s.uses_float then s.opening_counted_balance+t.cash_sales end,
 s.uses_float,commercial_private.account_cash_total(s.financial_account_id)
 from public.cash_sessions s cross join lateral commercial_private.shift_totals(s.id) t where s.status='open';
end $$;
revoke all on function public.admin_drawer_funds() from public,anon;
grant execute on function public.admin_drawer_funds() to authenticated;

create or replace function public.admin_open_cash_session(p_financial_account_id uuid,p_counted_balance numeric,p_register_difference boolean default false,p_notes text default null)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(public.is_admin(),false) then raise exception 'Acceso exclusivo de administración.'; end if;
 return commercial_private.open_float(p_financial_account_id,gen_random_uuid(),p_counted_balance,p_notes);
end $$;

CREATE OR REPLACE FUNCTION public.admin_close_cash_session(p_session_id uuid, p_counted_balance numeric, p_register_difference boolean DEFAULT false, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.cash_sessions%rowtype;
  v_expected numeric(14,2);
  v_difference numeric(14,2);
begin
  if not public.is_admin() then
    raise exception 'Only active admins can close cash sessions';
  end if;
  perform a.id from public.financial_accounts a join public.cash_sessions s on s.financial_account_id=a.id where s.id=p_session_id for update of a;
  select * into v_session from public.cash_sessions where id = p_session_id for update;
  if v_session.id is null or v_session.status <> 'open' then
    raise exception 'Open cash session not found';
  end if;
  if v_session.uses_float then return commercial_private.close_float(v_session,p_counted_balance,p_notes); end if;
  select current_balance into v_expected from public.get_financial_account_balances() where id = v_session.financial_account_id;
  v_difference := coalesce(p_counted_balance, 0) - coalesce(v_expected, 0);
  update public.cash_sessions
  set status = 'closed',
      closed_at = now(),
      closing_expected_balance = v_expected,
      closing_counted_balance = coalesce(p_counted_balance, 0),
      closing_difference = v_difference,
      closed_by = auth.uid(),
      notes = coalesce(nullif(btrim(p_notes), ''), notes)
  where id = p_session_id;
  if p_register_difference and v_difference <> 0 then
    perform public.admin_create_financial_movement(
      v_session.financial_account_id,
      case when v_difference > 0 then 'income' else 'expense' end,
      abs(v_difference),
      'Ajuste cierre de caja',
      'cash_adjustment',
      now(),
      p_session_id::text
    );
  end if;
  return p_session_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.cashier_register(p_action text DEFAULT 'view'::text, p_session uuid DEFAULT NULL::uuid, p_amount numeric DEFAULT NULL::numeric, p_note text DEFAULT NULL::text, p_order bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 actor uuid := auth.uid();
 account uuid;
 account_name text;
 turn public.cash_sessions%rowtype;
 sale public.sales%rowtype;
 expected numeric;
 paid numeric;
begin
 select a.id,a.name into account,account_name
 from public.profiles p join public.financial_accounts a on a.id=p.cash_account_id
 where p.id=actor and p.is_active and p.role='cashier' and a.is_active and a.is_cash_account
 for update of a;
 if account is null then raise exception 'Se requiere un cajero activo con caja asignada.'; end if;
 select * into turn from public.cash_sessions where financial_account_id=account and status='open' for update;
 if p_action='view' then
   if turn.id is null then return jsonb_build_object('account',account_name,'state','closed'); end if;
   if turn.opened_by is distinct from actor then return jsonb_build_object('account',account_name,'state','busy'); end if;
 elsif p_action='open' then
   if p_session is null or p_amount is null or p_amount<0 or p_amount<>trunc(p_amount) then raise exception 'Ingresá el fondo inicial.'; end if;
   if turn.id=p_session and turn.opened_by=actor then return jsonb_build_object('ok',true); end if;
   if turn.id is not null then raise exception 'Esta caja ya está abierta.'; end if;
   perform commercial_private.open_float(account,p_session,p_amount,p_note);
   return jsonb_build_object('ok',true);
 else
   if turn.id is null or p_session is distinct from turn.id or turn.opened_by is distinct from actor then raise exception 'El turno ya no está abierto para este cajero.'; end if;
 end if;
 if turn.uses_float then
   if p_action='view' then return (select jsonb_build_object('account',account_name,'state','open','id',turn.id,'float',true,
     'opening',turn.opening_counted_balance,'net',t.cash_sales,'expected',turn.opening_counted_balance+t.cash_sales,'bank',t.bank_sales,'bank_count',t.bank_count)
     from commercial_private.shift_totals(turn.id) t); end if;
   if p_action='close' then perform commercial_private.close_float(turn,p_amount,p_note); return jsonb_build_object('ok',true); end if;
   if p_action='collect' then
     return public.pos_checkout(turn.id,gen_random_uuid(),jsonb_build_object('channel','pickup','expected',p_amount,'tender',p_amount,'bank',0,'order',p_order));
   end if;
 end if;
 select coalesce(sum(case when direction='income' then amount else -amount end),0) into paid
 from public.financial_movements where account_id=account and created_at>=turn.opened_at and movement_type<>'opening_balance';
 expected:=turn.opening_counted_balance+paid;
 if p_action='view' then return jsonb_build_object('account',account_name,'state','open','id',turn.id,'opening',turn.opening_counted_balance,'net',paid,'expected',expected); end if;
 if p_action='close' then
   if p_amount is null or p_amount<0 or p_amount<>trunc(p_amount) then raise exception 'Ingresá el efectivo contado.'; end if;
   if expected<>p_amount and nullif(btrim(p_note),'') is null then raise exception 'Indicá el motivo de la diferencia.'; end if;
   update public.cash_sessions set closed_at=now(),closed_by=actor,status='closed',closing_expected_balance=expected,
     closing_counted_balance=p_amount,closing_difference=p_amount-expected,notes=nullif(btrim(p_note),'') where id=turn.id;
   return jsonb_build_object('ok',true);
 end if;
 if p_action not in ('lookup','collect') or p_action is null then raise exception 'Acción inválida.'; end if;
 select * into sale from public.sales s where s.sale_number=p_order and s.fulfillment_type='pickup' for update;
 if sale.id is null or sale.status not in ('confirmed','preparing') or sale.financial_income_movement_id is not null then
   raise exception 'Pedido no disponible para cobro y retiro.'; end if;
 if p_action='lookup' then return jsonb_build_object('number',sale.sale_number,'amount',sale.total_collected,'product',sale.product_name_snapshot); end if;
 if sale.total_collected is distinct from p_amount or p_amount<=0 then raise exception 'Verificá el importe actualizado.'; end if;
 perform commercial_private.admin_consume_sale_stock(sale.id);
 update public.sales set status='delivered_paid',updated_at=now() where id=sale.id;
 perform commercial_private.admin_create_sale_income(sale.id,account,'cash');
 return jsonb_build_object('ok',true);
end $function$;

CREATE OR REPLACE FUNCTION public.pos_checkout(p_session uuid, p_key uuid, p_body jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=auth.uid(); operator_turn record;
  saved commercial_private.register_receipts%rowtype; sale public.sales%rowtype;
  channel text:=p_body->>'channel'; client_name text:=nullif(btrim(p_body->>'customer'),'');
  buyer public.profiles%rowtype; line record; item_id uuid; location_id uuid; price numeric;
  total numeric:=0; bank numeric:=(p_body->>'bank')::numeric; tender numeric:=(p_body->>'tender')::numeric; cash numeric;
  bank_name text; slip jsonb; bank_account uuid; primary_account uuid; movement uuid; second_movement uuid; method text;
  lines jsonb; ticket jsonb; count_lines int:=0;
begin
  if p_key is null then raise exception 'Comprobante inválido.'; end if;
  select * into strict operator_turn from commercial_private.pos_operator_turn(p_session);
  select * into saved from commercial_private.register_receipts where request_id=p_key;
  if found then
    if saved.cashier_id=actor and saved.session_id=p_session and saved.request_body=p_body then return saved.ticket; end if;
    raise exception 'El identificador fue utilizado por otra operación.';
  end if;
  if operator_turn.shift_status is distinct from 'open' then raise exception 'El turno está cerrado.'; end if;
  if p_body is null or jsonb_typeof(p_body)<>'object' or length(p_body::text)>90000 or channel is null or channel not in ('counter','wholesale','web','pickup') then raise exception 'Venta inválida.'; end if;
  if bank is null or tender is null or bank<0 or tender<0 or bank<>trunc(bank) or tender<>trunc(tender)
    or greatest(bank,tender)>999999999999 then raise exception 'Revisá los importes del cobro.'; end if;
  if bank>0 then
    select a.id,a.name into bank_account,bank_name from public.business_settings b join public.financial_accounts a on a.id=b.default_transfer_account_id
    where b.id and a.is_active and a.account_type='bank' for share of a;
    if not found then raise exception 'Administración debe configurar la cuenta de transferencias.'; end if;
    if nullif(btrim(p_body->>'reference'),'') is null then raise exception 'Ingresá la referencia de la transferencia acreditada.'; end if;
  end if;
  if channel='pickup' then
    select * into sale from public.sales s where s.sale_number=(p_body->>'order')::bigint and s.fulfillment_type='pickup' for update;
    if not found or sale.status not in ('confirmed','preparing') or sale.financial_income_movement_id is not null
       or coalesce(sale.amount_received,0)>0 or sale.payment_timing='prepaid' then raise exception 'El pedido no está disponible para cobro completo.'; end if;
    total:=sale.total_collected;
  else
    if jsonb_typeof(p_body->'items') is distinct from 'array' or jsonb_array_length(p_body->'items') not between 1 and 100 then raise exception 'Revisá el carrito.'; end if;
    if exists (select 1 from jsonb_array_elements(p_body->'items') as i group by i->>'id' having count(*)>1) then
      raise exception 'Agrupá las unidades del mismo producto en una sola línea.';
    end if;
    if channel='wholesale' then
      select * into buyer from public.profiles where lower(email)=lower(btrim(p_body->>'buyer')) and role='wholesaler' and is_active for share;
      if not found then raise exception 'Se requiere el correo de un mayorista activo.'; end if;
      client_name:=buyer.full_name;
    end if;
    insert into public.sales(sale_type,is_wholesale,register_origin,customer_name_snapshot,product_name_snapshot,status,created_by,fulfillment_type,payment_timing,operation_date)
    values('direct',channel='wholesale',case when channel='web' then 'web' else 'counter' end,left(coalesce(client_name,'Consumidor final'),180),'Venta de caja','confirmed',actor,'pickup','on_delivery',(now() at time zone 'America/Asuncion')::date)
    returning * into sale;
    for line in select p.id,p.name,p.model,p.cost_price,p.stock_quantity,p.reserved_stock_quantity,p.trade_price,
        d.sku,d.retail_price,d.track_inventory,d.publish_to_retail,i.qty,i.quoted,i.ord
      from jsonb_to_recordset(p_body->'items') as i(id uuid,qty integer,quoted numeric,ord integer)
      join public.products p on p.id=i.id join public.product_admin_details d on d.product_id=p.id
      where p.internal_status='active' order by p.id for update of p,d
    loop
      count_lines:=count_lines+1;
      price:=case when channel='wholesale' then line.trade_price else line.retail_price end;
      if line.qty is null or line.qty not between 1 and 9999 or price is null or price<=0 or price is distinct from line.quoted
         or (channel='web' and not line.publish_to_retail) then raise exception 'Cambió el precio o la disponibilidad. Volvé a escanear el producto.'; end if;
      if line.track_inventory and coalesce(line.stock_quantity,0)-coalesce(line.reserved_stock_quantity,0)<line.qty then raise exception 'Stock insuficiente para %.',line.name; end if;
      total:=total+price*line.qty;
      insert into public.sale_items(sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,quantity,unit_sale_price,
          unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order,source_type)
        values(sale.id,line.id,line.name,line.model,line.sku,line.qty,price,coalesce(line.cost_price,0),0,price*line.qty,coalesce(line.cost_price,0)*line.qty,0,coalesce(line.ord,count_lines-1),'manual')
        returning id into item_id;
      if line.track_inventory then
        location_id:=coalesce(location_id,public.admin_default_inventory_location());
        insert into public.sale_stock_reservations(sale_id,sale_item_id,product_id,location_id,quantity,status)
          values(sale.id,item_id,line.id,location_id,line.qty,'active');
        perform public.recalculate_product_reserved_stock(line.id);
      end if;
    end loop;
    if count_lines<>jsonb_array_length(p_body->'items') then raise exception 'El carrito contiene productos no disponibles.'; end if;
    perform public.recalculate_sale_from_items(sale.id);
  end if;
  if total<=0 or total is distinct from (p_body->>'expected')::numeric or bank>total or tender<total-bank then raise exception 'Verificá el total y el importe recibido.'; end if;
  cash:=total-bank;
  if cash=0 and tender<>0 then raise exception 'Revisá el efectivo recibido.'; end if;
  perform commercial_private.admin_consume_sale_stock(sale.id);
  method:=case when cash>0 then 'cash' else 'transfer' end;
  primary_account:=case when cash>0 then operator_turn.account_id else bank_account end;
  update public.sales set status='delivered_paid',cash_tendered_amount=case when cash>0 then tender end,
    register_transfer_amount=bank,payment_method=method where id=sale.id;
  insert into public.financial_movements(account_id,movement_type,direction,amount,description,source_type,source_id,reference,created_by)
    values(primary_account,'sale_income','income',case when cash>0 then cash else bank end,'Cobro en caja','sale',sale.id,
      case when cash=0 then left(p_body->>'reference',120) end,actor) returning id into movement;
  update public.sales set financial_account_id=primary_account,financial_income_movement_id=movement where id=sale.id;
  if cash>0 and bank>0 then
    insert into public.financial_movements(account_id,movement_type,direction,amount,description,source_type,source_id,reference,created_by)
    values(bank_account,'sale_income','income',bank,'Transferencia de cobro mixto','pos_split',sale.id,left(p_body->>'reference',120),actor)
    returning id into second_movement;
  end if;
  select jsonb_agg(jsonb_build_object('name',product_name_snapshot,'qty',quantity,'price',unit_sale_price,'subtotal',line_subtotal) order by sort_order,id)
    into lines from public.sale_items where sale_id=sale.id;
  ticket:=jsonb_build_object('number',sale.sale_number,'at',now(),'cashier',operator_turn.operator_name,'register',operator_turn.account_name,
    'client_code',case when sale.sale_type='reseller' then 'RE' when sale.is_wholesale then 'MA' else 'MI' end,
    'channel',channel,'customer',sale.customer_name_snapshot,'lines',coalesce(lines,jsonb_build_array(jsonb_build_object('name',sale.product_name_snapshot,'qty',sale.quantity,'subtotal',sale.product_sale_price))),
    'delivery',coalesce(sale.delivery_charged,0),'total',total,'cash',cash,'bank',bank,'tender',tender,'change',tender-cash);
  if bank>0 then
    slip:=jsonb_build_object('bank',bank_name,'amount',bank,'at',coalesce(nullif(p_body->>'confirmed_at','')::timestamptz,now()),
      'payer',left(coalesce(nullif(btrim(p_body->>'payer'),''),sale.customer_name_snapshot),180),'reference',left(p_body->>'reference',120));
    if (slip->>'at')::timestamptz > clock_timestamp()+interval '5 minutes' then raise exception 'La hora de recepción está en el futuro.'; end if;
    ticket:=ticket||jsonb_build_object('transfer_slip',slip);
  end if;
  insert into commercial_private.register_receipts(request_id,session_id,cashier_id,sale_id,wholesale_customer_id,bank_movement_id,request_body,ticket)
    values(p_key,p_session,actor,sale.id,buyer.id,second_movement,p_body,ticket);
  return ticket;
end $function$;

create or replace function public.pos_find_with_photo(p_session uuid,p_channel text,p_term text,p_scan boolean default true)
returns table(product_id uuid,name text,code text,price numeric,available integer,main_image_url text)
language plpgsql security definer set search_path='' as $$
declare term text:=lower(btrim(p_term)); words text[];
begin
 if p_scan then
   return query select i.*,p.main_image_url from public.pos_find(p_session,p_channel,p_term,true) i join public.products p on p.id=i.product_id;
   return;
 end if;
 if (select t.shift_status from commercial_private.pos_operator_turn(p_session) t) is distinct from 'open' then raise exception 'Abrí tu turno de caja.'; end if;
 if term is null or length(term) not between 2 and 100 or p_channel not in ('counter','web','wholesale') then return; end if;
 words:=regexp_split_to_array(translate(term,'áéíóúü','aeiouu'),'[[:space:]]+');
 return query select p.id,p.name,coalesce(p.barcode,d.sku),case when p_channel='wholesale' then p.trade_price else d.retail_price end,
   case when d.track_inventory then p.available_stock_quantity end,p.main_image_url
 from public.products p join public.product_admin_details d on d.product_id=p.id
 where p.internal_status='active' and (p_channel<>'web' or d.publish_to_retail)
 and (case when p_channel='wholesale' then p.trade_price else d.retail_price end)>0
 and not exists(select 1 from unnest(words) w where strpos(translate(lower(concat_ws(' ',p.name,p.brand,p.model,d.sku,p.barcode)),'áéíóúü','aeiouu'),w)=0)
 order by (lower(d.sku)=term or p.barcode=term) desc nulls last,(lower(p.name)=term) desc,strpos(lower(p.name),term)=0,p.name,p.id limit 20;
end $$;
CREATE OR REPLACE FUNCTION public.trade_catalog()
 RETURNS TABLE(id uuid, name text, main_image_url text, price numeric, available integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select p.id,p.name,p.main_image_url,p.trade_price,p.available_stock_quantity
 from public.products p where p.internal_status='active' and p.trade_price is not null
 and exists(select 1 from public.profiles u where u.id=auth.uid() and u.role in ('wholesaler','reseller','admin') and u.is_active)
 order by p.sort_priority desc nulls last,p.name
$function$;

create function public.drawer_transfers(p_session uuid) returns setof jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('number',r.ticket->'number','transfer_slip',r.ticket->'transfer_slip')
 from commercial_private.register_receipts r join public.cash_sessions s on s.id=r.session_id
 join public.profiles p on p.id=auth.uid() and p.is_active
 where r.session_id=p_session and r.ticket ? 'transfer_slip' and (p.role='admin' or (p.role='cashier' and s.opened_by=p.id and r.cashier_id=p.id))
 order by r.created_at,r.request_id
$$;
revoke all on function public.drawer_transfers(uuid) from public,anon;
grant execute on function public.drawer_transfers(uuid) to authenticated;

notify pgrst,'reload schema';
