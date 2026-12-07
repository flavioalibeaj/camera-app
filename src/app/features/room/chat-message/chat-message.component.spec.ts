import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChatEntry } from '../../../core/services/chat.service';
import { ChatMessageComponent, SWIPE_REPLY_PX } from './chat-message.component';

const entry = (over: Partial<ChatEntry> = {}): ChatEntry => ({
  type: 'chat',
  id: 'm1',
  from: 'Bob',
  text: 'Hi <b>there</b>',
  sentAt: new Date(2026, 0, 1, 9, 5).getTime(),
  mine: false,
  ...over,
});

describe('ChatMessageComponent', () => {
  let fixture: ComponentFixture<ChatMessageComponent>;

  function render(message: ChatEntry, inputs: Record<string, unknown> = {}): HTMLElement {
    fixture = TestBed.createComponent(ChatMessageComponent);
    fixture.componentRef.setInput('message', message);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the text as text, the name on the first of a group and the time on the last', () => {
    const el = render(entry(), { first: true, last: true });
    expect(el.querySelector('.text')!.textContent).toBe('Hi <b>there</b>');
    expect(el.querySelector('b')).toBeNull();
    expect(el.querySelector('.name')!.textContent).toBe('Bob');
    expect(el.querySelector('.stamp time')!.textContent).toBe('09:05');
    expect(el.dataset['id']).toBe('m1');

    const middle = render(entry(), { first: false, last: false });
    expect(middle.querySelector('.name')).toBeNull();
    expect(middle.querySelector('.stamp')).toBeNull();
  });

  it('my messages: no name, and a tick for how far they got', () => {
    const el = render(entry({ mine: true, status: 'read' }), { last: false });
    expect(el.classList).toContain('mine');
    expect(el.querySelector('.name')).toBeNull();
    const tick = el.querySelector('.status')!;
    expect(tick.getAttribute('aria-label')).toBe('Read');
    expect(tick.classList).toContain('read');
  });

  it('a reply shows its quote; tapping it asks to show the quoted message', () => {
    const el = render(entry({ replyTo: { id: 'm0', from: 'Alice', text: 'Earlier' } }), { quoteFrom: 'You' });
    const shown: string[] = [];
    fixture.componentInstance.showQuoted.subscribe((id) => shown.push(id));

    const quote = el.querySelector<HTMLButtonElement>('.bubble .quote')!;
    expect(quote.querySelector('.quote-name')!.textContent).toBe('You');
    expect(quote.querySelector('.quote-text')!.textContent).toBe('Earlier');
    quote.click();
    expect(shown).toEqual(['m0']);
  });

  it('replies from the button, or from swiping the bubble right', () => {
    const el = render(entry());
    let replies = 0;
    fixture.componentInstance.reply.subscribe(() => replies++);

    el.querySelector<HTMLButtonElement>('[aria-label="Reply"]')!.click();
    expect(replies).toBe(1);

    const bubble = el.querySelector<HTMLElement>('.bubble')!;
    const at = (type: string, x: number) =>
      bubble.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 1, clientX: x, clientY: 0 }));
    at('pointerdown', 0);
    at('pointermove', SWIPE_REPLY_PX + 100); // follows the finger, but only so far
    fixture.detectChanges();
    expect(el.classList).toContain('swiping');
    expect(bubble.style.transform).toBe('translateX(72px)');

    at('pointerup', SWIPE_REPLY_PX + 100);
    fixture.detectChanges();
    expect(replies).toBe(2);
    expect(el.classList).not.toContain('swiping');
    expect(bubble.style.transform).toBe('');

    // Left does nothing (and the bubble doesn't follow).
    at('pointerdown', 200);
    at('pointermove', 100);
    fixture.detectChanges();
    expect(bubble.style.transform).toBe('');
    at('pointerup', 100);
    expect(replies).toBe(2);
  });
});
