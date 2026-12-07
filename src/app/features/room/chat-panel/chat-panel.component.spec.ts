import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CallService } from '../../../core/services/call.service';
import { ChatEntry, ChatService } from '../../../core/services/chat.service';
import { ChatPanelComponent } from './chat-panel.component';

class FakeChat {
  messages = signal<ChatEntry[]>([]);
  channelOpen = signal(true);
  remoteTyping = signal(false);
  send = vi.fn(() => true);
  notifyTyping = vi.fn();
  closePanel = vi.fn();
}

const entry = (text: string, mine: boolean): ChatEntry => ({
  type: 'chat',
  id: text,
  from: mine ? 'Alice' : 'Bob',
  text,
  sentAt: new Date(2026, 0, 1, 9, 5).getTime(),
  mine,
});

describe('ChatPanelComponent', () => {
  let fixture: ComponentFixture<ChatPanelComponent>;
  let chat: FakeChat;

  beforeEach(async () => {
    chat = new FakeChat();
    await TestBed.configureTestingModule({
      imports: [ChatPanelComponent],
      providers: [
        { provide: ChatService, useValue: chat },
        { provide: CallService, useValue: { peerName: signal('Bob') } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ChatPanelComponent);
    fixture.detectChanges();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const textarea = () => el().querySelector('textarea')!;
  const sendButton = () => el().querySelector('[aria-label="Send message"]') as HTMLButtonElement;

  function type(text: string): void {
    textarea().value = text;
    textarea().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function pressEnter(shiftKey = false): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: 'Enter', shiftKey, cancelable: true });
    textarea().dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  it('explains that chat is peer-to-peer when empty', () => {
    expect(el().textContent).toContain('Messages go straight to Bob and disappear when the call ends');
  });

  it('shows my messages and theirs, with the time in the bubble', () => {
    chat.messages.set([entry('Hi Bob', true), entry('Hi <b>Alice</b>', false)]);
    fixture.detectChanges();

    const [mine, theirs] = [...el().querySelectorAll('.message')];
    expect(mine.classList).toContain('mine');
    expect(mine.querySelector('.name')).toBeNull(); // no "You" label
    expect(mine.querySelector('.bubble .stamp')!.textContent).toContain('09:05');
    expect(theirs.classList).not.toContain('mine');
    expect(theirs.querySelector('.name')!.textContent).toBe('Bob');
    expect(theirs.querySelector('.bubble .stamp')!.textContent).toContain('09:05');
    // Shown as text, never as HTML.
    expect(theirs.querySelector('b')).toBeNull();
    expect(theirs.querySelector('.text')!.textContent).toBe('Hi <b>Alice</b>');
  });

  it('groups back-to-back messages: name once on top, time once at the end', () => {
    const at = (text: string, mine: boolean, minute: number): ChatEntry => ({
      ...entry(text, mine),
      sentAt: new Date(2026, 0, 1, 9, minute).getTime(),
    });
    chat.messages.set([at('a', false, 5), at('b', false, 5), at('c', false, 6), at('d', true, 6)]);
    fixture.detectChanges();

    const rows = [...el().querySelectorAll('.message')];
    expect(rows.map((r) => r.querySelector('.name')?.textContent)).toEqual(['Bob', undefined, 'Bob', undefined]);
    expect(rows.map((r) => r.querySelector('time')?.textContent)).toEqual([undefined, '09:05', '09:06', '09:06']);
  });

  it('shows a tick for how far my messages got', () => {
    chat.messages.set([
      { ...entry('a', true), status: 'sent' },
      { ...entry('b', true), status: 'delivered' },
      { ...entry('c', true), status: 'read' },
      entry('d', false),
    ]);
    fixture.detectChanges();

    const ticks = [...el().querySelectorAll('.message')].map((m) => m.querySelector('.status'));
    expect(ticks.map((t) => t?.getAttribute('aria-label'))).toEqual(['Sent', 'Delivered', 'Read', undefined]);
    expect(ticks.map((t) => t?.textContent?.trim())).toEqual(['done', 'done_all', 'done_all', undefined]);
    expect(ticks[2]!.classList).toContain('read');
  });

  it('shows when the other person is typing', () => {
    expect(el().querySelector('.typing')!.textContent!.trim()).toBe('');
    chat.remoteTyping.set(true);
    fixture.detectChanges();
    expect(el().querySelector('.typing')!.textContent).toContain('Bob is typing…');
  });

  it('reports every change to the draft as typing', () => {
    type('Hel');
    expect(chat.notifyTyping).toHaveBeenCalledWith('Hel');
  });

  describe('replies', () => {
    const reply = (index: number) =>
      (el().querySelectorAll('.message')[index].querySelector('[aria-label="Reply"]') as HTMLButtonElement).click();
    const replyBar = () => el().querySelector('.reply-bar');

    beforeEach(() => {
      chat.messages.set([entry('Mine', true), entry('Theirs', false)]);
      fixture.detectChanges();
    });

    it('reply to theirs: shows who and what above the box, and sends it as a reply', () => {
      reply(1);
      fixture.detectChanges();
      expect(replyBar()!.textContent).toContain('Replying to Bob');
      expect(replyBar()!.textContent).toContain('Theirs');
      expect(document.activeElement).toBe(textarea());

      type('Answer');
      pressEnter();
      expect(chat.send).toHaveBeenCalledWith('Answer', chat.messages()[1]);
      expect(replyBar()).toBeNull(); // done
    });

    it('can reply to my own message too', () => {
      reply(0);
      fixture.detectChanges();
      expect(replyBar()!.textContent).toContain('Replying to yourself');
    });

    it('the close button and Esc cancel the reply', () => {
      reply(1);
      fixture.detectChanges();
      (el().querySelector('[aria-label="Cancel reply"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(replyBar()).toBeNull();

      reply(1);
      fixture.detectChanges();
      textarea().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      fixture.detectChanges();
      expect(replyBar()).toBeNull();
    });

    it('swiping a message right (touch) replies to it; a short swipe does not', () => {
      const bubble = el().querySelectorAll('.bubble')[1] as HTMLElement;
      const swipe = (dx: number) => {
        const at = (type: string, x: number) =>
          bubble.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 1, clientX: x, clientY: 100 }));
        at('pointerdown', 10);
        at('pointermove', 10 + dx);
        fixture.detectChanges();
        at('pointerup', 10 + dx);
        fixture.detectChanges();
      };

      swipe(20);
      expect(replyBar()).toBeNull();
      swipe(80);
      expect(replyBar()!.textContent).toContain('Replying to Bob');
    });

    it('shows the quote in a reply, "You" for my own message, and tapping it jumps there', () => {
      const scrollIntoView = vi.fn();
      Element.prototype.scrollIntoView = scrollIntoView;
      chat.messages.update((list) => [
        ...list,
        { ...entry('Re: mine', false), replyTo: { id: 'Mine', from: 'Alice', text: 'Mine' } },
        { ...entry('Re: theirs', true), replyTo: { id: 'Theirs', from: 'Bob', text: 'Theirs' } },
      ]);
      fixture.detectChanges();

      const quotes = [...el().querySelectorAll('.bubble .quote')];
      expect(quotes.map((q) => q.querySelector('.quote-name')!.textContent)).toEqual(['You', 'Bob']);

      (quotes[0] as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(scrollIntoView).toHaveBeenCalled();
      expect(el().querySelector('[data-id="Mine"]')!.classList).toContain('flash');
    });
  });

  it('Enter sends and clears the box', () => {
    type('Hello');
    const event = pressEnter();

    expect(event.defaultPrevented).toBe(true);
    expect(chat.send).toHaveBeenCalledWith('Hello', null);
    expect(textarea().value).toBe('');
  });

  it('Shift+Enter makes a new line instead of sending', () => {
    type('line one');
    const event = pressEnter(true);

    expect(event.defaultPrevented).toBe(false);
    expect(chat.send).not.toHaveBeenCalled();
  });

  it('the send button submits, and is disabled for blank text', () => {
    expect(sendButton().disabled).toBe(true);
    type('   ');
    expect(sendButton().disabled).toBe(true);

    type('Hey');
    sendButton().click();
    expect(chat.send).toHaveBeenCalledWith('Hey', null);
  });

  it('keeps the text when sending fails', () => {
    chat.send.mockReturnValueOnce(false);
    type('Hello');
    pressEnter();

    expect(textarea().value).toBe('Hello');
  });

  it('is disabled until the data channel is open', () => {
    chat.channelOpen.set(false);
    fixture.detectChanges();

    expect(textarea().disabled).toBe(true);
    expect(textarea().placeholder).toBe('Connecting…');
  });

  it('shows a counter near the limit', () => {
    type('x'.repeat(950));
    expect(el().textContent).toContain('950 / 1000');
  });

  it('the close button closes the panel', () => {
    (el().querySelector('[aria-label="Close chat"]') as HTMLButtonElement).click();
    expect(chat.closePanel).toHaveBeenCalled();
  });
});
