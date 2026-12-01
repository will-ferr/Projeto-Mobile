import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { TemaService } from './services/tema.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  standalone: false,
})
export class AppComponent implements OnInit, OnDestroy {
  private tema = inject(TemaService);

  /** Mostra um aviso fixo no topo do app sempre que o aparelho perder a conexão. */
  semConexao = !navigator.onLine;

  private readonly aoFicarOnline = () => (this.semConexao = false);
  private readonly aoFicarOffline = () => (this.semConexao = true);

  ngOnInit(): void {
    window.addEventListener('online', this.aoFicarOnline);
    window.addEventListener('offline', this.aoFicarOffline);
  }

  ngOnDestroy(): void {
    window.removeEventListener('online', this.aoFicarOnline);
    window.removeEventListener('offline', this.aoFicarOffline);
  }
}
