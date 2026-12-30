// Crisp Lucide-style open-source vector UI icons (zero generic emoji clutter!)

export type IconName =
  | 'coins'
  | 'star'
  | 'zap'
  | 'smile'
  | 'clock'
  | 'sun'
  | 'cloudRain'
  | 'flower'
  | 'snowflake'
  | 'flame'
  | 'gauge'
  | 'volume2'
  | 'volumeX'
  | 'settings'
  | 'plus'
  | 'train'
  | 'layers'
  | 'building'
  | 'globe'
  | 'sparkles'
  | 'play'
  | 'user'
  | 'users'
  | 'mapPin'
  | 'check'
  | 'x'
  | 'arrowLeft'
  | 'home'
  | 'heart'
  | 'wrench'
  | 'trash'
  | 'upload'
  | 'save'
  | 'rotateCcw'
  | 'bell'
  | 'helpCircle'
  | 'palette'
  | 'car'
  | 'crown'
  | 'target'
  | 'chevronRight';

const PATHS: Record<IconName, string> = {
  coins:
    '<circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  smile:
    '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  cloudRain:
    '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/>',
  flower:
    '<circle cx="12" cy="12" r="3"/><path d="M12 16.5A4.5 4.5 0 1 1 7.5 12 4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 1 1 4.5 4.5 4.5 4.5 0 1 1-4.5 4.5"/>',
  snowflake:
    '<line x1="2" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="22"/><path d="m20 16-4-4 4-4"/><path d="m4 8 4 4-4 4"/><path d="m16 4-4 4-4-4"/><path d="m8 20 4-4 4 4"/>',
  flame:
    '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  volume2:
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  volumeX:
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/>',
  settings:
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  train:
    '<rect width="16" height="16" x="4" y="3" rx="2"/><path d="M4 11h16"/><path d="M12 3v8"/><path d="m8 19-2 3"/><path d="m18 22-2-3"/><path d="M8 15h.01"/><path d="M16 15h.01"/>',
  layers:
    '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  building:
    '<rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/>',
  globe:
    '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  sparkles:
    '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  mapPin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  heart:
    '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  wrench:
    '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  trash:
    '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  upload:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
  save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
  rotateCcw: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  helpCircle:
    '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  palette:
    '<circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
  car: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  crown: '<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
};

export function icon(name: IconName, size = 14, color = 'currentColor'): string {
  return `<svg class="ui-ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
}

/**
 * Handcrafted warm German Claymation Cityscape illustration for the Start / Login Page header!
 */
export function titleIllustrationSvg(): string {
  return `
  <svg class="title-hero-art" viewBox="0 0 420 138" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="STADTBAU German Claymation Cityscape">
    <defs>
      <linearGradient id="skyG" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#4d6fa8"/>
        <stop offset="60%" stop-color="#df9e82"/>
        <stop offset="100%" stop-color="#f7cfa0"/>
      </linearGradient>
      <linearGradient id="clayGold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fde047"/>
        <stop offset="100%" stop-color="#d97706"/>
      </linearGradient>
      <linearGradient id="clayWall" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fff4db"/>
        <stop offset="100%" stop-color="#e5caa1"/>
      </linearGradient>
      <filter id="softShadow" x="-10%" y="-10%" width="120%" height="130%">
        <feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#1b1024" flood-opacity="0.32"/>
      </filter>
    </defs>

    <!-- Warm sunset sky -->
    <rect width="420" height="138" rx="18" fill="url(#skyG)"/>

    <!-- Glowing sculpted sun -->
    <circle cx="348" cy="34" r="24" fill="#fef08a" opacity="0.28"/>
    <circle cx="348" cy="34" r="13" fill="url(#clayGold)"/>

    <!-- Puffy clay clouds -->
    <g fill="#fff8eb" opacity="0.92" filter="url(#softShadow)">
      <ellipse cx="64" cy="28" rx="18" ry="8"/>
      <ellipse cx="78" cy="24" rx="14" ry="9"/>
      <ellipse cx="92" cy="29" rx="14" ry="7"/>
      <ellipse cx="272" cy="24" rx="16" ry="7"/>
      <ellipse cx="288" cy="21" rx="12" ry="8"/>
    </g>

    <!-- Distant German Landmarks: Berlin Fernsehturm & Kölner Dom -->
    <g fill="#6d6487" opacity="0.72">
      <!-- Fernsehturm -->
      <rect x="44" y="34" width="5" height="68" rx="2"/>
      <circle cx="46.5" cy="46" r="10" fill="#8b83a8"/>
      <rect x="45.5" y="14" width="2" height="22" rx="1"/>
      <!-- Kölner Dom twin spires -->
      <rect x="308" y="64" width="28" height="38" rx="3"/>
      <polygon points="311,64 316,32 321,64"/>
      <polygon points="324,64 329,32 334,64"/>
      <!-- München Frauenkirche -->
      <rect x="356" y="70" width="26" height="32" rx="3"/>
      <rect x="359" y="50" width="7" height="22" rx="2"/>
      <rect x="372" y="50" width="7" height="22" rx="2"/>
      <circle cx="362.5" cy="49" r="4.5" fill="#4f8274"/>
      <circle cx="375.5" cy="49" r="4.5" fill="#4f8274"/>
    </g>

    <!-- Hero Claymation German Kaufhaus & Bäckerei -->
    <g filter="url(#softShadow)">
      <!-- Building shell -->
      <rect x="132" y="30" width="156" height="72" rx="9" fill="#443850"/>
      <!-- Roof cornice -->
      <rect x="126" y="25" width="168" height="8" rx="4" fill="#6b5b7b"/>
      <!-- Upper floor: Kaffeehaus & Mode -->
      <rect x="138" y="36" width="70" height="28" rx="5" fill="url(#clayWall)"/>
      <rect x="138" y="36" width="70" height="6" rx="3" fill="#b45309"/>
      <rect x="212" y="36" width="70" height="28" rx="5" fill="#fce7f3"/>
      <rect x="212" y="36" width="70" height="6" rx="3" fill="#ec4899"/>
      <!-- Ground floor: Bäckerei & Wochenmarkt -->
      <rect x="138" y="68" width="70" height="30" rx="5" fill="#fef3c7"/>
      <rect x="140" y="69" width="66" height="6" rx="3" fill="#dc2626"/>
      <rect x="212" y="68" width="70" height="30" rx="5" fill="#ecfdf5"/>
      <rect x="214" y="69" width="66" height="6" rx="3" fill="#16a34a"/>
      <!-- Glowing oven & pastry details -->
      <rect x="145" y="82" width="16" height="14" rx="4" fill="#9a3412"/>
      <circle cx="153" cy="90" r="4.5" fill="#f97316"/>
      <rect x="166" y="86" width="32" height="10" rx="3" fill="#78350f"/>
      <rect x="168" y="87" width="28" height="5" rx="2" fill="#e0f2fe"/>
      <!-- Market produce crates -->
      <rect x="218" y="86" width="16" height="10" rx="3" fill="#92400e"/>
      <circle cx="223" cy="85" r="3" fill="#ef4444"/>
      <circle cx="229" cy="85" r="3" fill="#f97316"/>
      <rect x="238" y="86" width="16" height="10" rx="3" fill="#92400e"/>
      <circle cx="244" cy="85" r="3" fill="#22c55e"/>
      <circle cx="250" cy="85" r="3" fill="#facc15"/>
    </g>

    <!-- Fluffy Clay Trees & Blue 'U' U-Bahn Sign -->
    <g filter="url(#softShadow)">
      <rect x="104" y="82" width="6" height="20" rx="3" fill="#78350f"/>
      <circle cx="101" cy="76" r="10" fill="#15803d"/>
      <circle cx="113" cy="76" r="10" fill="#16a34a"/>
      <circle cx="107" cy="69" r="11" fill="#22c55e"/>

      <!-- Iconic Blue 'U' U-Bahn entrance -->
      <rect x="299" y="70" width="3" height="32" rx="1.5" fill="#475569"/>
      <rect x="293" y="64" width="15" height="15" rx="4" fill="#1d4ed8"/>
      <text x="300.5" y="75.5" text-anchor="middle" fill="#ffffff" font-family="Trebuchet MS, sans-serif" font-weight="900" font-size="11">U</text>
    </g>

    <!-- Boulevard Asphalt & Cream German Taxi -->
    <rect x="0" y="100" width="420" height="16" fill="#3b4454"/>
    <rect x="0" y="100" width="420" height="4" fill="#d6d3d1"/>
    <g fill="#facc15" opacity="0.85">
      <rect x="18" y="109" width="16" height="2" rx="1"/>
      <rect x="64" y="109" width="16" height="2" rx="1"/>
      <rect x="110" y="109" width="16" height="2" rx="1"/>
      <rect x="284" y="109" width="16" height="2" rx="1"/>
      <rect x="330" y="109" width="16" height="2" rx="1"/>
      <rect x="376" y="109" width="16" height="2" rx="1"/>
    </g>
    <!-- Hellelfenbein Cream German Taxi -->
    <g filter="url(#softShadow)">
      <rect x="176" y="96" width="22" height="8" rx="4" fill="#fef3c7"/>
      <rect x="168" y="101" width="38" height="11" rx="5" fill="#fef3c7"/>
      <rect x="182" y="93" width="9" height="3.5" rx="1.5" fill="#facc15"/>
      <rect x="179" y="97.5" width="7" height="4" rx="1.5" fill="#bae6fd"/>
      <rect x="188" y="97.5" width="7" height="4" rx="1.5" fill="#bae6fd"/>
      <circle cx="177" cy="112" r="3.5" fill="#1e293b"/>
      <circle cx="197" cy="112" r="3.5" fill="#1e293b"/>
    </g>

    <!-- Underground Yellow Berlin U-Bahn Tunnel Strip -->
    <rect x="0" y="116" width="420" height="22" fill="#1c1926"/>
    <rect x="24" y="120" width="94" height="14" rx="5" fill="#facc15"/>
    <rect x="122" y="120" width="94" height="14" rx="5" fill="#facc15"/>
    <g fill="#38bdf8">
      <rect x="32" y="123" width="12" height="6" rx="2"/>
      <rect x="49" y="123" width="12" height="6" rx="2"/>
      <rect x="66" y="123" width="12" height="6" rx="2"/>
      <rect x="83" y="123" width="12" height="6" rx="2"/>
      <rect x="130" y="123" width="12" height="6" rx="2"/>
      <rect x="147" y="123" width="12" height="6" rx="2"/>
      <rect x="164" y="123" width="12" height="6" rx="2"/>
      <rect x="181" y="123" width="12" height="6" rx="2"/>
    </g>
  </svg>`;
}
