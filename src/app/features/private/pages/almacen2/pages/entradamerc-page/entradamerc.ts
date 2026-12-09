
import { Component, OnInit, AfterViewInit, ViewChild, ElementRef } from '@angular/core';
import { FormBuilder, FormGroup, FormArray, Validators, ValidatorFn, AbstractControl } from '@angular/forms';
import { ServicioContFactura } from 'src/app/core/services/mantenimientos/contfactura/contfactura.service';
import { ServicioSuplidor } from 'src/app/core/services/mantenimientos/suplidor/suplidor.service';
import { ServicioInventario } from 'src/app/core/services/mantenimientos/inventario/inventario.service';
import { ServicioProducto } from 'src/app/core/services/mantenimientos/producto/producto.service';
import { ServicioEntradamerc } from 'src/app/core/services/almacen/entradamerc/entradamerc.service';
import { ServiciodetEntradamerc } from 'src/app/core/services/almacen/detentradamerc/detentradamerc.service';
import { forkJoin, debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { of } from 'rxjs';
import { PrintingService } from 'src/app/core/services/utils/printing.service';
import { ServicioUsuario } from 'src/app/core/services/mantenimientos/usuario/usuario.service';
import { ServicioRnc } from 'src/app/core/services/mantenimientos/rnc/rnc.service';
import { ServicioOrdenCompra } from 'src/app/core/services/compras/orden-compra.service';
import Swal from 'sweetalert2';
declare var $: any;

export interface DetEntradaMerc {
  de_codEntr: string;
  de_codMerc: string;
  de_desMerc?: string;
  de_canEntr?: number; // Decimal in Prisma -> number in TS
  de_preMerc?: number;
  de_valEntr?: number;
  de_unidad?: string;
  de_cosMerc?: number;
  de_codSupl?: number;
  de_fecEntr?: Date | string;
  de_codEmpr?: string;
  de_codSucu?: number;
}

export interface EntradaMerc {
  me_codEntr: string;
  me_fecEntr?: Date | string;
  me_valEntr?: number;
  me_codSupl?: string;
  me_nomSupl?: string;
  me_facSupl?: string;
  me_fecSupl?: Date | string;
  me_status?: string;
  me_codVend?: string;
  me_nomVend?: string;
  imgfactura?: string;
  nota?: string;
  vendedor?: string;
  despachado?: string;
  chofer?: string;
  me_rncSupl?: number;
  me_ordencomp?: string;
  me_codEmpr?: string;
  me_codSucu?: number;
  detentradamerc: DetEntradaMerc[];
}

@Component({
  selector: 'app-entradamerc',
  templateUrl: './entradamerc.html',
  styleUrls: ['./entradamerc.css']
})
export class EntradaMercComponent implements OnInit, AfterViewInit {
  entradaForm: FormGroup;
  detalles: DetEntradaMerc[] = [];
  idSucursal: number = 1; // Default sucursal ID or retrieved from auth service
  suplidoresBusqueda: any[] = [];
  @ViewChild('inputRncSupl') inputRncSupl!: ElementRef<HTMLInputElement>;
  @ViewChild('inputNombreSupl') inputNombreSupl!: ElementRef<HTMLInputElement>;
  @ViewChild('inputCantidad') inputCantidad!: ElementRef<HTMLInputElement>;
  @ViewChild('inputCodigo') inputCodigo!: ElementRef<HTMLInputElement>;
  @ViewChild('inputDescripcion') inputDescripcion!: ElementRef<HTMLInputElement>;
  @ViewChild('inputPrecio') inputPrecio!: ElementRef<HTMLInputElement>;
  @ViewChild('inputPdfEntrada') inputPdfEntrada!: ElementRef<HTMLInputElement>;
  productosBusquedaCodigo: any[] = [];
  productosBusquedaDesc: any[] = [];
  productoCodigoSeleccionado = 0;
  productoDescripcionSeleccionado = 0;
  suplidorSeleccionado = 0;
  private busquedaCodigoSecuencia = 0;
  private busquedaDescripcionSecuencia = 0;
  private busquedaSuplidorSecuencia = 0;
  Toast = (Swal as any).mixin({
    toast: false,
    position: 'center',
    showConfirmButton: true,
    confirmButtonText: 'Aceptar',
    timer: undefined,
    timerProgressBar: false,
    allowOutsideClick: true,
    width: '36rem',
    customClass: {
      popup: 'shadow-lg',
      title: 'fs-4',
      htmlContainer: 'fs-6'
    }
  });
//   page = 1;
// limit = 10;
// totalPages = 0;
  noWhitespaceValidator: ValidatorFn = (control: AbstractControl) => {
    const v = (control.value ?? '').toString().trim();
    return v.length === 0 ? { whitespace: true } : null;
  };
  selectedProducto: any = null;
  canPrint: boolean = false;
  lastSavedEntrada: any = null;
  lastSavedDetalle: any[] = [];
  totalItems = 0;
  pageSize = 8;
  currentPage = 1;
  maxPagesToShow = 5;
  consultaForm!: FormGroup;
  entradamercList: any[] = [];
  tituloModalEntradamerc: string = '';
  entradaSeleccionada: any = null;
  detalleConsulta: any[] = [];
  archivoEntradaUrl: string | null = null;
  cargandoArchivoEntrada = false;
  private ultimoRncBuscado: string = '';
  archivoPdfEntrada: File | null = null;
  nombrePdfEntrada: string = '';
  entradaEditandoCodigo: string | null = null;
  /** Orden de compra validada en el campo "Orden Compra" (para ver sus productos). */
  ordenCompraCargada: string | null = null;

  constructor(
    private fb: FormBuilder,
    private servicioContFactura: ServicioContFactura,
    private servicioSuplidor: ServicioSuplidor,
    private servicioInventario: ServicioInventario,
    private servicioProducto: ServicioProducto,
    private servicioEntradamerc: ServicioEntradamerc,
    private servicioDetEntrada: ServiciodetEntradamerc,
    private printing: PrintingService,
    private servicioUsuario: ServicioUsuario,
    private servicioRnc: ServicioRnc,
    private servicioOrdenCompra: ServicioOrdenCompra
  ) {
    this.entradaForm = this.fb.group({
      me_codEntr: [{value: '', disabled: true}, Validators.required],
      me_fecEntr: [{ value: this.fechaHoy(), disabled: true }],
      me_codSupl: [''],
      me_nomSupl: ['', [Validators.required, this.noWhitespaceValidator]],
      me_facSupl: [''],
      me_ordencomp: [''],
      me_fecSupl: [new Date().toISOString().split('T')[0]],
      me_status: [''],
      me_codVend: [''],
      me_nomVend: [{ value: '', disabled: true }],
      imgfactura: [''],
      nota: [''],
      vendedor: [''],
      despachado: [''],
      chofer: [''],
      me_rncSupl: [null],
      // Detalles form inputs (para agregar uno a uno)
      det_codMerc: [''],
      det_desMerc: ['', [Validators.required, this.noWhitespaceValidator]],
      det_canEntr: [0, [Validators.required, Validators.min(0.01)]],
      det_preMerc: [0, [Validators.required, Validators.min(0)]]
    });
    this.consultaForm = this.fb.group({
      codigo: [''],
      nomcliente: [''],
      fecha: ['']
    });
    this.setupAutoBuscarConsulta();
  }

  buscarVendedorPorCodigo(event: Event): void {
    event.preventDefault();
    const codVendCtrl = this.entradaForm.get('me_codVend');
    const codVendRaw = (codVendCtrl?.value ?? '').toString().trim();
    if (!codVendRaw) {
      this.Toast.fire({ title: 'Codigo de vendedor invalido', icon: 'warning' });
      return;
    }
    this.servicioUsuario.buscarUsuarioPorCodigoVendedor(codVendRaw).subscribe({
      next: (res: any) => {
        const usuario = res?.data ?? null;
        const nombre = usuario?.nombreUsuario || usuario?.idUsuario || '';
        if (!nombre) {
          this.Toast.fire({ title: 'Vendedor no encontrado', icon: 'warning' });
          return;
        }
        this.entradaForm.patchValue({ me_nomVend: nombre });
        const target = event.target as HTMLElement;
        this.focusNextFrom(target);
      },
      error: () => {
        this.Toast.fire({ title: 'No se pudo buscar el vendedor', icon: 'error' });
      }
    });
  }

  ngOnInit(): void {
    // no generar el cÃ³digo de entrada automÃ¡ticamente al iniciar
  }

  ngAfterViewInit(): void {
    this.inputRncSupl?.nativeElement.focus();
  }

  private sucursalUsuario(): number {
    return Number(localStorage.getItem('idSucursal') || this.idSucursal || 1);
  }

  buscarRncSuplidor(event?: Event): void {
    event?.preventDefault();
    const rnc = String(this.entradaForm.get('me_rncSupl')?.value || '').replace(/\D/g, '').trim();

    if (!rnc) {
      this.ultimoRncBuscado = '';
      if (event) this.focusNext(event);
      return;
    }

    this.entradaForm.patchValue({ me_rncSupl: rnc }, { emitEvent: false });

    if (rnc.length !== 9 && rnc.length !== 11) {
      if (event) {
        this.Toast.fire({
          title: 'RNC invalido',
          text: 'El RNC debe tener 9 digitos o la cedula 11 digitos.',
          icon: 'warning'
        });
      }
      return;
    }

    if (!event && this.ultimoRncBuscado === rnc) return;
    this.ultimoRncBuscado = rnc;

    this.servicioRnc.buscarRncPorrncId(rnc).subscribe({
      next: (response: any) => {
        const row = this.extraerRncData(response);
        const razonSocial = String(row?.rason || row?.razon || row?.razon_social || '').trim();

        if (razonSocial) {
          this.entradaForm.patchValue({
            me_nomSupl: razonSocial.toUpperCase()
          });
          this.suplidoresBusqueda = [];
          if (event) this.focusNextFrom(event.target as HTMLElement);
          return;
        }

        if (event) {
          this.Toast.fire({
            title: 'RNC no encontrado',
            text: 'No se encontro razon social para ese RNC.',
            icon: 'info'
          });
        }
      },
      error: (err: any) => {
        console.error('Error consultando RNC suplidor:', err);
        if (event) {
          this.Toast.fire({
            title: 'No se pudo consultar el RNC',
            text: this.getErrorMessage(err),
            icon: 'error'
          });
        }
      }
    });
  }

  buscarSuplidor(force: boolean = false) {
    const nombre = (this.entradaForm.get('me_nomSupl')?.value || '').trim();
    const secuencia = ++this.busquedaSuplidorSecuencia;
    if (nombre && nombre.length > 0) {
      this.servicioSuplidor.buscarporNombre(nombre).subscribe({
        next: (response: any) => {
          if (secuencia !== this.busquedaSuplidorSecuencia) return;
          if (response && response.data) {
            this.suplidoresBusqueda = response.data;
            this.suplidorSeleccionado = 0;
          } else {
            this.suplidoresBusqueda = [];
          }
        },
        error: () => {
          this.suplidoresBusqueda = [];
        }
      });
    } else {
      this.suplidoresBusqueda = [];
    }
  }

  onNombreSuplidorInput(event: Event): void {
    // Si el usuario cambia el nombre manualmente, ya no se debe conservar el
    // código de un suplidor seleccionado anteriormente.
    this.entradaForm.patchValue({ me_codSupl: '' }, { emitEvent: false });
    this.toUpper('me_nomSupl', event);
    this.buscarSuplidor();
  }

  seleccionarSuplidor(suplidor: any) {
    this.entradaForm.patchValue({
      me_codSupl: suplidor.su_codSupl,
      me_nomSupl: suplidor.su_nomSupl,
      me_rncSupl: suplidor.su_rncSupl
    });
    this.suplidoresBusqueda = [];
    this.suplidorSeleccionado = 0;
  }

  onEnter(event: Event) {
    event.preventDefault();
    this.buscarSuplidor(true);
  }

  onKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' && this.suplidoresBusqueda.length) {
      event.preventDefault();
      this.suplidorSeleccionado = Math.min(this.suplidorSeleccionado + 1, this.suplidoresBusqueda.length - 1);
      return;
    }
    if (event.key === 'ArrowUp' && this.suplidoresBusqueda.length) {
      event.preventDefault();
      this.suplidorSeleccionado = Math.max(this.suplidorSeleccionado - 1, 0);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const nombreCtrl = this.entradaForm.get('me_nomSupl');
      const nombre = ((nombreCtrl?.value || '') as string).trim();
      if (nombre.length === 0) {
        this.suplidoresBusqueda = [];
        this.Toast.fire({ title: 'Nombre de suplidor no puede estar en blanco', icon: 'warning' });
        this.inputNombreSupl?.nativeElement.focus();
        return;
      }
      const suplidorVisible = this.suplidoresBusqueda[this.suplidorSeleccionado];
      if (suplidorVisible) {
        this.seleccionarSuplidor(suplidorVisible);
        this.focusNextFrom(this.inputNombreSupl?.nativeElement || null);
        return;
      }
      // Si la búsqueda progresiva aún no respondió, resolver con este mismo Enter.
      this.servicioSuplidor.buscarporNombre(nombre).subscribe({
        next: (response: any) => {
          const lista = Array.isArray(response?.data) ? response.data : [];
          if (lista.length > 0) {
            const exacto = lista.find(
              (s: any) => String(s.su_nomSupl || '').trim().toLowerCase() === nombre.toLowerCase(),
            );
            this.seleccionarSuplidor(exacto || lista[0]);
          } else {
            this.suplidoresBusqueda = [];
          }
          this.focusNextFrom(this.inputNombreSupl?.nativeElement || null);
        },
        error: () => {
          this.suplidoresBusqueda = [];
          this.focusNextFrom(this.inputNombreSupl?.nativeElement || null);
        },
      });
    }
  }

  cargarSecuenciaEntrada() {
    const sucursalId = Number(localStorage.getItem('idSucursal') ?? this.idSucursal ?? 1);
    this.servicioContFactura.buscarPorSucursal(sucursalId).subscribe({
      next: (response: any) => {
        if (response && response.data && response.data.length > 0) {
          const contador = response.data[0];
          const siguienteNumero = (contador.contentrada || 0) + 1;
          const codigoGenerado = this.generarCodigoEntrada(sucursalId, siguienteNumero);
          
          this.entradaForm.patchValue({
            me_codEntr: codigoGenerado
          });
        }
      },
      error: (err: any) => {
        console.error('Error al cargar secuencia de entrada:', err);
      }
    });
  }

  generarCodigoEntrada(sucursal: number, numero: number): string {
    const anio = new Date().getFullYear().toString();
    const sucStrFull = String(sucursal);
    const sucStr = sucStrFull.length > 2 ? sucStrFull.slice(-2) : sucStrFull.padStart(2, '0');
    const seqStr = String(numero).padStart(4, '0');
    return `${anio}${sucStr}${seqStr}`;
  }

  agregarDetalle() {
    if (this.entradaForm.get('det_desMerc')?.invalid || this.entradaForm.get('det_canEntr')?.invalid || this.entradaForm.get('det_preMerc')?.invalid) {
      this.Toast.fire({ title: 'Descripción no puede estar vacía. Cantidad debe ser mayor que 0 y Precio puede ser 0.', icon: 'warning' });
      if (this.entradaForm.get('det_desMerc')?.invalid) {
        this.inputDescripcion?.nativeElement.focus();
      } else if (this.entradaForm.get('det_canEntr')?.invalid) {
        this.inputCantidad?.nativeElement.focus();
      } else {
        this.inputPrecio?.nativeElement.focus();
      }
      return;
    }
    const detalle: DetEntradaMerc = {
      de_codEntr: this.entradaForm.get('me_codEntr')?.value,
      de_codMerc: this.entradaForm.get('det_codMerc')?.value,
      de_desMerc: this.entradaForm.get('det_desMerc')?.value,
      de_canEntr: Number(this.entradaForm.get('det_canEntr')?.value),
      de_preMerc: Number(this.entradaForm.get('det_preMerc')?.value),
      de_valEntr: Number(this.entradaForm.get('det_canEntr')?.value) * Number(this.entradaForm.get('det_preMerc')?.value),
      de_unidad: String(this.selectedProducto?.in_unidad ?? '').trim()
    };

    if (detalle.de_codMerc) {
      const codigo = String(detalle.de_codMerc).trim();
      const indiceExistente = this.detalles.findIndex(
        (item) => String(item.de_codMerc || '').trim() === codigo,
      );

      if (indiceExistente >= 0) {
        const existente = this.detalles[indiceExistente];
        const cantidad = Number(existente.de_canEntr || 0) + Number(detalle.de_canEntr || 0);
        const valor = Number(existente.de_valEntr || 0) + Number(detalle.de_valEntr || 0);
        const actualizado: DetEntradaMerc = {
          ...existente,
          ...detalle,
          de_canEntr: cantidad,
          de_preMerc: cantidad > 0 ? valor / cantidad : Number(detalle.de_preMerc || 0),
          de_valEntr: valor,
        };
        this.detalles.splice(indiceExistente, 1);
        this.detalles.unshift(actualizado);
      } else {
        this.detalles.unshift(detalle);
      }
      // Limpiar campos de detalle
      this.entradaForm.patchValue({
        det_codMerc: '',
        det_desMerc: '',
        det_canEntr: 0,
        det_preMerc: 0
      });
      this.entradaForm.get('det_codMerc')?.enable();
      this.entradaForm.get('det_desMerc')?.enable();
      this.inputCodigo?.nativeElement.focus();
    }
  }

async guardarEntrada() {
  // La orden de compra indicada no puede estar anulada ni recibida en otra entrada.
  if (!(await this.verificarOrdenCompra(true))) return;

  /* =====================================================
     1ï¸âƒ£ VALIDACIONES BÃSICAS
  ===================================================== */
  if (!this.detalles.length) {
    this.Toast.fire({
      title: 'Debe agregar al menos un producto',
      icon: 'warning'
    });
    this.inputCodigo?.nativeElement.focus();
    return;
  }

  const meNomSupl = String(this.entradaForm.get('me_nomSupl')?.value || '').trim();
  if (!meNomSupl) {
    this.Toast.fire({
      title: 'El nombre del suplidor es obligatorio',
      icon: 'warning'
    });
    this.inputNombreSupl?.nativeElement.focus();
    return;
  }

  /* =====================================================
     2ï¸âƒ£ ARMAR CABECERA
  ===================================================== */
  const formValue = this.entradaForm.getRawValue();

  const sucursalId = this.sucursalUsuario();
  const empresaCod = String(localStorage.getItem('codigoempresa') || '').trim();

    const entradamercancias = {
    me_codEntr: this.entradaEditandoCodigo || null,
    me_fecEntr: this.toIsoDate(formValue.me_fecEntr),
    me_valEntr: this.calcularTotal(),
    me_codSupl: String(formValue.me_codSupl ?? '').trim() || null,
    me_nomSupl: formValue.me_nomSupl,
    me_facSupl: formValue.me_facSupl,
    me_ordencomp: formValue.me_ordencomp,
    me_fecSupl: this.toIsoDate(formValue.me_fecSupl),
    me_status: formValue.me_status,
    me_codVend: formValue.me_codVend,
    me_nomVend: formValue.me_nomVend,
    imgfactura: formValue.imgfactura,
    archivoPdfEntrada: this.archivoPdfEntrada,
    nota: formValue.nota,
    vendedor: formValue.vendedor,
    despachado: formValue.despachado,
    chofer: formValue.chofer,
    me_rncSupl: this.toIntOrNull(formValue.me_rncSupl),
    me_codSucu: sucursalId,
    me_codEmpr: empresaCod
  };

  /* =====================================================
     3ï¸âƒ£ ARMAR DETALLE
  ===================================================== */
  const detalle = this.detalles.map(d => ({
    producto: {
      in_codmerc: d.de_codMerc,
      in_desmerc: d.de_desMerc || '',
      in_unidad: String(d.de_unidad ?? '').trim()
    },
    cantidad: Number(d.de_canEntr || 0),
    precio: Number(d.de_preMerc || 0),
    total: Number(d.de_valEntr || 0)
  }));

  /* =====================================================
     4ï¸âƒ£ VALIDAR PRODUCTOS EN CATÃLOGO
  ===================================================== */
  const codigos = [...new Set(detalle.map(d => d.producto.in_codmerc))];

  forkJoin(codigos.map(c => this.servicioProducto.buscarProductosPorCodigo(c)))
    .subscribe({
      next: (resp) => {

        const faltantes: string[] = [];

        resp.forEach((r: any, i: number) => {
          const data = Array.isArray(r?.data) ? r.data : [];
          if (!data.length) faltantes.push(codigos[i]);
        });

        if (faltantes.length) {
          this.Toast.fire({
            title: `Productos no encontrados: ${faltantes.join(', ')}`,
            icon: 'error'
          });
          return;
        }

        /* =====================================================
           5ï¸âƒ£ GUARDAR EN BACKEND
        ===================================================== */
        const guardar$ = this.entradaEditandoCodigo
          ? this.servicioEntradamerc.editarEntradamerc(this.entradaEditandoCodigo, { entradamercancias, detalle } as any)
          : this.servicioEntradamerc.guardarEntradamerc({ entradamercancias, detalle });

        guardar$
          .subscribe({
            next: (res: any) => {

              const codigoGenerado = this.entradaEditandoCodigo || res?.data?.nuevoCodigo;

              if (!codigoGenerado) {
                this.Toast.fire({
                  title: 'No se recibio el codigo de entrada',
                  icon: 'warning'
                });
                return;
              }

              /* =====================================================
                 6ï¸âƒ£ MOSTRAR CÃ“DIGO EN FRONTEND
              ===================================================== */
              this.entradaForm.patchValue({
                me_codEntr: codigoGenerado,
                imgfactura: res?.data?.entrada?.imgfactura || res?.data?.entrada?.IMGFACTURA || formValue.imgfactura
              });

              /* =====================================================
                 7ï¸âƒ£ PREPARAR IMPRESIÃ“N
              ===================================================== */
              this.canPrint = true;

              this.lastSavedEntrada = {
                ...entradamercancias,
                ...(res?.data?.entrada || {}),
                me_codEntr: codigoGenerado
              };

              this.lastSavedDetalle = detalle;

              const avisoArchivo = String(res?.data?.avisoArchivo || '').trim();
              this.Toast.fire({
                title: this.entradaEditandoCodigo ? 'Entrada actualizada correctamente' : 'Entrada guardada correctamente',
                text: avisoArchivo || undefined,
                icon: avisoArchivo ? 'warning' : 'success'
              });
              this.entradaEditandoCodigo = null;
            },
            error: (err: any) => {
              console.error('Error guardando entrada en Supabase:', err);
              this.Toast.fire({
                title: 'Error guardando la entrada',
                text: this.getErrorMessage(err),
                icon: 'error'
              });
            }
          });
      },
      error: (err: any) => {
        console.error('Error validando productos:', err);
        this.Toast.fire({
          title: 'Error validando productos',
          text: this.getErrorMessage(err),
          icon: 'error'
        });
      }
    });
}

  calcularTotal(): number {
    return this.detalles.reduce((acc, curr) => acc + (curr.de_valEntr || 0), 0);
  }

  eliminarDetalle(index: number) {
    this.detalles.splice(index, 1);
  }
 
  editarDetalle(index: number) {
    const item = this.detalles[index];
    if (!item) return;
    this.entradaForm.patchValue({
      det_codMerc: item.de_codMerc,
      det_desMerc: item.de_desMerc || '',
      det_canEntr: item.de_canEntr || 0,
      det_preMerc: item.de_preMerc || 0
    });
    this.entradaForm.get('det_codMerc')?.disable();
    this.entradaForm.get('det_desMerc')?.disable();
    this.detalles.splice(index, 1);
    this.inputCantidad?.nativeElement.focus();
  }

  private getFocusableElements(): HTMLElement[] {
    return Array.from(
      document.querySelectorAll<HTMLElement>('input.enter-next, textarea.enter-next, select.enter-next, button.enter-next'),
    ).filter((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement;
      const soloLectura = 'readOnly' in control && Boolean((control as HTMLInputElement | HTMLTextAreaElement).readOnly);
      return !control.disabled && !soloLectura && element.offsetParent !== null;
    });
  }

  seleccionarContenido(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    if (!input) return;
    setTimeout(() => input.select(), 0);
  }

  /** El boton de productos solo aplica a la orden validada que sigue escrita en el campo. */
  get puedeVerProductosOrden(): boolean {
    const actual = String(this.entradaForm.get('me_ordencomp')?.value || '').trim().toUpperCase();
    return !!this.ordenCompraCargada && actual === this.ordenCompraCargada;
  }

  /**
   * Muestra los productos de la orden de compra (pedido, recibido y pendiente)
   * para seleccionarlos y agregarlos a la entrada.
   */
  async verProductosOrdenCompra(): Promise<void> {
    if (!this.puedeVerProductosOrden && !(await this.verificarOrdenCompra(true))) return;
    const codigo = this.ordenCompraCargada;
    if (!codigo) return;

    let lineas: any[] = [];
    try {
      const [datos, recepcion] = await Promise.all([
        firstValueFrom(this.servicioOrdenCompra.obtener(codigo)),
        this.servicioOrdenCompra.recepcion(codigo).catch(() => null),
      ]);
      const recibidoPorLinea = new Map<number, number>();
      for (const r of recepcion?.lineas || []) recibidoPorLinea.set(Number(r.linea), Number(r.recibido) || 0);
      lineas = (datos?.detalles || []).map((d: any) => {
        const cantidad = Number(d.cantidad) || 0;
        const recibido = recibidoPorLinea.get(Number(d.linea)) || 0;
        return {
          codigo: String(d.codproducto || '').trim(),
          descripcion: String(d.descripcion || '').trim(),
          cantidad,
          recibido,
          pendiente: Math.max(Math.round((cantidad - recibido) * 100) / 100, 0),
          costo: Number(d.costo) || 0,
        };
      });
    } catch (error: any) {
      Swal.fire('Error', String(error?.message || 'No se pudieron cargar los productos de la orden.'), 'error');
      return;
    }
    if (!lineas.length) {
      Swal.fire('Sin productos', `La orden ${codigo} no tiene productos.`, 'info');
      return;
    }

    const esc = (v: any) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const num = (v: number) => new Intl.NumberFormat('es-DO', { maximumFractionDigits: 2 }).format(v);
    const filas = lineas
      .map((l, i) => {
        const sinCodigo = !l.codigo;
        const completo = l.pendiente <= 0;
        const marcar = !sinCodigo && !completo;
        return `<tr class="${sinCodigo || completo ? 'text-muted' : ''}">
          <td class="text-center"><input type="checkbox" class="form-check-input oc-sel" data-i="${i}" ${marcar ? 'checked' : ''} ${sinCodigo ? 'disabled' : ''}></td>
          <td>${esc(l.codigo) || '<i>Sin código</i>'}</td>
          <td>${esc(l.descripcion)}</td>
          <td class="text-end">${num(l.cantidad)}</td>
          <td class="text-end">${num(l.recibido)}</td>
          <td class="text-end fw-bold">${num(l.pendiente)}</td>
          <td><input type="number" min="0" step="0.01" class="form-control form-control-sm text-end oc-cant" data-i="${i}" value="${l.pendiente}" ${sinCodigo ? 'disabled' : ''}></td>
          <td><input type="number" min="0" step="0.01" class="form-control form-control-sm text-end oc-costo" data-i="${i}" value="${l.costo}" ${sinCodigo ? 'disabled' : ''}></td>
        </tr>`;
      })
      .join('');

    const r = await Swal.fire({
      title: `Productos de la orden ${esc(codigo)}`,
      width: 1000,
      html: `
        <div class="text-start small">
          <div class="mb-2 text-muted">Marque los productos que llegaron en esta entrada y ajuste la cantidad recibida.
            Los productos sin código no se pueden agregar.</div>
          <div class="table-responsive" style="max-height:420px;overflow:auto">
            <table class="table table-sm table-bordered align-middle mb-0">
              <thead class="table-light" style="position:sticky;top:0">
                <tr>
                  <th class="text-center"><input type="checkbox" class="form-check-input" id="ocSelTodos"></th>
                  <th>Código</th><th>Descripción</th>
                  <th class="text-end">Pedido</th><th class="text-end">Recibido</th><th class="text-end">Pendiente</th>
                  <th style="width:110px">Cant. a recibir</th><th style="width:110px">Costo</th>
                </tr>
              </thead>
              <tbody>${filas}</tbody>
            </table>
          </div>
        </div>`,
      showCancelButton: true,
      confirmButtonText: 'Agregar a la entrada',
      cancelButtonText: 'Cancelar',
      reverseButtons: true,
      didOpen: () => {
        const popup = Swal.getPopup();
        const todos = popup?.querySelector('#ocSelTodos') as HTMLInputElement | null;
        todos?.addEventListener('change', () => {
          popup?.querySelectorAll<HTMLInputElement>('.oc-sel:not(:disabled)').forEach((c) => (c.checked = todos.checked));
        });
        // Al escribir una cantidad se marca la fila.
        popup?.querySelectorAll<HTMLInputElement>('.oc-cant').forEach((inp) =>
          inp.addEventListener('input', () => {
            const sel = popup.querySelector<HTMLInputElement>(`.oc-sel[data-i="${inp.dataset['i']}"]`);
            if (sel && !sel.disabled) sel.checked = Number(inp.value) > 0;
          }),
        );
      },
      preConfirm: () => {
        const popup = Swal.getPopup();
        const elegidos: { i: number; cantidad: number; costo: number }[] = [];
        popup?.querySelectorAll<HTMLInputElement>('.oc-sel:checked').forEach((c) => {
          const i = Number(c.dataset['i']);
          const cantidad = Number((popup.querySelector(`.oc-cant[data-i="${i}"]`) as HTMLInputElement)?.value) || 0;
          const costo = Number((popup.querySelector(`.oc-costo[data-i="${i}"]`) as HTMLInputElement)?.value) || 0;
          elegidos.push({ i, cantidad, costo });
        });
        if (!elegidos.length) {
          Swal.showValidationMessage('Seleccione al menos un producto.');
          return false;
        }
        if (elegidos.some((e) => e.cantidad <= 0)) {
          Swal.showValidationMessage('La cantidad a recibir debe ser mayor que 0.');
          return false;
        }
        return elegidos;
      },
    });
    if (!r.isConfirmed || !Array.isArray(r.value)) return;

    // Unidad del producto desde el catalogo (si existe).
    const elegidos = r.value as { i: number; cantidad: number; costo: number }[];
    const unidades = new Map<string, string>();
    await Promise.all(
      elegidos.map(async (e) => {
        const cod = lineas[e.i].codigo;
        try {
          const resp: any = await firstValueFrom(this.servicioProducto.buscarProductosPorCodigo(cod));
          const p = Array.isArray(resp?.data) ? resp.data[0] : resp?.data;
          unidades.set(cod, String(p?.in_unidad ?? '').trim());
        } catch {
          unidades.set(cod, '');
        }
      }),
    );

    for (const e of elegidos) {
      const l = lineas[e.i];
      const detalle: DetEntradaMerc = {
        de_codEntr: this.entradaForm.get('me_codEntr')?.value,
        de_codMerc: l.codigo,
        de_desMerc: l.descripcion,
        de_canEntr: e.cantidad,
        de_preMerc: e.costo,
        de_valEntr: Math.round(e.cantidad * e.costo * 100) / 100,
        de_unidad: unidades.get(l.codigo) || '',
      };
      const idx = this.detalles.findIndex((d) => String(d.de_codMerc || '').trim() === l.codigo);
      if (idx >= 0) {
        const existente = this.detalles[idx];
        const cantidad = Number(existente.de_canEntr || 0) + e.cantidad;
        const valor = Number(existente.de_valEntr || 0) + Number(detalle.de_valEntr || 0);
        this.detalles.splice(idx, 1);
        this.detalles.unshift({
          ...existente,
          de_canEntr: cantidad,
          de_preMerc: cantidad > 0 ? valor / cantidad : e.costo,
          de_valEntr: valor,
        });
      } else {
        this.detalles.unshift(detalle);
      }
    }
    this.Toast.fire({ title: `${elegidos.length} producto(s) agregados de la orden ${codigo}`, icon: 'success' });
  }

  /** Enter en "Orden Compra": valida la orden y pasa al siguiente campo. */
  async onEnterOrdenCompra(event: Event): Promise<void> {
    event.preventDefault();
    const ok = await this.verificarOrdenCompra(true);
    if (ok) this.focusNextFrom(event.target as HTMLElement);
  }

  /**
   * Verifica la orden de compra escrita en la entrada. Al guardar la entrada,
   * la base de datos recalcula la orden: Recibida parcial o Recibida (completa).
   * Devuelve false si la orden esta anulada o ya fue recibida completa.
   */
  async verificarOrdenCompra(mostrarAvisos: boolean): Promise<boolean> {
    const control = this.entradaForm.get('me_ordencomp');
    const codigo = String(control?.value || '').trim().toUpperCase();
    this.ordenCompraCargada = null;
    if (!codigo) return true;
    if (control && control.value !== codigo) control.setValue(codigo, { emitEvent: false });

    let resultado: any = null;
    try {
      resultado = await firstValueFrom(this.servicioOrdenCompra.obtener(codigo));
    } catch {
      return true; // Sin acceso a ordenes de compra: se guarda como referencia.
    }
    const orden: any = resultado?.orden;
    if (!orden) {
      if (mostrarAvisos) {
        this.Toast.fire({
          title: `No existe la orden de compra ${codigo}`,
          text: 'Se guardará solo como referencia.',
          icon: 'info',
        });
      }
      return true;
    }

    const status = String(orden.status || '').toUpperCase();
    if (status === 'A') {
      if (mostrarAvisos) await Swal.fire('Orden anulada', `La orden de compra ${codigo} está anulada.`, 'warning');
      return false;
    }
    // Una orden puede recibirse en varias entradas (partidas): solo se bloquea
    // cuando ya se recibio completa. Al editar una entrada existente se permite.
    if (status === 'R' && !this.entradaEditandoCodigo) {
      if (mostrarAvisos) await Swal.fire(
        'Orden ya recibida',
        `La orden de compra ${codigo} ya fue recibida completa.`,
        'warning',
      );
      return false;
    }
    if (status === 'E' && mostrarAvisos) {
      this.Toast.fire({
        title: `Orden ${codigo} recibida parcialmente`,
        text: 'Esta entrada se sumará a lo ya recibido.',
        icon: 'info',
      });
    }

    this.ordenCompraCargada = codigo;

    // Sin suplidor escrito: se toma el de la orden.
    const nombre = String(this.entradaForm.get('me_nomSupl')?.value || '').trim();
    if (!nombre && orden.nomsuplidor) {
      this.entradaForm.patchValue({
        me_nomSupl: String(orden.nomsuplidor).toUpperCase(),
        me_codSupl: orden.codsuplidor ? String(orden.codsuplidor) : this.entradaForm.get('me_codSupl')?.value,
        me_rncSupl: orden.rncsuplidor || this.entradaForm.get('me_rncSupl')?.value,
      });
    }
    return true;
  }

  focusNext(event: Event) {
    event.preventDefault();
    const current = event.target as HTMLElement;
    const elements = this.getFocusableElements();
    const idx = elements.indexOf(current);
    if (idx >= 0 && idx + 1 < elements.length) {
      elements[idx + 1].focus();
    }
  }

  private focusNextFrom(el: HTMLElement | null) {
    const elements = this.getFocusableElements();
    if (!el) return;
    const idx = elements.indexOf(el);
    if (idx >= 0 && idx + 1 < elements.length) {
      elements[idx + 1].focus();
    }
  }

  onKeyDownCodigo(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' && this.productosBusquedaCodigo.length) {
      event.preventDefault();
      this.productoCodigoSeleccionado = Math.min(
        this.productoCodigoSeleccionado + 1,
        this.productosBusquedaCodigo.length - 1,
      );
      return;
    }
    if (event.key === 'ArrowUp' && this.productosBusquedaCodigo.length) {
      event.preventDefault();
      this.productoCodigoSeleccionado = Math.max(this.productoCodigoSeleccionado - 1, 0);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const codigo = (this.entradaForm.get('det_codMerc')?.value || '').trim();
      if (codigo.length === 0) {
        this.productosBusquedaCodigo = [];
        this.entradaForm.get('det_desMerc')?.enable();
        this.focusNext(event);
        return;
      }
      const seleccionado = this.productosBusquedaCodigo[this.productoCodigoSeleccionado];
      if (seleccionado) {
        this.seleccionarProducto(seleccionado, 'codigo');
        return;
      }
      this.servicioProducto.buscarProductosPorCodigo(codigo).subscribe({
        next: (response: any) => {
          const lista = (response && response.data) ? response.data : [];
          this.productosBusquedaCodigo = lista;
          if (lista.length === 0) {
            this.Toast.fire({ title: 'Codigo no encontrado', icon: 'warning' });
            this.entradaForm.get('det_desMerc')?.enable();
            this.inputCodigo?.nativeElement.focus();
            return;
          }
          this.productoCodigoSeleccionado = 0;
          this.seleccionarProducto(lista[0], 'codigo');
        },
        error: () => {
          this.productosBusquedaCodigo = [];
          this.Toast.fire({ title: 'No se pudo buscar el producto por codigo', icon: 'error' });
          this.inputCodigo?.nativeElement.focus();
        }
      });
    }
  }

  onKeyDownDescripcion(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' && this.productosBusquedaDesc.length) {
      event.preventDefault();
      this.productoDescripcionSeleccionado = Math.min(
        this.productoDescripcionSeleccionado + 1,
        this.productosBusquedaDesc.length - 1,
      );
      return;
    }
    if (event.key === 'ArrowUp' && this.productosBusquedaDesc.length) {
      event.preventDefault();
      this.productoDescripcionSeleccionado = Math.max(this.productoDescripcionSeleccionado - 1, 0);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const desc = (this.entradaForm.get('det_desMerc')?.value || '').trim();
      if (desc.length === 0) {
        this.productosBusquedaDesc = [];
        this.focusNext(event);
        return;
      }
      const seleccionado = this.productosBusquedaDesc[this.productoDescripcionSeleccionado];
      if (seleccionado) {
        this.seleccionarProducto(seleccionado, 'descripcion');
        return;
      }
      this.servicioProducto.buscarProductosPorDescripcion(desc).subscribe({
        next: (response: any) => {
          const lista = (response && response.data) ? response.data : [];
          this.productosBusquedaDesc = lista;
          if (lista.length > 0) {
            this.productoDescripcionSeleccionado = 0;
            this.seleccionarProducto(lista[0], 'descripcion');
          }
        },
        error: () => {
          this.productosBusquedaDesc = [];
          this.focusNext(event);
        }
      });
    }
  }

  buscarProductoPorCodigo() {
    const codigo = (this.entradaForm.get('det_codMerc')?.value || '').trim();
    const secuencia = ++this.busquedaCodigoSecuencia;
    if (codigo.length > 0) {
      this.servicioProducto.buscarProductosPorCodigo(codigo).subscribe({
        next: (response: any) => {
          if (secuencia !== this.busquedaCodigoSecuencia) return;
          const lista = (response && response.data) ? response.data : [];
          this.productosBusquedaCodigo = lista;
          this.productoCodigoSeleccionado = 0;
        },
        error: () => {
          this.productosBusquedaCodigo = [];
        }
      });
    } else {
      this.productosBusquedaCodigo = [];
      this.entradaForm.get('det_desMerc')?.enable();
    }
  }

  buscarProductoPorDescripcion() {
    const desc = (this.entradaForm.get('det_desMerc')?.value || '').trim();
    const secuencia = ++this.busquedaDescripcionSecuencia;
    if (desc.length > 0) {
      this.servicioProducto.buscarProductosPorDescripcion(desc).subscribe({
        next: (response: any) => {
          if (secuencia !== this.busquedaDescripcionSecuencia) return;
          const lista = (response && response.data) ? response.data : [];
          this.productosBusquedaDesc = lista;
          this.productoDescripcionSeleccionado = 0;
        },
        error: () => {
          this.productosBusquedaDesc = [];
        }
      });
    } else {
      this.productosBusquedaDesc = [];
    }
  }

  seleccionarProducto(producto: any, source: 'codigo' | 'descripcion' = 'codigo') {
    this.entradaForm.patchValue({
      det_codMerc: producto.in_codmerc,
      det_desMerc: producto.in_desmerc,
      det_preMerc: Number(producto.in_premerc || 0)
    });
    this.selectedProducto = producto;
    this.productosBusquedaCodigo = [];
    this.productosBusquedaDesc = [];
    this.productoCodigoSeleccionado = 0;
    this.productoDescripcionSeleccionado = 0;
    if (source === 'codigo') {
      this.entradaForm.get('det_desMerc')?.disable();
    }
    this.inputCantidad?.nativeElement.focus();
  }
 
  onEnterPrecio(event: Event) {
    event.preventDefault();
    this.agregarDetalle();
  }

  filasVaciasDetalle(): number[] {
    return Array.from({ length: Math.max(0, 9 - this.detalles.length) }, (_, index) => index);
  }
 
  private toIsoDate(d: string | Date | null | undefined): string | null {
    if (!d) return null;
    const date = typeof d === 'string' ? new Date(d) : new Date(d);
    return isNaN(date.getTime()) ? null : date.toISOString();
  }
 
  private toIntOrNull(v: any): number | null {
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    const i = Math.trunc(n);
    if (i !== n) return null;
    if (i < -2147483648 || i > 2147483647) return null;
    return i;
  }

  private getErrorMessage(err: any): string {
    const raw =
      err?.message ||
      err?.error?.message ||
      err?.details ||
      err?.hint ||
      (typeof err === 'string' ? err : '');
    const msg = String(raw || '').trim();
    return msg || 'Revise la conexion con Supabase y las columnas de la tabla entradamerc.';
  }

  private fechaHoy(): string {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  private extraerRncData(response: any): any {
    const data = response?.data;
    if (Array.isArray(data)) return data[0] || null;
    if (Array.isArray(data?.data)) return data.data[0] || null;
    return data || null;
  }

  refrescarFormulario() {
    this.canPrint = false;
    this.entradaEditandoCodigo = null;
    this.lastSavedEntrada = null;
    this.lastSavedDetalle = [];
    this.detalles = [];
    this.suplidoresBusqueda = [];
    this.productosBusquedaCodigo = [];
    this.productosBusquedaDesc = [];
    this.selectedProducto = null;
    this.ultimoRncBuscado = '';
    this.archivoPdfEntrada = null;
    this.nombrePdfEntrada = '';
    if (this.inputPdfEntrada?.nativeElement) {
      this.inputPdfEntrada.nativeElement.value = '';
    }
    this.entradaForm.reset({
      me_codEntr: '',
      me_fecEntr: this.fechaHoy(),
      me_codSupl: '',
      me_nomSupl: '',
      me_facSupl: '',
      me_ordencomp: '',
      me_fecSupl: new Date().toISOString().split('T')[0],
      me_status: '',
      me_codVend: '',
      me_nomVend: '',
      imgfactura: '',
      nota: '',
      vendedor: '',
      despachado: '',
      chofer: '',
      me_rncSupl: null,
      det_codMerc: '',
      det_desMerc: '',
      det_canEntr: 0,
      det_preMerc: 0
    });
    this.entradaForm.get('me_codEntr')?.disable();
    this.entradaForm.get('me_fecEntr')?.disable();
    this.entradaForm.get('det_codMerc')?.enable();
    this.entradaForm.get('det_desMerc')?.enable();
    this.inputRncSupl?.nativeElement.focus();
  }

  imprimirEntrada() {
    if (!this.canPrint || !this.lastSavedEntrada) {
      this.Toast.fire({ title: 'No hay entrada para imprimir', icon: 'warning' });
      return;
    }
    const codigo = this.lastSavedEntrada?.me_codEntr || this.lastSavedEntrada?.me_codentr || '';
    if (codigo) {
      this.servicioEntradamerc.buscarEntradamerc(1, 1, codigo).subscribe((resp: any) => {
        const arr = Array.isArray(resp?.data) ? resp.data : (Array.isArray(resp) ? resp : []);
        const header = arr.length > 0 ? this.normalizarEntradaParaImpresion(arr[0]) : this.lastSavedEntrada;
        header.me_codEntr = String(arr[0]?.me_codEntr ?? arr[0]?.me_codentr ?? codigo);
        this.servicioEntradamerc.buscarEntradamercDetalle(codigo).subscribe({
          next: (dres: any) => {
            const raw = Array.isArray(dres?.data) ? dres.data : (Array.isArray(dres) ? dres : []);
            const items = raw.map((d: any) => ({
              de_codMerc: d.dc_codmerc ?? d.de_codMerc ?? d.in_codmerc ?? '',
              de_desMerc: d.dc_descrip ?? d.de_desMerc ?? d.in_desmerc ?? '',
              de_canEntr: Number(d.dc_cantidad ?? d.de_canEntr ?? 0),
              de_preMerc: Number(d.dc_precio ?? d.de_preMerc ?? 0),
              de_valEntr: Number(d.dc_total ?? d.de_valEntr ?? 0)
            }));
            this.printing.imprimirEntrada80mm(header, items);
              this.refrescarFormulario();
          },
          error: () => {
            this.printing.imprimirEntrada80mm(header, this.lastSavedDetalle || []);
              this.refrescarFormulario();
          }
        });
      }, () => {
        this.servicioEntradamerc.buscarEntradamercDetalle(codigo).subscribe({
          next: (dres: any) => {
            const raw = Array.isArray(dres?.data) ? dres.data : (Array.isArray(dres) ? dres : []);
            const items = raw.map((d: any) => ({
              de_codMerc: d.dc_codmerc ?? d.de_codMerc ?? d.in_codmerc ?? '',
              de_desMerc: d.dc_descrip ?? d.de_desMerc ?? d.in_desmerc ?? '',
              de_canEntr: Number(d.dc_cantidad ?? d.de_canEntr ?? 0),
              de_preMerc: Number(d.dc_precio ?? d.de_preMerc ?? 0),
              de_valEntr: Number(d.dc_total ?? d.de_valEntr ?? 0)
            }));
            this.printing.imprimirEntrada80mm(this.lastSavedEntrada, items);
              this.refrescarFormulario();
          },
          error: () => {
            this.printing.imprimirEntrada80mm(this.lastSavedEntrada, this.lastSavedDetalle);
              this.refrescarFormulario();
          }
        });
      });
    } else {
      this.printing.imprimirEntrada80mm(this.lastSavedEntrada, this.lastSavedDetalle);
        this.refrescarFormulario();
    }
  }

  private refrescarPantalla() {
    this.canPrint = false;
    this.lastSavedEntrada = null;
    this.lastSavedDetalle = [];
    this.selectedProducto = null;
    this.archivoPdfEntrada = null;
    this.nombrePdfEntrada = '';
    if (this.inputPdfEntrada?.nativeElement) {
      this.inputPdfEntrada.nativeElement.value = '';
    }
    this.detalles = [];
    this.entradaForm.patchValue({
      me_codEntr: '',
      det_codMerc: '',
      det_desMerc: '',
      det_canEntr: 0,
      det_preMerc: 0
    });
    this.entradaForm.get('det_codMerc')?.enable();
    this.entradaForm.get('det_desMerc')?.enable();
    this.inputCodigo?.nativeElement.focus();
  }

  seleccionarPdfEntrada(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    if (!file) return;

    const extension = file.name.toLowerCase().split('.').pop() || '';
    const extensionesPermitidas = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'doc', 'docx', 'xls', 'xlsx', 'txt']);
    if (!extensionesPermitidas.has(extension)) {
      this.archivoPdfEntrada = null;
      this.nombrePdfEntrada = '';
      this.entradaForm.patchValue({ imgfactura: '' });
      input.value = '';
      this.Toast.fire({
        title: 'Archivo invalido',
        text: 'Puede seleccionar imágenes, PDF, Word, Excel o archivos de texto.',
        icon: 'warning'
      });
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      this.archivoPdfEntrada = null;
      this.nombrePdfEntrada = '';
      this.entradaForm.patchValue({ imgfactura: '' });
      input.value = '';
      this.Toast.fire({
        title: 'Archivo demasiado grande',
        text: 'El tamaño máximo permitido es de 10 MB.',
        icon: 'warning'
      });
      return;
    }

    this.archivoPdfEntrada = file;
    this.nombrePdfEntrada = file.name;
    this.entradaForm.patchValue({ imgfactura: file.name });
  }

  abrirSelectorPdfEntrada(): void {
    this.inputPdfEntrada?.nativeElement.click();
  }
 
  toUpper(controlName: string, event?: Event) {
    const ctrl = this.entradaForm.get(controlName);
    const target = event?.target as HTMLInputElement | HTMLTextAreaElement | undefined;
    const raw = (ctrl?.value ?? '').toString();
    const upper = raw.toUpperCase();
    if (target) {
      target.value = upper;
    }
    if (ctrl && raw !== upper) {
      ctrl.setValue(upper, { emitEvent: false });
    }
  }

  abrirConsultaEntradas() {
    this.tituloModalEntradamerc = 'Consulta Entradas';
    this.cargarEntradasListado(1);
    $('#modalEntradamerc').modal('show');
  }

  cargarEntradas(page: number) {
  const { codigo, nomcliente, fecha } = this.consultaForm.getRawValue();

  const cod = String(codigo || '').trim();
  const nom = String(nomcliente || '').trim();
  const fec = String(fecha || '').trim();

  // â›” ProtecciÃ³n total: no llamar backend si no hay filtros vÃ¡lidos
  if (
    (!cod || cod.length < 3) &&
    (!nom || nom.length < 3) &&
    !fec
  ) {
    this.cargarEntradasListado(1);
    return;
  }

  this.currentPage = page;

  this.servicioEntradamerc
    .buscarEntradamerc(
      this.currentPage,
      100, // cuando hay filtro traemos mÃ¡s
        cod || undefined,
        nom || undefined,
        fec || undefined,
        this.sucursalUsuario()
      )
    .subscribe({
      next: (response: any) => {
        this.entradamercList = Array.isArray(response?.data) ? response.data : [];
        this.totalItems =
          response?.pagination?.total ?? this.entradamercList.length;
      },
      error: (error: any) => {
        console.error('Error consultando entradas filtradas:', error);
        this.entradamercList = [];
        this.totalItems = 0;
        this.Toast.fire({ title: 'No se pudieron consultar las entradas', text: this.getErrorMessage(error), icon: 'error' });
      }
    });
}


//   cargarEntradas(page: number) {
//   this.currentPage = page;

//   const { codigo, nomcliente, fecha } = this.consultaForm.getRawValue();
//   const hasFilter = !!((codigo && codigo.trim()) || (nomcliente && nomcliente.trim()) || (fecha && fecha.trim()));
//   const effectiveLimit = hasFilter ? 100 : this.pageSize;

//   this.servicioEntradamerc
//     .buscarEntradamerc(
//       this.currentPage,
//       effectiveLimit,
//       codigo?.trim() || undefined,
//       nomcliente?.trim() || undefined,
//       fecha?.trim() || undefined
//     )
//     .subscribe(
//       (response: any) => {
//         this.entradamercList = response.data || [];
//         this.totalItems = response.pagination?.total ?? this.entradamercList.length; // âœ… FIX
//       },
//       () => {
//         this.cargarEntradasListado(1);
//       }
//     );
// }


 cargarEntradasListado(page: number) {
  this.currentPage = page;

  this.servicioEntradamerc
    .buscarTodasEntradamerc(this.currentPage, this.pageSize, this.sucursalUsuario())
    .subscribe(
      (response: any) => {
        this.entradamercList = response.data || [];
        this.totalItems = response.pagination?.total ?? 0; // âœ… FIX
      },
      (error: any) => {
        console.error('Error cargando listado de entradas:', error);
        this.entradamercList = [];
        this.totalItems = 0;
        this.Toast.fire({ title: 'No se pudieron cargar las entradas', text: this.getErrorMessage(error), icon: 'error' });
      }
    );
}


  buscarEntradas() {
    const { codigo, nomcliente, fecha } = this.consultaForm.getRawValue();
    if ((codigo && codigo.trim()) || (nomcliente && nomcliente.trim()) || (fecha && fecha.trim())) {
      this.cargarEntradas(1);
    } else {
      this.cargarEntradasListado(1);
    }
  }

  private tieneFiltroConsulta(): boolean {
    const { codigo, nomcliente, fecha } = this.consultaForm.getRawValue();
    return !!((codigo && codigo.trim()) || (nomcliente && nomcliente.trim()) || (fecha && fecha.trim()));
  }

  // get totalPages(): number {
  //   const pages = Math.ceil((this.totalItems || 0) / (this.pageSize || 1));
  //   return Math.max(1, pages);
  // }
get totalPages(): number {
  return Math.max(1, Math.ceil(this.totalItems / this.pageSize));
}

  get pagesToShow(): number[] {
    const total = this.totalPages;
    const maxShow = Math.max(1, this.maxPagesToShow || 5);
    let start = Math.max(1, this.currentPage - Math.floor(maxShow / 2));
    let end = Math.min(total, start + maxShow - 1);
    if ((end - start + 1) < maxShow) {
      start = Math.max(1, end - maxShow + 1);
    }
    const pages: number[] = [];
    for (let p = start; p <= end; p++) pages.push(p);
    return pages;
  }

  irAPagina(page: number) {
    const p = Math.min(Math.max(1, page), this.totalPages);
    this.currentPage = p;
    if (this.tieneFiltroConsulta()) {
      this.cargarEntradas(p);
    } else {
      this.cargarEntradasListado(p);
    }
  }

  paginaAnterior() {
    if (this.currentPage > 1) this.irAPagina(this.currentPage - 1);
  }


  paginaSiguiente() {
    if (this.currentPage < this.totalPages) this.irAPagina(this.currentPage + 1);
  }

  private aplicarFiltroLocal(items: any[], codigo: string, nomcliente: string, fecha: string): any[] {
    const c = (codigo || '').toLowerCase();
    const n = (nomcliente || '').toLowerCase();
    const f = (fecha || '');
    return items.filter((e: any) => {
      const cod = String(e.me_codEntr ?? e.me_codentr ?? '').toLowerCase();
      const nom = String(e.me_nomSupl ?? e.me_nomsupl ?? '').toLowerCase();
      const fec = String(e.me_fecEntr ?? e.me_fecentr ?? '');
      const byCod = c ? cod.includes(c) : true;
      const byNom = n ? nom.includes(n) : true;
      const byFec = f ? fec.startsWith(f) : true;
      return byCod && byNom && byFec;
    });
  }

  
  refrescarModalConsulta() {
    this.consultaForm.reset({ codigo: '', nomcliente: '', fecha: '' });
    this.entradaSeleccionada = null;
    this.detalleConsulta = [];
    this.cargarEntradasListado(1);
  }

  private setupAutoBuscarConsulta() {
  const codigoCtrl = this.consultaForm.get('codigo');
  const nomCtrl = this.consultaForm.get('nomcliente');
  const fechaCtrl = this.consultaForm.get('fecha');

  const ejecutarBusqueda = () => {
    const { codigo, nomcliente, fecha } = this.consultaForm.getRawValue();

    const cod = String(codigo || '').trim();
    const nom = String(nomcliente || '').trim();
    const fec = String(fecha || '').trim();

    const hayFiltro =
      (cod && cod.length >= 3) ||
      (nom && nom.length >= 3) ||
      !!fec;

    if (hayFiltro) {
      this.cargarEntradas(1);
    } else {
      this.cargarEntradasListado(1);
    }
  };

  codigoCtrl?.valueChanges
    .pipe(debounceTime(400), distinctUntilChanged())
    .subscribe(() => ejecutarBusqueda());

  nomCtrl?.valueChanges
    .pipe(debounceTime(400), distinctUntilChanged())
    .subscribe(() => ejecutarBusqueda());

  fechaCtrl?.valueChanges
    .pipe(debounceTime(400), distinctUntilChanged())
    .subscribe(() => ejecutarBusqueda());
}


  // private setupAutoBuscarConsulta() {
  //   const codigoCtrl = this.consultaForm.get('codigo');
  //   const nomCtrl = this.consultaForm.get('nomcliente');
  //   const fechaCtrl = this.consultaForm.get('fecha');
  //   codigoCtrl?.valueChanges.pipe(debounceTime(300), distinctUntilChanged()).subscribe((v) => {
  //     const s = String(v || '').trim();
  //     if (s.length >= 3) {
  //       this.cargarEntradas(1);
  //     } else {
  //       this.cargarEntradasListado(1);
  //     }
  //   });
  //   nomCtrl?.valueChanges.pipe(debounceTime(300), distinctUntilChanged()).subscribe((v) => {
  //     const s = String(v || '').trim();
  //     if (s.length >= 3) {
  //       this.cargarEntradas(1);
  //     } else {
  //       this.cargarEntradasListado(1);
  //     }
  //   });
  //   fechaCtrl?.valueChanges.pipe(debounceTime(300), distinctUntilChanged()).subscribe((v) => {
  //     const s = String(v || '').trim();
  //     if (s) {
  //       this.cargarEntradas(1);
  //     } else {
  //       this.cargarEntradasListado(1);
  //     }
  //   });
  // }

  verDetalleEntrada(entrada: any) {
    this.entradaSeleccionada = entrada;
    this.detalleConsulta = [];
    this.archivoEntradaUrl = null;
    this.cargandoArchivoEntrada = false;
    const codigo = entrada?.me_codEntr || entrada?.me_codentr || '';
    if (!codigo) {
      this.detalleConsulta = [];
      return;
    }

    const rutaArchivo = String(entrada?.imgfactura || '').trim();
    if (rutaArchivo) {
      this.cargandoArchivoEntrada = true;
      this.servicioEntradamerc.crearUrlArchivoEntrada(rutaArchivo).subscribe({
        next: (url: string) => {
          this.archivoEntradaUrl = url;
          this.cargandoArchivoEntrada = false;
        },
        error: (err: any) => {
          this.cargandoArchivoEntrada = false;
          console.error('Error abriendo archivo de entrada', err);
        }
      });
    }

    $('#modalEntradamerc').modal('hide');
    setTimeout(() => $('#modalDetalleEntrada').modal('show'), 180);
    this.servicioEntradamerc.buscarEntradamercDetalle(`${codigo}?limit=9999`).subscribe((res: any) => {
      const raw = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : (Array.isArray(res?.detalle) ? res.detalle : []));
      this.detalleConsulta = raw.map((d: any) => ({
        de_codMerc: d.dc_codmerc ?? d.DC_CODMERC ?? d.de_codMerc ?? d.DE_CODMERC ?? d.in_codmerc ?? '',
        de_desMerc: d.dc_descrip ?? d.DC_DESCRIP ?? d.de_desMerc ?? d.DE_DESMERC ?? d.in_desmerc ?? '',
        de_canEntr: Number(d.dc_cantidad ?? d.DC_CANTIDAD ?? d.de_canEntr ?? d.DE_CANENTR ?? 0),
        de_preMerc: Number(d.dc_precio ?? d.DC_PRECIO ?? d.de_preMerc ?? d.DE_PREMERC ?? 0),
        de_valEntr: Number(d.dc_total ?? d.DC_TOTAL ?? d.de_valEntr ?? d.DE_VALENTR ?? (((d.dc_cantidad ?? d.DC_CANTIDAD ?? 0) * (d.dc_precio ?? d.DC_PRECIO ?? 0)) || 0))
      }));
    }, () => {
      this.detalleConsulta = [];
    });
  }

  verArchivoEntrada(): void {
    if (!this.archivoEntradaUrl) {
      this.Toast.fire({
        title: 'Archivo no disponible',
        text: this.cargandoArchivoEntrada
          ? 'El archivo todavía se está preparando.'
          : 'Esta entrada no tiene un archivo guardado o no se pudo abrir.',
        icon: 'warning'
      });
      return;
    }
    window.open(this.archivoEntradaUrl, '_blank', 'noopener,noreferrer');
  }

  cerrarDetalleEntrada(): void {
    $('#modalDetalleEntrada').modal('hide');
    setTimeout(() => $('#modalEntradamerc').modal('show'), 180);
  }

  editarEntradaConsulta(entrada: any): void {
    const codigo = String(entrada?.me_codEntr || entrada?.me_codentr || '').trim();
    if (!codigo) {
      this.Toast.fire({ title: 'Entrada invalida', icon: 'warning' });
      return;
    }

    this.entradaEditandoCodigo = codigo;
    this.canPrint = false;
    this.lastSavedEntrada = null;
    this.lastSavedDetalle = [];
    this.archivoPdfEntrada = null;
    this.nombrePdfEntrada = entrada?.imgfactura
      ? String(entrada.imgfactura).split('/').pop() || 'Archivo guardado'
      : '';
    if (this.inputPdfEntrada?.nativeElement) {
      this.inputPdfEntrada.nativeElement.value = '';
    }
    this.entradaForm.patchValue({
      me_codEntr: codigo,
      me_fecEntr: this.fechaInput(entrada?.me_fecEntr ?? entrada?.me_fecentr),
      me_codSupl: entrada?.me_codSupl ?? entrada?.me_codsupl ?? '',
      me_nomSupl: entrada?.me_nomSupl ?? entrada?.me_nomsupl ?? '',
      me_facSupl: entrada?.me_facSupl ?? entrada?.me_facsupl ?? '',
      me_ordencomp: entrada?.me_ordencomp ?? '',
      me_fecSupl: this.fechaInput(entrada?.me_fecSupl ?? entrada?.me_fecsupl),
      me_status: entrada?.me_status ?? '',
      me_codVend: entrada?.me_codVend ?? entrada?.me_codvend ?? '',
      me_nomVend: entrada?.me_nomVend ?? entrada?.me_nomvend ?? '',
      imgfactura: entrada?.imgfactura ?? '',
      nota: entrada?.nota ?? '',
      vendedor: entrada?.vendedor ?? '',
      despachado: entrada?.despachado ?? '',
      chofer: entrada?.chofer ?? '',
      me_rncSupl: entrada?.me_rncSupl ?? entrada?.me_rncsupl ?? null,
      det_codMerc: '',
      det_desMerc: '',
      det_canEntr: 0,
      det_preMerc: 0
    });

    this.servicioEntradamerc.buscarEntradamercDetalle(`${codigo}?limit=9999`).subscribe({
      next: (res: any) => {
        const raw = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
        this.detalles = raw.map((d: any) => ({
          de_codEntr: codigo,
          de_codMerc: d.de_codMerc ?? d.de_codmerc ?? '',
          de_desMerc: d.de_desMerc ?? d.de_desmerc ?? '',
          de_canEntr: Number(d.de_canEntr ?? d.de_canentr ?? 0),
          de_preMerc: Number(d.de_preMerc ?? d.de_premerc ?? 0),
          de_valEntr: Number(d.de_valEntr ?? d.de_valentr ?? 0),
          de_unidad: d.de_unidad ?? ''
        }));
        $('#modalEntradamerc').modal('hide');
        setTimeout(() => this.inputCodigo?.nativeElement.focus(), 250);
      },
      error: (err: any) => {
        this.Toast.fire({
          title: 'No se pudo cargar el detalle',
          text: this.getErrorMessage(err),
          icon: 'error'
        });
      }
    });
  }

  eliminarEntradaConsulta(entrada: any): void {
    const codigo = String(entrada?.me_codEntr || entrada?.me_codentr || '').trim();
    if (!codigo) {
      this.Toast.fire({ title: 'Entrada invalida', icon: 'warning' });
      return;
    }

    Swal.fire({
      title: 'Eliminar entrada',
      text: `Desea eliminar la entrada ${codigo}?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Eliminar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.servicioEntradamerc.eliminarEntradamerc(codigo).subscribe({
        next: () => {
          this.Toast.fire({ title: 'Entrada eliminada correctamente', icon: 'success' });
          if (this.entradaEditandoCodigo === codigo) this.refrescarFormulario();
          this.entradaSeleccionada = null;
          this.detalleConsulta = [];
          this.buscarEntradas();
        },
        error: (err: any) => {
          this.Toast.fire({
            title: 'Error eliminando la entrada',
            text: this.getErrorMessage(err),
            icon: 'error'
          });
        }
      });
    });
  }

  private fechaInput(value: any): string {
    if (!value) return this.fechaHoy();
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return this.fechaHoy();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  private normalizarEntradaParaImpresion(e: any) {
    return {
      me_codEntr: e?.me_codEntr ?? e?.me_codentr ?? '',
      me_fecEntr: e?.me_fecEntr ?? e?.me_fecentr ?? null,
      me_nomSupl: e?.me_nomSupl ?? e?.me_nomsupl ?? '',
      me_facSupl: e?.me_facSupl ?? e?.me_facsupl ?? '',
      me_ordencomp: e?.me_ordencomp ?? e?.ME_ORDENCOMP ?? '',
      me_fecSupl: e?.me_fecSupl ?? e?.me_fecsupl ?? null,
      me_rncSupl: e?.me_rncSupl ?? e?.me_rncsupl ?? null,
      me_status: e?.me_status ?? e?.ME_STATUS ?? '',
      me_nomVend: e?.me_nomVend ?? e?.ME_NOMVEND ?? e?.me_nomvend ?? '',
      vendedor: e?.me_vendedor ?? e?.ME_VENDEDOR ?? e?.vendedor ?? '',
      despachado: e?.me_despachado ?? e?.ME_DESPACHADO ?? e?.despachado ?? '',
      chofer: e?.me_chofer ?? e?.ME_CHOFER ?? e?.chofer ?? '',
      nota: e?.nota ?? e?.ME_NOTA ?? e?.me_nota ?? ''
    };
  }

  imprimirEntradaConsulta() {
    if (!this.entradaSeleccionada) {
      this.Toast.fire({ title: 'Seleccione una entrada para imprimir', icon: 'warning' });
      return;
    }
    const header = this.normalizarEntradaParaImpresion(this.entradaSeleccionada);
    const items = this.detalleConsulta || [];
    this.printing.imprimirEntrada80mm(header, items);
  }

  imprimirEntradaDesdeConsulta(entrada: any): void {
    const codigo = String(entrada?.me_codEntr || entrada?.me_codentr || '').trim();
    if (!codigo) {
      this.Toast.fire({ title: 'Entrada invalida', icon: 'warning' });
      return;
    }

    this.servicioEntradamerc.buscarEntradamercDetalle(`${codigo}?limit=9999`).subscribe({
      next: (res: any) => {
        const raw = Array.isArray(res?.data)
          ? res.data
          : Array.isArray(res)
            ? res
            : Array.isArray(res?.detalle)
              ? res.detalle
              : [];
        const items = raw.map((d: any) => ({
          de_codMerc: d.dc_codmerc ?? d.DC_CODMERC ?? d.de_codMerc ?? d.DE_CODMERC ?? d.in_codmerc ?? '',
          de_desMerc: d.dc_descrip ?? d.DC_DESCRIP ?? d.de_desMerc ?? d.DE_DESMERC ?? d.in_desmerc ?? '',
          de_canEntr: Number(d.dc_cantidad ?? d.DC_CANTIDAD ?? d.de_canEntr ?? d.DE_CANENTR ?? 0),
          de_preMerc: Number(d.dc_precio ?? d.DC_PRECIO ?? d.de_preMerc ?? d.DE_PREMERC ?? 0),
          de_valEntr: Number(d.dc_total ?? d.DC_TOTAL ?? d.de_valEntr ?? d.DE_VALENTR ?? 0),
        }));
        this.printing.imprimirEntrada80mm(
          this.normalizarEntradaParaImpresion(entrada),
          items,
        );
      },
      error: (err: any) => {
        this.Toast.fire({
          title: 'No se pudo imprimir la entrada',
          text: this.getErrorMessage(err),
          icon: 'error',
        });
      },
    });
  }
}

