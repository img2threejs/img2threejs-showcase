// The serpent's materials: one family for the body, one for the head, all through the same clay patch.
import { clay } from './mats-clay.js';
import { bodyMats } from './mats-body.js';
import { headMats } from './mats-head.js';

// uni: per creature {uSp, uRage, uForm, uThroat, uEye, uSlit, uFang, uGape, uGiant}.
export function godMats(uni) {
  const key = 'v1';
  const common = {
    uRage: uni.uRage, uForm: uni.uForm, uGiant: uni.uGiant,
  };
  const wrap = (n, p, o) => clay(p, {
    ...o, key: n + key, uni: { ...common, ...o.uni },
  });
  return { ...bodyMats(uni, wrap), ...headMats(uni, wrap) };
}
