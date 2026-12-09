import { Component, OnInit } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import Swal from 'sweetalert2';
import {
  AccionLogistica,
  EstadoLogistica,
  OrdenLogistica,
  ServicioLogistica,
} from 'src/app/core/services/compras/logistica.service';
import { ServicioOrdenCompra } from 'src/app/core/services/compras/orden-compra.service';
import { ServicioEmpresa } from 'src/app/core/services/mantenimientos/empresas/empresas.service';
import { ServicioSucursal } from 'src/app/core/services/mantenimientos/sucursal/sucursal.service';

@Component({
  selector: 'app-logistica',
  templateUrl: './logistica.html',
  styleUrls: ['./logistica.css'],
})
export class LogisticaComponent implements OnInit {
  readonly estados: { valor: string; texto: string }[] = [
    { valor: 'ABIERTAS', texto: 'Abiertas (no entregadas)' },
    { valor: 'PENDIENTE', texto: 'Pendientes de asignar' },
    { valor: 'ASIGNADA', texto: 'Asignadas' },
    { valor: 'RETIRADA', texto: 'Retiradas' },
    { valor: 'ENTREGADA', texto: 'Entregadas' },
    { valor: 'TODAS', texto: 'Todas' },
  ];
  private readonly textoEstado: Record<string, string> = {
    PENDIENTE: 'Pendiente',
    ASIGNADA: 'Asignada',
    RETIRADA: 'Retirada',
    ENTREGADA: 'Entregada',
  };
  private readonly textoAccion: Record<string, string> = {
    ASIGNAR: 'Asignó chofer',
    RETIRAR: 'Retiró en suplidor',
    ENTREGAR: 'Entregó',
    NOTA: 'Nota',
  };

  filtroEstado = 'ABIERTAS';
  filtroDesde = '';
  filtroHasta = '';
  filtroTexto = '';

  ordenes: OrdenLogistica[] = [];
  choferes: { codchofer: number; nomchofer: string }[] = [];
  empresas: any[] = [];
  sucursales: any[] = [];
  cargando = false;
  procesando = '';
  resumen: Record<EstadoLogistica, number> = { PENDIENTE: 0, ASIGNADA: 0, RETIRADA: 0, ENTREGADA: 0 };

  constructor(
    private readonly servicio: ServicioLogistica,
    private readonly servicioOrden: ServicioOrdenCompra,
    private readonly servicioEmpresa: ServicioEmpresa,
    private readonly servicioSucursal: ServicioSucursal,
  ) {}

  ngOnInit(): void {
    const hoy = new Date();
    this.filtroDesde = this.fechaIso(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
    this.filtroHasta = this.fechaIso(hoy);
    this.servicioEmpresa.buscarTodasEmpresa(1, 500).subscribe({
      next: (r: any) => (this.empresas = Array.isArray(r?.data) ? r.data : []),
      error: () => (this.empresas = []),
    });
    this.servicioSucursal.buscarTodasSucursal().subscribe({
      next: (r: any) => (this.sucursales = Array.isArray(r?.data) ? r.data : []),
      error: () => (this.sucursales = []),
    });
    void this.cargarChoferes();
    void this.consultar();
  }

  // ---------- datos ----------
  async consultar(): Promise<void> {
    this.cargando = true;
    try {
      const filtro = { desde: this.filtroDesde, hasta: this.filtroHasta, texto: this.filtroTexto };
      const [lista, abiertas, entregadas] = await Promise.all([
        this.servicio.listar({ ...filtro, estado: this.filtroEstado }),
        this.filtroEstado === 'ABIERTAS' ? Promise.resolve(null) : this.servicio.listar({ ...filtro, estado: 'ABIERTAS' }),
        this.filtroEstado === 'ENTREGADA' ? Promise.resolve(null) : this.servicio.listar({ ...filtro, estado: 'ENTREGADA' }),
      ]);
      this.ordenes = lista;
      const base = abiertas ?? lista;
      const cuenta = (rows: OrdenLogistica[], e: EstadoLogistica) => rows.filter((o) => o.estado === e).length;
      this.resumen = {
        PENDIENTE: cuenta(base, 'PENDIENTE'),
        ASIGNADA: cuenta(base, 'ASIGNADA'),
        RETIRADA: cuenta(base, 'RETIRADA'),
        ENTREGADA: cuenta(entregadas ?? lista, 'ENTREGADA'),
      };
    } catch (error: any) {
      this.ordenes = [];
      Swal.fire('Error', String(error?.message || 'No se pudo cargar la logística.'), 'error');
    } finally {
      this.cargando = false;
    }
  }

  private async cargarChoferes(): Promise<void> {
    try {
      this.choferes = await this.servicio.choferes();
    } catch {
      this.choferes = [];
    }
  }

  filtrarPorEstado(estado: string): void {
    this.filtroEstado = estado;
    void this.consultar();
  }

  /** Conteo para las tarjetas: abiertas sin fecha; entregadas en el rango de fechas. */
  contar(estado: EstadoLogistica): number {
    return this.resumen[estado] || 0;
  }

  get usaFechas(): boolean {
    return this.filtroEstado !== 'ABIERTAS';
  }

  // ---------- acciones ----------
  puede(o: OrdenLogistica, accion: AccionLogistica): boolean {
    if (accion === 'ASIGNAR') return o.estado === 'PENDIENTE' || o.estado === 'ASIGNADA';
    if (accion === 'RETIRAR') return o.estado === 'ASIGNADA';
    if (accion === 'ENTREGAR') return o.estado === 'RETIRADA';
    return true;
  }

  async movimiento(o: OrdenLogistica, accion: AccionLogistica): Promise<void> {
    if (this.procesando || !this.puede(o, accion)) return;
    if (accion === 'ASIGNAR' && !this.choferes.length) {
      await this.cargarChoferes();
      if (!this.choferes.length) {
        Swal.fire('Sin choferes', 'No hay choferes activos. Regístrelos en Mantenimientos > Choferes.', 'info');
        return;
      }
    }

    const titulos: Record<AccionLogistica, string> = {
      ASIGNAR: o.codchofer ? 'Reasignar chofer' : 'Asignar chofer',
      RETIRAR: 'Marcar retiro en el suplidor',
      ENTREGAR: 'Marcar entrega',
      NOTA: 'Agregar nota',
    };
    const opciones = this.choferes
      .map(
        (c) => `<option value="${c.codchofer}" ${Number(c.codchofer) === Number(o.codchofer) ? 'selected' : ''}>${this.esc(c.nomchofer)}</option>`,
      )
      .join('');
    const notaObligatoria = accion === 'NOTA';

    const r = await Swal.fire({
      title: titulos[accion],
      width: 560,
      html: `
        <div class="text-start">
          <div class="border rounded p-2 bg-light mb-3 small">
            <div><b>Orden:</b> ${this.esc(o.codorden)} · ${this.esc(this.formatearFecha(o.fecorden))}</div>
            <div><b>Suplidor:</b> ${this.esc(o.nomsuplidor)}</div>
            <div><b>Destino:</b> ${this.esc(this.nombreEmpresa(o.codempresa))} / ${this.esc(this.nombreSucursal(o.codsucursal))}</div>
            ${o.nomchofer ? `<div><b>Chofer:</b> ${this.esc(o.nomchofer)}</div>` : ''}
          </div>
          ${accion === 'ASIGNAR'
            ? `<label class="form-label fw-bold">Chofer</label>
               <select id="logChofer" class="form-select mb-3">
                 <option value="">Seleccione el chofer</option>${opciones}
               </select>`
            : ''}
          <label class="form-label fw-bold">Nota ${notaObligatoria ? '(obligatoria)' : '(opcional)'}</label>
          <textarea id="logNota" class="form-control" rows="3" maxlength="500"
            placeholder="Detalle del movimiento"></textarea>
        </div>`,
      showCancelButton: true,
      confirmButtonText: 'Guardar',
      cancelButtonText: 'Cancelar',
      reverseButtons: true,
      focusConfirm: false,
      didOpen: () => {
        const el = document.getElementById(accion === 'ASIGNAR' ? 'logChofer' : 'logNota') as HTMLElement | null;
        el?.focus();
      },
      preConfirm: () => {
        const chofer = (document.getElementById('logChofer') as HTMLSelectElement | null)?.value || '';
        const nota = ((document.getElementById('logNota') as HTMLTextAreaElement | null)?.value || '').trim();
        if (accion === 'ASIGNAR' && !chofer) {
          Swal.showValidationMessage('Seleccione el chofer.');
          return false;
        }
        if (notaObligatoria && !nota) {
          Swal.showValidationMessage('Escriba la nota.');
          return false;
        }
        return { chofer: chofer ? Number(chofer) : null, nota };
      },
    });
    if (!r.isConfirmed || !r.value) return;

    this.procesando = o.codorden;
    try {
      await this.servicio.registrar(o.codorden, accion, r.value.chofer, r.value.nota);
      await this.consultar();
      Swal.fire({ icon: 'success', title: 'Guardado', timer: 1200, showConfirmButton: false });
    } catch (error: any) {
      Swal.fire('Error', String(error?.message || 'No se pudo registrar el movimiento.'), 'error');
    } finally {
      this.procesando = '';
    }
  }

  async verHistorial(o: OrdenLogistica): Promise<void> {
    try {
      const [movs, detalle] = await Promise.all([
        this.servicio.movimientos(o.codorden),
        firstValueFrom(this.servicioOrden.obtener(o.codorden)).catch(() => null),
      ]);
      const filasMov = movs.length
        ? movs
            .map(
              (m) => `<tr>
                <td class="text-nowrap">${this.esc(this.formatearFechaHora(m.created_at))}</td>
                <td>${this.esc(this.textoAccion[m.accion] || m.accion)}</td>
                <td>${this.esc(m.nomchofer || '')}</td>
                <td>${this.esc(m.nota || '')}</td>
                <td>${this.esc(m.usuario || '')}</td></tr>`,
            )
            .join('')
        : '<tr><td colspan="5" class="text-center text-muted">Sin movimientos todavía.</td></tr>';
      const filasProd = (detalle?.detalles || [])
        .map(
          (d: any) => `<tr><td>${this.esc(d.codproducto || '')}</td><td>${this.esc(d.descripcion)}</td>
            <td class="text-end">${this.dinero(d.cantidad)}</td></tr>`,
        )
        .join('');

      await Swal.fire({
        title: `Orden ${this.esc(o.codorden)}`,
        width: 900,
        html: `
          <div class="text-start small">
            <div class="d-flex flex-wrap gap-3 mb-2">
              <div><b>Suplidor:</b> ${this.esc(o.nomsuplidor)} ${o.rncsuplidor ? `(${this.esc(o.rncsuplidor)})` : ''}</div>
              <div><b>Destino:</b> ${this.esc(this.nombreEmpresa(o.codempresa))} / ${this.esc(this.nombreSucursal(o.codsucursal))}</div>
              <div><b>Estado:</b> ${this.esc(this.estadoTexto(o.estado))}</div>
              <div><b>Chofer:</b> ${this.esc(o.nomchofer || '—')}</div>
            </div>
            <div class="d-flex flex-wrap gap-3 mb-3">
              <div><b>Asignada:</b> ${this.esc(this.formatearFechaHora(o.fec_asignada) || '—')}</div>
              <div><b>Retirada:</b> ${this.esc(this.formatearFechaHora(o.fec_retiro) || '—')}</div>
              <div><b>Entregada:</b> ${this.esc(this.formatearFechaHora(o.fec_entrega) || '—')}</div>
            </div>
            <h6 class="fw-bold">Movimientos</h6>
            <div class="table-responsive mb-3">
              <table class="table table-sm table-bordered align-middle">
                <thead class="table-light"><tr><th>Fecha</th><th>Movimiento</th><th>Chofer</th><th>Nota</th><th>Usuario</th></tr></thead>
                <tbody>${filasMov}</tbody>
              </table>
            </div>
            ${filasProd
              ? `<h6 class="fw-bold">Productos a retirar</h6>
                 <div class="table-responsive" style="max-height:220px;overflow:auto">
                   <table class="table table-sm table-bordered">
                     <thead class="table-light"><tr><th>Código</th><th>Descripción</th><th class="text-end">Cant.</th></tr></thead>
                     <tbody>${filasProd}</tbody>
                   </table>
                 </div>`
              : ''}
          </div>`,
        confirmButtonText: 'Cerrar',
      });
    } catch (error: any) {
      Swal.fire('Error', String(error?.message || 'No se pudo cargar el historial.'), 'error');
    }
  }

  // ---------- utilidades ----------
  estadoTexto(estado: string): string {
    return this.textoEstado[estado] || estado;
  }

  estadoClase(estado: string): string {
    return `lg-estado lg-estado--${String(estado || '').toLowerCase()}`;
  }

  nombreEmpresa(cod: any): string {
    const c = String(cod || '').trim().toUpperCase();
    return this.empresas.find((e) => String(e?.cod_empre || '').trim().toUpperCase() === c)?.nom_empre || String(cod || '');
  }

  nombreSucursal(cod: any): string {
    return this.sucursales.find((s) => Number(s?.cod_sucursal) === Number(cod))?.nom_sucursal || String(cod || '');
  }

  formatearFecha(valor: any): string {
    const m = String(valor || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(valor || '');
  }

  formatearFechaHora(valor: any): string {
    if (!valor) return '';
    const d = new Date(valor);
    if (isNaN(d.getTime())) return String(valor);
    return d.toLocaleString('es-DO', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit',
    });
  }

  private fechaIso(fecha: Date): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())}`;
  }

  private dinero(v: any): string {
    return new Intl.NumberFormat('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) || 0);
  }

  private esc(v: any): string {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
