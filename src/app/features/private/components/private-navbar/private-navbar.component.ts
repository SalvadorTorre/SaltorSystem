import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { AccessControlService } from 'src/app/core/services/access/access-control.service';
import { ServicioPlataforma } from 'src/app/core/services/plataforma/plataforma.service';
import { environment } from '@env/environment';

type NavbarUpdateStage =
  | 'idle'
  | 'unsupported'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'not-available'
  | 'error';

@Component({
  selector: 'private-navbar',
  templateUrl: './private-navbar.component.html',
  styleUrls: ['./private-navbar.component.css'],
})
export class PrivateNavbarComponent implements OnInit {
  @Input() initials: string = '';
  @Input() personName: string = '';
  @Input() isDesktopApp: boolean = false;
  @Input() updateStage: NavbarUpdateStage = 'idle';
  @Input() updateMessage: string = '';
  @Input() updateVersionLabel: string = '';
  @Input() updateProgressLabel: string = '';
  @Output() profileRequested = new EventEmitter<void>();
  @Output() aboutRequested = new EventEmitter<void>();
  @Output() checkUpdatesRequested = new EventEmitter<void>();
  @Output() installUpdateRequested = new EventEmitter<void>();
  @Output() logoutRequested = new EventEmitter<void>();
  readonly appVersion = environment.appVersion || '1.0.0';

  /** Opcion Plataforma: solo el dueno del sistema. */
  esDuenoPlataforma = localStorage.getItem('esDuenoPlataforma') === 'S';

  constructor(
    private readonly access: AccessControlService,
    private readonly plataforma: ServicioPlataforma,
  ) {}

  ngOnInit(): void {
    void this.access.ensureLoaded();
    void this.plataforma.esDueno(true).then((v) => (this.esDuenoPlataforma = v));
  }

  /** Empresa y sucursal de la sesion (se leen de la sesion guardada). */
  private cacheSesion = { empresaRaw: '', sucursalRaw: '', empresa: '', sucursal: '' };

  private actualizarSesion(): void {
    const empresaRaw = localStorage.getItem('empresa') || '';
    const sucursalRaw = localStorage.getItem('sucursal') || '';
    const nombreEmpresaRaw = localStorage.getItem('nombre_empresa') || '';
    const idSucursal = localStorage.getItem('idSucursal') || '';
    const clave = `${empresaRaw}|${nombreEmpresaRaw}`;
    const claveSuc = `${sucursalRaw}|${idSucursal}`;
    if (clave === this.cacheSesion.empresaRaw && claveSuc === this.cacheSesion.sucursalRaw) return;
    const leer = (raw: string) => {
      try {
        let v = raw ? JSON.parse(raw) : null;
        if (Array.isArray(v)) v = v[0];
        return v;
      } catch {
        return raw;
      }
    };
    const emp = leer(empresaRaw);
    const suc = leer(sucursalRaw);
    const empresa = String(
      (typeof emp === 'string' ? emp : emp?.nom_empre || emp?.descripcion) || nombreEmpresaRaw || '',
    ).trim();
    const sucursal = String(
      (typeof suc === 'string' ? suc : suc?.nom_sucursal || suc?.descripcion || suc?.nombre) ||
        (idSucursal ? `Sucursal ${idSucursal}` : ''),
    ).trim();
    this.cacheSesion = { empresaRaw: clave, sucursalRaw: claveSuc, empresa, sucursal };
  }

  get nombreEmpresaSesion(): string {
    this.actualizarSesion();
    return this.cacheSesion.empresa === '[object Object]' ? '' : this.cacheSesion.empresa;
  }

  get nombreSucursalSesion(): string {
    this.actualizarSesion();
    return this.cacheSesion.sucursal === '[object Object]' ? '' : this.cacheSesion.sucursal;
  }

  emitProfile(): void {
    this.profileRequested.emit();
  }

  emitAbout(): void {
    this.aboutRequested.emit();
  }

  emitCheckUpdates(): void {
    this.checkUpdatesRequested.emit();
  }

  emitInstallUpdate(): void {
    this.installUpdateRequested.emit();
  }

  emitLogout(): void {
    this.logoutRequested.emit();
  }

  get hasDownloadedUpdate(): boolean {
    return this.updateStage === 'downloaded';
  }

  get isCheckingUpdates(): boolean {
    return this.updateStage === 'checking' || this.updateStage === 'downloading';
  }

  get updateActionLabel(): string {
    if (this.updateStage === 'checking') return 'Buscando actualizaciones...';
    if (this.updateStage === 'downloading') {
      return this.updateProgressLabel || 'Descargando actualización...';
    }
    if (this.updateStage === 'downloaded') return 'Actualización lista para instalar';
    if (this.updateStage === 'not-available') return 'No hay actualizaciones disponibles';
    if (this.updateStage === 'error') return 'Reintentar búsqueda de actualización';
    if (this.updateStage === 'unsupported') return 'Actualizaciones no disponibles aquí';
    return 'Buscar actualizaciones';
  }

  canViewModule(prefix: string): boolean {
    return this.access.canViewModule(prefix);
  }
}
