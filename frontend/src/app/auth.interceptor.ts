import { HttpClient, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, shareReplay, switchMap, throwError } from 'rxjs';

// shared, so several failed requests cause only one refresh
let refreshing: Observable<unknown> | null = null;

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const http = inject(HttpClient);
  const router = inject(Router);

  return next(req).pipe(catchError(error => {
    const skip = ['/api/auth/login', '/api/auth/refresh'].includes(req.url);
    if (error.status !== 401 || skip) return throwError(() => error);

    refreshing ??= http.post('/api/auth/refresh', {}).pipe(
      finalize(() => refreshing = null),
      shareReplay(1));

    return refreshing.pipe(
      catchError(e => {
        router.navigateByUrl('/login');
        return throwError(() => e);
      }),
      switchMap(() => next(req)));
  }));
};
