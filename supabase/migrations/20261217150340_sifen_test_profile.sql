-- Extra fields used by TEST only. Keep them out of billing_desk('read') for non-admin staff.
alter table billing.settings
  add column test_profile jsonb not null default '{}',
  add column test_revision integer not null default 0,
  add column test_saved_by uuid,
  add column test_saved_at timestamptz;

create function storefront.admin_sifen_test(payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  cfg billing.settings%rowtype;
  profile jsonb;
  sale jsonb;
  collected numeric;
  bank numeric;
  method text;
  paid timestamptz;
begin
  if actor is null or not exists (select 1 from public.profiles where id=actor and is_active and role='admin') then
    raise exception 'Solo administración puede preparar pruebas de e-Kuatia.';
  end if;
  if jsonb_typeof(payload) is distinct from 'object' or length(payload::text)>4000 then
    raise exception 'Solicitud de prueba inválida.';
  end if;
  if payload ? 'profile' then
    profile:=payload->'profile';
    if jsonb_typeof(profile) is distinct from 'object' or
       profile-array['phone','house','department','cityCode','city','activityCode','activity','start']::text[] <> '{}'::jsonb
       or exists(select 1 from jsonb_each(profile) where jsonb_typeof(value)<>'string' or (value#>>'{}') ~ '[[:cntrl:]]')
       or not (profile ?& array['phone','house','department','cityCode','city','activityCode','activity','start'])
       or profile->>'phone' !~ '^[0-9]{6,15}$' or profile->>'house' !~ '^[0-9]{1,6}$'
       or profile->>'department' !~ '^([1-9]|1[0-9]|20)$'
       or profile->>'cityCode' !~ '^[1-9][0-9]{0,4}$' or length(btrim(profile->>'city')) not between 2 and 60
       or profile->>'activityCode' !~ '^[A-Z0-9]{1,8}$' or length(btrim(profile->>'activity')) not between 1 and 300
       or (profile->>'start'<>'' and profile->>'start' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    then raise exception 'Revisá los datos del local y de la actividad económica.'; end if;
    if nullif(profile->>'start','')::date > (now() at time zone 'America/Asuncion')::date then
      raise exception 'La fecha de habilitación de prueba no puede ser futura.';
    end if;
    update billing.settings set test_profile=profile, test_revision=test_revision+1,
      test_saved_by=actor, test_saved_at=clock_timestamp()
    where singleton and test_revision=(payload->>'revision')::integer returning * into cfg;
    if not found then raise exception 'La configuración cambió. Volvé a abrir e-Kuatia antes de guardar.'; end if;
  else
    select * into strict cfg from billing.settings where singleton;
  end if;

  if payload ? 'number' then
    if payload ? 'profile' or coalesce(payload->>'number','') !~ '^[1-9][0-9]{0,11}$' then
      raise exception 'Revisá el pedido.';
    end if;
    sale:=storefront.billing_desk('read',jsonb_build_object('number',payload->'number'));
    select s.total_collected,s.register_transfer_amount,s.payment_method::text,s.paid_at into collected,bank,method,paid
      from public.sales s where s.sale_number=(payload->>'number')::bigint and s.status='delivered_paid';
    if paid is null or collected is distinct from (sale->>'total')::numeric or sale->>'adjustment' is not null
      or bank>collected or bank<0 then
      raise exception 'Revisá el cobro. Solo se puede preparar una venta entregada, cobrada y sin ajustes.';
    end if;
    sale:=sale||jsonb_build_object('issuer',cfg.issuer,'transfer',bank,
      'method',case when bank>0 and bank<collected then 'mixed' when bank=collected then 'transfer' else method end);
  end if;
  return jsonb_build_object('issuer',cfg.issuer,'profile',cfg.test_profile,'revision',cfg.test_revision,'sale',sale);
end $$;

create function public.admin_sifen_test(payload jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
  select storefront.admin_sifen_test(payload)
$$;
revoke all on function storefront.admin_sifen_test(jsonb),public.admin_sifen_test(jsonb) from public,anon,authenticated;
grant execute on function storefront.admin_sifen_test(jsonb),public.admin_sifen_test(jsonb) to authenticated;
