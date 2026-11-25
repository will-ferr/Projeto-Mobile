import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

import { MinhaPageRoutingModule } from './minha-routing.module';
import { MinhaPage } from './minha.page';
import { StudioModule } from '../studio/studio.module';

@NgModule({
  imports: [CommonModule, FormsModule, IonicModule, MinhaPageRoutingModule, StudioModule],
  declarations: [MinhaPage]
})
export class MinhaPageModule {}
