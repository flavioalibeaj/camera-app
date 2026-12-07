import { CdkDrag } from '@angular/cdk/drag-drop';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RemoteMiniComponent } from './remote-mini.component';

describe('RemoteMiniComponent', () => {
  let fixture: ComponentFixture<RemoteMiniComponent>;
  let backs: number;

  beforeEach(() => {
    fixture = TestBed.createComponent(RemoteMiniComponent);
    fixture.componentRef.setInput('name', 'Bob');
    fixture.componentRef.setInput('initial', 'B');
    backs = 0;
    fixture.componentInstance.back.subscribe(() => backs++);
    fixture.detectChanges();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const button = () => el().querySelector('button')!;

  it('shows their video, muted (the big video plays the sound)', () => {
    const video = el().querySelector('video')!;
    expect(video.muted).toBe(true);
    expect(button().getAttribute('aria-label')).toBe('Back to the video call with Bob');
  });

  it('shows their initial when their camera is off', () => {
    fixture.componentRef.setInput('camOff', true);
    fixture.detectChanges();
    expect(el().querySelector('video')).toBeNull();
    expect(el().querySelector('.avatar')!.textContent).toBe('B');
  });

  it('a tap goes back to the call; the click that ends a drag does not', () => {
    button().click();
    expect(backs).toBe(1);

    fixture.debugElement.injector.get(CdkDrag).started.next({} as never);
    button().click(); // the click at the end of the drag
    expect(backs).toBe(1);

    button().click();
    expect(backs).toBe(2);
  });
});
