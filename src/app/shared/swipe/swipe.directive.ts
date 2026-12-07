import { Directive, ElementRef, inject, input, output } from '@angular/core';

export type SwipeDirection = 'left' | 'right';

/** Less movement than this is a tap, not a drag. */
export const TAP_SLOP_PX = 6;

/**
 * Horizontal swipes on any element, with Pointer Events (finger, pen, mouse).
 *
 * - Moving less than TAP_SLOP_PX and letting go is a `tapped`.
 * - Moving mostly up/down first is a scroll: the gesture is dropped
 *   (`swipeCancel`) and the page scrolls as usual.
 * - Moving sideways is a drag: `swipeMove` reports the offset as it goes
 *   (and 0 when it ends), then `swiped` if it went at least `swipeThreshold`
 *   px, or `swipeCancel` if it was let go too early (to snap back).
 *
 * `touch-action: pan-y pinch-zoom` hands sideways touches to us while the
 * browser keeps vertical scrolling and pinch-zoom.
 */
@Directive({
  selector: '[appSwipe]',
  host: {
    style: 'touch-action: pan-y pinch-zoom',
    '(pointerdown)': 'onDown($event)',
    '(pointermove)': 'onMove($event)',
    '(pointerup)': 'onUp()',
    '(pointercancel)': 'onCancel()',
  },
})
export class SwipeDirective {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);

  /** How far (px) a drag must go to count as a swipe. */
  readonly swipeThreshold = input(80);
  /** `touch`: fingers and pens only, for when a mouse has its own way (a button). */
  readonly swipePointers = input<'all' | 'touch'>('all');

  /** A pointer went down: a tap or a swipe may follow. */
  readonly swipeStart = output<void>();
  /** The horizontal offset while dragging; 0 once the drag is over. */
  readonly swipeMove = output<number>();
  readonly swiped = output<SwipeDirection>();
  readonly tapped = output<void>();
  /** No tap and no swipe after all: a scroll, a short drag, or the browser took over. */
  readonly swipeCancel = output<void>();

  private start: { x: number; y: number; pointerId: number } | null = null;
  private dragging = false;
  private dx = 0;

  protected onDown(event: PointerEvent): void {
    if (this.swipePointers() === 'touch' && event.pointerType === 'mouse') return;
    this.start = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    this.dragging = false;
    this.dx = 0;
    this.swipeStart.emit();
  }

  protected onMove(event: PointerEvent): void {
    const start = this.start;
    if (!start || event.pointerId !== start.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;

    if (!this.dragging) {
      if (Math.abs(dx) < TAP_SLOP_PX && Math.abs(dy) < TAP_SLOP_PX) return; // still a tap
      if (Math.abs(dy) > Math.abs(dx)) {
        this.start = null; // a scroll, not a swipe
        this.swipeCancel.emit();
        return;
      }
      this.dragging = true;
      // Keep getting moves even if the pointer leaves the element. Only once
      // dragging, so taps still reach buttons inside (and video controls).
      try {
        this.el.nativeElement.setPointerCapture(event.pointerId);
      } catch {
        // Not an active pointer (e.g. a synthetic event): moves on the element still work.
      }
    }
    this.dx = dx;
    this.swipeMove.emit(dx);
  }

  protected onUp(): void {
    if (!this.start) return;
    const { dragging, dx } = this;
    this.reset();
    if (!dragging) this.tapped.emit();
    else if (Math.abs(dx) >= this.swipeThreshold()) this.swiped.emit(dx > 0 ? 'right' : 'left');
    else this.swipeCancel.emit();
  }

  protected onCancel(): void {
    if (!this.start) return;
    this.reset();
    this.swipeCancel.emit();
  }

  private reset(): void {
    const wasDragging = this.dragging;
    this.start = null;
    this.dragging = false;
    this.dx = 0;
    if (wasDragging) this.swipeMove.emit(0);
  }
}
