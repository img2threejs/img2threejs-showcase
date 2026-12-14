// Both passes must compute the same depth, even after a hinge rotation.
invariant gl_Position;
attribute vec3 treatment;
uniform sampler2D swatches;
varying vec3 loc,world,nOut,localEye;
varying vec2 coord;
varying float ambient;
flat varying vec4 base;
flat varying vec3 flags;
void main(){
  loc=position;
  world=(modelMatrix*vec4(position,1.)).xyz;
  nOut=mat3(modelMatrix)*normal;
  localEye=(cameraPosition-world)*mat3(modelMatrix);
  coord=uv;
  ambient=treatment.y/255.;
  base=texture2D(swatches,vec2((treatment.x+.5)/256.,.25));
  flags=vec3(treatment.x,texture2D(swatches,vec2((treatment.x+.5)/256.,.75)).r,treatment.z);
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}
