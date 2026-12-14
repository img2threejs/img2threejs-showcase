void main(){
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 gl_Position.z-=.000006*gl_Position.w;
}
