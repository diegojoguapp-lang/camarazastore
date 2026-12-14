-- Counts are distinct from movements. A count can confirm a quantity unchanged
-- or refer to an unfinished item that will be removed on publication.
create table public.inventory_counts (
  id uuid primary key,
  counted_by uuid not null default auth.uid(),
  round_id uuid not null,
  is_draft boolean not null,
  item_id uuid not null,
  stock_before integer not null check (stock_before >= 0),
  stock_after integer not null check (stock_after >= 0),
  created_at timestamptz not null default clock_timestamp()
);
create index inventory_counts_round_idx on public.inventory_counts
  (counted_by, round_id, created_at desc, id);
create index inventory_counts_history_idx on public.inventory_counts
  (item_id, created_at desc);

alter table public.inventory_counts enable row level security;
revoke all on public.inventory_counts from public, anon, authenticated;
grant select, insert on public.inventory_counts to authenticated;
create policy counts_admin_read on public.inventory_counts for select to authenticated
  using ((select public.is_admin()));
create policy counts_admin_record on public.inventory_counts for insert to authenticated
  with check ((select public.is_admin()) and counted_by = (select auth.uid()));

create function public.admin_record_stock_count(
  p_id uuid, p_round_id uuid, p_item_id uuid, p_is_draft boolean,
  p_expected integer, p_total integer, p_revision integer
) returns jsonb language plpgsql security invoker set search_path = ''
as $count$
declare
  v_before integer;
  v_reserved integer := 0;
  v_revision integer;
  v_when timestamptz;
  v_uid uuid := auth.uid();
  v_previous public.inventory_counts%rowtype;
begin
  if v_uid is null or public.is_admin() is not true then
    raise exception 'Acceso solo para administradores.' using errcode='42501';
  end if;
  if p_id is null or p_round_id is null or p_item_id is null or p_is_draft is null
     or p_expected is null or p_total is null or p_total < 0 or p_expected < 0 then
    raise exception 'Revisá el producto y la cantidad.';
  end if;

  -- Lock and recheck the physical total before deriving the adjustment.
  if p_is_draft then
    select d.opening_stock, d.revision into v_before, v_revision
      from public.product_drafts d where d.id = p_item_id for update;
  else
    select p.stock_quantity, p.reserved_stock_quantity into v_before, v_reserved
      from public.products p where p.id = p_item_id for update;
    if exists (select from public.product_admin_details a
      where a.product_id = p_item_id and (not a.track_inventory or a.inventory_hidden)) then
      raise exception 'Este artículo ya no está habilitado para conteo.' using errcode='PT409';
    end if;
  end if;
  if v_before is null then
    raise exception 'La ficha cambió o ya no está disponible.' using errcode='PT409';
  end if;

  -- A retry after a lost response must never post a second movement.
  select * into v_previous from public.inventory_counts where id = p_id and counted_by = v_uid;
  if found then
    if (v_previous.round_id,v_previous.is_draft,v_previous.item_id,v_previous.stock_after)
       is distinct from (p_round_id,p_is_draft,p_item_id,p_total) or v_before <> p_total then
      raise exception 'El conteo anterior ya se registró. Revisá el stock actual.' using errcode='PT409';
    end if;
    v_when := v_previous.created_at;
  else
    if v_before <> p_expected or (p_is_draft and v_revision is distinct from p_revision) then
      raise exception 'El stock o la ficha cambió mientras contabas. Volvé a verificar el total.' using errcode='PT409';
    end if;
    if p_total < v_reserved then
      raise exception 'Hay % unidades reservadas. Revisá el total físico.', v_reserved using errcode='PT409';
    end if;

    if p_total <> v_before then
      if p_is_draft then
        update public.product_drafts set opening_stock = p_total, revision = revision + 1
          where id = p_item_id returning revision into strict v_revision;
      else
        perform public.admin_create_inventory_movement(
          p_item_id, case when p_total > v_before then 'adjustment_in' else 'adjustment_out' end,
          abs(p_total - v_before), 'Conteo rápido', p_source_type => 'inventory_count', p_source_id => p_id);
      end if;
    end if;
    insert into public.inventory_counts (id, round_id, is_draft, item_id, stock_before, stock_after)
      values (p_id, p_round_id, p_is_draft, p_item_id, v_before, p_total)
      returning created_at into v_when;
  end if;
  return jsonb_build_object('stock',p_total,'reserved',v_reserved,'revision',v_revision,'created_at',v_when);
end;
$count$;
revoke all on function public.admin_record_stock_count(uuid,uuid,uuid,boolean,integer,integer,integer) from public, anon, authenticated;
grant execute on function public.admin_record_stock_count(uuid,uuid,uuid,boolean,integer,integer,integer) to authenticated;
notify pgrst, 'reload schema';
