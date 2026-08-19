import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { TabsPage } from './tabs.page';

const routes: Routes = [
  {
    path: '',
    component: TabsPage,
    children: [
      {
        path: 'inicio',
        loadChildren: () => import('../inicio/inicio.module').then(m => m.InicioPageModule)
      },
      {
        path: 'criar',
        loadChildren: () => import('../criar/criar.module').then(m => m.CriarPageModule)
      },
      {
        path: 'piloto',
        loadChildren: () => import('../piloto/piloto.module').then(m => m.PilotoPageModule)
      },
      {
        path: 'minha',
        loadChildren: () => import('../minha/minha.module').then(m => m.MinhaPageModule)
      },
      {
        path: 'creditos',
        loadChildren: () => import('../creditos/creditos.module').then(m => m.CreditosPageModule)
      },
      {
        path: 'configuracoes',
        loadChildren: () => import('../configuracoes/configuracoes.module').then(m => m.ConfiguracoesPageModule)
      },
      {
        path: '',
        redirectTo: 'inicio',
        pathMatch: 'full'
      }
    ]
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
})
export class TabsPageRoutingModule {}
