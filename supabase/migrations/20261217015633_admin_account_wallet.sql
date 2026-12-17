-- Explicit requests, immutable ledger, and a separate audit trail for the admin wallet.
create schema account_ops;
revoke all on schema account_ops from public, anon, authenticated;
grant usage on schema account_ops to authenticated;

create table account_ops.journal (
  request_id uuid primary key,
  actor uuid not null,
  requested jsonb not null,
  kind text not null,
  reason text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  account_id uuid not null,
  destination_id uuid,
  movement_id uuid unique references public.financial_movements(id),
  balance_before numeric not null,
  balance_after numeric not null,
  destination_before numeric,
  destination_after numeric,
  total_before numeric not null,
  total_after numeric not null
);
alter table account_ops.journal enable row level security;
revoke all on account_ops.journal from public, anon, authenticated;
grant select on account_ops.journal to authenticated;
create policy admin_read_journal on account_ops.journal for select to authenticated
using ((select public.is_admin()));

create function account_ops.record(p_request_id uuid, p_action jsonb)
returns uuid language plpgsql security definer set search_path = ''
set lock_timeout = '4s' as $$
declare
  actor_id uuid := auth.uid();
  op text := p_action->>'kind';
  why text := nullif(btrim(p_action->>'reason'),'');
  target uuid := nullif(p_action->>'account','')::uuid;
  dest uuid := nullif(p_action->>'destination','')::uuid;
  value_gs numeric := (p_action->>'amount')::numeric;
  new_name text := nullif(btrim(p_action->>'name'),'');
  new_type text := p_action->>'type';
  existing account_ops.journal%rowtype;
  account_balance numeric := 0;
  dest_balance numeric;
  before_sum numeric;
  after_sum numeric;
  delta numeric;
  held numeric;
  legacy boolean;
  entry uuid;
  transfer_key uuid;
  stamp timestamptz;
begin
  if actor_id is null or not coalesce(public.is_admin(),false) then
    raise exception 'Acceso exclusivo de administración.';
  end if;
  if p_request_id is null or op is null or op not in ('in','out','expense','move','adjust','total','create')
      or value_gs is null or value_gs<0 or value_gs>999999999999 or value_gs<>trunc(value_gs)
      or length(why)>180 or pg_catalog.pg_column_size(p_action)>4096 then
    raise exception 'Revisá los datos de la operación.';
  end if;

  -- Serialize membership of active accounts and lock in a fixed order. The
  -- financial_movements guard already acquires FOR SHARE on the affected account.
  lock table public.financial_accounts in share row exclusive mode;
  select * into existing from account_ops.journal where request_id=p_request_id;
  if found then
    if existing.actor<>actor_id or existing.requested<>p_action then
      raise exception 'Esta operación ya fue procesada con otros datos.';
    end if;
    return existing.account_id;
  end if;
  perform a.id from public.financial_accounts a where a.is_active order by a.id for update;
  select coalesce(sum(b.current_balance),0),
      max(b.current_balance) filter(where b.id=target),
      max(b.current_balance) filter(where b.id=dest)
    into before_sum,account_balance,dest_balance
    from public.get_financial_account_balances() b where b.is_active;
  if before_sum is distinct from (p_action->>'expectedTotal')::numeric then
    raise exception 'Cambió el total. Actualizá los saldos y revisá la operación.';
  end if;
  if op<>'create' and (account_balance is null or account_balance is distinct from (p_action->>'expectedBalance')::numeric) then
    raise exception 'Cambió la cuenta. Actualizá los saldos y revisá la operación.';
  end if;
  if op='move' and (dest_balance is null or dest=target or dest_balance is distinct from (p_action->>'expectedDestination')::numeric) then
    raise exception 'Revisá la cuenta de destino y actualizá los saldos.';
  end if;
  if op<>'move' then dest:=null; dest_balance:=null; end if;
  if op='create' then
    if new_name is null or length(new_name)>60 or new_type is null or new_type not in ('bank','cash','wallet','other') then
      raise exception 'Revisá el nombre y el tipo de cuenta.';
    end if;
    if exists(select 1 from public.financial_accounts where lower(btrim(name))=lower(new_name)) then
      raise exception 'Ya existe una cuenta con ese nombre. Revisá también las archivadas.';
    end if;
    account_balance:=0;
  end if;
  delta:=case when op='total' then value_gs-before_sum when op='adjust' then value_gs-account_balance
              when op in ('out','expense','move') then -value_gs else value_gs end;
  if delta=0 and op<>'create' then raise exception 'Ingresá un importe que cambie el saldo.'; end if;
  if abs(delta)>999999999999 or delta<>trunc(delta) then raise exception 'Importe inválido en guaraníes.'; end if;
  if op<>'create' then
    select coalesce(sum(f.in_drawer),0),coalesce(bool_or(not f.uses_float),false)
      into held,legacy from public.admin_drawer_funds() f where f.account_id=target;
    if delta<0 and (legacy or account_balance+delta<greatest(0,held)) then
      raise exception 'Saldo insuficiente fuera del turno de caja. Actualizá los saldos.';
    end if;
  end if;
  after_sum:=before_sum+case when op='move' then 0 else delta end;
  why:=coalesce(why,case op when 'in' then 'Ingreso manual' when 'out' then 'Retiro de dinero'
    when 'expense' then 'Gasto manual' when 'move' then 'Transferencia entre cuentas'
    when 'total' then 'Ajuste del total' when 'adjust' then 'Ajuste de saldo' else 'Saldo inicial' end);
  stamp:=clock_timestamp();
  if op='create' then
    target:=public.admin_save_financial_account(p_name=>new_name,p_account_type=>new_type,
      p_bank_name=>case when new_type='bank' then nullif(btrim(p_action->>'bank'),'') end,
      p_initial_balance=>value_gs,p_is_cash_account=>new_type='cash');
    select id into entry from public.financial_movements where account_id=target and movement_type='opening_balance';
  elsif op='move' then
    transfer_key:=public.admin_create_account_transfer(target,dest,value_gs,why,stamp);
    select id into strict entry from public.financial_movements where transfer_id=transfer_key and movement_type='transfer_out';
  elsif op in ('in','expense') then
    entry:=public.admin_create_financial_movement(target,case when op='in' then 'income' else 'expense' end,
      value_gs,why,null,stamp);
  else
    -- Adjustments and owner withdrawals are not operational expenses.
    insert into public.financial_movements(account_id,movement_type,direction,amount,description,source_type,source_id,occurred_at,created_by)
    values(target,'cash_adjustment',case when delta<0 then 'expense' else 'income' end,abs(delta),why,
      case when op='out' then 'wallet_withdrawal' else 'wallet_adjustment' end,p_request_id,stamp,actor_id)
    returning id into entry;
  end if;
  insert into account_ops.journal(request_id,actor,requested,kind,reason,account_id,destination_id,movement_id,
    balance_before,balance_after,destination_before,destination_after,total_before,total_after)
  values(p_request_id,actor_id,p_action,op,why,target,dest,entry,
    account_balance,account_balance+delta,dest_balance,dest_balance+value_gs,before_sum,after_sum);
  return target;
end $$;
revoke all on function account_ops.record(uuid,jsonb) from public,anon,authenticated;
grant execute on function account_ops.record(uuid,jsonb) to authenticated;

create function public.admin_record_wallet(p_request_id uuid,p_action jsonb)
returns uuid language sql security invoker set search_path = '' as $$
  select account_ops.record(p_request_id,p_action)
$$;
revoke all on function public.admin_record_wallet(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.admin_record_wallet(uuid,jsonb) to authenticated;

-- Keep the existing column order and all links to sales, operators and cashiers.
create or replace view public.admin_movement_details with (security_invoker=true) as
select m.id, m.account_id, m.movement_type, m.direction, m.amount, m.description, m.source_type,
  m.source_id, m.reference, m.transfer_id, m.occurred_at, m.created_by, m.created_at, m.reversed_movement_id,
  m.is_reversal, jsonb_build_object('id',a.id,'name',a.name,'account_type',a.account_type) as account,
  s.sale_number, s.created_at as order_created_at, creator.full_name as order_creator, operator.full_name as movement_operator,
  j.kind as wallet_kind, j.reason as wallet_reason, j.balance_before, j.balance_after,
  j.destination_before, j.destination_after, j.total_before, j.total_after
from public.financial_movements m
left join public.financial_accounts a on a.id=m.account_id
left join public.sales s on s.id=m.source_id and m.source_type in ('sale','pos_split')
left join public.profiles creator on creator.id=s.created_by
left join public.profiles operator on operator.id=m.created_by
left join account_ops.journal j on j.movement_id=m.id
where public.is_admin();
