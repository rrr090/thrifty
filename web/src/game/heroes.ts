// The heroes: original characters (not any real game's), each with a role, a passive and an ult.
// Portraits are drawn here as SVG from a few look parameters.

export type Role = "Entry" | "Scout" | "Smokes" | "Anchor" | "Support";
export type Passive = "hothead" | "clutch" | "sniper" | "smoke" | "intel" | "eco" | "bank" | "anchor" | "entry" | "slow";
export type UltKind = "power" | "reveal" | "smoke" | "lockdown" | "revive" | "payday";
type Hair = "spikes" | "bun" | "buzz" | "hood" | "bob" | "mohawk" | "long" | "helmet" | "braids" | "swept";
type Eyes = "eyes" | "visor" | "goggles" | "mask";
type Mark = "stripe" | "dots" | "scar" | null;

export interface Look { skin: string; hair: Hair; hairColor: string; accent: string; jacket: string; eyes: Eyes; mark: Mark }
export interface Hero {
  id: string; name: string; role: Role; aim: number;
  passive: Passive; passiveName: string; passiveText: string;
  ult: { name: string; kind: UltKind; cost: number };
  look: Look; starter: boolean; line: string;
}

export const ULT_TEXT: Record<UltKind, string> = {
  power: "Fights 30% harder this round.",
  reveal: "Shows the enemy's plan before you lock in.",
  smoke: "If they read your plan, it doesn't hurt this round.",
  lockdown: "The whole team fights 10% harder on defense (5% on attack).",
  revive: "If the round goes wrong, one teammate gets back up. Retakes get +15%.",
  payday: "Every teammate gets +500 after the round.",
};

/** Traits. Real players get one from their 2026 stats; `why` says which stat. */
export const PASSIVES: Record<Passive, { label: string; text: string; why: string }> = {
  hothead: { label: "Aggressive", text: "Takes a lot of opening duels. On a save call they might buy an SMG anyway.", why: "dies first a lot more than most entries" },
  clutch: { label: "Clutch", text: "Retakes are 40% more likely to work while they're alive.", why: "top 15% clutch win rate in 2026" },
  sniper: { label: "Long Barrel", text: "Gets 10% more out of a sniper and takes one on a full buy call.", why: "" },
  smoke: { label: "Sky Control", text: "If the enemy reads your plan, it only hurts half as much.", why: "controller main" },
  intel: { label: "Info", text: "Your read on the enemy's bank is much sharper, and you see what they usually run.", why: "initiator main" },
  eco: { label: "Headshot Machine", text: "Fights 25% harder holding a pistol or less, so saves and light buys still bite.", why: "top 10% headshot rate in 2026" },
  bank: { label: "Bookkeeper", text: "Every teammate earns +100 a round.", why: "" },
  anchor: { label: "Site Anchor", text: "Fights 8% harder on defense.", why: "sentinel main" },
  entry: { label: "Entry", text: "Fights 8% harder on attack.", why: "lots of first kills" },
  slow: { label: "Patient", text: "Slow default plans get an extra edge on attack.", why: "" },
};

export const ROLE_ICON: Record<Role, string> = {
  Entry: `<path d="M3 13 L13 3 M9 3 H13 V7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  Scout: `<circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="8" r="1.6" fill="currentColor"/>`,
  Smokes: `<circle cx="6" cy="9" r="3.6" fill="currentColor" opacity=".7"/><circle cx="10.5" cy="7" r="3.8" fill="currentColor"/>`,
  Anchor: `<path d="M8 2 V14 M4 10 Q8 15 12 10 M5.5 5 H10.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  Support: `<path d="M6 2 H10 V6 H14 V10 H10 V14 H6 V10 H2 V6 H6 Z" fill="currentColor"/>`,
};

export const HEROES: Hero[] = [
  { id: "kestrel", name: "Kestrel", role: "Entry", aim: 86, passive: "hothead", passiveName: "Hothead",
    passiveText: "Best aim on the team, but hates saving. On a save call they might buy an SMG anyway.",
    ult: { name: "Afterburn", kind: "power", cost: 7 }, starter: true, line: "Saving is for people who miss.",
    look: { skin: "#d9a37c", hair: "spikes", hairColor: "#f5c542", accent: "#ff7a45", jacket: "#3a2320", eyes: "eyes", mark: "stripe" } },
  { id: "juno", name: "Juno", role: "Support", aim: 81, passive: "clutch", passiveName: "Clutch",
    passiveText: "Retakes are 40% more likely to work while Juno is still alive.",
    ult: { name: "Second Wind", kind: "revive", cost: 7 }, starter: true, line: "Still one of me left.",
    look: { skin: "#8d5a3b", hair: "bun", hairColor: "#1b1b1f", accent: "#53c5a0", jacket: "#16322b", eyes: "eyes", mark: "dots" } },
  { id: "mako", name: "Mako", role: "Anchor", aim: 84, passive: "sniper", passiveName: "Long Barrel",
    passiveText: "Gets 10% more out of a sniper. Takes one on a full buy call if the team can pay.",
    ult: { name: "Tripwire Grid", kind: "lockdown", cost: 7 }, starter: true, line: "Nobody walks through my angle.",
    look: { skin: "#f1c9a5", hair: "buzz", hairColor: "#6b4a2f", accent: "#6aabf1", jacket: "#1a2a40", eyes: "goggles", mark: null } },
  { id: "brick", name: "Brick", role: "Smokes", aim: 76, passive: "smoke", passiveName: "Thick Smoke",
    passiveText: "If the enemy reads your plan, it only hurts half as much.",
    ult: { name: "Blackout", kind: "smoke", cost: 6 }, starter: true, line: "Can't shoot what you can't see.",
    look: { skin: "#5e3b28", hair: "hood", hairColor: "#3b3450", accent: "#9b8cff", jacket: "#28223a", eyes: "eyes", mark: "scar" } },
  { id: "pixel", name: "Pixel", role: "Scout", aim: 78, passive: "intel", passiveName: "Drone Feed",
    passiveText: "Your read on the enemy's bank gets much sharper, and you see what they usually run.",
    ult: { name: "Full Sweep", kind: "reveal", cost: 6 }, starter: true, line: "Three on B. Trust me.",
    look: { skin: "#e8b99a", hair: "bob", hairColor: "#ff6fae", accent: "#ff6fae", jacket: "#3a1d2c", eyes: "visor", mark: null } },
  { id: "sable", name: "Sable", role: "Entry", aim: 83, passive: "eco", passiveName: "Pistol Wizard",
    passiveText: "Fights 25% harder holding a pistol or less, so saves and light buys hurt the enemy.",
    ult: { name: "Overdrive", kind: "power", cost: 7 }, starter: true, line: "Who needs a rifle?",
    look: { skin: "#b9784f", hair: "mohawk", hairColor: "#e8e8e8", accent: "#f5c542", jacket: "#2e2a1a", eyes: "mask", mark: null } },
  { id: "tally", name: "Tally", role: "Support", aim: 77, passive: "bank", passiveName: "Bookkeeper",
    passiveText: "Every teammate earns +100 a round while Tally is on the team.",
    ult: { name: "Payday", kind: "payday", cost: 7 }, starter: false, line: "Receipts, please.",
    look: { skin: "#f1c9a5", hair: "long", hairColor: "#c0392b", accent: "#53c556", jacket: "#1d3320", eyes: "goggles", mark: null } },
  { id: "quill", name: "Quill", role: "Smokes", aim: 82, passive: "slow", passiveName: "Patient",
    passiveText: "Slow default plans get an extra edge on attack.",
    ult: { name: "Cloudfall", kind: "smoke", cost: 6 }, starter: false, line: "Wait for it.",
    look: { skin: "#d9a37c", hair: "swept", hairColor: "#2d2a6e", accent: "#7d6bff", jacket: "#1f1d40", eyes: "eyes", mark: "dots" } },
  { id: "bastion", name: "Bastion", role: "Anchor", aim: 80, passive: "anchor", passiveName: "Hold the Line",
    passiveText: "Fights 8% harder on defense.",
    ult: { name: "Lockdown", kind: "lockdown", cost: 7 }, starter: false, line: "This site is closed.",
    look: { skin: "#5e3b28", hair: "helmet", hairColor: "#4fb3bf", accent: "#4fb3bf", jacket: "#173236", eyes: "visor", mark: null } },
  { id: "rook", name: "Rook", role: "Scout", aim: 85, passive: "sniper", passiveName: "Long Barrel",
    passiveText: "Gets 10% more out of a sniper. Takes one on a full buy call if the team can pay.",
    ult: { name: "Mark Target", kind: "reveal", cost: 7 }, starter: false, line: "I see you.",
    look: { skin: "#8d5a3b", hair: "buzz", hairColor: "#111114", accent: "#e76624", jacket: "#35200f", eyes: "eyes", mark: "scar" } },
  { id: "ember", name: "Ember", role: "Entry", aim: 84, passive: "entry", passiveName: "First In",
    passiveText: "Fights 8% harder on attack.",
    ult: { name: "Firestorm", kind: "power", cost: 7 }, starter: false, line: "Follow the smoke. Mine.",
    look: { skin: "#f1c9a5", hair: "spikes", hairColor: "#ff5a1f", accent: "#ff5a1f", jacket: "#3a1a10", eyes: "eyes", mark: "stripe" } },
  { id: "nyx", name: "Nyx", role: "Support", aim: 81, passive: "clutch", passiveName: "Clutch",
    passiveText: "Retakes are 40% more likely to work while Nyx is still alive.",
    ult: { name: "Night Shift", kind: "revive", cost: 7 }, starter: false, line: "Not done yet.",
    look: { skin: "#b9784f", hair: "braids", hairColor: "#1c1530", accent: "#c08bff", jacket: "#241933", eyes: "visor", mark: "dots" } },
];
export const HERO: Record<string, Hero> = Object.fromEntries(HEROES.map((x) => [x.id, x]));
export const STARTERS = HEROES.filter((x) => x.starter).map((x) => x.id);

// ---------- portraits ----------

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

let uid = 0;
/** A bust portrait, 100x100. */
export function portrait(heroId: string, opts: { bg?: boolean } = {}): string {
  const x = HERO[heroId];
  if (!x) return "";
  const L = x.look;
  const id = `p${uid++}`;
  const skinD = shade(L.skin, -0.22);
  const hairD = shade(L.hairColor, -0.3);
  const back: string[] = [];
  const front: string[] = [];
  switch (L.hair) {
    case "spikes":
      front.push(`<path d="M31 42 L29 22 L38 30 L40 13 L48 27 L54 11 L58 27 L67 15 L66 31 L73 26 L69 43 C66 30 58 26 50 26 C41 26 34 31 31 42Z" fill="${L.hairColor}"/>`);
      break;
    case "bun":
      front.push(`<circle cx="50" cy="15" r="9" fill="${L.hairColor}"/><path d="M32 42 C30 24 42 19 50 19 C58 19 70 24 68 42 C64 31 58 28 50 28 C42 28 36 31 32 42Z" fill="${L.hairColor}"/>`);
      break;
    case "buzz":
      front.push(`<path d="M33 40 C32 25 41 21 50 21 C59 21 68 25 67 40 C63 31 57 29 50 29 C43 29 37 31 33 40Z" fill="${L.hairColor}"/>`);
      break;
    case "hood":
      back.push(`<path d="M24 74 C20 46 28 14 50 13 C72 14 80 46 76 74 Z" fill="${L.hairColor}"/>`);
      front.push(`<path d="M30 46 C29 26 40 20 50 20 C60 20 71 26 70 46 C67 30 60 25 50 25 C40 25 33 30 30 46Z" fill="${shade(L.hairColor, 0.12)}"/>`);
      break;
    case "bob":
      back.push(`<path d="M29 58 C26 34 34 18 50 18 C66 18 74 34 71 58 L64 58 L64 44 L36 44 L36 58Z" fill="${L.hairColor}"/>`);
      front.push(`<path d="M32 44 C32 27 41 21 50 21 C61 21 69 28 68 44 C62 36 56 31 47 33 C41 35 36 39 32 44Z" fill="${L.hairColor}"/>`);
      break;
    case "mohawk":
      front.push(`<path d="M45 34 C44 20 46 10 50 7 C54 10 56 20 55 34 C53 30 47 30 45 34Z" fill="${L.hairColor}"/><path d="M34 40 C34 30 40 26 44 25 L44 31 C39 32 36 35 34 40Z M66 40 C66 30 60 26 56 25 L56 31 C61 32 64 35 66 40Z" fill="${hairD}" opacity=".7"/>`);
      break;
    case "long":
      back.push(`<path d="M28 80 C24 50 30 18 50 18 C70 18 76 50 72 80 L64 80 L64 46 L36 46 L36 80Z" fill="${L.hairColor}"/>`);
      front.push(`<path d="M32 44 C31 27 41 20 50 20 C60 20 69 27 68 44 C64 33 54 27 44 30 C38 33 34 38 32 44Z" fill="${L.hairColor}"/>`);
      break;
    case "helmet":
      front.push(`<path d="M28 46 C27 24 38 15 50 15 C62 15 73 24 72 46 L66 46 C66 32 60 26 50 26 C40 26 34 32 34 46Z" fill="${L.hairColor}"/><path d="M28 46 C27 24 38 15 50 15 C62 15 73 24 72 46" fill="none" stroke="${shade(L.hairColor, 0.35)}" stroke-width="2"/><rect x="46" y="15" width="8" height="10" rx="2" fill="${hairD}"/>`);
      break;
    case "braids":
      back.push(`<path d="M30 44 C26 56 30 70 27 82 L35 82 C37 70 35 56 36 46Z M70 44 C74 56 70 70 73 82 L65 82 C63 70 65 56 64 46Z" fill="${L.hairColor}"/>`);
      front.push(`<path d="M32 44 C31 26 41 20 50 20 C59 20 69 26 68 44 C65 33 58 28 50 28 C42 28 35 33 32 44Z" fill="${L.hairColor}"/><path d="M38 24 L40 34 M46 21 L47 31 M54 21 L53 31 M62 24 L60 34" stroke="${hairD}" stroke-width="1.6"/>`);
      break;
    case "swept":
      front.push(`<path d="M31 44 C28 24 42 16 54 17 C66 18 72 28 69 42 C66 34 60 30 52 31 C44 31 40 34 36 40 C35 36 36 32 38 29 C34 33 32 38 31 44Z" fill="${L.hairColor}"/>`);
      break;
  }
  let eyes = "";
  switch (L.eyes) {
    case "eyes":
      eyes = `<ellipse cx="43" cy="45" rx="2.4" ry="2.8" fill="#16161c"/><ellipse cx="57" cy="45" rx="2.4" ry="2.8" fill="#16161c"/>
        <path d="M38.5 40 L46.5 39 M53.5 39 L61.5 40" stroke="${hairD}" stroke-width="2" stroke-linecap="round"/>`;
      break;
    case "visor":
      eyes = `<rect x="34" y="40" width="32" height="8" rx="4" fill="${L.accent}"/><rect x="36" y="41.5" width="12" height="2" rx="1" fill="#fff" opacity=".6"/>`;
      break;
    case "goggles":
      eyes = `<path d="M33 44 H67" stroke="#222" stroke-width="3"/><circle cx="43" cy="45" r="5.5" fill="#1a1d26" stroke="${L.accent}" stroke-width="2"/><circle cx="57" cy="45" r="5.5" fill="#1a1d26" stroke="${L.accent}" stroke-width="2"/><circle cx="41.5" cy="43.5" r="1.4" fill="#fff" opacity=".7"/><circle cx="55.5" cy="43.5" r="1.4" fill="#fff" opacity=".7"/>`;
      break;
    case "mask":
      eyes = `<ellipse cx="43" cy="44" rx="2.4" ry="2.6" fill="#16161c"/><ellipse cx="57" cy="44" rx="2.4" ry="2.6" fill="#16161c"/>
        <path d="M38.5 39.5 L46.5 39 M53.5 39 L61.5 39.5" stroke="${hairD}" stroke-width="2" stroke-linecap="round"/>`;
      break;
  }
  const mouth = L.eyes === "mask"
    ? `<path d="M34 50 C40 49 60 49 66 50 L64 60 C58 66 42 66 36 60Z" fill="${L.jacket}" stroke="${L.accent}" stroke-width="1.5"/><path d="M40 55 H60" stroke="${L.accent}" stroke-width="1.2" opacity=".7"/>`
    : `<path d="M45 56 Q50 58.5 55 56" fill="none" stroke="${skinD}" stroke-width="1.8" stroke-linecap="round"/>`;
  const mark = L.mark === "stripe" ? `<path d="M34 50 L42 48" stroke="${L.accent}" stroke-width="2.4" stroke-linecap="round"/>`
    : L.mark === "dots" ? `<circle cx="38" cy="51" r="1.2" fill="${L.accent}"/><circle cx="41" cy="53" r="1.2" fill="${L.accent}"/><circle cx="62" cy="51" r="1.2" fill="${L.accent}"/><circle cx="59" cy="53" r="1.2" fill="${L.accent}"/>`
    : L.mark === "scar" ? `<path d="M59 37 L63 47" stroke="${shade(L.skin, 0.25)}" stroke-width="1.6" stroke-linecap="round"/>` : "";
  const bg = opts.bg === false ? "" : `<defs><radialGradient id="${id}" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="${shade(L.accent, -0.35)}"/><stop offset="1" stop-color="#0e1016"/></radialGradient></defs><rect width="100" height="100" fill="url(#${id})"/>`;
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${bg}
    ${back.join("")}
    <path d="M12 100 C14 80 30 72 50 72 C70 72 86 80 88 100Z" fill="${L.jacket}"/>
    <path d="M36 74 L50 88 L64 74" fill="none" stroke="${L.accent}" stroke-width="3" stroke-linejoin="round"/>
    <path d="M14 100 C16 86 24 79 34 76" fill="none" stroke="${L.accent}" stroke-width="2" opacity=".6"/>
    <rect x="43.5" y="58" width="13" height="16" rx="5" fill="${skinD}"/>
    <ellipse cx="32.5" cy="47" rx="3" ry="4.5" fill="${skinD}"/><ellipse cx="67.5" cy="47" rx="3" ry="4.5" fill="${skinD}"/>
    <path d="M33 42 C33 27 41 22 50 22 C59 22 67 27 67 42 C67 55 60 64 50 64 C40 64 33 55 33 42Z" fill="${L.skin}"/>
    ${mark}${eyes}${mouth}
    ${front.join("")}
  </svg>`;
}
