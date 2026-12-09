-- Venta interna: la anulacion exige una causa, que se guarda junto con el
-- historial del detalle, el usuario y la fecha.

begin;

alter table myappdb.ventainterna
  add column if not exists vi_detalle_eliminado jsonb,
  add column if not exists vi_eliminado_por varchar(100),
  add column if not exists vi_eliminado_en timestamptz,
  add column if not exists vi_causa_anulacion varchar(500);

comment on column myappdb.ventainterna.vi_causa_anulacion is 'Causa indicada al anular la venta interna.';

-- La funcion cambia de firma (agrega p_causa): se quita la version anterior.
drop function if exists myappdb.eliminar_venta_interna(text, text);

create or replace function myappdb.eliminar_venta_interna(
  p_codfact text,
  p_usuario text default null,
  p_causa text default null
)
returns jsonb
language plpgsql
security definer
set search_path = myappdb, public
as $$
declare
  v_cod text := btrim(coalesce(p_codfact, ''));
  v record;
  d record;
  v_detalle jsonb;
  v_usuario text;
  v_items integer := 0;
  v_inventario integer := 0;
  v_causa text := left(btrim(coalesce(p_causa, '')), 500);
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;

  select * into v
  from myappdb.ventainterna
  where fa_codfact = v_cod
  for update;
  if v is null then
    raise exception 'Venta interna % no encontrada.', v_cod using errcode = 'P0002';
  end if;
  if not app_private.can_access_row(v.fa_codempr::text, v.fa_codsucu::text, null, null) then
    raise exception 'La venta interna no pertenece al tenant activo.' using errcode = '42501';
  end if;
  if v_causa = '' then
    raise exception 'Debe indicar la causa de la anulacion.' using errcode = '22023';
  end if;
  if upper(btrim(coalesce(v.fa_status, ''))) = 'N' then
    raise exception 'La venta interna % ya estaba eliminada.', v_cod using errcode = 'P0001';
  end if;

  -- Usuario que elimina: el de la sesion; si no se encuentra, el enviado por la app.
  select coalesce(nullif(btrim(u.nombreusuario), ''), nullif(btrim(u.idusuario), ''))
    into v_usuario
  from myappdb.usuario u
  where u.auth_user_id = auth.uid()
  limit 1;
  v_usuario := left(coalesce(v_usuario, nullif(btrim(p_usuario), ''), 'desconocido'), 100);

  -- 1) Historial del detalle
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb)
    into v_detalle
  from myappdb.detventainterna x
  where x.df_codfact = v.fa_codfact;

  -- 2) Devolver al inventario de la sucursal
  for d in
    select btrim(x.df_codmerc) as codigo, sum(coalesce(x.df_canmerc, 0)) as cantidad
    from myappdb.detventainterna x
    where x.df_codfact = v.fa_codfact
      and btrim(coalesce(x.df_codmerc, '')) <> ''
    group by btrim(x.df_codmerc)
  loop
    v_items := v_items + 1;
    if d.cantidad > 0 then
      update myappdb.inventario i
         set inv_existencia = coalesce(i.inv_existencia, 0) + d.cantidad,
             inv_fechamov = now()
       where i.inv_codsucu = v.fa_codsucu
         and btrim(i.inv_codprod) = d.codigo;
      if found then
        v_inventario := v_inventario + 1;
      end if;
    end if;
  end loop;

  -- 3) Borrar el detalle
  delete from myappdb.detventainterna where df_codfact = v.fa_codfact;

  -- 4) Anular la venta y guardar el historial
  update myappdb.ventainterna
     set fa_status = 'N',
         fa_nomclie = ' **** NULA ****',
         fa_valfact = 0,
         vi_detalle_eliminado = v_detalle,
         vi_eliminado_por = v_usuario,
         vi_eliminado_en = now(),
         vi_causa_anulacion = v_causa
   where fa_codfact = v.fa_codfact;

  return jsonb_build_object(
    'codfact', v.fa_codfact,
    'productos', v_items,
    'productos_inventario', v_inventario,
    'eliminado_por', v_usuario,
    'causa', v_causa
  );
end;
$$;

revoke all on function myappdb.eliminar_venta_interna(text, text, text) from public;
grant execute on function myappdb.eliminar_venta_interna(text, text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
