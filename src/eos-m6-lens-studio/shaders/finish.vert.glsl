// Both passes must compute the same depth, even after a hinge rotation.
invariant gl_Position;
attribute vec3 treatment;
uniform sampler2D swatches;
varying vec3 loc,world,nOut,localEye;
varying vec2 coord;
varying float ambient;
flat varying vec4 base;
flat varying vec3 flags;
#ifdef ASSEMBLY
attribute float articleIndex;
uniform highp sampler2D uMoves;
flat varying vec4 articleState;
#endif
void main(){
#ifdef ASSEMBLY
  int i=int(articleIndex);
  mat4 pose=mat4(texelFetch(uMoves,ivec2(0,i),0),texelFetch(uMoves,ivec2(1,i),0),texelFetch(uMoves,ivec2(2,i),0),texelFetch(uMoves,ivec2(3,i),0));
  articleState=texelFetch(uMoves,ivec2(4,i),0);
  if(articleState.x>=.999){gl_Position=vec4(2.,2.,2.,1.);return;}
#else
  mat4 pose=modelMatrix;
#endif
  loc=position;
  world=(pose*vec4(position,1.)).xyz;
  nOut=mat3(pose)*normal;
  localEye=(cameraPosition-world)*mat3(pose);
  coord=uv;
  ambient=treatment.y/255.;
  base=texture2D(swatches,vec2((treatment.x+.5)/256.,.25));
  flags=vec3(treatment.x,texture2D(swatches,vec2((treatment.x+.5)/256.,.75)).r,treatment.z);
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  // A screen print shares the alloy's triangles. Bias only its depth in
  // both passes so it cannot flicker or float above a curved shoulder.
  if(treatment.z>1.5)gl_Position.z-=gl_Position.w*1e-6;
}
