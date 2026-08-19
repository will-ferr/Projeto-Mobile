import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { CreditosPage } from './creditos.page';

const routes: Routes = [
  {
    path: '',
    component: CreditosPage
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class CreditosPageRoutingModule {}
