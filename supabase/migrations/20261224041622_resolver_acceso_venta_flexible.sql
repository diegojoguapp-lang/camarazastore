-- Resolve internal names when defining the wrapper, as in delivery_board.
-- No access to the private schema is needed by the caller.
create or replace function public.admin_flexible_sale(p_id uuid default null)
 returns jsonb language sql stable security invoker set search_path=''
 return commercial_private.flexible_sale(p_id);
create or replace function public.admin_save_flexible_sale(p_key uuid,p_body jsonb)
 returns jsonb language sql security invoker set search_path=''
 return commercial_private.save_flexible_sale(p_key,p_body);
notify pgrst,'reload schema';
