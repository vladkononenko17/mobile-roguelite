/**
 * Real-world sizes of the machine, in metres (x to the right, y up, z towards the player).
 * Based on the typical single-player cabinets now standing in Kyiv: about 80 × 87 × 210 cm,
 * glass on three sides, a 3-prong claw, plush toys 10–20 cm tall.
 */
export const CAB = {
  w: 0.8,
  d: 0.87,
  /** Top of the lower cabinet = floor the toys lie on. */
  floor: 0.86,
  /** Top edge of the glass. */
  glassTop: 1.86,
  /** Total height with the lit sign. */
  top: 2.12,
};

/** Inside of the glass box. */
export const IN = {
  x0: -0.375,
  x1: 0.375,
  z0: -0.4,
  z1: 0.405,
  /** Clear acrylic in front of the display shelves: toys in the pile stay in front of it. */
  shelfWall: -0.27,
};

/** The prize chute: a square hole in the front-left corner, fenced by a low acrylic wall. */
export const CHUTE = {
  x0: IN.x0,
  x1: -0.15,
  z0: 0.18,
  z1: IN.z1,
  wallH: 0.17,
  /** Bottom of the shaft, where the prize lands behind the flap. */
  bottom: 0.3,
};

/** Where the claw can travel (centre of the claw head). */
export const GANTRY = {
  x0: -0.3,
  x1: 0.305,
  z0: -0.19,
  z1: 0.33,
  /** Height of the trolley the cable hangs from. */
  y: 1.8,
  /** Home position: above the chute. */
  homeX: -0.262,
  homeZ: 0.292,
};

/** Price of one game in hryvnias and the coin the machine takes. */
export const PRICE = 20;
export const COIN = 10;
