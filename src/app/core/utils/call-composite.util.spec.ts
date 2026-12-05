import { containRect, drawCallFrame, FrameSource, insetRect } from './call-composite.util';

describe('call-composite.util', () => {
  describe('containRect', () => {
    it('fits a wide picture into a tall box with bars above and below', () => {
      expect(containRect(1280, 720, 720, 1280)).toEqual({ x: 0, y: 438, width: 720, height: 405 });
    });

    it('fits a tall picture into a wide box with bars left and right', () => {
      expect(containRect(720, 1280, 1280, 720)).toEqual({ x: 438, y: 0, width: 405, height: 720 });
    });

    it('fills the box exactly when the shapes match', () => {
      expect(containRect(640, 360, 1280, 720)).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
    });
  });

  describe('insetRect', () => {
    it('sits in the bottom-right corner and keeps the aspect ratio', () => {
      const r = insetRect(640, 480, 1280, 720);
      expect(r.width).toBe(180); // 25% of 720
      expect(r.height).toBe(135); // 4:3
      expect(r.x + r.width).toBeLessThan(1280);
      expect(r.y + r.height).toBeLessThan(720);
      expect(r.x).toBeGreaterThan(1280 / 2);
      expect(r.y).toBeGreaterThan(720 / 2);
    });
  });

  describe('drawCallFrame', () => {
    function fakeCtx() {
      return { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() } as unknown as CanvasRenderingContext2D & {
        fillRect: ReturnType<typeof vi.fn>;
        drawImage: ReturnType<typeof vi.fn>;
      };
    }
    const remote: FrameSource = { source: {} as CanvasImageSource, width: 1280, height: 720 };
    const local: FrameSource = { source: {} as CanvasImageSource, width: 640, height: 480 };

    it('paints black, then their video, then yours on top', () => {
      const ctx = fakeCtx();
      drawCallFrame(ctx, 1280, 720, remote, local);

      expect(ctx.fillRect).toHaveBeenNthCalledWith(1, 0, 0, 1280, 720);
      expect(ctx.drawImage).toHaveBeenCalledTimes(2);
      expect(ctx.drawImage.mock.calls[0]).toEqual([remote.source, 0, 0, 1280, 720]);
      expect(ctx.drawImage.mock.calls[1][0]).toBe(local.source);
    });

    it('skips a missing source or one without a frame yet', () => {
      const ctx = fakeCtx();
      drawCallFrame(ctx, 1280, 720, { ...remote, width: 0, height: 0 }, null);

      expect(ctx.fillRect).toHaveBeenCalledTimes(1); // just the black background
      expect(ctx.drawImage).not.toHaveBeenCalled();
    });
  });
});
