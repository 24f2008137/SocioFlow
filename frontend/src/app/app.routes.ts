import { Routes } from '@angular/router';
import { Home } from './home';
import { Accounts } from './accounts';
import { ApiKeys } from './api-keys';
import { History } from './history';
import { Login } from './login';
import { NewPost } from './new-post';
import { Security } from './security';
import { Signup } from './signup';
import { VerifyEmail } from './verify-email';
import { ModulePlaceholder } from './module-placeholder';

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
  {
    path: 'analytics',
    component: ModulePlaceholder,
    data: {
      title: 'Analytics',
      description: 'Understand what resonates across every channel from a single, clear dashboard.',
      features: ['Reach & impressions', 'Engagement trends', 'Best-time insights']
    }
  },
  {
    path: 'ads',
    component: ModulePlaceholder,
    data: {
      title: 'Google Ads',
      description: 'Bring paid campaign performance next to your organic social publishing.',
      features: ['Campaign overview', 'Spend & conversions', 'Promoted posts']
    }
  },
  { path: '**', redirectTo: '' }
];
