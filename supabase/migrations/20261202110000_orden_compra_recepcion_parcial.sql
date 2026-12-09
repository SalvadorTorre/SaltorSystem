-- Compras > Orden de compra: recepcion en varias entradas (partidas).
--
-- Una orden puede recibirse con varias Entradas de mercancia, cada una con su
-- factura del suplidor. El estado se calcula comparando lo pedido contra lo
-- recibido (por codigo de producto) en todas las entradas de la orden:
--   P = Pendiente          : ninguna entrada.
--   E = Recibida parcial   : hay entradas pero falta mercancia.
--   R = Recibida           : se recibio todo, o se cerro manualmente.
--   A = Anulada            : no se toca.
--
--  * cerrar_orden_compra: cierra una orden parcial (el suplidor no enviara el resto).
--  * recepcion_orden_compra: pedido vs recibido por producto y lista de entradas.
-- Requiere 20261202100000_orden_compra_recibida_por_entrada.sql.

begin;

alter table myappdb.ordencompra drop constraint if exists chk_ordencompra_status;
alter table myappdb.ordencompra
  add constraint chk_ordencompra_status check (status in ('P', 'E', 'R', 'A'));
comment on column myappdb.ordencompra.status is 'P = pendiente, E = recibida parcial, R = recibida, A = anulada.';

alter table myappdb.ordencompra
  add column if not exists cerrada_manual boolean not null default false,
  add column if not exists cierre_motivo varchar(500),
  add column if not exists cierre_por varchar(100),
  add column if not exists cierre_en timestamptz;

create or replace function myappdb.recalcular_recepcion_orden_compra(p_codorden text)
returns void
language plpgsql
security definer
set search_path = myappdb, public
as $$
declare
  v_cod text := upper(btrim(coalesce(p_codorden, '')));
  o myappdb.ordencompra%rowtype;
  v_ultima text;
  v_completo boolean;
  v_nuevo text;
begin
  if v_cod = '' then
    return;
  end if;
  select * into o from myappdb.ordencompra where upper(codorden) = v_cod for update;
  if not found or o.status = 'A' then
    return;
  end if;

  select e.me_codentr into v_ultima
  from myappdb.entradamerc e
  where upper(btrim(coalesce(e.me_ordencomp, ''))) = v_cod
  order by e.me_fecentr desc nulls last, e.me_codentr desc
  limit 1;

  if v_ultima is null then
    -- Sin entradas: vuelve a pendiente (y se quita un cierre manual).
    update myappdb.ordencompra
       set status = 'P', entrada_codentr = null, fecrecibida = null,
           cerrada_manual = false, cierre_motivo = null, cierre_por = null, cierre_en = null,
           updated_at = now()
     where codorden = o.codorden
       and (status <> 'P' or entrada_codentr is not null);
    return;
  end if;

  with pedido as (
    select upper(btrim(coalesce(d.codproducto, ''))) as cod, sum(d.cantidad) as cant
    from myappdb.ordendetalle d
    where d.codorden = o.codorden
    group by 1
  ),
  recibido as (
    select upper(btrim(dt.de_codmerc)) as cod, sum(coalesce(dt.de_canentr, 0)) as cant
    from myappdb.detentradamerc dt
    join myappdb.entradamerc e on e.me_codentr = dt.de_codentr
    where upper(btrim(coalesce(e.me_ordencomp, ''))) = v_cod
    group by 1
  )
  select not exists (
    select 1
    from pedido p
    left join recibido r on r.cod = p.cod
    where p.cod = '' or coalesce(r.cant, 0) < p.cant
  )
  into v_completo;

  v_nuevo := case when v_completo or o.cerrada_manual then 'R' else 'E' end;

  update myappdb.ordencompra
     set status = v_nuevo,
         entrada_codentr = v_ultima,
         fecrecibida = case when v_nuevo = 'R' then coalesce(fecrecibida, now()) else null end,
         updated_at = now()
   where codorden = o.codorden
     and (status is distinct from v_nuevo or entrada_codentr is distinct from v_ultima);
end;
$$;

revoke all on function myappdb.recalcular_recepcion_orden_compra(text) from public;

-- El detalle de la entrada se guarda despues del encabezado: tambien recalcula.
create or replace function myappdb.trg_detentradamerc_orden_compra()
returns trigger
language plpgsql
security definer
set search_path = myappdb, public
as $$
declare
  v_orden text;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    select e.me_ordencomp into v_orden from myappdb.entradamerc e where e.me_codentr = old.de_codentr;
    perform myappdb.recalcular_recepcion_orden_compra(v_orden);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    if tg_op = 'INSERT' or new.de_codentr is distinct from old.de_codentr then
      select e.me_ordencomp into v_orden from myappdb.entradamerc e where e.me_codentr = new.de_codentr;
      perform myappdb.recalcular_recepcion_orden_compra(v_orden);
    end if;
    return new;
  end if;
  return old;
end;
$$;

drop trigger if exists trg_detentradamerc_orden_compra on myappdb.detentradamerc;
create trigger trg_detentradamerc_orden_compra
after insert or update of de_codentr, de_codmerc, de_canentr or delete on myappdb.detentradamerc
for each row execute function myappdb.trg_detentradamerc_orden_compra();

-- Pedido vs recibido y entradas de la orden --------------------------------------
create or replace function myappdb.recepcion_orden_compra(p_codorden text)
returns jsonb
language plpgsql
stable
security definer
set search_path = myappdb, public
as $$
declare
  v_cod text := upper(btrim(coalesce(p_codorden, '')));
  o myappdb.ordencompra%rowtype;
  v_lineas jsonb;
  v_entradas jsonb;
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;
  select * into o from myappdb.ordencompra where upper(codorden) = v_cod;
  if not found then
    raise exception 'La orden % no existe.', v_cod using errcode = 'P0002';
  end if;
  if not (
    coalesce(app_private.is_root(), false)
    or coalesce(app_private.is_admin(), false)
    or app_private.has_permission('compras.ordencompra', 'ver')
    or app_private.has_permission('compras.logistica', 'ver')
    or app_private.can_access_row(o.codempresa::text, o.codsucursal::text, null, null)
  ) then
    raise exception 'No tiene permiso para ver la orden.' using errcode = '42501';
  end if;

  with recibido as (
    select upper(btrim(dt.de_codmerc)) as cod, sum(coalesce(dt.de_canentr, 0)) as cant
    from myappdb.detentradamerc dt
    join myappdb.entradamerc e on e.me_codentr = dt.de_codentr
    where upper(btrim(coalesce(e.me_ordencomp, ''))) = v_cod
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'linea', d.linea,
           'codproducto', d.codproducto,
           'descripcion', d.descripcion,
           'cantidad', d.cantidad,
           'recibido', coalesce(r.cant, 0)
         ) order by d.linea), '[]'::jsonb)
    into v_lineas
  from myappdb.ordendetalle d
  left join recibido r on r.cod = upper(btrim(coalesce(d.codproducto, '')))
  where d.codorden = o.codorden;

  select coalesce(jsonb_agg(jsonb_build_object(
           'me_codentr', e.me_codentr,
           'me_fecentr', e.me_fecentr,
           'me_facsupl', e.me_facsupl,
           'me_valentr', e.me_valentr
         ) order by e.me_fecentr, e.me_codentr), '[]'::jsonb)
    into v_entradas
  from myappdb.entradamerc e
  where upper(btrim(coalesce(e.me_ordencomp, ''))) = v_cod;

  return jsonb_build_object(
    'codorden', o.codorden,
    'status', o.status,
    'cerrada_manual', o.cerrada_manual,
    'cierre_motivo', o.cierre_motivo,
    'cierre_por', o.cierre_por,
    'cierre_en', o.cierre_en,
    'lineas', v_lineas,
    'entradas', v_entradas
  );
end;
$$;

-- Cerrar una orden recibida parcialmente ------------------------------------------
create or replace function myappdb.cerrar_orden_compra(p_codorden text, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = myappdb, public
as $$
declare
  v_cod text := upper(btrim(coalesce(p_codorden, '')));
  v_motivo text := left(btrim(coalesce(p_motivo, '')), 500);
  v_usuario text;
  o myappdb.ordencompra%rowtype;
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Indique el motivo del cierre.' using errcode = '22023';
  end if;
  select * into o from myappdb.ordencompra where upper(codorden) = v_cod for update;
  if not found then
    raise exception 'La orden % no existe.', v_cod using errcode = 'P0002';
  end if;
  if not (
    coalesce(app_private.is_root(), false)
    or coalesce(app_private.is_admin(), false)
    or app_private.has_permission('compras.ordencompra', 'editar')
  ) then
    raise exception 'No tiene permiso para cerrar ordenes de compra.' using errcode = '42501';
  end if;
  if o.status <> 'E' then
    raise exception 'Solo se pueden cerrar ordenes recibidas parcialmente.' using errcode = 'P0001';
  end if;

  select left(coalesce(nullif(btrim(u.nombreusuario), ''), nullif(btrim(u.idusuario), ''), 'desconocido'), 100)
    into v_usuario
  from myappdb.usuario u where u.auth_user_id = auth.uid() limit 1;

  update myappdb.ordencompra
     set status = 'R', cerrada_manual = true, cierre_motivo = v_motivo,
         cierre_por = coalesce(v_usuario, 'desconocido'), cierre_en = now(),
         fecrecibida = coalesce(fecrecibida, now()), updated_at = now()
   where codorden = o.codorden;

  return jsonb_build_object('codorden', o.codorden, 'status', 'R');
end;
$$;

revoke all on function myappdb.recepcion_orden_compra(text) from public;
revoke all on function myappdb.cerrar_orden_compra(text, text) from public;
grant execute on function myappdb.recepcion_orden_compra(text) to authenticated;
grant execute on function myappdb.cerrar_orden_compra(text, text) to authenticated;

-- Recalcula las ordenes que ya tienen entradas (antes quedaban en R con una sola).
do $$
declare
  r record;
begin
  for r in
    select distinct o.codorden
    from myappdb.ordencompra o
    join myappdb.entradamerc e on upper(btrim(coalesce(e.me_ordencomp, ''))) = upper(o.codorden)
    where o.status in ('P', 'E', 'R')
  loop
    perform myappdb.recalcular_recepcion_orden_compra(r.codorden);
  end loop;
end;
$$;

commit;

notify pgrst, 'reload schema';
