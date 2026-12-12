// src/modules/BOM/bomRules.js
// -----------------------------------------------------------------------
// Yeh file sirf RULES/CALCULATIONS ka logic rakhti hai — koi DB call nahi.
// Isse rules.py ke saare rules translate kiye gaye hain (FLC, starter type,
// quantity formulas) plus 2 naye inputs (Application Type, Panel Type) ke
// liye simple extra rules add kiye gaye hain.
// -----------------------------------------------------------------------

export const STANDARD_RATINGS = [
  16, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 320, 400, 630,
];

// Motor efficiency: IE3 vs IE5 ke liye fixed values (rules.py mein yeh
// 0.90 fixed tha — ab efficiency type ke hisaab se badalta hai)
const EFFICIENCY_MAP = {
  IE3: 0.90,
  IE5: 0.95,
};

const POWER_FACTOR = 0.85;
const SAFETY_FACTOR = 1.25;

/** FLC (Full Load Current) calculate karta hai */
export function calculateFLC(motorKw, voltage, efficiencyType) {
  const efficiency = EFFICIENCY_MAP[efficiencyType] || 0.90;
  const flc =
    (motorKw * 1000) / (Math.sqrt(3) * voltage * POWER_FACTOR * efficiency);
  return Number(flc.toFixed(2));
}

/** Current mein safety margin (25%) add karke pehla standard rating jo
 *  us margin se equal ya usse bada ho, wapas deta hai. */
export function nextStandardRating(current) {
  const margin = current * SAFETY_FACTOR;
  const found = STANDARD_RATINGS.find((r) => r >= margin);
  return found || STANDARD_RATINGS[STANDARD_RATINGS.length - 1];
}

/** Motor kW ke hisaab se Starter Type decide karta hai */
export function getStarterType(motorKw) {
  if (motorKw <= 7.5) return "DOL";
  if (motorKw <= 55) return "STAR_DELTA";
  return "VFD";
}

/** Panel Type input se enclosure IP rating nikalta hai */
export function getEnclosureIP(panelType) {
  // panelType values: "STANDARD_IP54" | "STANDARD_NO_IP" | "NONSTD_IP65" | "NONSTD_NO_IP"
  if (panelType.includes("IP65")) return "IP65";
  if (panelType.includes("IP54")) return "IP54";
  return "None";
}

/**
 * Saare component-selection rules — rules.py se + Application/Panel Type
 * ke chhote extra rules. Yeh sirf "requirement list" return karta hai —
 * category + description + quantity + (optional) requiredRating.
 * DB se actual product match karna BomModule.jsx ka kaam hai.
 */
export function generateRequiredComponents(inputs) {
  const { applicationType, pumpCount, motorKw, efficiencyType, panelType, voltage = 415 } = inputs;

  const flc = calculateFLC(motorKw, voltage, efficiencyType);
  const feederRating = nextStandardRating(flc);
  const mainRating = nextStandardRating(flc * pumpCount);
  const starterType = getStarterType(motorKw);
  const enclosureIP = getEnclosureIP(panelType);

  const items = [];
  const add = (category, description, quantity, requiredRating = null) => {
    if (quantity > 0) items.push({ category, description, quantity, requiredRating });
  };

  // ---------- Starter-dependent components ----------
  if (starterType === "DOL") {
    add("Contactor", `Power Contactor for ${motorKw}kW motor`, pumpCount, motorKw);
    add("Overload Relay", "Overload Relay (OLR)", pumpCount);
    add("Contactor Block", "Contactor Block 2NO-2NC", pumpCount);
  } else if (starterType === "STAR_DELTA") {
    add("Contactor", `Main Contactor for ${motorKw}kW motor`, pumpCount, motorKw);
    add("Contactor", `Star Contactor for ${motorKw}kW motor`, pumpCount, motorKw);
    add("Contactor", `Delta Contactor for ${motorKw}kW motor`, pumpCount, motorKw);
    add("Star Delta Timer", "Star Delta Timer 240-415V AC 3-30 Sec", pumpCount);
    add("Contactor Block", "Contactor Block 2NO-2NC", pumpCount * 4);
  } else if (starterType === "VFD") {
    add("VFD", `VFD for ${motorKw}kW motor`, pumpCount, motorKw);
    add("Contactor", `Bypass Contactor for ${motorKw}kW motor`, pumpCount, motorKw);
    add("Contactor Block", "Contactor Block 2NO-2NC", pumpCount);
  }

  // ---------- Protection ----------
  add("MPCB", `MPCB rated ${feederRating}A`, pumpCount, feederRating);
  add("MPCB Addon Block", "MPCB Side Addon Block 1NO-1NC", pumpCount);
  add("MCCB", `MCCB rated ${mainRating}A, 4P (Main Incomer)`, 1, mainRating);
  add("Rotary Handle", "Extended Rotary Handle", 1);
  add("MCB", "MCB 6A SP (Control Circuit)", pumpCount + 2);
  add("MCB", "MCB 2P 16A (Instrumentation)", 2);

  // ---------- Panel-level fixed items ----------
  add("Current Transformer", "Current Transformer 3-Phase Set", 3);
  add("CT Shorting Terminal", "CT Shorting Terminal", 3);
  add("SMPS", "SMPS 24VDC", 1);
  add("Emergency Stop", "Emergency Stop Mushroom Pushbutton", 1);
  add("Single Phase Preventor", "Single Phase Preventor 3PH 415VAC", 1);
  add("Thermostat", "Thermostat 250 Deg Cen", 1);
  add("Multi-Function Meter", "Multi-Function Meter", 1);
  add("Voltage Relay", "Under/Over Voltage Relay", 1);
  add("Busbar", "25x10mm Copper Busbar", 1);
  add("Earth Bar", "Earth Bar", 1);
  add("Cable Tray", "Cable Tray 45x60mm", 1);

  // ---------- Per-pump indication ----------
  add("Pilot Light", "Pilot Light Green (Run)", pumpCount);
  add("Pilot Light", "Pilot Light Red (Trip)", pumpCount);
  add("Pilot Light", "Pilot Light Blue (Auto)", pumpCount);
  add("Selector Switch", "Selector Switch 3 Position Stay Put", pumpCount);
  add("NO Element", "NO Element (Auxiliary Contact)", pumpCount * 3);

  // ---------- Terminal Blocks ----------
  add("Terminal Block", "Clipon Terminal 2.5 sqmm", pumpCount * 20 + 20);
  add("Terminal Block", "Terminal Block 10 sqmm", pumpCount * 6);

  // ---------- Ventilation ----------
  const fanCount = pumpCount < 3 ? 1 : 2;
  add("Exhaust Fan", "Exhaust Fan 230V AC", fanCount);
  add("Fan Filter", "Fan Filter", fanCount * 2);
  add("Safety Grill", 'Safety Grill for 4" Fan', fanCount);

  // ---------- Enclosure ----------
  const enclosureCount = pumpCount <= 3 ? 1 : 2;
  add("Panel Enclosure", `Panel Enclosure (${enclosureIP})`, enclosureCount);

  // ---------- Application Type based extra items (simple rule) ----------
  if (applicationType === "Booster") {
    add("Pressure Sensor", "Pressure Transmitter 4-20mA", 1);
  } else if (applicationType === "Drain") {
    add("Level Sensor", "Dry Run / Level Sensor", 1);
  } else if (applicationType === "HVAC") {
    add("Flow Sensor", "Flow Sensor 4-20mA", 1);
  }

  return {
    calculations: { flc, feederRating, mainRating, starterType, enclosureIP },
    items,
  };
}

