-- PostgreSQL contract only. Run in a single transaction in QA with one active
-- admin and reseller. Actual Storage deletions must go through the Storage API.
begin;
do $$
declare
  managed text := 'main/c02-' || gen_random_uuid() || '.png';
  url text := 'https://example.invalid/storage/v1/object/public/product-images/' || managed;
  product_id uuid := (select id from public.products order by id limit 1);
begin
  if product_id is null then raise exception 'Missing QA product'; end if;
  if qa_image_lifecycle.reference_key(replace(url, '/main/', '/%6dain/') || '?download=1#x') is distinct from managed
     or qa_image_lifecycle.reference_key(replace(url,'object/public','render/image/public')) is distinct from managed
     or qa_image_lifecycle.reference_key(replace(url,'/main/','/gallery/../main/')) is distinct from managed
     or qa_image_lifecycle.reference_key(replace(url,'https://','https:/')) is distinct from managed
     or qa_image_lifecycle.reference_key('https://external.invalid/unrelated.png') is not null then
    raise exception 'Storage alias classification failed';
  end if;
  perform set_config('qa.image_key',managed,true);
  perform set_config('qa.image_product',product_id::text,true);
  perform set_config('qa.image_admin',(select id::text from public.profiles
    where role='admin' and is_active order by id limit 1),true);
  perform set_config('qa.image_reseller',(select id::text from public.profiles
    where role='reseller' and is_active order by id limit 1),true);

  update public.products p set main_image_url=url where p.id=product_id;
  insert into public.product_images(product_id,image_url,sort_order)
    values(product_id,replace(url,'object/public','render/image/public') || '?width=80',0);
  update public.products p set main_image_url=null where p.id=product_id;
  if (select ref_count from qa_image_lifecycle.main_objects where path=managed) is distinct from 1::bigint then
    raise exception 'Expected one remaining gallery reference';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('qa.image_admin'),true) is not null;
do $$ begin
  if public.admin_prepare_main_image_cleanup(current_setting('qa.image_key')) <> 'shared' then
    raise exception 'Shared object not preserved';
  end if;
  if public.admin_prepare_main_image_cleanup('gallery/missing.png') <> 'unmanaged' then
    raise exception 'Unexpected managed path';
  end if;
end $$;
reset role;
delete from public.product_images where product_id=current_setting('qa.image_product')::uuid
  and qa_image_lifecycle.reference_key(image_url)=current_setting('qa.image_key');
set local role authenticated;
do $$ begin
  if public.admin_prepare_main_image_cleanup(current_setting('qa.image_key')) <> 'retired'
     or public.admin_prepare_main_image_cleanup(current_setting('qa.image_key')) <> 'retired' then
    raise exception 'Orphan retirement or retry failed';
  end if;
  if not exists (select 1 from qa_image_lifecycle.main_objects where path=current_setting('qa.image_key') and retired) then
    raise exception 'Retirement unavailable to admin Storage policy';
  end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('qa.image_reseller'),true) is not null;
do $$ begin
  begin
    perform public.admin_prepare_main_image_cleanup(current_setting('qa.image_key'));
    raise exception 'Reseller retirement should fail';
  exception when insufficient_privilege then null; end;
  if exists (select 1 from qa_image_lifecycle.main_objects where path=current_setting('qa.image_key')) then
    raise exception 'Reseller should not see retired keys';
  end if;
end $$;
reset role;
do $$ begin
  begin
    update public.products set main_image_url='/storage/v1/object/public/product-images/' || current_setting('qa.image_key')
      where id=current_setting('qa.image_product')::uuid;
    raise exception 'Retired key should reject new references';
  exception when check_violation then null; end;
  if has_function_privilege('anon','public.admin_prepare_main_image_cleanup(text)','EXECUTE')
    or has_table_privilege('authenticated','qa_image_lifecycle.main_objects','UPDATE') then
    raise exception 'Unexpected client privileges';
  end if;
end $$;
rollback;
