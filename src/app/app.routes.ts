import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'call' },
  // {
  //   path: 'camera',
  //   loadComponent: () => import('./features/camera/camera.component').then((m) => m.CameraComponent),
  //   title: 'Camera',
  // },
  // {
  //   path: 'gallery',
  //   loadComponent: () => import('./features/gallery/gallery.component').then((m) => m.GalleryComponent),
  //   title: 'Gallery',
  // },
  {
    path: 'call',
    loadComponent: () => import('./features/lobby/lobby.component').then((m) => m.LobbyComponent),
    title: 'Call',
  },
  {
    // `:id` is bound to RoomComponent's `id` input by withComponentInputBinding().
    path: 'room/:id',
    loadComponent: () => import('./features/room/room.component').then((m) => m.RoomComponent),
    title: 'Room',
  },
  { path: '**', redirectTo: 'call' },
];
