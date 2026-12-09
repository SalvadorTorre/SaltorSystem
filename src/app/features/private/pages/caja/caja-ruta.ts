
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { Caja, } from './caja';
import { permissionGuard } from 'src/app/core/guards/permission/permission.guard';

const routes: Routes = [
  {
    path:"",
    redirectTo:"CobroFact",
    pathMatch:"full"
  },

    {path:"",
      component:Caja,
      children:[

        {
          path:"CobroFact",
          canActivate: [permissionGuard],
          data: { accessPath: '/private/caja/CobroFact' },
          loadChildren: () => import('./pages/cobrofact-page/cobrofact-modulo').then(m => m.ModuloCobroFact)
        },
        {
          path:"ControlSalida",
          canActivate: [permissionGuard],
          data: { accessPath: '/private/caja/ControlSalida' },
          loadChildren: () => import('./pages/controlsalida-page/controlsalida-modulo').then(m => m.ModuloControlSalida)
        },
        {
          path:"cuadrecaja",
          canActivate: [permissionGuard],
          data: { accessPath: '/private/caja/cuadrecaja' },
          loadChildren: () => import('./pages/cuadecaja-page/cuadrecaja-modulo').then(m => m.ModuloCuadreCaja)
        },
        // Auditoria de caja: mismas pantallas en modo solo lectura.
        {
          path:"auditoria/facturas-por-cerrar",
          canActivate: [permissionGuard],
          data: { accessPath: '/private/caja/auditoria/facturas-por-cerrar', soloLectura: true },
          loadChildren: () => import('./pages/cobrofact-page/cobrofact-modulo').then(m => m.ModuloCobroFact)
        },
        {
          path:"auditoria/historial-cierres",
          canActivate: [permissionGuard],
          data: { accessPath: '/private/caja/auditoria/historial-cierres', soloConsulta: true },
          loadChildren: () => import('./pages/cuadecaja-page/cuadrecaja-modulo').then(m => m.ModuloCuadreCaja)
        },
        {
          // Sumadora del cajero: la ven quienes tienen acceso a Cuadre de caja.
          path:"sumadora",
          canActivate: [permissionGuard],
          data: { accessPath: '/private/caja/cuadrecaja' },
          loadChildren: () => import('./pages/sumadora-page/sumadora-modulo').then(m => m.ModuloSumadora)
        },
        {
          path:"reciboingreso",
          canActivate: [permissionGuard],
          data: { accessPath: '/private/caja/reciboingreso' },
          loadChildren: () => import('./pages/reciboingreso-page/reciboingreso-modulo').then(m => m.ModuloReciboIngreso)
        },

        
      ]
    }
  ];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class RutaCaja { }
