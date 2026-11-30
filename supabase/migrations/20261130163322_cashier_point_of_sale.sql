set local lock_timeout='4s';

alter table public.products add column barcode text
  check (barcode is null or (barcode=btrim(barcode) and length(barcode) between 1 and 80 and barcode !~ '[[:cntrl:]]'));
create unique index products_barcode_unique on public.products(barcode) where barcode is not null;
alter table public.sales add column register_origin text check (register_origin in ('counter','web'));
alter table public.sales add column register_transfer_amount numeric check (register_transfer_amount >= 0);

create table commercial_private.register_receipts (
  request_id uuid primary key,
  session_id uuid not null references public.cash_sessions(id),
  cashier_id uuid not null references public.profiles(id),
  sale_id uuid not null unique references public.sales(id),
  wholesale_customer_id uuid references public.profiles(id),
  bank_movement_id uuid references public.financial_movements(id),
  request_body jsonb not null,
  ticket jsonb not null,
  created_at timestamptz not null default now()
);
alter table commercial_private.register_receipts enable row level security;
revoke all on commercial_private.register_receipts from public,anon,authenticated;
create index register_receipts_operator on commercial_private.register_receipts(cashier_id,created_at desc);

create function public.pos_find(p_session uuid,p_channel text,p_term text,p_scan boolean default true)
returns table(product_id uuid,name text,code text,price numeric,available integer)
language plpgsql security definer set search_path='' as $$
declare turn jsonb:=public.cashier_register(); term text:=btrim(p_term);
begin
  if turn->>'state' is distinct from 'open' or (turn->>'id')::uuid is distinct from p_session then raise exception 'Abrí tu turno de caja.'; end if;
  if p_channel not in ('counter','web','wholesale') or term is null or length(term) not between 1 and 100 then return; end if;
  return query select p.id,p.name,coalesce(p.barcode,d.sku),
    case when p_channel='wholesale' then p.trade_price else d.retail_price end,
    case when d.track_inventory then p.available_stock_quantity end
    from public.products p join public.product_admin_details d on d.product_id=p.id
    where p.internal_status='active' and (p_channel<>'web' or d.publish_to_retail)
    and (case when p_channel='wholesale' then p.trade_price else d.retail_price end)>0
    and (p.barcode=term or (p.barcode is null and d.sku=term)
         or (not p_scan and (strpos(lower(p.name),lower(term))>0 or d.sku=term)))
    order by p.name,p.id limit 20;
end $$;

create function public.pos_receipts(p_number bigint default null) returns setof jsonb
language sql stable security definer set search_path='' as $$
 select r.ticket from commercial_private.register_receipts r join public.profiles p on p.id=r.cashier_id
 where p.id=auth.uid() and p.role='cashier' and p.is_active
 and (p_number is null or (r.ticket->>'number')::bigint=p_number)
 order by r.created_at desc limit 20
$$;

create function public.pos_checkout(p_session uuid,p_key uuid,p_body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); cashier public.profiles%rowtype; turn public.cash_sessions%rowtype;
  saved commercial_private.register_receipts%rowtype; sale public.sales%rowtype;
  channel text:=p_body->>'channel'; client_name text:=nullif(btrim(p_body->>'customer'),'');
  buyer public.profiles%rowtype; line record; item_id uuid; location_id uuid; price numeric;
  total numeric:=0; bank numeric:=(p_body->>'bank')::numeric; tender numeric:=(p_body->>'tender')::numeric; cash numeric;
  bank_account uuid; primary_account uuid; movement uuid; second_movement uuid; method text;
  lines jsonb; ticket jsonb; cash_name text; count_lines int:=0;
begin
  select * into cashier from public.profiles where id=actor and role='cashier' and is_active for share;
  if not found or cashier.cash_account_id is null then raise exception 'Acceso exclusivo de caja.'; end if;
  select name into cash_name from public.financial_accounts where id=cashier.cash_account_id and is_active and is_cash_account for update;
  if not found or p_key is null then raise exception 'Caja o comprobante inválido.'; end if;
  select * into saved from commercial_private.register_receipts where request_id=p_key;
  if found then
    if saved.cashier_id=actor and saved.session_id=p_session and saved.request_body=p_body then return saved.ticket; end if;
    raise exception 'El identificador fue utilizado por otra operación.';
  end if;
  select * into turn from public.cash_sessions where id=p_session and financial_account_id=cashier.cash_account_id and opened_by=actor and status='open' for update;
  if not found then raise exception 'El turno está cerrado o pertenece a otro cajero.'; end if;
  if p_body is null or jsonb_typeof(p_body)<>'object' or length(p_body::text)>90000 or channel is null or channel not in ('counter','wholesale','web','pickup') then raise exception 'Venta inválida.'; end if;
  if bank is null or tender is null or bank<0 or tender<0 or bank<>trunc(bank) or tender<>trunc(tender)
    or greatest(bank,tender)>999999999999 then raise exception 'Revisá los importes del cobro.'; end if;
  if bank>0 then
    select a.id into bank_account from public.business_settings b join public.financial_accounts a on a.id=b.default_transfer_account_id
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
  primary_account:=case when cash>0 then cashier.cash_account_id else bank_account end;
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
  ticket:=jsonb_build_object('number',sale.sale_number,'at',now(),'cashier',cashier.full_name,'register',cash_name,
    'channel',channel,'customer',sale.customer_name_snapshot,'lines',coalesce(lines,jsonb_build_array(jsonb_build_object('name',sale.product_name_snapshot,'qty',sale.quantity,'subtotal',sale.product_sale_price))),
    'delivery',coalesce(sale.delivery_charged,0),'total',total,'cash',cash,'bank',bank,'tender',tender,'change',tender-cash);
  insert into commercial_private.register_receipts(request_id,session_id,cashier_id,sale_id,wholesale_customer_id,bank_movement_id,request_body,ticket)
    values(p_key,p_session,actor,sale.id,buyer.id,second_movement,p_body,ticket);
  return ticket;
end $$;

create or replace function public.admin_reverse_sale_income(p_sale_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare sale public.sales%rowtype; extra uuid;
begin
  if not public.is_admin() then raise exception 'Solo administradores activos.'; end if;
  select * into sale from public.sales where id=p_sale_id for update;
  if not found then raise exception 'Pedido inexistente.'; end if;
  if sale.financial_income_movement_id is null then return null; end if;
  select bank_movement_id into extra from commercial_private.register_receipts where sale_id=p_sale_id;
  if extra is not null then perform public.admin_reverse_financial_movement(extra,'Devolución del pago mixto'); end if;
  return public.admin_reverse_financial_movement(sale.financial_income_movement_id,'Devolucion venta '||p_sale_id::text);
end $$;

revoke all on function public.pos_find(uuid,text,text,boolean), public.pos_checkout(uuid,uuid,jsonb),public.pos_receipts(bigint) from public,anon;
grant execute on function public.pos_find(uuid,text,text,boolean), public.pos_checkout(uuid,uuid,jsonb),public.pos_receipts(bigint) to authenticated;
notify pgrst,'reload schema';
