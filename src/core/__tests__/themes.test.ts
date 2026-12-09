import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME_PREFS,
  ERP_THEMES,
  getThemeDefinition,
  resolveEffectiveDarkMode,
  type ThemeId,
} from '../../utils/themes';

describe('FARMER TRUST ERP — Theme Registry & Color Modes', () => {
  const expectedIds: ThemeId[] = [
    'oceanic-trust',
    'sage-harvest',
    'warm-paper',
    'nordic-slate',
    'indigo-dusk',
  ];

  it('defines all 5 curated eye-healthy themes with unique IDs and Arabic metadata', () => {
    expect(ERP_THEMES).toHaveLength(expectedIds.length);
    const actualIds = ERP_THEMES.map((theme) => theme.id);
    expect(new Set(actualIds).size).toBe(expectedIds.length);
    for (const id of expectedIds) {
      expect(actualIds).toContain(id);
    }

    for (const theme of ERP_THEMES) {
      expect(theme.nameAr.trim().length).toBeGreaterThan(0);
      expect(theme.subtitleAr.trim().length).toBeGreaterThan(0);
      expect(theme.healthNoteAr.trim().length).toBeGreaterThan(0);
    }
  });

  it('provides valid light/dark swatches and at least 6 chart colors per mode for every theme', () => {
    const hexPattern = /^#[0-9A-Fa-f]{6}$/;

    for (const theme of ERP_THEMES) {
      expect(theme.lightSwatches.canvas).toMatch(hexPattern);
      expect(theme.lightSwatches.surface).toMatch(hexPattern);
      expect(theme.lightSwatches.brand).toMatch(hexPattern);
      expect(theme.lightSwatches.accent).toMatch(hexPattern);

      expect(theme.darkSwatches.canvas).toMatch(hexPattern);
      expect(theme.darkSwatches.surface).toMatch(hexPattern);
      expect(theme.darkSwatches.brand).toMatch(hexPattern);
      expect(theme.darkSwatches.accent).toMatch(hexPattern);

      expect(theme.chartPaletteLight.length).toBeGreaterThanOrEqual(6);
      expect(theme.chartPaletteDark.length).toBeGreaterThanOrEqual(6);
      for (const color of [...theme.chartPaletteLight, ...theme.chartPaletteDark]) {
        expect(color).toMatch(hexPattern);
      }
    }
  });

  it('resolves theme definitions cleanly and falls back to the default theme for unknown IDs', () => {
    for (const id of expectedIds) {
      const def = getThemeDefinition(id);
      expect(def.id).toBe(id);
    }

    expect(getThemeDefinition(undefined).id).toBe(ERP_THEMES[0].id);
    expect(getThemeDefinition('non-existent-theme' as ThemeId).id).toBe(ERP_THEMES[0].id);
    expect(DEFAULT_THEME_PREFS.themeId).toBe('oceanic-trust');
    expect(DEFAULT_THEME_PREFS.colorMode).toBe('light');
    expect(DEFAULT_THEME_PREFS.eyeComfortFilter).toBe(false);
  });

  it('resolves explicit light and dark color modes deterministically', () => {
    expect(resolveEffectiveDarkMode('light')).toBe(false);
    expect(resolveEffectiveDarkMode('dark')).toBe(true);
    expect(typeof resolveEffectiveDarkMode('system')).toBe('boolean');
  });
});
