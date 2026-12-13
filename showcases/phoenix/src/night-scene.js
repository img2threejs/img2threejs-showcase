import * as THREE from 'three';

const grain = /* glsl */`
  float h31(vec3 p) {
    p = fract(p * .1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x+p.y)*p.z);
  }
  float skyNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f*f*(3.-2.*f);
    return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x),
                   mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x),
                   mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

function sky() {
  return new THREE.Mesh(new THREE.SphereGeometry(7.0, 40, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vDome; void main(){vDome=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader: `varying vec3 vDome;
      ${grain}
      void main(){
        vec3 d = normalize(vDome);
        float horizon = smoothstep(-.32, .12, d.y);
        vec3 air = mix(vec3(.0015,.0026,.006), vec3(.0049,.017,.045), horizon);
        float bank = skyNoise(vec3(d.xz*6.0, d.y*15.0)) * .52 + skyNoise(d*32.0)*.18;
        air *= .48 + .52 * smoothstep(.19,.56,bank);
        vec2 space = vec2(atan(d.z,d.x), asin(d.y)) * 188.0;
        vec2 cell = floor(space), f = fract(space)-.5;
        float salience = h31(vec3(cell,39.0));
        vec2 shift = vec2(h31(vec3(cell,8.0)),h31(vec3(cell,9.0))) * .68 - .34;
        float radius = .052 + .064 * salience * salience;
        float star = 1.0 - smoothstep(radius, radius + max(fwidth(space.x), fwidth(space.y))*.42, length(f-shift));
        star *= smoothstep(.96,1.0,salience)*smoothstep(-.30,.04,d.y);
        gl_FragColor=vec4(air+vec3(.27,.48,.79)*star*.66,1.0);
      }`,
  }));
}

export function nightScene(scene) {
  const dome = sky();
  dome.name = 'Night sky';
  dome.renderOrder = -10;
  const lights = new THREE.Group();
  lights.name = 'Moonlit phoenix';
  const moon = new THREE.DirectionalLight(0x9bbcfe, .76);
  moon.position.set(.14, 1.9, -.92);
  const fill = new THREE.HemisphereLight(0x87b6ff, 0x493124, .47);
  const face = new THREE.DirectionalLight(0xffcf9a, .35);
  face.position.set(.8, .7, 1.4);
  lights.add(moon, fill, face);
  scene.add(dome, lights);
  return { dome, lights };
}
