-- Compras > Orden de compra: ver el historial de Logistica desde la orden.
-- listar_logistica_movimientos tambien se permite a quien puede ver ordenes
-- de compra (no solo a quien tiene el permiso de Logistica).

begin;

create or replace function myappdb.listar_logistica_movimientos(p_codorden text)
returns setof myappdb.ordencompra_logistica_mov
language plpgsql
stable
security definer
set search_path = myappdb, public
as $$
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;
  if not (
    myappdb.logistica_puede('ver')
    or coalesce(app_private.has_permission('compras.ordencompra', 'ver'), false)
  ) then
    raise exception 'No tiene permiso para ver Logistica.' using errcode = '42501';
  end if;
  return query
  select * from myappdb.ordencompra_logistica_mov m
  where m.codorden = btrim(coalesce(p_codorden, ''))
  order by m.created_at, m.id;
end;
$$;

revoke all on function myappdb.listar_logistica_movimientos(text) from public;
grant execute on function myappdb.listar_logistica_movimientos(text) to authenticated;

commit;

notify pgrst, 'reload schema';
