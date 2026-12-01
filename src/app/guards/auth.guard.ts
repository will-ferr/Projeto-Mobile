import { Injectable, inject } from '@angular/core';
import { CanActivate, Router, UrlTree } from '@angular/router';
import { BancoService } from '../services/banco.service';

@Injectable({
  providedIn: 'root'
})
export class AuthGuard implements CanActivate {
  private banco = inject(BancoService);
  private router = inject(Router);


  async canActivate(): Promise<boolean | UrlTree> {
    const session = await this.banco.getSession();
    if (session) {
      return true;
    }
    return this.router.createUrlTree(['/login']);
  }
}
