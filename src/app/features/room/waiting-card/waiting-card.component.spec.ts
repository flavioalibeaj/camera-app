import { Clipboard } from '@angular/cdk/clipboard';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { WaitingCardComponent } from './waiting-card.component';

const LINK = 'http://localhost:4200/room/abc-defg-hij';

describe('WaitingCardComponent', () => {
  let fixture: ComponentFixture<WaitingCardComponent>;
  let copy: ReturnType<typeof vi.fn>;
  let open: ReturnType<typeof vi.fn>;

  async function create(): Promise<void> {
    copy = vi.fn(() => true);
    open = vi.fn();
    await TestBed.configureTestingModule({
      imports: [WaitingCardComponent],
      providers: [
        { provide: Clipboard, useValue: { copy } },
        { provide: MatSnackBar, useValue: { open } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(WaitingCardComponent);
    fixture.componentRef.setInput('link', LINK);
    fixture.detectChanges();
  }

  const button = (text: string) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.includes(text));

  afterEach(() => vi.unstubAllGlobals());

  it('shows the room link', async () => {
    await create();
    expect((fixture.nativeElement.querySelector('input') as HTMLInputElement).value).toBe(LINK);
    expect(fixture.nativeElement.textContent).toContain('Waiting for someone to join');
  });

  it('Copy link copies and confirms with a snackbar', async () => {
    await create();
    button('Copy link')!.click();

    expect(copy).toHaveBeenCalledWith(LINK);
    expect(open).toHaveBeenCalledWith('Link copied', undefined, expect.anything());
  });

  it('tells the user when copying fails', async () => {
    await create();
    copy.mockReturnValue(false);
    button('Copy link')!.click();

    expect(open).toHaveBeenCalledWith('Copy failed, select the link instead', undefined, expect.anything());
  });

  it('hides Share when the Web Share API is missing', async () => {
    vi.stubGlobal('navigator', { ...navigator, share: undefined });
    await create();
    expect(button('Share')).toBeUndefined();
  });

  it('Share opens the system share sheet with the link', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, share });
    await create();
    button('Share')!.click();

    expect(share).toHaveBeenCalledWith({ title: 'Join my video call', url: LINK });
  });
});
