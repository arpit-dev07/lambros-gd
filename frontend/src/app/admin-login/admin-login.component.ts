import { Component } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-admin-login',
  templateUrl: './admin-login.component.html',
  styleUrls: ['./admin-login.component.scss']
})
export class AdminLoginComponent {
  email = '';
  password = '';

  constructor(private router: Router) {}

  onSubmit(): void {
    if (!this.email.trim() || !this.password.trim()) return;
    this.router.navigate(['/admin/panel']);
  }
}
