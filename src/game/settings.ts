export type GraphicStyle = 'claymation' | 'pixel';
export type StopMotionFps = 10 | 24 | 60;
export type UiLanguage = 'en' | 'de';

export interface GameSettings {
  language: UiLanguage;
  graphicStyle: GraphicStyle;
  stopMotionFps: StopMotionFps;
  dynamicLighting: boolean;
  weatherEffects: boolean;
  clayGrainAndVignette: boolean;
  showPopups: boolean;
  masterVolume: number; // 0..1
  muted: boolean;
  sfxEnabled: boolean;
}

export interface PlayerAccount {
  id: string;
  handle: string;
  towerName: string;
  cityName: string;
  accentColor: string;
  createdAt: number;
}

export const GERMAN_CITIES = [
  'Berlin',
  'München',
  'Hamburg',
  'Köln',
  'Heidelberg',
  'Dresden',
] as const;

const SETTINGS_KEY = 'penthouse_settings_v1';
const ACCOUNTS_KEY = 'penthouse_accounts_v1';

export const ACCOUNT_ACCENTS = ['#fde047', '#f472b6', '#38bdf8', '#4ade80', '#fb923c', '#c084fc'];

export const DEFAULT_SETTINGS: GameSettings = {
  language: 'en',
  graphicStyle: 'claymation',
  stopMotionFps: 10,
  dynamicLighting: true,
  weatherEffects: true,
  clayGrainAndVignette: true,
  showPopups: true,
  masterVolume: 0.75,
  muted: false,
  sfxEnabled: true,
};

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      language: parsed.language === 'de' ? 'de' : 'en',
      graphicStyle: parsed.graphicStyle === 'pixel' ? 'pixel' : 'claymation',
      stopMotionFps: parsed.stopMotionFps === 24 || parsed.stopMotionFps === 60 ? parsed.stopMotionFps : 10,
      dynamicLighting: typeof parsed.dynamicLighting === 'boolean' ? parsed.dynamicLighting : true,
      weatherEffects: typeof parsed.weatherEffects === 'boolean' ? parsed.weatherEffects : true,
      clayGrainAndVignette:
        typeof parsed.clayGrainAndVignette === 'boolean' ? parsed.clayGrainAndVignette : true,
      showPopups: typeof parsed.showPopups === 'boolean' ? parsed.showPopups : true,
      masterVolume:
        typeof parsed.masterVolume === 'number'
          ? Math.max(0, Math.min(1, parsed.masterVolume))
          : DEFAULT_SETTINGS.masterVolume,
      muted: Boolean(parsed.muted),
      sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : true,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

interface StoredAccounts {
  activeAccountId: string | null;
  accounts: PlayerAccount[];
}

export class AccountManager {
  public accounts: PlayerAccount[] = [];
  public activeAccountId: string | null = null;

  constructor() {
    this.load();
  }

  private load() {
    try {
      const raw = localStorage.getItem(ACCOUNTS_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as StoredAccounts;
      if (Array.isArray(data.accounts)) {
        this.accounts = data.accounts.filter((a) => a && typeof a.id === 'string');
      }
      if (typeof data.activeAccountId === 'string') {
        this.activeAccountId = data.activeAccountId;
      }
    } catch {
      // ignore
    }
  }

  private persist() {
    try {
      const payload: StoredAccounts = {
        activeAccountId: this.activeAccountId,
        accounts: this.accounts,
      };
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  public getActiveAccount(): PlayerAccount | null {
    if (!this.activeAccountId) return null;
    return this.accounts.find((a) => a.id === this.activeAccountId) ?? null;
  }

  public createAccount(
    handle: string,
    towerName: string,
    accentColor = '#fde047',
    cityName = 'Berlin'
  ): PlayerAccount {
    const cleanHandle = handle.trim().replace(/\s+/g, '').slice(0, 16) || 'baumeister';
    const finalHandle = cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`;
    const finalTower = towerName.trim().toUpperCase().slice(0, 18) || 'KLEINES KAUFHAUS';
    const acc: PlayerAccount = {
      id: `acc_${Date.now().toString(36)}_${Math.floor(100 + Math.random() * 900)}`,
      handle: finalHandle,
      towerName: finalTower,
      cityName: cityName || 'Berlin',
      accentColor,
      createdAt: Date.now(),
    };
    this.accounts.push(acc);
    this.activeAccountId = acc.id;
    this.persist();
    return acc;
  }

  public selectAccount(id: string): PlayerAccount | null {
    const found = this.accounts.find((a) => a.id === id) ?? null;
    if (found) {
      this.activeAccountId = found.id;
      this.persist();
    }
    return found;
  }

  public updateActiveAccount(handle: string, towerName: string, accentColor?: string): PlayerAccount | null {
    const acc = this.getActiveAccount();
    if (!acc) return null;
    const cleanHandle = handle.trim().replace(/\s+/g, '').slice(0, 16);
    if (cleanHandle) acc.handle = cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`;
    const cleanTower = towerName.trim().toUpperCase().slice(0, 18);
    if (cleanTower) acc.towerName = cleanTower;
    if (accentColor) acc.accentColor = accentColor;
    this.persist();
    return acc;
  }
}
