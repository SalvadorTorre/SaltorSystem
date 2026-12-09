import { Component, OnInit } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import Swal from 'sweetalert2';
import {
  OrdenCompra,
  OrdenCompraDetalle,
  ServicioOrdenCompra,
} from 'src/app/core/services/compras/orden-compra.service';
import { ServicioEmpresa } from 'src/app/core/services/mantenimientos/empresas/empresas.service';
import { ServicioSucursal } from 'src/app/core/services/mantenimientos/sucursal/sucursal.service';
import { ServicioRnc } from 'src/app/core/services/mantenimientos/rnc/rnc.service';
import { PrintingService } from 'src/app/core/services/utils/printing.service';
import { ServicioLogistica } from 'src/app/core/services/compras/logistica.service';

interface LineaOrden extends OrdenCompraDetalle {
  uid: number;
}

@Component({
  selector: 'app-orden-compra',
  templateUrl: './orden-compra.html',
  styleUrls: ['./orden-compra.css'],
})
export class OrdenCompraComponent implements OnInit {
  tab: 'nueva' | 'consulta' = 'nueva';

  readonly condicionesPago = ['Crédito', 'Contado'];
  readonly opcionesTransporte = [
    { valor: 'LOGISTICA', texto: 'Logística' },
    { valor: 'SUPLIDOR', texto: 'Suplidor' },
  ];

  /** Codigo y nombre del usuario conectado (se guarda en codusuario). */
  readonly usuarioTexto = [
    String(localStorage.getItem('codigousuario') || '').trim(),
    String(localStorage.getItem('username') || '').trim(),
  ].filter(Boolean).join(' - ');
  readonly estados: Record<string, string> = { P: 'Pendiente', E: 'Recibida parcial', R: 'Recibida', A: 'Anulada' };
  /** Recepcion de la orden abierta: pedido vs recibido y entradas de mercancia. */
  recepcion: any = null;

  // ---- Nueva / editar orden ----
  orden: OrdenCompra = this.ordenVacia();
  lineas: LineaOrden[] = [];
  private uid = 1;
  guardando = false;
  soloLectura = false;
  /** La orden se abrio con el boton Visualizar (solo consulta). */
  modoVisualizar = false;

  textoSuplidor = '';
  suplidores: any[] = [];
  /** Fila resaltada en la lista de suplidores (flechas arriba/abajo). */
  indiceSuplidor = 0;
  /** Fila resaltada en la lista de productos (flechas arriba/abajo). */
  indiceProducto = 0;
  buscandoSuplidor = false;
  private timerSuplidor: any = null;

  // Captura de producto
  capturaCodigo = '';
  capturaDescripcion = '';
  capturaCantidad = 1;
  capturaCosto = 0;
  productos: any[] = [];
  buscandoProducto = false;
  private timerProducto: any = null;

  // ---- Empresas y sucursales (la orden se hace para cualquier empresa) ----
  empresas: any[] = [];
  textoEmpresa = '';
  buscandoRnc = false;
  private ultimoRncBuscado = '';
  listaEmpresaAbierta = false;
  indiceEmpresa = 0;
  textoSucursal = '';
  listaSucursalAbierta = false;
  indiceSucursal = 0;
  sucursales: any[] = [];

  sucursalesDe(codEmpre: any): any[] {
    const empresa = String(codEmpre || '').trim().toUpperCase();
    if (!empresa) return [];
    return this.sucursales.filter(
      (s) => String(s?.cod_empre || '').trim().toUpperCase() === empresa,
    );
  }

  nombreEmpresa(codEmpre: any): string {
    const cod = String(codEmpre || '').trim().toUpperCase();
    const e = this.empresas.find((x) => String(x?.cod_empre || '').trim().toUpperCase() === cod);
    return e?.nom_empre || String(codEmpre || '');
  }

  nombreSucursal(codSucursal: any): string {
    const s = this.sucursales.find((x) => Number(x?.cod_sucursal) === Number(codSucursal));
    return s?.nom_sucursal || String(codSucursal || '');
  }

  /** Empresa y sucursal elegidas: requisito para buscar productos y guardar. */
  get destinoElegido(): boolean {
    return !!String(this.orden.codempresa || '').trim() && Number(this.orden.codsucursal) > 0;
  }

  /** No se cambia la empresa/sucursal con productos cargados o una orden ya guardada. */
  get destinoBloqueado(): boolean {
    return this.soloLectura || !!this.orden.codorden || this.lineas.length > 0;
  }

  /** Pone el foco (y selecciona el texto) en el campo con ese id. */
  private enfocar(id: string): void {
    setTimeout(() => {
      const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
      if (!el || el.disabled) return;
      el.focus();
      if (el instanceof HTMLInputElement) el.select();
    }, 30);
  }

  /** Al entrar a Cantidad o Costo se selecciona el valor para escribir encima. */
  seleccionarTexto(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    if (!input) return;
    setTimeout(() => input.select(), 0);
  }

  // ===================== empresa (buscador) =====================
  private normalizarBusqueda(valor: any): string {
    return String(valor ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase();
  }

  etiquetaEmpresa(codigo: any): string {
    const cod = String(codigo || '').trim();
    if (!cod) return '';
    const e = this.empresas.find(
      (x) => String(x?.cod_empre || '').trim().toUpperCase() === cod.toUpperCase(),
    );
    return e ? `${e.cod_empre} - ${e.nom_empre}` : cod;
  }

  /** La lista siempre muestra todas las empresas; lo escrito resalta las que coinciden. */
  coincideEmpresa(e: any): boolean {
    const texto = this.normalizarBusqueda(this.textoEmpresa);
    if (!texto) return true;
    return (
      this.normalizarBusqueda(e?.nom_empre).includes(texto) ||
      this.normalizarBusqueda(e?.cod_empre).startsWith(texto) ||
      this.normalizarBusqueda(`${e?.cod_empre} - ${e?.nom_empre}`).includes(texto)
    );
  }

  abrirListaEmpresa(event?: Event): void {
    if (this.destinoBloqueado) return;
    if (!this.listaEmpresaAbierta) {
      this.textoEmpresa = this.etiquetaEmpresa(this.orden.codempresa);
      this.listaEmpresaAbierta = true;
      const actual = this.empresas.findIndex(
        (e) => String(e?.cod_empre || '').trim() === String(this.orden.codempresa || '').trim(),
      );
      this.indiceEmpresa = actual >= 0 ? actual : 0;
      this.desplazarAFila('empresa', this.indiceEmpresa);
      const input = event?.target as HTMLInputElement | null;
      if (input) setTimeout(() => input.select(), 0);
    }
  }

  cerrarListaEmpresa(): void {
    this.listaEmpresaAbierta = false;
    this.textoEmpresa = '';
  }

  onTextoEmpresa(valor: string): void {
    this.textoEmpresa = String(valor ?? '');
    this.listaEmpresaAbierta = true;
    const primera = this.empresas.findIndex((e) => this.coincideEmpresa(e));
    this.indiceEmpresa = primera >= 0 ? primera : 0;
    this.desplazarAFila('empresa', this.indiceEmpresa);
  }

  onTeclaEmpresa(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.cerrarListaEmpresa();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!this.listaEmpresaAbierta) this.abrirListaEmpresa();
    const total = this.empresas.length;
    if (!total) return;
    const paso = event.key === 'ArrowDown' ? 1 : -1;
    this.indiceEmpresa = (this.indiceEmpresa + paso + total) % total;
    this.desplazarAFila('empresa', this.indiceEmpresa);
  }

  seleccionarEmpresa(e: any): void {
    const codigo = String(e?.cod_empre || '').trim();
    const cambio = codigo !== String(this.orden.codempresa || '').trim();
    this.orden.codempresa = codigo;
    this.cerrarListaEmpresa();
    if (cambio) {
      this.onEmpresaOrden();
    } else {
      this.enfocar(this.orden.codsucursal ? 'ocSuplidor' : 'ocSucursal');
    }
  }

  // ===================== sucursal (buscador) =====================
  etiquetaSucursal(codigo: any): string {
    const cod = Number(codigo);
    if (!cod) return '';
    const s = this.sucursalesDe(this.orden.codempresa).find((x) => Number(x?.cod_sucursal) === cod);
    return s ? `${s.cod_sucursal} - ${s.nom_sucursal}` : String(cod);
  }

  /** La lista siempre muestra todas las sucursales de la empresa; lo escrito resalta las que coinciden. */
  coincideSucursal(s: any): boolean {
    const texto = this.normalizarBusqueda(this.textoSucursal);
    if (!texto) return true;
    return (
      this.normalizarBusqueda(s?.nom_sucursal).includes(texto) ||
      this.normalizarBusqueda(s?.cod_sucursal).startsWith(texto) ||
      this.normalizarBusqueda(`${s?.cod_sucursal} - ${s?.nom_sucursal}`).includes(texto)
    );
  }

  abrirListaSucursal(event?: Event): void {
    if (this.destinoBloqueado || !this.orden.codempresa) return;
    if (!this.listaSucursalAbierta) {
      this.textoSucursal = this.etiquetaSucursal(this.orden.codsucursal);
      this.listaSucursalAbierta = true;
      const actual = this.sucursalesDe(this.orden.codempresa).findIndex(
        (s) => Number(s?.cod_sucursal) === Number(this.orden.codsucursal),
      );
      this.indiceSucursal = actual >= 0 ? actual : 0;
      this.desplazarAFila('sucursal', this.indiceSucursal);
      const input = event?.target as HTMLInputElement | null;
      if (input) setTimeout(() => input.select(), 0);
    }
  }

  cerrarListaSucursal(): void {
    this.listaSucursalAbierta = false;
    this.textoSucursal = '';
  }

  onTextoSucursal(valor: string): void {
    this.textoSucursal = String(valor ?? '');
    this.listaSucursalAbierta = true;
    const primera = this.sucursalesDe(this.orden.codempresa).findIndex((s) => this.coincideSucursal(s));
    this.indiceSucursal = primera >= 0 ? primera : 0;
    this.desplazarAFila('sucursal', this.indiceSucursal);
  }

  onTeclaSucursal(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.cerrarListaSucursal();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!this.listaSucursalAbierta) this.abrirListaSucursal();
    const total = this.sucursalesDe(this.orden.codempresa).length;
    if (!total) return;
    const paso = event.key === 'ArrowDown' ? 1 : -1;
    this.indiceSucursal = (this.indiceSucursal + paso + total) % total;
    this.desplazarAFila('sucursal', this.indiceSucursal);
  }

  seleccionarSucursal(s: any): void {
    this.orden.codsucursal = Number(s?.cod_sucursal) || null;
    this.cerrarListaSucursal();
    this.onSucursalOrden();
  }

  private desplazarAFila(lista: string, indice: number): void {
    setTimeout(() => {
      document
        .querySelector(`.oc-dropdown [data-fila="${lista}-${indice}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    }, 0);
  }

  /** Al elegir la empresa pasa a la sucursal (o al suplidor si solo tiene una). */
  onEmpresaOrden(): void {
    const sucursales = this.sucursalesDe(this.orden.codempresa);
    this.orden.codsucursal = sucursales.length === 1 ? Number(sucursales[0].cod_sucursal) : null;
    this.productos = [];
    if (!this.orden.codempresa) return;
    this.enfocar(this.orden.codsucursal ? 'ocSuplidor' : 'ocSucursal');
  }

  /** Al elegir la sucursal pasa al suplidor. */
  onSucursalOrden(): void {
    if (this.orden.codsucursal) this.enfocar('ocSuplidor');
  }

  private cargarCatalogos(): void {
    this.empresas = [];
    this.servicioEmpresa.buscarTodasEmpresa(1, 500).subscribe({
      next: (resp: any) => {
        this.empresas = Array.isArray(resp?.data) ? resp.data : [];
      },
      error: () => (this.empresas = []),
    });
    this.servicioSucursal.buscarTodasSucursal().subscribe({
      next: (resp: any) => {
        this.sucursales = Array.isArray(resp?.data) ? resp.data : [];
      },
      error: () => (this.sucursales = []),
    });
  }

  // ---- Consulta ----
  filtroEmpresa = '';
  filtroSucursal: number | '' = '';
  filtroDesde = '';
  filtroHasta = '';
  filtroTexto = '';
  filtroStatus = '';
  ordenes: OrdenCompra[] = [];
  cargandoConsulta = false;
  consultaRealizada = false;

  constructor(
    private readonly servicio: ServicioOrdenCompra,
    private readonly servicioEmpresa: ServicioEmpresa,
    private readonly servicioSucursal: ServicioSucursal,
    private readonly servicioRnc: ServicioRnc,
    private readonly printingService: PrintingService,
    private readonly servicioLogistica: ServicioLogistica,
  ) {}

  ngOnInit(): void {
    this.cargarCatalogos();
    const hoy = new Date();
    this.filtroDesde = this.fechaIso(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
    this.filtroHasta = this.fechaIso(hoy);
    this.enfocar('ocEmpresa');
  }

  // ===================== utilidades =====================
  private fechaIso(fecha: Date): string {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())}`;
  }

  formatearFecha(valor: any): string {
    const m = String(valor || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(valor || '');
  }

  private ordenVacia(): OrdenCompra {
    return {
      codorden: null,
      codempresa: '',
      codsucursal: null,
      fecorden: this.fechaIso(new Date()),
      codsuplidor: null,
      nomsuplidor: '',
      rncsuplidor: '',
      condicionpago: 'Crédito',
      transporte: '',
      observacion: '',
      status: 'P',
      estadocxp: 'PENDIENTE',
    };
  }

  private redondear(n: number): number {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  subtotalLinea(l: OrdenCompraDetalle): number {
    return this.redondear((Number(l.cantidad) || 0) * (Number(l.costo) || 0));
  }


  get subtotal(): number {
    return this.redondear(this.lineas.reduce((s, l) => s + this.subtotalLinea(l), 0));
  }


  get total(): number {
    // Los costos se digitan con el ITBIS incluido.
    return this.subtotal;
  }

  estadoTexto(status: any): string {
    return this.estados[String(status || '').toUpperCase()] || String(status || '');
  }

  estadoClase(status: any): string {
    const s = String(status || '').toUpperCase();
    if (s === 'A') return 'badge bg-danger';
    if (s === 'R') return 'badge bg-success';
    if (s === 'E') return 'badge bg-info text-dark';
    return 'badge bg-warning text-dark';
  }

  // ===================== Enter = siguiente campo =====================
  /**
   * Enter pasa al siguiente campo habilitado. En suplidor y producto, si hay
   * resultados abiertos, primero toma el primero. En Costo agrega la linea y
   * vuelve al codigo.
   */
  onEnter(event: Event): void {
    const actual = event.target as HTMLElement | null;
    if (!actual || actual.tagName === 'BUTTON' || actual.tagName === 'TEXTAREA') return;
    event.preventDefault();

    const accion = actual.getAttribute('data-enter');
    if (accion === 'empresa') {
      const e = this.listaEmpresaAbierta ? this.empresas[this.indiceEmpresa] : null;
      if (e) {
        this.seleccionarEmpresa(e);
        return;
      }
      if (!this.orden.codempresa) return;
      this.cerrarListaEmpresa();
    }
    if (accion === 'sucursal') {
      const s = this.listaSucursalAbierta
        ? this.sucursalesDe(this.orden.codempresa)[this.indiceSucursal]
        : null;
      if (s) {
        this.seleccionarSucursal(s);
        return;
      }
      if (!this.orden.codsucursal) return;
      this.cerrarListaSucursal();
    }
    if (accion === 'producto-codigo') {
      void this.enterEnCodigo();
      return;
    }
    if (accion === 'producto-descripcion') {
      // Con lista abierta toma el resaltado; sin lista, la descripcion es
      // texto libre (ej. "Reparacion de gomas") y pasa a la cantidad.
      if (this.productos.length) {
        this.seleccionarProducto(this.productos[this.indiceProducto] || this.productos[0], true);
      } else {
        this.limpiarBusquedaProducto();
        this.enfocar('ocCapturaCantidad');
      }
      return;
    }
    if (accion === 'rnc') {
      void this.buscarRncSuplidor(true);
      return;
    }
    if (accion === 'suplidor' && this.suplidores.length) {
      this.seleccionarSuplidor(this.suplidores[this.indiceSuplidor] || this.suplidores[0], true);
      return;
    } else if (accion === 'agregar') {
      this.agregarLinea();
      return;
    }

    setTimeout(() => this.enfocarSiguiente(actual), 0);
  }

  private limpiarBusquedaProducto(): void {
    this.productos = [];
    this.busquedaProductoId++;
    this.buscandoProducto = false;
    clearTimeout(this.timerProducto);
  }

  /**
   * Enter en Codigo: vacio -> pasa a Descripcion (articulo libre); con lista
   * abierta -> toma el resaltado; si no, busca el codigo exacto y avisa si no
   * existe.
   */
  private async enterEnCodigo(): Promise<void> {
    const codigo = this.capturaCodigo.trim();
    if (!codigo) {
      this.limpiarBusquedaProducto();
      this.enfocar('ocCapturaDescripcion');
      return;
    }
    if (this.productos.length && this.campoProducto === 'codigo') {
      this.seleccionarProducto(this.productos[this.indiceProducto] || this.productos[0], true);
      return;
    }
    this.limpiarBusquedaProducto();
    try {
      const producto = await firstValueFrom(this.servicio.buscarProductoPorCodigo(codigo));
      if (producto) {
        this.seleccionarProducto(producto, true);
        return;
      }
      await Swal.fire({
        icon: 'warning',
        title: 'Código no existe',
        text: `El código ${codigo} no existe en productos. Verifique el código o déjelo en blanco y escriba la descripción.`,
      });
    } catch (error: any) {
      await Swal.fire('Error', String(error?.message || 'No se pudo buscar el código.'), 'error');
    }
    this.enfocar('ocCapturaCodigo');
  }

  private enfocarSiguiente(actual: HTMLElement): void {
    const contenedor = actual.closest('.oc-card');
    if (!contenedor) return;
    const campos = Array.from(
      contenedor.querySelectorAll<HTMLElement>('input, select'),
    ).filter((el) => {
      const campo = el as HTMLInputElement;
      return !campo.disabled && !campo.readOnly && el.offsetParent !== null && el.tabIndex !== -1;
    });
    const indice = campos.indexOf(actual);
    const siguiente = indice >= 0 ? campos[indice + 1] : null;
    if (siguiente) {
      siguiente.focus();
      if (siguiente instanceof HTMLInputElement) siguiente.select();
    }
  }

  // ===================== suplidor =====================
  private busquedaSuplidorId = 0;

  /** Busqueda por nombre mientras se escribe; ignora respuestas viejas. */
  onTextoSuplidor(): void {
    clearTimeout(this.timerSuplidor);
    const texto = this.textoSuplidor.trim();
    // Al escribir de nuevo, el suplidor elegido (y su RNC) deja de valer.
    if (this.orden.codsuplidor) this.orden.rncsuplidor = '';
    this.orden.codsuplidor = null;
    this.orden.nomsuplidor = texto;
    if (!texto) {
      this.suplidores = [];
      this.buscandoSuplidor = false;
      return;
    }
    const id = ++this.busquedaSuplidorId;
    this.timerSuplidor = setTimeout(() => {
      this.buscandoSuplidor = true;
      this.servicio.buscarSuplidores(texto).subscribe({
        next: (rows) => {
          if (id !== this.busquedaSuplidorId) return;
          this.suplidores = rows;
          this.indiceSuplidor = 0;
          this.buscandoSuplidor = false;
        },
        error: () => {
          if (id !== this.busquedaSuplidorId) return;
          this.suplidores = [];
          this.buscandoSuplidor = false;
        },
      });
    }, 150);
  }

  seleccionarSuplidor(s: any, moverFoco = false): void {
    this.orden.codsuplidor = Number(s?.su_codsupl) || null;
    this.orden.nomsuplidor = String(s?.su_nomsupl || '').trim();
    this.orden.rncsuplidor = String(s?.su_rncsupl || '').trim();
    this.textoSuplidor = this.orden.nomsuplidor;
    this.suplidores = [];
    this.buscandoSuplidor = false;
    this.busquedaSuplidorId++;
    clearTimeout(this.timerSuplidor);
    // Con RNC ya cargado se salta el RNC y se va a la condicion de pago.
    if (moverFoco) this.enfocar(this.orden.rncsuplidor ? 'ocCondicion' : 'ocRnc');
  }

  transporteTexto(valor: any): string {
    const v = String(valor || '').trim().toUpperCase();
    return this.opcionesTransporte.find((o) => o.valor === v)?.texto || '';
  }

  // ===================== RNC del suplidor =====================
  /**
   * Si el suplidor quedo en blanco y se escribe el RNC, se busca primero en
   * la tabla de suplidores y, si no existe, en el padron de la DGII (igual que
   * Entrada de mercancia) para colocar el nombre del suplidor.
   */
  async buscarRncSuplidor(conEnter: boolean): Promise<void> {
    if (this.soloLectura) return;
    const rnc = String(this.orden.rncsuplidor || '').replace(/\D/g, '');
    const sinSuplidor = !String(this.textoSuplidor || this.orden.nomsuplidor || '').trim();

    if (!rnc || !sinSuplidor) {
      if (conEnter) this.enfocar('ocCondicion');
      return;
    }
    this.orden.rncsuplidor = rnc;
    if (rnc.length !== 9 && rnc.length !== 11) {
      if (conEnter) {
        await Swal.fire('RNC inválido', 'El RNC debe tener 9 dígitos o la cédula 11 dígitos.', 'warning');
        this.enfocar('ocRnc');
      }
      return;
    }
    if (!conEnter && this.ultimoRncBuscado === rnc) return;
    if (this.buscandoRnc) return;
    this.ultimoRncBuscado = rnc;
    this.buscandoRnc = true;
    try {
      // 1) Suplidor ya registrado con ese RNC.
      const filas = await firstValueFrom(this.servicio.buscarSuplidores(rnc)).catch(() => []);
      const registrado = (filas || []).find(
        (s: any) => String(s?.su_rncsupl || '').replace(/\D/g, '') === rnc,
      );
      if (registrado) {
        this.seleccionarSuplidor(registrado);
        this.enfocar('ocCondicion');
        return;
      }

      // 2) Padron de la DGII.
      const resp: any = await firstValueFrom(this.servicioRnc.buscarRncPorrncId(rnc));
      const data = resp?.data;
      const row = Array.isArray(data) ? data[0] : Array.isArray(data?.data) ? data.data[0] : data;
      const razon = String(row?.rason || row?.razon || row?.razon_social || '').trim().toUpperCase();
      if (razon) {
        this.orden.codsuplidor = null;
        this.orden.nomsuplidor = razon;
        this.textoSuplidor = razon;
        this.suplidores = [];
        this.enfocar('ocCondicion');
        return;
      }
      if (conEnter) {
        await Swal.fire('RNC no encontrado', 'No se encontró razón social para ese RNC. Escriba el nombre del suplidor.', 'info');
        this.enfocar('ocSuplidor');
      }
    } catch (error: any) {
      console.error('[OrdenCompra] Error consultando RNC', error);
      if (conEnter) {
        await Swal.fire('Error', String(error?.message || 'No se pudo consultar el RNC.'), 'error');
      }
    } finally {
      this.buscandoRnc = false;
    }
  }

  // ===================== productos =====================
  onBuscarProducto(campo: 'codigo' | 'descripcion'): void {
    clearTimeout(this.timerProducto);
    const valor = (campo === 'codigo' ? this.capturaCodigo : this.capturaDescripcion).trim();
    if (!valor) {
      this.productos = [];
      return;
    }
    if (!this.destinoElegido) {
      this.productos = [];
      return;
    }
    this.campoProducto = campo;
    const id = ++this.busquedaProductoId;
    this.timerProducto = setTimeout(() => {
      this.buscandoProducto = true;
      this.servicio.buscarProductos(campo, valor).subscribe({
        next: (rows: any[]) => {
          if (id !== this.busquedaProductoId) return;
          this.productos = Array.isArray(rows) ? rows : [];
          this.indiceProducto = 0;
          this.buscandoProducto = false;
        },
        error: () => {
          if (id !== this.busquedaProductoId) return;
          this.productos = [];
          this.buscandoProducto = false;
        },
      });
    }, 150);
  }

  /** Campo donde se busco el producto (la lista se muestra debajo de ese campo). */
  campoProducto: 'codigo' | 'descripcion' = 'descripcion';
  private busquedaProductoId = 0;

  /** Flechas arriba/abajo en las listas de suplidor y producto. */
  onFlechas(event: KeyboardEvent, lista: 'suplidor' | 'producto'): void {
    const filas = lista === 'suplidor' ? this.suplidores : this.productos;
    if (!filas.length) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const paso = event.key === 'ArrowDown' ? 1 : -1;
    const actual = lista === 'suplidor' ? this.indiceSuplidor : this.indiceProducto;
    const nuevo = (actual + paso + filas.length) % filas.length;
    if (lista === 'suplidor') this.indiceSuplidor = nuevo;
    else this.indiceProducto = nuevo;
    setTimeout(() => {
      document
        .querySelector(`.oc-dropdown [data-fila="${lista}-${nuevo}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    }, 0);
  }

  seleccionarProducto(p: any, moverFoco = false): void {
    this.capturaCodigo = String(p?.in_codmerc || '').trim();
    this.capturaDescripcion = String(p?.in_desmerc || '').trim();
    this.capturaCosto = this.redondear(Number(p?.in_cosmerc ?? p?.in_costmer ?? 0));
    this.productos = [];
    this.busquedaProductoId++;
    this.buscandoProducto = false;
    clearTimeout(this.timerProducto);
    if (moverFoco) this.enfocar('ocCapturaCantidad');
  }

  agregarLinea(): void {
    if (this.soloLectura) return;
    if (!this.destinoElegido) {
      Swal.fire('Empresa y sucursal', 'Seleccione primero la empresa y la sucursal de la orden.', 'warning');
      return;
    }
    const descripcion = this.capturaDescripcion.trim();
    const cantidad = Number(this.capturaCantidad) || 0;
    const costo = Number(this.capturaCosto) || 0;
    if (!descripcion) {
      Swal.fire('Producto requerido', 'Busque un producto o escriba la descripción.', 'warning');
      return;
    }
    if (cantidad <= 0) {
      Swal.fire('Cantidad inválida', 'La cantidad debe ser mayor que cero.', 'warning');
      return;
    }
    if (costo < 0) {
      Swal.fire('Costo inválido', 'El costo no puede ser negativo.', 'warning');
      return;
    }
    const editando = this.lineas.find((l) => l.uid === this.lineaEditandoUid);
    if (editando) {
      editando.codproducto = this.capturaCodigo.trim();
      editando.descripcion = descripcion;
      editando.cantidad = cantidad;
      editando.costo = costo;
    } else {
      this.lineas.push({
        uid: this.uid++,
        codproducto: this.capturaCodigo.trim(),
        descripcion,
        cantidad,
        costo,
        // El costo digitado ya incluye el ITBIS.
        porc_itbis: 0,
      });
    }
    this.limpiarCaptura();
    this.enfocar('ocCapturaCodigo');
  }

  /** Item de la tabla que se esta editando en la fila de captura. */
  lineaEditandoUid: number | null = null;

  private limpiarCaptura(): void {
    this.lineaEditandoUid = null;
    this.capturaCodigo = '';
    this.capturaDescripcion = '';
    this.capturaCantidad = 1;
    this.capturaCosto = 0;
    this.limpiarBusquedaProducto();
  }

  /** Carga el item en la fila de captura y pone el foco en la cantidad. */
  editarLinea(linea: LineaOrden): void {
    if (this.soloLectura) return;
    this.lineaEditandoUid = linea.uid;
    this.capturaCodigo = linea.codproducto || '';
    this.capturaDescripcion = linea.descripcion || '';
    this.capturaCantidad = Number(linea.cantidad) || 0;
    this.capturaCosto = Number(linea.costo) || 0;
    this.limpiarBusquedaProducto();
    // Llevar la vista a la fila de captura y dejar la cantidad seleccionada.
    setTimeout(() => {
      document.getElementById('ocCapturaCantidad')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 0);
    this.enfocar('ocCapturaCantidad');
  }

  cancelarEdicionLinea(): void {
    this.limpiarCaptura();
    this.enfocar('ocCapturaCodigo');
  }

  quitarLinea(linea: LineaOrden): void {
    if (this.soloLectura) return;
    if (this.lineaEditandoUid === linea.uid) this.limpiarCaptura();
    this.lineas = this.lineas.filter((l) => l.uid !== linea.uid);
  }

  // ===================== guardar =====================
  /**
   * Pestana "Nueva orden": si hay una orden existente cargada (consultada o
   * en edicion) se limpia el formulario para crear una nueva. Si es una orden
   * nueva aun sin guardar, se conserva lo que se estaba capturando.
   */
  irNuevaOrden(): void {
    if (this.orden.codorden || this.soloLectura || this.modoVisualizar) {
      this.nuevaOrden();
      return;
    }
    this.tab = 'nueva';
    this.enfocar('ocEmpresa');
  }

  nuevaOrden(): void {
    this.recepcion = null;
    this.orden = this.ordenVacia();
    this.lineas = [];
    this.textoSuplidor = '';
    this.suplidores = [];
    this.productos = [];
    this.soloLectura = false;
    this.modoVisualizar = false;
    this.tab = 'nueva';
    this.enfocar('ocEmpresa');
  }

  async guardar(): Promise<void> {
    if (this.guardando || this.soloLectura) return;
    if (!String(this.orden.codempresa || '').trim()) {
      await Swal.fire('Empresa requerida', 'Seleccione la empresa de la orden.', 'warning');
      this.enfocar('ocEmpresa');
      return;
    }
    if (!this.destinoElegido) {
      await Swal.fire('Sucursal requerida', 'Seleccione la sucursal de la orden.', 'warning');
      this.enfocar('ocSucursal');
      return;
    }
    if (!String(this.orden.nomsuplidor || '').trim()) {
      await Swal.fire('Suplidor requerido', 'Seleccione el suplidor o escriba su RNC.', 'warning');
      this.enfocar('ocSuplidor');
      return;
    }
    const rnc = String(this.orden.rncsuplidor || '').replace(/\D/g, '');
    if (!rnc) {
      await Swal.fire('RNC requerido', 'Escriba el RNC del suplidor.', 'warning');
      this.enfocar('ocRnc');
      return;
    }
    if (rnc.length !== 9 && rnc.length !== 11) {
      await Swal.fire('RNC inválido', 'El RNC debe tener 9 dígitos o la cédula 11 dígitos.', 'warning');
      this.enfocar('ocRnc');
      return;
    }
    this.orden.rncsuplidor = rnc;
    if (!['LOGISTICA', 'SUPLIDOR'].includes(String(this.orden.transporte || ''))) {
      await Swal.fire('Transporte requerido', 'Seleccione el transporte: Logística o Suplidor.', 'warning');
      this.enfocar('ocTransporte');
      return;
    }
    if (!this.lineas.length) {
      Swal.fire('Sin productos', 'Agregue al menos un producto a la orden.', 'warning');
      return;
    }

    this.guardando = true;
    try {
      const resp: any = await firstValueFrom(this.servicio.guardar(this.orden, this.lineas));
      const esNueva = !this.orden.codorden;
      this.orden.codorden = resp?.codorden || this.orden.codorden;
      this.orden.valorden = Number(resp?.valorden ?? this.total);
      await Swal.fire({
        icon: 'success',
        title: esNueva ? 'Orden creada' : 'Orden actualizada',
        text: `Orden de compra No. ${this.orden.codorden}`,
      });
      if (this.consultaRealizada) this.consultar();
    } catch (error: any) {
      Swal.fire('Error', String(error?.message || 'No se pudo guardar la orden.'), 'error');
    } finally {
      this.guardando = false;
    }
  }

  // ===================== consulta =====================
  /** Al abrir la pestaña de consulta se muestran las órdenes de una vez. */
  abrirConsulta(): void {
    this.tab = 'consulta';
    if (!this.cargandoConsulta) this.consultar();
  }

  consultar(): void {
    this.cargandoConsulta = true;
    this.consultaRealizada = true;
    this.servicio
      .listar({
        desde: this.filtroDesde,
        hasta: this.filtroHasta,
        texto: this.filtroTexto,
        status: this.filtroStatus,
        empresa: this.filtroEmpresa,
        sucursal: this.filtroSucursal || null,
      })
      .subscribe({
        next: (rows) => {
          this.ordenes = rows;
          this.cargandoConsulta = false;
        },
        error: (error) => {
          this.ordenes = [];
          this.cargandoConsulta = false;
          Swal.fire('Error', String(error?.message || 'No se pudieron consultar las órdenes.'), 'error');
        },
      });
  }

  get totalConsulta(): number {
    return this.redondear(
      this.ordenes
        .filter((o) => String(o.status || '').toUpperCase() !== 'A')
        .reduce((s, o) => s + (Number(o.valorden) || 0), 0),
    );
  }

  /** Visualizar: abre la orden en la pantalla de la orden, sin poder editarla. */
  verOrden(o: OrdenCompra): Promise<void> {
    return this.abrirOrden(o, true);
  }

  async abrirOrden(o: OrdenCompra, soloVer = false): Promise<void> {
    try {
      const data = await firstValueFrom(this.servicio.obtener(String(o.codorden)));
      if (!data) {
        Swal.fire('No encontrada', `No se encontró la orden ${o.codorden}.`, 'warning');
        return;
      }
      this.orden = {
        ...data.orden,
        fecorden: String(data.orden.fecorden || '').slice(0, 10),
      };
      this.textoSuplidor = this.orden.nomsuplidor;
      this.lineas = data.detalles.map((d) => ({
        uid: this.uid++,
        codproducto: String(d.codproducto || ''),
        descripcion: String(d.descripcion || ''),
        cantidad: Number(d.cantidad) || 0,
        costo: Number(d.costo) || 0,
        porc_itbis: 0, // costos con ITBIS incluido
      }));
      this.soloLectura = soloVer || String(this.orden.status || '').toUpperCase() !== 'P';
      this.modoVisualizar = soloVer;
      this.tab = 'nueva';
      void this.cargarRecepcion();
    } catch (error: any) {
      Swal.fire('Error', String(error?.message || 'No se pudo abrir la orden.'), 'error');
    }
  }

  // ===================== recepcion (entradas de mercancia) =====================
  async cargarRecepcion(): Promise<void> {
    this.recepcion = null;
    const cod = String(this.orden.codorden || '').trim();
    const status = String(this.orden.status || '').toUpperCase();
    if (!cod || (status !== 'E' && status !== 'R')) return;
    try {
      this.recepcion = await this.servicio.recepcion(cod);
    } catch {
      this.recepcion = null;
    }
  }

  pendienteLinea(l: any): number {
    return Math.max(this.redondear((Number(l?.cantidad) || 0) - (Number(l?.recibido) || 0)), 0);
  }

  async cerrarOrden(): Promise<void> {
    const cod = String(this.orden.codorden || '').trim();
    if (!cod || String(this.orden.status || '').toUpperCase() !== 'E') return;
    const r = await Swal.fire({
      title: `Cerrar orden ${cod}`,
      html: 'La orden quedará como <b>Recibida</b> aunque falte mercancía (el suplidor no enviará el resto).',
      icon: 'warning',
      input: 'textarea',
      inputLabel: 'Motivo (obligatorio)',
      inputAttributes: { maxlength: '500' },
      showCancelButton: true,
      confirmButtonText: 'Cerrar orden',
      cancelButtonText: 'Cancelar',
      reverseButtons: true,
      inputValidator: (v) => (!String(v || '').trim() ? 'Indique el motivo.' : null),
    });
    if (!r.isConfirmed) return;
    try {
      await this.servicio.cerrar(cod, String(r.value || ''));
      this.orden.status = 'R';
      const enLista = this.ordenes?.find?.((o: any) => o.codorden === cod);
      if (enLista) enLista.status = 'R';
      await this.cargarRecepcion();
      Swal.fire({ icon: 'success', title: 'Orden cerrada', timer: 1500, showConfirmButton: false });
    } catch (error: any) {
      Swal.fire('Error', String(error?.message || 'No se pudo cerrar la orden.'), 'error');
    }
  }

  // ===================== historial de logistica =====================
  esLogistica(o: any): boolean {
    return String(o?.transporte || '').trim().toUpperCase() === 'LOGISTICA';
  }

  async verHistorialLogistica(o: any): Promise<void> {
    const cod = String(o?.codorden || '').trim();
    if (!cod) return;
    const textoAccion: Record<string, string> = {
      ASIGNAR: 'Asignó chofer',
      RETIRAR: 'Retiró en suplidor',
      ENTREGAR: 'Entregó',
      NOTA: 'Nota',
    };
    const textoEstado: Record<string, string> = {
      PENDIENTE: 'Pendiente de asignar',
      ASIGNADA: 'Asignada',
      RETIRADA: 'Retirada',
      ENTREGADA: 'Entregada',
    };
    const fechaHora = (v: any) => {
      if (!v) return '—';
      const f = new Date(v);
      return isNaN(f.getTime())
        ? String(v)
        : f.toLocaleString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    };
    try {
      const movs = await this.servicioLogistica.movimientos(cod);
      const ultimo = movs[movs.length - 1];
      const estado = ultimo?.estado || 'PENDIENTE';
      const fechaDe = (accion: string) => {
        const m = [...movs].reverse().find((x) => x.accion === accion);
        return m ? fechaHora(m.created_at) : '—';
      };
      const filas = movs.length
        ? movs
            .map(
              (m) => `<tr>
                <td class="text-nowrap">${this.esc(fechaHora(m.created_at))}</td>
                <td>${this.esc(textoAccion[m.accion] || m.accion)}</td>
                <td>${this.esc(m.nomchofer || '')}</td>
                <td>${this.esc(m.nota || '')}</td>
                <td>${this.esc(m.usuario || '')}</td></tr>`,
            )
            .join('')
        : '<tr><td colspan="5" class="text-center text-muted">Sin movimientos de logística todavía.</td></tr>';

      await Swal.fire({
        title: `Logística · Orden ${this.esc(cod)}`,
        width: 860,
        html: `
          <div class="text-start small">
            <div class="d-flex flex-wrap gap-3 mb-2">
              <div><b>Suplidor:</b> ${this.esc(o?.nomsuplidor || '')}</div>
              <div><b>Estado:</b> ${this.esc(textoEstado[estado] || estado)}</div>
              <div><b>Chofer:</b> ${this.esc(ultimo?.nomchofer || '—')}</div>
            </div>
            <div class="d-flex flex-wrap gap-3 mb-3">
              <div><b>Asignada:</b> ${this.esc(fechaDe('ASIGNAR'))}</div>
              <div><b>Retirada:</b> ${this.esc(fechaDe('RETIRAR'))}</div>
              <div><b>Entregada:</b> ${this.esc(fechaDe('ENTREGAR'))}</div>
            </div>
            <div class="table-responsive">
              <table class="table table-sm table-bordered align-middle">
                <thead class="table-light"><tr><th>Fecha</th><th>Movimiento</th><th>Chofer</th><th>Nota</th><th>Usuario</th></tr></thead>
                <tbody>${filas}</tbody>
              </table>
            </div>
          </div>`,
        confirmButtonText: 'Cerrar',
      });
    } catch (error: any) {
      Swal.fire('Error', String(error?.message || 'No se pudo cargar el historial de logística.'), 'error');
    }
  }

  async anular(o: OrdenCompra): Promise<void> {
    const r = await Swal.fire({
      title: `Anular orden ${o.codorden}`,
      text: 'La orden quedará anulada y no se podrá editar.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Anular',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#dc3545',
    });
    if (!r.isConfirmed) return;
    try {
      await firstValueFrom(this.servicio.anular(String(o.codorden)));
      o.status = 'A';
      if (this.orden.codorden === o.codorden) {
        this.orden.status = 'A';
        this.soloLectura = true;
      }
      Swal.fire({ icon: 'success', title: 'Orden anulada', timer: 1500, showConfirmButton: false });
    } catch (error: any) {
      Swal.fire('Error', String(error?.message || 'No se pudo anular la orden.'), 'error');
    }
  }

  // ===================== imprimir =====================
  private esc(v: any): string {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private dinero(v: any): string {
    return new Intl.NumberFormat('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v) || 0);
  }

  /** Ticket de 80mm de la orden de compra (formato tipo recibo). */
  async imprimir(): Promise<void> {
    if (!this.orden.codorden) {
      Swal.fire('Guarde la orden', 'Guarde la orden antes de imprimirla.', 'info');
      return;
    }
    const e = this.empresas.find(
      (x) => String(x?.cod_empre || '').trim().toUpperCase() === String(this.orden.codempresa || '').trim().toUpperCase(),
    );
    const s = this.sucursalesDe(this.orden.codempresa).find(
      (x) => Number(x?.cod_sucursal) === Number(this.orden.codsucursal),
    );
    const suplidor = await this.servicio.obtenerSuplidor(this.orden.codsuplidor).catch(() => null);

    const empresa = String(e?.nom_empre || this.orden.codempresa || '').trim();
    const sucursal = String(s?.nom_sucursal || '').trim();
    const direccion = String(s?.dir_sucursal || e?.dir_empre || '').trim();
    const telefono = String(s?.tel_sucursal || e?.tel_empre || '').trim();
    const rncEmpresa = String(e?.rnc_empre || '').trim();

    const creada = this.orden.created_at ? new Date(this.orden.created_at) : new Date();
    const hora = creada.toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' });

    // Costos con ITBIS incluido: se desglosa el 18% del total.
    const total = this.redondear(this.total);
    const subtotal = this.redondear(total / 1.18);
    const itbis = this.redondear(total - subtotal);

    const filas = this.lineas
      .map((l) => `
        <div class="it">
          <span class="c1">${this.dinero(l.cantidad)}</span>
          <span class="c2">UNID</span>
          <span class="c3">${this.dinero(l.costo)}</span>
          <span class="c4">${this.dinero(this.subtotalLinea(l))}</span>
        </div>
        <div class="desc">${this.esc(l.descripcion)}${l.codproducto ? ` (${this.esc(l.codproducto)})` : ''}</div>`)
      .join('');

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Orden ${this.esc(this.orden.codorden)}</title>
      <style>
        @page { size: 80mm auto; margin: 3mm; }
        * { box-sizing: border-box; }
        body { width: 74mm; margin: 0; color: #000; font-family: Arial, Helvetica, sans-serif; font-size: 11px; }
        .center { text-align: center; }
        .emp { font-size: 14px; font-weight: 700; text-align: center; }
        .small { font-size: 10px; }
        .titulo { font-size: 17px; font-weight: 700; text-align: center; letter-spacing: .5px;
                  border-top: 1px solid #000; border-bottom: 1px solid #000; margin: 5px 0; padding: 2px 0; }
        .row { display: flex; justify-content: space-between; gap: 6px; }
        .lbl { text-decoration: underline; font-weight: 700; }
        .b { font-weight: 700; }
        .sep { border-top: 1px solid #000; margin: 4px 0; }
        .cab, .it { display: flex; }
        .cab { font-weight: 700; border-bottom: 1px solid #000; padding-bottom: 1px; }
        .c1 { width: 17%; } .c2 { width: 20%; } .c3 { width: 28%; text-align: right; } .c4 { width: 35%; text-align: right; }
        .desc { padding: 1px 0 4px; }
        .tot .row span:first-child { text-decoration: underline; font-weight: 700; }
        .tot .total { font-size: 13px; font-weight: 700; }
        .firma { margin-top: 34px; border-top: 1px solid #000; text-align: center; padding-top: 2px; }
        .nota { margin-top: 10px; }
      </style></head><body>
        <div class="emp">${this.esc(empresa)}${sucursal ? `(${this.esc(sucursal.toUpperCase())})` : ''}</div>
        ${direccion ? `<div class="center small">${this.esc(direccion)}</div>` : ''}
        ${telefono ? `<div class="center small">${this.esc(telefono)}</div>` : ''}
        ${rncEmpresa ? `<div class="center small">${this.esc(rncEmpresa)}</div>` : ''}
        <div class="titulo">ORDEN DE COMPRA</div>
        <div class="row"><span><b>No.</b> : <b>${this.esc(this.orden.codorden)}</b></span></div>
        <div class="row"><span><b>Fecha:</b> ${this.esc(this.formatearFecha(this.orden.fecorden))}</span><span>${this.esc(hora)}</span></div>
        <div class="sep"></div>
        <div class="lbl">Suplidor</div>
        <div class="b">${this.esc(this.orden.nomsuplidor)}</div>
        ${this.orden.rncsuplidor ? `<div>${this.esc(this.orden.rncsuplidor)}</div>` : ''}
        ${suplidor?.su_dirsupl ? `<div>${this.esc(suplidor.su_dirsupl)}</div>` : ''}
        <div class="row"><span>${this.esc(suplidor?.su_telsupl || '')}</span>
          <span class="b">CONDICION: ${this.esc(String(this.orden.condicionpago || '').toUpperCase())}</span></div>
        <div class="row"><span></span><span class="b">TRANSPORTE: ${this.esc(this.transporteTexto(this.orden.transporte).toUpperCase())}</span></div>
        <div class="sep"></div>
        <div class="cab"><span class="c1">CANT</span><span class="c2">UNIDAD</span><span class="c3">PRECIO</span><span class="c4">TOTAL</span></div>
        ${filas}
        <div class="sep"></div>
        <div class="tot">
          <div class="row"><span>Sub-Total</span><span>${this.dinero(subtotal)}</span></div>
          <div class="row"><span>Itbis</span><span>${this.dinero(itbis)}</span></div>
          <div class="row total"><span>Total</span><span>${this.dinero(total)}</span></div>
        </div>
        <div class="firma">Preparado por${this.usuarioTexto ? `: ${this.esc(this.usuarioTexto)}` : ''}</div>
        <div class="firma">Autorizado por</div>
        <div class="nota"><span class="lbl">Nota</span> ${this.esc(this.orden.observacion || '')}</div>
      </body></html>`;

    try {
      await this.printingService.printHtmlContent(html, 'ticket');
    } catch (error: any) {
      console.error('[OrdenCompra] Error imprimiendo', error);
      Swal.fire('Error', String(error?.message || 'No se pudo imprimir la orden.'), 'error');
    }
  }
}
