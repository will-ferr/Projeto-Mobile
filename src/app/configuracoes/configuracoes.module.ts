import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { ConfiguracoesPageRoutingModule } from './configuracoes-routing.module';
import { ConfiguracoesPage } from './configuracoes.page';

@NgModule({
  imports: [CommonModule, FormsModule, ReactiveFormsModule, IonicModule, ConfiguracoesPageRoutingModule],
  declarations: [ConfiguracoesPage]
})
export class ConfiguracoesPageModule {}
