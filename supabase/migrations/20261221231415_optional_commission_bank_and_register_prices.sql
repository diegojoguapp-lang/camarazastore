-- Optional recipient details for manual commission payments. Keep source accounts,
-- eligibility, payment dates, review checks and financial posting mandatory.
CREATE OR REPLACE FUNCTION public.create_commission_payment(p_batch_id uuid, p_reseller_id uuid, p_sale_ids uuid[], p_adjustments numeric DEFAULT 0, p_discounts numeric DEFAULT 0, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment_id uuid;
  v_batch public.commission_batches%rowtype;
  v_expected_count integer;
  v_valid_count integer;
  v_gross numeric(14,2);
  v_bank public.bank_accounts%rowtype;
  v_adjustment record;
  v_manual_adjustments numeric(14,2) := greatest(coalesce(p_adjustments, 0), 0);
  v_discounts numeric(14,2) := greatest(coalesce(p_discounts, 0), 0);
  v_adjustments_to_apply numeric(14,2) := 0;
  v_remaining_capacity numeric(14,2);
  v_apply_amount numeric(14,2);
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then
    raise exception 'Only active admins can create commission payments';
  end if;

  if p_sale_ids is null or cardinality(p_sale_ids) = 0 then
    raise exception 'At least one sale is required';
  end if;

  select *
  into v_batch
  from public.commission_batches b
  where b.id = p_batch_id
  for update;

  if v_batch.id is null then
    raise exception 'Commission batch not found';
  end if;

  if v_batch.status in ('paid', 'cancelled') then
    raise exception 'This commission batch does not accept new payments';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_reseller_id
      and p.role = 'reseller'
  ) then
    raise exception 'Reseller profile is required';
  end if;

  select *
  into v_bank
  from public.bank_accounts b
  where b.reseller_id = p_reseller_id
    and b.is_primary = true
  limit 1;

  -- No bank on file: keep the snapshot columns NULL. Never invent a recipient.

  select count(distinct sale_id)
  into v_expected_count
  from unnest(p_sale_ids) as sale_id;

  select count(*), coalesce(sum(s.reseller_commission), 0)
  into v_valid_count, v_gross
  from public.sales s
  join public.profiles p on p.id = s.reseller_id and p.role = 'reseller'
  where s.id = any(p_sale_ids)
    and s.reseller_id = p_reseller_id
    and s.sale_type = 'reseller'
    and s.status = 'delivered_paid'
    and coalesce(s.commission_paid, false) = false
    and (s.delivered_at at time zone 'America/Asuncion')::date >= v_batch.period_start
    and (s.delivered_at at time zone 'America/Asuncion')::date <= v_batch.period_end
    and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
    and not exists (
      select 1
      from public.commission_payment_items item
      join public.commission_payments payment on payment.id = item.payment_id
      where item.sale_id = s.id
        and payment.status <> 'cancelled'
    );

  if v_valid_count <> v_expected_count then
    raise exception 'One or more sales are not eligible for this commission payment';
  end if;

  v_remaining_capacity := greatest(v_gross + v_manual_adjustments - v_discounts, 0);

  for v_adjustment in
    select *
    from public.commission_adjustments a
    where a.reseller_id = p_reseller_id
      and a.status = 'pending'
      and a.remaining_amount < 0
    order by a.created_at asc, a.id asc
    for update
  loop
    exit when v_remaining_capacity <= 0;
    v_apply_amount := -least(abs(v_adjustment.remaining_amount), v_remaining_capacity);
    v_adjustments_to_apply := v_adjustments_to_apply + v_apply_amount;
    v_remaining_capacity := v_remaining_capacity + v_apply_amount;
  end loop;

  insert into public.commission_payments (
    batch_id,
    reseller_id,
    bank_name_snapshot,
    bank_alias_snapshot,
    bank_holder_snapshot,
    bank_document_snapshot,
    gross_commission,
    adjustments,
    discounts,
    net_paid,
    status,
    created_by,
    notes
  )
  values (
    p_batch_id,
    p_reseller_id,
    v_bank.bank_name,
    v_bank.bank_alias,
    v_bank.bank_holder,
    v_bank.bank_document,
    v_gross,
    v_manual_adjustments,
    v_discounts + abs(v_adjustments_to_apply),
    greatest(v_gross + v_manual_adjustments + v_adjustments_to_apply - v_discounts, 0),
    'pending',
    auth.uid(),
    nullif(btrim(p_notes), '')
  )
  returning id into v_payment_id;

  insert into public.commission_payment_items (payment_id, sale_id, commission_amount_snapshot)
  select v_payment_id, s.id, s.reseller_commission
  from public.sales s
  where s.id = any(p_sale_ids)
  order by s.delivered_at, s.id;

  v_remaining_capacity := greatest(v_gross + v_manual_adjustments - v_discounts, 0);
  for v_adjustment in
    select *
    from public.commission_adjustments a
    where a.reseller_id = p_reseller_id
      and a.status = 'pending'
      and a.remaining_amount < 0
    order by a.created_at asc, a.id asc
    for update
  loop
    exit when v_remaining_capacity <= 0;
    v_apply_amount := -least(abs(v_adjustment.remaining_amount), v_remaining_capacity);

    insert into public.commission_payment_adjustments (payment_id, adjustment_id, amount_applied)
    values (v_payment_id, v_adjustment.id, v_apply_amount);

    update public.commission_adjustments a
    set remaining_amount = a.remaining_amount - v_apply_amount,
        status = case when a.remaining_amount - v_apply_amount = 0 then 'applied' else 'pending' end,
        updated_at = now()
    where a.id = v_adjustment.id;

    v_remaining_capacity := v_remaining_capacity + v_apply_amount;
  end loop;

  perform public.recalculate_commission_batch_status(p_batch_id);

  return v_payment_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_create_commission_payments_bulk(p_batch_id uuid, p_reseller_ids uuid[], p_payment_date date, p_payment_method text DEFAULT NULL::text, p_voucher_url text DEFAULT NULL::text, p_voucher_number text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_financial_account_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(payment_id uuid, reseller_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reseller_id uuid;
  v_sale_ids uuid[];
  v_payment_id uuid;
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then
    raise exception 'Only active admins can pay commissions';
  end if;
  if p_financial_account_id is null then
    raise exception 'Selecciona una cuenta financiera para pagar comisiones.';
  end if;
  if p_reseller_ids is null or cardinality(p_reseller_ids) = 0 then
    raise exception 'Select at least one reseller';
  end if;
  if exists (
    select 1
    from unnest(p_reseller_ids) as selected_reseller(reseller_id)
    left join public.profiles p on p.id = selected_reseller.reseller_id and p.role = 'reseller'
    where p.id is null
  ) then
    raise exception 'Seleccioná revendedores válidos.';
  end if;

  for v_reseller_id in select distinct selected_reseller.reseller_id from unnest(p_reseller_ids) as selected_reseller(reseller_id)
  loop
    select array_agg(s.id order by s.delivered_at, s.id)
    into v_sale_ids
    from public.admin_get_commission_batch_sales(p_batch_id, v_reseller_id) s;

    if v_sale_ids is not null and cardinality(v_sale_ids) > 0 then
      v_payment_id := public.create_commission_payment(p_batch_id, v_reseller_id, v_sale_ids, 0, 0, p_notes);
      perform public.mark_commission_payment_paid(v_payment_id, p_payment_date, p_payment_method, p_voucher_url, p_voucher_number, p_notes, p_financial_account_id);
      payment_id := v_payment_id;
      reseller_id := v_reseller_id;
      return next;
    end if;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_commission_batch_overview(p_batch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(batch_id uuid, period_start date, period_end date, payment_day date, batch_status text, reseller_id uuid, reseller_code text, reseller_name text, reseller_email text, reseller_phone text, sales_count bigint, gross_commission numeric, pending_adjustments numeric, net_commission numeric, has_bank_account boolean, can_pay boolean, reason text, is_current_period boolean, is_payable_today boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'America/Asuncion')::date;
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) then
    raise exception 'Only active admins can view commission overview';
  end if;

  perform public.admin_ensure_commission_batches();

  return query
  with current_period as (
    select * from public.current_commission_period_py()
  ),
  eligible_sales as (
    select
      b.id as batch_id,
      s.reseller_id,
      count(*) as sales_count,
      coalesce(sum(s.reseller_commission), 0) as gross_commission
    from public.commission_batches b
    join public.sales s on s.sale_type = 'reseller'
      and s.status = 'delivered_paid'
      and coalesce(s.commission_paid, false) = false
      and s.delivered_at is not null
      and (s.delivered_at at time zone 'America/Asuncion')::date >= b.period_start
      and (s.delivered_at at time zone 'America/Asuncion')::date <= b.period_end
      and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
    join public.profiles pr on pr.id = s.reseller_id and pr.role = 'reseller'
    where (p_batch_id is null or b.id = p_batch_id)
      and not exists (
        select 1
        from public.commission_payment_items item
        join public.commission_payments payment on payment.id = item.payment_id
        where item.sale_id = s.id
          and payment.status <> 'cancelled'
      )
    group by b.id, s.reseller_id
  ),
  adjustments as (
    select
      a.reseller_id,
      coalesce(sum(a.remaining_amount), 0) as pending_adjustments
    from public.commission_adjustments a
    where a.status = 'pending'
    group by a.reseller_id
  )
  select
    b.id,
    b.period_start,
    b.period_end,
    b.payment_day,
    b.status,
    e.reseller_id,
    p.reseller_code,
    p.full_name,
    p.email,
    p.phone,
    e.sales_count,
    e.gross_commission,
    coalesce(a.pending_adjustments, 0),
    greatest(e.gross_commission + coalesce(a.pending_adjustments, 0), 0),
    ba.id is not null,
    greatest(e.gross_commission + coalesce(a.pending_adjustments, 0), 0) > 0
      and v_today >= b.payment_day,
    case
      when v_today < b.payment_day then 'Todavia no es dia de pago'
      when greatest(e.gross_commission + coalesce(a.pending_adjustments, 0), 0) <= 0 then 'El neto queda en cero por ajustes pendientes'
      else 'Listo para pagar'
    end,
    exists (select 1 from current_period cp where cp.period_start = b.period_start),
    v_today >= b.payment_day
  from eligible_sales e
  join public.commission_batches b on b.id = e.batch_id
  join public.profiles p on p.id = e.reseller_id
  left join public.bank_accounts ba on ba.reseller_id = e.reseller_id and ba.is_primary = true
  left join adjustments a on a.reseller_id = e.reseller_id
  order by b.period_start desc, p.full_name asc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_pay_weekly_commission(p_week date, p_reseller uuid, p_review text, p_expected numeric, p_account uuid, p_method text, p_reference text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  b public.commission_batches%rowtype;
  payment public.commission_payments%rowtype;
  today date := (now() at time zone 'America/Asuncion')::date;
  current_ids uuid[];
  new_payment uuid;
  reviewed jsonb;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'Se requiere administración.'; end if;
  if p_week is null or extract(isodow from p_week)<>1 or p_reseller is null or p_expected is null or p_expected<0
     or p_account is null or p_method is null or p_method not in ('transferencia','efectivo') then
    raise exception 'Revisá la semana, el importe y la cuenta de salida.';
  end if;
  select * into b from public.commission_batches where period_start=p_week and period_end=public.commission_week_end(p_week) for update;
  if b.id is null then
    insert into public.commission_batches(period_start,period_end,payment_day,status,created_by)
      values(p_week,public.commission_week_end(p_week),public.commission_payment_due(p_week),'draft',auth.uid())
      on conflict (period_start,period_end) do nothing;
    select * into strict b from public.commission_batches where period_start=p_week and period_end=public.commission_week_end(p_week) for update;
  end if;
  if today<b.payment_day or b.status='cancelled' then raise exception 'El período todavía no admite este pago.'; end if;
  -- The batch lock serializes checkouts. The existing posting function takes
  -- the payment row lock under its own restricted privileges.
  select * into payment from public.commission_payments where batch_id=b.id and reseller_id=p_reseller and status='pending';
  reviewed := public.admin_commission_week(p_week,p_reseller);
  if reviewed->>'review' is distinct from p_review or payment.id is distinct from (reviewed->>'prepared_id')::uuid then
    raise exception 'Cambió la liquidación. Actualizá el detalle antes de confirmar.';
  end if;

  if payment.id is null then
    select array_agg(s.id order by s.id) into current_ids from public.admin_get_commission_batch_sales(b.id,p_reseller) s;
    if current_ids is null or current_ids is distinct from (select array_agg(distinct (line->>'sale_id')::uuid order by (line->>'sale_id')::uuid)
        from jsonb_array_elements(reviewed->'lines') line where line->>'state'='available') then
      raise exception 'Las ventas cambiaron. Actualizá el detalle antes de confirmar.';
    end if;
    -- Older batches can say paid even though an unreserved sale is still due.
    if b.status='paid' then update public.commission_batches set status='ready' where id=b.id; end if;
    new_payment := public.create_commission_payment(b.id,p_reseller,current_ids,0,0,null);
    select * into strict payment from public.commission_payments where id=new_payment;
  end if;
  -- No account on file is JSON null before preparation, four null fields afterwards.
  -- Keep the snapshot comparison for changes between review and payment.
  if payment.net_paid is distinct from p_expected or
     coalesce(nullif(reviewed->'recipient','null'::jsonb),'[null,null,null,null]'::jsonb) is distinct from
     jsonb_build_array(payment.bank_name_snapshot,payment.bank_alias_snapshot,payment.bank_holder_snapshot,payment.bank_document_snapshot) then
    raise exception 'El importe o la cuenta de destino cambió. Actualizá el detalle antes de confirmar.';
  end if;
  return public.mark_commission_payment_paid(payment.id,today,p_method,null,nullif(btrim(p_reference),''),null,p_account);
end $function$;

revoke execute on function public.create_commission_payment(uuid,uuid,uuid[],numeric,numeric,text),
  public.admin_create_commission_payments_bulk(uuid,uuid[],date,text,text,text,text,uuid),
  public.admin_get_commission_batch_overview(uuid) from public,anon;

-- Manual unit price on new sales only. The immutable receipt keeps the request,
-- original price, final price, operator and session. Pickups use their existing sale.
CREATE OR REPLACE FUNCTION commercial_private.register_checkout(p_session uuid, p_key uuid, p_body jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=auth.uid(); operator_turn record;
  seller_id uuid; unit_gain numeric;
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
  if p_body is null or jsonb_typeof(p_body)<>'object' or length(p_body::text)>90000 or channel is null or channel not in ('counter','wholesale','web','pickup','reseller') then raise exception 'Venta inválida.'; end if;
  if bank is null or tender is null or bank<0 or tender<0 or bank<>trunc(bank) or tender<>trunc(tender)
    or greatest(bank,tender)>999999999999 then raise exception 'Revisá los importes del cobro.'; end if;
  if bank>0 then
    select a.id,a.name into bank_account,bank_name from public.business_settings b join public.financial_accounts a on a.id=b.default_transfer_account_id
    where b.id and a.is_active and a.account_type='bank' for share of a;
    if not found then raise exception 'Administración debe configurar la cuenta de transferencias.'; end if;
    -- Older terminals identified the transfer by its bank reference.
    if nullif(btrim(p_body->>'reference'),'') is null then
      if nullif(btrim(p_body->>'payer'),'') is null then raise exception 'Ingresá el nombre del cliente o titular de la cuenta.'; end if;
      if nullif(btrim(p_body->>'confirmed_at'),'') is null then raise exception 'Confirmá la recepción de la transferencia.'; end if;
    end if;
  end if;
  if channel='pickup' then
    select * into sale from public.sales s where s.sale_number=(p_body->>'order')::bigint and s.fulfillment_type='pickup' for update;
    if not found or sale.status not in ('confirmed','preparing') or sale.financial_income_movement_id is not null
       or coalesce(sale.amount_received,0)>0 or sale.payment_timing='prepaid' then raise exception 'El pedido no está disponible para cobro completo.'; end if;
    -- Recheck the selected contents under the sale lock. Older terminals have no revision.
    if p_body ? 'pickupRevision' and (p_body->>'pickupRevision') is distinct from
      (commercial_private.register_pickup_detail(p_session,sale.sale_number)->>'revision') then
      raise exception 'El pedido cambió. Volvé a elegirlo antes de cobrar.';
    end if;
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
    elsif channel='reseller' then
      if p_body->>'order' is not null then raise exception 'Para un pedido existente usá Cobrar pedido.'; end if;
      select id into seller_id from public.profiles
      where id=(p_body->>'reseller')::uuid and role='reseller' and is_active for share;
      if not found then raise exception 'Elegí un revendedor activo.'; end if;
      if client_name is null or length(client_name)>180 then raise exception 'Ingresá el nombre del cliente.'; end if;
    end if;
    insert into public.sales(sale_type,reseller_id,is_wholesale,register_origin,customer_name_snapshot,product_name_snapshot,status,created_by,fulfillment_type,payment_timing,operation_date)
    values(case when channel='reseller' then 'reseller' else 'direct' end,seller_id,channel='wholesale',case when channel='web' then 'web' else 'counter' end,left(coalesce(client_name,'Consumidor final'),180),'Venta de caja','confirmed',actor,'pickup','on_delivery',(now() at time zone 'America/Asuncion')::date)
    returning * into sale;
    for line in select p.id,p.name,p.model,p.cost_price,p.stock_quantity,p.reserved_stock_quantity,p.trade_price,
        p.wholesale_price,d.publish_to_resellers,d.sku,d.retail_price,d.track_inventory,d.publish_to_retail,i.qty,i.quoted,i.catalog_price,i.base,i.ord
      from jsonb_to_recordset(p_body->'items') as i(id uuid,qty integer,quoted numeric,catalog_price numeric,base numeric,ord integer)
      join public.products p on p.id=i.id join public.product_admin_details d on d.product_id=p.id
      where p.internal_status='active' order by p.id for update of p,d
    loop
      count_lines:=count_lines+1;
      unit_gain:=0;
      if channel='reseller' then
        if line.publish_to_resellers is not true or line.wholesale_price is null or line.wholesale_price<=0
          or line.wholesale_price is distinct from line.base or line.quoted is null or line.quoted<line.wholesale_price
          or line.quoted<>trunc(line.quoted) or line.quoted>999999999999 then
          raise exception 'Revisá el precio de reventa de %. Si cambió la base, volvé a agregar el producto.',line.name;
        end if;
        price:=line.quoted;
        unit_gain:=price-line.wholesale_price;
      else
        -- Only explicit per-sale overrides carry the scanned catalog price.
        -- Recheck the original under lock, including for restored/older carts.
        price:=case when channel='wholesale' then line.trade_price else line.retail_price end;
        if price is null or price<=0 or price is distinct from coalesce(line.catalog_price,line.quoted)
           or (channel='web' and line.publish_to_retail is not true) then
          raise exception 'Cambió el precio o la disponibilidad. Volvé a escanear el producto.';
        end if;
        price:=line.quoted;
      end if;
      if line.qty is null or line.qty not between 1 and 9999 or price is null or price<=0
         or price<>trunc(price) or price>999999999999 then
        raise exception 'Revisá la cantidad y el precio por unidad de %.',line.name;
      end if;
      if line.track_inventory and coalesce(line.stock_quantity,0)-coalesce(line.reserved_stock_quantity,0)<line.qty then raise exception 'Stock insuficiente para %.',line.name; end if;
      total:=total+price*line.qty;
      if total>999999999999 then raise exception 'El total supera el límite de cobro.'; end if;
      insert into public.sale_items(sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,quantity,unit_sale_price,
          unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order,source_type)
        values(sale.id,line.id,line.name,line.model,line.sku,line.qty,price,coalesce(line.cost_price,0),unit_gain,price*line.qty,coalesce(line.cost_price,0)*line.qty,unit_gain*line.qty,coalesce(line.ord,count_lines-1),'manual')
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
    slip:=jsonb_strip_nulls(jsonb_build_object('bank',bank_name,'amount',bank,'at',coalesce(nullif(p_body->>'confirmed_at','')::timestamptz,now()),
      'payer',left(coalesce(nullif(btrim(p_body->>'payer'),''),sale.customer_name_snapshot),180),'reference',left(nullif(btrim(p_body->>'reference'),''),120)));
    if (slip->>'at')::timestamptz > clock_timestamp()+interval '5 minutes' then raise exception 'La hora de recepción está en el futuro.'; end if;
    ticket:=ticket||jsonb_build_object('transfer_slip',slip);
  end if;
  insert into commercial_private.register_receipts(request_id,session_id,cashier_id,sale_id,wholesale_customer_id,bank_movement_id,request_body,ticket)
    values(p_key,p_session,actor,sale.id,buyer.id,second_movement,p_body,ticket);
  return ticket;
end $function$;
