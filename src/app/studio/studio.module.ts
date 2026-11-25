import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { IonicModule } from '@ionic/angular';

import { AcoesArquivoComponent } from './acoes-arquivo.component';
import { VideoMontadoComponent } from './video-montado.component';

@NgModule({
  imports: [CommonModule, IonicModule],
  declarations: [AcoesArquivoComponent, VideoMontadoComponent],
  exports: [AcoesArquivoComponent, VideoMontadoComponent]
})
export class StudioModule {}
