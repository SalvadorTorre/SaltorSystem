import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LogisticaComponent } from './logistica';
import { RutaLogistica } from './logistica-ruta';

@NgModule({
  declarations: [LogisticaComponent],
  imports: [CommonModule, FormsModule, RutaLogistica],
})
export class ModuloLogistica {}
