// Roles, role abilities, traits, and the player tokens drawn for them (team colour + role icon).

export type Role = "Duelist" | "Initiator" | "Controller" | "Sentinel";
export const ROLES: Role[] = ["Duelist", "Initiator", "Controller", "Sentinel"];
export type Passive = "hothead" | "clutch" | "sniper" | "smoke" | "intel" | "eco" | "bank" | "anchor" | "entry" | "slow";
export type UltKind = "power" | "reveal" | "smoke" | "lockdown" | "revive" | "payday";

export const ULT_TEXT: Record<UltKind, string> = {
  power: "Fights 30% harder this round.",
  reveal: "Shows the enemy's plan before you lock in, and all of their players until your mid-round call.",
  smoke: "If they read your plan, it doesn't hurt this round.",
  lockdown: "The whole team fights 10% harder on defense (5% on attack).",
  revive: "If the round goes wrong, one teammate gets back up. Retakes get +15%.",
  payday: "Every teammate gets +500 after the round.",
};

/** Every role has one big play, charged by kills, deaths and plants. */
export const ROLE_ULT: Record<Role, { name: string; kind: UltKind; cost: number }> = {
  Duelist: { name: "Hero play", kind: "power", cost: 7 },
  Initiator: { name: "Full recon", kind: "reveal", cost: 6 },
  Controller: { name: "Smoke wall", kind: "smoke", cost: 6 },
  Sentinel: { name: "Lockdown", kind: "lockdown", cost: 7 },
};

export const ROLE_ICON: Record<Role, string> = {
  Duelist: `<path d="M3 13 L13 3 M9 3 H13 V7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  Initiator: `<circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="8" r="1.6" fill="currentColor"/>`,
  Controller: `<circle cx="6" cy="9" r="3.6" fill="currentColor" opacity=".7"/><circle cx="10.5" cy="7" r="3.8" fill="currentColor"/>`,
  Sentinel: `<path d="M8 1.5 L13.5 4 V8 C13.5 11.5 11 13.6 8 14.5 C5 13.6 2.5 11.5 2.5 8 V4 Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`,
};

/** Traits. Real players get one from their 2026 stats; `why` says which stat. */
export const PASSIVES: Record<Passive, { label: string; text: string; why: string }> = {
  hothead: { label: "Aggressive", text: "Takes a lot of opening duels. On a save call they might buy an SMG anyway.", why: "dies first a lot more than most duelists" },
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

export const ROLE_COLOR: Record<Role, string> = { Duelist: "#ff8a5c", Initiator: "#6fd3a8", Controller: "#a993ff", Sentinel: "#6aabf1" };

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

let uid = 0;
/** A round token: team colour, role icon. 100x100. */
export function avatarSvg(role: Role, color: string): string {
  const id = `av${uid++}`;
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs><radialGradient id="${id}" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="${shade(color, 0.1)}"/><stop offset="1" stop-color="${shade(color, -0.55)}"/></radialGradient></defs>
    <circle cx="50" cy="50" r="50" fill="url(#${id})"/>
    <g transform="translate(22 22) scale(3.5)" color="#fff">${ROLE_ICON[role]}</g>
  </svg>`;
}
