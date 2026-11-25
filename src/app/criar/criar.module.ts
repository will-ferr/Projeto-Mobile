import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { CriarPageRoutingModule } from './criar-routing.module';
import { CriarPage } from './criar.page';
import { StudioModule } from '../studio/studio.module';

@NgModule({
  imports: [CommonModule, FormsModule, IonicModule, CriarPageRoutingModule, StudioModule],
  declarations: [CriarPage]
})
export class CriarPageModule {}
