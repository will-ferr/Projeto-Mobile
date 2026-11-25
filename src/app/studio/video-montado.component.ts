import { Component, Input, OnDestroy, OnInit } from '@angular/core';
import { nomeArquivo } from './imagem';
import { gerarVideo } from './video';

/** Monta o vídeo a partir das imagens assim que aparece na tela e mostra o resultado. */
@Component({
  selector: 'app-video-montado',
  template: `
    <div class="estado" *ngIf="montando">
      <ion-spinner name="crescent"></ion-spinner>
      <p role="status">Montando o vídeo no seu aparelho. Mantenha o app aberto.</p>
    </div>
    <div class="estado" *ngIf="erro">
      <ion-text color="danger"><p role="alert">{{ erro }}</p></ion-text>
      <ion-button fill="outline" size="small" (click)="montar()">Tentar novamente</ion-button>
    </div>
    <ng-container *ngIf="url && arquivo">
      <video [src]="url" controls autoplay loop muted playsinline></video>
      <app-acoes-arquivo [arquivo]="arquivo"></app-acoes-arquivo>
    </ng-container>
  `,
  styles: [
    ':host { display: block; width: 100%; }',
    '.estado { text-align: center; padding: 16px; }',
    'video { width: 100%; max-height: 420px; border-radius: 12px; background: #000; }'
  ],
  standalone: false
})
export class VideoMontadoComponent implements OnInit, OnDestroy {
  @Input({ required: true }) imagens: string[] = [];
  @Input() titulo: string | null = null;

  montando = false;
  erro: string | null = null;
  url: string | null = null;
  arquivo: File | null = null;

  private destruido = false;

  ngOnInit(): void {
    this.montar();
  }

  ngOnDestroy(): void {
    this.destruido = true;
    if (this.url) URL.revokeObjectURL(this.url);
  }

  async montar(): Promise<void> {
    this.montando = true;
    this.erro = null;
    try {
      const video = await gerarVideo(this.imagens, { titulo: this.titulo });
      if (this.destruido) return;
      const extensao = video.type.endsWith('mp4') ? 'mp4' : 'webm';
      this.arquivo = new File([video], nomeArquivo(this.titulo, extensao), { type: video.type });
      this.url = URL.createObjectURL(video);
    } catch (e) {
      this.erro = e instanceof Error ? e.message : 'Não foi possível montar o vídeo.';
    } finally {
      this.montando = false;
    }
  }
}
