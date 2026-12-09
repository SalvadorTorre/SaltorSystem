-- Compras > Orden de compra:
--  * Nuevo campo "transporte" (LOGISTICA o SUPLIDOR), obligatorio al guardar.
--  * guardar_orden_compra exige RNC del suplidor (9 u 11 digitos) ademas de
--    empresa, sucursal y suplidor. Las ordenes viejas no se tocan.

begin;

alter table myappdb.ordencompra
  add column if not exists transporte varchar(20);

comment on column myappdb.ordencompra.transporte is 'Quien transporta la mercancia: LOGISTICA o SUPLIDOR.';

create or replace function myappdb.guardar_orden_compra(
  p_orden jsonb,
  p_detalles jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = myappdb, public
as $$
declare
  cu record;
  v_codorden text := nullif(btrim(coalesce(p_orden->>'codorden', '')), '');
  v_empresa text := nullif(btrim(coalesce(p_orden->>'codempresa', '')), '');
  v_suc integer := nullif(nullif(p_orden->>'codsucursal', '')::integer, 0);
  v_cont record;
  v_ano integer;
  v_next integer;
  v_existente myappdb.ordencompra%rowtype;
  v_subtotal numeric(14,2);
  v_itbis numeric(14,2);
  v_total numeric(14,2);
  v_lineas integer;
  v_rnc text := regexp_replace(coalesce(p_orden->>'rncsuplidor', ''), '\D', '', 'g');
  v_transporte text := upper(btrim(coalesce(p_orden->>'transporte', '')));
begin
  if auth.uid() is null then
    raise exception 'No autenticado' using errcode = '42501';
  end if;

  select * into cu from app_private.current_usuario() limit 1;
  v_empresa := coalesce(v_empresa, cu.cod_empre::text);
  v_suc := coalesce(v_suc, cu.sucursalid);

  if v_empresa is null or v_suc is null then
    raise exception 'No hay empresa o sucursal para la orden de compra.' using errcode = '22023';
  end if;

  if not exists (select 1 from myappdb.empresas e where e.cod_empre = v_empresa) then
    raise exception 'La empresa % no existe.', v_empresa using errcode = '22023';
  end if;
  if not exists (
    select 1 from myappdb.sucursales s
    where s.cod_sucursal = v_suc and s.cod_empre = v_empresa
  ) then
    raise exception 'La sucursal % no pertenece a la empresa %.', v_suc, v_empresa using errcode = '22023';
  end if;

  if jsonb_typeof(p_detalles) <> 'array' or jsonb_array_length(p_detalles) = 0 then
    raise exception 'La orden debe tener al menos un producto.' using errcode = '22023';
  end if;

  if nullif(btrim(coalesce(p_orden->>'nomsuplidor', '')), '') is null then
    raise exception 'Indique el suplidor de la orden.' using errcode = '22023';
  end if;

  if v_rnc = '' then
    raise exception 'Indique el RNC del suplidor.' using errcode = '22023';
  end if;
  if length(v_rnc) not in (9, 11) then
    raise exception 'El RNC debe tener 9 digitos o la cedula 11 digitos.' using errcode = '22023';
  end if;

  v_transporte := translate(v_transporte, 'ÍÁÉÓÚ', 'IAEOU');
  if v_transporte not in ('LOGISTICA', 'SUPLIDOR') then
    raise exception 'Indique el transporte de la orden (Logistica o Suplidor).' using errcode = '22023';
  end if;

  -- Totales calculados en la base a partir del detalle.
  select coalesce(sum(round(coalesce((d->>'cantidad')::numeric, 0) * coalesce((d->>'costo')::numeric, 0), 2)), 0),
         coalesce(sum(round(coalesce((d->>'cantidad')::numeric, 0) * coalesce((d->>'costo')::numeric, 0)
                            * coalesce((d->>'porc_itbis')::numeric, 0) / 100, 2)), 0),
         count(*)
    into v_subtotal, v_itbis, v_lineas
  from jsonb_array_elements(p_detalles) d
  where coalesce((d->>'cantidad')::numeric, 0) > 0;

  if v_lineas = 0 then
    raise exception 'Todas las lineas de la orden tienen cantidad cero.' using errcode = '22023';
  end if;
  v_total := v_subtotal + v_itbis;

  if not (
    app_private.has_permission('compras.ordencompra', case when v_codorden is null then 'crear' else 'editar' end)
    or app_private.current_usuario_tenant_ok(v_empresa, v_suc::text)
  ) then
    raise exception 'No tiene permiso para % ordenes de compra.',
      case when v_codorden is null then 'crear' else 'editar' end using errcode = '42501';
  end if;

  if v_codorden is null then
    -- Numero nuevo: misma logica que la factura (contfactura por ano y sucursal).
    v_ano := extract(year from current_date)::integer;

    select * into v_cont
    from myappdb.contfactura c
    where c.idsucursal = v_suc and c.ano = v_ano
    order by c.id desc
    limit 1
    for update;

    if not found then
      select * into v_cont
      from myappdb.contfactura c
      where c.idsucursal = v_suc
      order by c.id desc
      limit 1
      for update;
    end if;

    if not found then
      raise exception 'No existe contfactura para la sucursal %.', v_suc using errcode = 'P0001';
    end if;

    v_ano := coalesce(nullif(v_cont.ano, 0), v_ano);
    v_next := coalesce(v_cont.contordencompra, 0);
    loop
      v_next := v_next + 1;
      v_codorden := lpad(right(v_ano::text, 4), 4, '0')
                 || lpad(right(v_suc::text, 2), 2, '0')
                 || lpad(right(v_next::text, 5), 5, '0');
      exit when not exists (select 1 from myappdb.ordencompra o where o.codorden = v_codorden);
      if v_next - coalesce(v_cont.contordencompra, 0) > 1000 then
        raise exception 'No se pudo generar un numero de orden disponible.' using errcode = 'P0001';
      end if;
    end loop;

    update myappdb.contfactura set contordencompra = v_next where id = v_cont.id;

    insert into myappdb.ordencompra (
      codorden, fecorden, valorden, subtotal, itbis, codsuplidor, nomsuplidor,
      rncsuplidor, condicionpago, transporte, observacion, codempresa, codsucursal,
      status, estadocxp, codusuario
    ) values (
      v_codorden,
      coalesce(nullif(p_orden->>'fecorden', '')::date, current_date),
      v_total, v_subtotal, v_itbis,
      nullif(p_orden->>'codsuplidor', '')::integer,
      left(btrim(p_orden->>'nomsuplidor'), 150),
      left(v_rnc, 20),
      left(nullif(btrim(coalesce(p_orden->>'condicionpago', '')), ''), 40),
      v_transporte,
      nullif(btrim(coalesce(p_orden->>'observacion', '')), ''),
      v_empresa, v_suc, 'P', 'PENDIENTE', cu.codusuario
    );
  else
    select * into v_existente from myappdb.ordencompra o where o.codorden = v_codorden for update;
    if not found then
      raise exception 'La orden % no existe.', v_codorden using errcode = 'P0001';
    end if;
    if v_existente.status <> 'P' then
      raise exception 'La orden % no esta pendiente y no se puede editar.', v_codorden using errcode = 'P0001';
    end if;

    if v_existente.codempresa <> v_empresa or v_existente.codsucursal <> v_suc then
      raise exception 'No se puede cambiar la empresa o sucursal de una orden ya creada.' using errcode = 'P0001';
    end if;

    update myappdb.ordencompra o
       set fecorden = coalesce(nullif(p_orden->>'fecorden', '')::date, o.fecorden),
           valorden = v_total,
           subtotal = v_subtotal,
           itbis = v_itbis,
           codsuplidor = nullif(p_orden->>'codsuplidor', '')::integer,
           nomsuplidor = left(btrim(p_orden->>'nomsuplidor'), 150),
           rncsuplidor = left(v_rnc, 20),
           condicionpago = left(nullif(btrim(coalesce(p_orden->>'condicionpago', '')), ''), 40),
           transporte = v_transporte,
           observacion = nullif(btrim(coalesce(p_orden->>'observacion', '')), ''),
           updated_at = now()
     where o.codorden = v_codorden;

    delete from myappdb.ordendetalle d where d.codorden = v_codorden;
  end if;

  insert into myappdb.ordendetalle (
    codorden, linea, codproducto, descripcion, cantidad, costo, porc_itbis, itbis, total
  )
  select v_codorden,
         row_number() over (order by x.ord)::integer,
         left(nullif(btrim(coalesce(x.d->>'codproducto', '')), ''), 20),
         left(coalesce(nullif(btrim(coalesce(x.d->>'descripcion', '')), ''), 'Sin descripcion'), 200),
         coalesce((x.d->>'cantidad')::numeric, 0),
         coalesce((x.d->>'costo')::numeric, 0),
         coalesce((x.d->>'porc_itbis')::numeric, 0),
         round(coalesce((x.d->>'cantidad')::numeric, 0) * coalesce((x.d->>'costo')::numeric, 0)
               * coalesce((x.d->>'porc_itbis')::numeric, 0) / 100, 2),
         round(coalesce((x.d->>'cantidad')::numeric, 0) * coalesce((x.d->>'costo')::numeric, 0), 2)
  from jsonb_array_elements(p_detalles) with ordinality as x(d, ord)
  where coalesce((x.d->>'cantidad')::numeric, 0) > 0;

  return jsonb_build_object(
    'codorden', v_codorden,
    'subtotal', v_subtotal,
    'itbis', v_itbis,
    'valorden', v_total
  );
end;
$$;

revoke all on function myappdb.guardar_orden_compra(jsonb, jsonb) from public;
grant execute on function myappdb.guardar_orden_compra(jsonb, jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';
