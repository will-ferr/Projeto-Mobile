import { Component } from '@angular/core';
import { TemaService } from './services/tema.service';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  standalone: false,
})
export class AppComponent {
  // Injetar aqui garante que o tema salvo é aplicado assim que o app abre,
  // antes de qualquer página renderizar (TemaService é singleton).
  constructor(private tema: TemaService) {}
}
