import type {ControllerCatalogEntry, ControllerModelId} from "../bridge";

const NATIVE_EIGHTBITDO_IDS = new Set<ControllerModelId>([
  "eightbitdo_ultimate_2_wireless",
  "eightbitdo_ultimate_bt",
  "eightbitdo_ultimate_24g",
  "eightbitdo_pro_2",
]);

export const eightbitdoModels = [
  {
    "id": "eightbitdo_ultimate_2_wireless",
    "name": "8BitDo Ultimate 2 Wireless",
    "tagline": "V2 Native HID · Fire Ring RGB, gyro & 4 extra controls",
    "max_polling_hz": 1000,
    "has_rgb": true,
    "has_gyro": true,
    "macro_slots": ["P1", "P2", "L4", "R4"],
    "finishes": [
      {
        "id": "native",
        "label": "Black",
        "swatch_hex": "#22242a",
        "front_image": "/controllers/eightbitdo_ultimate_2_wireless/front-full.webp",
        "rear_image": "/controllers/eightbitdo_ultimate_2_wireless/rear-full.webp"
      },
      {
        "id": "green",
        "label": "Green",
        "swatch_hex": "#c4e964",
        "front_image": "/controllers/eightbitdo_ultimate_2_wireless/finishes/green/front-full.webp",
        "rear_image": "/controllers/eightbitdo_ultimate_2_wireless/finishes/green/rear-full.webp"
      },
      {
        "id": "evernight",
        "label": "Evernight",
        "swatch_hex": "#b3a2ce",
        "front_image": "/controllers/eightbitdo_ultimate_2_wireless/finishes/evernight/front-full.webp",
        "rear_image": "/controllers/eightbitdo_ultimate_2_wireless/finishes/evernight/rear-full.webp"
      }
    ]
  },
  {
    "id": "eightbitdo_ultimate_2c",
    "name": "8BitDo Ultimate 2C Wireless",
    "tagline": "1000 Hz · PC Mode · L4/R4 bumpers",
    "max_polling_hz": 1000,
    "has_rgb": false,
    "has_gyro": false,
    "macro_slots": ["L4", "R4"],
    "finishes": [
      {
        "id": "native",
        "label": "Black Myth Wukong",
        "swatch_hex": "#413a40",
        "front_image": "/controllers/eightbitdo_ultimate_2c/front-full.webp",
        "rear_image": "/controllers/eightbitdo_ultimate_2c/rear-full.webp"
      }
    ]
  },
  {
    "id": "eightbitdo_ultimate_bt",
    "name": "8BitDo Ultimate Bluetooth",
    "tagline": "V1 Native HID · Switch layout · USB & Bluetooth",
    "max_polling_hz": 250,
    "has_rgb": false,
    "has_gyro": true,
    "macro_slots": ["P1", "P2"],
    "finishes": [
      {
        "id": "native",
        "label": "Black",
        "swatch_hex": "#27272a",
        "front_image": "/controllers/eightbitdo_ultimate_bt/front-full.webp",
        "rear_image": "/controllers/eightbitdo_ultimate_bt/rear-full.webp"
      }
    ]
  },
  {
    "id": "eightbitdo_ultimate_24g",
    "name": "8BitDo Ultimate 2.4G",
    "tagline": "V1 Native HID · Xbox layout · 2.4 GHz & USB",
    "max_polling_hz": 250,
    "has_rgb": false,
    "has_gyro": false,
    "macro_slots": ["P1", "P2"],
    "finishes": [
      {
        "id": "native",
        "label": "Black",
        "swatch_hex": "#27272a",
        "front_image": "/controllers/eightbitdo_ultimate_24g/front-full.webp",
        "rear_image": "/controllers/eightbitdo_ultimate_24g/rear-full.webp"
      }
    ]
  },
  {
    "id": "eightbitdo_pro_2",
    "name": "8BitDo Pro 2",
    "tagline": "V1 Native HID · Symmetric sticks · P1/P2 paddles",
    "max_polling_hz": 250,
    "has_rgb": false,
    "has_gyro": true,
    "macro_slots": ["P1", "P2"],
    "finishes": [
      {
        "id": "native",
        "label": "Black",
        "swatch_hex": "#383737",
        "front_image": "/controllers/eightbitdo_pro_2/front-full.webp",
        "rear_image": "/controllers/eightbitdo_pro_2/rear-full.webp"
      },
      {
        "id": "gray",
        "label": "Gray",
        "swatch_hex": "#bdbdce",
        "front_image": "/controllers/eightbitdo_pro_2/finishes/gray/front-full.webp",
        "rear_image": "/controllers/eightbitdo_pro_2/finishes/gray/rear-full.webp"
      },
      {
        "id": "g_classic",
        "label": "G Classic",
        "swatch_hex": "#eee8db",
        "front_image": "/controllers/eightbitdo_pro_2/finishes/g_classic/front-full.webp",
        "rear_image": "/controllers/eightbitdo_pro_2/finishes/g_classic/rear-full.webp"
      },
      {
        "id": "transparent_blue",
        "label": "Transparent Blue",
        "swatch_hex": "#354fc6",
        "front_image": "/controllers/eightbitdo_pro_2/finishes/transparent_blue/front-full.webp",
        "rear_image": "/controllers/eightbitdo_pro_2/finishes/transparent_blue/rear-full.webp"
      },
      {
        "id": "jade_green",
        "label": "Jade Green",
        "swatch_hex": "#458c46",
        "front_image": "/controllers/eightbitdo_pro_2/finishes/jade_green/front-full.webp",
        "rear_image": "/controllers/eightbitdo_pro_2/finishes/jade_green/rear-full.webp"
      },
      {
        "id": "translucent_purple",
        "label": "Translucent Purple",
        "swatch_hex": "#66299a",
        "front_image": "/controllers/eightbitdo_pro_2/finishes/translucent_purple/front-full.webp",
        "rear_image": "/controllers/eightbitdo_pro_2/finishes/translucent_purple/rear-full.webp"
      }
    ]
  },
  {
    "id": "eightbitdo_ultimate_3mode",
    "name": "8BitDo Ultimate 3-Mode",
    "tagline": "Xbox GIP · PC Mode · P1/P2 rear paddles",
    "max_polling_hz": 250,
    "has_rgb": false,
    "has_gyro": false,
    "macro_slots": ["P1", "P2"],
    "finishes": [
      {
        "id": "native",
        "label": "Black",
        "swatch_hex": "#23252a",
        "front_image": "/controllers/eightbitdo_ultimate_3mode/front-full.webp",
        "rear_image": "/controllers/eightbitdo_ultimate_3mode/rear-full.webp"
      },
      {
        "id": "white",
        "label": "White",
        "swatch_hex": "#f1f3f5",
        "front_image": "/controllers/eightbitdo_ultimate_3mode/finishes/white/front-full.webp",
        "rear_image": "/controllers/eightbitdo_ultimate_3mode/finishes/white/rear-full.webp"
      },
      {
        "id": "jade",
        "label": "Jade",
        "swatch_hex": "#5c763b",
        "front_image": "/controllers/eightbitdo_ultimate_3mode/finishes/jade/front-full.webp",
        "rear_image": "/controllers/eightbitdo_ultimate_3mode/finishes/jade/rear-full.webp"
      }
    ]
  }
] as const;

export const eightbitdoIds: ControllerModelId[] = eightbitdoModels.map((d) => d.id);

export function previewModels(): ControllerCatalogEntry[] {
  return eightbitdoModels.map((m) => ({
    id: m.id,
    vendor: "8BitDo",
    name: m.name,
    tagline: m.tagline,
    accent_hex: "#DC2626",
    image_path: m.finishes[0]?.front_image ?? `/controllers/${m.id}/front-full.webp`,
    rear_image_path: m.finishes[0]?.rear_image ?? `/controllers/${m.id}/rear-full.webp`,
    finishes: [...m.finishes],
    max_polling_hz: m.max_polling_hz,
    has_screen: false,
    has_rgb: m.has_rgb,
    has_gyro: m.has_gyro,
    has_trigger_haptics: false,
    motor_count: 2,
    macro_slots: [...m.macro_slots],
    native_supported: NATIVE_EIGHTBITDO_IDS.has(m.id),
    keylinker_capable: false,
    default_capabilities: {
      sticks: 3,
      triggers: 3,
      motors: 3,
      turbo: 0,
      macros: 0,
      changekey: 0,
      lighting: m.has_rgb ? 1 : 0,
      engine: 0,
      nfc: 0,
      sensor: m.has_gyro ? 1 : 0,
      raw_hex: "03030300000000000000",
    },
  }));
}

export const hasDockViews = (_id: ControllerModelId) => false;

// Pixel-verified coordinates on 1280x960 bare transparent studio renders.
const ultimateBareGeometry = {
  aspect: "4 / 3",
  stickRadius: 0.065,
  faceRadius: 0.032,
  dpadRadius: 0.072,
  lbX: 23,
  rbX: 77,
  shoulderTopPct: 5,
  accentHex: "#DC2626",
  ls: { x: 0.242, y: 0.318 },
  rs: { x: 0.620, y: 0.514 },
  dpad: { x: 0.376, y: 0.514 },
  a: { x: 0.754, y: 0.398 },
  x: { x: 0.692, y: 0.318 },
  b: { x: 0.816, y: 0.318 },
  y: { x: 0.754, y: 0.238 },
  view: { x: 0.432, y: 0.314 },
  menu: { x: 0.566, y: 0.314 },
  home: { x: 0.500, y: 0.214 },
} as const;

export const eightbitdoGeometry = {
  eightbitdo_ultimate_bt: ultimateBareGeometry,
  eightbitdo_ultimate_24g: ultimateBareGeometry,
  eightbitdo_ultimate_2_wireless: ultimateBareGeometry,
  eightbitdo_ultimate_2c: {
    aspect: "4 / 3",
    stickRadius: 0.065,
    faceRadius: 0.032,
    dpadRadius: 0.072,
    lbX: 23,
    rbX: 77,
    shoulderTopPct: 5,
    accentHex: "#DC2626",
    ls: { x: 0.23047, y: 0.30729 },
    rs: { x: 0.62891, y: 0.50521 },
    dpad: { x: 0.37109, y: 0.50521 },
    a: { x: 0.76953, y: 0.39583 },
    x: { x: 0.70312, y: 0.30729 },
    b: { x: 0.83594, y: 0.30729 },
    y: { x: 0.76953, y: 0.21875 },
    view: { x: 0.37891, y: 0.19792 },
    menu: { x: 0.62109, y: 0.19792 },
    home: { x: 0.5, y: 0.19792 },
  },
  eightbitdo_pro_2: {
    aspect: "4 / 3",
    stickRadius: 0.065,
    faceRadius: 0.032,
    dpadRadius: 0.072,
    lbX: 23,
    rbX: 77,
    shoulderTopPct: 5,
    accentHex: "#DC2626",
    ls: { x: 0.36719, y: 0.48958 },
    rs: { x: 0.63281, y: 0.48958 },
    dpad: { x: 0.24219, y: 0.30208 },
    a: { x: 0.75781, y: 0.38542 },
    x: { x: 0.68359, y: 0.30208 },
    b: { x: 0.83203, y: 0.30208 },
    y: { x: 0.75781, y: 0.21875 },
    view: { x: 0.45703, y: 0.29688 },
    menu: { x: 0.54297, y: 0.29688 },
    home: { x: 0.75781, y: 0.50521 },
  },
  eightbitdo_ultimate_3mode: {
    aspect: "4 / 3",
    stickRadius: 0.065,
    faceRadius: 0.032,
    dpadRadius: 0.072,
    lbX: 23,
    rbX: 77,
    shoulderTopPct: 5,
    accentHex: "#DC2626",
    ls: { x: 0.244, y: 0.326 },
    rs: { x: 0.618, y: 0.518 },
    dpad: { x: 0.376, y: 0.520 },
    a: { x: 0.756, y: 0.394 },
    x: { x: 0.692, y: 0.316 },
    b: { x: 0.818, y: 0.316 },
    y: { x: 0.756, y: 0.238 },
    view: { x: 0.434, y: 0.316 },
    menu: { x: 0.566, y: 0.316 },
    home: { x: 0.500, y: 0.220 },
  },
} as const;
