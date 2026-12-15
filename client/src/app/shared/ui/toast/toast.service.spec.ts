import { TestBed } from '@angular/core/testing';
import { TOAST_DURATION_MS, ToastService } from './toast.service';

describe('ToastService', () => {
  let service: ToastService;

  beforeEach(() => {
    jasmine.clock().install();
    service = TestBed.inject(ToastService);
  });

  afterEach(() => jasmine.clock().uninstall());

  it('shows toasts in order and closes each after its duration', () => {
    service.show({ text: 'a' });
    service.show({ text: 'b', tone: 'error' });
    expect(service.toasts().map((t) => t.text)).toEqual(['a', 'b']);

    jasmine.clock().tick(TOAST_DURATION_MS.info);
    expect(service.toasts().map((t) => t.text)).toEqual(['b']);
    jasmine.clock().tick(TOAST_DURATION_MS.error - TOAST_DURATION_MS.info);
    expect(service.toasts()).toEqual([]);
  });

  it('a paused toast stays; resumed, it gets its full time again', () => {
    const id = service.show({ text: 'a' });
    jasmine.clock().tick(TOAST_DURATION_MS.info - 1);
    service.pause(id);
    jasmine.clock().tick(TOAST_DURATION_MS.info * 3);
    expect(service.toasts().length).toBe(1);

    service.resume(id);
    jasmine.clock().tick(TOAST_DURATION_MS.info - 1);
    expect(service.toasts().length).toBe(1);
    jasmine.clock().tick(1);
    expect(service.toasts().length).toBe(0);
  });

  it('act() closes the toast and runs its action once', () => {
    const run = jasmine.createSpy('run');
    const id = service.show({ text: 'הועלתה', action: { label: 'פתח', run } });
    service.act(id);
    expect(run).toHaveBeenCalledTimes(1);
    expect(service.toasts()).toEqual([]);
    service.act(id);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('dismiss() closes one toast', () => {
    const a = service.show({ text: 'a' });
    service.show({ text: 'b' });
    service.dismiss(a);
    expect(service.toasts().map((t) => t.text)).toEqual(['b']);
  });

  it('clear() closes every toast and stops their timers; new toasts work as before', () => {
    service.show({ text: 'a' });
    service.show({ text: 'b', tone: 'error' });
    // Counted by hand, not with spyOn: jasmine would restore a spy after the clock's uninstall,
    // leaving the fake clearTimeout in place for the specs that follow.
    const clockClearTimeout = globalThis.clearTimeout;
    let cleared = 0;
    globalThis.clearTimeout = ((id) => {
      cleared++;
      clockClearTimeout(id);
    }) as typeof clearTimeout;
    try {
      service.clear();
    } finally {
      globalThis.clearTimeout = clockClearTimeout;
    }
    expect(service.toasts()).toEqual([]);
    expect(cleared).toBe(2);

    service.show({ text: 'c' });
    jasmine.clock().tick(TOAST_DURATION_MS.info - 1);
    expect(service.toasts().map((t) => t.text)).toEqual(['c']);
    jasmine.clock().tick(1);
    expect(service.toasts()).toEqual([]);
  });
});
