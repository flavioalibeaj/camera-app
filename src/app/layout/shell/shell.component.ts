import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { MediaStorageService } from '../../core/services/media-storage.service';
import { ThemeMode, ThemeService } from '../../core/services/theme.service';
import { formatBytes } from '../../core/utils/format.util';

interface NavLink {
  path: string;
  icon: string;
  label: string;
}

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatListModule,
    MatMenuModule,
    MatProgressBarModule,
    MatSidenavModule,
    MatTooltipModule,
  ],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellComponent implements OnInit {
  protected readonly theme = inject(ThemeService);
  protected readonly storage = inject(MediaStorageService);

  protected readonly links: NavLink[] = [
    { path: '/call', icon: 'video_call', label: 'Call' },
    // { path: '/camera', icon: 'photo_camera', label: 'Camera' },
    // { path: '/gallery', icon: 'photo_library', label: 'Gallery' },
  ];

  private readonly router = inject(Router);

  /** In a call the video gets the whole screen: no toolbar, no navigation. */
  protected readonly inRoom = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => isRoomUrl(e.urlAfterRedirects)),
    ),
    { initialValue: isRoomUrl(this.router.url) },
  );

  protected readonly isHandset = toSignal(
    inject(BreakpointObserver)
      .observe(Breakpoints.Handset)
      .pipe(map((r) => r.matches)),
    { initialValue: false },
  );

  protected readonly usageLabel = computed(() => {
    const u = this.storage.usage();
    return u ? `${formatBytes(u.usage)} of ${formatBytes(u.quota)} used` : '';
  });

  protected readonly themeOptions: { mode: ThemeMode; label: string; icon: string }[] = [
    { mode: 'system', label: 'System theme', icon: 'brightness_auto' },
    { mode: 'light', label: 'Light theme', icon: 'light_mode' },
    { mode: 'dark', label: 'Dark theme', icon: 'dark_mode' },
  ];

  ngOnInit(): void {
    void this.storage.refresh();
    void this.storage.updateUsage();
  }
}

function isRoomUrl(url: string): boolean {
  return url.startsWith('/room/');
}
