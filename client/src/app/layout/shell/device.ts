import { Injectable, Signal, computed, signal } from '@angular/core';

/** Phone below 768, tablet 768–1023, desktop from 1024 (spec §3). */
export const PHONE_QUERY = '(max-width: 767.98px)';
export const DESKTOP_QUERY = '(min-width: 1024px)';
export const COARSE_QUERY = '(pointer: coarse)';

/**
 * What the device is, as signals the shell decides by: its width class and whether it is touch
 * first. `pointer: coarse` switches to the touch rules at any width (spec §10), e.g. a touch-screen
 * laptop gets the tablet's capture menu.
 */
@Injectable({ providedIn: 'root' })
export class Device {
  readonly phone = matchMediaSignal(PHONE_QUERY);
  readonly desktop = matchMediaSignal(DESKTOP_QUERY);
  readonly coarse = matchMediaSignal(COARSE_QUERY);

  /** Desktop with a mouse: "העלה חשבוניות" opens the file picker at once (spec §4.4). */
  readonly pickerFirst = computed(() => this.desktop() && !this.coarse());

  /**
   * Whether the device has a camera: null until known. Without `mediaDevices` (a page served over
   * plain http on the LAN is not a secure context) it stays null.
   */
  private readonly camera = signal<boolean | null>(null);

  /**
   * "צלם חשבונית" shows with touch and a camera (spec §4.4). When the camera can't be known, a
   * touch device is taken to have one: nearly every phone and tablet does.
   */
  readonly canTakePhoto = computed(() => this.coarse() && this.camera() !== false);

  constructor() {
    const devices = globalThis.navigator?.mediaDevices;
    devices
      ?.enumerateDevices?.()
      .then((list) => this.camera.set(list.some((d) => d.kind === 'videoinput')))
      .catch(() => undefined);
  }
}

function matchMediaSignal(query: string): Signal<boolean> {
  const list = globalThis.matchMedia?.(query);
  const value = signal(list?.matches ?? false);
  list?.addEventListener('change', (event) => value.set(event.matches));
  return value.asReadonly();
}
