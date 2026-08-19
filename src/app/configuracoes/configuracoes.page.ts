import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { LoadingController, ToastController } from '@ionic/angular';
import { SupabaseService } from '../services/supabase.service';
import { Profile } from '../models/models';

const CHAVE_TEMA = 'insolit-tema-claro';

@Component({
  selector: 'app-configuracoes',
  templateUrl: './configuracoes.page.html',
  styleUrls: ['./configuracoes.page.scss'],
  standalone: false
})
export class ConfiguracoesPage implements OnInit {
  form: FormGroup;
  email = '';
  temaClaro = false;
  private perfilAtual: Profile | null = null;

  constructor(
    private fb: FormBuilder,
    private supabase: SupabaseService,
    private router: Router,
    private loadingCtrl: LoadingController,
    private toastCtrl: ToastController
  ) {
    this.form = this.fb.group({
      nome_completo: ['', Validators.required],
      telefone: ['']
    });
  }

  ngOnInit(): void {
    this.temaClaro = localStorage.getItem(CHAVE_TEMA) === 'true';
    this.aplicarTema();
    this.carregarPerfil();
  }

  async carregarPerfil(): Promise<void> {
    const user = await this.supabase.getCurrentUser();
    if (!user) {
      return;
    }
    this.email = user.email ?? '';
    this.perfilAtual = await this.supabase.getProfile(user.id);
    this.form.patchValue({
      nome_completo: this.perfilAtual?.nome_completo ?? '',
      telefone: this.perfilAtual?.telefone ?? ''
    });
  }

  alternarTema(): void {
    this.temaClaro = !this.temaClaro;
    localStorage.setItem(CHAVE_TEMA, String(this.temaClaro));
    this.aplicarTema();
  }

  private aplicarTema(): void {
    document.body.classList.toggle('light-theme', this.temaClaro);
  }

  async salvar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const loading = await this.loadingCtrl.create({ message: 'Salvando alterações...' });
    await loading.present();
    try {
      const user = await this.supabase.getCurrentUser();
      if (!user) {
        return;
      }
      await this.supabase.upsertProfile({
        id: user.id,
        nome_completo: this.form.value.nome_completo,
        telefone: this.form.value.telefone,
        plano_atual: this.perfilAtual?.plano_atual ?? null
      });
      const toast = await this.toastCtrl.create({ message: 'Alterações salvas com sucesso.', duration: 2000, color: 'success', position: 'top' });
      await toast.present();
    } catch (err: any) {
      const toast = await this.toastCtrl.create({ message: err?.message ?? 'Não foi possível salvar.', duration: 2500, color: 'danger', position: 'top' });
      await toast.present();
    } finally {
      await loading.dismiss();
    }
  }

  async sair(): Promise<void> {
    await this.supabase.signOut();
    this.router.navigateByUrl('/login', { replaceUrl: true });
  }
}
