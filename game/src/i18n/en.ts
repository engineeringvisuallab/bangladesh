/**
 * English text: every player-facing string of the game lives here (no text hard-coded elsewhere).
 * The game is called BANGLADESH. Add keys here when a new step needs text.
 */
export const txt = {
  title: 'Bangladesh',
  welcome: 'Welcome to Bangladesh',
  tagline: 'Drive. Explore. Discover.',
  errors: { engineFailed: 'The game engine could not start' },
  units: { meter: 'm', meterPerSec: 'm/s', km: 'km' },
  state: { on: 'On', off: 'Off' },
  map: { north: 'N' },
  player: {
    idle: 'Standing', walk: 'Walking', run: 'Running', air: 'In the air (jump)', swim: 'Swimming', wade: 'Wading', climb: 'Climbing a tree',
  },
  vehicle: {
    kmh: 'km/h', rpmUnit: 'RPM x 1000', gearN: 'Neutral', gearR: 'Reverse', gear: 'Gear', auto: 'Auto', manual: 'Manual', handbrake: 'Handbrake',
    fuel: 'Fuel', charge: 'Charge', km: 'km',
    paid: 'This costs money', noGold: 'Not enough money to refuel / recharge',
    mainStation: 'Main station', loadIn: 'Stop the vehicle to load fuel', noCargo: 'This vehicle cannot carry fuel (take a pickup / bus)',
    unloadIn: 'Stop the vehicle to unload fuel', noLoad: 'Bring fuel first', loaded: 'Fuel loaded', m3: 'm3', goMain: 'Take it to the main station',
    deliveryBonus: 'Fuel delivery bonus', tankerLoadIn: 'Stop the tanker to load fuel', tankerLoaded: 'Tanker is full - deliver it to a small station',
    stationUnloadIn: 'Stop the tanker to unload fuel', stationFull: 'This station is full right now - come back later', stationBonus: 'Station delivery bonus',
    tankerFine: 'Tanker damage / fire fine', tankerBurst: 'The tanker burst into a big fire!',
    fuelAreaIn: 'Stop the vehicle to fill the tank', chargeAreaIn: 'Stop the vehicle to charge the battery',
    fuelFull: 'Fuel tank full', chargeFull: 'Battery fully charged',
    fuelLow: 'Fuel is low! Find a fuel station', chargeLow: 'Charge is low! Find a charging point',
    fuelEmpty: 'Out of fuel! The vehicle will not move', chargeEmpty: 'Battery empty! The vehicle will not move',
    curveTitle: 'Engine curve (torque and power)', torque: 'Torque', power: 'Power', nm: 'newton-metres', kw: 'kilowatts',
    ratio: 'Total gear ratio', wheelForce: 'Force at the wheels', newton: 'newtons',
    drive: { rwd: 'Rear-wheel drive (RWD): equal torque to both rear wheels', awd: 'All-wheel drive (AWD): 40% front / 60% rear torque' },
  },
  camera: {
    player: 'Player (third person)', free: 'Free camera (debug)',
    firstPersonOn: 'First-person view - press P again to see from outside',
    firstPersonSwim: 'You are in the water - first person is off; get out and press P to use it again',
  },
  minimap: { north: 'N', hint: 'F4: minimap on / off, U: minimap zoom', zoom: ['Minimap: close', 'Minimap: medium', 'Minimap: wide', 'Minimap: whole country'] as readonly string[] },
  coords: { x: 'X', y: 'Y', z: 'Z', division: 'Division', district: 'District', thana: 'Thana', union: 'Union', road: 'Road', sea: 'Bay of Bengal', foreign: 'Outside Bangladesh', country: 'Bangladesh', hint: 'F2: coordinates on / off' },
  debug: {
    fps: 'FPS', physicsSteps: 'Physics steps', position: 'Position', originOffset: 'Origin offset', chunk: 'Chunk', chunksLoaded: 'Chunks loaded', pending: 'Pending',
    byLod: 'By LOD', bodies: 'Physics bodies', colliders: 'Colliders', groundHeight: 'Ground height', altitude: 'Altitude', flySpeed: 'Fly speed',
    cameraMode: 'Camera [V]', playerState: 'Player', speedDepth: 'Speed / water depth', wireframe: 'Wireframe [1]', lodColors: 'LOD colours [2]', surface: 'Surface under wheels',
  },
  road: {
    surface: ['Soil / grass', 'Asphalt road', 'Gravel shoulder'] as readonly string[],
  },
  vehicleMenu: {
    title: 'Call a vehicle',
    hint: 'Pick one (click or number key) - it drives up next to you. Then walk to it and press F. Close with N or Esc.',
    close: 'Close (N / Esc)',
    busyInside: 'You cannot call a vehicle from inside a building.',
    busyDriving: 'Get out of the current vehicle first (F).',
    busySwimming: 'You cannot call a vehicle while swimming.',
    notReady: 'One moment - this area is still loading.',
    cooldown: 'This vehicle was just called - wait a minute before calling it again',
    seconds: 'seconds',
  },
  boat: {
    name: 'Speedboat',
    speed: 'Speed', reverse: 'Reverse', boost: 'Turbo', anchor: 'Anchor brake', throttle: 'Throttle', rudder: 'Outboard angle (rudder)', heading: 'Heading',
    depth: 'Water depth', current: 'Current', buoyancy: 'Buoyancy (Archimedes)', weight: 'Weight', thrust: 'Propeller thrust', drag: 'Water drag', newton: 'N',
    propOut: 'Propeller out of the water - no thrust!',
    aground: 'The boat is aground',
    compass: ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'] as readonly string[],
    calledBoarded: 'Speedboat is here - you are in the driver seat. W go, A / D steer, Shift turbo, Space anchor brake, R upright, F get out.',
    calledShore: (m: number) => `Speedboat put on the water (about ${m} m away) - walk to it and press F.`,
    noWater: 'No water nearby - go to a river or the sea and call the speedboat again.',
  },
  water: {
    breath: (secs: number) => `🫧 Breath: ${secs} s`,
    breathUnlimited: '🫧 Oxygen: unlimited',
    breathOut: '⚠️ Out of breath! Swim up (Space)',
    blackout: '😵 You ran out of breath and passed out - you were brought up to the surface',
  },
  combat: { weapon: {} as Record<string, string>, wanted: 'Wanted', police: 'Police', reloading: 'Reloading...', noAmmo: 'No ammo' },
  voice: {
    welcome: 'Welcome to Bangladesh!',
  },
} as const;

export type VoiceId = keyof typeof txt.voice;

export function num(n: number, decimals = 0): string {
  return n.toFixed(decimals);
}
