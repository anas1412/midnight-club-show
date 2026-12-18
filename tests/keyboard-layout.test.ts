import { describe, expect, it } from 'vitest';
import { Bindings } from '../src/core/bindings';
import { inferLayout, labelFor, layoutFromMap } from '../src/core/keyboard-layout';

describe('key labels', () => {
  it('shows W A S D on QWERTY', () => {
    expect(['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((c) => labelFor(c, 'qwerty'))).toEqual(['W', 'A', 'S', 'D']);
  });
  it('shows Z Q S D on AZERTY for the same physical keys', () => {
    expect(['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((c) => labelFor(c, 'azerty'))).toEqual(['Z', 'Q', 'S', 'D']);
  });
  it('swaps Y and Z on QWERTZ', () => {
    expect(labelFor('KeyY', 'qwertz')).toBe('Z');
  });
  it('names special keys', () => {
    expect(labelFor('Escape', 'azerty')).toBe('Esc');
    expect(labelFor('ShiftLeft', 'qwerty')).toBe('Shift');
  });
});

describe('layout detection', () => {
  it('reads AZERTY from a layout map', () => {
    const map: Record<string, string> = { KeyQ: 'a', KeyW: 'z', KeyY: 'y' };
    expect(layoutFromMap((c) => map[c])).toBe('azerty');
  });
  it('reads QWERTY and QWERTZ from a layout map', () => {
    expect(layoutFromMap((c) => ({ KeyQ: 'q', KeyW: 'w', KeyY: 'y' } as Record<string, string>)[c])).toBe('qwerty');
    expect(layoutFromMap((c) => ({ KeyQ: 'q', KeyW: 'w', KeyY: 'z' } as Record<string, string>)[c])).toBe('qwertz');
  });
  it('infers AZERTY from one key press', () => {
    expect(inferLayout('KeyW', 'z')).toBe('azerty');
    expect(inferLayout('KeyA', 'Q')).toBe('azerty');
  });
  it('infers QWERTY from one key press', () => {
    expect(inferLayout('KeyW', 'w')).toBe('qwerty');
  });
  it('does not guess from keys that are the same everywhere', () => {
    expect(inferLayout('KeyS', 's')).toBeNull();
    expect(inferLayout('Escape', 'Escape')).toBeNull();
  });
});

describe('bindings', () => {
  it('maps physical keys to actions', () => {
    const b = new Bindings();
    expect(b.actionFor('KeyW')).toBe('forward');
    expect(b.actionFor('ArrowLeft')).toBe('left');
    expect(b.actionFor('KeyE')).toBe('interact');
  });
  it('rebinding takes the key from its old action', () => {
    const b = new Bindings();
    b.rebind('interact', 'KeyT');
    expect(b.actionFor('KeyT')).toBe('interact');
    expect(b.codesFor('share')).not.toContain('KeyT');
    expect(b.primary('interact')).toBe('KeyT');
  });
});
