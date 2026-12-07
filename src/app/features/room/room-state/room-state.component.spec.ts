import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { CallState } from '../../../core/services/call.service';
import { RoomStateComponent } from './room-state.component';

describe('RoomStateComponent', () => {
  let fixture: ComponentFixture<RoomStateComponent>;
  let events: string[];

  beforeEach(() => {
    fixture = TestBed.createComponent(RoomStateComponent);
    fixture.componentRef.setInput('state', 'idle');
    fixture.componentRef.setInput('peerLabel', 'Bob');
    fixture.componentRef.setInput('link', 'https://example.test/room/abc-defg-hij');
    events = [];
    fixture.componentInstance.backToLobby.subscribe(() => events.push('lobby'));
    fixture.componentInstance.retry.subscribe(() => events.push('retry'));
    fixture.detectChanges();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.includes(label)) as HTMLButtonElement;

  function show(state: CallState): void {
    fixture.componentRef.setInput('state', state);
    fixture.detectChanges();
  }

  it.each<[CallState, string]>([
    ['idle', 'Starting your camera…'],
    ['getting-media', 'Starting your camera…'],
    ['connecting', 'Connecting to Bob…'],
    ['peer-left', 'Bob left'],
    ['reconnecting', 'Connection lost. Reconnecting…'],
    ['room-full', 'This room is full'],
  ])('%s: "%s"', (state, expected) => {
    show(state);
    expect(text()).toContain(expected);
  });

  it('waiting: the card with the link to share', () => {
    show('waiting');
    expect(el().querySelector<HTMLInputElement>('app-waiting-card input')!.value).toBe('https://example.test/room/abc-defg-hij');
  });

  it('in a call (or ended): nothing over the video', () => {
    for (const state of ['in-call', 'ended'] as const) {
      show(state);
      expect(text()).toBe('');
    }
  });

  it('a broken link explains itself, whatever the state', () => {
    fixture.componentRef.setInput('validRoom', false);
    show('connecting');
    expect(text()).toContain("That's not a valid room link");
    expect(text()).not.toContain('Connecting');

    button('Back to lobby').click();
    expect(events).toEqual(['lobby']);
  });

  it('room full and camera errors lead back to the lobby; errors can be retried', () => {
    show('room-full');
    button('Back to lobby').click();

    fixture.componentRef.setInput('cameraError', 'permission-denied');
    show('error');
    expect(el().querySelector('app-permission-card')).toBeTruthy();
    el().querySelector<HTMLButtonElement>('app-permission-card button')!.click();
    button('Back to lobby').click();
    expect(events).toEqual(['lobby', 'retry', 'lobby']);
  });
});
