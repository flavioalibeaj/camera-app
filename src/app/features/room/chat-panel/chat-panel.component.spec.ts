import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CallService } from '../../../core/services/call.service';
import { ChatEntry, ChatService } from '../../../core/services/chat.service';
import { ChatPanelComponent } from './chat-panel.component';

class FakeChat {
  messages = signal<ChatEntry[]>([]);
  channelOpen = signal(true);
  send = vi.fn(() => true);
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

  it('shows my messages and theirs, with name and time', () => {
    chat.messages.set([entry('Hi Bob', true), entry('Hi <b>Alice</b>', false)]);
    fixture.detectChanges();

    const [mine, theirs] = [...el().querySelectorAll('.message')];
    expect(mine.classList).toContain('mine');
    expect(mine.textContent).toContain('You · 09:05');
    expect(theirs.classList).not.toContain('mine');
    expect(theirs.textContent).toContain('Bob · 09:05');
    // Shown as text, never as HTML.
    expect(theirs.querySelector('b')).toBeNull();
    expect(theirs.querySelector('.bubble')!.textContent).toBe('Hi <b>Alice</b>');
  });

  it('Enter sends and clears the box', () => {
    type('Hello');
    const event = pressEnter();

    expect(event.defaultPrevented).toBe(true);
    expect(chat.send).toHaveBeenCalledWith('Hello');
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
    expect(chat.send).toHaveBeenCalledWith('Hey');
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
