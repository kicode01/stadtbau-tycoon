export type RoomCategory = 'transit' | 'utility' | 'retail' | 'food' | 'entertainment' | 'office' | 'living';

export type RoomKind =
  // Underground / Basement specialties
  | 'subway'
  | 'parking'
  | 'geothermal'
  | 'maintenance'
  | 'vault'
  | 'speakeasy'
  // Mall Retail & Markets
  | 'market'
  | 'bakery'
  | 'boutique'
  | 'bookstore'
  | 'techstore'
  // Food, Entertainment, Office & Living
  | 'generator'
  | 'cafe'
  | 'ramen'
  | 'arcade'
  | 'cinema'
  | 'startup'
  | 'trading'
  | 'loft'
  | 'gym'
  | 'zen'
  | 'nightclub'
  | 'penthouse';

export type PlacementZone = 'above' | 'basement' | 'any';
export type WeatherKind = 'clear' | 'rain' | 'snow' | 'blossom';

export interface RoomDef {
  kind: RoomKind;
  name: string;
  shortName: string;
  signText: string; // crisp storefront sign painted inside the room!
  category: RoomCategory;
  placement: PlacementZone;
  minFloor?: number;
  maxFloor?: number;
  cost: number;
  baseIncome: number;
  powerDelta: number;
  noise: number;
  maxStaff: number;
  staffCost: number;
  unlockStars: number;
  peakHours: [number, number] | null;
  peakMultiplier: number;
  wallColor: string;
  trimColor: string;
  floorColor: string;
  lightColor: [number, number, number];
  lightIntensity: number;
  lightPulse?: 'none' | 'neon' | 'warm' | 'tech' | 'hum';
  description: string;
}

export interface SynergyBonus {
  id: string;
  label: string;
  multiplier: number;
  partnerFloor: number;
  partnerSlot: number;
}

export interface RoomInstance {
  id: string;
  floor: number;
  slot: number;
  kind: RoomKind;
  level: number;
  staff: number;
  buildProgress: number;
  condition: number;
  pendingCash: number;
  incomeTimer: number;
  synergies: SynergyBonus[];
  synergyTotal: number;
  happiness: number;
  pulsePhase: number;
}

export interface ElevatorCab {
  id: string;
  y: number;
  targetFloor: number;
  doorOpen: number;
  dwellTimer: number; // holds doors open so people walk in/out cleanly!
  direction: -1 | 0 | 1;
  express: boolean;
}

export interface ElevatorState {
  level: number;
  speed: number;
  capacity: number;
  cabs: ElevatorCab[];
  avgWaitSec: number;
}

export interface SubwayState {
  trainX: number;
  phase: 'approaching' | 'boarding' | 'departing' | 'away';
  doorOpen: number; // 0 = closed, 1 = wide open sliding doors!
  ridersOnBoard: number; // visible clay passengers riding inside train windows
  timer: number;
  passengersDelivered: number;
  hasStation: boolean;
}

export interface TaxiState {
  x: number; // world X along the boulevard
  targetX: number;
  phase: 'cruising' | 'approaching' | 'doors_open' | 'departing';
  doorOpen: number; // 0 = closed, 1 = rear door swung open!
  passengerId?: string;
  passengerShirt?: string;
  passengerSkin?: string;
  timer: number;
}

export interface HelicopterState {
  x: number;
  y: number;
  phase: 'away' | 'landing' | 'landed' | 'takeoff';
  timer: number;
}

export type EmojiMood =
  | 'cool'
  | 'heart'
  | 'cash'
  | 'coffee'
  | 'bolt'
  | 'music'
  | 'shock'
  | 'star'
  | 'wrench'
  | 'bag'
  | 'card'
  | 'key'
  | 'broom'
  | 'ticket'
  | 'taxi';

export type TenantRole = 'resident' | 'worker' | 'shopper' | 'vip' | 'janitor';

export type TenantState =
  | 'street_walk'
  | 'street_chore'
  | 'entering_mall'
  | 'subway_stairs_down'
  | 'subway_stairs_up'
  | 'buying_ticket'
  | 'passing_turnstile'
  | 'waiting_train'
  | 'boarding_train'
  | 'exiting_train'
  | 'hailing_taxi'
  | 'boarding_taxi'
  | 'walking'
  | 'browsing'
  | 'checkout'
  | 'sitting'
  | 'working'
  | 'waiting_elevator'
  | 'boarding_elevator'
  | 'riding_elevator'
  | 'idle';

export interface Tenant {
  id: string;
  name: string;
  role: TenantRole;
  floor: number;
  x: number; // inside tower: 0..1 normalized across floor width
  streetX?: number; // world X coordinate when on street OR in metro concourse/stairs
  stairsProgress?: number; // 0 = street top, 1 = underground metro concourse bottom
  targetX: number;
  targetFloor: number;
  targetSlot?: number;
  state: TenantState;
  cabId?: string;
  waitTimer: number;
  stateTimer: number;
  facing: -1 | 1;
  walkCycle: number;
  skinColor: string;
  hairColor: string;
  shirtColor: string;
  pantsColor: string;
  hatColor: string | null;
  bagColor: string | null;
  emoji: EmojiMood | null;
  emojiTimer: number;
  vipLife?: number;
}

export interface FloatingPopup {
  id: string;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface OnlinePlayerTower {
  playerId: string;
  handle: string;
  towerName: string;
  cityName: string;
  floors: number;
  basements: number;
  stars: number;
  incomePerSec: number;
  hasHelipad: boolean;
  hasSubway: boolean;
  applause: number;
  accentColor: string;
  rooms: Array<{ floor: number; slot: number; kind: string; level: number }>;
  updatedAt: number;
}

export interface GameEvent {
  id: string;
  title: string;
  subtitle: string;
  multiplier: number;
  category?: RoomCategory;
  timeLeft: number;
  duration: number;
  accentColor: string;
}

export interface MilestoneGoal {
  id: string;
  label: string;
  rewardCash: number;
  rewardXp: number;
  progress: number;
  target: number;
  claimed: boolean;
}

export interface GameState {
  playerId: string;
  playerHandle: string;
  towerName: string;
  cash: number;
  totalEarned: number;
  xp: number;
  level: number;
  nextLevelXp: number;
  towerStars: number;
  floorsUnlocked: number;
  basementsUnlocked: number;
  rooms: RoomInstance[];
  elevator: ElevatorState;
  subway: SubwayState;
  taxi: TaxiState;
  helicopter: HelicopterState;
  hasHelipad: boolean;
  hasSkyBridge: boolean;
  tutorialDone: boolean;
  tenants: Tenant[];
  popups: FloatingPopup[];
  onlineNeighbors: OnlinePlayerTower[];
  applaudedIds: string[];
  timeOfDay: number;
  dayCount: number;
  speedMult: 1 | 2 | 4;
  rushHourLabel: string | null;
  feverMeter: number;
  feverTimer: number;
  powerProduced: number;
  powerUsed: number;
  brownout: boolean;
  avgHappiness: number;
  incomePerSec: number;
  commutersServed: number;
  activeEvent: GameEvent | null;
  selectedSlot: { floor: number; slot: number } | null;
  muted: boolean;
  lastSavedAt: number;
  weather: WeatherKind;
  weatherTimer: number;
  prestigeLevel: number;
  prestigeStars: number;
  cityName: string;
  vipsCollected: number;
  claimedGoals: string[];
}
