import { Routes } from '@angular/router';
import { HomeGate } from './home-gate';
import { Accounts } from './accounts';
import { ApiKeys } from './api-keys';
import { History } from './history';
import { Login } from './login';
import { NewPost } from './new-post';
import { Security } from './security';
import { Signup } from './signup';
import { VerifyEmail } from './verify-email';
import { Docs } from './docs';

export const routes: Routes = [
  { path: '', component: HomeGate },
  { path: 'login', component: Login },
  { path: 'signup', component: Signup },
  { path: 'register', redirectTo: 'signup' },
  { path: 'verify-email', component: VerifyEmail },
  { path: 'accounts', component: Accounts },
  { path: 'history', component: History },
  { path: 'keys', component: ApiKeys },
  { path: 'security', component: Security },
  { path: 'docs', component: Docs },
  // the composer slides in over whatever page is behind it
  { path: 'post', component: NewPost, outlet: 'drawer' },
  // …and still works when someone opens the link directly
  { path: 'post', component: NewPost },
  { path: '**', redirectTo: '' }
];
