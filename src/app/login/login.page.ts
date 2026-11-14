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

      if (error) {
        throw error;
      }

      const user = await this.firebase.getCurrentUser();
      if (user) {
        await this.firebase.salvarUsuario(user.id, email, { novoCadastro: this.modoCadastro });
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

  private async mostrarToast(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 3000, color: 'medium', position: 'top' });
    await toast.present();
  }
}
