-- The catalog write and the Storage API call are separate requests. A durable
-- retirement prevents a later catalog write from resurrecting the removed key.
-- Install atomically (the migration runner wraps this file in one transaction).
create schema qa_image_lifecycle;
revoke all on schema qa_image_lifecycle from public, anon, authenticated;
grant usage on schema qa_image_lifecycle to authenticated;

create table qa_image_lifecycle.main_objects (
  path text collate "C" primary key check (
    length(path) <= 255 and path ~ '^main/[A-Za-z0-9][A-Za-z0-9._-]*$'
  ),
  ref_count bigint not null check (ref_count >= 0),
  was_main boolean not null,
  retired boolean not null default false check (not retired or (was_main and ref_count = 0))
);
alter table qa_image_lifecycle.main_objects enable row level security;
revoke all on qa_image_lifecycle.main_objects from public, anon, authenticated;
grant select (path, retired) on qa_image_lifecycle.main_objects to authenticated;
create policy "Active admins see retired keys" on qa_image_lifecycle.main_objects
for select to authenticated using (retired and (select public.is_admin()));

-- Protect Storage public, signed, transformed and relative URL aliases. Ignore
-- the origin when PRESERVING a key, so a custom hostname doesn't lose its image.
-- An unrelated external URL need not block cleanup of the entire catalog.
-- Arbitrary redirects or a CDN that rewrites the entire path are not Storage URLs.
create function qa_image_lifecycle.reference_key(url text) returns text
language plpgsql immutable strict set search_path = '' as $$
declare
  path text;
  part text;
  normalized text[] := '{}';
  key text;
begin
  path := split_part(split_part(translate(btrim(url), E'\t\n\r', ''), '?', 1), '#', 1);
  path := replace(path, E'\\', '/');
  if path ~* '^https?:' then
    -- Browsers also normalize missing or extra slashes in absolute HTTP URLs.
    path := regexp_replace(path, '^https?:/*[^/]*', '', 'i');
  else
    path := regexp_replace(path, '^//+[^/]*', '');
  end if;
  if position('%' in path) > 0 then
    -- Decode exactly one layer. Avoid interpreting non-ASCII bytes as text.
    select string_agg(case when token[1] ~ '^%[0-7][0-9a-fA-F]$' and token[1] <> '%00'
      then chr(get_byte(decode(substr(token[1], 2), 'hex'), 0)) else token[1] end, '' order by ord)
      into path
      from regexp_matches(path, '(%[0-9a-fA-F]{2}|[^%]+|%)', 'g') with ordinality as t(token,ord);
  end if;
  foreach part in array string_to_array(replace(path, E'\\', '/'), '/') loop
    if part = '..' then normalized := normalized[1:cardinality(normalized)-1];
    elsif part not in ('', '.') then normalized := array_append(normalized,part);
    end if;
  end loop;
  key := substring(array_to_string(normalized, '/') collate "C" from
    '^storage/v1/(?:object|render/image)/(?:public/|sign/|authenticated/)?product-images/(main/[A-Za-z0-9][A-Za-z0-9._-]*)$');
  if length(key) <= 255 then return key; end if;
  return null;
end
$$;
revoke all on function qa_image_lifecycle.reference_key(text) from public, anon, authenticated;

-- AFTER triggers see rows actually written, including UPSERT and cascading
-- deletes. A rollback undoes the row and its reference count together.
create function qa_image_lifecycle.track_reference() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_url text;
  new_url text;
  old_key text;
  new_key text;
  main_field boolean := tg_table_name = 'products' and tg_argv[0] = 'main_image_url';
begin
  if tg_op <> 'INSERT' then old_url := to_jsonb(old) ->> tg_argv[0]; end if;
  if tg_op <> 'DELETE' then new_url := to_jsonb(new) ->> tg_argv[0]; end if;
  if old_url is not distinct from new_url then return null; end if;
  old_key := qa_image_lifecycle.reference_key(old_url);
  new_key := qa_image_lifecycle.reference_key(new_url);
  if old_key is not distinct from new_key then return null; end if;
  -- Lock both existing keys in the same order on replacements.
  perform 1 from qa_image_lifecycle.main_objects where path in (old_key,new_key)
    order by path for update;
  if old_key is not null then
    update qa_image_lifecycle.main_objects set ref_count = ref_count - 1 where path = old_key;
    if not found then raise exception 'Missing image reference accounting'; end if;
  end if;
  if new_key is not null then
    insert into qa_image_lifecycle.main_objects as obj (path,ref_count,was_main)
    values (new_key,1,main_field)
    on conflict (path) do update
      set ref_count = obj.ref_count + 1, was_main = obj.was_main or excluded.was_main
      where not obj.retired;
    if not found then
      raise exception 'La imagen ya se retiró. Actualizá el formulario y seleccioná otra imagen.'
        using errcode = '23514';
    end if;
  end if;
  return null;
end
$$;
revoke all on function qa_image_lifecycle.track_reference() from public, anon, authenticated;

-- Take write locks before backfill/trigger installation. Count all persisted
-- image fields, including receipts and both banner sizes when they share a URL.
lock table public.products, public.product_images, public.retail_categories,
  public.retail_banners, public.help_videos, public.commission_payments in share row exclusive mode;
do $$
declare
  field record;
begin
  for field in select * from (values
    ('products','main_image_url'), ('product_images','image_url'),
    ('retail_categories','image_url'), ('retail_banners','mobile_image_url'),
    ('retail_banners','desktop_image_url'), ('help_videos','thumbnail_url'),
    ('commission_payments','voucher_url')
  ) as fields(tbl,col) loop
    execute format(
      'insert into qa_image_lifecycle.main_objects as obj(path,ref_count,was_main)
       select key,count(*),%L::boolean from
         (select qa_image_lifecycle.reference_key(%I) as key from public.%I) refs
       where key is not null group by key on conflict (path) do update
       set ref_count = obj.ref_count + excluded.ref_count, was_main = obj.was_main or excluded.was_main',
      field.tbl = 'products', field.col, field.tbl);
    execute format(
      'create trigger %I after insert or update of %I or delete on public.%I
       for each row execute function qa_image_lifecycle.track_reference(%L)',
      'track_main_object_' || field.col, field.col, field.tbl, field.col);
  end loop;
end
$$;

create function qa_image_lifecycle.prepare_cleanup(p_path text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  obj qa_image_lifecycle.main_objects%rowtype;
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Solo un administrador activo puede retirar una imagen.' using errcode = '42501';
  end if;
  -- FOR UPDATE conflicts with the reference writers above. At READ COMMITTED
  -- it returns the committed current row after waiting; stronger isolation can
  -- abort a conflict, which is also safe. No snapshot scan of catalog rows.
  select * into obj from qa_image_lifecycle.main_objects where path = p_path for update;
  if not found or not obj.was_main then return 'unmanaged'; end if;
  if obj.ref_count > 0 then return 'shared'; end if;
  if not obj.retired then
    update qa_image_lifecycle.main_objects set retired = true where path = p_path;
  end if;
  return 'retired';
end
$$;
revoke all on function qa_image_lifecycle.prepare_cleanup(text) from public, anon, authenticated;
grant execute on function qa_image_lifecycle.prepare_cleanup(text) to authenticated;
create function public.admin_prepare_main_image_cleanup(p_path text) returns text
language sql volatile security invoker set search_path = '' as $$
  select qa_image_lifecycle.prepare_cleanup(p_path)
$$;
revoke all on function public.admin_prepare_main_image_cleanup(text) from public, anon, authenticated;
grant execute on function public.admin_prepare_main_image_cleanup(text) to authenticated;

-- No writes to storage.objects here. Only the Storage API deletes the bytes.
create policy "Active admins can delete retired product mains" on storage.objects
for delete to authenticated using (
  bucket_id = 'product-images' and (select public.is_admin()) and exists (
    select 1 from qa_image_lifecycle.main_objects obj where obj.path = storage.objects.name and obj.retired
  )
);
-- Existing deployments may already have more permissive bucket policies.
-- Constrain DELETE on main/ even when another authenticated DELETE policy matches.
create policy "Product main deletion requires retirement" on storage.objects
as restrictive for delete to authenticated using (
  bucket_id <> 'product-images' or name not like 'main/%' or (
    (select public.is_admin()) and exists (
      select 1 from qa_image_lifecycle.main_objects obj where obj.path = storage.objects.name and obj.retired
    )
  )
);
-- Application uploads have unique names. Do not reuse a retired key even if
-- the previous API deletion succeeded but its response was lost and is retried.
create policy "Fresh uploads cannot reuse retired product mains" on storage.objects
as restrictive for insert to authenticated with check (
  bucket_id <> 'product-images' or not exists (
    select 1 from qa_image_lifecycle.main_objects obj where obj.path = storage.objects.name and obj.retired
  )
);
create policy "Moves cannot reuse retired product mains" on storage.objects
as restrictive for update to authenticated with check (
  bucket_id <> 'product-images' or not exists (
    select 1 from qa_image_lifecycle.main_objects obj where obj.path = storage.objects.name and obj.retired
  )
);
notify pgrst, 'reload schema';
