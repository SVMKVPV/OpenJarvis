import type { CSSProperties } from 'react';
import { useLocalPreference } from '../hooks/useLocalPreference';

export const DEFAULT_COMMAND_ACCENT = '#d6ad52';

/** The command center accent, set in Settings and read by the command center. */
export function useCommandAccent() {
  return useLocalPreference(
    'openjarvis.command-center.accent.v1',
    () => DEFAULT_COMMAND_ACCENT,
    (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value),
  );
}

export function commandAccentStyle(accent: string): CSSProperties | undefined {
  return accent === DEFAULT_COMMAND_ACCENT ? undefined : {
    '--gold': accent,
    '--gold-bright': 'color-mix(in srgb, var(--gold), white 28%)',
    '--gold-dim': 'color-mix(in srgb, var(--gold), black 45%)',
  } as CSSProperties;
}
