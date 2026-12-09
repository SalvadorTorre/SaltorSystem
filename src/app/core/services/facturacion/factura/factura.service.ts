import { Injectable } from '@angular/core';
import { Observable, from, throwError } from 'rxjs';
import { HttpParams } from '@angular/common/http';
import { map } from 'rxjs/operators';
import { HttpInvokeService } from '../../http-invoke.service';
import { SupabaseService } from '../../supabase/supabase.service';

interface EncfReservation {
  encfId: number;
  codempr: string;
  tipoencf: string;
  tipoNumero: number | null;
  ncf: string;
  oldCount: number;
  newCount: number;
  fechaVencimiento: string | null;
}

@Injectable({
  providedIn: 'root',
})
export class ServicioFacturacion {
  private readonly minimoLetrasBusquedaNombreFactura = 4;
  private readonly columnasFacturaGrid = [
    'fa_codfact',
    'fa_nomclie',
    'fa_fecfact',
    'fa_valfact',
  ].join(',');
  private readonly columnasFacturaLista = [
    'fa_codfact',
    'fa_ncffact',
    'fa_rncfact',
    'fa_tiponcf',
    'fa_fecfact',
    'fa_valfact',
    'fa_itbifact',
    'fa_subfact',
    'fa_desfact',
    'fa_cosfact',
    'fa_codclie',
    'fa_nomclie',
    'fa_telclie',
    'fa_dirclie',
    'fa_contacto',
    'fa_codzona',
    'fa_deszona',
    'fa_codsect',
    'fa_sector',
    'fa_codvend',
    'fa_nomvend',
    'fa_envio',
    'fa_fpago',
    'fa_codfpago',
    'fa_tipopago',
    'fa_status',
    'fa_codsucu',
    'fa_codempr',
    'fa_impresa',
    'fa_reimpresa',
    'fa_entrega',
    'fa_impalmaf',
    'fa_impalmap',
    'fa_facturada',
    'fa_pendiente',
    'fa_despacho',
    'estado_dgii',
    'codseguridad',
    'qr_link',
    'fec_firma',
    'estado_envio_dgii',
    'fa_cierre',
    'fa_salida',
    'idsalida',
  ].join(',');
  private readonly columnasFacturaCajaResumen = [
    'fa_codfact',
    'fa_ncffact',
    'fa_tiponcf',
    'fa_nomclie',
    'fa_nomvend',
    'fa_fecfact',
    'fa_expfact',
    'fa_envio',
    'fa_status',
    'fa_valfact',
    'fa_impresa',
    'fa_fpago',
    'fa_codfpago',
    'fa_tipopago',
    'fa_entrega',
    'fa_salida',
    'idsalida',
    'fa_codsucu',
    'fa_codempr',
    'fa_reimpresa',
    'fa_cierre',
  ].join(',');
  private readonly columnasDetalleFactura = [
    'id',
    'df_codfact',
    'df_fecfact',
    'df_codmerc',
    'df_tipomerc',
    'df_codgrupo',
    'df_desmerc',
    'df_canmerc',
    'df_premerc',
    'df_valmerc',
    'df_unidad',
    'df_cosmerc',
    'df_codclie',
    'df_imp',
    'df_status',
    'enviado',
    'reimpresa',
    'df_nomclie',
    'df_codepr',
    'df_codsucu',
    'df_pendiente',
    'df_canpend',
  ].join(',');

  constructor(
    private http: HttpInvokeService,
    private supabase: SupabaseService
  ) {}

  private get useSupabase(): boolean {
    return !!this.supabase.enabled && !!this.supabase.client;
  }

  private get db(): any {
    const client = this.supabase.client;
    if (!client) {
      throw new Error('Supabase no está configurado');
    }
    const anyClient = client as any;
    if (typeof anyClient?.schema === 'function') {
      try {
        return anyClient.schema(this.supabase.schema);
      } catch {
        return anyClient;
      }
    }
    return anyClient;
  }

  private toNumber(value: any): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  private toNumberOrNull(value: any): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  private toStringOrNull(value: any): string | null {
    if (value === null || value === undefined) return null;
    const s = String(value).trim();
    return s ? s : null;
  }

  private toStringMax(value: any, max: number): string | null {
    const s = this.toStringOrNull(value);
    if (!s) return null;
    return s.length > max ? s.slice(0, max) : s;
  }

  private toJsonOrNull(value: any): any | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'object') return value;
    try {
      return JSON.parse(String(value));
    } catch {
      return { value };
    }
  }

  private toDbFlag(value: any): string | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'boolean') return value ? 'S' : 'N';
    const text = String(value).trim().toUpperCase();
    if (['S', 'SI', 'TRUE', '1'].includes(text)) return 'S';
    if (['N', 'NO', 'FALSE', '0'].includes(text)) return 'N';
    return text.slice(0, 1);
  }

  private esFacturaImpresaYPagada(factura: any): boolean {
    const impresa = String(factura?.fa_impresa ?? factura?.faImpresa ?? '')
      .trim()
      .toUpperCase();
    const fpago = String(factura?.fa_fpago ?? factura?.faFpago ?? '')
      .trim()
      .toUpperCase();
    const status = String(factura?.fa_status ?? factura?.faStatus ?? '')
      .trim()
      .toUpperCase();
    const estaImpresa = ['S', '1', 'TRUE', 'SI', 'Y'].includes(impresa);
    const estaPagada = ['S', 'P', '1', 'TRUE', 'SI', 'Y'].includes(fpago);
    return estaPagada && (estaImpresa || status === 'C');
  }

  private tipoMercanciaDetalle(item: any): string | null {
    const producto = item?.producto || {};
    return this.toStringMax(
      producto?.in_tramo ??
        producto?.IN_TRAMO ??
        item?.df_tipoMerc ??
        item?.df_tipomerc,
      1,
    );
  }

  private marcasAlmacenPorDetalle(detalle: any[]): { fa_impalmaf: string; fa_impalmap: string } {
    const tipos = (detalle || [])
      .map((item) => String(this.tipoMercanciaDetalle(item) || '').trim().toUpperCase())
      .filter((tipo) => !!tipo);

    return {
      fa_impalmaf: tipos.includes('F') ? 'N' : 'S',
      fa_impalmap: tipos.includes('H') ? 'N' : 'S',
    };
  }

  private normalizeDate(input: any): string | null {
    if (!input) return null;
    if (input instanceof Date && !isNaN(input.getTime())) {
      const y = input.getFullYear();
      const m = String(input.getMonth() + 1).padStart(2, '0');
      const d = String(input.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    const s = String(input).trim();
    const ddmmyyyy = s.match(/^([0-3]?\d)\/([0-1]?\d)\/(\d{4})$/);
    if (ddmmyyyy) {
      const d = ddmmyyyy[1].padStart(2, '0');
      const m = ddmmyyyy[2].padStart(2, '0');
      const y = ddmmyyyy[3];
      return `${y}-${m}-${d}`;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const parsed = new Date(s);
    if (!isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return null;
  }

  exportarReporte607Xlsx(params: {
    fecha?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    tipoComprobante?: string;
    estadoDgii?: string;
    empresa?: string;
    sucursal?: string | number;
    numeroFactura?: string;
    encf?: string;
  }): Promise<{ blob: Blob; filename: string }> {
    return this.supabase.invokeBinaryFunction('exportar-reporte-607-xlsx', params);
  }

  private nextNumericPrefix(prefix: string): string | null {
    const clean = String(prefix || '').trim();
    if (!/^\d+$/.test(clean)) return null;
    return (BigInt(clean) + 1n).toString().padStart(clean.length, '0');
  }

  private nextTextPrefix(prefix: string): string | null {
    const text = String(prefix || '').trim();
    if (!text) return null;
    const chars = Array.from(text);
    const lastIndex = chars.length - 1;
    const lastCode = chars[lastIndex].charCodeAt(0);
    if (!Number.isFinite(lastCode) || lastCode >= 0xffff) return null;
    chars[lastIndex] = String.fromCharCode(lastCode + 1);
    return chars.join('');
  }

  private currentTenant(): {
    role: string;
    codEmpre: string;
    sucursal: number;
    rncEmpre: string;
  } {
    const role = String(localStorage.getItem('role') || '').toLowerCase();
    const empresaRaw = localStorage.getItem('empresa');
    let empresaObj: any = null;
    try {
      empresaObj = empresaRaw ? JSON.parse(empresaRaw) : null;
    } catch {
      empresaObj = null;
    }

    const codEmpre = String(
      localStorage.getItem('codigoempresa') ||
      localStorage.getItem('cod_empre') ||
      empresaObj?.cod_empre ||
      ''
    ).trim();
    const rncEmpre = String(
      localStorage.getItem('rnc_empresa') ||
      empresaObj?.rnc_empre ||
      ''
    ).trim();
    const sucursal = Number(localStorage.getItem('idSucursal') || 0);
    return { role, codEmpre, sucursal, rncEmpre };
  }

  private applyTenantFilter(query: any): any {
    const { codEmpre, sucursal, rncEmpre } = this.currentTenant();
    let scoped = query;
    if (codEmpre) {
      scoped = scoped.eq('fa_codempr', codEmpre);
    } else if (rncEmpre) {
      scoped = scoped.eq('tenant_rnc', rncEmpre);
    } else {
      // Failsafe: sin tenant activo no devolvemos ni tocamos facturas.
      scoped = scoped.eq('fa_codempr', '__NO_TENANT__');
    }
    if (Number.isFinite(sucursal) && sucursal > 0) {
      scoped = scoped.eq('fa_codsucu', sucursal);
    }
    return scoped;
  }

  private applyTenantCompanyFilter(query: any): any {
    const { codEmpre, rncEmpre } = this.currentTenant();
    let scoped = query;
    if (codEmpre) {
      scoped = scoped.eq('fa_codempr', codEmpre);
    } else if (rncEmpre) {
      scoped = scoped.eq('tenant_rnc', rncEmpre);
    } else {
      scoped = scoped.eq('fa_codempr', '__NO_TENANT__');
    }
    return scoped;
  }

  private applyPendienteCajaFilter(query: any): any {
    return query
      .in('fa_status', ['C', 'F'])
      .or('fa_fpago.is.null,fa_fpago.eq.,fa_fpago.eq.N');
  }

  private applySinCierreCajaFilter(query: any): any {
    return query.or('fa_cierre.is.null,fa_cierre.eq.0');
  }

  private applyTenantFilterDetalle(query: any): any {
    const { codEmpre, sucursal, rncEmpre } = this.currentTenant();
    let scoped = query;
    if (codEmpre) {
      scoped = scoped.eq('df_codepr', codEmpre);
    } else if (rncEmpre) {
      scoped = scoped.eq('tenant_rnc', rncEmpre);
    } else {
      scoped = scoped.eq('df_codepr', '__NO_TENANT__');
    }
    if (Number.isFinite(sucursal) && sucursal > 0) {
      scoped = scoped.eq('df_codsucu', String(sucursal));
    }
    return scoped;
  }

  private async ensureTenantCodEmpre(): Promise<string> {
    const tenant = this.currentTenant();
    if (tenant.codEmpre) return tenant.codEmpre;
    if (!tenant.rncEmpre) return '';

    const { data, error } = await this.db
      .from('empresas')
      .select('cod_empre')
      .eq('rnc_empre', tenant.rncEmpre)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return String(data?.cod_empre || '').trim();
  }

  private async facturaExisteEnTenant(codFact: string): Promise<boolean> {
    const codigo = String(codFact || '').trim();
    if (!codigo) return false;

    let query = this.db
      .from('factura')
      .select('fa_codfact')
      .eq('fa_codfact', codigo)
      .limit(1);
    query = this.applyTenantFilter(query);
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    return !!data;
  }

  private async recalcularPendienteFactura(codFact: string): Promise<void> {
    const codigo = String(codFact || '').trim();
    if (!codigo) return;

    let detalleQuery = this.db
      .from('detfactura')
      .select('df_canpend,df_pendiente')
      .eq('df_codfact', codigo);
    detalleQuery = this.applyTenantFilterDetalle(detalleQuery);
    const { data: detalles, error: detalleError } = await detalleQuery;
    if (detalleError) throw detalleError;

    const hayPendiente = (detalles || []).some((d: any) => {
      const canpend = this.toNumber(d?.df_canpend);
      const flag = String(d?.df_pendiente || '').toUpperCase();
      return canpend > 0 || flag === 'P';
    });

    let facturaUpdate = this.db
      .from('factura')
      .update({ fa_pendiente: hayPendiente ? 'P' : 'N' })
      .eq('fa_codfact', codigo)
      .select('fa_codfact');
    facturaUpdate = this.applyTenantFilter(facturaUpdate);
    const { error: facturaError } = await facturaUpdate.maybeSingle();
    if (facturaError) throw facturaError;
  }

  private codigoProductoDetalle(item: any): string {
    const producto = item?.producto || {};
    return String(producto?.in_codmerc ?? item?.df_codMerc ?? item?.df_codmerc ?? '').trim();
  }

  /**
   * No se puede facturar un producto que no exista en el inventario de la
   * sucursal (tabla inventario). Se valida antes de escribir nada.
   */
  private async validarProductosEnInventarioSucursal(idsucursal: number, codigos: string[]): Promise<void> {
    const unicos = Array.from(new Set((codigos || []).map((c) => String(c || '').trim()).filter(Boolean)));
    if (!unicos.length) return;
    if (!Number.isFinite(idsucursal) || idsucursal <= 0) {
      throw new Error('Sucursal inválida para validar el inventario de la factura.');
    }
    const encontrados = new Set<string>();
    for (let i = 0; i < unicos.length; i += 100) {
      const { data, error } = await this.db
        .from('inventario')
        .select('inv_codprod')
        .eq('inv_codsucu', idsucursal)
        .in('inv_codprod', unicos.slice(i, i + 100));
      if (error) throw error;
      (data || []).forEach((r: any) => encontrados.add(String(r?.inv_codprod || '').trim()));
    }
    const faltantes = unicos.filter((c) => !encontrados.has(c));
    if (faltantes.length) {
      throw new Error(
        `No se puede facturar: estos productos no existen en el inventario de la sucursal ${idsucursal}: ` +
          `${faltantes.slice(0, 15).join(', ')}${faltantes.length > 15 ? '…' : ''}.`,
      );
    }
  }

  private async descontarInventarioFactura(
    detalle: any[],
    idsucursal: number,
  ): Promise<void> {
    if (!Number.isFinite(idsucursal) || idsucursal <= 0) {
      throw new Error('Sucursal invalida para descontar inventario.');
    }

    for (const item of detalle) {
      const producto = item?.producto || {};
      const codProducto = String(
        producto?.in_codmerc ?? item?.df_codMerc ?? item?.df_codmerc ?? '',
      ).trim();
      const cantidad = this.toNumber(
        item?.cantidad ?? item?.df_canMerc ?? item?.df_canmerc,
      );
      if (!codProducto || cantidad <= 0) continue;

      const { data: inventario, error: inventarioError } = await this.db
        .from('inventario')
        .select('*')
        .eq('inv_codsucu', idsucursal)
        .eq('inv_codprod', codProducto)
        .limit(1)
        .maybeSingle();
      if (inventarioError) throw inventarioError;
      if (!inventario) {
        throw new Error(`El producto ${codProducto} no existe en el inventario de la sucursal ${idsucursal}.`);
      }

      const existenciaNueva = this.toNumber(inventario?.inv_existencia) - cantidad;
      const { error: updateError } = await this.db
        .from('inventario')
        .update({
          inv_existencia: existenciaNueva,
          inv_fechamov: new Date().toISOString(),
        })
        .eq('id', Number(inventario.id))
        .eq('inv_codsucu', idsucursal)
        .eq('inv_codprod', codProducto);
      if (updateError) throw updateError;
    }
  }

  private mapFacturaDbToUi(row: any): any {
    if (!row) return row;
    return {
      ...row,
      fa_codFact: row.fa_codfact ?? row.fa_codFact ?? '',
      fa_ncfFact: row.fa_ncffact ?? row.fa_ncfFact ?? '',
      fa_rncFact: row.fa_rncfact ?? row.fa_rncFact ?? '',
      fa_fecNcf: row.fa_fecncf ?? row.fa_fecNcf ?? null,
      fa_tipoNcf: row.fa_tiponcf ?? row.fa_tipoNcf ?? null,
      fa_tiponcf: row.fa_tiponcf ?? row.fa_tipoNcf ?? null,
      fa_tipoitbis: row.fa_tipoitbis ?? row.fa_tipoitbis ?? '',
      fa_fecFact: row.fa_fecfact ?? row.fa_fecFact ?? null,
      fa_fecHora: row.fa_fechora ?? row.fa_fecHora ?? null,
      fa_fehora: row.fa_fehora ?? row.fa_fehora ?? null,
      fa_valFact: this.toNumber(row.fa_valfact ?? row.fa_valFact),
      fa_itbiFact: this.toNumber(row.fa_itbifact ?? row.fa_itbiFact),
      fa_subFact: this.toNumber(row.fa_subfact ?? row.fa_subFact),
      fa_desFact: this.toNumber(row.fa_desfact ?? row.fa_desFact),
      fa_cosFact: this.toNumber(row.fa_cosfact ?? row.fa_cosFact),
      fa_aboFact: this.toNumber(row.fa_abofact ?? row.fa_aboFact),
      fa_expFact: row.fa_expfact ?? row.fa_expFact ?? null,
      fa_codClie: row.fa_codclie ?? row.fa_codClie ?? null,
      fa_nomClie: row.fa_nomclie ?? row.fa_nomClie ?? '',
      fa_telClie: row.fa_telclie ?? row.fa_telClie ?? '',
      fa_telClie2: row.fa_telclie2 ?? row.fa_telClie2 ?? '',
      fa_dirClie: row.fa_dirclie ?? row.fa_dirClie ?? '',
      fa_contacto: row.fa_contacto ?? '',
      fa_codZona: row.fa_codzona ?? row.fa_codZona ?? null,
      fa_desZona: row.fa_deszona ?? row.fa_desZona ?? '',
      fa_codSect: row.fa_codsect ?? row.fa_codSect ?? null,
      fa_sector: row.fa_sector ?? '',
      fa_codVend: String(row.fa_codvend ?? row.fa_codVend ?? '').trim(),
      fa_nomVend: row.fa_nomvend ?? row.fa_nomVend ?? '',
      fa_notaFact: row.fa_notafact ?? row.fa_notaFact ?? '',
      fa_usuario: row.fa_usuario ?? '',
      fa_envio: row.fa_envio ?? null,
      fa_fpago: row.fa_fpago ?? '',
      fa_codfpago: row.fa_codfpago ?? null,
      fa_tipopago: this.toNumber(row.fa_tipopago ?? 1),
      fa_origenpago: row.fa_origenpago ?? '',
      fa_confirpago: row.fa_confirpago ?? '',
      fa_notapago: row.fa_notapago ?? '',
      fa_status: row.fa_status ?? '',
      fa_tipoFact: row.fa_tipofact ?? row.fa_tipoFact ?? null,
      fa_imp: row.fa_imp ?? '',
      fa_tipoRnc: row.fa_tipornc ?? row.fa_tipoRnc ?? null,
      fa_fecha: row.fa_fecha ?? '',
      fa_codSucu: row.fa_codsucu ?? row.fa_codSucu ?? null,
      fa_correo: row.fa_correo ?? '',
      fa_codEmpr: row.fa_codempr ?? row.fa_codEmpr ?? '',
      fa_impresa: row.fa_impresa ?? '',
      fa_reimpresa: row.fa_reimpresa ?? '',
      fa_entrega: row.fa_entrega ?? '',
      fa_entregada: row.fa_entregada ?? row.fa_entrega ?? '',
      fa_impalmaf: row.fa_impalmaf ?? '',
      fa_impalmap: row.fa_impalmap ?? '',
      fa_facturada: row.fa_facturada ?? '',
      fa_pendiente: row.fa_pendiente ?? '',
      fa_despacho: row.fa_despacho ?? '',
      estado_dgii: row.estado_dgii ?? '',
      codseguridad: row.codseguridad ?? '',
      qr_link: row.qr_link ?? '',
      fec_firma: row.fec_firma ?? '',
      dgii_request_json: this.toJsonOrNull(row.dgii_request_json),
      dgii_response_json: this.toJsonOrNull(row.dgii_response_json),
      dgii_response_raw: this.toJsonOrNull(row.dgii_response_raw),
      dgii_mensajes: this.toJsonOrNull(row.dgii_mensajes),
      dgii_error_message: row.dgii_error_message ?? '',
      dgii_track_id: row.dgii_track_id ?? '',
      dgii_codigo: row.dgii_codigo ?? '',
      dgii_updated_at: row.dgii_updated_at ?? null,
      ecf: row.ecf ?? '',
      rfce: row.rfce ?? '',
      estado_envio_dgii: row.estado_envio_dgii ?? '',
      fa_cierre: row.fa_cierre ?? '',
      fa_salida: row.fa_salida ?? '',
      idsalida: row.idsalida ?? null,
    };
  }

  private mapDetalleDbToUi(row: any): any {
    if (!row) return row;
    return {
      ...row,
      df_codFact: row.df_codfact ?? row.df_codFact ?? '',
      df_fecFact: row.df_fecfact ?? row.df_fecFact ?? null,
      df_codMerc: row.df_codmerc ?? row.df_codMerc ?? '',
      df_tipoMerc: row.df_tipomerc ?? row.df_tipoMerc ?? '',
      df_codGrupo: row.df_codgrupo ?? row.df_codGrupo ?? '',
      df_desMerc: row.df_desmerc ?? row.df_desMerc ?? '',
      df_canMerc: this.toNumber(row.df_canmerc ?? row.df_canMerc),
      df_preMerc: this.toNumber(row.df_premerc ?? row.df_preMerc),
      df_valMerc: this.toNumber(row.df_valmerc ?? row.df_valMerc),
      df_unidad: row.df_unidad ?? '',
      df_cosMerc: this.toNumber(row.df_cosmerc ?? row.df_cosMerc),
      df_codClie: row.df_codclie ?? row.df_codClie ?? null,
      df_imp: row.df_imp ?? '',
      df_status: row.df_status ?? '',
      enviado: row.enviado ?? null,
      reimpresa: row.reimpresa ?? null,
      df_nomClie: row.df_nomclie ?? row.df_nomClie ?? '',
      df_codEpr: row.df_codepr ?? row.df_codEpr ?? '',
      df_codSucu: row.df_codsucu ?? row.df_codSucu ?? '',
      df_pendiente: row.df_pendiente ?? '',
      df_canpend: this.toNumber(row.df_canpend ?? row.df_canpend),
    };
  }

  private telefonoFactura(input: any): string | null {
    const telefono1 = String(input?.fa_telClie ?? input?.fa_telclie ?? '')
      .trim();
    const telefono2 = String(input?.fa_telClie2 ?? input?.fa_telclie2 ?? '')
      .trim();
    const telefonos = [telefono1, telefono2].filter(Boolean).join('    ');
    return this.toStringMax(telefonos, 26);
  }

  private fechaMasDias(fechaInput: any, dias: number): string | null {
    const fecha = this.normalizeDate(fechaInput);
    if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null;
    const [year, month, day] = fecha.split('-').map(Number);
    const resultado = new Date(year, month - 1, day);
    resultado.setDate(resultado.getDate() + dias);
    const y = resultado.getFullYear();
    const m = String(resultado.getMonth() + 1).padStart(2, '0');
    const d = String(resultado.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private mapFacturaUiToDb(input: any): any {
    const fechaFactura = this.normalizeDate(input?.fa_fecFact);
    const payload: any = {
      fa_codfact: this.toStringMax(input?.fa_codFact, 12),
      fa_ncffact: this.toStringMax(input?.fa_ncfFact, 19),
      fa_rncfact: this.toStringMax(input?.fa_rncFact, 13),
      fa_fecncf: this.normalizeDate(input?.fa_fecNcf),
      fa_tiponcf: this.toNumberOrNull(input?.fa_tipoNcf),
      fa_tipoitbis: this.toStringMax(input?.fa_tipoitbis, 20),
      fa_fecfact: fechaFactura,
      fa_fechora: input?.fa_fecHora || null,
      fa_fehora: input?.fa_fehora || new Date().toISOString(),
      fa_valfact: this.toNumberOrNull(input?.fa_valFact),
      fa_itbifact: this.toNumberOrNull(input?.fa_itbiFact),
      fa_subfact: this.toNumberOrNull(input?.fa_subFact),
      fa_desfact: this.toNumberOrNull(input?.fa_desFact),
      fa_cosfact: this.toNumberOrNull(input?.fa_cosFact),
      fa_abofact: this.toNumberOrNull(input?.fa_aboFact),
      fa_expfact: this.normalizeDate(input?.fa_expFact) || this.fechaMasDias(fechaFactura, 30),
      fa_codclie: this.toNumberOrNull(input?.fa_codClie),
      fa_nomclie: this.toStringMax(input?.fa_nomClie, 39),
      fa_telclie: this.telefonoFactura(input),
      fa_dirclie: this.toStringMax(input?.fa_dirClie, 40),
      fa_contacto: this.toStringMax(input?.fa_contacto, 30),
      fa_codzona: this.toNumberOrNull(input?.fa_codZona),
      fa_deszona: this.toStringMax(input?.fa_desZona, 25),
      fa_codsect: this.toNumberOrNull(input?.fa_codSect),
      fa_sector: this.toStringMax(input?.fa_sector, 35),
      fa_codvend: this.toStringMax(input?.fa_codVend, 10),
      fa_nomvend: this.toStringMax(input?.fa_nomVend, 15),
      fa_notafact: this.toStringOrNull(input?.fa_notaFact),
      fa_usuario: this.toStringMax(input?.fa_usuario, 30),
      fa_envio: this.toNumberOrNull(input?.fa_envio),
      fa_fpago: this.toStringMax(input?.fa_fpago, 20),
      fa_codfpago: this.toNumberOrNull(input?.fa_codfpago),
      fa_tipopago: this.toNumberOrNull(input?.fa_tipopago) ?? 1,
      fa_origenpago: this.toStringMax(input?.fa_origenpago, 30),
      fa_confirpago: this.toStringMax(input?.fa_confirpago, 50),
      fa_notapago: this.toStringOrNull(input?.fa_notapago),
      fa_status: this.toStringMax(input?.fa_status, 3),
      fa_tipofact: this.toNumberOrNull(input?.fa_tipoFact),
      fa_imp: this.toStringMax(input?.fa_imp, 1),
      fa_tipornc: this.toNumberOrNull(input?.fa_tipoRnc),
      fa_fecha: this.toStringMax(input?.fa_fecha, 8),
      fa_codsucu: this.toNumberOrNull(input?.fa_codSucu),
      fa_correo: this.toStringMax(input?.fa_correo, 30),
      fa_codempr: this.toStringMax(input?.fa_codEmpr, 6),
      fa_impresa: this.toDbFlag(input?.fa_impresa),
      fa_reimpresa: this.toDbFlag(input?.fa_reimpresa),
      fa_entrega: this.toDbFlag(input?.fa_entrega),
      fa_impalmaf: this.toDbFlag(input?.fa_impalmaf),
      fa_impalmap: this.toDbFlag(input?.fa_impalmap),
      fa_facturada: this.toDbFlag(input?.fa_facturada),
      fa_pendiente: this.toDbFlag(input?.fa_pendiente),
      fa_despacho: this.toDbFlag(input?.fa_despacho),
      estado_dgii: this.toStringOrNull(input?.estado_dgii),
      codseguridad: this.toStringOrNull(input?.codseguridad),
      qr_link: this.toStringOrNull(input?.qr_link),
      fec_firma: this.toStringOrNull(input?.fec_firma),
      dgii_request_json: this.toJsonOrNull(input?.dgii_request_json),
      dgii_response_json: this.toJsonOrNull(input?.dgii_response_json),
      dgii_response_raw: this.toJsonOrNull(input?.dgii_response_raw),
      dgii_mensajes: this.toJsonOrNull(input?.dgii_mensajes),
      dgii_error_message: this.toStringOrNull(input?.dgii_error_message),
      dgii_track_id: this.toStringOrNull(input?.dgii_track_id),
      dgii_codigo: this.toStringOrNull(input?.dgii_codigo),
      dgii_updated_at: input?.dgii_updated_at || null,
      ecf: this.toStringOrNull(input?.ecf),
      rfce: this.toStringOrNull(input?.rfce),
      estado_envio_dgii: this.toStringMax(input?.estado_envio_dgii, 50),
      fa_cierre: this.toStringMax(input?.fa_cierre, 20),
      fa_salida: this.toStringMax(input?.fa_salida, 1),
      idsalida: this.toStringOrNull(input?.idsalida),
    };

    Object.keys(payload).forEach((k) => {
      if (payload[k] === undefined) {
        delete payload[k];
      }
    });

    return payload;
  }

  private mapFacturaUiPatchToDb(input: any): any {
    const has = (key: string) => Object.prototype.hasOwnProperty.call(input || {}, key);
    const payload: any = {};
    const set = (uiKey: string, dbKey: string, mapper: (value: any) => any) => {
      if (has(uiKey)) payload[dbKey] = mapper(input[uiKey]);
    };

    set('fa_codFact', 'fa_codfact', (v) => this.toStringMax(v, 12));
    set('fa_ncfFact', 'fa_ncffact', (v) => this.toStringMax(v, 19));
    set('fa_rncFact', 'fa_rncfact', (v) => this.toStringMax(v, 13));
    set('fa_fecNcf', 'fa_fecncf', (v) => this.normalizeDate(v));
    set('fa_tipoNcf', 'fa_tiponcf', (v) => this.toNumberOrNull(v));
    set('fa_tipoitbis', 'fa_tipoitbis', (v) => this.toStringMax(v, 20));
    set('fa_fecFact', 'fa_fecfact', (v) => this.normalizeDate(v));
    set('fa_fecHora', 'fa_fechora', (v) => v || null);
    set('fa_fehora', 'fa_fehora', (v) => v || new Date().toISOString());
    set('fa_valFact', 'fa_valfact', (v) => this.toNumberOrNull(v));
    set('fa_itbiFact', 'fa_itbifact', (v) => this.toNumberOrNull(v));
    set('fa_subFact', 'fa_subfact', (v) => this.toNumberOrNull(v));
    set('fa_desFact', 'fa_desfact', (v) => this.toNumberOrNull(v));
    set('fa_cosFact', 'fa_cosfact', (v) => this.toNumberOrNull(v));
    set('fa_aboFact', 'fa_abofact', (v) => this.toNumberOrNull(v));
    set('fa_expFact', 'fa_expfact', (v) => this.normalizeDate(v));
    set('fa_codClie', 'fa_codclie', (v) => this.toNumberOrNull(v));
    set('fa_nomClie', 'fa_nomclie', (v) => this.toStringMax(v, 39));
    if (has('fa_telClie') || has('fa_telClie2')) {
      payload.fa_telclie = this.telefonoFactura(input);
    }
    set('fa_dirClie', 'fa_dirclie', (v) => this.toStringMax(v, 40));
    set('fa_contacto', 'fa_contacto', (v) => this.toStringMax(v, 30));
    set('fa_codZona', 'fa_codzona', (v) => this.toNumberOrNull(v));
    set('fa_desZona', 'fa_deszona', (v) => this.toStringMax(v, 25));
    set('fa_codSect', 'fa_codsect', (v) => this.toNumberOrNull(v));
    set('fa_sector', 'fa_sector', (v) => this.toStringMax(v, 35));
    set('fa_codVend', 'fa_codvend', (v) => this.toStringMax(v, 10));
    set('fa_nomVend', 'fa_nomvend', (v) => this.toStringMax(v, 15));
    set('fa_notaFact', 'fa_notafact', (v) => this.toStringOrNull(v));
    set('fa_usuario', 'fa_usuario', (v) => this.toStringMax(v, 30));
    set('fa_envio', 'fa_envio', (v) => this.toNumberOrNull(v));
    set('fa_fpago', 'fa_fpago', (v) => this.toStringMax(v, 20));
    set('fa_codfpago', 'fa_codfpago', (v) => this.toNumberOrNull(v));
    set('fa_origenpago', 'fa_origenpago', (v) => this.toStringMax(v, 30));
    set('fa_confirpago', 'fa_confirpago', (v) => this.toStringMax(v, 50));
    set('fa_notapago', 'fa_notapago', (v) => this.toStringOrNull(v));
    set('fa_status', 'fa_status', (v) => this.toStringMax(v, 3));
    set('fa_tipoFact', 'fa_tipofact', (v) => this.toNumberOrNull(v));
    set('fa_imp', 'fa_imp', (v) => this.toStringMax(v, 1));
    set('fa_tipoRnc', 'fa_tipornc', (v) => this.toNumberOrNull(v));
    set('fa_fecha', 'fa_fecha', (v) => this.toStringMax(v, 8));
    set('fa_codSucu', 'fa_codsucu', (v) => this.toNumberOrNull(v));
    set('fa_correo', 'fa_correo', (v) => this.toStringMax(v, 30));
    set('fa_codEmpr', 'fa_codempr', (v) => this.toStringMax(v, 6));
    set('fa_impresa', 'fa_impresa', (v) => this.toDbFlag(v));
    set('fa_reimpresa', 'fa_reimpresa', (v) => this.toDbFlag(v));
    set('fa_entrega', 'fa_entrega', (v) => this.toDbFlag(v));
    set('fa_impalmaf', 'fa_impalmaf', (v) => this.toDbFlag(v));
    set('fa_impalmap', 'fa_impalmap', (v) => this.toDbFlag(v));
    set('fa_facturada', 'fa_facturada', (v) => this.toDbFlag(v));
    set('fa_pendiente', 'fa_pendiente', (v) => this.toDbFlag(v));
    set('fa_despacho', 'fa_despacho', (v) => this.toDbFlag(v));
    set('estado_dgii', 'estado_dgii', (v) => this.toStringOrNull(v));
    set('codseguridad', 'codseguridad', (v) => this.toStringOrNull(v));
    set('qr_link', 'qr_link', (v) => this.toStringOrNull(v));
    set('fec_firma', 'fec_firma', (v) => this.toStringOrNull(v));
    set('dgii_request_json', 'dgii_request_json', (v) => this.toJsonOrNull(v));
    set('dgii_response_json', 'dgii_response_json', (v) => this.toJsonOrNull(v));
    set('dgii_response_raw', 'dgii_response_raw', (v) => this.toJsonOrNull(v));
    set('dgii_mensajes', 'dgii_mensajes', (v) => this.toJsonOrNull(v));
    set('dgii_error_message', 'dgii_error_message', (v) => this.toStringOrNull(v));
    set('dgii_track_id', 'dgii_track_id', (v) => this.toStringOrNull(v));
    set('dgii_codigo', 'dgii_codigo', (v) => this.toStringOrNull(v));
    set('dgii_updated_at', 'dgii_updated_at', (v) => v || null);
    set('ecf', 'ecf', (v) => this.toStringOrNull(v));
    set('rfce', 'rfce', (v) => this.toStringOrNull(v));
    set('estado_envio_dgii', 'estado_envio_dgii', (v) => this.toStringMax(v, 50));
    set('fa_cierre', 'fa_cierre', (v) => this.toStringMax(v, 20));
    set('fa_salida', 'fa_salida', (v) => this.toStringMax(v, 1));
    set('idsalida', 'idsalida', (v) => this.toStringOrNull(v));

    Object.keys(payload).forEach((k) => {
      if (payload[k] === undefined) delete payload[k];
    });
    return payload;
  }

  private buildFacturaCodeFromContFactura(
    ano: number,
    idsucursal: number,
    contfact: number,
  ): string {
    const anoStr = String(ano || new Date().getFullYear()).padStart(4, '0').slice(-4);
    const sucursalStr = String(idsucursal || 0).padStart(2, '0').slice(-2);
    const contStr = String(contfact || 0).padStart(5, '0').slice(-5);
    return `${anoStr}${sucursalStr}${contStr}`;
  }

  private contfacturaCounterField(row: any): string {
    if (Object.prototype.hasOwnProperty.call(row || {}, 'contfact')) return 'contfact';
    if (Object.prototype.hasOwnProperty.call(row || {}, 'contador')) return 'contador';
    throw new Error('El registro de contfactura no tiene el campo contfact.');
  }

  private contfacturaIdField(row: any): string {
    if (Object.prototype.hasOwnProperty.call(row || {}, 'id')) return 'id';
    if (Object.prototype.hasOwnProperty.call(row || {}, 'cod')) return 'cod';
    if (Object.prototype.hasOwnProperty.call(row || {}, 'idcontfact')) return 'idcontfact';
    if (Object.prototype.hasOwnProperty.call(row || {}, 'idContFact')) return 'idContFact';
    return '';
  }

  private async getOrPickContFacturaRow(idsucursal: number): Promise<any | null> {
    const year = new Date().getFullYear();
    const { data, error } = await this.db
      .from('contfactura')
      .select('*')
      .order('id', { ascending: false })
      .limit(200);
    if (error) throw error;

    const rows = Array.isArray(data) ? data : [];
    return (
      rows.find(
        (r: any) =>
          this.toNumber(r?.idsucursal) === idsucursal &&
          this.toNumber(r?.ano) === year,
      ) ||
      rows.find((r: any) => this.toNumber(r?.idsucursal) === idsucursal) ||
      rows.find(
        (r: any) =>
          r?.idsucursal === null ||
          r?.idsucursal === undefined ||
          this.toNumber(r?.idsucursal) === 0,
      ) ||
      null
    );
  }

  private async nextFacturaCode(idsucursal: number): Promise<string> {
    if (!Number.isFinite(idsucursal) || idsucursal <= 0) {
      throw new Error('Sucursal invalida para generar el numero de factura.');
    }

    const contRow = await this.getOrPickContFacturaRow(idsucursal);
    if (!contRow) {
      throw new Error(`No existe contfactura para la sucursal ${idsucursal}.`);
    }

    const idField = this.contfacturaIdField(contRow);
    const contId = this.toNumberOrNull(
      contRow?.id ?? contRow?.cod ?? contRow?.idcontfact ?? contRow?.idContFact,
    );
    if (!idField || !contId) {
      throw new Error('contfactura sin id.');
    }

    const counterField = this.contfacturaCounterField(contRow);
    const ano = this.toNumber(contRow?.ano) || new Date().getFullYear();
    const contActual = this.toNumber(contRow?.[counterField]);

    for (let step = 1; step <= 50; step += 1) {
      const next = contActual + step;
      const codigo = this.buildFacturaCodeFromContFactura(ano, idsucursal, next);
      const existe = await this.facturaExisteEnTenant(codigo);
      if (existe) continue;

      const { error: updateError } = await this.db
        .from('contfactura')
        .update({ [counterField]: next })
        .eq(idField, contId);
      if (updateError) throw updateError;

      return codigo;
    }

    throw new Error('No se pudo generar un numero de factura disponible desde contfactura.');
  }

  reservarNumeroGastoMenor(): Observable<any> {
    if (!this.useSupabase) {
      return throwError(() => new Error('Supabase no esta configurado para generar el numero de gasto menor.'));
    }

    return from((async () => {
      const idsucursal = Number(localStorage.getItem('idSucursal') || 0);
      if (!Number.isFinite(idsucursal) || idsucursal <= 0) {
        throw new Error('Sucursal invalida para generar el numero de gasto menor.');
      }

      for (let intento = 0; intento < 10; intento += 1) {
        const contRow = await this.getOrPickContFacturaRow(idsucursal);
        if (!contRow) {
          throw new Error(`No existe contfactura para la sucursal ${idsucursal}.`);
        }
        if (!Object.prototype.hasOwnProperty.call(contRow, 'contgastomenor')) {
          throw new Error('Falta el campo contgastomenor en contfactura. Ejecute migrate_gastos_menores_control.sql.');
        }

        const idField = this.contfacturaIdField(contRow);
        const contId = this.toNumberOrNull(
          contRow?.id ?? contRow?.cod ?? contRow?.idcontfact ?? contRow?.idContFact,
        );
        if (!idField || !contId) throw new Error('contfactura sin id.');

        const ano = this.toNumber(contRow?.ano) || new Date().getFullYear();
        const actual = this.toNumber(contRow?.contgastomenor);
        const siguiente = actual + 1;

        let update = this.db
          .from('contfactura')
          .update({ contgastomenor: siguiente })
          .eq(idField, contId)
          .select('contgastomenor');
        update = contRow?.contgastomenor === null || contRow?.contgastomenor === undefined
          ? update.is('contgastomenor', null)
          : update.eq('contgastomenor', actual);

        const { data: updated, error } = await update.maybeSingle();
        if (error) throw error;
        if (!updated) continue;

        return this.buildFacturaCodeFromContFactura(ano, idsucursal, siguiente);
      }

      throw new Error('No se pudo reservar un numero de gasto menor. Intente nuevamente.');
    })()).pipe(
      map((numero) => ({
        status: 'success',
        code: 200,
        message: 'Numero de gasto menor reservado',
        data: { numero },
      })),
    );
  }

  private normalizeTipoEncfFromTipoNcf(tipoNcf: any): { tipoNumero: number | null; tipoencf: string } {
    const raw = String(tipoNcf ?? '').trim().toUpperCase();
    if (!raw) return { tipoNumero: null, tipoencf: '' };

    if (/^[A-Z]\d{1,3}$/.test(raw)) {
      const tipoNumero = this.toNumberOrNull(raw.slice(1));
      if (tipoNumero !== null) {
        return {
          tipoNumero,
          tipoencf: `${raw[0]}${String(tipoNumero).padStart(2, '0')}`,
        };
      }
    }

    const tipoNumero = this.toNumberOrNull(raw);
    if (tipoNumero !== null && tipoNumero > 0) {
      const prefijo = tipoNumero >= 31 ? 'E' : 'B';
      return {
        tipoNumero,
        tipoencf: `${prefijo}${String(tipoNumero).padStart(2, '0')}`,
      };
    }

    return { tipoNumero: null, tipoencf: raw };
  }

  private buildEncfNumber(tipoencf: string, secuencia: number): string {
    const prefijo = String(tipoencf || '').trim().toUpperCase();
    const correlativo = Math.max(1, Math.trunc(Number(secuencia) || 1));
    return `${prefijo}${String(correlativo).padStart(10, '0')}`;
  }

  private async reserveNextEncf(codempr: string, tipoNcf: any): Promise<EncfReservation> {
    const codEmpresa = String(codempr || '').trim().toUpperCase();
    if (!codEmpresa) {
      throw new Error('No hay empresa activa para asignar ENCF.');
    }

    const { tipoNumero, tipoencf } = this.normalizeTipoEncfFromTipoNcf(tipoNcf);
    if (!tipoencf && tipoNumero === null) {
      throw new Error('Tipo de comprobante inválido para asignar ENCF.');
    }

    for (let intento = 0; intento < 5; intento++) {
      let queryByTipo = this.db
        .from('encf')
        .select('id,codempr,tipo,tipoencf,desdeencf,hastaencf,cantencf,countencf,fechaencf')
        .eq('codempr', codEmpresa)
        .order('id', { ascending: false })
        .limit(1);

      if (tipoNumero !== null) {
        queryByTipo = queryByTipo.eq('tipo', tipoNumero);
      } else {
        queryByTipo = queryByTipo.eq('tipoencf', tipoencf);
      }

      const { data: byTipo, error: byTipoError } = await queryByTipo.maybeSingle();
      if (byTipoError) throw byTipoError;

      let encfRow = byTipo;
      if (!encfRow && tipoencf) {
        const { data: byText, error: byTextError } = await this.db
          .from('encf')
          .select('id,codempr,tipo,tipoencf,desdeencf,hastaencf,cantencf,countencf,fechaencf')
          .eq('codempr', codEmpresa)
          .eq('tipoencf', tipoencf)
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (byTextError) throw byTextError;
        encfRow = byText;
      }

      if (!encfRow) {
        throw new Error(`No hay secuencia ENCF configurada para ${codEmpresa} (${tipoencf || tipoNumero}).`);
      }

      const desde = this.toNumber(encfRow?.desdeencf);
      const base = desde > 0 ? desde : 1;
      const oldCount = Math.max(0, this.toNumber(encfRow?.countencf));
      const nextSecuencia = base + oldCount;
      const hasta = this.toNumber(encfRow?.hastaencf);
      const cant = this.toNumber(encfRow?.cantencf);

      if (hasta > 0 && nextSecuencia > hasta) {
        throw new Error(`La secuencia ${encfRow?.tipoencf || tipoencf} alcanzó su límite (${hasta}).`);
      }

      if (cant > 0 && oldCount >= cant) {
        throw new Error(`La secuencia ${encfRow?.tipoencf || tipoencf} no tiene disponibilidad.`);
      }

      const newCount = oldCount + 1;
      let updateQuery = this.db
        .from('encf')
        .update({ countencf: newCount })
        .eq('id', Number(encfRow?.id))
        .select('id,countencf');

      if (encfRow?.countencf === null || encfRow?.countencf === undefined || encfRow?.countencf === '') {
        updateQuery = updateQuery.is('countencf', null);
      } else {
        updateQuery = updateQuery.eq('countencf', oldCount);
      }

      const { data: updated, error: updateError } = await updateQuery.maybeSingle();
      if (updateError) throw updateError;
      if (!updated) continue;

      const tipoFinal = String(encfRow?.tipoencf || tipoencf || '').trim().toUpperCase();
      const ncf = this.buildEncfNumber(tipoFinal, nextSecuencia);
      return {
        encfId: Number(encfRow?.id),
        codempr: codEmpresa,
        tipoencf: tipoFinal,
        tipoNumero: this.toNumberOrNull(encfRow?.tipo) ?? tipoNumero,
        ncf,
        oldCount,
        newCount,
        fechaVencimiento: encfRow?.fechaencf ? String(encfRow.fechaencf) : null,
      };
    }

    throw new Error('No se pudo reservar la secuencia ENCF. Intenta nuevamente.');
  }

  private async rollbackEncfReservation(reservation: EncfReservation | null): Promise<void> {
    if (!reservation) return;
    try {
      await this.db
        .from('encf')
        .update({ countencf: reservation.oldCount })
        .eq('id', reservation.encfId)
        .eq('countencf', reservation.newCount);
    } catch {
      // Best-effort rollback.
    }
  }

  asignarEncfFactura(fa_codFact: string, scope?: { empresa?: string | null; sucursal?: number | string | null }): Observable<any> {
    if (!this.useSupabase) {
      return this.http.PatchRequest(
        `/facturacion/asignar-encf/${fa_codFact}`,
        {},
      );
    }

    const codigo = String(fa_codFact || '').trim();
    const empresa = String(scope?.empresa || '').trim();
    const sucursal = this.toNumberOrNull(scope?.sucursal);
    return from((async () => {
      if (!codigo) {
        throw new Error('Debe indicar la factura para generar el ENCF.');
      }

      let facturaQuery = this.db
        .from('factura')
        .select('*')
        .eq('fa_codfact', codigo)
        .limit(1);
      if (empresa) facturaQuery = facturaQuery.eq('fa_codempr', empresa);
      if (sucursal) facturaQuery = facturaQuery.eq('fa_codsucu', sucursal);
      if (!empresa && !sucursal) facturaQuery = this.applyTenantFilter(facturaQuery);
      const { data: factura, error: facturaError } = await facturaQuery.maybeSingle();
      if (facturaError) throw facturaError;
      if (!factura) {
        throw new Error(`Factura ${codigo} no pertenece al tenant activo.`);
      }

      const encfActual = String(factura?.fa_ncffact || '').trim();
      if (encfActual) {
        return {
          status: 'success',
          code: 200,
          data: this.mapFacturaDbToUi(factura),
        };
      }

      const codEmpresa = String(
        factura?.fa_codempr || (await this.ensureTenantCodEmpre()) || '',
      ).trim();
      const tipoNcf = factura?.fa_tiponcf;
      if (!tipoNcf) {
        throw new Error('La factura no tiene tipo de comprobante para generar ENCF.');
      }

      let reservation: EncfReservation | null = null;
      try {
        reservation = await this.reserveNextEncf(codEmpresa, tipoNcf);
        const patch: any = {
          fa_ncffact: reservation.ncf,
          fa_fecncf: this.normalizeDate(new Date()),
        };

        let updateQuery = this.db
          .from('factura')
          .update(patch)
          .eq('fa_codfact', codigo)
          .select('*');
        if (empresa) updateQuery = updateQuery.eq('fa_codempr', empresa);
        if (sucursal) updateQuery = updateQuery.eq('fa_codsucu', sucursal);
        if (!empresa && !sucursal) updateQuery = this.applyTenantFilter(updateQuery);
        const { data: actualizada, error: updateError } = await updateQuery.maybeSingle();
        if (updateError) throw updateError;
        if (!actualizada) {
          throw new Error(`No se pudo actualizar el ENCF de la factura ${codigo}.`);
        }

        return {
          status: 'success',
          code: 200,
          data: this.mapFacturaDbToUi(actualizada),
        };
      } catch (error) {
        await this.rollbackEncfReservation(reservation);
        throw error;
      }
    })());
  }

  reservarEncf(tipoNcf: any): Observable<any> {
    if (!this.useSupabase) {
      return from(Promise.reject(new Error('La reserva directa de ENCF solo esta disponible con Supabase.')));
    }

    return from((async () => {
      const codEmpresa = await this.ensureTenantCodEmpre();
      const reservation = await this.reserveNextEncf(codEmpresa, tipoNcf);
      return {
        status: 'success',
        code: 200,
        data: reservation,
      };
    })());
  }

  getByNumero(numero: string, scope?: { empresa?: string | null; sucursal?: number | string | null }): Observable<any> {
    if (!this.useSupabase) {
      return this.http.GetRequest<any>(`/factura-numero/${numero}`, false);
    }

    const codigo = String(numero || '').trim();
    const empresa = String(scope?.empresa || '').trim();
    return from((async () => {
      let query = this.db.from('factura').select('*').eq('fa_codfact', codigo).limit(1);
      if (empresa) {
        query = query.eq('fa_codempr', empresa);
      } else {
        query = this.applyTenantFilter(query);
      }
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      const mapped = data ? this.mapFacturaDbToUi(data) : null;
      return {
        ...(mapped || {}),
        status: mapped ? 'success' : 'not_found',
        code: mapped ? 200 : 404,
        data: mapped,
      };
    })());
  }

  getResumenCajaPorNumero(numero: string, scope?: { empresa?: string | null; sucursal?: number | string | null }): Observable<any> {
    if (!this.useSupabase) {
      return this.getByNumero(numero, scope);
    }

    const codigo = String(numero || '').trim();
    const empresa = String(scope?.empresa || '').trim();
    const sucursal = this.toNumberOrNull(scope?.sucursal);
    return from((async () => {
      let query = this.db
        .from('factura')
        .select(this.columnasFacturaCajaResumen)
        .eq('fa_codfact', codigo)
        .limit(1);

      if (empresa) {
        query = query.eq('fa_codempr', empresa);
        if (sucursal && sucursal > 0) {
          query = query.eq('fa_codsucu', sucursal);
        }
      } else if (sucursal && sucursal > 0) {
        query = this.applyTenantCompanyFilter(query).eq('fa_codsucu', sucursal);
      } else {
        query = this.applyTenantFilter(query);
      }

      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      const mapped = data ? this.mapFacturaDbToUi(data) : null;
      return {
        ...(mapped || {}),
        status: mapped ? 'success' : 'not_found',
        code: mapped ? 200 : 404,
        data: mapped,
      };
    })());
  }

  obtenerNcfFactura(numero: string): Observable<string> {
    const codigo = String(numero || '').trim();
    if (!this.useSupabase) {
      return this.http
        .GetRequest<any>(`/factura-numero/${encodeURIComponent(codigo)}`, false)
        .pipe(
          map((response: any) => {
            const factura = Array.isArray(response?.data)
              ? response.data[0]
              : response?.data || response;
            return String(factura?.fa_ncffact ?? '').trim();
          }),
        );
    }

    return from((async () => {
      let query = this.db
        .from('factura')
        .select('fa_ncffact')
        .eq('fa_codfact', codigo)
        .limit(1);
      query = this.applyTenantFilter(query);
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      return String(data?.fa_ncffact ?? '').trim();
    })());
  }

  marcarImpresa(
    numero: string,
    body: { fa_envio?: string; fa_fpago?: string; fa_codfpago?: string }
  ) {
    if (!this.useSupabase) {
      return this.http.PatchRequest(`/factura-impresa/${numero}`, body);
    }

    return from((async () => {
      const patch: any = {};
      if (body?.fa_envio !== undefined) patch.fa_envio = this.toNumberOrNull(body.fa_envio);
      if (body?.fa_fpago !== undefined) patch.fa_fpago = this.toStringOrNull(body.fa_fpago);
      if (body?.fa_codfpago !== undefined) patch.fa_codfpago = this.toNumberOrNull(body.fa_codfpago);
      patch.fa_impresa = 'S';

      let updateQuery = this.db
        .from('factura')
        .update(patch)
        .eq('fa_codfact', String(numero))
        .select('*');
      updateQuery = this.applyTenantFilter(updateQuery);
      const { data, error } = await updateQuery.maybeSingle();
      if (error) throw error;
      return { status: 'success', code: 200, data: this.mapFacturaDbToUi(data) };
    })());
  }

  guardarFacturacion(datosParaGuardar: any): Observable<any> {
    if (!this.useSupabase) {
      return this.http.PostRequest<any, any>('/facturacion', datosParaGuardar);
    }

    return from((async () => {
      try {
        const facturaRaw = { ...(datosParaGuardar?.factura || {}) };
        const detalleRaw = Array.isArray(datosParaGuardar?.detalle)
          ? datosParaGuardar.detalle
          : [];
        const tenantCodEmpre = await this.ensureTenantCodEmpre();
        const tenantSucursal = this.currentTenant().sucursal;
        if (!tenantCodEmpre) {
          throw new Error('No hay tenant activo para registrar facturas.');
        }

        const idsucursalFactura = this.toNumber(
          facturaRaw?.fa_codSucu ?? tenantSucursal,
        );
        // Antes de tomar numero de factura: todos los productos deben estar
        // en el inventario de la sucursal.
        await this.validarProductosEnInventarioSucursal(
          Number.isFinite(tenantSucursal) && tenantSucursal > 0 ? tenantSucursal : idsucursalFactura,
          detalleRaw.map((item: any) => this.codigoProductoDetalle(item)),
        );
        const codigo = await this.nextFacturaCode(idsucursalFactura);

        facturaRaw.fa_codFact = codigo;
        facturaRaw.fa_codEmpr = tenantCodEmpre;
        if (Number.isFinite(tenantSucursal) && tenantSucursal > 0) {
          facturaRaw.fa_codSucu = tenantSucursal;
        }

        const facturaPayload = this.mapFacturaUiToDb(facturaRaw);
        facturaPayload.fa_codfact = codigo;
        facturaPayload.fa_codempr = tenantCodEmpre;
        facturaPayload.tenant_rnc = this.toStringOrNull(this.currentTenant().rncEmpre);
        if (Number.isFinite(tenantSucursal) && tenantSucursal > 0) {
          facturaPayload.fa_codsucu = tenantSucursal;
        }
        facturaPayload.fa_status = 'C';
        // Al grabar facturas: siempre quedan pendientes de pago
        // (la forma de pago vive en fa_codfpago; fa_fpago se usa como flag/estado).
        facturaPayload.fa_fpago = 'N';
        facturaPayload.fa_impresa = 'N';
        facturaPayload.fa_reimpresa = 'N';
        facturaPayload.fa_entrega = 'N';
        const marcasAlmacen = this.marcasAlmacenPorDetalle(detalleRaw);
        facturaPayload.fa_impalmaf = marcasAlmacen.fa_impalmaf;
        facturaPayload.fa_impalmap = marcasAlmacen.fa_impalmap;
        facturaPayload.fa_pendiente = 'N';
        facturaPayload.fa_despacho = 'N';
        facturaPayload.fa_salida = 'N';

        const { data: insertedFactura, error: facturaError } = await this.db
          .from('factura')
          .insert(facturaPayload)
          .select('*')
          .single();

        if (facturaError) throw facturaError;

        try {
          if (detalleRaw.length > 0) {
            const detallePayload = detalleRaw.map((item: any) => {
              const producto = item?.producto || {};
              const cantidad = this.toNumber(item?.cantidad ?? item?.df_canMerc);
              const precio = this.toNumber(item?.precio ?? item?.df_preMerc);
              const total = this.toNumber(item?.total ?? item?.df_valMerc) || cantidad * precio;

              return {
                df_codfact: this.toStringMax(codigo, 12) || '',
                df_fecfact: this.normalizeDate(facturaRaw?.fa_fecFact),
                df_codmerc: this.toStringMax(producto?.in_codmerc ?? item?.df_codMerc, 15) || '',
                df_tipomerc: this.tipoMercanciaDetalle(item),
                df_codgrupo: this.toStringMax(item?.df_codGrupo, 10),
                df_desmerc: this.toStringMax(producto?.in_desmerc ?? item?.df_desMerc, 30),
                df_canmerc: cantidad,
                df_premerc: precio,
                df_valmerc: total,
                df_unidad: this.toStringMax(producto?.in_unidad ?? item?.df_unidad, 8),
                df_cosmerc: this.toNumberOrNull(item?.costo ?? item?.df_cosMerc ?? producto?.in_cosmerc),
                df_codclie: this.toNumberOrNull(facturaRaw?.fa_codClie),
                df_imp: this.toStringMax(item?.df_imp, 1),
                df_status: this.toStringMax(item?.df_status, 3) || 'A',
                enviado: this.toNumberOrNull(item?.enviado),
                reimpresa: this.toNumberOrNull(item?.reimpresa),
                df_nomclie: this.toStringMax(facturaRaw?.fa_nomClie, 10),
                df_codepr: this.toStringMax(tenantCodEmpre, 6),
                tenant_rnc: this.toStringOrNull(this.currentTenant().rncEmpre),
                df_codsucu: this.toStringMax(facturaRaw?.fa_codSucu ?? tenantSucursal, 10),
                df_pendiente: this.toStringMax(item?.df_pendiente, 1),
                df_canpend: this.toNumberOrNull(item?.df_canpend),
              };
            });

            // Insertar el detalle por lotes. Una sola insercion con muchos
            // items evaluaba la RLS de detfactura fila por fila dentro de la
            // misma sentencia y terminaba en "statement timeout".
            const loteDetalle = 15;
            for (let i = 0; i < detallePayload.length; i += loteDetalle) {
              const { error: detalleError } = await this.db
                .from('detfactura')
                .insert(detallePayload.slice(i, i + loteDetalle));
              if (detalleError) throw detalleError;
            }

            const idsucursal = this.toNumber(
              facturaRaw?.fa_codSucu ?? tenantSucursal,
            );
            await this.descontarInventarioFactura(detalleRaw, idsucursal);
          }
        } catch (error) {
          // Deshacer: primero el detalle ya insertado (lotes anteriores) y luego la factura.
          try {
            let rollbackDetalle = this.db.from('detfactura').delete().eq('df_codfact', codigo);
            rollbackDetalle = this.applyTenantFilterDetalle(rollbackDetalle);
            await rollbackDetalle;
          } catch (rollbackError) {
            console.error('No se pudo deshacer el detalle de la factura', rollbackError);
          }
          let rollback = this.db.from('factura').delete().eq('fa_codfact', codigo);
          rollback = this.applyTenantFilter(rollback);
          await rollback;
          throw error;
        }

        return {
          status: 'success',
          code: 200,
          message: 'Facturación creada correctamente.',
          data: {
            factura: this.mapFacturaDbToUi(insertedFactura),
            detalle: detalleRaw,
          },
        };
      } catch (error) {
        throw error;
      }
    })());
  }

  /**
   * @param alcance Solo para Auditoria de caja: sucursal (y su empresa) elegida
   * por el usuario. Sin valor se usa la sucursal activa.
   */
  obtenerFacturasNoImpresas(
    pageIndex = 1,
    pageSize = 20,
    nombreCliente = '',
    alcance?: { sucursal: number; empresa?: string | null } | null,
  ): Observable<any> {
    const safePage = Math.max(1, Number(pageIndex) || 1);
    const safePageSize = Math.min(Math.max(10, Number(pageSize) || 20), 50);
    const fromRow = (safePage - 1) * safePageSize;
    const toRow = fromRow + safePageSize - 1;
    const nombre = String(nombreCliente || '').trim();

    if (!this.useSupabase) {
      const endpoint = '/facturas-no-impresas';
      const params = new HttpParams();
      return this.http.get(endpoint, params).pipe(
        map((resp: any) => ({
          ...resp,
          data: Array.isArray(resp?.data)
            ? resp.data.filter((row: any) => {
                const impresa = String(row?.fa_impresa ?? row?.faImpresa ?? '')
                  .trim()
                  .toUpperCase();
                return impresa === 'N' || !this.esFacturaImpresaYPagada(row);
              })
            : resp?.data,
        })),
      );
    }

    return from((async () => {
      // La pantalla de CobroFact solo necesita estos campos para construir
      // la tabla y determinar su estado. El encabezado completo y el detalle
      // se consultan cuando el usuario selecciona una factura.
      let query = this.db
        .from('factura')
        .select(this.columnasFacturaCajaResumen)
        .order('fa_fecfact', { ascending: false })
        .order('fa_codfact', { ascending: false })
        .range(fromRow, toRow);
      query = this.applyPendienteCajaFilter(query);
      query = this.applySinCierreCajaFilter(query);
      if (!alcance || !(Number(alcance.sucursal) > 0)) {
        query = this.applyTenantFilter(query);
      } else {
        const empresaAlcance = String(alcance.empresa || '').trim();
        query = empresaAlcance ? query.eq('fa_codempr', empresaAlcance) : this.applyTenantCompanyFilter(query);
        query = query.eq('fa_codsucu', Number(alcance.sucursal));
      }
      if (nombre) {
        query = query.ilike('fa_nomclie', `%${nombre}%`);
      }
      const { data, error } = await query;
      if (error) throw error;
      const mapped = (data || []).map((row: any) => this.mapFacturaDbToUi(row));
      return {
        status: 'success',
        code: 200,
        data: mapped.filter((row: any) => {
          const impresa = String(row?.fa_impresa ?? row?.faImpresa ?? '')
            .trim()
            .toUpperCase();
          return impresa === 'N' || !this.esFacturaImpresaYPagada(row);
        }),
        pagination: {
          total: fromRow + mapped.length,
          page: safePage,
          pageSize: safePageSize,
          hasMore: (data || []).length === safePageSize,
        },
      };
    })());
  }

  buscarCreditosPendientesCliente(codigoCliente: string): Observable<any> {
    const codigo = String(codigoCliente || '').trim();
    if (!codigo) {
      return from(Promise.resolve({ status: 'success', code: 200, data: [] }));
    }

    return from((async () => {
      let query = this.db
        .from('factura')
        .select('fa_codfact,fa_fecfact,fa_expfact,fa_valfact,fa_codclie,fa_tipopago,fa_fpago')
        .eq('fa_codclie', codigo)
        .eq('fa_tipopago', 2)
        .eq('fa_fpago', 'N')
        .order('fa_fecfact', { ascending: true });
      query = this.applyTenantFilter(query);

      const { data, error } = await query;
      if (error) throw error;
      return {
        status: 'success',
        code: 200,
        data: (data || []).map((row: any) => this.mapFacturaDbToUi(row)),
      };
    })());
  }

  buscarMercanciaPorFactura(fa_codFact: string): Observable<any> {
    if (!this.useSupabase) {
      const safe = encodeURIComponent(fa_codFact);
      return this.http.GetRequest<any>(`/facturacion/${safe}/buscar-mercancia`);
    }

    const codigo = String(fa_codFact || '').trim();
    return from((async () => {
      if (!(await this.facturaExisteEnTenant(codigo))) {
        return { status: 'success', code: 200, data: [] };
      }

      let detalleQuery = this.db
        .from('detfactura')
        .select(this.columnasDetalleFactura)
        .eq('df_codfact', codigo)
        .order('id', { ascending: true });
      detalleQuery = this.applyTenantFilterDetalle(detalleQuery);
      const { data, error } = await detalleQuery;
      if (error) throw error;
      return {
        status: 'success',
        code: 200,
        data: (data || []).map((row: any) => this.mapDetalleDbToUi(row)),
      };
    })());
  }

  marcarFacturaComoImpresa(
    payload: any,
    scope?: { empresa?: string | null; sucursal?: number | string | null },
  ) {
    const payloadActualizado = String(payload?.fa_fpago ?? '').trim().toUpperCase() === 'S'
      ? { ...payload, fa_tipopago: 1 }
      : payload;

    if (!this.useSupabase) {
      const cod = payloadActualizado.fa_codFact;
      return this.http.PatchRequest(`/factura-impresa/${cod}`, payloadActualizado);
    }

    const cod = String(payloadActualizado?.fa_codFact || '').trim();
    const empresa = String(scope?.empresa || '').trim();
    const sucursal = this.toNumberOrNull(scope?.sucursal);
    return from((async () => {
      // Primera impresion (factura o conduce): queda pendiente de entrega.
      // En una reimpresion no se toca, para no reiniciar lo ya despachado.
      let previaQuery = this.db
        .from('factura')
        .select('fa_impresa,fa_codempr,fa_codsucu')
        .eq('fa_codfact', cod)
        .limit(1);
      if (empresa) previaQuery = previaQuery.eq('fa_codempr', empresa);
      if (sucursal) previaQuery = previaQuery.eq('fa_codsucu', sucursal);
      if (!empresa && !sucursal) previaQuery = this.applyTenantFilter(previaQuery);
      const { data: previa } = await previaQuery.maybeSingle();
      const primeraImpresion =
        !!previa && !['S', '1', 'TRUE', 'SI', 'Y'].includes(String(previa?.fa_impresa ?? '').trim().toUpperCase());

      const patch: any = {
        fa_impresa: 'S',
      };
      if (primeraImpresion) patch.fa_pendiente = 'S';
      if (payloadActualizado?.fa_reimpresa !== undefined) patch.fa_reimpresa = this.toDbFlag(payloadActualizado.fa_reimpresa);
      if (payloadActualizado?.fa_fpago !== undefined) patch.fa_fpago = this.toStringOrNull(payloadActualizado.fa_fpago);
      if (payloadActualizado?.fa_tipopago !== undefined) patch.fa_tipopago = this.toNumberOrNull(payloadActualizado.fa_tipopago);
      if (payloadActualizado?.fa_envio !== undefined) patch.fa_envio = this.toNumberOrNull(payloadActualizado.fa_envio);
      if (payloadActualizado?.fa_codfpago !== undefined) patch.fa_codfpago = this.toNumberOrNull(payloadActualizado.fa_codfpago);
      if (payloadActualizado?.fa_origenpago !== undefined) patch.fa_origenpago = this.toStringOrNull(payloadActualizado.fa_origenpago);
      if (payloadActualizado?.fa_confirpago !== undefined) patch.fa_confirpago = this.toStringOrNull(payloadActualizado.fa_confirpago);
      if (payloadActualizado?.fa_notapago !== undefined) patch.fa_notapago = this.toStringOrNull(payloadActualizado.fa_notapago);
      if (payloadActualizado?.fa_status !== undefined) patch.fa_status = this.toStringMax(payloadActualizado.fa_status, 3);
      if (payloadActualizado?.estado_envio_dgii !== undefined) patch.estado_envio_dgii = this.toStringOrNull(payloadActualizado.estado_envio_dgii);

      let updateQuery = this.db
        .from('factura')
        .update(patch)
        .eq('fa_codfact', cod)
        .select('*');
      if (empresa) updateQuery = updateQuery.eq('fa_codempr', empresa);
      if (sucursal) updateQuery = updateQuery.eq('fa_codsucu', sucursal);
      if (!empresa && !sucursal) updateQuery = this.applyTenantFilter(updateQuery);
      const { data, error } = await updateQuery.maybeSingle();
      if (error) throw error;

      if (primeraImpresion && data) {
        await this.marcarDetallePendienteImpresion(
          cod,
          String(data?.fa_codempr || previa?.fa_codempr || '').trim(),
        );
      }
      return { status: 'success', code: 200, data: this.mapFacturaDbToUi(data) };
    })());
  }

  /**
   * Al imprimir por primera vez: cada linea de detfactura queda pendiente de
   * entrega por toda la cantidad facturada (df_pendiente = 'S',
   * df_canpend = df_canmerc).
   */
  private async marcarDetallePendienteImpresion(codFact: string, empresa: string): Promise<void> {
    let detalleQuery = this.db
      .from('detfactura')
      .select('id,df_canmerc')
      .eq('df_codfact', codFact);
    if (empresa) detalleQuery = detalleQuery.eq('df_codepr', empresa);
    const { data: lineas, error } = await detalleQuery;
    if (error) throw error;

    const filas = (lineas || []).filter((l: any) => l?.id !== null && l?.id !== undefined);
    for (let i = 0; i < filas.length; i += 10) {
      const lote = filas.slice(i, i + 10);
      const resultados = await Promise.all(
        lote.map((l: any) =>
          this.db
            .from('detfactura')
            .update({ df_pendiente: 'S', df_canpend: this.toNumber(l?.df_canmerc) })
            .eq('id', l.id),
        ),
      );
      const fallo = resultados.find((r: any) => r?.error);
      if (fallo?.error) throw fallo.error;
    }
  }

  actualizarPagoEntregaCaja(payload: any) {
    if (!this.useSupabase) {
      const cod = payload.fa_codFact;
      return this.http.PatchRequest(`/factura-impresa/${cod}`, payload);
    }

    const cod = String(payload?.fa_codFact || '').trim();
    return from((async () => {
      const patch: any = {};
      if (payload?.fa_fpago !== undefined) patch.fa_fpago = this.toStringOrNull(payload.fa_fpago);
      if (payload?.fa_envio !== undefined) patch.fa_envio = this.toNumberOrNull(payload.fa_envio);
      if (payload?.fa_codfpago !== undefined) patch.fa_codfpago = this.toNumberOrNull(payload.fa_codfpago);
      if (payload?.fa_origenpago !== undefined) patch.fa_origenpago = this.toStringOrNull(payload.fa_origenpago);
      if (payload?.fa_confirpago !== undefined) patch.fa_confirpago = this.toStringOrNull(payload.fa_confirpago);
      if (payload?.fa_notapago !== undefined) patch.fa_notapago = this.toStringOrNull(payload.fa_notapago);

      if (Object.keys(patch).length === 0) {
        return { status: 'success', code: 200, data: null };
      }

      let updateQuery = this.db
        .from('factura')
        .update(patch)
        .eq('fa_codfact', cod)
        .select('*');
      updateQuery = this.applyTenantFilter(updateQuery);
      const { data, error } = await updateQuery.maybeSingle();
      if (error) throw error;
      return { status: 'success', code: 200, data: this.mapFacturaDbToUi(data) };
    })());
  }

  eliminarEncfFacturaRechazada(
    codFactura: string,
    scope?: { empresa?: string | null; sucursal?: number | string | null },
  ): Observable<any> {
    const codigo = String(codFactura || '').trim();
    const empresa = String(scope?.empresa || '').trim();
    const sucursal = this.toNumberOrNull(scope?.sucursal);
    if (!codigo) {
      return throwError(() => new Error('Numero de factura requerido.'));
    }

    return from((async () => {
      let consulta = this.db
        .from('factura')
        .select('fa_codfact,fa_ncffact,fa_codempr,fa_codsucu,estado_dgii,estado_envio_dgii')
        .eq('fa_codfact', codigo);
      if (empresa) consulta = consulta.eq('fa_codempr', empresa);
      if (sucursal) consulta = consulta.eq('fa_codsucu', sucursal);
      if (!empresa && !sucursal) consulta = this.applyTenantFilter(consulta);
      const { data: factura, error: consultaError } = await consulta.maybeSingle();
      if (consultaError) throw consultaError;
      if (!factura) throw new Error(`No se encontro la factura ${codigo} en la empresa activa.`);

      const estado = String(
        factura?.estado_dgii || factura?.estado_envio_dgii || '',
      ).trim().toLowerCase();
      if (!estado.includes('rechaz')) {
        throw new Error('Solo se puede eliminar el e-NCF de una factura rechazada por DGII.');
      }

      let actualizacion = this.db
        .from('factura')
        .update({ fa_ncffact: null })
        .eq('fa_codfact', codigo)
        .select('*');
      if (empresa) actualizacion = actualizacion.eq('fa_codempr', empresa);
      if (sucursal) actualizacion = actualizacion.eq('fa_codsucu', sucursal);
      if (!empresa && !sucursal) actualizacion = this.applyTenantFilter(actualizacion);
      const { data, error } = await actualizacion.maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(`No se pudo actualizar la factura ${codigo}.`);

      return {
        status: 'success',
        code: 200,
        data: this.mapFacturaDbToUi(data),
      };
    })());
  }

  editarFacturacion(payload: any) {
    if (!this.useSupabase) {
      const cod = payload.factura.fa_codFact;
      return this.http.PutRequest(`/facturacion/${cod}`, payload);
    }

    const cod = String(payload?.factura?.fa_codFact || '').trim();
    return from((async () => {
      const facturaRaw = { ...(payload?.factura || {}) };
      const facturaCambios = payload?.facturaCambios && typeof payload.facturaCambios === 'object'
        ? { ...payload.facturaCambios }
        : null;
      const actualizarDetalle = payload?.actualizarDetalle !== false;
      const detalleRaw = Array.isArray(payload?.detalle) ? payload.detalle : [];
      if (actualizarDetalle) {
        // Solo las lineas nuevas: las que ya estaban en la factura se respetan.
        await this.validarProductosEnInventarioSucursal(
          this.toNumber(facturaRaw?.fa_codSucu ?? this.currentTenant().sucursal),
          detalleRaw
            .filter((item: any) => !(item?.__detalleExistente === true || !!item?.df_codFact))
            .map((item: any) => this.codigoProductoDetalle(item)),
        );
      }
      let facturaActualQuery = this.db
        .from('factura')
        .select('*')
        .eq('fa_codfact', cod);
      facturaActualQuery = this.applyTenantFilter(facturaActualQuery);
      const { data: facturaActual, error: facturaActualError } =
        await facturaActualQuery.maybeSingle();
      if (facturaActualError) throw facturaActualError;
      if (!facturaActual) throw new Error(`No se encontrÃ³ la factura ${cod}.`);
      if (Number(facturaActual.fa_cierre ?? 0) > 0) {
        throw new Error(
          `La factura ${cod} pertenece al cierre ${facturaActual.fa_cierre} y no se puede editar.`,
        );
      }
      const permitirEditarStatusC =
        payload?.permitirEditarStatusC === true &&
        String(facturaActual.fa_status || '').trim().toUpperCase() === 'C';
      if (!permitirEditarStatusC && (
        String(facturaActual.fa_impresa || '').trim().toUpperCase() !== 'N' ||
        String(facturaActual.fa_fpago || '').trim().toUpperCase() !== 'N'
      )) {
        throw new Error('Solo se pueden editar facturas no impresas y no pagadas.');
      }

      const facturaDbPayload = facturaCambios
        ? this.mapFacturaUiPatchToDb(facturaCambios)
        : this.mapFacturaUiToDb(facturaRaw);
      delete facturaDbPayload.fa_codfact;

      if (permitirEditarStatusC) {
        facturaDbPayload.fa_impalmaf = 'N';
        facturaDbPayload.fa_impalmap = 'N';
        facturaDbPayload.fa_despacho = 'N';
      }

      const reimpresa = this.toDbFlag(
        facturaDbPayload.fa_reimpresa ??
          facturaRaw?.fa_reimpresa ??
          facturaActual?.fa_reimpresa,
      ) === 'S';
      if (actualizarDetalle && reimpresa) {
        const marcasAlmacen = this.marcasAlmacenPorDetalle(detalleRaw);
        if (!Object.prototype.hasOwnProperty.call(facturaDbPayload, 'fa_impalmaf')) {
          facturaDbPayload.fa_impalmaf = marcasAlmacen.fa_impalmaf;
        }
        if (!Object.prototype.hasOwnProperty.call(facturaDbPayload, 'fa_impalmap')) {
          facturaDbPayload.fa_impalmap = marcasAlmacen.fa_impalmap;
        }
      }

      // El encabezado (monto nuevo) se guarda AL FINAL, despues de reemplazar
      // el detalle: si el detalle falla, la factura queda como estaba.
      const actualizarEncabezado = async (): Promise<any> => {
        if (Object.keys(facturaDbPayload).length === 0) return facturaActual;
        let updateQuery = this.db
          .from('factura')
          .update(facturaDbPayload)
          .eq('fa_codfact', cod)
          .select('*');
        updateQuery = this.applyTenantFilter(updateQuery);
        const { data: updatedData, error } = await updateQuery.maybeSingle();
        if (error) throw error;
        if (!updatedData) {
          throw new Error(`No tiene permiso para editar la factura ${cod} desde Control de Facturas.`);
        }
        return updatedData;
      };

      if (!actualizarDetalle) {
        const data = await actualizarEncabezado();
        return { status: 'success', code: 200, data: this.mapFacturaDbToUi(data) };
      }

      const { data: detalleAnterior, error: detalleAnteriorError } = await this.db
        .from('detfactura')
        .select('df_codmerc,df_canmerc')
        .eq('df_codfact', cod);
      if (detalleAnteriorError) throw detalleAnteriorError;

      const idsucursal = this.toNumber(facturaRaw?.fa_codSucu ?? facturaActual.fa_codsucu);
      const cantidades = new Map<string, number>();
      for (const item of detalleAnterior || []) {
        const codigo = String(item?.df_codmerc || '').trim();
        cantidades.set(codigo, (cantidades.get(codigo) || 0) - this.toNumber(item?.df_canmerc));
      }
      for (const item of detalleRaw) {
        const producto = item?.producto || {};
        const codigo = String(producto?.in_codmerc ?? item?.df_codMerc ?? '').trim();
        cantidades.set(codigo, (cantidades.get(codigo) || 0) + this.toNumber(item?.cantidad ?? item?.df_canMerc));
      }
      const tenant = this.currentTenant();
      const detallePayload = detalleRaw.map((item: any) => {
          const producto = item?.producto || {};
          const cantidad = this.toNumber(item?.cantidad ?? item?.df_canMerc);
          const precio = this.toNumber(item?.precio ?? item?.df_preMerc);
          const esDetalleExistente = item?.__detalleExistente === true || !!item?.df_codFact;
          return {
            df_codfact: cod,
            df_fecfact: this.normalizeDate(facturaRaw?.fa_fecFact),
            df_codmerc: this.toStringMax(producto?.in_codmerc ?? item?.df_codMerc, 15) || '',
            df_tipomerc: this.tipoMercanciaDetalle(item),
            df_desmerc: this.toStringMax(producto?.in_desmerc ?? item?.df_desMerc, 30),
            df_canmerc: cantidad,
            df_premerc: precio,
            df_valmerc: this.toNumber(item?.total ?? item?.df_valMerc) || cantidad * precio,
            df_cosmerc: this.toNumberOrNull(item?.costo ?? item?.df_cosMerc ?? producto?.in_cosmerc),
            df_codclie: this.toNumberOrNull(facturaRaw?.fa_codClie),
            df_status: this.toStringMax(item?.df_status, 3) || 'A',
            df_imp: esDetalleExistente ? 'I' : ' ',
            df_codepr: this.toStringMax(tenant.codEmpre, 6),
            tenant_rnc: this.toStringOrNull(tenant.rncEmpre),
            df_codsucu: this.toStringMax(idsucursal, 10),
          };
        });

      // 1) Reemplazar el detalle en una sola transaccion (RPC).
      const rpc = await this.db.rpc('reemplazar_detalle_factura', {
        p_codfact: cod,
        p_detalle: detallePayload,
      });
      if (rpc.error) {
        if (String(rpc.error?.code || '') !== 'PGRST202') throw rpc.error;

        // Sin la migracion 20261116150000: borrar e insertar desde aqui,
        // verificando que el borrado de verdad quito las lineas anteriores.
        const { error: detalleDeleteError } = await this.db
          .from('detfactura')
          .delete()
          .eq('df_codfact', cod);
        if (detalleDeleteError) throw detalleDeleteError;
        const { count: restantes, error: restantesError } = await this.db
          .from('detfactura')
          .select('id', { count: 'exact', head: true })
          .eq('df_codfact', cod);
        if (restantesError) throw restantesError;
        if (Number(restantes || 0) > 0) {
          throw new Error(
            `No se pudieron quitar los productos anteriores de la factura ${cod} (permiso de borrado). ` +
            'Ejecute la migracion 20261116150000_reemplazar_detalle_factura.sql. La factura no se modifico.',
          );
        }
        // Por lotes, igual que al crear la factura, para evitar statement timeout.
        for (let i = 0; i < detallePayload.length; i += 15) {
          const { error: detalleInsertError } = await this.db
            .from('detfactura')
            .insert(detallePayload.slice(i, i + 15));
          if (detalleInsertError) throw detalleInsertError;
        }
      }

      // 2) Ajustar inventario por la diferencia de cantidades.
      for (const [codigoProducto, diferencia] of cantidades) {
        if (!codigoProducto || !diferencia) continue;
        const { data: inventario, error: inventarioError } = await this.db
          .from('inventario')
          .select('id,inv_existencia')
          .eq('inv_codsucu', idsucursal)
          .eq('inv_codprod', codigoProducto)
          .limit(1)
          .maybeSingle();
        if (inventarioError) throw inventarioError;
        if (!inventario) continue;
        const { error: inventarioUpdateError } = await this.db
          .from('inventario')
          .update({
            inv_existencia: this.toNumber(inventario.inv_existencia) - diferencia,
            inv_fechamov: new Date().toISOString(),
          })
          .eq('id', Number(inventario.id));
        if (inventarioUpdateError) throw inventarioUpdateError;
      }


      // 3) Por ultimo el encabezado (monto, ITBIS, etc.).
      const data = await actualizarEncabezado();
      return { status: 'success', code: 200, data: this.mapFacturaDbToUi(data) };
    })());
  }

  actualizarSalidaFactura(codFact: string, payload: { fa_salida: string; idsalida: number | string }) {
    if (!this.useSupabase) {
      return this.http.PatchRequest(`/facturacion/actualizar-salida/${codFact}`, payload);
    }

    return from((async () => {
      let updateQuery = this.db
        .from('factura')
        .update({
          fa_salida: this.toStringOrNull(payload?.fa_salida) || 'S',
          idsalida: this.toStringOrNull(payload?.idsalida),
        })
        .eq('fa_codfact', String(codFact || '').trim())
        .select('*');
      updateQuery = this.applyTenantFilter(updateQuery);
      const { data, error } = await updateQuery.maybeSingle();
      if (error) throw error;
      return { status: 'success', code: 200, data: this.mapFacturaDbToUi(data) };
    })());
  }

  actualizarPagoYEntrega(facturas: any[]): Observable<any> {
    if (!this.useSupabase) {
      return this.http.PatchRequest('/facturacion/actualizar-pago-entrega', { facturas });
    }

    return from((async () => {
      const updates = Array.isArray(facturas) ? facturas : [];
      for (const item of updates) {
        const cod = String(item?.fa_codFact || '').trim();
        if (!cod) continue;

        const patch: any = {};
        if (item?.fa_fpago !== undefined) patch.fa_fpago = this.toStringOrNull(item.fa_fpago);
        if (item?.fa_entrega !== undefined) patch.fa_entrega = this.toStringOrNull(item.fa_entrega);

        if (Object.keys(patch).length === 0) continue;

        let updateQuery = this.db
          .from('factura')
          .update(patch)
          .eq('fa_codfact', cod)
          .select('fa_codfact');
        updateQuery = this.applyTenantFilter(updateQuery);
        const { data, error } = await updateQuery.maybeSingle();
        if (error) throw error;
        if (!data) {
          throw new Error(`Factura ${cod} no pertenece al tenant activo.`);
        }
      }

      return { status: 'success', code: 200, message: 'Facturas actualizadas' };
    })());
  }

  buscarTodasFacturacion(): Observable<any> {
    if (!this.useSupabase) {
      const url = `/facturacion`;
      return this.http.GetRequest<any>(url);
    }

    return from((async () => {
      let query = this.db
        .from('factura')
        .select('*')
        .order('fa_fecfact', { ascending: false })
        .order('fa_codfact', { ascending: false })
        .limit(10000);
      query = this.applyTenantFilter(query);

      const { data, error } = await query;
      if (error) throw error;

      return {
        status: 'success',
        code: 200,
        data: (data || []).map((row: any) => this.mapFacturaDbToUi(row)),
      };
    })());
  }

  buscarFacturasParaCierre(limit: number = 0, filtrarSucursal: boolean = true): Observable<any> {
    if (!this.useSupabase) {
      const url = `/facturacion?limit=${limit}`;
      return this.http.GetRequest<any>(url);
    }

    const safeLimit = Math.max(0, Number(limit) || 0);
    return from((async () => {
      const rows = await this.buscarFacturasPaginadas(safeLimit, filtrarSucursal);
      return {
        status: 'success',
        code: 200,
        data: rows.map((row: any) => this.mapFacturaDbToUi(row)),
      };
    })());
  }

  /**
   * @param empresa Empresa de la sucursal del cierre. Se usa en Auditoria de
   * caja cuando el cierre es de una sucursal de otra empresa; sin valor se
   * filtra por la empresa del usuario conectado.
   */
  buscarFacturasPorCierre(idCierre: number | string, sucursalId?: number | string | null, empresa?: string | null): Observable<any> {
    const cierre = this.toNumberOrNull(idCierre);
    const sucursal = this.toNumberOrNull(sucursalId);
    if (!cierre || cierre <= 0) {
      return throwError(() => new Error('El número de cierre no es válido.'));
    }

    if (!this.useSupabase) {
      return this.http.GetRequest<any>('/facturacion?limit=10000').pipe(
        map((response: any) => ({
          ...response,
          data: (response?.data || []).filter((factura: any) =>
            Number(factura?.fa_cierre) === cierre
            && (!sucursal || Number(factura?.fa_codSucu ?? factura?.fa_codsucu) === sucursal),
          ),
        })),
      );
    }

    return from((async () => {
      const rows: any[] = [];
      const batchSize = 500;
      let ultimoCodigo = '';

      for (;;) {
        let query = this.db
          .from('factura')
          .select(this.columnasFacturaCajaResumen)
          .eq('fa_cierre', cierre)
          .order('fa_codfact', { ascending: true })
          .limit(batchSize);
        const empresaCierre = String(empresa || '').trim();
        query = empresaCierre ? query.eq('fa_codempr', empresaCierre) : this.applyTenantCompanyFilter(query);
        if (sucursal && sucursal > 0) {
          query = query.eq('fa_codsucu', sucursal);
        } else {
          query = this.applyTenantFilter(query);
        }
        if (ultimoCodigo) {
          query = query.gt('fa_codfact', ultimoCodigo);
        }

        const { data, error } = await query;
        if (error) throw error;
        const pageRows = data || [];
        rows.push(...pageRows);
        if (pageRows.length < batchSize) break;

        const siguienteCodigo = String(pageRows[pageRows.length - 1]?.fa_codfact || '').trim();
        if (!siguienteCodigo || siguienteCodigo === ultimoCodigo) break;
        ultimoCodigo = siguienteCodigo;
      }

      return {
        status: 'success',
        code: 200,
        data: rows.map((row: any) => this.mapFacturaDbToUi(row)),
      };
    })());
  }

  buscarFacturasPendientesCierre(page: number = 1, pageSize: number = 50, filtrarSucursal: boolean = true, sucursalId?: number | string | null): Observable<any> {
    const safePage = Math.max(1, Math.trunc(Number(page) || 1));
    const safePageSize = Math.min(200, Math.max(1, Math.trunc(Number(pageSize) || 50)));
    if (!this.useSupabase) {
      const url = `/facturacion?limit=${safePageSize}&page=${safePage}`;
      return this.http.GetRequest<any>(url).pipe(
        map((response: any) => ({
          ...response,
          data: (response?.data || []).filter((factura: any) => {
            const cierre = String(factura?.fa_cierre || factura?.fa_cierre || '').trim().toUpperCase();
            return !cierre || cierre === 'N';
          }),
        })),
      );
    }

    const sucursal = this.toNumberOrNull(sucursalId);
    return from((async () => {
      const fromRow = (safePage - 1) * safePageSize;
      let query = this.db
        .from('factura')
        .select('fa_codfact,fa_ncffact,fa_rncfact,fa_tiponcf,fa_fecfact,fa_valfact,fa_itbifact,fa_subfact,fa_desfact,fa_codclie,fa_nomclie,fa_codvend,fa_nomvend,fa_fpago,fa_codfpago,fa_tipopago,fa_status,fa_codsucu,fa_codempr,fa_cierre,fa_entrega,fa_impresa,fa_facturada')
        .or('fa_status.is.null,fa_status.neq.N')
        .order('fa_codfact', { ascending: true })
        .range(fromRow, fromRow + safePageSize - 1);
      query = this.applySinCierreCajaFilter(query);

      query = sucursal && sucursal > 0
        ? this.applyTenantCompanyFilter(query).eq('fa_codsucu', sucursal)
        : filtrarSucursal
          ? this.applyTenantFilter(query)
          : this.applyTenantCompanyFilter(query);

      const { data, error } = await query;
      if (error) throw error;
      const rows = data || [];

      return {
        status: 'success',
        code: 200,
        data: rows.map((row: any) => this.mapFacturaDbToUi(row)),
        total: fromRow + rows.length,
        hasMore: rows.length === safePageSize,
        page: safePage,
        pageSize: safePageSize,
      };
    })());
  }

  buscarResumenFacturasPendientesCierre(filtrarSucursal: boolean = true, sucursalId?: number | string | null): Observable<any> {
    if (!this.useSupabase) {
      return this.http.GetRequest<any>('/facturacion?limit=5000');
    }

    const sucursal = this.toNumberOrNull(sucursalId);
    return from((async () => {
      if (!sucursal || sucursal <= 0) {
        return { status: 'success', code: 200, data: [] };
      }

      // RPC que valida el permiso una sola vez (la lectura directa evalua la
      // RLS por cada factura y da statement timeout con usuarios de caja).
      const { codEmpre } = this.currentTenant();
      const rpc = await this.db.rpc('listar_facturas_pendientes_cierre', {
        p_sucursal_id: sucursal,
        p_empresa: codEmpre || null,
      });
      if (!rpc.error) {
        const rpcRows = Array.isArray(rpc.data) ? rpc.data : [];
        return { status: 'success', code: 200, data: rpcRows.map((row: any) => this.mapFacturaDbToUi(row)) };
      }
      const rpcCode = String((rpc.error as any)?.code || '');
      if (rpcCode !== 'PGRST202' && rpcCode !== '42883') {
        throw rpc.error;
      }
      console.warn('RPC listar_facturas_pendientes_cierre no disponible. Ejecute supabase/migrations/20261022220000_cuadrecaja_sin_timeout.sql.');

      const rows: any[] = [];
      const batchSize = 100;
      let ultimoCodigo = '';
      for (;;) {
        let query = this.db
          .from('factura')
          .select('fa_codfact,fa_ncffact,fa_rncfact,fa_tiponcf,fa_fecfact,fa_valfact,fa_itbifact,fa_subfact,fa_desfact,fa_codclie,fa_nomclie,fa_codvend,fa_nomvend,fa_fpago,fa_codfpago,fa_tipopago,fa_status,fa_codsucu,fa_codempr,fa_cierre,fa_entrega,fa_impresa,fa_facturada')
          .eq('fa_codsucu', sucursal)
          .or('fa_status.is.null,fa_status.neq.N')
          .order('fa_codfact', { ascending: true })
          .limit(batchSize);
        query = this.applyTenantCompanyFilter(query);
        query = this.applySinCierreCajaFilter(query);
        if (ultimoCodigo) {
          query = query.gt('fa_codfact', ultimoCodigo);
        }
        const { data, error } = await query;
        if (error) throw error;
        const pageRows = data || [];
        rows.push(...pageRows);
        if (pageRows.length < batchSize) break;

        const siguienteCodigo = String(pageRows[pageRows.length - 1]?.fa_codfact || '').trim();
        if (!siguienteCodigo || siguienteCodigo === ultimoCodigo) break;
        ultimoCodigo = siguienteCodigo;
      }
      return { status: 'success', code: 200, data: rows.map(row => this.mapFacturaDbToUi(row)) };
    })());
  }

  buscarResumenTotalesFacturasPendientesCierre(filtrarSucursal: boolean = true, sucursalId?: number | string | null): Observable<any> {
    if (!this.useSupabase) {
      return this.buscarResumenFacturasPendientesCierre(filtrarSucursal, sucursalId).pipe(
        map((resp: any) => this.calcularResumenCierreDesdeFilas(resp?.data || [])),
      );
    }

    const sucursal = this.toNumberOrNull(sucursalId);
    return from((async () => {
      try {
        const { data, error } = await this.db.rpc(
          'resumen_facturas_pendientes_cierre',
          {
            p_filtrar_sucursal: filtrarSucursal,
            p_sucursal_id: sucursal,
          },
        );
        if (!error) {
          const row = Array.isArray(data) ? data[0] : data;
          return {
            status: 'success',
            code: 200,
            data: this.normalizarResumenCierre(row || {}),
          };
        }
        throw error;
      } catch (error) {
        console.warn('RPC resumen_facturas_pendientes_cierre no disponible. Aplique la migración de cuadre de caja.', error);
        throw error;
      }
    })());
  }

  private normalizarResumenCierre(row: any): any {
    return {
      cantidad: this.toNumber(row?.cantidad),
      inicioFactura: row?.inicio_factura ?? row?.inicioFactura ?? '',
      finFactura: row?.fin_factura ?? row?.finFactura ?? '',
      efectivo: this.toNumber(row?.efectivo),
      tarjeta: this.toNumber(row?.tarjeta),
      credito: this.toNumber(row?.credito),
      deposito: this.toNumber(row?.deposito),
      cheque: this.toNumber(row?.cheque),
      pendiente: this.toNumber(row?.pendiente),
      valoresCobrados: this.toNumber(row?.valores_cobrados ?? row?.valoresCobrados),
      valoresNoCobrados: this.toNumber(row?.valores_no_cobrados ?? row?.valoresNoCobrados),
      total: this.toNumber(row?.total),
    };
  }

  private calcularResumenCierreDesdeFilas(rows: any[]): any {
    const resumen = this.normalizarResumenCierre({});
    const ordenadas = [...rows].sort((a, b) => String(a?.fa_codFact || '').localeCompare(String(b?.fa_codFact || '')));
    resumen.cantidad = ordenadas.length;
    resumen.inicioFactura = ordenadas[0]?.fa_codFact || '';
    resumen.finFactura = ordenadas[ordenadas.length - 1]?.fa_codFact || '';

    rows.forEach((f: any) => {
      const monto = this.toNumber(f?.fa_valFact);
      const fpago = String(f?.fa_fpago || '').trim().toUpperCase();
      const pagada = ['S', 'P', 'PAGADA', 'COBRADA'].includes(fpago);
      const codPago = Number(f?.fa_codfpago);
      const credito = Number(f?.fa_tipopago ?? 1) === 2;

      if (pagada) resumen.valoresCobrados += monto;
      else resumen.valoresNoCobrados += monto;

      if (codPago === 3) {
        if (pagada) resumen.tarjeta += monto;
        else resumen.pendiente += monto;
        return;
      }

      if (credito && !pagada) {
        resumen.credito += monto;
        return;
      }

      if (!pagada) {
        resumen.pendiente += monto;
        return;
      }

      resumen.efectivo += monto;
    });

    resumen.total = resumen.valoresCobrados + resumen.valoresNoCobrados;
    return { status: 'success', code: 200, data: resumen };
  }

  private async buscarFacturasPaginadas(limit: number, filtrarSucursal: boolean): Promise<any[]> {
    const pageSize = 1000;
    const rows: any[] = [];
    let offset = 0;

    while (true) {
      const remaining = limit > 0 ? limit - rows.length : pageSize;
      if (limit > 0 && remaining <= 0) break;

      const currentPageSize = limit > 0 ? Math.min(pageSize, remaining) : pageSize;
      let query = this.db
        .from('factura')
        .select('*')
        .order('fa_fecfact', { ascending: false })
        .order('fa_codfact', { ascending: false })
        .range(offset, offset + currentPageSize - 1);

      query = filtrarSucursal ? this.applyTenantFilter(query) : this.applyTenantCompanyFilter(query);

      const { data, error } = await query;
      if (error) throw error;

      const page = data || [];
      rows.push(...page);

      if (page.length < currentPageSize) break;
      offset += currentPageSize;
    }

    return rows;
  }

  eliminarFacturacion(fa_codFact: string): Observable<any> {
    if (!this.useSupabase) {
      return this.http.DeleteRequest(`/eliminar-facturacion/${fa_codFact}`, '');
    }

    const codigo = String(fa_codFact || '').trim();
    return from((async () => {
      if (!(await this.facturaExisteEnTenant(codigo))) {
        throw new Error(`Factura ${codigo} no pertenece al tenant activo.`);
      }

      let detDelete = this.db
        .from('detfactura')
        .delete()
        .eq('df_codfact', codigo);
      detDelete = this.applyTenantFilterDetalle(detDelete);
      const { error: detError } = await detDelete;
      if (detError) throw detError;

      let facturaDelete = this.db
        .from('factura')
        .delete()
        .eq('fa_codfact', codigo);
      facturaDelete = this.applyTenantFilter(facturaDelete);
      const { error } = await facturaDelete;
      if (error) throw error;

      return { status: 'success', code: 200 };
    })());
  }

  anularFacturacion(factura: any): Observable<any> {
    const codigo = String(
      typeof factura === 'string'
        ? factura
        : factura?.fa_codFact ?? factura?.fa_codfact ?? ''
    ).trim();

    if (!this.useSupabase) {
      return this.http.PatchRequest(`/facturacion/anular/${codigo}`, factura || {});
    }

    return from((async () => {
      let facturaQuery = this.db
        .from('factura')
        .select('*')
        .eq('fa_codfact', codigo)
        .limit(1);
      facturaQuery = this.applyTenantFilter(facturaQuery);

      const { data: facturaActual, error: facturaError } = await facturaQuery.maybeSingle();
      if (facturaError) throw facturaError;
      if (!facturaActual) {
        throw new Error(`Factura ${codigo} no pertenece al tenant activo.`);
      }

      const statusActual = String(facturaActual.fa_status || '').trim().toUpperCase();
      if (statusActual !== 'C') {
        throw new Error('Solo se puede anular una factura con status C.');
      }

      const notaAnterior = String(facturaActual.fa_notafact || '').trim();
      const notaAnulacion = [
        'FACTURA ANULADA',
        `Fecha anulacion: ${new Date().toISOString()}`,
        `Cliente original: ${facturaActual.fa_nomclie || ''}`,
        `Codigo cliente original: ${facturaActual.fa_codclie || ''}`,
        `RNC original: ${facturaActual.fa_rncfact || ''}`,
        `Telefono original: ${facturaActual.fa_telclie || ''}`,
        `Direccion original: ${facturaActual.fa_dirclie || ''}`,
        `Contacto original: ${facturaActual.fa_contacto || ''}`,
        `Sector original: ${facturaActual.fa_sector || ''}`,
        `Valor original: ${this.toNumber(facturaActual.fa_valfact).toFixed(2)}`,
        `ITBIS original: ${this.toNumber(facturaActual.fa_itbifact).toFixed(2)}`,
        `Subtotal original: ${this.toNumber(facturaActual.fa_subfact).toFixed(2)}`,
        `Descuento original: ${this.toNumber(facturaActual.fa_desfact).toFixed(2)}`,
        `Costo original: ${this.toNumber(facturaActual.fa_cosfact).toFixed(2)}`,
        `Abono original: ${this.toNumber(facturaActual.fa_abofact).toFixed(2)}`,
        notaAnterior ? `Nota anterior: ${notaAnterior}` : '',
      ].filter(Boolean).join(' | ');

      let facturaUpdate = this.db
        .from('factura')
        .update({
          fa_status: 'N',
          fa_notafact: notaAnulacion,
          fa_codclie: null,
          fa_nomclie: 'XXXXXXX',
          fa_rncfact: null,
          fa_telclie: null,
          fa_dirclie: null,
          fa_contacto: null,
          fa_codzona: null,
          fa_deszona: null,
          fa_codsect: null,
          fa_sector: null,
          fa_correo: null,
          fa_valfact: 0,
          fa_itbifact: 0,
          fa_subfact: 0,
          fa_desfact: 0,
          fa_cosfact: 0,
          fa_abofact: 0,
        })
        .eq('fa_codfact', codigo)
        .select('*')
        .limit(1);
      facturaUpdate = this.applyTenantFilter(facturaUpdate);

      const { data, error } = await facturaUpdate.maybeSingle();
      if (error) throw error;

      let detDelete = this.db
        .from('detfactura')
        .delete()
        .eq('df_codfact', codigo);
      detDelete = this.applyTenantFilterDetalle(detDelete);
      const { error: detError } = await detDelete;
      if (detError) throw detError;

      return {
        status: 'success',
        code: 200,
        data: data ? this.mapFacturaDbToUi(data) : null,
      };
    })());
  }

  buscarFacturacionPorNombre(
    currentPage: number,
    pageSize: number,
    fa_nomClie: string
  ): Observable<any> {
    if (!this.useSupabase) {
      return this.http.GetRequest<any>(`/facturacion/${fa_nomClie}`);
    }

    return this.buscarFacturacion(currentPage, pageSize, undefined, fa_nomClie);
  }

  buscarFacturaDetalle(df_codFact: string, scope?: { empresa?: string | null; sucursal?: number | string | null }): Observable<any> {
    if (!this.useSupabase) {
      return this.http.GetRequest<any>(`/detalle-factura/${df_codFact}`);
    }

    const codigo = String(df_codFact || '').trim();
    const empresa = String(scope?.empresa || '').trim();
    const sucursal = this.toNumberOrNull(scope?.sucursal);
    return from((async () => {
      if (!empresa && !sucursal && !(await this.facturaExisteEnTenant(codigo))) {
        return { status: 'success', code: 200, data: [] };
      }

      let detalleQuery = this.db
        .from('detfactura')
        .select(this.columnasDetalleFactura)
        .eq('df_codfact', codigo)
        .order('id', { ascending: true });
      if (empresa) detalleQuery = detalleQuery.eq('df_codepr', empresa);
      if (sucursal) detalleQuery = detalleQuery.eq('df_codsucu', String(sucursal));
      if (!empresa && !sucursal) detalleQuery = this.applyTenantFilterDetalle(detalleQuery);
      const { data, error } = await detalleQuery;
      if (error) throw error;
      return {
        status: 'success',
        code: 200,
        data: (data || []).map((row: any) => this.mapDetalleDbToUi(row)),
      };
    })());
  }

  buscarFacturaDetallePendiente(df_codFact: string): Observable<any> {
    if (!this.useSupabase) {
      return this.http.GetRequest<any>(`/facturacion-detpendiente/${df_codFact}`);
    }

    const codigo = String(df_codFact || '').trim();
    return from((async () => {
      if (!(await this.facturaExisteEnTenant(codigo))) {
        return { status: 'success', code: 200, data: [] };
      }

      let detalleQuery = this.db
        .from('detfactura')
        .select(this.columnasDetalleFactura)
        .eq('df_codfact', codigo)
        .or('df_pendiente.eq.P,df_canpend.gt.0')
        .order('id', { ascending: true });
      detalleQuery = this.applyTenantFilterDetalle(detalleQuery);
      const { data, error } = await detalleQuery;
      if (error) throw error;

      return {
        status: 'success',
        code: 200,
        data: (data || []).map((row: any) => this.mapDetalleDbToUi(row)),
      };
    })());
  }

  actutalizarPendienteNuevo(payload: any) {
    if (!this.useSupabase) {
      return this.http.PutRequest(`/factura/pendiente`, payload);
    }

    return from((async () => {
      const codFact = String(payload?.fa_codFact || payload?.factura?.fa_codFact || '').trim();
      if (!codFact) {
        throw new Error('No se recibió código de factura.');
      }
      if (!(await this.facturaExisteEnTenant(codFact))) {
        throw new Error(`Factura ${codFact} no pertenece al tenant activo.`);
      }

      const seleccion = Array.isArray(payload?.detalle) ? payload.detalle : [];
      const mapCantidadPorId = new Map<number, number>();
      seleccion.forEach((d: any) => {
        const id = Number(d?.id);
        if (!Number.isFinite(id)) return;
        mapCantidadPorId.set(id, this.toNumber(d?.cantidad ?? d?.df_canpend));
      });

      if (seleccion.some((d: any) => !Number.isFinite(Number(d?.id)))) {
        throw new Error('No se pudo identificar la línea seleccionada de la factura. Vuelva a buscarla e intente nuevamente.');
      }

      let detalleQuery = this.db
        .from('detfactura')
        .select('id,df_codmerc,df_canmerc')
        .eq('df_codfact', codFact);
      detalleQuery = this.applyTenantFilterDetalle(detalleQuery);
      const { data: detalles, error: detalleError } = await detalleQuery;
      if (detalleError) throw detalleError;

      for (const det of detalles || []) {
        const maxCantidad = this.toNumber(det?.df_canmerc);
        const requested = mapCantidadPorId.get(Number(det.id));
        const canpend = requested === undefined
          ? 0
          : Math.max(0, Math.min(this.toNumber(requested), maxCantidad || this.toNumber(requested)));

        const patch = {
          df_pendiente: canpend > 0 ? 'P' : 'N',
          df_canpend: canpend,
        };

        let updateDet = this.db
          .from('detfactura')
          .update(patch)
          .eq('id', Number(det.id))
          .eq('df_codfact', codFact);
        updateDet = this.applyTenantFilterDetalle(updateDet);
        const { error: updateDetError } = await updateDet;
        if (updateDetError) throw updateDetError;
      }

      await this.recalcularPendienteFactura(codFact);
      return { status: 'success', code: 200, message: 'Pendiente actualizado' };
    })());
  }

  actutalizarPendienteModficado(
    fa_codFact: string,
    accion: 'poner' | 'quitar'
  ) {
    if (!this.useSupabase) {
      return this.http.PatchRequest(`/actualiza-pendiente/${fa_codFact}`, {
        accion,
      });
    }

    return from((async () => {
      const codFact = String(fa_codFact || '').trim();
      if (!codFact) {
        throw new Error('No se recibió código de factura.');
      }
      if (!(await this.facturaExisteEnTenant(codFact))) {
        throw new Error(`Factura ${codFact} no pertenece al tenant activo.`);
      }

      let detalleQuery = this.db
        .from('detfactura')
        .select('id,df_canmerc')
        .eq('df_codfact', codFact);
      detalleQuery = this.applyTenantFilterDetalle(detalleQuery);
      const { data: detalles, error: detalleError } = await detalleQuery;
      if (detalleError) throw detalleError;

      for (const det of detalles || []) {
        const maxCantidad = this.toNumber(det?.df_canmerc);
        const canpend = accion === 'poner' ? maxCantidad : 0;
        const patch = {
          df_pendiente: canpend > 0 ? 'P' : 'N',
          df_canpend: canpend,
        };

        let updateDet = this.db
          .from('detfactura')
          .update(patch)
          .eq('id', Number(det.id))
          .eq('df_codfact', codFact);
        updateDet = this.applyTenantFilterDetalle(updateDet);
        const { error: updateDetError } = await updateDet;
        if (updateDetError) throw updateDetError;
      }

      await this.recalcularPendienteFactura(codFact);
      return { status: 'success', code: 200, message: 'Pendiente actualizado' };
    })());
  }

  acturalizaDetPendiente(payload: any) {
    if (!this.useSupabase) {
      const cod = payload.factura.df_codFact;
      return this.http.PutRequest(`/actualiza-detpendiente/${cod}`, payload);
    }

    return from((async () => {
      const codFact = String(payload?.factura?.df_codFact || payload?.df_codFact || '').trim();
      const codMerc = String(payload?.factura?.df_codMerc || payload?.df_codMerc || '').trim();
      if (!codFact || !codMerc) {
        throw new Error('Debe indicar factura y producto para actualizar pendiente.');
      }
      if (!(await this.facturaExisteEnTenant(codFact))) {
        throw new Error(`Factura ${codFact} no pertenece al tenant activo.`);
      }

      let detalleGet = this.db
        .from('detfactura')
        .select('id,df_canmerc')
        .eq('df_codfact', codFact)
        .eq('df_codmerc', codMerc)
        .limit(1);
      detalleGet = this.applyTenantFilterDetalle(detalleGet);
      const { data: detalle, error: detalleError } = await detalleGet.maybeSingle();
      if (detalleError) throw detalleError;
      if (!detalle) {
        throw new Error('No se encontró el detalle de factura para actualizar.');
      }

      const maxCantidad = this.toNumber(detalle?.df_canmerc);
      const cantidadSolicitada = this.toNumber(
        payload?.factura?.df_canpend ??
        payload?.df_canpend ??
        payload?.cantidad
      );
      const canpend = Math.max(0, Math.min(cantidadSolicitada, maxCantidad || cantidadSolicitada));
      const patch = {
        df_pendiente: canpend > 0 ? 'P' : 'N',
        df_canpend: canpend,
      };

      let updateDet = this.db
        .from('detfactura')
        .update(patch)
        .eq('id', Number(detalle.id))
        .eq('df_codfact', codFact);
      updateDet = this.applyTenantFilterDetalle(updateDet);
      const { error: updateError } = await updateDet;
      if (updateError) throw updateError;

      await this.recalcularPendienteFactura(codFact);
      return { status: 'success', code: 200, message: 'Detalle pendiente actualizado' };
    })());
  }

  buscarFacturacion(
    pageIndex: number,
    pageSize: number,
    codigo?: string,
    nomcliente?: string,
    fecha?: string,
    filtrarSucursal = true,
    soloGrid = false,
  ): Observable<any> {
    if (!this.useSupabase) {
      let url = `/facturacion-numero?page=${pageIndex}&limit=${pageSize}`;

      if (codigo) {
        url += `&codigo=${codigo}`;
      }
      if (nomcliente) {
        url += `&nomcliente=${nomcliente}`;
      }
      if (fecha) {
        url += `&fecha=${fecha}`;
      }
      return this.http.GetRequest<any>(url);
    }

    const safePage = Math.max(1, Number(pageIndex) || 1);
    const safeLimit = Math.max(10, Number(pageSize) || 20);
    const offset = (safePage - 1) * safeLimit;

    const codigoTxt = String(codigo || '').trim();
    const nombreTxt = String(nomcliente || '').trim();
    const fechaTxt = String(fecha || '').trim();

    return from((async () => {
      if (
        !codigoTxt &&
        !fechaTxt &&
        nombreTxt &&
        nombreTxt.length < this.minimoLetrasBusquedaNombreFactura
      ) {
        return {
          status: 'success',
          code: 200,
          data: [],
          pagination: {
            total: 0,
            page: safePage,
            pageSize: safeLimit,
            totalPages: 1,
          },
        };
      }

      const ejecutarConsulta = async (nombrePattern?: string) => {
        const columnas = soloGrid ? this.columnasFacturaGrid : this.columnasFacturaLista;
        if (nombreTxt && !codigoTxt && !fechaTxt) {
          const nombreHasta = this.nextTextPrefix(nombreTxt);
          let nombreQuery = this.db
            .from('factura')
            .select(columnas)
            .gte('fa_nomclie', nombreTxt)
            .order('fa_nomclie', { ascending: true })
            .order('fa_codfact', { ascending: false })
            .range(offset, offset + safeLimit - 1);

          if (nombreHasta) {
            nombreQuery = nombreQuery.lt('fa_nomclie', nombreHasta);
          }

          nombreQuery = filtrarSucursal
            ? this.applyTenantFilter(nombreQuery)
            : this.applyTenantCompanyFilter(nombreQuery);

          return nombreQuery;
        }

        let query = this.db
          .from('factura')
          .select(columnas, { count: 'planned' })
          .order('fa_fecfact', { ascending: false })
          .order('fa_codfact', { ascending: false })
          .range(offset, offset + safeLimit - 1);

        query = filtrarSucursal ? this.applyTenantFilter(query) : this.applyTenantCompanyFilter(query);

        if (codigoTxt) {
          const nextPrefix = this.nextNumericPrefix(codigoTxt);
          if (nextPrefix) {
            query = query.gte('fa_codfact', codigoTxt).lt('fa_codfact', nextPrefix);
          } else {
            query = query.ilike('fa_codfact', `%${codigoTxt}%`);
          }
        }

        if (nombreTxt) {
          const nombreHasta = this.nextTextPrefix(nombreTxt);
          query = query.gte('fa_nomclie', nombreTxt);
          if (nombreHasta) {
            query = query.lt('fa_nomclie', nombreHasta);
          }
        }

        if (fechaTxt) {
          const parsedDate = this.normalizeDate(fechaTxt);
          if (parsedDate) {
            query = query.eq('fa_fecfact', parsedDate);
          } else {
            query = query.ilike('fa_codfact', `%${fechaTxt}%`);
          }
        }

        return query;
      };

      let { data, error, count } = await ejecutarConsulta();
      if (error) throw error;

      const total = Number(count ?? data?.length ?? 0);
      return {
        status: 'success',
        code: 200,
        data: (data || []).map((row: any) => this.mapFacturaDbToUi(row)),
        pagination: {
          total,
          page: safePage,
          pageSize: safeLimit,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        },
      };
    })());
  }

  buscarFacturacionPendiente(
    pageIndex: number,
    pageSize: number
  ): Observable<any> {
    if (!this.useSupabase) {
      const url = `/facturacion/pendientes?page=${pageIndex}&limit=${pageSize}`;
      return this.http.GetRequest<any>(url);
    }

    const safePage = Math.max(1, Number(pageIndex) || 1);
    const safeLimit = Math.max(10, Number(pageSize) || 20);
    const offset = (safePage - 1) * safeLimit;

    return from((async () => {
      let query = this.db
        .from('factura')
        .select('*', { count: 'planned' })
        .or('fa_pendiente.eq.P,fa_pendiente.eq.S')
        .order('fa_fecfact', { ascending: false })
        .range(offset, offset + safeLimit - 1);

      query = this.applyTenantFilter(query);

      const { data, error, count } = await query;
      if (error) throw error;

      const total = Number(count || 0);
      return {
        status: 'success',
        code: 200,
        data: (data || []).map((row: any) => this.mapFacturaDbToUi(row)),
        pagination: {
          total,
          page: safePage,
          pageSize: safeLimit,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        },
      };
    })());
  }

  buscarFacturasPendientesDgii(params: {
    empresa?: string | null;
    sucursal?: string | number | null;
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    numeroFactura?: string | null;
  } = {}): Observable<any> {
    const empresa = String(params.empresa || '').trim();
    const sucursal = this.toNumberOrNull(params.sucursal);
    const fechaDesde = this.normalizeDate(params.fechaDesde);
    const fechaHasta = this.normalizeDate(params.fechaHasta);
    const numeroFactura = String(params.numeroFactura || '').trim();

    if (!this.useSupabase) {
      const query = new URLSearchParams();
      if (empresa) query.set('empresa', empresa);
      if (sucursal) query.set('sucursal', String(sucursal));
      if (fechaDesde) query.set('fechaDesde', fechaDesde);
      if (fechaHasta) query.set('fechaHasta', fechaHasta);
      if (numeroFactura) query.set('numeroFactura', numeroFactura);
      const qs = query.toString();
      return this.http.GetRequest<any>(`/facturacion/pendientes-dgii${qs ? `?${qs}` : ''}`);
    }

    return from((async () => {
      const columnas = 'fa_codfact,fa_ncffact,fa_rncfact,fa_tiponcf,fa_fecfact,fa_valfact,fa_itbifact,fa_subfact,fa_nomclie,fa_codempr,fa_codsucu,fa_codfpago,fa_fpago,fa_status,fa_pendiente,fa_entrega,fa_envio,estado_dgii,estado_envio_dgii,qr_link';
      const aplicarScope = (consulta: any, fechaDia?: string): any => {
        let scoped = consulta;
        if (empresa) scoped = scoped.eq('fa_codempr', empresa);
        if (sucursal) scoped = scoped.eq('fa_codsucu', sucursal);
        if (!empresa && !sucursal) scoped = this.applyTenantFilter(scoped);
        if (numeroFactura) scoped = scoped.eq('fa_codfact', numeroFactura);
        if (fechaDia) scoped = scoped.eq('fa_fecfact', fechaDia);
        else {
          if (fechaDesde) scoped = scoped.gte('fa_fecfact', fechaDesde);
          if (fechaHasta) scoped = scoped.lte('fa_fecfact', fechaHasta);
        }
        return scoped;
      };
      const crearConsulta = (fechaDia?: string, filtro?: 'sinNcf' | 'rechazada'): any => {
        let consulta = aplicarScope(
          this.db
          .from('factura')
          .select(columnas)
          .not('fa_status', 'in', '("U","N")')
          .order('fa_fecfact', { ascending: false })
          .order('fa_codfact', { ascending: false })
          .limit(1000),
          fechaDia,
        );
        if (filtro === 'sinNcf') {
          consulta = consulta.or('fa_ncffact.is.null,fa_ncffact.eq.');
        }
        if (filtro === 'rechazada') {
          // Rechazadas, con error de envio o no enviadas (fallo de conexion).
          consulta = consulta.or('estado_dgii.ilike.%rechaz%,estado_envio_dgii.ilike.%rechaz%,estado_envio_dgii.ilike.%error%,estado_dgii.ilike.%no enviado%');
        }
        return consulta;
      };
      const mergeRows = (target: Map<string, any>, source: any[]) => {
        for (const row of source || []) {
          const key = String(row?.fa_codfact || '').trim();
          if (key) target.set(key, row);
        }
      };
      const cargarPorFiltros = async (fechaDia?: string): Promise<any[]> => {
        const merged = new Map<string, any>();
        const { data: sinNcf, error: errorSinNcf } = await crearConsulta(fechaDia, 'sinNcf');
        if (errorSinNcf) throw errorSinNcf;
        mergeRows(merged, sinNcf || []);

        const { data: rechazadas, error: errorRechazadas } = await crearConsulta(fechaDia, 'rechazada');
        if (errorRechazadas) throw errorRechazadas;
        mergeRows(merged, rechazadas || []);

        return Array.from(merged.values());
      };

      let rows: any[] = [];
      const inicio = fechaDesde ? new Date(`${fechaDesde}T00:00:00Z`) : null;
      const fin = fechaHasta ? new Date(`${fechaHasta}T00:00:00Z`) : null;
      const dias = inicio && fin
        ? Math.floor((fin.getTime() - inicio.getTime()) / 86400000) + 1
        : 0;

      if (inicio && fin && dias > 1 && dias <= 62) {
        for (let indice = 0; indice < dias; indice += 1) {
          const dia = new Date(inicio.getTime() + indice * 86400000)
            .toISOString()
            .slice(0, 10);
          rows.push(...await cargarPorFiltros(dia));
        }
        rows.sort((a: any, b: any) =>
          String(b?.fa_fecfact || '').localeCompare(String(a?.fa_fecfact || '')) ||
          String(b?.fa_codfact || '').localeCompare(String(a?.fa_codfact || '')),
        );
      } else {
        rows = await cargarPorFiltros();
      }

      return {
        status: 'success',
        code: 200,
        data: rows.map((row: any) => this.mapFacturaDbToUi(row)),
      };
    })());
  }

  buscarReporte607Dgii(params: {
    page?: number;
    pageSize?: number;
    search?: string;
    fecha?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    tipoComprobante?: string;
    estadoDgii?: string;
    empresa?: string;
    sucursal?: string | number;
    exportacion?: boolean;
    numeroFactura?: string;
    encf?: string;
  } = {}): Observable<any> {
    const safePage = Math.max(1, Number(params.page) || 1);
    const safeLimit = Math.max(10, Number(params.pageSize) || 20);
    const fecha = this.normalizeDate(params.fecha);
    const fechaDesde = this.normalizeDate(params.fechaDesde);
    const fechaHasta = this.normalizeDate(params.fechaHasta);
    const tipoComprobante = String(params.tipoComprobante || '').trim();
    const estadoDgii = String(params.estadoDgii || '').trim();
    const empresa = String(params.empresa || '').trim();
    const sucursal = this.toNumberOrNull(params.sucursal);
    const exportacion = params.exportacion === true;
    const numeroFactura = String(params.numeroFactura || '').trim();
    const encf = String(params.encf || '').trim().toUpperCase();

    if (!this.useSupabase) {
      const query = new URLSearchParams({
        page: String(safePage),
        limit: String(safeLimit),
      });
      if (fecha) query.set('fecha', fecha);
      if (fechaDesde) query.set('fechaDesde', fechaDesde);
      if (fechaHasta) query.set('fechaHasta', fechaHasta);
      if (tipoComprobante) query.set('tipoComprobante', tipoComprobante);
      if (estadoDgii) query.set('estadoDgii', estadoDgii);
      if (numeroFactura) query.set('numeroFactura', numeroFactura);
      if (encf) query.set('encf', encf);
      if (empresa) query.set('empresa', empresa);
      if (sucursal) query.set('sucursal', String(sucursal));
      return this.http.GetRequest<any>(`/facturacion/reporte-607?${query.toString()}`);
    }

    // La consulta directa era la implementacion estable del 607. Se conserva
    // aqui porque distintas instalaciones tienen firmas diferentes de la RPC
    // listar_reporte_607 y eso provocaba que facturas aceptadas desaparecieran.
    const offsetDirecto = (safePage - 1) * safeLimit;
    return from((async () => {
      // Esta RPC valida la empresa del usuario en servidor y permite consultar
      // cualquiera de sus sucursales sin ampliar el acceso general a factura.
      const rpc = await this.db.rpc('listar_reporte_607', {
        p_page: safePage,
        p_page_size: safeLimit,
        p_search: numeroFactura || encf || null,
        p_fecha: fecha || null,
        p_fecha_desde: fechaDesde || null,
        p_fecha_hasta: fechaHasta || null,
        p_tipo_comprobante: tipoComprobante ? Number(tipoComprobante) : null,
        p_estado_dgii: estadoDgii || null,
        p_empresa: empresa || null,
        p_sucursal: sucursal || null,
      });
      if (!rpc.error) {
        const rpcRows = Array.isArray(rpc.data) ? rpc.data : [];
        let rows = rpcRows.map((row: any) => this.mapFacturaDbToUi(row));

        // Algunas versiones instaladas de listar_reporte_607 no retornan
        // fa_fecncf. Se completa desde factura para que la tabla siempre use
        // la fecha fiscal real y nunca fa_fecfact como sustituto.
        const codigosSinFecha = Array.from(new Set(
          rows
            .filter((row: any) => !(row?.fa_fecNcf ?? row?.fa_fecncf))
            .map((row: any) => String(row?.fa_codFact ?? row?.fa_codfact ?? '').trim())
            .filter(Boolean),
        ));
        if (codigosSinFecha.length) {
          let fechasQuery = this.db
            .from('factura')
            .select('fa_codfact,fa_fecncf,fa_codempr,fa_codsucu')
            .in('fa_codfact', codigosSinFecha);
          if (empresa) {
            fechasQuery = fechasQuery.eq('fa_codempr', empresa);
          } else {
            fechasQuery = this.applyTenantCompanyFilter(fechasQuery);
          }
          if (sucursal) fechasQuery = fechasQuery.eq('fa_codsucu', sucursal);

          const { data: fechasData, error: fechasError } = await fechasQuery;
          if (fechasError) {
            console.warn('[ServicioFacturacion] No se pudo completar fa_fecncf del Rep. 607', fechasError);
          } else {
            const fechasPorFactura = new Map<string, any>();
            for (const facturaFecha of fechasData || []) {
              const codigo = String(facturaFecha?.fa_codfact || '').trim();
              if (codigo && facturaFecha?.fa_fecncf) {
                fechasPorFactura.set(codigo, facturaFecha.fa_fecncf);
              }
            }
            rows = rows.map((row: any) => {
              const codigo = String(row?.fa_codFact ?? row?.fa_codfact ?? '').trim();
              const fechaNcf = row?.fa_fecNcf ?? row?.fa_fecncf ?? fechasPorFactura.get(codigo) ?? null;
              return { ...row, fa_fecncf: fechaNcf, fa_fecNcf: fechaNcf };
            });
          }
        }
        const total = Number(rpcRows[0]?.total_count ?? rows.length ?? 0);
        return {
          status: 'success',
          code: 200,
          data: rows,
          pagination: {
            total,
            page: safePage,
            pageSize: safeLimit,
            totalPages: Math.max(1, Math.ceil(total / safeLimit)),
          },
        };
      }
      console.warn('[ServicioFacturacion] RPC 607 no disponible; usando consulta compatible', rpc.error);

      const columnas607 = exportacion
        ? 'fa_codfact,fa_ncffact,fa_rncfact,fa_fecncf,fa_fecfact,fa_valfact,fa_itbifact,fa_subfact,fa_codfpago,estado_dgii,estado_envio_dgii,fec_firma'
        : 'fa_codfact,fa_ncffact,fa_rncfact,fa_tiponcf,fa_fecncf,fa_fecfact,fa_fechora,fa_fehora,fa_valfact,fa_itbifact,fa_subfact,fa_nomclie,fa_codempr,fa_codsucu,fa_codfpago,estado_dgii,estado_envio_dgii,codseguridad,qr_link,fec_firma,dgii_track_id,dgii_codigo,dgii_error_message,dgii_mensajes,dgii_response_json,dgii_response_raw';

      let query = this.db
        .from('factura')
        // No se solicita count: el exacto provoca timeout y el planificado
        // puede anunciar paginas inexistentes (PGRST103/HTTP 416).
        .select(columnas607)
        .not('estado_envio_dgii', 'is', null)
        .neq('estado_envio_dgii', 'PENDIENTE')
        .order('fa_fecncf', { ascending: false })
        .order('fa_ncffact', { ascending: false })
        // Se solicita una fila adicional para detectar paginas que el conteo
        // planificado de PostgreSQL no haya estimado.
        .range(offsetDirecto, offsetDirecto + safeLimit);

      if (empresa) {
        query = query.eq('fa_codempr', empresa);
      } else {
        query = this.applyTenantCompanyFilter(query);
      }
      if (sucursal) query = query.eq('fa_codsucu', sucursal);

      if (tipoComprobante) query = query.eq('fa_tiponcf', Number(tipoComprobante));
      if (estadoDgii) query = query.ilike('estado_dgii', estadoDgii);
      if (numeroFactura) query = query.eq('fa_codfact', numeroFactura);
      if (encf) query = query.eq('fa_ncffact', encf);
      if (fecha) {
        query = query.eq('fa_fecncf', fecha);
      } else {
        if (fechaDesde) query = query.gte('fa_fecncf', fechaDesde);
        if (fechaHasta) query = query.lte('fa_fecncf', fechaHasta);
      }

      const { data, error } = await query;
      if (error) throw error;
      const filasRecibidas = data || [];
      const hayPaginaSiguiente = filasRecibidas.length > safeLimit;
      const filasPagina = filasRecibidas.slice(0, safeLimit);
      const rows = filasPagina.map((row: any) => this.mapFacturaDbToUi(row));
      const totalComprobado = offsetDirecto + filasPagina.length;
      const total = hayPaginaSiguiente
        ? totalComprobado + 1
        : totalComprobado;
      return {
        status: 'success',
        code: 200,
        // fa_codfpago ya forma parte de la proyeccion. Consultar de nuevo las
        // filas donde es NULL solo repite trabajo y castigaba cada lote XLS.
        data: rows,
        pagination: {
          total,
          page: safePage,
          pageSize: safeLimit,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        },
      };
    })());

    /* RPC conservada temporalmente como referencia de compatibilidad.
    const rpcParamsBase = {
      p_search: search || null,
      p_fecha: fecha || null,
      p_fecha_desde: fechaDesde || null,
      p_fecha_hasta: fechaHasta || null,
      p_tipo_comprobante: tipoComprobante ? Number(tipoComprobante) : null,
      p_estado_dgii: estadoDgii || null,
    };
    const rpcParams = (page: number, pageSize: number, incluirSucursal = true) => ({
      p_page: page,
      p_page_size: pageSize,
      ...rpcParamsBase,
      ...(incluirSucursal ? {
        p_empresa: empresa || null,
        p_sucursal: sucursal || null,
      } : {}),
    });

    const esErrorFirmaReporte607 = (error: any): boolean => {
      const message = String(
        error?.message || error?.details || error?.hint || error?.code || '',
      ).toLowerCase();
      return (
        message.includes('p_empresa') ||
        message.includes('p_sucursal') ||
        message.includes('listar_reporte_607') ||
        error?.code === 'PGRST202'
      );
    };

    const filtrarScopeReporte607 = (rows: any[]): any[] => rows.filter((row: any) => {
      const rowEmpresa = String(row.fa_codEmpr ?? row.fa_codempr ?? '').trim().toUpperCase();
      const rowSucursal = this.toNumberOrNull(row.fa_codSucu ?? row.fa_codsucu);
      // La firma anterior de listar_reporte_607 no devolvia fa_codempr ni
      // fa_codsucu. En ese caso la propia funcion ya aplico el scope del
      // usuario y no debemos descartar la fila por campos inexistentes.
      if (empresa && rowEmpresa && rowEmpresa !== empresa.toUpperCase()) return false;
      if (sucursal && rowSucursal !== null && rowSucursal !== sucursal) return false;
      return true;
    });

    const buscarAceptadasOProcesadasOmitidas = async (): Promise<any[]> => {
      // Compatibilidad con versiones anteriores de listar_reporte_607, que
      // excluian facturas cuando estado_dgii tenia valor pero
      // estado_envio_dgii estaba vacio.
      let query = this.db
        .from('factura')
        .select('fa_codfact,fa_ncffact,fa_rncfact,fa_tiponcf,fa_fecfact,fa_fechora,fa_fehora,fa_valfact,fa_itbifact,fa_subfact,fa_nomclie,fa_codempr,fa_codsucu,fa_codfpago,estado_dgii,estado_envio_dgii,codseguridad,qr_link,fec_firma,dgii_track_id,dgii_codigo,dgii_error_message,dgii_mensajes,dgii_response_json,dgii_response_raw')
        .not('fa_ncffact', 'is', null)
        .order('fa_fecfact', { ascending: false })
        .order('fa_codfact', { ascending: false })
        .limit(1000);

      if (empresa) query = query.eq('fa_codempr', empresa);
      if (sucursal) query = query.eq('fa_codsucu', sucursal);
      if (fecha) query = query.eq('fa_fecncf', fecha);
      if (!fecha && fechaDesde) query = query.gte('fa_fecncf', fechaDesde);
      if (!fecha && fechaHasta) query = query.lte('fa_fecncf', fechaHasta);
      if (tipoComprobante) query = query.eq('fa_tiponcf', Number(tipoComprobante));

      const { data: extraData, error: extraError } = await query;
      if (extraError) {
        console.warn('[ServicioFacturacion] No se pudieron completar facturas DGII omitidas', extraError);
        return [];
      }

      const termino = search.toLowerCase();
      const estadoFiltro = estadoDgii.toLowerCase();
      const estadoDesdeRespuesta = (value: any): string => {
        if (!value || typeof value !== 'object') return '';
        const direct = value?.estado_dgii ?? value?.estado ?? value?.rfceEstado ?? value?.status;
        if (typeof direct === 'string' && direct.trim()) return direct.trim();
        for (const nested of Object.values(value)) {
          if (nested && typeof nested === 'object') {
            const found = estadoDesdeRespuesta(nested);
            if (found) return found;
          }
        }
        return '';
      };
      return (extraData || []).filter((row: any) => {
        const estadoRespuesta = estadoDesdeRespuesta(row?.dgii_response_json) ||
          estadoDesdeRespuesta(row?.dgii_response_raw);
        const estado = String(row?.estado_dgii || estadoRespuesta || '').trim();
        const estadoEnvio = String(row?.estado_envio_dgii || '').trim();
        const tieneEvidenciaDgii = !!(
          estado || estadoEnvio || row?.dgii_track_id || row?.codseguridad ||
          row?.qr_link || row?.dgii_response_json || row?.dgii_response_raw
        );
        if (!tieneEvidenciaDgii) return false;
        // Si ya tiene un estado de envio distinto de pendiente, la funcion RPC
        // vigente debio incluirla y no hace falta agregarla por segunda vez.
        if (estadoEnvio && estadoEnvio.toUpperCase() !== 'PENDIENTE') return false;
        if (!row?.estado_dgii && estadoRespuesta) row.estado_dgii = estadoRespuesta;
        if (estadoFiltro && !estado.toLowerCase().includes(estadoFiltro) && !estadoEnvio.toLowerCase().includes(estadoFiltro)) {
          return false;
        }
        if (!termino) return true;
        return [
          row?.fa_codfact, row?.fa_ncffact, row?.fa_nomclie, row?.fa_rncfact,
          row?.codseguridad, row?.estado_dgii, row?.estado_envio_dgii,
          row?.dgii_codigo, row?.dgii_track_id, row?.dgii_error_message,
        ].some((value) => String(value || '').toLowerCase().includes(termino));
      });
    };

    return from((async () => {
      let data: any[] | null = null;
      const { data: rpcData, error } = await this.db.rpc(
        'listar_reporte_607',
        rpcParams(safePage, safeLimit, true),
      );
      data = rpcData || [];

      if (error) {
        if (!esErrorFirmaReporte607(error)) throw error;

        const necesitaFiltroCliente = !!empresa || !!sucursal;
        if (!necesitaFiltroCliente) {
          const fallback = await this.db.rpc(
            'listar_reporte_607',
            rpcParams(safePage, safeLimit, false),
          );
          if (fallback.error) throw fallback.error;
          data = fallback.data || [];
        } else {
          const pageSizeFallback = 1000;
          const rowsFiltro: any[] = [];

          for (let fallbackPage = 1; ; fallbackPage += 1) {
            const fallback = await this.db.rpc(
              'listar_reporte_607',
              rpcParams(fallbackPage, pageSizeFallback, false),
            );
            if (fallback.error) throw fallback.error;

            const pageRows = (fallback.data || []).map((row: any) => this.mapFacturaDbToUi(row));
            rowsFiltro.push(...pageRows);

            const totalFallback = Number(fallback.data?.[0]?.total_count || pageRows.length || 0);
            const totalPagesFallback = Math.max(1, Math.ceil(totalFallback / pageSizeFallback));
            if (pageRows.length < pageSizeFallback || fallbackPage >= totalPagesFallback) break;
          }

          let filtered = filtrarScopeReporte607(rowsFiltro);
          const omitidas = (await buscarAceptadasOProcesadasOmitidas())
            .map((row: any) => this.mapFacturaDbToUi(row));
          const codigosExistentes = new Set(
            filtered.map((row: any) => String(row?.fa_codFact || row?.fa_codfact || '').trim()),
          );
          const nuevas = omitidas.filter((row: any) => {
            const codigo = String(row?.fa_codFact || row?.fa_codfact || '').trim();
            return codigo && !codigosExistentes.has(codigo);
          });
          if (nuevas.length) {
            filtered = [...filtered, ...nuevas].sort((a: any, b: any) => {
              const fechaA = String(a?.fa_fecFact || a?.fa_fecfact || '');
              const fechaB = String(b?.fa_fecFact || b?.fa_fecfact || '');
              if (fechaA !== fechaB) return fechaB.localeCompare(fechaA);
              return String(b?.fa_codFact || b?.fa_codfact || '').localeCompare(
                String(a?.fa_codFact || a?.fa_codfact || ''),
              );
            });
          }
          const start = (safePage - 1) * safeLimit;
          const pageRows = filtered.slice(start, start + safeLimit);
          return {
            status: 'success',
            code: 200,
            data: await this.completarFormaPagoReporte607(pageRows),
            pagination: {
              total: filtered.length,
              page: safePage,
              pageSize: safeLimit,
              totalPages: Math.max(1, Math.ceil(filtered.length / safeLimit)),
            },
          };
        }
      }

      let rows = (data || []).map((row: any) => this.mapFacturaDbToUi(row));
      let total = Number(data?.[0]?.total_count || rows.length || 0);

      if (safePage === 1) {
        const omitidas = (await buscarAceptadasOProcesadasOmitidas())
          .map((row: any) => this.mapFacturaDbToUi(row));
        const existentes = new Set(rows.map((row: any) => String(row?.fa_codFact || row?.fa_codfact || '').trim()));
        const nuevas = omitidas.filter((row: any) => {
          const codigo = String(row?.fa_codFact || row?.fa_codfact || '').trim();
          return codigo && !existentes.has(codigo);
        });
        if (nuevas.length) {
          rows = [...rows, ...nuevas].sort((a: any, b: any) => {
            const fechaA = String(a?.fa_fecFact || a?.fa_fecfact || '');
            const fechaB = String(b?.fa_fecFact || b?.fa_fecfact || '');
            if (fechaA !== fechaB) return fechaB.localeCompare(fechaA);
            return String(b?.fa_codFact || b?.fa_codfact || '').localeCompare(String(a?.fa_codFact || a?.fa_codfact || ''));
          });
          total += nuevas.length;
        }
      }

      return {
        status: 'success',
        code: 200,
        data: await this.completarFormaPagoReporte607(rows),
        pagination: {
          total,
          page: safePage,
          pageSize: safeLimit,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        },
      };
    })()); */
  }

  private async completarFormaPagoReporte607(rows: any[]): Promise<any[]> {
    const pendientes = (rows || []).filter((row: any) => {
      const value = row?.fa_codfpago ?? row?.fa_codFpago;
      return value === null || value === undefined || value === '';
    });
    if (!pendientes.length) return rows;

    const codigos = Array.from(new Set(
      pendientes
        .map((row: any) => String(row?.fa_codFact || row?.fa_codfact || '').trim())
        .filter(Boolean),
    ));
    if (!codigos.length) return rows;

    const data: any[] = [];
    const chunkSize = 100;

    try {
      for (let index = 0; index < codigos.length; index += chunkSize) {
        const chunk = codigos.slice(index, index + chunkSize);
        const { data: chunkData, error } = await this.db
          .from('factura')
          .select('fa_codfact, fa_codfpago')
          .in('fa_codfact', chunk);
        if (error) throw error;
        data.push(...(chunkData || []));
      }
    } catch (error) {
      console.warn('[ServicioFacturacion] No se pudo completar fa_codfpago para Rep. 607', error);
      return rows;
    }

    const pagos = new Map(
      data.map((row: any) => [
        String(row?.fa_codfact || '').trim(),
        row?.fa_codfpago ?? null,
      ]),
    );

    return rows.map((row: any) => {
      const codigo = String(row?.fa_codFact || row?.fa_codfact || '').trim();
      if (!codigo || !pagos.has(codigo)) return row;
      return {
        ...row,
        fa_codfpago: pagos.get(codigo),
      };
    });
  }

  actualizarDatosDgii(
    fa_codFact: string,
    payload: any,
    scope?: { empresa?: string | null; sucursal?: number | string | null },
  ): Observable<any> {
    if (!this.useSupabase) {
      return this.http.PatchRequest(
        `/facturacion/actualizar-datos-dgii/${fa_codFact}`,
        payload
      );
    }

    const codigo = String(fa_codFact || '').trim();
    const empresa = String(scope?.empresa || '').trim();
    const sucursal = this.toNumberOrNull(scope?.sucursal);
    return from((async () => {
      const patch: any = {
        estado_dgii: this.toStringOrNull(payload?.estado_dgii) ?? undefined,
        codseguridad: this.toStringOrNull(payload?.codseguridad) ?? undefined,
        qr_link: this.toStringOrNull(payload?.qr_link) ?? undefined,
        fec_firma: this.toStringOrNull(payload?.fec_firma) ?? undefined,
        ecf: this.toStringOrNull(payload?.ecf) ?? undefined,
        rfce: this.toStringOrNull(payload?.rfce) ?? undefined,
        estado_envio_dgii: this.toStringOrNull(payload?.estado_envio_dgii) ?? undefined,
        dgii_request_json: this.toJsonOrNull(payload?.dgii_request_json) ?? undefined,
        dgii_response_json: this.toJsonOrNull(payload?.dgii_response_json) ?? undefined,
        dgii_response_raw: this.toJsonOrNull(payload?.dgii_response_raw) ?? undefined,
        dgii_mensajes: this.toJsonOrNull(payload?.dgii_mensajes) ?? undefined,
        dgii_error_message: this.toStringOrNull(payload?.dgii_error_message) ?? undefined,
        dgii_track_id: this.toStringOrNull(payload?.dgii_track_id) ?? undefined,
        dgii_codigo: this.toStringOrNull(payload?.dgii_codigo) ?? undefined,
        dgii_updated_at: new Date().toISOString(),
        fa_status: payload?.fa_status !== undefined ? this.toStringMax(payload.fa_status, 3) : undefined,
      };

      Object.keys(patch).forEach((k) => {
        if (patch[k] === undefined) delete patch[k];
      });

      let updateQuery = this.db
        .from('factura')
        .update(patch)
        .eq('fa_codfact', codigo)
        .select('*');
      if (empresa) updateQuery = updateQuery.eq('fa_codempr', empresa);
      if (sucursal) updateQuery = updateQuery.eq('fa_codsucu', sucursal);
      if (!empresa && !sucursal) updateQuery = this.applyTenantFilter(updateQuery);
      const { data, error } = await updateQuery.maybeSingle();
      if (error) throw error;

      return {
        status: 'success',
        code: 200,
        data: this.mapFacturaDbToUi(data),
      };
    })());
  }

  /**
   * Pendiente de entrega: marca TODA la factura como entregada. Cada linea
   * queda sin pendiente (df_pendiente = 'N', df_canpend = 0) y la factura
   * con fa_pendiente = 'N' y fa_entrega = 'S'.
   */
  entregarTodoPendiente(cod: string) {
    const codigo = String(cod || '').trim();
    return from((async () => {
      if (!codigo) throw new Error('Debe indicar la factura.');

      let detUpdate = this.db
        .from('detfactura')
        .update({ df_pendiente: 'N', df_canpend: 0 })
        .eq('df_codfact', codigo);
      detUpdate = this.applyTenantFilterDetalle(detUpdate);
      const { error: detError } = await detUpdate;
      if (detError) throw detError;

      let facturaUpdate = this.db
        .from('factura')
        .update({ fa_pendiente: 'N', fa_entrega: 'S' })
        .eq('fa_codfact', codigo)
        .select('*');
      facturaUpdate = this.applyTenantFilter(facturaUpdate);
      const { data, error } = await facturaUpdate.maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error(`No se encontro la factura ${codigo} para marcar entrega.`);
      }
      return { status: 'success', code: 200, data: this.mapFacturaDbToUi(data) };
    })());
  }

  actualizarEntregaFactura(cod: string) {
    if (!this.useSupabase) {
      return this.http.PutRequest(`/factura/entregada/${cod}`, {});
    }

    const codigo = String(cod || '').trim();
    return from((async () => {
      let updateQuery = this.db
        .from('factura')
        .update({ fa_entrega: 'S' })
        .eq('fa_codfact', codigo)
        .select('*');
      updateQuery = this.applyTenantFilter(updateQuery);
      const { data, error } = await updateQuery.maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error(`No se encontro la factura ${codigo} para marcar entrega.`);
      }
      return {
        status: 'success',
        code: 200,
        data: this.mapFacturaDbToUi(data),
      };
    })());
  }

  /**
   * Despacho: marca entregados (df_pendiente = 'N', df_canpend = 0) los items
   * del rol que imprime (H = Hierro/almacen, F = Forjas). Si ya no queda nada
   * pendiente de ningun rol, la factura queda fa_pendiente = 'N'.
   */
  marcarItemsDespachoEntregados(cod: string, tipoDespachador: string) {
    const codigo = String(cod || '').trim();
    const tipo = String(tipoDespachador || '').trim().toUpperCase();
    return from((async () => {
      const { data, error } = await this.db.rpc('despacho_marcar_items_entregados', {
        p_codfact: codigo,
        p_tipo: tipo,
      });
      if (error) throw error;
      return { status: 'success', code: 200, data };
    })());
  }

  registrarImpresionDespacho(
    cod: string,
    tipoDespachador: string,
    scope?: { sucursal?: number | string | null },
  ) {
    const codigo = String(cod || '').trim();
    const tipo = String(tipoDespachador || '').trim().toUpperCase();
    const patch = tipo === 'H'
      ? { fa_impalmap: 'S' }
      : tipo === 'F'
        ? { fa_impalmaf: 'S' }
        : null;

    if (!codigo || !patch) {
      return from(Promise.resolve({
        status: 'ignored',
        code: 200,
        data: null,
      }));
    }

    if (!this.useSupabase) {
      return this.http.PatchRequest(`/facturacion/${codigo}`, patch);
    }

    return from((async () => {
      let updateQuery = this.db
        .from('factura')
        .update(patch)
        .eq('fa_codfact', codigo)
        .select('*');
      const sucursal = Number(scope?.sucursal || 0);
      if (Number.isFinite(sucursal) && sucursal > 0) {
        updateQuery = this.applyTenantCompanyFilter(updateQuery);
        updateQuery = updateQuery.eq('fa_codsucu', sucursal);
      } else {
        updateQuery = this.applyTenantFilter(updateQuery);
      }
      let { data, error } = await updateQuery.maybeSingle();
      if (error) throw error;
      if (!data) {
        const { data: rpcData, error: rpcError } = await this.db.rpc(
          'mobile_marcar_factura_impalma_impresa_v2',
          {
            p_codigo: codigo,
            p_area: tipo === 'H' ? 'hierro' : 'forjas',
          },
        );
        if (rpcError) throw rpcError;
        data = rpcData;
      }
      if (!data) {
        throw new Error(
          `No se encontro la factura ${codigo} para marcar ${
            tipo === 'H' ? 'fa_impalmap' : 'fa_impalmaf'
          }. Revise empresa, sucursal o permisos.`,
        );
      }
      let facturaActualizada = data;
      const hierroImpreso = this.toDbFlag(data?.fa_impalmap) === 'S';
      const forjasImpreso = this.toDbFlag(data?.fa_impalmaf) === 'S';
      if (hierroImpreso && forjasImpreso && this.toDbFlag(data?.fa_despacho) !== 'S') {
        let despachoQuery = this.db
          .from('factura')
          .update({ fa_despacho: 'S' })
          .eq('fa_codfact', codigo)
          .select('*');
        if (Number.isFinite(sucursal) && sucursal > 0) {
          despachoQuery = this.applyTenantCompanyFilter(despachoQuery);
          despachoQuery = despachoQuery.eq('fa_codsucu', sucursal);
        } else {
          despachoQuery = this.applyTenantFilter(despachoQuery);
        }
        const { data: despachoData, error: despachoError } = await despachoQuery.maybeSingle();
        if (despachoError) throw despachoError;
        facturaActualizada = despachoData || facturaActualizada;
      }

      return {
        status: 'success',
        code: 200,
        data: this.mapFacturaDbToUi(facturaActualizada),
      };
    })());
  }

  confirmarCierreFacturas(
    idCierre?: string | number,
    codigosFacturas?: string[],
    scope?: { sucursal?: number | string | null },
  ): Observable<any> {
    if (!this.useSupabase) {
      return this.http.PatchRequest('/facturacion/confirmar-cierre', {
        idcierre: idCierre,
        facturas: codigosFacturas || [],
      });
    }

    return from((async () => {
      const codigos = (codigosFacturas || [])
        .map((codigo) => String(codigo || '').trim())
        .filter(Boolean);

      if (!idCierre || codigos.length === 0) {
        return { status: 'success', code: 200, data: { updated: 0 } };
      }

      const sucursal = this.toNumberOrNull(scope?.sucursal);
      const batchSize = 25;
      let updated = 0;

      for (let offset = 0; offset < codigos.length; offset += batchSize) {
        const lote = codigos.slice(offset, offset + batchSize);
        let query = this.db
          .from('factura')
          .update({ fa_cierre: Number(idCierre) })
          .in('fa_codfact', lote)
          // Mismo criterio de "sin cierre" con el que se cargaron (null o 0).
          .or('fa_cierre.is.null,fa_cierre.eq.0')
          .neq('fa_status', 'N')
          // Cobrada = cualquier estado de pago distinto de pendiente (null, '' o N).
          .not('fa_fpago', 'is', null)
          .neq('fa_fpago', '')
          .neq('fa_fpago', 'N')
          .select('fa_codfact');

        if (sucursal && sucursal > 0) {
          query = query.eq('fa_codsucu', sucursal);
        }

        const { data, error } = await query;
        if (error) throw error;
        updated += (data || []).length;
      }

      return { status: 'success', code: 200, data: { updated } };
    })());
  }

  buscarConsultaVentas(params: {
    empresa?: string | null;
    sucursal?: number | string | null;
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    pageSize?: number;
    incluirTodasLasEmpresas?: boolean;
    soloResumenVendedor?: boolean;
  } = {}): Observable<any> {
    if (!this.useSupabase) {
      return this.buscarFacturacion(1, Number(params.pageSize || 500));
    }

    const safeLimit = Math.max(0, Number(params.pageSize) || 0);
    const empresa = String(params.empresa || '').trim();
    const sucursal = this.toNumberOrNull(params.sucursal);
    const fechaDesde = this.normalizeDate(params.fechaDesde);
    const fechaHasta = this.normalizeDate(params.fechaHasta);

    return from((async () => {
      const rows = await this.buscarConsultaVentasPaginadas({
        limit: safeLimit,
        empresa,
        sucursal,
        fechaDesde,
        fechaHasta,
        incluirTodasLasEmpresas: !!params.incluirTodasLasEmpresas,
        soloResumenVendedor: !!params.soloResumenVendedor,
      });

      return {
        status: 'success',
        code: 200,
        data: rows.map((row: any) => this.mapFacturaDbToUi(row)),
      };
    })());
  }

  buscarVentasPorVendedor(params: {
    empresa?: string | null;
    sucursal?: number | string | null;
    fechaDesde?: string | null;
    fechaHasta?: string | null;
    pageSize?: number;
    incluirTodasLasEmpresas?: boolean;
  } = {}): Observable<any> {
    return this.buscarConsultaVentas({
      ...params,
      soloResumenVendedor: true,
    });
  }

  /**
   * Resumen de ventas para "Mi perfil": totales de la sucursal y del vendedor
   * conectado, calculados en la base de datos en una sola llamada.
   * Evita el timeout de RLS que ocurria al descargar todas las facturas del mes.
   */
  async resumenVentasPerfil(params: {
    fechaDesde: string;
    fechaHasta: string;
    sucursal?: number | null;
    empresa?: string | null;
  }): Promise<{
    metaFacturar: number;
    totalFacturaSucursal: number;
    valorFacturadoSucursal: number;
    costoFacturadoSucursal: number;
    totalFacturaVendedor: number;
    valorFacturadoVendedor: number;
    costoFacturadoVendedor: number;
  }> {
    const { data, error } = await this.db.rpc('resumen_ventas_perfil', {
      p_fecha_desde: params.fechaDesde,
      p_fecha_hasta: params.fechaHasta,
      p_sucursal_id: params.sucursal ?? null,
      p_empresa: params.empresa || null,
    });
    if (error) throw error;

    const row: any = (Array.isArray(data) ? data[0] : data) || {};
    const num = (value: any) => {
      const n = Number(value);
      return Number.isFinite(n) ? n : 0;
    };
    return {
      metaFacturar: num(row.meta_facturar),
      totalFacturaSucursal: num(row.total_factura_sucursal),
      valorFacturadoSucursal: num(row.valor_facturado_sucursal),
      costoFacturadoSucursal: num(row.costo_facturado_sucursal),
      totalFacturaVendedor: num(row.total_factura_vendedor),
      valorFacturadoVendedor: num(row.valor_facturado_vendedor),
      costoFacturadoVendedor: num(row.costo_facturado_vendedor),
    };
  }

  private async buscarConsultaVentasPaginadas(params: {
    limit: number;
    empresa: string;
    sucursal: number | null;
    fechaDesde: string | null;
    fechaHasta: string | null;
    incluirTodasLasEmpresas: boolean;
    soloResumenVendedor: boolean;
  }): Promise<any[]> {
    // Para una sucursal concreta, el rango mensual con columnas compactas es
    // mucho mÃ¡s rÃ¡pido que ejecutar una solicitud por cada dÃ­a del mes.
    // Conservamos la estrategia diaria solo para consultas globales, donde el
    // volumen puede provocar timeout en una Ãºnica consulta.
    if (params.fechaDesde && params.fechaHasta) {
      return this.buscarVentasVendedorPorDias(params);
    }

    const pageSize = params.soloResumenVendedor ? 250 : 1000;
    const columnasConsultaVentas =
      'fa_codfact,fa_nomvend,fa_codvend,fa_codempr,fa_codsucu,fa_valfact,fa_cosfact,fa_fecfact,fa_codclie,fa_nomclie,fa_telclie,fa_valnotacredit';
    const rows: any[] = [];
    let offset = 0;

    while (true) {
      const remaining = params.limit > 0 ? params.limit - rows.length : pageSize;
      if (params.limit > 0 && remaining <= 0) break;

      const currentPageSize = params.limit > 0 ? Math.min(pageSize, remaining) : pageSize;
      let query = this.db
        .from('factura')
        .select(columnasConsultaVentas);

      if (!params.soloResumenVendedor) {
        query = query
          .order('fa_fecfact', { ascending: false })
          .order('fa_codfact', { ascending: false });
      }
      query = query.range(offset, offset + currentPageSize - 1);

      if (!params.incluirTodasLasEmpresas) {
        const { codEmpre, rncEmpre } = this.currentTenant();
        if (codEmpre) {
          query = query.eq('fa_codempr', codEmpre);
        } else if (rncEmpre) {
          query = query.eq('tenant_rnc', rncEmpre);
        } else {
          query = query.eq('fa_codempr', '__NO_TENANT__');
        }
      } else if (params.empresa && params.empresa !== 'todas') {
        query = query.eq('fa_codempr', params.empresa);
      }

      if (params.sucursal && params.sucursal > 0) {
        query = query.eq('fa_codsucu', params.sucursal);
      }

      if (params.fechaDesde) {
        query = query.gte('fa_fecfact', params.fechaDesde);
      }

      if (params.fechaHasta) {
        query = query.lte('fa_fecfact', params.fechaHasta);
      }

      const { data, error } = await query;
      if (error) throw error;

      const page = data || [];
      rows.push(...page);

      if (page.length < currentPageSize) break;
      offset += currentPageSize;
    }

    return rows;
  }

  /**
   * Devuelve las ventas del rango usando myappdb.consulta_ventas_rango, o null
   * si la funcion aun no existe en la base (migracion sin aplicar), para que el
   * llamador use la consulta directa como respaldo.
   */
  private async consultaVentasRangoRpc(params: {
    empresa: string;
    sucursal: number | null;
    fechaDesde: string | null;
    fechaHasta: string | null;
    incluirTodasLasEmpresas: boolean;
  }): Promise<any[] | null> {
    let empresa: string | null = null;
    if (params.incluirTodasLasEmpresas) {
      empresa = params.empresa && params.empresa !== 'todas' ? params.empresa : null;
    } else {
      const { codEmpre } = this.currentTenant();
      // Sin codigo de empresa el filtro original usa tenant_rnc; dejar ese
      // caso en la ruta anterior para no cambiar su alcance.
      if (!codEmpre) return null;
      empresa = codEmpre;
    }

    // Partir el rango en tramos cortos: cada llamada a la RPC debe terminar
    // antes del statement_timeout de la API. Con rangos de mas de ~10 dias
    // una sola llamada se cortaba con 57014.
    const DIAS_POR_TRAMO = 3;
    const tramos: Array<{ desde: string; hasta: string }> = [];
    const inicio = new Date(`${params.fechaDesde}T00:00:00Z`);
    const fin = new Date(`${params.fechaHasta}T00:00:00Z`);
    if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime())) return [];
    for (let d = new Date(inicio); d <= fin; d.setUTCDate(d.getUTCDate() + DIAS_POR_TRAMO)) {
      const hastaTramo = new Date(d);
      hastaTramo.setUTCDate(hastaTramo.getUTCDate() + DIAS_POR_TRAMO - 1);
      tramos.push({
        desde: d.toISOString().slice(0, 10),
        hasta: (hastaTramo > fin ? fin : hastaTramo).toISOString().slice(0, 10),
      });
    }

    const sucursalId = params.sucursal && params.sucursal > 0 ? params.sucursal : null;
    let funcionNoExiste = false;

    const consultarTramo = async (tramo: { desde: string; hasta: string }): Promise<any[]> => {
      const { data, error } = await this.db.rpc('consulta_ventas_rango', {
        p_fecha_desde: tramo.desde,
        p_fecha_hasta: tramo.hasta,
        p_empresa: empresa,
        p_sucursal_id: sucursalId,
      });

      if (error) {
        // Solo PGRST202 significa que PostgREST no conoce la funcion. Un 42883
        // tambien puede venir de DENTRO de la funcion (operador/tipo
        // incompatible); tratarlo como "no existe" ocultaba el error real y
        // caia a la lectura directa de factura, que termina en timeout.
        const code = String(error?.code || '');
        if (code === 'PGRST202') {
          funcionNoExiste = true;
          return [];
        }
        console.error('[consulta_ventas_rango] Error en la RPC', tramo, error);
        throw error;
      }

      return Array.isArray(data) ? data : [];
    };

    // Dos tramos en paralelo como maximo para no saturar la base.
    const resultados: any[][] = new Array(tramos.length);
    let siguiente = 0;
    const workers = Array.from({ length: Math.min(2, tramos.length) }, async () => {
      while (siguiente < tramos.length && !funcionNoExiste) {
        const indice = siguiente++;
        resultados[indice] = await consultarTramo(tramos[indice]);
      }
    });
    await Promise.all(workers);

    if (funcionNoExiste) {
      // La lectura directa de factura termina en statement timeout con usuarios
      // que no son root: mejor avisar que falta la migracion.
      throw new Error(
        'Falta la función consulta_ventas_rango en Supabase. Ejecute supabase/migrations/20261026190000_consulta_ventas_rpc_v4_timeout.sql.',
      );
    }

    return resultados
      .flat()
      .sort((a: any, b: any) =>
        String(b?.fa_fecfact || '').localeCompare(String(a?.fa_fecfact || '')) ||
        String(b?.fa_codfact || '').localeCompare(String(a?.fa_codfact || ''))
      );
  }

  private async buscarVentasVendedorPorDias(params: {
    limit: number;
    empresa: string;
    sucursal: number | null;
    fechaDesde: string | null;
    fechaHasta: string | null;
    incluirTodasLasEmpresas: boolean;
    soloResumenVendedor: boolean;
  }): Promise<any[]> {
    // Una sucursal puede superar ampliamente 100 facturas por dÃ­a. Usar lotes
    // pequeÃ±os multiplicaba las llamadas y llevaba la carga a mÃ¡s de un minuto.
    const pageSize = 1000;

    if (!params.fechaDesde || !params.fechaHasta) return [];

    // Preferir la RPC que evalua la RLS una vez por empresa/sucursal. Leer
    // myappdb.factura directo hacia que la politica corriera por cada fila y
    // terminara en statement timeout (HTTP 500 en /rest/v1/factura).
    const viaRpc = await this.consultaVentasRangoRpc(params);
    if (viaRpc) {
      return params.limit > 0 ? viaRpc.slice(0, params.limit) : viaRpc;
    }

    const inicio = new Date(`${params.fechaDesde}T00:00:00Z`);
    const fin = new Date(`${params.fechaHasta}T00:00:00Z`);

    if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime())) return [];

    const fechas: string[] = [];
    for (let fecha = new Date(inicio); fecha <= fin; fecha.setUTCDate(fecha.getUTCDate() + 1)) {
      fechas.push(fecha.toISOString().slice(0, 10));
    }

    const buscarDia = async (fechaIso: string): Promise<any[]> => {
      const rowsDia: any[] = [];
      let offset = 0;

      while (true) {
        let query = this.db
          .from('factura')
          .select('fa_codfact,fa_nomvend,fa_codvend,fa_codempr,fa_codsucu,fa_valfact,fa_cosfact,fa_fecfact,fa_codclie,fa_nomclie,fa_telclie,fa_valnotacredit')
          .eq('fa_fecfact', fechaIso)
          .range(offset, offset + pageSize - 1);

        if (!params.incluirTodasLasEmpresas) {
          query = this.applyTenantCompanyFilter(query);
        } else if (params.empresa && params.empresa !== 'todas') {
          query = query.eq('fa_codempr', params.empresa);
        }
        if (params.sucursal && params.sucursal > 0) {
          query = query.eq('fa_codsucu', params.sucursal);
        }

        const { data, error } = await query;
        if (error) throw error;
        const page = data || [];
        rowsDia.push(...page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }

      return rowsDia;
    };

    const resultados: any[] = [];
    let siguiente = 0;
    // Evitar saturar PostgREST al consultar meses históricos. Seis días en
    // paralelo podían provocar timeout en meses con mucho movimiento y hacía
    // fallar todo el resumen del perfil.
    const workers = Array.from({ length: Math.min(2, fechas.length) }, async () => {
      while (siguiente < fechas.length) {
        const indice = siguiente++;
        resultados.push(...await buscarDia(fechas[indice]));
      }
    });
    await Promise.all(workers);

    return params.limit > 0 ? resultados.slice(0, params.limit) : resultados;
  }
}
