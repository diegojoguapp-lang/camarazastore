-- Separate rehearsal records. No triggers, writes to sales, fiscal numbering or transmission.
create schema if not exists billing;
revoke all on schema billing from public, anon, authenticated;
create table billing.settings (
  singleton boolean primary key default true check (singleton),
  issuer jsonb not null default '{}',
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into billing.settings default values;
create table billing.product_rates (
  product_id uuid primary key references public.products(id) on delete cascade,
  rate smallint not null check(rate in (0,5,10)),
  updated_by uuid not null, updated_at timestamptz not null default now()
);
create table billing.buyers (
  sale_id uuid primary key references public.sales(id) on delete cascade,
  buyer jsonb not null, updated_by uuid not null, updated_at timestamptz not null default now()
);
create table billing.previews (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null unique references public.sales(id),
  snapshot jsonb not null,
  created_by uuid not null, created_at timestamptz not null default now()
);
create table billing.adjustments (
  id uuid primary key default gen_random_uuid(),
  preview_id uuid not null unique references billing.previews(id),
  kind text not null check(kind in ('credit','void')),
  reason text not null check(length(reason) between 4 and 250),
  created_by uuid not null, created_at timestamptz not null default now()
);
revoke all on all tables in schema billing from public,anon,authenticated;
alter table billing.settings enable row level security;
alter table billing.product_rates enable row level security;
alter table billing.buyers enable row level security;
alter table billing.previews enable row level security;
alter table billing.adjustments enable row level security;

-- Use the original charged prices. Store a frozen copy on preview, separate from the editable catalog.
create function billing.sale_lines(s public.sales)
returns jsonb language sql stable security invoker set search_path='' as $$
  with lines as (
    select i.product_id, i.product_name_snapshot as name, i.quantity as qty,
      i.unit_sale_price as price, i.line_subtotal as amount, i.sort_order, i.id::text as ident
    from public.sale_items i where i.sale_id=s.id
    union all
    select s.product_id,s.product_name_snapshot,s.quantity,s.product_sale_price/nullif(s.quantity,0),
      s.product_sale_price,0,'legacy' where not exists(select 1 from public.sale_items i where i.sale_id=s.id)
    union all
    select null,'Envío',1,s.delivery_charged,s.delivery_charged,2147483647,'delivery' where s.delivery_charged>0
  )
  select jsonb_agg(jsonb_build_object('item',l.ident,'name',l.name,'qty',l.qty,'price',l.price,
    'amount',l.amount,'rate',r.rate) order by l.sort_order,l.ident)
  from lines l left join billing.product_rates r on r.product_id=l.product_id
$$;

create function billing.check_buyer(j jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  t text:=coalesce(j->>'type',''); n text:=btrim(coalesce(j->>'name',''));
  d text:=btrim(coalesce(j->>'document','')); e text:=btrim(coalesce(j->>'email',''));
begin
  if t not in ('ci','ruc') or length(n) not between 2 and 150 or
     (t='ci' and d !~ '^[0-9]{3,12}$') or (t='ruc' and d !~ '^[0-9]{5,8}-[0-9]$') or
     length(e)>180 or (e<>'' and e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'Revisá el nombre, el documento y el correo.';
  end if;
  return jsonb_build_object('type',t,'document',d,'name',n,'email',e);
end $$;

create function storefront.billing_desk(action text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); staff text; s public.sales%rowtype;
  issuer jsonb; buyer jsonb; lines jsonb; doc billing.previews%rowtype;
  adj billing.adjustments%rowtype; result jsonb; selection uuid[];
  branch text; point text; value jsonb; channel text; base_date date;
  expected numeric; assessed jsonb; per_line jsonb; a numeric; idx int:=0;
  total5 numeric:=0; total10 numeric:=0; exempt numeric:=0; taxable5 numeric:=0; taxable10 numeric:=0;
begin
  select p.role into staff from public.profiles p where p.id=actor and p.is_active;
  if staff is null or staff not in ('admin','web_sales','cashier') or action is null or payload is null
      or jsonb_typeof(payload)<>'object' or length(payload::text)>65000 then raise exception 'Acceso no autorizado.'; end if;
  select b.issuer into issuer from billing.settings b;
  if staff='admin' then
    if action='settings' then return issuer; end if;
    if action='configure' then
      buyer:=billing.check_buyer(payload);
      branch:=btrim(payload->>'branch'); point:=btrim(payload->>'point');
      if buyer->>'type'<>'ruc' or coalesce(branch,'') !~ '^[0-9]{3}$' or branch='000'
         or coalesce(point,'') !~ '^[0-9]{3}$' or point='000' or length(btrim(coalesce(payload->>'address',''))) not between 4 and 200
         then raise exception 'Completá los datos del emisor y los códigos de tres dígitos.'; end if;
      issuer:=buyer||jsonb_build_object('address',btrim(payload->>'address'),'branch',branch,'point',point);
      update billing.settings set issuer=buyer||jsonb_build_object('address',btrim(payload->>'address'),'branch',branch,'point',point),
        updated_by=actor,updated_at=clock_timestamp();
      return issuer;
    end if;
    if action='rates' then
      select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'model',p.model,'rate',r.rate) order by p.name,p.id),'[]')
        into result from public.products p left join billing.product_rates r on r.product_id=p.id;
      return result;
    end if;
    if action='assign' then
      select array_agg(distinct x::uuid) into selection from jsonb_array_elements_text(payload->'ids') x;
      if coalesce(cardinality(selection),0) not between 1 and 500 or coalesce(payload->>'rate','') not in ('0','5','10','unset')
        then raise exception 'Revisá los productos y el tratamiento de IVA.'; end if;
      if payload->>'rate'='unset' then delete from billing.product_rates where product_id=any(selection);
      else
        insert into billing.product_rates(product_id,rate,updated_by)
        select unnest(selection),(payload->>'rate')::smallint,actor
        on conflict(product_id) do update set rate=excluded.rate,updated_by=actor,updated_at=clock_timestamp();
      end if;
      return jsonb_build_object('count',cardinality(selection));
    end if;
    if action='lookup' then
      select b.buyer into result from billing.buyers b where b.buyer->>'document'=payload->>'document'
        and b.buyer->>'type'=payload->>'type' order by b.updated_at desc limit 1;
      return coalesce(result,'{}');
    end if;
    if action='list' then
      base_date:=date_trunc('month',(payload->>'month'||'-01')::date)::date;
      if base_date is null then raise exception 'Seleccioná el mes.'; end if;
      select coalesce(jsonb_agg(jsonb_build_object(
        'number',v.sale_number,'name',coalesce(d.snapshot#>>'{buyer,name}',b.buyer->>'name',v.customer_name_snapshot,'Consumidor final'),
        'date',v.paid_at,'channel',case when v.sale_type='reseller' then 'Reventa' when v.is_wholesale then 'Mayorista' else 'Cliente final' end,
        'status',coalesce(j.kind,case when d.id is null then 'todo' else 'preview' end),
        'saleStatus',v.status,'total',coalesce((d.snapshot->>'total')::numeric,v.total_collected),
        'vat',d.snapshot->'vat','ref',d.id,'adjustedAt',j.created_at,'createdAt',d.created_at
      ) order by v.paid_at desc,v.sale_number desc),'[]') into result
      from public.sales v left join billing.buyers b on b.sale_id=v.id left join billing.previews d on d.sale_id=v.id
      left join billing.adjustments j on j.preview_id=d.id
      where v.paid_at >= (base_date::timestamp at time zone 'America/Asuncion')
        and v.paid_at < ((base_date+interval '1 month') at time zone 'America/Asuncion')
        and (v.status='delivered_paid' or d.id is not null);
      return result;
    end if;
  end if;

  if action not in ('read','buyer','simulate','credit','void') then raise exception 'Acceso no autorizado.'; end if;
  select * into s from public.sales where sale_number=(payload->>'number')::bigint;
  if not found or not (
    staff='admin' or
    (staff='cashier' and exists(select 1 from commercial_private.register_receipts r where r.sale_id=s.id and r.cashier_id=actor)) or
    (staff='web_sales' and s.status='confirmed' and exists(select 1 from commercial_private.web_pickups w join commercial_private.web_sales_access() t on w.team=t.team where w.sale_id=s.id))
  ) then raise exception 'Pedido no disponible.'; end if;
  if action<>'read' then
    perform pg_advisory_xact_lock(hashtextextended('billing:'||s.id::text,0));
    select v.* into strict s from public.sales v where v.id=s.id for share;
  end if;
  select * into doc from billing.previews where sale_id=s.id;
  if action in ('credit','void') then
    if staff<>'admin' or doc.id is null or doc.id is distinct from (payload->>'id')::uuid
      or length(btrim(coalesce(payload->>'reason',''))) not between 4 and 250 then raise exception 'Verificá el comprobante y el motivo.'; end if;
    insert into billing.adjustments(preview_id,kind,reason,created_by)
      values(doc.id,action,btrim(payload->>'reason'),actor) on conflict(preview_id) do nothing;
  end if;
  if doc.id is not null then
    select * into adj from billing.adjustments where preview_id=doc.id;
    return doc.snapshot||jsonb_build_object('id',doc.id,'createdAt',doc.created_at,'adjustment',adj.kind,'reason',adj.reason,
       'adjustedAt',adj.created_at,'adjustmentId',adj.id,'saleStatus',s.status,'admin',staff='admin');
  end if;
  channel:=case when s.sale_type='reseller' then 'Reventa' when s.is_wholesale then 'Mayorista' else 'Cliente final' end;
  lines:=billing.sale_lines(s);
  select b.buyer into buyer from billing.buyers b where b.sale_id=s.id;
  result:=jsonb_build_object('number',s.sale_number,'buyer',coalesce(buyer,jsonb_build_object('name',coalesce(s.customer_name_snapshot,''))),
    'channel',channel,'date',s.paid_at,'total',s.total_collected,'items',lines,'issuer',issuer,'saleStatus',s.status,
    'canSimulate',staff in ('admin','cashier') and s.status='delivered_paid' and s.paid_at is not null,
    'admin',staff='admin','method',case when s.register_transfer_amount>0 and s.register_transfer_amount<s.total_collected
      then 'mixed' else s.payment_method::text end);
  if action='read' then return result; end if;
  if s.status in ('cancelled','returned') or (staff='web_sales' and s.status<>'confirmed') then raise exception 'El pedido ya no admite cambios.'; end if;
  buyer:=billing.check_buyer(payload->'buyer');
  insert into billing.buyers(sale_id,buyer,updated_by) values(s.id,buyer,actor)
    on conflict(sale_id) do update set buyer=excluded.buyer,updated_by=actor,updated_at=clock_timestamp();
  result:=result||jsonb_build_object('buyer',buyer);
  if action='buyer' then return result; end if;
  if action<>'simulate' or staff not in ('admin','cashier') or s.status is distinct from 'delivered_paid' or s.paid_at is null
    then raise exception 'Solo se pueden simular ventas cobradas.'; end if;
  if channel='Reventa' and (payload->>'verifyRetail') is distinct from 'true'
    then raise exception 'Revisá el destinatario y el total de la reventa.'; end if;
  if lines is distinct from payload->'original' or issuer is distinct from payload->'issuer'
     or s.total_collected is distinct from (payload->>'total')::numeric
     or jsonb_array_length(lines) is distinct from jsonb_array_length(payload->'rates')
     then raise exception 'La venta o los datos fiscales cambiaron. Volvé a abrirla.'; end if;
  expected:=0; assessed:='[]';
  for value in select * from jsonb_array_elements(lines) loop
    per_line:=payload->'rates'->idx; idx:=idx+1;
    a:=(value->>'amount')::numeric;
    if a is null or a<0 or a<>trunc(a) or coalesce((value->>'qty')::numeric,0)<=0
      or coalesce(per_line::text,'') not in ('0','5','10')
      or (value->>'rate' is not null and value->'rate'<>per_line)
      then raise exception 'Revisá las cantidades, importes y tasas de IVA.'; end if;
    expected:=expected+a;
    if per_line='10'::jsonb then taxable10:=taxable10+a;
    elsif per_line='5'::jsonb then taxable5:=taxable5+a;
    else exempt:=exempt+a; end if;
    assessed:=assessed||jsonb_build_array(value||jsonb_build_object('rate',per_line));
  end loop;
  if expected<=0 or expected is distinct from s.total_collected then raise exception 'El detalle no coincide con el cobro.'; end if;
  total5:=round(taxable5/21); total10:=round(taxable10/11);
  result:=(result-'admin'-'canSimulate')||jsonb_build_object('items',assessed,'mode','simulation','vat',jsonb_build_object(
    'five',total5,'ten',total10,'total',total5+total10,'exempt',exempt,'gross5',taxable5,'gross10',taxable10));
  insert into billing.previews(sale_id,snapshot,created_by) values(s.id,result,actor) returning * into doc;
  return result||jsonb_build_object('id',doc.id,'createdAt',doc.created_at,'admin',staff='admin');
end $$;

create function public.billing_desk(action text, payload jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$
  select storefront.billing_desk(action,payload)
$$;
revoke all on all functions in schema billing from public,anon,authenticated;
revoke all on function storefront.billing_desk(text,jsonb), public.billing_desk(text,jsonb) from public,anon,authenticated;
grant execute on function storefront.billing_desk(text,jsonb), public.billing_desk(text,jsonb) to authenticated;
