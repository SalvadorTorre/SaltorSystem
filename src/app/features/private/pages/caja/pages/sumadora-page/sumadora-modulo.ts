import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { SumadoraComponent } from './sumadora';

const routes: Routes = [{ path: '', component: SumadoraComponent }];

@NgModule({
  declarations: [SumadoraComponent],
  imports: [CommonModule, FormsModule, RouterModule.forChild(routes)],
})
export class ModuloSumadora {}
