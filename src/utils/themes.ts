export type ThemeId =
  | 'oceanic-trust'
  | 'sage-harvest'
  | 'warm-paper'
  | 'nordic-slate'
  | 'indigo-dusk';

export type ColorMode = 'light' | 'dark' | 'system';

export interface ThemePreferences {
  themeId: ThemeId;
  colorMode: ColorMode;
  eyeComfortFilter: boolean;
}

export interface ErpThemeDefinition {
  id: ThemeId;
  nameAr: string;
  subtitleAr: string;
  healthNoteAr: string;
  lightSwatches: {
    canvas: string;
    surface: string;
    brand: string;
    accent: string;
  };
  darkSwatches: {
    canvas: string;
    surface: string;
    brand: string;
    accent: string;
  };
  chartPaletteLight: string[];
  chartPaletteDark: string[];
}

export const THEME_PREFS_STORAGE_KEY = 'farmer_trust_theme_prefs_v1';

export const DEFAULT_THEME_PREFS: ThemePreferences = {
  themeId: 'oceanic-trust',
  colorMode: 'light',
  eyeComfortFilter: false,
};

export const ERP_THEMES: ErpThemeDefinition[] = [
  {
    id: 'oceanic-trust',
    nameAr: 'الأزرق المؤسسي الهادئ',
    subtitleAr: 'الهوية الرسمية المتوازنة',
    healthNoteAr: 'تباين واضح ومريح لساعات العمل الطويلة دون إجهاد بصري',
    lightSwatches: {
      canvas: '#F3F6FA',
      surface: '#FFFFFF',
      brand: '#0F294A',
      accent: '#059669',
    },
    darkSwatches: {
      canvas: '#0B1220',
      surface: '#131D31',
      brand: '#1E4068',
      accent: '#34D399',
    },
    chartPaletteLight: ['#0F294A', '#059669', '#D97706', '#2563EB', '#4F46E5', '#DC2626'],
    chartPaletteDark: ['#60A5FA', '#34D399', '#FBBF24', '#38BDF8', '#A78BFA', '#F87171'],
  },
  {
    id: 'sage-harvest',
    nameAr: 'الميرمية الزراعية الصحية',
    subtitleAr: 'طبيعة خضراء مهدئة للأعصاب',
    healthNoteAr: 'ألوان نباتية خفيفة مستوحاة من الزراعة تخفف إجهاد الشبكية',
    lightSwatches: {
      canvas: '#F2F6F3',
      surface: '#FCFDFC',
      brand: '#1B4332',
      accent: '#2D6A4F',
    },
    darkSwatches: {
      canvas: '#0D1712',
      surface: '#15231C',
      brand: '#24553F',
      accent: '#52B788',
    },
    chartPaletteLight: ['#1B4332', '#2D6A4F', '#C27803', '#3B82F6', '#0D9488', '#DC2626'],
    chartPaletteDark: ['#52B788', '#74C69D', '#FBBF24', '#60A5FA', '#2DD4BF', '#F87171'],
  },
  {
    id: 'warm-paper',
    nameAr: 'الورق الدافئ (حماية العين)',
    subtitleAr: 'فلتر الضوء الأزرق الطبيعي',
    healthNoteAr: 'خلفية ورقية دافئة تقلل الانبعاث الأزرق وتحاكي القراءة الورقية',
    lightSwatches: {
      canvas: '#F6F1E7',
      surface: '#FCF9F2',
      brand: '#4A3728',
      accent: '#3F6212',
    },
    darkSwatches: {
      canvas: '#171310',
      surface: '#221C17',
      brand: '#6D4C33',
      accent: '#D99B4E',
    },
    chartPaletteLight: ['#4A3728', '#4D7C0F', '#B45309', '#0F766E', '#78350F', '#B91C1C'],
    chartPaletteDark: ['#D99B4E', '#A3E635', '#F59E0B', '#2DD4BF', '#FDBA74', '#F87171'],
  },
  {
    id: 'nordic-slate',
    nameAr: 'الأردوازي الإسكندنافي',
    subtitleAr: 'وضوح هندسي بارد ومحايد',
    healthNoteAr: 'درجات رمادي-أزرق منخفضة التشبع لتركيز فائق في الجداول المالية',
    lightSwatches: {
      canvas: '#EFF3F6',
      surface: '#FAFBFD',
      brand: '#1E3A5F',
      accent: '#0D9488',
    },
    darkSwatches: {
      canvas: '#10171F',
      surface: '#18222D',
      brand: '#284B77',
      accent: '#2DD4BF',
    },
    chartPaletteLight: ['#1E3A5F', '#0D9488', '#D97706', '#0284C7', '#475569', '#DC2626'],
    chartPaletteDark: ['#38BDF8', '#2DD4BF', '#FBBF24', '#7DD3FC', '#94A3B8', '#F87171'],
  },
  {
    id: 'indigo-dusk',
    nameAr: 'النيلي العصري',
    subtitleAr: 'أناقة تنفيذية حديثة',
    healthNoteAr: 'تدرجات نيلي مريحة مع تباين مدروس للوحات القيادة والتقارير',
    lightSwatches: {
      canvas: '#F3F4F9',
      surface: '#FFFFFF',
      brand: '#27296D',
      accent: '#0D9488',
    },
    darkSwatches: {
      canvas: '#0E101D',
      surface: '#16192C',
      brand: '#3B3F9E',
      accent: '#38BDF8',
    },
    chartPaletteLight: ['#27296D', '#0D9488', '#D97706', '#4338CA', '#0284C7', '#DC2626'],
    chartPaletteDark: ['#818CF8', '#2DD4BF', '#FBBF24', '#38BDF8', '#A5B4FC', '#F87171'],
  },
];

export function resolveEffectiveDarkMode(colorMode: ColorMode): boolean {
  if (colorMode === 'dark') return true;
  if (colorMode === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export function loadThemePreferences(): ThemePreferences {
  if (typeof window === 'undefined') return DEFAULT_THEME_PREFS;
  try {
    const raw = window.localStorage.getItem(THEME_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_THEME_PREFS;
    const parsed = JSON.parse(raw) as Partial<ThemePreferences>;
    const validTheme = ERP_THEMES.some((t) => t.id === parsed.themeId)
      ? (parsed.themeId as ThemeId)
      : DEFAULT_THEME_PREFS.themeId;
    const validMode: ColorMode =
      parsed.colorMode === 'light' || parsed.colorMode === 'dark' || parsed.colorMode === 'system'
        ? parsed.colorMode
        : DEFAULT_THEME_PREFS.colorMode;
    return {
      themeId: validTheme,
      colorMode: validMode,
      eyeComfortFilter: Boolean(parsed.eyeComfortFilter),
    };
  } catch {
    return DEFAULT_THEME_PREFS;
  }
}

export function saveAndApplyThemePreferences(prefs: ThemePreferences): boolean {
  const isDark = resolveEffectiveDarkMode(prefs.colorMode);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-theme', prefs.themeId);
    root.setAttribute('data-color-mode', prefs.colorMode);
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    if (prefs.eyeComfortFilter) {
      root.setAttribute('data-eye-comfort', 'on');
    } else {
      root.removeAttribute('data-eye-comfort');
    }

    const themeDef = ERP_THEMES.find((t) => t.id === prefs.themeId) ?? ERP_THEMES[0];
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        isDark ? themeDef.darkSwatches.canvas : themeDef.lightSwatches.brand
      );
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }
  }
  return isDark;
}

export function getThemeDefinition(themeId?: ThemeId): ErpThemeDefinition {
  return ERP_THEMES.find((t) => t.id === themeId) ?? ERP_THEMES[0];
}
