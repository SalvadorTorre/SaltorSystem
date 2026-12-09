-- Compras > Logistica
--
-- Seguimiento de las ordenes de compra marcadas con transporte LOGISTICA:
--  * ordencompra_logistica     : estado actual de cada orden (chofer asignado,
--                                fechas de asignacion, retiro y entrega).
--  * ordencompra_logistica_mov : historial de movimientos con su nota y usuario.
--  * Estados: PENDIENTE -> ASIGNADA -> RETIRADA -> ENTREGADA.
--  * RPCs: listar_logistica_ordenes, listar_logistica_movimientos,
--          registrar_movimiento_logistica, listar_choferes_logistica.
--  * Permiso compras.logistica (ver / editar).

begin;

create table if not exists myappdb.ordencompra_logistica (
  codorden       varchar(20) primary key references myappdb.ordencompra(codorden) on delete cascade,
  estado         varchar(20) not null default 'PENDIENTE',
  codchofer      int4,
  nomchofer      varchar(60),
  fec_asignada   timestamptz,
  fec_retiro     timestamptz,
  fec_entrega    timestamptz,
  ultima_nota    text,
  updated_por    varchar(100),
  updated_at     timestamptz not null default now(),
  constraint chk_ordencompra_logistica_estado
    check (estado in ('PENDIENTE', 'ASIGNADA', 'RETIRADA', 'ENTREGADA'))
);

create table if not exists myappdb.ordencompra_logistica_mov (
  id          bigserial primary key,
  codorden    varchar(20) not null references myappdb.ordencompra(codorden) on delete cascade,
  accion      varchar(20) not null,
  estado      varchar(20) not null,
  codchofer   int4,
  nomchofer   varchar(60),
  nota        text,
  usuario     varchar(100),
  created_at  timestamptz not null default now()
);

create index if not exists idx_oc_logistica_mov_orden
  on myappdb.ordencompra_logistica_mov (codorden, created_at);

alter table myappdb.ordencompra_logistica enable row level security;
alter table myappdb.ordencompra_logistica_mov enable row level security;
revoke all on myappdb.ordencompra_logistica from anon;
revoke all on myappdb.ordencompra_logistica_mov from anon;
-- Todo el acceso es por las funciones SECURITY DEFINER de abajo.

-- Usuario y permiso ----------------------------------------------------------
create or replace function myappdb.logistica_usuario_actual()
returns text
language sql
stable
security definer
set search_path = myappdb, public
as $$
  select left(coalesce(
    (select coalesce(nullif(btrim(u.nombreusuario), ''), nullif(btrim(u.idusuario), ''))
       from myappdb.usuario u where u.auth_user_id = auth.uid() limit 1),
    'desconocido'), 100);
$$;

create or replace function myappdb.logistica_puede(p_accion text)
returns boolean
language sql
stable
security definer
set search_path = myappdb, public
as $$
  select coalesce(app_private.is_root(), false)
      or coalesce(app_private.is_admin(), false)
      or coalesce(app_private.has_permission('compras.logistica', p_accion), false);
$$;

revoke all on function myappdb.logistica_usuario_actual() from public;
revoke all on function myappdb.logistica_puede(text) from public;

-- Listado ---------------------------------------------------------------------
-- p_estado: ABIERTAS (todo lo no entregado, sin filtro de fecha), TODAS,
--           PENDIENTE, ASIGNADA, RETIRADA o ENTREGADA.
create or replace function myappdb.listar_logistica_ordenes(
  p_estado text default 'ABIERTAS',
  p_desde date default null,
  p_hasta date default null,
  p_texto text default null
)
returns table (
  codorden varchar,
  fecorden date,
  codempresa varchar,
  codsucursal int4,
  nomsuplidor varchar,
  rncsuplidor varchar,
  valorden numeric,
  status varchar,
  observacion text,
  estado varchar,
  codchofer int4,
  nomchofer varchar,
  fec_asignada timestamptz,
  fec_retiro timestamptz,
  fec_entrega timestamptz,
  ultima_nota text,
  updated_por varchar,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = myappdb, public
as $$
declare
  v_estado text := upper(btrim(coalesce(p_estado, 'ABIERTAS')));
  v_texto text := nullif(btrim(coalesce(p_texto, '')), '');
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;
  if not myappdb.logistica_puede('ver') then
    raise exception 'No tiene permiso para ver Logistica.' using errcode = '42501';
  end if;

  return query
  select o.codorden, o.fecorden, o.codempresa, o.codsucursal, o.nomsuplidor, o.rncsuplidor,
         o.valorden, o.status, o.observacion,
         coalesce(l.estado, 'PENDIENTE')::varchar,
         l.codchofer, l.nomchofer, l.fec_asignada, l.fec_retiro, l.fec_entrega,
         l.ultima_nota, l.updated_por, l.updated_at
  from myappdb.ordencompra o
  left join myappdb.ordencompra_logistica l on l.codorden = o.codorden
  where upper(coalesce(o.transporte, '')) = 'LOGISTICA'
    and o.status <> 'A'
    and (
      case
        when v_estado = 'ABIERTAS' then coalesce(l.estado, 'PENDIENTE') <> 'ENTREGADA'
        when v_estado = 'TODAS' then true
        else coalesce(l.estado, 'PENDIENTE') = v_estado
      end
    )
    and (v_estado = 'ABIERTAS' or p_desde is null or o.fecorden >= p_desde)
    and (v_estado = 'ABIERTAS' or p_hasta is null or o.fecorden <= p_hasta)
    and (
      v_texto is null
      or o.codorden ilike '%' || v_texto || '%'
      or o.nomsuplidor ilike '%' || v_texto || '%'
      or coalesce(o.rncsuplidor, '') ilike '%' || v_texto || '%'
      or coalesce(l.nomchofer, '') ilike '%' || v_texto || '%'
    )
  order by
    case coalesce(l.estado, 'PENDIENTE')
      when 'PENDIENTE' then 1 when 'ASIGNADA' then 2 when 'RETIRADA' then 3 else 4 end,
    o.fecorden desc, o.codorden desc
  limit 1000;
end;
$$;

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
  if not myappdb.logistica_puede('ver') then
    raise exception 'No tiene permiso para ver Logistica.' using errcode = '42501';
  end if;
  return query
  select * from myappdb.ordencompra_logistica_mov m
  where m.codorden = btrim(coalesce(p_codorden, ''))
  order by m.created_at, m.id;
end;
$$;

create or replace function myappdb.listar_choferes_logistica()
returns table (codchofer int4, nomchofer varchar)
language plpgsql
stable
security definer
set search_path = myappdb, public
as $$
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;
  if not myappdb.logistica_puede('ver') then
    raise exception 'No tiene permiso para ver Logistica.' using errcode = '42501';
  end if;
  return query
  select c.codchofer, c.nomchofer::varchar
  from myappdb.choferes c
  where coalesce(c.statuschofer, true)
  order by c.nomchofer;
end;
$$;

-- Movimientos -------------------------------------------------------------------
-- p_accion: ASIGNAR (requiere chofer; tambien reasigna), RETIRAR, ENTREGAR, NOTA.
create or replace function myappdb.registrar_movimiento_logistica(
  p_codorden text,
  p_accion text,
  p_codchofer integer default null,
  p_nota text default null
)
returns jsonb
language plpgsql
security definer
set search_path = myappdb, public
as $$
declare
  v_cod text := btrim(coalesce(p_codorden, ''));
  v_accion text := upper(btrim(coalesce(p_accion, '')));
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_usuario text;
  o myappdb.ordencompra%rowtype;
  l myappdb.ordencompra_logistica%rowtype;
  v_actual text;
  v_nuevo text;
  v_nomchofer text;
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;
  if not myappdb.logistica_puede('editar') then
    raise exception 'No tiene permiso para registrar movimientos de Logistica.' using errcode = '42501';
  end if;
  if v_accion not in ('ASIGNAR', 'RETIRAR', 'ENTREGAR', 'NOTA') then
    raise exception 'Accion % no valida.', v_accion using errcode = '22023';
  end if;

  select * into o from myappdb.ordencompra where codorden = v_cod;
  if not found then
    raise exception 'La orden % no existe.', v_cod using errcode = 'P0002';
  end if;
  if upper(coalesce(o.transporte, '')) <> 'LOGISTICA' then
    raise exception 'La orden % no tiene transporte Logistica.', v_cod using errcode = 'P0001';
  end if;
  if o.status = 'A' then
    raise exception 'La orden % esta anulada.', v_cod using errcode = 'P0001';
  end if;

  insert into myappdb.ordencompra_logistica (codorden) values (v_cod)
  on conflict (codorden) do nothing;
  select * into l from myappdb.ordencompra_logistica where codorden = v_cod for update;
  v_actual := l.estado;
  v_nuevo := v_actual;
  v_usuario := myappdb.logistica_usuario_actual();

  if v_accion = 'ASIGNAR' then
    if v_actual not in ('PENDIENTE', 'ASIGNADA') then
      raise exception 'Solo se puede asignar chofer a ordenes pendientes o asignadas (estado actual: %).', v_actual
        using errcode = 'P0001';
    end if;
    if p_codchofer is null then
      raise exception 'Seleccione el chofer.' using errcode = '22023';
    end if;
    select c.nomchofer into v_nomchofer from myappdb.choferes c where c.codchofer = p_codchofer;
    if v_nomchofer is null then
      raise exception 'El chofer % no existe.', p_codchofer using errcode = '22023';
    end if;
    v_nuevo := 'ASIGNADA';
    update myappdb.ordencompra_logistica
       set estado = v_nuevo, codchofer = p_codchofer, nomchofer = left(v_nomchofer, 60),
           fec_asignada = now()
     where codorden = v_cod;
  elsif v_accion = 'RETIRAR' then
    if v_actual <> 'ASIGNADA' then
      raise exception 'Para marcar el retiro la orden debe estar asignada a un chofer (estado actual: %).', v_actual
        using errcode = 'P0001';
    end if;
    v_nuevo := 'RETIRADA';
    update myappdb.ordencompra_logistica set estado = v_nuevo, fec_retiro = now() where codorden = v_cod;
  elsif v_accion = 'ENTREGAR' then
    if v_actual <> 'RETIRADA' then
      raise exception 'Para marcar la entrega la orden debe estar retirada (estado actual: %).', v_actual
        using errcode = 'P0001';
    end if;
    v_nuevo := 'ENTREGADA';
    update myappdb.ordencompra_logistica set estado = v_nuevo, fec_entrega = now() where codorden = v_cod;
  else
    if v_nota is null then
      raise exception 'Escriba la nota.' using errcode = '22023';
    end if;
  end if;

  update myappdb.ordencompra_logistica
     set ultima_nota = coalesce(v_nota, ultima_nota),
         updated_por = v_usuario,
         updated_at = now()
   where codorden = v_cod;

  select * into l from myappdb.ordencompra_logistica where codorden = v_cod;

  insert into myappdb.ordencompra_logistica_mov
    (codorden, accion, estado, codchofer, nomchofer, nota, usuario)
  values
    (v_cod, v_accion, v_nuevo, l.codchofer, l.nomchofer, v_nota, v_usuario);

  return jsonb_build_object('codorden', v_cod, 'estado', v_nuevo, 'chofer', l.nomchofer);
end;
$$;

revoke all on function myappdb.listar_logistica_ordenes(text, date, date, text) from public;
revoke all on function myappdb.listar_logistica_movimientos(text) from public;
revoke all on function myappdb.listar_choferes_logistica() from public;
revoke all on function myappdb.registrar_movimiento_logistica(text, text, integer, text) from public;
grant execute on function myappdb.listar_logistica_ordenes(text, date, date, text) to authenticated;
grant execute on function myappdb.listar_logistica_movimientos(text) to authenticated;
grant execute on function myappdb.listar_choferes_logistica() to authenticated;
grant execute on function myappdb.registrar_movimiento_logistica(text, text, integer, text) to authenticated;

-- Permisos (Mantenimientos > Usuario > Accesos por modulo > Compras) ----------
insert into myappdb.permiso_recurso_catalogo
  (modulo_key, modulo_nombre, recurso_key, pantalla_nombre, ruta, activo, requiere_tenant, orden)
values
  ('compras', 'Compras', 'compras.logistica', 'Logistica',
   '/private/compras/logistica', true, true, 131)
on conflict (recurso_key) do update
set modulo_key = excluded.modulo_key,
    modulo_nombre = excluded.modulo_nombre,
    pantalla_nombre = excluded.pantalla_nombre,
    ruta = excluded.ruta,
    activo = excluded.activo,
    orden = excluded.orden;

insert into myappdb.permiso_recurso_accion_catalogo (recurso_key, accion_key, activo)
values
  ('compras.logistica', 'ver', true),
  ('compras.logistica', 'editar', true)
on conflict (recurso_key, accion_key) do update
set activo = excluded.activo;

commit;

notify pgrst, 'reload schema';
