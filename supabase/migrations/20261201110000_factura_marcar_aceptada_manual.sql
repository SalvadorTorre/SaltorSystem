-- Contabilidad > Facturas pendientes: marcar manualmente como ACEPTADA una
-- factura que la DGII si acepto pero que en el sistema quedo como rechazada,
-- con error o sin enviar (por ejemplo cuando la respuesta se perdio por un
-- error de conexion).
--
--  * Columnas de auditoria en factura: quien, cuando, por que y el estado
--    que tenia antes.
--  * RPC marcar_factura_aceptada_manual(codfact, motivo): root, admin o quien
--    tenga el permiso contabilidad.facturas_pendientes / marcar_aceptada.

begin;

alter table myappdb.factura
  add column if not exists dgii_error_message text,
  add column if not exists dgii_aceptada_manual boolean not null default false,
  add column if not exists dgii_manual_por varchar(100),
  add column if not exists dgii_manual_en timestamptz,
  add column if not exists dgii_manual_motivo varchar(500),
  add column if not exists dgii_estado_anterior varchar(255);

comment on column myappdb.factura.dgii_aceptada_manual is 'La factura se marco como aceptada manualmente (Facturas pendientes).';

insert into myappdb.permiso_recurso_catalogo
  (modulo_key, modulo_nombre, recurso_key, pantalla_nombre, ruta, activo, requiere_tenant, orden)
values
  ('contabilidad', 'Contabilidad', 'contabilidad.facturas_pendientes', 'Facturas pendientes',
   '/private/contabilidad/facturas-pendientes', true, true, 50)
on conflict (recurso_key) do nothing;

insert into myappdb.permiso_accion_catalogo (accion_key, descripcion, orden, activo)
values ('marcar_aceptada', 'Marcar factura como aceptada (DGII)', 200, true)
on conflict (accion_key) do update set activo = true;

insert into myappdb.permiso_recurso_accion_catalogo (recurso_key, accion_key, activo)
values ('contabilidad.facturas_pendientes', 'marcar_aceptada', true)
on conflict (recurso_key, accion_key) do update set activo = excluded.activo;

create or replace function myappdb.marcar_factura_aceptada_manual(
  p_codfact text,
  p_motivo text,
  p_usuario text default null
)
returns jsonb
language plpgsql
security definer
set search_path = myappdb, public
as $$
declare
  v_cod text := btrim(coalesce(p_codfact, ''));
  v_motivo text := left(btrim(coalesce(p_motivo, '')), 500);
  f record;
  v_usuario text;
  v_anterior text;
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Debe indicar el motivo.' using errcode = '22023';
  end if;

  select * into f from myappdb.factura where fa_codfact = v_cod for update;
  if f is null then
    raise exception 'Factura % no encontrada.', v_cod using errcode = 'P0002';
  end if;
  if not app_private.can_access_row(f.fa_codempr::text, f.fa_codsucu::text, null, null) then
    raise exception 'La factura no pertenece al tenant activo.' using errcode = '42501';
  end if;
  if not (
    coalesce(app_private.is_root(), false)
    or coalesce(app_private.is_admin(), false)
    or app_private.has_permission('contabilidad.facturas_pendientes', 'marcar_aceptada')
  ) then
    raise exception 'No tiene permiso para marcar facturas como aceptadas.' using errcode = '42501';
  end if;
  if upper(btrim(coalesce(f.fa_status, ''))) in ('N', 'U') then
    raise exception 'La factura % esta anulada.', v_cod using errcode = 'P0001';
  end if;
  if btrim(coalesce(f.fa_ncffact, '')) = '' then
    raise exception 'La factura % no tiene e-NCF; no pudo haber sido aceptada por la DGII.', v_cod
      using errcode = 'P0001';
  end if;
  if upper(coalesce(f.estado_dgii, '')) like '%ACEPT%'
     and upper(coalesce(f.estado_envio_dgii, '')) not like '%RECHAZ%'
     and upper(coalesce(f.estado_envio_dgii, '')) not like '%ERROR%'
     and coalesce(f.fa_status, '') = 'F' then
    raise exception 'La factura % ya esta aceptada.', v_cod using errcode = 'P0001';
  end if;

  select coalesce(nullif(btrim(u.nombreusuario), ''), nullif(btrim(u.idusuario), ''))
    into v_usuario
  from myappdb.usuario u
  where u.auth_user_id = auth.uid()
  limit 1;
  v_usuario := left(coalesce(v_usuario, nullif(btrim(p_usuario), ''), 'desconocido'), 100);
  v_anterior := left(concat_ws(' / ', nullif(f.estado_dgii, ''), nullif(f.estado_envio_dgii, '')), 255);

  update myappdb.factura
     set estado_dgii = 'Aceptado',
         estado_envio_dgii = 'ACEPTADO',
         fa_status = 'F',
         dgii_error_message = null,
         dgii_aceptada_manual = true,
         dgii_manual_por = v_usuario,
         dgii_manual_en = now(),
         dgii_manual_motivo = v_motivo,
         dgii_estado_anterior = v_anterior
   where fa_codfact = f.fa_codfact;

  -- La cola automatica no debe volver a enviarla.
  -- Si el dueno de la funcion no tiene permiso sobre cola_dgii, no se
  -- bloquea la operacion: la factura ya quedo aceptada.
  if to_regclass('myappdb.cola_dgii') is not null then
    begin
      update myappdb.cola_dgii
         set estado = 'ACEPTADO',
             ultimo_error = 'Marcada como aceptada manualmente por ' || v_usuario,
             actualizado_en = now(),
             procesado_en = now()
       where fa_codfact = f.fa_codfact
         and estado in ('PENDIENTE', 'PROCESANDO', 'REINTENTO', 'VERIFICAR', 'RECHAZADO', 'ERROR');
    exception when insufficient_privilege then
      raise warning 'marcar_factura_aceptada_manual: sin permiso para actualizar cola_dgii (%).', f.fa_codfact;
    end;
  end if;

  return jsonb_build_object(
    'codfact', f.fa_codfact,
    'estado_anterior', v_anterior,
    'marcada_por', v_usuario
  );
end;
$$;

revoke all on function myappdb.marcar_factura_aceptada_manual(text, text, text) from public;
grant execute on function myappdb.marcar_factura_aceptada_manual(text, text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
