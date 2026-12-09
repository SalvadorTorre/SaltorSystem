import { Injectable } from '@angular/core';
import { SupabaseService } from '../supabase/supabase.service';

export type EstadoLogistica = 'PENDIENTE' | 'ASIGNADA' | 'RETIRADA' | 'ENTREGADA';
export type AccionLogistica = 'ASIGNAR' | 'RETIRAR' | 'ENTREGAR' | 'NOTA';

export interface OrdenLogistica {
  codorden: string;
  fecorden: string;
  codempresa: string;
  codsucursal: number;
  nomsuplidor: string;
  rncsuplidor: string | null;
  valorden: number;
  status: string;
  observacion: string | null;
  estado: EstadoLogistica;
  codchofer: number | null;
  nomchofer: string | null;
  fec_asignada: string | null;
  fec_retiro: string | null;
  fec_entrega: string | null;
  ultima_nota: string | null;
  updated_por: string | null;
  updated_at: string | null;
}

export interface MovimientoLogistica {
  id: number;
  codorden: string;
  accion: AccionLogistica;
  estado: EstadoLogistica;
  codchofer: number | null;
  nomchofer: string | null;
  nota: string | null;
  usuario: string | null;
  created_at: string;
}

/** Compras > Logistica: seguimiento de ordenes con transporte LOGISTICA. */
@Injectable({ providedIn: 'root' })
export class ServicioLogistica {
  constructor(private readonly supabase: SupabaseService) {}

  private get db(): any {
    const client = this.supabase.client as any;
    if (!client) throw new Error('Supabase no está configurado');
    if (typeof client.schema === 'function') {
      try {
        return client.schema(this.supabase.schema);
      } catch {
        return client;
      }
    }
    return client;
  }

  private error(err: any): Error {
    const code = String(err?.code || '');
    if (code === 'PGRST202' || code === '42P01' || code === 'PGRST205') {
      return new Error('Falta ejecutar en Supabase la migración 20261201140000_logistica_orden_compra.sql.');
    }
    return new Error(String(err?.message || err || 'Error en logística'));
  }

  async listar(filtro: { estado: string; desde?: string; hasta?: string; texto?: string }): Promise<OrdenLogistica[]> {
    const { data, error } = await this.db.rpc('listar_logistica_ordenes', {
      p_estado: filtro.estado || 'ABIERTAS',
      p_desde: filtro.desde || null,
      p_hasta: filtro.hasta || null,
      p_texto: String(filtro.texto || '').trim() || null,
    });
    if (error) throw this.error(error);
    return (data || []) as OrdenLogistica[];
  }

  async movimientos(codorden: string): Promise<MovimientoLogistica[]> {
    const { data, error } = await this.db.rpc('listar_logistica_movimientos', { p_codorden: codorden });
    if (error) throw this.error(error);
    return (data || []) as MovimientoLogistica[];
  }

  async choferes(): Promise<{ codchofer: number; nomchofer: string }[]> {
    const { data, error } = await this.db.rpc('listar_choferes_logistica');
    if (error) throw this.error(error);
    return data || [];
  }

  async registrar(codorden: string, accion: AccionLogistica, codchofer: number | null, nota: string): Promise<any> {
    const { data, error } = await this.db.rpc('registrar_movimiento_logistica', {
      p_codorden: codorden,
      p_accion: accion,
      p_codchofer: codchofer,
      p_nota: String(nota || '').trim() || null,
    });
    if (error) throw this.error(error);
    return data;
  }
}
