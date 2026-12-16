import {
  ZOOM_MAX,
  ZOOM_MIN,
  anchorScroll,
  clampZoom,
  doubleTapZoom,
  isDoubleTap,
  midpoint,
  pinchZoom,
} from './zoom-gestures';

describe('zoom gestures', () => {
  describe('clampZoom', () => {
    it('keeps whole percents within 25–300', () => {
      expect(clampZoom(150.4)).toBe(150);
      expect(clampZoom(10)).toBe(ZOOM_MIN);
      expect(clampZoom(900)).toBe(ZOOM_MAX);
    });

    it('turns a non-number into 100', () => {
      expect(clampZoom(Number.NaN)).toBe(100);
      expect(clampZoom(Number.POSITIVE_INFINITY)).toBe(100);
    });
  });

  describe('pinchZoom', () => {
    it('scales the starting zoom by the change in the fingers’ distance', () => {
      expect(pinchZoom(100, 100, 200)).toBe(200);
      expect(pinchZoom(100, 200, 100)).toBe(50);
      expect(pinchZoom(150, 120, 160)).toBe(200);
    });

    it('stops at 25% and 300%', () => {
      expect(pinchZoom(100, 100, 10)).toBe(25);
      expect(pinchZoom(200, 100, 400)).toBe(300);
    });

    it('keeps the zoom when the fingers started on one point', () => {
      expect(pinchZoom(120, 0, 50)).toBe(120);
    });
  });

  it('midpoint is halfway between the fingers', () => {
    expect(midpoint({ x: 0, y: 10 }, { x: 100, y: 30 })).toEqual({ x: 50, y: 20 });
  });

  describe('double tap', () => {
    it('toggles between 100% and 200%', () => {
      expect(doubleTapZoom(100)).toBe(200);
      expect(doubleTapZoom(200)).toBe(100);
      expect(doubleTapZoom(75)).toBe(100);
    });

    it('needs two taps close in time and place', () => {
      const first = { x: 100, y: 100, time: 1000 };
      expect(isDoubleTap(null, first)).toBeFalse();
      expect(isDoubleTap(first, { x: 110, y: 105, time: 1250 })).toBeTrue();
      expect(isDoubleTap(first, { x: 110, y: 105, time: 1400 })).toBeFalse();
      expect(isDoubleTap(first, { x: 160, y: 100, time: 1100 })).toBeFalse();
    });
  });

  describe('anchorScroll', () => {
    it('keeps the point under the fingers in place', () => {
      // A 200×300 box at (0, 0) doubles; the point at (100, 150) is its middle.
      const shift = anchorScroll(
        { left: 0, top: 0, width: 200, height: 300 },
        { left: 0, top: 0, width: 400, height: 600 },
        { x: 100, y: 150 },
      );
      expect(shift).toEqual({ x: 100, y: 150 });
    });

    it('works from a box that is not at the origin', () => {
      const shift = anchorScroll(
        { left: 50, top: 20, width: 100, height: 100 },
        { left: 25, top: 20, width: 150, height: 150 },
        { x: 100, y: 70 },
      );
      // Half way across before; half of 150 from 25 is 100, so no horizontal move.
      expect(shift.x).toBe(0);
      expect(shift.y).toBe(25);
    });

    it('does not scroll from a box with no size yet', () => {
      const shift = anchorScroll(
        { left: 0, top: 0, width: 0, height: 0 },
        { left: 0, top: 0, width: 200, height: 200 },
        { x: 10, y: 10 },
      );
      expect(shift).toEqual({ x: 0, y: 0 });
    });
  });
});
