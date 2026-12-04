import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'camera' },
  {
    path: 'camera',
    loadComponent: () => import('./features/camera/camera.component').then((m) => m.CameraComponent),
    title: 'Camera',
  },
  {
    path: 'gallery',
    loadComponent: () => import('./features/gallery/gallery.component').then((m) => m.GalleryComponent),
    title: 'Gallery',
  },
  { path: '**', redirectTo: 'camera' },
];
