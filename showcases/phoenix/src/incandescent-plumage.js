// The stock normal, albedo and ORM keep their original UVs. This replaces the surface's
// illumination, not its painted feather pattern or its real specular response.
export function incandescentPlumage(source) {
  const material = source.clone();
  const time = { value: 0 };
  material.name = 'Incandescent plumage';
  material.customProgramCacheKey = () => 'phoenix-incandescent';
  material.onBeforeCompile = shader => {
    shader.uniforms.uHeatSeconds = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlumageRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlumageRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uHeatSeconds;\nvarying vec3 vPlumageRest;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 p = vPlumageRest;
        vec3 tint = diffuseColor.rgb;
        float luma = dot(tint, vec3(.2126, .7152, .0722));
        // Beak tip and originally dark eye preserve a glossy horn/obsidian response.
        float beak = smoothstep(.237, .271, p.x) * (1.0 - smoothstep(.045, .075, p.y));
        float head = smoothstep(.083, .21, p.x) * (1.0 - smoothstep(.045, .09, abs(p.z)));
        float eye = head * (1.0 - smoothstep(.060, .13, luma));
        float face = max(beak, eye);
        float wing = smoothstep(.16, .59, abs(p.z));
        float tail = smoothstep(.33, .96, -p.x);
        float thin = max(wing, tail);
        float crest = head * smoothstep(.073, .109, p.y) * (1.0 - smoothstep(.235, .265, p.x));
        float rim = pow(1.0 - clamp(abs(normal.z), 0.0, 1.0), 2.35);
        float tooth = smoothstep(.06, .35, luma);
        float barb = .66 + .34 * clamp(.5 + normal.y * .55, 0.0, 1.0);
        // Dark overlaps stay dark even where the wing is generally hot. Longitudinal heat
        // pulses travel aft in the rest frame; the bones carry them through the downstroke.
        float wave = .76 + .17 * sin(6.2831853 * uHeatSeconds + p.x * 21.0 + abs(p.z) * 8.0)
                          + .07 * sin(9.4247779 * uHeatSeconds + p.x * 37.0 - p.y * 19.0);
        float plate = pow(tooth, 1.6) * barb * wave;
        float edge = rim * (.78 + thin * .22) * (.60 + tooth * .40);
        float backlight = thin * (.64 + .60 * max(0.0, -normal.y)) * plate;
        vec3 coal = vec3(.48, .014, .0006) * (.065 + plate * 1.65);
        vec3 hot = vec3(3.3, .37, .009) * (backlight + edge * .42);
        vec3 white = vec3(11.0, 4.3, .63) * (edge * edge * 1.32 + crest * plate * .68);
        totalEmissiveRadiance += (coal + hot + white) * (1.0 - face);
        diffuseColor.rgb *= mix(.075, .065, face);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.017, .012, .010), beak * .8);
        roughnessFactor = mix(clamp(roughnessFactor, .42, .9), .28, face);
        metalnessFactor = 0.05 + .18 * face;
      `);
  };
  return { material, setTime(seconds) { time.value = seconds; } };
}
