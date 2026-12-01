import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { LoadingController, ToastController } from '@ionic/angular';
import { BancoService } from '../services/banco.service';
import { TemaService } from '../services/tema.service';
import { Profile } from '../models/models';

@Component({
  selector: 'app-configuracoes',
  templateUrl: './configuracoes.page.html',
  styleUrls: ['./configuracoes.page.scss'],
  standalone: false
})
export class ConfiguracoesPage implements OnInit {
  private fb = inject(FormBuilder);
  private banco = inject(BancoService);
  tema = inject(TemaService);
  private router = inject(Router);
  private loadingCtrl = inject(LoadingController);
  private toastCtrl = inject(ToastController);

  form: FormGroup;
  email = '';
  private perfilAtual: Profile | null = null;

  constructor() {
    this.form = this.fb.group({
      nome_completo: ['', Validators.required],
      telefone: ['']
    });
  }

  ngOnInit(): void {
    this.carregarPerfil();
  }

  async carregarPerfil(): Promise<void> {
    const user = await this.banco.getCurrentUser();
    if (!user) {
      return;
    }
    this.email = user.email ?? '';
    this.perfilAtual = await this.banco.getProfile(user.id);
    this.form.patchValue({
      nome_completo: this.perfilAtual?.nome_completo ?? '',
      telefone: this.perfilAtual?.telefone ?? ''
    });
  }

  async salvar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const loading = await this.loadingCtrl.create({ message: 'Salvando alterações...' });
    await loading.present();
    try {
      const user = await this.banco.getCurrentUser();
      if (!user) {
        return;
      }
      await this.banco.upsertProfile({
        id: user.id,
        nome_completo: this.form.value.nome_completo,
        telefone: this.form.value.telefone,
        plano_atual: this.perfilAtual?.plano_atual ?? null
      });
      const toast = await this.toastCtrl.create({ message: 'Alterações salvas com sucesso.', duration: 2000, color: 'success', position: 'top' });
      await toast.present();
    } catch (err) {
      console.error('[Configurações] falha ao salvar perfil', err);
      const toast = await this.toastCtrl.create({
        message: 'Não foi possível salvar as alterações. Verifique sua conexão e tente de novo.',
        duration: 2500,
        color: 'danger',
        position: 'top'
      });
      await toast.present();
    } finally {
      await loading.dismiss();
    }
  }

  async sair(): Promise<void> {
    await this.banco.signOut();
    this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
