uniform vec4 uPass;
void main(){
 float d=(uPass.x-gl_FragCoord.x);
 if(d<0.||d>uPass.y)discard;
 float a=pow(1.-d/uPass.y,1.65);
 gl_FragColor=vec4(1.,.08+.22*a,.14+.2*a,.46*a);
}
