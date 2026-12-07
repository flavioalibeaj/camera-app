import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwipeDirection, SwipeDirective, TAP_SLOP_PX } from './swipe.directive';

@Component({
  imports: [SwipeDirective],
  template: `<div
    appSwipe
    [swipeThreshold]="50"
    [swipePointers]="pointers()"
    (swipeStart)="log.push('start')"
    (swipeMove)="moves.push($event)"
    (swiped)="log.push($event)"
    (tapped)="log.push('tap')"
    (swipeCancel)="log.push('cancel')"
  ></div>`,
})
class HostComponent {
  readonly pointers = signal<'all' | 'touch'>('all');
  readonly log: (SwipeDirection | 'start' | 'tap' | 'cancel')[] = [];
  readonly moves: number[] = [];
}

describe('SwipeDirective', () => {
  let host: HostComponent;
  let el: HTMLElement;

  beforeEach(() => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    host = fixture.componentInstance;
    el = fixture.nativeElement.querySelector('div');
  });

  function gesture(points: [number, number][], pointerType = 'touch', end = 'pointerup'): void {
    const fire = (type: string, [x, y]: [number, number]) =>
      el.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType, clientX: x, clientY: y }));
    fire('pointerdown', points[0]);
    for (const p of points.slice(1)) fire('pointermove', p);
    fire(end, points.at(-1)!);
  }

  it('lets the browser keep vertical scrolling and pinch-zoom', () => {
    expect(el.style.touchAction).toBe('pan-y pinch-zoom');
  });

  it('a tiny movement is a tap', () => {
    gesture([
      [100, 100],
      [100 + TAP_SLOP_PX - 1, 101],
    ]);
    expect(host.log).toEqual(['start', 'tap']);
    expect(host.moves).toEqual([]);
  });

  it('a long drag sideways is a swipe in that direction, reporting the offset as it goes', () => {
    gesture([
      [100, 100],
      [130, 102],
      [160, 104],
    ]);
    expect(host.log).toEqual(['start', 'right']);
    expect(host.moves).toEqual([30, 60, 0]);

    host.log.length = 0;
    gesture([
      [100, 100],
      [40, 100],
    ]);
    expect(host.log).toEqual(['start', 'left']);
  });

  it('a short drag snaps back', () => {
    gesture([
      [100, 100],
      [130, 100],
    ]);
    expect(host.log).toEqual(['start', 'cancel']);
    expect(host.moves.at(-1)).toBe(0);
  });

  it('moving up/down first is a scroll: no swipe, even if it then goes sideways', () => {
    gesture([
      [100, 100],
      [102, 130],
      [200, 130],
    ]);
    expect(host.log).toEqual(['start', 'cancel']);
    expect(host.moves).toEqual([]);
  });

  it('the browser taking over (pointercancel) cancels', () => {
    gesture(
      [
        [100, 100],
        [130, 100],
      ],
      'touch',
      'pointercancel',
    );
    expect(host.log).toEqual(['start', 'cancel']);
  });

  it('touch-only mode ignores the mouse', () => {
    host.pointers.set('touch');
    TestBed.tick();
    gesture(
      [
        [100, 100],
        [200, 100],
      ],
      'mouse',
    );
    expect(host.log).toEqual([]);

    gesture([
      [100, 100],
      [200, 100],
    ]);
    expect(host.log).toEqual(['start', 'right']);
  });
});
