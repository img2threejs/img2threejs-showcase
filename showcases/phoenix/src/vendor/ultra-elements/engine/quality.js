// Fixed per session so changing camera or visual mode never resets the fluid.
export const Q = { tier: matchMedia('(pointer: coarse)').matches ? 'low' : 'high' };
