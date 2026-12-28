// Effects: hot sparks that fall and bounce, branching lightning, the pressure
// wave with ice and dust, frost breaking off the forming serpent, drifting
// crystals, and the lamps they all are.
// Every value is a pure function of the inputs. Positions are in rig space
// unless said otherwise.
import { createFxContext } from './fx-context.js';
import { shutterTools } from './fx-shutter.js';
import { updateSerpentLamps } from './fx-serpent.js';
import { updateSparks } from './fx-sparks.js';
import { updateWave } from './fx-wave.js';
import { updateLightning } from './fx-lightning.js';
import { updateVenom } from './fx-venom.js';
import { updateGate } from './fx-gate.js';
import { updateAir } from './fx-air.js';
import { updateGiant } from './fx-giant.js';

export function createFx(
  rig, spirit, scene,
) {
  const ctx = createFxContext(rig, spirit, scene);
  function update(f, camera, sp) {
    const t = f?.time ?? 0;
    const lamps = [];
    const out = {
      lamps, waves: [],
      air: f?.air ?? 0, low: f?.mist ?? 0, time: t,
    };
    const tools = shutterTools(f);
    ctx.beginFrame(camera);
    updateSerpentLamps(ctx, sp, lamps);
    updateSparks(ctx, f, t, lamps, tools);
    updateWave(ctx, f, t, out, lamps, tools);
    updateLightning(ctx, f, t, lamps);
    ctx.shed.begin();
    updateVenom(ctx, sp, t, lamps);
    updateGate(ctx, f, t, out, lamps, tools);
    ctx.shed.end();
    updateAir(ctx, f, t);
    updateGiant(ctx, f, t, out, lamps);
    ctx.finishFrame(f, lamps, camera);
    return out;
  }
  return { group: ctx.group, update, giant: ctx.giant };
}
