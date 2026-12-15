// Native Babylon guests (the Babylon build): species bodies, a wardrobe of garments and accessories,
// and the animator, with no three.js at runtime. See guest.ts for the Guest contract.
export { buildGuest, idle, type Guest, type GuestOptions } from './guest';
export { Workshop } from './workshop';
export type { Outfit, SpeciesId, Anatomy, Fit } from './anatomy';
export { SPECIES } from './species';
export { GARMENTS } from './garments';
export { ACCESSORIES } from './accessories';
export type { WardrobeMaterials } from './materials';
export type { Motion } from './animator';
export type { Tailored, TailorJob } from './tailor';
