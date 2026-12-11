import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { applyTheme, ThemeMode } from './kallubi';
import { getThemePref, setThemePref, ThemePref } from '@/services/settings';

type Ctx = { pref: ThemePref; mode: ThemeMode; setPref: (p: ThemePref) => void };
const ThemeCtx = createContext<Ctx>({ pref: 'dark', mode: 'dark', setPref: () => {} });

/** Standard ist dunkel. Eine gespeicherte Wahl (hell/dunkel/System) bleibt erhalten; in den Einstellungen umschaltbar. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [pref, setPrefState] = useState<ThemePref>('dark');
  useEffect(() => {
    getThemePref().then(setPrefState).catch(() => {});
  }, []);
  const mode: ThemeMode = pref === 'system' ? (system === 'light' ? 'light' : 'dark') : pref;
  applyTheme(mode); // vor dem Rendern der Kinder (Palette tauschen, themed()-Styles bauen sich neu auf)
  const value = useMemo<Ctx>(() => ({ pref, mode, setPref: (p) => { setPrefState(p); setThemePref(p).catch(() => {}); } }), [pref, mode]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}
export const useTheme = () => useContext(ThemeCtx);
