import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeChannel } from '../testing/fake-channel';
import { NAME_STORAGE_KEY } from '../utils/display-name.util';
import { MAX_CHAT_LENGTH } from '../utils/data-message.util';
import { ChatService, TYPING_EXPIRE_MS, TYPING_IDLE_MS, TYPING_RESEND_MS } from './chat.service';
import { PeerConnectionService } from './peer-connection.service';

const incoming = (text: string, id = text) => JSON.stringify({ type: 'chat', id, from: 'Bob', text, sentAt: 1 });

describe('ChatService', () => {
  let chat: ChatService;
  let dataChannel: ReturnType<typeof signal<RTCDataChannel | null>>;

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    localStorage.setItem(NAME_STORAGE_KEY, 'Alice');
    dataChannel = signal<RTCDataChannel | null>(null);
    TestBed.configureTestingModule({
      providers: [{ provide: PeerConnectionService, useValue: { dataChannel } }],
    });
    chat = TestBed.inject(ChatService);
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  /** Gives the service a channel (and lets its effects run). */
  function connect(channel = new FakeChannel()): FakeChannel {
    dataChannel.set(channel as unknown as RTCDataChannel);
    TestBed.tick();
    return channel;
  }

  function openChannel(): FakeChannel {
    const channel = connect();
    channel.open();
    TestBed.tick();
    channel.send.mockClear();
    return channel;
  }

  it('send() delivers JSON and shows the message as mine', () => {
    const channel = openChannel();

    expect(chat.send('  Hello Bob  ')).toBe(true);

    const [sent] = channel.sent() as { id: string }[];
    expect(sent).toEqual({ type: 'chat', id: expect.any(String), from: 'Alice', text: 'Hello Bob', sentAt: expect.any(Number) });
    expect(chat.messages()).toEqual([{ ...sent, mine: true, status: 'sent' }]);
  });

  it('send() can reply to a message, carrying a short quote of it', () => {
    const channel = openChannel();
    channel.receive(incoming('x'.repeat(500), 'their-id'));
    channel.send.mockClear();

    chat.send('Answer', chat.messages()[0]);

    const [sent] = channel.sent() as { replyTo: unknown }[];
    expect(sent.replyTo).toEqual({ id: 'their-id', from: 'Bob', text: 'x'.repeat(200) });
    expect(chat.messages()[1].replyTo).toEqual(sent.replyTo);
  });

  it('send() refuses empty or too-long text, and anything before the channel is open', () => {
    expect(chat.send('too early')).toBe(false);
    const channel = connect();
    expect(chat.send('still connecting')).toBe(false);

    channel.open();
    TestBed.tick();
    channel.send.mockClear();
    expect(chat.send('   ')).toBe(false);
    expect(chat.send('x'.repeat(MAX_CHAT_LENGTH + 1))).toBe(false);
    expect(channel.send).not.toHaveBeenCalled();
    expect(chat.messages()).toEqual([]);
  });

  it('counts unread messages while the panel is closed', () => {
    const channel = openChannel();

    channel.receive(incoming('one'));
    channel.receive(incoming('two'));
    expect(chat.unread()).toBe(2);
    expect(chat.messages().map((m) => [m.text, m.mine])).toEqual([
      ['one', false],
      ['two', false],
    ]);

    chat.openPanel();
    expect(chat.unread()).toBe(0);
    channel.receive(incoming('three'));
    expect(chat.unread()).toBe(0); // the panel is open: it's read

    chat.togglePanel();
    expect(chat.panelOpen()).toBe(false);
  });

  describe('typing', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const typingSent = (channel: FakeChannel) => channel.sent().filter((m) => (m as { type: string }).type === 'typing');

    it('says "typing" once, repeats it while typing, and "stopped" after a pause', () => {
      const channel = openChannel();

      chat.notifyTyping('H');
      chat.notifyTyping('He');
      expect(typingSent(channel)).toEqual([{ type: 'typing', typing: true }]);

      vi.advanceTimersByTime(TYPING_RESEND_MS);
      chat.notifyTyping('Hel');
      expect(typingSent(channel)).toHaveLength(2); // the keep-alive

      vi.advanceTimersByTime(TYPING_IDLE_MS);
      expect(typingSent(channel).at(-1)).toEqual({ type: 'typing', typing: false });
    });

    it('says "stopped" when the draft is emptied or the panel closed', () => {
      const channel = openChannel();
      chat.notifyTyping('Hi');
      chat.notifyTyping('');
      expect(typingSent(channel).at(-1)).toEqual({ type: 'typing', typing: false });

      chat.notifyTyping('Hi again');
      chat.closePanel();
      expect(typingSent(channel).at(-1)).toEqual({ type: 'typing', typing: false });

      chat.closePanel(); // not typing any more: nothing to say
      expect(typingSent(channel)).toHaveLength(4);
    });

    it('sending the message ends typing without a separate "stopped"', () => {
      const channel = openChannel();
      chat.notifyTyping('Hi');
      chat.send('Hi');
      vi.advanceTimersByTime(TYPING_IDLE_MS);
      expect(typingSent(channel)).toEqual([{ type: 'typing', typing: true }]);
    });

    it('shows the other person typing until they stop, send, or go quiet', () => {
      const channel = openChannel();

      channel.receive(JSON.stringify({ type: 'typing', typing: true }));
      expect(chat.remoteTyping()).toBe(true);
      channel.receive(JSON.stringify({ type: 'typing', typing: false }));
      expect(chat.remoteTyping()).toBe(false);

      channel.receive(JSON.stringify({ type: 'typing', typing: true }));
      channel.receive(incoming('done'));
      expect(chat.remoteTyping()).toBe(false);

      channel.receive(JSON.stringify({ type: 'typing', typing: true }));
      vi.advanceTimersByTime(TYPING_EXPIRE_MS);
      expect(chat.remoteTyping()).toBe(false); // their "stopped" never came
    });
  });

  describe('delivered / read receipts', () => {
    const receipts = (channel: FakeChannel) => channel.sent().filter((m) => (m as { type: string }).type === 'receipt');

    it('acknowledges their messages: delivered while the panel is closed, read once it opens', () => {
      const channel = openChannel();

      channel.receive(incoming('one'));
      channel.receive(incoming('two'));
      expect(receipts(channel)).toEqual([
        { type: 'receipt', status: 'delivered', ids: ['one'] },
        { type: 'receipt', status: 'delivered', ids: ['two'] },
      ]);

      chat.openPanel();
      expect(receipts(channel).at(-1)).toEqual({ type: 'receipt', status: 'read', ids: ['one', 'two'] });

      channel.receive(incoming('three'));
      expect(receipts(channel).at(-1)).toEqual({ type: 'receipt', status: 'read', ids: ['three'] });

      chat.closePanel();
      chat.openPanel();
      expect(receipts(channel)).toHaveLength(4); // nothing new to mark read
    });

    it('does not mark read while the tab is hidden, and does when it comes back', () => {
      const channel = openChannel();
      chat.openPanel();
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

      channel.receive(incoming('while away'));
      expect(receipts(channel).at(-1)).toEqual({ type: 'receipt', status: 'delivered', ids: ['while away'] });

      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(receipts(channel).at(-1)).toEqual({ type: 'receipt', status: 'read', ids: ['while away'] });
    });

    it('moves my messages from sent to delivered to read, never back', () => {
      const channel = openChannel();
      chat.send('a');
      chat.send('b');
      const [a, b] = chat.messages().map((m) => m.id);
      const status = () => chat.messages().map((m) => m.status);

      channel.receive(JSON.stringify({ type: 'receipt', status: 'delivered', ids: [a] }));
      expect(status()).toEqual(['delivered', 'sent']);

      channel.receive(JSON.stringify({ type: 'receipt', status: 'read', ids: [a, b] }));
      expect(status()).toEqual(['read', 'read']);

      channel.receive(JSON.stringify({ type: 'receipt', status: 'delivered', ids: [b] }));
      expect(status()).toEqual(['read', 'read']);
    });
  });

  it('announces each new message from the other person (not mine, not duplicates)', () => {
    const channel = openChannel();
    const received: string[] = [];
    chat.received$.subscribe((m) => received.push(m.text));

    channel.receive(incoming('hi', 'id-1'));
    channel.receive(incoming('hi', 'id-1'));
    chat.send('mine');
    expect(received).toEqual(['hi']);
  });

  it('ignores invalid and duplicate messages', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const channel = openChannel();

    channel.receive('not json');
    channel.receive(JSON.stringify({ type: 'chat', text: '<b>no id</b>' }));
    channel.receive(incoming('once', 'same-id'));
    channel.receive(incoming('once', 'same-id'));

    expect(chat.messages()).toHaveLength(1);
  });

  it('a new channel (new call) starts a clean chat', () => {
    const first = openChannel();
    first.receive(incoming('old'));

    connect(new FakeChannel());
    expect(chat.messages()).toEqual([]);
    expect(chat.unread()).toBe(0);
    expect(chat.channelOpen()).toBe(false);

    first.receive(incoming('late')); // the old channel is no longer listened to
    expect(chat.messages()).toEqual([]);
  });

  it('when the call closes: no channel, panel closed', () => {
    openChannel();
    chat.openPanel();

    dataChannel.set(null);
    TestBed.tick();

    expect(chat.channelOpen()).toBe(false);
    expect(chat.panelOpen()).toBe(false);
  });

  it('reset() forgets the conversation', () => {
    const channel = openChannel();
    channel.receive(incoming('bye'));

    chat.reset();
    expect(chat.messages()).toEqual([]);
    expect(chat.unread()).toBe(0);
  });
});
