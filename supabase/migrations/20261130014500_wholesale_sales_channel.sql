set local lock_timeout='4s';
alter table public.sales add column is_wholesale boolean not null default false;

CREATE OR REPLACE FUNCTION public.admin_save_sale_v2(p_sale_id uuid, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  wholesale_requested boolean := coalesce(p_payload->>'sale_type'='wholesale',false);
  line jsonb;
  agreed numeric;
  v_id uuid; v_account uuid; v_total numeric; v_cash numeric; v_existing public.sales%rowtype;
  v_method text := coalesce(p_payload->>'payment_method','cash');
  v_date date := coalesce(nullif(p_payload->>'operation_date','')::date,(now() at time zone 'America/Asuncion')::date);
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Solo administradores activos.'; end if;
  if v_method not in ('cash','transfer') then raise exception 'Selecciona efectivo o transferencia.'; end if;
  if p_sale_id is not null then
    select s.* into v_existing from public.sales s where s.id=p_sale_id for update;
    if not found then raise exception 'Pedido inexistente.'; end if;
    if v_existing.status is distinct from p_payload->>'expected_status' or v_existing.updated_at is distinct from nullif(p_payload->>'updated_at','')::timestamptz then
      raise exception 'El pedido cambio en otra ventana. Recarga antes de guardar.';
    end if;
  end if;
  if v_existing.is_wholesale and not wholesale_requested and not (p_payload ? 'commercial_channel') then
    raise exception 'Actualizá el portal para modificar una venta mayorista.';
  end if;
  if wholesale_requested then
    if p_payload->>'fulfillment_type' is distinct from 'pickup' then raise exception 'El canal mayorista requiere retiro en el local.'; end if;
    for line in select value from jsonb_array_elements(p_payload->'items') loop
      select p.trade_price into agreed from public.products p where p.id=(line->>'product_id')::uuid and p.internal_status='active' for share;
      if agreed is null or agreed is distinct from (line->>'unit_sale_price')::numeric then
        if not (coalesce(v_existing.is_wholesale,false) and exists(select 1 from public.sale_items i where i.sale_id=v_existing.id
          and i.product_id=(line->>'product_id')::uuid and i.unit_sale_price=(line->>'unit_sale_price')::numeric)) then
          raise exception 'Verificá el precio mayorista vigente del producto.'; end if;
      end if;
    end loop;
    p_payload:=p_payload || jsonb_build_object('sale_type','direct','reseller_id',null,'delivery_charged',0);
  end if;
  v_account := nullif(p_payload->>'financial_account_id','')::uuid;
  if v_account is null then
    select case when v_method='cash' then b.default_cash_account_id else b.default_transfer_account_id end into v_account from public.business_settings b where b.id;
  end if;
  perform a.id from public.financial_accounts a where a.id=v_account and a.is_active
    and a.account_type=case when v_method='cash' then 'cash' else 'bank' end for share;
  if not found then raise exception 'Configura o selecciona una cuenta activa para este medio de pago.'; end if;
  if p_payload->>'status'='cancelled' then
    v_id := public.admin_save_cancelled_sale(p_payload=>p_payload,p_sale_id=>p_sale_id);
  else
    v_id := public.admin_save_sale(
      p_sale_id=>p_sale_id,p_sale_type=>p_payload->>'sale_type',
      p_customer_id=>nullif(p_payload->>'customer_id','')::uuid,p_reseller_id=>nullif(p_payload->>'reseller_id','')::uuid,
      p_items=>p_payload->'items',p_status=>coalesce(p_payload->>'status','confirmed'),
      p_delivery_charged=>coalesce((p_payload->>'delivery_charged')::numeric,0),p_delivery_city=>p_payload->>'delivery_city',
      p_delivery_reference=>p_payload->>'delivery_reference',p_delivery_schedule=>p_payload->>'delivery_schedule',
      p_fulfillment_type=>p_payload->>'fulfillment_type',p_payment_method=>v_method,p_payment_timing=>p_payload->>'payment_timing',
      p_admin_notes=>p_payload->>'admin_notes',p_reseller_visible_notes=>p_payload->>'reseller_visible_notes',
      p_customer_name=>p_payload->>'customer_name',p_customer_phone=>p_payload->>'customer_phone',
      p_customer_document=>p_payload->>'customer_document',p_shipping_carrier_name=>p_payload->>'shipping_carrier_name');
  end if;
  select s.total_collected into v_total from public.sales s where s.id=v_id for update;
  v_cash := case when v_method='cash' then nullif(p_payload->>'cash_tendered_amount','')::numeric else null end;
  if v_cash is not null and (v_cash < v_total or v_cash='NaN'::numeric) then raise exception 'El efectivo recibido debe cubrir el total a cobrar.'; end if;
  update public.sales s set is_wholesale=wholesale_requested,operation_date=v_date,financial_account_id=v_account,cash_tendered_amount=v_cash where s.id=v_id;
  return v_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_search_sale_products_v2(p_search text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Solo administradores activos.'; end if;
  if length(btrim(coalesce(p_search,'')))<2 then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(q.row),'[]'::jsonb) into v_result from (
    select jsonb_build_object('id',p.id,'name',p.name,'brand',p.brand,'model',p.model,'main_image_url',p.main_image_url,
      'stock_quantity',p.stock_quantity,'reserved_stock_quantity',p.reserved_stock_quantity,
      'trade_price',p.trade_price,'suggested_price',p.suggested_price,'wholesale_price',p.wholesale_price,'cost_price',p.cost_price,
      'admin_details',jsonb_build_object('sku',d.sku,'retail_price',d.retail_price)) as row
    from public.products p left join public.product_admin_details d on d.product_id=p.id
    where not exists (
      select 1 from regexp_split_to_table(lower(left(btrim(p_search),120)),'\s+') word
      where strpos(lower(concat_ws(' ',p.name,p.brand,p.model,d.sku,
        (select string_agg(c.name,' ') from public.retail_product_categories pc join public.retail_categories c on c.id=pc.category_id where pc.product_id=p.id))),word)=0
    ) order by p.name,p.id limit 20
  ) q;
  return v_result;
end; $function$;

CREATE OR REPLACE FUNCTION public.get_admin_business_report(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_period text DEFAULT 'month'::text, p_details boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'America/Asuncion')::date;
  v_from date; v_to date; v_start timestamptz; v_end timestamptz;
  v_result jsonb;
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Solo administradores activos.'; end if;
  if p_period not in ('today','week','month','custom') or p_period is null then raise exception 'Periodo invalido.'; end if;
  v_from := case p_period when 'today' then v_today when 'week' then date_trunc('week', v_today::timestamp)::date
    when 'month' then date_trunc('month', v_today::timestamp)::date else p_from end;
  v_to := case when p_period = 'custom' then p_to else v_today end;
  if v_from is null or v_to is null or v_to < v_from or v_to - v_from > 366 then raise exception 'Selecciona un rango de hasta 367 dias.'; end if;
  v_start := v_from::timestamp at time zone 'America/Asuncion';
  v_end := (v_to + 1)::timestamp at time zone 'America/Asuncion';
  with delivered as materialized (
    select s.* from public.sales s where s.status = 'delivered_paid' and s.delivered_at >= v_start and s.delivered_at < v_end
  ), operational as materialized (
    select s.*, coalesce((select max(e.created_at) from public.sale_events e
      where e.sale_id = s.id and e.to_status = s.status and e.event_type in ('sale_created','status_changed')),
      case s.status when 'confirmed' then s.confirmed_at when 'out_for_delivery' then s.dispatched_at else s.cancelled_at end) state_at
    from public.sales s where s.status in ('confirmed','out_for_delivery','cancelled')
  ), cancelled as materialized (
    select s.* from operational s where s.status = 'cancelled' and s.state_at >= v_start and s.state_at < v_end
  ), channels as (
    select c.kind, count(s.id) delivered_count, coalesce(sum(s.total_collected),0) revenue,
      coalesce(sum(s.camaraza_net_profit),0) operating_profit, coalesce(sum(s.reseller_commission),0) commissions_generated
    from (values ('direct'),('reseller'),('wholesale')) c(kind) left join delivered s on (case when s.is_wholesale then 'wholesale' else s.sale_type end) = c.kind group by c.kind
  ), days as (
    select (v_from + n.i) business_date, count(s.id) delivered_count
    from generate_series(0, v_to - v_from) n(i)
    left join delivered s on (s.delivered_at at time zone 'America/Asuncion')::date = v_from + n.i group by n.i
  ), costs as (
    select coalesce(sum(e.amount),0) amount from public.expenses e where e.status = 'confirmed' and e.expense_date between v_from and v_to
  ), manual_costs as (
    select coalesce(sum(m.amount),0) amount from public.financial_movements m
    where m.movement_type = 'manual_expense' and m.direction = 'expense' and not m.is_reversal
      and m.occurred_at >= v_start and m.occurred_at < v_end
      and not exists (select 1 from public.financial_movements r where r.reversed_movement_id = m.id)
  ), product_totals as (
    select i.product_id, max(i.product_name_snapshot) name, sum(i.quantity) units,
      sum(i.line_subtotal) revenue, sum(i.line_subtotal - i.line_cost_total - i.line_commission_total) profit
    from public.sale_items i join delivered s on s.id = i.sale_id group by i.product_id
  ), product_30 as (
    select i.product_id, sum(i.quantity) units_30 from public.sale_items i join public.sales s on s.id = i.sale_id
    where s.status = 'delivered_paid'
      and s.delivered_at >= (v_today - 29)::timestamp at time zone 'America/Asuncion'
      and s.delivered_at < (v_today + 1)::timestamp at time zone 'America/Asuncion' group by i.product_id
  ), product_rows as (
    select p.id, p.name, coalesce(t.units,0) units, coalesce(t.revenue,0) revenue, coalesce(t.profit,0) profit,
      p.available_stock_quantity stock, coalesce(r.units_30,0) units_30
    from public.products p left join product_totals t on t.product_id = p.id left join product_30 r on r.product_id = p.id
    where t.product_id is not null or r.product_id is not null
  )
  select jsonb_build_object(
    'date_from', v_from, 'date_to', v_to, 'business_date', v_today,
    'delivered_count', (select count(*) from delivered),
    'created_count', (select count(*) from public.sales s where s.created_at >= v_start and s.created_at < v_end),
    'coordinated_count', (select count(*) from operational s where s.status = 'confirmed' and s.state_at >= v_start and s.state_at < v_end),
    'out_for_delivery_count', (select count(*) from operational s where s.status = 'out_for_delivery' and s.state_at >= v_start and s.state_at < v_end),
    'cancelled_count', (select count(*) from cancelled),
    'cancellation_rate', coalesce(round(100.0 * (select count(*) from cancelled) / nullif((select count(*) from cancelled) + (select count(*) from delivered),0),2),0),
    'revenue', (select coalesce(sum(s.total_collected),0) from delivered s),
    'operating_profit', (select coalesce(sum(s.camaraza_net_profit),0) from delivered s),
    'expenses', (select c.amount + m.amount from costs c cross join manual_costs m),
    'net_profit', (select coalesce(sum(s.camaraza_net_profit),0) from delivered s) - (select c.amount + m.amount from costs c cross join manual_costs m),
    'commissions_generated', (select coalesce(sum(s.reseller_commission),0) from delivered s where s.sale_type = 'reseller'),
    'units_sold', (select coalesce(sum(i.quantity),0) from public.sale_items i join delivered s on s.id = i.sale_id),
    'cash_income', (select coalesce(sum(m.amount),0) from public.financial_movements m where m.direction = 'income' and m.movement_type not in ('transfer_in','opening_balance') and m.occurred_at >= v_start and m.occurred_at < v_end),
    'cash_expense', (select coalesce(sum(m.amount),0) from public.financial_movements m where m.direction = 'expense' and m.movement_type <> 'transfer_out' and m.occurred_at >= v_start and m.occurred_at < v_end),
    'resellers', case when p_details then (select coalesce(jsonb_agg(to_jsonb(r) order by r.delivered_count desc),'[]') from (
      select p.id, p.full_name name, count(s.id) delivered_count, sum(s.total_collected) revenue, sum(s.reseller_commission) commission
      from delivered s join public.profiles p on p.id = s.reseller_id where s.sale_type = 'reseller' group by p.id, p.full_name
    ) r) else '[]'::jsonb end,
    'channels', (select coalesce(jsonb_agg(to_jsonb(c) order by c.kind),'[]') from channels c),
    'days', (select coalesce(jsonb_agg(to_jsonb(d) order by d.business_date),'[]') from days d),
    'products', case when p_details then (select coalesce(jsonb_agg(to_jsonb(p) order by p.units desc, p.name),'[]') from product_rows p) else '[]'::jsonb end,
    'cancellation_reasons', (select coalesce(jsonb_agg(to_jsonb(r) order by r.count desc),'[]') from (
      select coalesce(c.cancellation_reason,'historical_unknown') reason, count(*) count from cancelled c group by c.cancellation_reason
    ) r)
  ) into v_result;
  return v_result || jsonb_build_object('potential_count', (v_result->>'delivered_count')::bigint + (v_result->>'coordinated_count')::bigint + (v_result->>'out_for_delivery_count')::bigint);
end;
$function$;
notify pgrst,'reload schema';
