import { Routes } from '@angular/router';
import { Accounts } from './accounts';
import { ApiKeys } from './api-keys';
import { History } from './history';
import { Home } from './home';
import { Login } from './login';
import { NewPost } from './new-post';
import { Security } from './security';
import { Signup } from './signup';
import { VerifyEmail } from './verify-email';

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'login', component: Login },
  { path: 'signup', component: Signup },
  { path: 'register', redirectTo: 'signup' },
  { path: 'verify-email', component: VerifyEmail },
  { path: 'accounts', component: Accounts },
  { path: 'post', component: NewPost },
  { path: 'history', component: History },
  { path: 'keys', component: ApiKeys },
  { path: 'security', component: Security },
  { path: '**', redirectTo: '' }
];