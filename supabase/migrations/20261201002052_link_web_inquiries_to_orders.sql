alter table public.sales add column web_request_id uuid unique;

create function public.admin_save_web_request(p_reference uuid, p_payload jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare existing_id uuid;
begin
  if auth.uid() is null or not coalesce(public.is_admin(),false) or p_reference is null then
    raise exception 'Se requiere una cuenta administrativa y una referencia web.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_reference::text, 0));
  select id into existing_id from public.sales where web_request_id=p_reference;
  if found then return existing_id; end if;
  if p_payload->>'sale_type' is distinct from 'direct' then raise exception 'El pedido web usa precio minorista.'; end if;
  existing_id := public.admin_save_sale_v2(null,p_payload);
  update public.sales set web_request_id=p_reference,register_origin='web' where id=existing_id;
  if not found then raise exception 'No se pudo asociar la consulta web.'; end if;
  return existing_id;
end $$;
revoke all on function public.admin_save_web_request(uuid,jsonb) from public,anon;
grant execute on function public.admin_save_web_request(uuid,jsonb) to authenticated;
