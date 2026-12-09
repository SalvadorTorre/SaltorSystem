-- Compras > Orden de compra: pasa a RECIBIDA (status 'R') desde Entrada de mercancia.
--
--  * Al guardar una entrada de mercancia con "Orden Compra" = numero de una
--    orden pendiente, la orden pasa a 'R' y guarda la entrada y la fecha.
--  * Si se cambia el numero en la entrada o se elimina la entrada, la orden
--    vuelve a 'P' (si ninguna otra entrada la referencia).
--  * Las anuladas ('A') no se tocan.
--  * Se marcan como recibidas las ordenes que ya tienen entradas registradas.

begin;

alter table myappdb.ordencompra
  add column if not exists entrada_codentr varchar(255),
  add column if not exists fecrecibida timestamptz;

comment on column myappdb.ordencompra.entrada_codentr is 'Entrada de mercancia con la que se recibio la orden.';

create or replace function myappdb.recalcular_recepcion_orden_compra(p_codorden text)
returns void
language plpgsql
security definer
set search_path = myappdb, public
as $$
declare
  v_cod text := upper(btrim(coalesce(p_codorden, '')));
  v_entrada record;
begin
  if v_cod = '' then
    return;
  end if;

  select e.me_codentr, e.me_fecentr
    into v_entrada
  from myappdb.entradamerc e
  where upper(btrim(coalesce(e.me_ordencomp, ''))) = v_cod
  order by e.me_fecentr nulls last, e.me_codentr
  limit 1;

  if found then
    update myappdb.ordencompra o
       set status = 'R',
           entrada_codentr = v_entrada.me_codentr,
           fecrecibida = coalesce(o.fecrecibida, now()),
           updated_at = now()
     where upper(o.codorden) = v_cod
       and o.status in ('P', 'R')
       and (o.status <> 'R' or o.entrada_codentr is distinct from v_entrada.me_codentr);
  else
    update myappdb.ordencompra o
       set status = 'P',
           entrada_codentr = null,
           fecrecibida = null,
           updated_at = now()
     where upper(o.codorden) = v_cod
       and o.status = 'R';
  end if;
end;
$$;

revoke all on function myappdb.recalcular_recepcion_orden_compra(text) from public;

create or replace function myappdb.trg_entradamerc_orden_compra()
returns trigger
language plpgsql
security definer
set search_path = myappdb, public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform myappdb.recalcular_recepcion_orden_compra(old.me_ordencomp);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    if tg_op = 'INSERT'
       or upper(btrim(coalesce(new.me_ordencomp, ''))) <> upper(btrim(coalesce(old.me_ordencomp, ''))) then
      perform myappdb.recalcular_recepcion_orden_compra(new.me_ordencomp);
    end if;
    return new;
  end if;
  return old;
end;
$$;

drop trigger if exists trg_entradamerc_orden_compra on myappdb.entradamerc;
create trigger trg_entradamerc_orden_compra
after insert or update of me_ordencomp or delete on myappdb.entradamerc
for each row execute function myappdb.trg_entradamerc_orden_compra();

-- Ordenes que ya tienen una entrada registrada.
do $$
declare
  r record;
begin
  for r in
    select distinct upper(btrim(e.me_ordencomp)) as cod
    from myappdb.entradamerc e
    join myappdb.ordencompra o on upper(o.codorden) = upper(btrim(e.me_ordencomp))
    where btrim(coalesce(e.me_ordencomp, '')) <> ''
      and o.status = 'P'
  loop
    perform myappdb.recalcular_recepcion_orden_compra(r.cod);
  end loop;
end;
$$;

commit;

notify pgrst, 'reload schema';
