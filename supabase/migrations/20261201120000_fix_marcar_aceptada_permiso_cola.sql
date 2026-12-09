-- Corrige "permission denied for table cola_dgii" al marcar una factura como
-- aceptada manualmente (Contabilidad > Facturas pendientes).
--
--  1) La funcion pasa a ser propiedad del mismo rol duenio de cola_dgii (igual
--     que encolar_factura_dgii), asi la funcion SECURITY DEFINER puede
--     actualizar la cola.
--  2) Si aun asi no hubiera permiso, la actualizacion de la cola no bloquea:
--     la factura queda aceptada igualmente.

begin;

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

do $$
declare
  v_owner text;
begin
  select pg_get_userbyid(c.relowner) into v_owner
  from pg_class c
  where c.oid = to_regclass('myappdb.cola_dgii');
  if v_owner is not null then
    begin
      execute format(
        'alter function myappdb.marcar_factura_aceptada_manual(text, text, text) owner to %I',
        v_owner
      );
    exception when others then
      raise notice 'No se pudo cambiar el duenio de la funcion a %: %', v_owner, sqlerrm;
    end;
  end if;
end;
$$;

commit;

notify pgrst, 'reload schema';
