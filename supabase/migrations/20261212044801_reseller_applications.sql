-- A pending applicant has Auth credentials, but no commercial profile.
create table public.reseller_applications (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null check (length(full_name) between 2 and 100),
  city text not null check (length(city) between 2 and 100),
  age smallint not null check (age between 1 and 120),
  whatsapp text not null check (whatsapp ~ '^[1-9][0-9]{7,14}$'),
  experienced boolean not null,
  source text not null check (source in ('Facebook o Instagram','TikTok','Recomendación','Otro')),
  motivation text not null check (length(motivation) between 1 and 400),
  sales_channel text check (sales_channel in ('WhatsApp','Redes sociales','En persona','Todavía no sé')),
  submitted_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references public.profiles(id),
  check ((approved_at is null) = (approved_by is null))
);
create index reseller_applications_review_idx on public.reseller_applications ((approved_at is null), submitted_at desc);
alter table public.reseller_applications enable row level security;
revoke all on public.reseller_applications from public, anon, authenticated;
grant select on public.reseller_applications to authenticated, service_role;
create policy "Administración revisa solicitudes" on public.reseller_applications for select to authenticated using ((select public.is_admin()));

create schema if not exists private;
create table private.reseller_signup_limits (
  source_key text primary key,
  hour_start timestamptz not null,
  attempts integer not null
);
revoke all on private.reseller_signup_limits from public, anon, authenticated;
alter table private.reseller_signup_limits enable row level security;

create function public.take_reseller_signup_slot(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  period timestamptz := date_trunc('hour', now());
  accepted boolean;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{64}$' then return false; end if;
  delete from private.reseller_signup_limits where hour_start < period - interval '1 day';
  insert into private.reseller_signup_limits as l values(p_key,period,1)
    on conflict(source_key) do update
    set hour_start=period, attempts=case when l.hour_start=period then l.attempts+1 else 1 end
    where l.hour_start<>period or l.attempts<12 returning true into accepted;
  return coalesce(accepted,false);
end $$;
revoke all on function public.take_reseller_signup_slot(text) from public, anon, authenticated;
grant execute on function public.take_reseller_signup_slot(text) to service_role;

-- GoTrue can set app_metadata on INSERT or in an UPDATE inside the same transaction.
-- Only its Admin API may set this marker. Other kinds of accounts never enter this trigger.
create function private.sync_camaraza_reseller_application() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  form jsonb := new.raw_user_meta_data->'application';
  stage text := new.raw_app_meta_data->>'camaraza_intake';
  reviewer uuid;
  app public.reseller_applications%rowtype;
begin
  if tg_op='UPDATE' and old.raw_app_meta_data->>'camaraza_intake' is not distinct from stage then return new; end if;
  if stage='pending' then
    insert into public.reseller_applications(id,email,full_name,city,age,whatsapp,experienced,source,motivation,sales_channel)
    values(new.id,new.email,form->>'name',form->>'city',(form->>'age')::smallint,form->>'whatsapp',(form->>'experienced')::boolean,
      form->>'source',form->>'motivation',nullif(form->>'channel',''));
  elsif stage='approved' then
    reviewer := (new.raw_app_meta_data->>'camaraza_reviewer')::uuid;
    if not exists (select from public.profiles where id=reviewer and role='admin' and is_active) then
      raise exception 'Se requiere una cuenta administrativa activa';
    end if;
    select * into strict app from public.reseller_applications where id=new.id and approved_at is null for update;
    insert into public.profiles(id,email,role,reseller_code,full_name,city,phone,is_active,created_by)
    values(new.id,new.email,'reseller',public.next_reseller_code(),app.full_name,app.city,app.whatsapp,true,reviewer);
    update public.reseller_applications set approved_at=now(),approved_by=reviewer where id=app.id;
  end if;
  return new;
end $$;
revoke all on function private.sync_camaraza_reseller_application() from public, anon, authenticated;
create trigger camaraza_reseller_application after insert or update of raw_app_meta_data on auth.users
for each row when (new.raw_app_meta_data->>'camaraza_intake' in ('pending','approved'))
execute function private.sync_camaraza_reseller_application();
