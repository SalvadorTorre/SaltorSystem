import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import Swal from 'sweetalert2';
import { PrintingService } from 'src/app/core/services/utils/printing.service';

type OperacionSumadora = '+' | '-' | '*' | '/';
type OperacionLinea = OperacionSumadora | '=';

interface LineaSumadora {
  /**
   * + / - : suman o restan al total.
   * * / / : primer numero de una multiplicacion o division (espera el segundo).
   * =     : segundo numero; `resultado` es el producto o cociente.
   */
  operacion: OperacionLinea;
  valor: number;
  /** Total acumulado despues de esta linea. */
  total: number;
  resultado?: number;
}

/**
 * Sumadora de cinta para el cajero: escribe un monto y pulsa +, -, * o /
 * (Enter suma). Cada operacion queda en la cinta con su total acumulado.
 * La cinta se guarda de forma provisional en este equipo hasta limpiarla,
 * y se puede imprimir en 80 mm.
 */
@Component({
  selector: 'app-sumadora',
  templateUrl: './sumadora.html',
  styleUrls: ['./sumadora.css'],
})
export class SumadoraComponent implements OnInit {
  @ViewChild('entrada') entrada?: ElementRef<HTMLInputElement>;
  @ViewChild('cintaScroll') cintaScroll?: ElementRef<HTMLDivElement>;

  valor = '';
  cinta: LineaSumadora[] = [];
  readonly teclas = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '00', '.'];

  private readonly formato = new Intl.NumberFormat('es-DO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  constructor(private printingService: PrintingService) {}

  ngOnInit(): void {
    this.cargar();
    setTimeout(() => this.enfocar(), 100);
  }

  get total(): number {
    return this.cinta.length ? this.cinta[this.cinta.length - 1].total : 0;
  }

  /** Multiplicacion o division esperando el segundo numero. */
  get pendiente(): { valor: number; operacion: '*' | '/' } | null {
    const ultima = this.cinta[this.cinta.length - 1];
    return ultima && (ultima.operacion === '*' || ultima.operacion === '/')
      ? { valor: ultima.valor, operacion: ultima.operacion }
      : null;
  }

  /**
   * Cinta para mostrar: cada multiplicacion o division va en UNA sola linea,
   * ej. "2.00 × 500.00 = 1,000.00", con el signo con que se aplico (+ o -)
   * y el total acumulado.
   */
  get lineasVista(): Array<{
    op: string;
    detalle: string;
    resultado: number | null;
    total: number | null;
    pendiente: boolean;
  }> {
    const vista: Array<{ op: string; detalle: string; resultado: number | null; total: number | null; pendiente: boolean }> = [];
    let grupo: string[] = [];
    let resultado: number | null = null;
    for (const l of this.cinta) {
      if (l.operacion === '*' || l.operacion === '/') {
        if (!grupo.length) grupo.push(this.dinero(l.valor));
        grupo.push(this.simbolo(l.operacion));
      } else if (l.operacion === '=') {
        grupo.push(this.dinero(l.valor));
        resultado = Number(l.resultado ?? 0);
      } else if (grupo.length) {
        vista.push({ op: l.operacion, detalle: grupo.join(' '), resultado, total: l.total, pendiente: false });
        grupo = [];
        resultado = null;
      } else {
        vista.push({ op: l.operacion, detalle: this.dinero(l.valor), resultado: null, total: l.total, pendiente: false });
      }
    }
    if (grupo.length) {
      // Multiplicacion o division esperando el segundo numero.
      vista.push({ op: '', detalle: `${grupo.join(' ')} …`, resultado: null, total: null, pendiente: true });
    }
    return vista;
  }

  esFactor(l: LineaSumadora): boolean {
    return l.operacion === '*' || l.operacion === '/' || l.operacion === '=';
  }

  /** Montos negativos entre parentesis: (1,500.00). */
  dinero(n: number): string {
    const valor = Number(n) || 0;
    const texto = this.formato.format(Math.abs(valor));
    return valor < 0 ? `(${texto})` : texto;
  }

  esNegativo(n: number): boolean {
    return (Number(n) || 0) < 0;
  }

  simbolo(op: OperacionLinea): string {
    return op === '*' ? '×' : op === '/' ? '÷' : op;
  }

  // ---------- teclado ----------
  onKeydown(ev: KeyboardEvent): void {
    const tecla = ev.key;
    if (tecla === '+' || tecla === '-' || tecla === '*' || tecla === '/') {
      ev.preventDefault();
      // Un "-" al inicio del monto es el signo negativo, no una resta.
      if (tecla === '-' && !this.valor.trim()) {
        this.valor = '-';
        return;
      }
      this.operar(tecla);
    } else if (tecla === '=') {
      ev.preventDefault();
      void this.totalizar();
    } else if (tecla === 'Enter') {
      ev.preventDefault();
      this.operar('+');
    } else if (tecla === 'Escape') {
      ev.preventDefault();
      this.valor = '';
    } else if (tecla === 'Delete' && !this.valor) {
      ev.preventDefault();
      this.borrarUltima();
    }
  }

  onInput(): void {
    // Solo numeros, un punto decimal y el signo negativo al inicio.
    let v = String(this.valor || '').replace(/,/g, '.').replace(/[^0-9.\-]/g, '');
    const negativo = v.startsWith('-');
    v = v.replace(/-/g, '');
    const partes = v.split('.');
    v = partes.length > 1 ? `${partes[0]}.${partes.slice(1).join('')}` : partes[0];
    this.valor = (negativo ? '-' : '') + v;
  }

  tecla(t: string): void {
    this.valor = `${this.valor}${t}`;
    this.onInput();
    this.enfocar();
  }

  // ---------- operaciones ----------
  /**
   * + y - aplican el monto al total.
   * * y / guardan el primer numero y esperan el segundo; al escribir el
   * segundo y pulsar Enter o + (o -), el resultado se suma (o resta) al total.
   * Si se pulsa otra vez * o /, el resultado queda como primer numero de la
   * siguiente multiplicacion o division.
   */
  operar(op: OperacionSumadora): void {
    const texto = String(this.valor || '').trim();
    if (!texto || texto === '-' || texto === '.') {
      this.enfocar();
      return;
    }
    const numero = Number(texto);
    if (!Number.isFinite(numero)) {
      this.valor = '';
      this.enfocar();
      return;
    }
    const anterior = this.total;
    const lineas = [...this.cinta];
    const pendiente = this.pendiente;

    if (pendiente) {
      if (pendiente.operacion === '/' && numero === 0) {
        Swal.fire({ toast: true, position: 'top-end', icon: 'warning', title: 'No se puede dividir entre cero', timer: 2000, showConfirmButton: false });
        this.enfocar();
        return;
      }
      const resultado = this.redondear(
        pendiente.operacion === '*' ? pendiente.valor * numero : pendiente.valor / numero,
      );
      lineas.push({ operacion: '=', valor: numero, total: anterior, resultado });
      if (op === '*' || op === '/') {
        // Encadenar: el resultado es el primer numero de la siguiente operacion.
        lineas.push({ operacion: op, valor: resultado, total: anterior });
      } else {
        lineas.push({
          operacion: op,
          valor: resultado,
          total: this.redondear(op === '+' ? anterior + resultado : anterior - resultado),
        });
      }
    } else if (op === '*' || op === '/') {
      lineas.push({ operacion: op, valor: numero, total: anterior });
    } else {
      lineas.push({
        operacion: op,
        valor: numero,
        total: this.redondear(op === '+' ? anterior + numero : anterior - numero),
      });
    }

    this.cinta = lineas;
    this.valor = '';
    this.guardar();
    this.bajarCinta();
    this.enfocar();
  }

  /** Borra la ultima operacion (una multiplicacion o division completa, de una vez). */
  borrarUltima(): void {
    if (!this.cinta.length) return;
    const lineas = [...this.cinta];
    const ultima = lineas.pop()!;
    if ((ultima.operacion === '+' || ultima.operacion === '-') && lineas[lineas.length - 1]?.operacion === '=') {
      lineas.pop(); // '='
      const factor = lineas[lineas.length - 1];
      if (factor && (factor.operacion === '*' || factor.operacion === '/')) lineas.pop();
    } else if ((ultima.operacion === '*' || ultima.operacion === '/') && lineas[lineas.length - 1]?.operacion === '=') {
      // Cadena: quitar tambien el '=' y su primer numero.
      lineas.pop();
      const factor = lineas[lineas.length - 1];
      if (factor && (factor.operacion === '*' || factor.operacion === '/')) lineas.pop();
    }
    this.cinta = lineas;
    this.guardar();
    this.enfocar();
  }

  async limpiar(): Promise<void> {
    if (!this.cinta.length && !this.valor) return;
    const r = await Swal.fire({
      title: 'Limpiar la sumadora',
      text: 'Se borrarán todas las operaciones de la cinta.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sí, limpiar',
      cancelButtonText: 'Cancelar',
    });
    if (!r.isConfirmed) {
      this.enfocar();
      return;
    }
    this.cinta = [];
    this.valor = '';
    this.guardar();
    this.enfocar();
  }

  /**
   * Boton / tecla "=": aplica el monto escrito (o completa la multiplicacion
   * o division pendiente sumando su resultado), imprime la cinta con el total
   * y la limpia para empezar de nuevo.
   */
  async totalizar(): Promise<void> {
    if (String(this.valor || '').trim() && this.valor !== '-' && this.valor !== '.') {
      this.operar('+');
    }
    if (this.pendiente) {
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'warning',
        title: 'Escriba el segundo número de la operación antes de totalizar',
        timer: 2500,
        showConfirmButton: false,
      });
      this.enfocar();
      return;
    }
    if (!this.cinta.length) {
      this.enfocar();
      return;
    }
    const impreso = await this.imprimir();
    if (impreso) {
      this.cinta = [];
      this.valor = '';
      this.guardar();
    }
    this.enfocar();
  }

  // ---------- impresion ----------
  async imprimir(): Promise<boolean> {
    if (!this.cinta.length) {
      Swal.fire('Sumadora vacía', 'No hay operaciones para imprimir.', 'info');
      return false;
    }
    try {
      await this.printingService.printHtmlContent(this.ticketHtml(), 'ticket');
      return true;
    } catch (error: any) {
      Swal.fire('Error', String(error?.message || 'No se pudo imprimir la cinta.'), 'error');
      return false;
    } finally {
      this.enfocar();
    }
  }

  private ticketHtml(): string {
    const esc = (t: any) =>
      String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const lineas = this.lineasVista
      .filter((l) => !l.pendiente)
      .map((l) =>
        l.resultado !== null
          ? `<div class="row"><span>${esc(l.op)} ${esc(l.detalle)}</span><span>${esc(this.dinero(l.resultado))}</span></div>`
          : `<div class="row"><span>${esc(l.op)}</span><span>${esc(l.detalle)}</span></div>`,
      )
      .join('');
    return `<!doctype html><html><head><meta charset="utf-8"><title>Sumadora</title>
      <style>
        @page { size: 80mm auto; margin: 3mm; }
        * { box-sizing: border-box; }
        body { width: 74mm; margin: 0; color: #000; font-family: 'Courier New', monospace; font-size: 12px; }
        h1 { margin: 0; text-align: center; font-size: 14px; font-family: Arial, sans-serif; }
        .center { text-align: center; font-family: Arial, sans-serif; font-size: 11px; }
        .sep { border-top: 1px dashed #000; margin: 6px 0; }
        .row { display: flex; justify-content: space-between; padding: 1px 0; }
        .total { font-size: 15px; font-weight: 700; }
      </style></head><body>
        <h1>${esc(this.nombreEmpresa())}</h1>
        <div class="center">${esc(this.nombreSucursal())}</div>
        <div class="center">SUMADORA - ${esc(new Date().toLocaleString('es-DO'))}</div>
        <div class="center">Cajero: ${esc(localStorage.getItem('nombreusuario') || localStorage.getItem('username') || '')}</div>
        <div class="sep"></div>
        ${lineas}
        <div class="sep"></div>
        <div class="row total"><span>TOTAL</span><span>${esc(this.dinero(this.total))}</span></div>
        <div class="row"><span>Operaciones</span><span>${this.cinta.length}</span></div>
      </body></html>`;
  }

  // ---------- almacenamiento provisional ----------
  private claveCinta(): string {
    const usuario = String(localStorage.getItem('codigousuario') || localStorage.getItem('username') || 'usuario').trim();
    const sucursal = String(localStorage.getItem('idSucursal') || '0').trim();
    return `sumadora_cinta_${sucursal}_${usuario}`;
  }

  private guardar(): void {
    try {
      localStorage.setItem(this.claveCinta(), JSON.stringify(this.cinta));
    } catch {}
  }

  private cargar(): void {
    try {
      const raw = localStorage.getItem(this.claveCinta());
      const lista = raw ? JSON.parse(raw) : [];
      this.cinta = Array.isArray(lista)
        ? lista.filter((l: any) => ['+', '-', '*', '/', '='].includes(l?.operacion) && Number.isFinite(Number(l?.valor)))
        : [];
    } catch {
      this.cinta = [];
    }
  }

  // ---------- utilidades ----------
  private redondear(n: number): number {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  private enfocar(): void {
    setTimeout(() => this.entrada?.nativeElement?.focus(), 0);
  }

  private bajarCinta(): void {
    setTimeout(() => {
      const el = this.cintaScroll?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    }, 0);
  }

  private nombreEmpresa(): string {
    try {
      let e = JSON.parse(localStorage.getItem('empresa') || 'null');
      if (Array.isArray(e)) e = e[0];
      return String((typeof e === 'string' ? e : e?.nom_empre) || localStorage.getItem('nombre_empresa') || '');
    } catch {
      return String(localStorage.getItem('nombre_empresa') || '');
    }
  }

  private nombreSucursal(): string {
    try {
      const s = JSON.parse(localStorage.getItem('sucursal') || 'null');
      return String(s?.nom_sucursal || s?.descripcion || '');
    } catch {
      return '';
    }
  }
}
