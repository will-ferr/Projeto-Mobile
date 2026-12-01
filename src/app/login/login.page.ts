import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { LoadingController, ToastController } from '@ionic/angular';
import { BancoService } from '../services/banco.service';
import { FirebaseService, traduzirErroAuth } from '../services/firebase.service';

@Component({
  selector: 'app-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  standalone: false
})
export class LoginPage implements OnInit {
  private fb = inject(FormBuilder);
  private banco = inject(BancoService);
  private firebase = inject(FirebaseService);
  private router = inject(Router);
  private loadingCtrl = inject(LoadingController);
  private toastCtrl = inject(ToastController);

  modoCadastro = false;
  form: FormGroup;

  constructor() {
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
        ? await this.banco.signUp(email, password)
        : await this.banco.signIn(email, password);

      if (error) {
        throw error;
      }

      const user = await this.firebase.getCurrentUser();
      if (user) {
        await this.firebase.salvarUsuario(user.id, email, { novoCadastro: this.modoCadastro });
      }

      // O Firebase já autentica na hora do cadastro (sem exigir confirmação
      // de e-mail), então cadastro e login seguem direto pro app.
      this.router.navigateByUrl('/tabs/inicio', { replaceUrl: true });
    } catch (err: any) {
      console.error('[Login] falha ao autenticar', err);
      await this.mostrarToast(traduzirErroAuth(err));
    } finally {
      await loading.dismiss();
    }
  }

  private async mostrarToast(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 3000, color: 'medium', position: 'top' });
    await toast.present();
  }
}
