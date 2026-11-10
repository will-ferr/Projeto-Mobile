import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { LoadingController, ToastController } from '@ionic/angular';
import { SupabaseService } from '../services/supabase.service';
import { FirebaseService } from '../services/firebase.service';

@Component({
  selector: 'app-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  standalone: false
})
export class LoginPage implements OnInit {
  modoCadastro = false;
  form: FormGroup;

  constructor(
    private fb: FormBuilder,
    private supabase: SupabaseService,
    private firebase: FirebaseService,
    private router: Router,
    private loadingCtrl: LoadingController,
    private toastCtrl: ToastController
  ) {
    this.form = this.fb.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(6)]]
    });
  }

  ngOnInit(): void {
    // Diagnóstico de conexão do Firebase (teste/dev) — resultado aparece no
    // console do navegador assim que a tela de login abre.
    void this.firebase.verificarConexao();
  }

  alternarModo(): void {
    this.modoCadastro = !this.modoCadastro;
  }

  async enviar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { email, password } = this.form.value;
    const loading = await this.loadingCtrl.create({ message: this.modoCadastro ? 'Criando conta...' : 'Entrando...' });
    await loading.present();

    try {
      const { error } = this.modoCadastro
        ? await this.supabase.signUp(email, password)
        : await this.supabase.signIn(email, password);

      // Roda independente do resultado do Supabase, para o Firebase (teste/
      // dev) poder ser testado mesmo se a produção estiver fora do ar.
      await this.espelharNoFirebase(email, password);

      if (error) {
        throw error;
      }

      if (this.modoCadastro) {
        await this.mostrarToast('Conta criada! Verifique seu e-mail para confirmar o cadastro.');
        this.modoCadastro = false;
      } else {
        this.router.navigateByUrl('/tabs/inicio', { replaceUrl: true });
      }
    } catch (err: any) {
      await this.mostrarToast(err?.message ?? 'Não foi possível concluir a operação.');
    } finally {
      await loading.dismiss();
    }
  }

  /**
   * Espelha o cadastro/login no Firebase de teste (app-login-5c7f3).
   * Best-effort: o Supabase continua sendo a fonte real de autenticação do
   * app, então uma falha aqui (ex.: conta antiga que nunca existiu no
   * Firebase, ou login por e-mail/senha não habilitado no console) não deve
   * impedir o usuário de entrar.
   */
  private async espelharNoFirebase(email: string, password: string): Promise<void> {
    try {
      const credencial = this.modoCadastro
        ? await this.firebase.signUp(email, password)
        : await this.firebase.signIn(email, password);
      console.info(
        `[Firebase] ${this.modoCadastro ? 'cadastro' : 'login'} espelhado com sucesso — uid=${credencial.user.uid}`
      );

      await this.firebase.salvarUsuario(credencial.user.uid, email, { novoCadastro: this.modoCadastro });
      console.info(`[Firebase] usuário salvo no Firestore (usuarios/${credencial.user.uid})`);
    } catch (err) {
      console.warn('[Firebase] não foi possível espelhar a conta.', err);
    }
  }

  private async mostrarToast(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 3000, color: 'medium', position: 'top' });
    await toast.present();
  }
}
