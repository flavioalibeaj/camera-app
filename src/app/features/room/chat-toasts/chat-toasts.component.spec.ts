import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ChatEntry, ChatService } from '../../../core/services/chat.service';
import { ChatToastsComponent, MAX_TOASTS, SWIPE_DISMISS_PX, TOAST_MS } from './chat-toasts.component';

class FakeChat {
  panelOpen = signal(false);
  received$ = new Subject<ChatEntry>();
  openPanel = vi.fn(() => this.panelOpen.set(true));
}

const entry = (text: string): ChatEntry => ({ type: 'chat', id: text, from: 'Bob', text, sentAt: 1, mine: false });

describe('ChatToastsComponent', () => {
  let fixture: ComponentFixture<ChatToastsComponent>;
  let chat: FakeChat;

  beforeEach(() => {
    vi.useFakeTimers();
    chat = new FakeChat();
    TestBed.configureTestingModule({
      imports: [ChatToastsComponent],
      providers: [{ provide: ChatService, useValue: chat }],
    });
    fixture = TestBed.createComponent(ChatToastsComponent);
    fixture.detectChanges();
  });

  afterEach(() => vi.useRealTimers());

  const toasts = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.toast')];
  const texts = () => toasts().map((t) => t.querySelector('.text')!.textContent);

  function receive(...messages: string[]): void {
    for (const text of messages) chat.received$.next(entry(text));
    fixture.detectChanges();
  }

  function pointer(toast: HTMLElement, type: string, x: number): void {
    toast.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, bubbles: true }));
    fixture.detectChanges();
  }

  it('pops up a new message with who sent it, and the text as text', () => {
    receive('Hi <b>there</b>');

    expect(toasts()).toHaveLength(1);
    expect(toasts()[0].querySelector('.from')!.textContent).toBe('Bob');
    expect(texts()).toEqual(['Hi <b>there</b>']);
    expect(toasts()[0].querySelector('b')).toBeNull();
  });

  it(`goes away by itself after ${TOAST_MS / 1000} s`, () => {
    receive('one');
    vi.advanceTimersByTime(TOAST_MS - 1);
    fixture.detectChanges();
    expect(toasts()).toHaveLength(1);

    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(toasts()).toHaveLength(0);
  });

  it(`shows at most ${MAX_TOASTS}: a new one pushes out the oldest`, () => {
    receive('1', '2', '3', '4');
    expect(texts()).toEqual(['2', '3', '4']);
  });

  it('swiping sideways dismisses it; a short drag snaps back', () => {
    receive('keep', 'swipe me');
    const [keep, swipe] = toasts();

    pointer(keep, 'pointerdown', 100);
    pointer(keep, 'pointermove', 100 + SWIPE_DISMISS_PX / 2);
    pointer(keep, 'pointerup', 100 + SWIPE_DISMISS_PX / 2);
    expect(texts()).toEqual(['keep', 'swipe me']);

    pointer(swipe, 'pointerdown', 100);
    pointer(swipe, 'pointermove', 100 - SWIPE_DISMISS_PX); // left works too
    pointer(swipe, 'pointerup', 100 - SWIPE_DISMISS_PX);
    expect(texts()).toEqual(['keep']);
    expect(chat.openPanel).not.toHaveBeenCalled();
  });

  it('does not vanish while held', () => {
    receive('held');
    pointer(toasts()[0], 'pointerdown', 100);
    vi.advanceTimersByTime(TOAST_MS * 2);
    fixture.detectChanges();
    expect(toasts()).toHaveLength(1);
  });

  it('a tap (or Enter) opens the chat, which clears the pop-ups', () => {
    receive('one', 'two');
    pointer(toasts()[0], 'pointerdown', 100);
    pointer(toasts()[0], 'pointerup', 100);

    expect(chat.openPanel).toHaveBeenCalled();
    fixture.detectChanges();
    expect(toasts()).toHaveLength(0);

    chat.panelOpen.set(false);
    receive('three');
    toasts()[0].dispatchEvent(new MouseEvent('click', { detail: 0 })); // keyboard
    expect(chat.openPanel).toHaveBeenCalledTimes(2);
  });

  it('nothing pops up while the chat is open', () => {
    chat.panelOpen.set(true);
    fixture.detectChanges();
    receive('already visible in the chat');
    expect(toasts()).toHaveLength(0);
  });
});
