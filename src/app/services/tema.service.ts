import { Injectable } from '@angular/core';

const CHAVE_TEMA = 'insolit-tema-claro';

/**
 * Fonte única do tema claro/escuro. `providedIn: 'root'` garante uma
 * instância só pro app inteiro — aplicada assim que o AppComponent a
 * injeta, antes de qualquer página renderizar (resolve o tema voltar pro
 * escuro ao reabrir o app).
 */
@Injectable({
  providedIn: 'root'
})
export class TemaService {
  temaClaro = localStorage.getItem(CHAVE_TEMA) === 'true';

  constructor() {
    this.aplicar();
  }

  alternar(): void {
    this.temaClaro = !this.temaClaro;
    localStorage.setItem(CHAVE_TEMA, String(this.temaClaro));
    this.aplicar();
  }

  private aplicar(): void {
    document.body.classList.toggle('light-theme', this.temaClaro);
  }
}
