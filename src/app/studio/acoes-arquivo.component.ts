import { Component, Input } from '@angular/core';
import { baixarArquivo, compartilharArquivo, podeCompartilhar } from './imagem';

/** Botões de baixar e compartilhar de uma imagem ou vídeo gerado. */
@Component({
  selector: 'app-acoes-arquivo',
  template: `
    <div class="acoes">
      <ion-button fill="outline" size="small" (click)="baixar()">
        <ion-icon slot="start" name="download-outline"></ion-icon>
        Baixar
      </ion-button>
      <ion-button *ngIf="compartilhavel" fill="outline" size="small" (click)="compartilhar()">
        <ion-icon slot="start" name="share-social-outline"></ion-icon>
        Compartilhar
      </ion-button>
    </div>
    <ion-text color="danger" *ngIf="erro"><p role="alert">{{ erro }}</p></ion-text>
  `,
  styles: ['.acoes { display: flex; justify-content: center; flex-wrap: wrap; gap: 8px; margin: 8px 0 16px; }'],
  standalone: false
})
export class AcoesArquivoComponent {
  @Input({ required: true }) arquivo!: File;
  erro: string | null = null;

  get compartilhavel(): boolean {
    return podeCompartilhar(this.arquivo);
  }

  baixar(): void {
    baixarArquivo(this.arquivo);
  }

  async compartilhar(): Promise<void> {
    this.erro = null;
    try {
      await compartilharArquivo(this.arquivo);
    } catch {
      this.erro = 'Não foi possível compartilhar. Baixe o arquivo e envie por outro app.';
    }
  }
}
