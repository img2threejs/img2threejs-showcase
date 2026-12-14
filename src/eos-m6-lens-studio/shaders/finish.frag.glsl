uniform sampler2D uLeather,uSatin,uInk;
uniform sampler2D uDisplay;
uniform float uBacklight;
uniform vec3 uPart;
uniform vec4 uContext;
uniform float uFade;
varying vec3 loc,world,nOut,localEye;
varying vec2 coord;
varying float ambient;
flat varying vec4 base;
flat varying vec3 flags;
float sat(float x){return clamp(x,0.,1.);}
float sq(float x){return x*x;}
float spot(float a,float w){return exp(-sq(a/w));}
float pool(vec2 p, vec2 centre,vec2 dims){vec2 k=(p-centre)/dims;return exp(-dot(k,k));}
float hash(vec2 p){
 vec3 h=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
 h+=dot(h,h.yzx+33.33);
 return fract((h.x+h.y)*h.z);
}
float fresnel(float n){return pow(max(0.,1.-n),4.);}
vec3 plate(vec3 eye,vec3 p){
 vec2 a=(p.xy-vec2(.1,0.))/vec2(11.14,7.38);
 float t=.85*a.x-.26*a.y+(eye.x+.8)*.94+.12*sin(eye.y*5.);
 vec3 c=mix(vec3(.065,.18,.22),vec3(.16,.74,.69),spot(t+.47,.43));
 c+=vec3(.47,.135,.39)*spot(t-.2,.47);
 c+=vec3(.09,.28,.44)*spot(t-.86,.48);
 c+=vec3(.16,.13,.145)*spot(t+.36,.14)*(.7+.3*a.y);
 c*=1.-.41*pow(sat(length(a)*.793),3.);
 vec3 axial=vec3(.008,.145,.174)+vec3(.0,.163,.187)*spot(a.y+.51,.89)*spot(a.x,.95);
 return mix(axial,c,smoothstep(.11,.71,length(eye.xy)));
}
// Coated optical surfaces. Field stops and reflected cards move at different
// rates as the eye crosses the entrance pupil. The physical meniscus carries
// the highlight. Screen space is never used for the lens pattern.
vec3 coating(vec2 st,vec3 eye,vec3 localN,float style){
 float oblique=clamp(eye.z,.1,1.);
 vec2 q=st+eye.xy*.088;
 float r=length(st),d=length(q),theta=atan(q.y,q.x);
 vec3 blue=vec3(.018,.35,.52),jade=vec3(.005,.63,.57);
 vec3 c=vec3(.027,.054,.075);
 vec3 dye=mix(jade,blue,.38+.36*cos(theta*2.+.6));
 c+=dye*spot(d-.51,.272)*(.43+.26*sin(theta*2.-.5));
 c-=vec3(.015,.036,.034)*spot(d-.29,.094);
 vec2 pupil=st+eye.xy*.131;
 float e=length(pupil);
 c*=.48+.52*smoothstep(.12,.37,e);
 c+=vec3(.038,.246,.218)*spot(e-.21,.057)*sat(-pupil.x*5.);
 c+=vec3(.004,.28,.33)*pool(st,vec2(-.4,.48)+.17*eye.xy,vec2(.56,.35));
 c+=vec3(.04,.22,.28)*pool(st,vec2(.06,-.6)+.27*eye.xy,vec2(.54,.28));
 c+=vec3(.34,.14,.36)*pool(st,vec2(.49,-.38)+.26*vec2(1.+eye.x,eye.y),vec2(.23,.35));
 c+=vec3(.13,.04,.22)*spot(r-.807,.129)*(.5+.5*cos(theta*2.+1.3));
 float ring=.0;
 for(int i=0;i<6;i++){
   float f=float(i),rad=.38+.103*f;
   float edge=length(st+eye.xy*(.114-.018*f));
   float aa=max(.0027,fwidth(edge)*.62);
   ring+=.0036/aa*spot(edge-rad,aa)*(.69+.31*cos(theta+f));
 }
 c+=vec3(.084,.108,.134)*ring;
 vec3 ray=reflect(-eye,normalize(localN));
 vec2 card=st-vec2(-.394,.457)-vec2(.41*(eye.x+.8),.45*(eye.y-.32));
 float h=(card.x-.33*card.y),v=card.y+.33*card.x;
 c+=vec3(.78,.78,.89)*exp(-sq(h/.128)-sq(v/.29))*.855;
 c+=vec3(.55,.65,.64)*exp(-sq((h+.182)/.04)-sq((v-.05)/.251))*.29;
 c+=vec3(.42,.73,.85)*pool(st,vec2(.34,.63)+eye.xy*.25,vec2(.28,.09))*.23;
 c+=vec3(.17,.26,.37)*pool(ray.xy,vec2(.16,.34),vec2(.25,.13));
 c+=vec3(.33,.85,.83)*pool(pupil,vec2(.133,-.024),vec2(.031,.054))*.26;
 c+=(vec3(.047,.068,.073)+vec3(.067,.032,.14)*(1.-oblique))*spot(r-.86,.066);
 c*=1.-smoothstep(.79,.998,r)*.83;
 c*=vec3(.898,.824,.86);
 c+=.09*pool(st,vec2(-.37,.44),vec2(.22,.32));
 c+=vec3(.112,.31,.194)*pool(st,vec2(.03,-.545)+.08*eye.xy,vec2(.25,.17));
 c+=vec3(.12,.036,.088)*pool(st,vec2(.545,-.286)+.15*eye.xy,vec2(.19,.25));
 c+=vec3(.032,.094,.073)*spot(length(st+eye.xy*.182)-.483,.079);
 c+=vec3(.36,.42,.37)*pool(st,vec2(-.256,.31)+.14*eye.xy,vec2(.022,.049));
 c+=vec3(.17,.29,.23)*spot((card.x-.32*card.y)-.09,.112)*spot(card.y-.25,.175);
 c+=vec3(.054,.057,.079)*sat(r);
 if(style<20.)c=mix(c,c.brg,.22)*.77;
 if(style>20.){float cardEdge=pow(abs(h+.022)/.154,4.)+pow(abs(v-.083)/.36,4.);c+=vec3(.13,.18,.18)*exp(-cardEdge)*smoothstep(.05,.68,oblique);c+=vec3(.1,.17,.09)*spot(r-.695,.064)*spot(theta+1.79,.447);c*=1.-.18*spot(e,.34);}
 return c;
}
vec3 bump(vec3 N,vec2 grad,vec2 uv){
 vec3 dx=dFdx(world),dy=dFdy(world);
 vec2 du=dFdx(uv),dv=dFdy(uv);
 vec3 u=cross(dy,N),w=cross(N,dx);
 vec3 a=u*du.x+w*dv.x,b=u*du.y+w*dv.y;
 float m=inversesqrt(max(max(dot(a,a),dot(b,b)),1.e-11));
 return normalize(N+m*(a*grad.x+b*grad.y));
}
#ifdef ASSEMBLY
flat varying vec4 articleState;
#endif
void main(){
 if(uFade<.999&&hash(floor(gl_FragCoord.xy))>uFade)discard;
 float k=flags.x,met=flags.y,rough=base.a;
 bool letter=flags.z>1.5;
 if(letter&&texture2D(uInk,coord).a<.43)discard;
#ifdef EOS_DEPTH_ONLY
 // Keep the ink and per-part fades identical in both passes.
 gl_FragColor=vec4(0.);
#else
 vec3 N=normalize(nOut),V=normalize(cameraPosition-world),E=normalize(localEye);
 if(dot(N,V)<0.)N=-N;
 vec3 N0=N;
 bool pancake=uPart.x>7.6&&uPart.x<7.9;
 bool grip=(k==0.||k==2.||k==28.||k==41.);
 bool metal=(k==4.||k==6.||k==12.||k==23.||k==24.);
 bool cut=(k==51.||k==52.||k==50.);
 bool milled=k==18.||k==21.;
 bool relief=(k==142.||k==113.||k==115.||k==64.||k==109.||k==77.);
 vec2 st=coord;
 if(flags.z==0.) st=loc.xy*.131;
 float grain=0.;
 if(!letter&&(grip||relief||metal||cut||milled||k==29.||k==108.||k==112.)) {
  vec2 xy=grip?st*1.68:st*(relief?1.24:1.);
  if(k==142.)xy=vec2(atan(loc.y,loc.x)*2.546479,loc.z*.07);
  else if(pancake)xy=vec2(atan(loc.y,loc.x)*1.432394,loc.z*.052);
  vec2 gradient=(grip?texture2D(uLeather,xy):texture2D(uSatin,xy)).xy*2.-1.;
  grain=dot(gradient,vec2(.43,.71))*(pancake?.29:grip?.76:1.);
  N=bump(N,gradient*(k==142.?.086:grip?1.06:pancake?.12:relief?.38:.089),xy);
 }
 float face=sat(dot(V,N));
 vec3 R=reflect(-V,N);
 float high=sat(.51+.49*N.y);
 float F=fresnel(face);
 float ambience=mix(.51,1.,smoothstep(.025,.77,ambient));
 float key=sat(dot(N,normalize(vec3(-.66,.78,.45))));
 float fill=sat(dot(N,normalize(vec3(.76,.21,.41))));
 float lf=.475+.373*high+.18*key+.122*fill;
 // Long diffusers, their black flags and the bright return at the back wall.
 // These bands continue around curved metal and the lips of each thread.
 float top=spot(R.y-.865,.045+.55*rough);
 float keybox=spot(R.x+.32,.095+.59*rough)*smoothstep(.02,.54,R.y);
 float rim=spot(R.y-.116,.037+.27*rough)*(.22+.78*sat(R.x*.88+.39));
 float floorCard=spot(R.y+.665,.115+.62*rough);
 float strip=spot(R.x-.80,.039+.31*rough)*(.38+.62*sat(R.y+.46));
 float dark=spot(R.y+.28,.061+.44*rough);
 float wrap=top*.69+keybox*.81+.43*rim+.24*floorCard+.48*strip+.17*high;
 vec3 rgb=base.rgb*lf;
 float coat=(.21+.16*met)*(1.-.88*rough);
 rgb+=vec3(.971,.973,1.)*(wrap*coat+F*(.13+.13*met));
 rgb*=1.-dark*.14;
 rgb+=vec3(.19,.21,.245)*grain;
 if(met>.57&&!milled){
   float gradient=.79+.13*N.y+.12*R.x+.09*R.z+.16*high;
   float field=(gradient-.269*dark+.29*top+.412*rim+.14*floorCard+.23*keybox+.32*strip);
   rgb=mix(rgb,base.rgb*field*vec3(1.004,1.,1.009),.85);
   rgb+=vec3(.4)*grain;
 }
 if(metal||cut||milled){
   float line=metal?loc.y*59.+loc.x*.32+loc.z*.19:length(loc.xy)*88.;
   float brush=.74+.26*sin(line*.26);
   rgb+=vec3(.022)*sin(line)*brush/(1.+fwidth(line)*.5);
 }
 if(metal){
   vec2 xz=loc.xz;
   float wheel=min(length(xz-vec2(-46.39,-21.05))-9.7,length(xz-vec2(-24.85,-16.94))-8.1);
   wheel=min(wheel,length(xz-vec2(-39.8,-.82))-8.3);
   float finder=max(max(abs(loc.x+.7)-9.3,abs(loc.z+15.7)-8.4),0.);
   float cover=(.43*exp(-.53*max(wheel,0.))+.30*uContext.x*exp(-.27*finder))*smoothstep(27.,34.,loc.y);
   float broad=.88+.156*N0.y+.076*sin(loc.x*.151+E.x)+.138*R.x+.111*R.z;
   float grey=base.r*(.392*broad+.608*(.86-.177*dark+.27*top+.31*rim+.12*floorCard+.19*keybox+.22*strip))+.02*grain;
   if(N.y>.3)grey=.52*grey+.48*(.765+.102*sin(.083*loc.z-.031*loc.x+E.z*1.5)+.136*keybox+.081*strip);
   rgb=mix(rgb,vec3(.997,.996,1.019)*grey,.73);
   rgb+=vec3(.08)*spot(R.y-.754,.081)+.04*spot(R.y+.34,.09);
   rgb*=1.-cover;
   float brushed=sin(loc.y*61.54+sin(loc.z*4.))*sin(dot(loc,vec3(.39,11.,.32)));
   float gloss=smoothstep(.34,.95,abs(N.z)+abs(N.x));
   if(k==4.||k==6.)rgb+=gloss*(.012*brushed-.116*spot(R.y+.322,.19)+.136*spot(R.y-.174,.113)+.073*spot(R.y+.77,.145));
   if(loc.y>27.&&N0.z>.82)rgb*=.92+.14*sin(.071*loc.x+V.x);
 }
 if(cut||milled||k==48.){
   vec2 dir=cut?loc.xy:k==48.?loc.xy-vec2(36.98,-.16):k==21.?loc.xz-vec2(-39.7,-.15):loc.xz-(loc.x<-34.5?vec2(-46.39,-21.05):vec2(-24.85,-16.94));
   float a=atan(dir.y,dir.x)+atan(E.x,E.z)*.38;
   float lathe=.57+.28*pow(abs(sin(a*2.63+.48)),3.)+.22*cos(4.*a+.6)+.09*cos(8.*a);
   float dirflashes=spot(cos(a*3.0-.98),.24);
   if(cut) {
    rgb=mix(rgb,base.rgb*(.58+.49*lathe+.26*dirflashes+.11*R.y),.77*abs(N.z));
    rgb+=.024*pow(face,2.);
    float turnLight=atan(dir.y,dir.x)-E.x*.695+.24*E.y;
    rgb+=.141*sin(3.*turnLight+.62)+.175*spot(cos(turnLight*2.-.31),.22);
    rgb-=.123*spot(sin(turnLight*2.+1.2),.206);
   }else if(k==48.)rgb*=.6+.61*lathe;
   else rgb=base.rgb*(.47+.7*lathe+.21*dirflashes)+vec3(.23*grain);
 }
 if(grip){
   float lips=1.-.23*exp(-abs(loc.y-27.)*1.2)-.3*exp(-abs(loc.y+28.2));
   float barrel=exp(-.09*abs(length(loc.xy)-30.4)-.12*abs(loc.z-uContext.y+4.));
   float edge=smoothstep(26.,44.,abs(loc.x+4.));
   float reflection=.33*spot(N0.x+.616,.263)+.47*spot(R.y-.53,.31)+.13*edge;
   rgb*=lips*(.94-.35*barrel)+.42*reflection;
   rgb+=vec3(.23,.227,.26)*grain;
   rgb+=vec3(.006,.007,.009)*high;
 }
 if(uPart.z>.5){
   rgb*=1.-.25*exp(-.6*abs(loc.z+32.65))-.16*exp(-.75*abs(loc.z+7.4));
 }
 if(k==1.||k==3.||k==107.)rgb*=.71;
 if(k==111.)rgb=vec3(.78+.17*high,.016,.068)+vec3(.176,.147,.159)*wrap;
 if(k==37.)rgb=vec3(.034,.035,.046)+vec3(.013,.014,.021)*(high+wrap);
 if(k==38.)rgb=vec3(.058,.063,.076)+vec3(.038,.032,.045)*high+vec3(.06,.07,.092)*wrap;
 if(k==117.)rgb=vec3(.04,.046,.057)+vec3(.095,.133,.124)*wrap;
 if(k==115.)rgb*=.88;
 if(k==64.)rgb+=vec3(.067,.064,.074)*spot(R.y-.646,.201);
 if(k==113.||k==109.||k==112.||k==115.||k==64.){
   float keyline=spot(R.y-.834,.16)*sat(1.1-R.x)*.078;
   float rail=spot(R.y-.554,.25)*smoothstep(.13,.62,R.x);
   rgb+=vec3(.994,.99,1.05)*(keyline+.071*rail+.035*spot(R.y+.67,.25));
 }
 if(uPart.z>.5){
   if(k==61.||k==62.){
     float rr=length(loc.xy-vec2(-.205,54.059));
     float border=smoothstep(10.88,11.94,rr);
     rgb=mix(vec3(.10,.102,.117)*(.776+.019*(loc.y-43.)-.171*E.x)+.024*spot(loc.y-57.,4.4),rgb,.15+.85*border);
   }
   if(k==63.)rgb=vec3(.28,.282,.31)*(.48+1.84*top+.64*strip+.81*rim+.21*floorCard);
   if(k==64.)rgb+=.098*spot(R.y-.837,.102)+.041*spot(R.y+.5,.143);
   if(k==65.||k==66.)rgb=mix(vec3(.138,.135,.155),rgb,.45);
   if(k==68.)rgb*=.86;
 }
 if(k==64.)rgb+=.1*spot(R.y-.81,.097);
 if(k==113.||k==109.||k==108.||k==112.||k==115.){
   float rail=spot(R.y-.775,.119)*.074+.061*spot(R.y+.59,.27);
   float arch=.93+.12*N.x+.09*spot(R.y+.12,.41)-.18*spot(R.y-.327,.102);
   rgb=rgb*arch+vec3(1.,1.,1.038)*rail;
   rgb+=(k==113.?.35:.18)*grain;
   if(k==115.)rgb+=.034*spot(R.y-.882,.16);
 }
 if(k==135.){
   vec2 v=coord.xy;
   vec3 window=vec3(.033,.092,.107)+.76*coating(v,E,normalize(vec3(v*.66,1.)),16.);
   rgb=mix(window,vec3(.11,.16,.185)+vec3(.24*strip),smoothstep(.86,1.,length(v)));
 }
 if(k==125.){
    vec2 v=(loc.xy+vec2(-1.1,.4))/13.37;
    rgb=vec3(.049,.052,.07)+.68*coating(v,vec3(-E.xy,-E.z),normalize(vec3(v*.58,1.)),11.);
 }
 rgb*=ambience;
 if(metal||milled)rgb=min(rgb,.867+.133*(1.-exp(-max(rgb-.867,vec3(0.))*6.)));
 if(letter||k==9.||k==10.||k==49.||k==55.||k==71.||k==72.||k==105.||k==116.||k==118.||k==119.||k==120.||k==121.)
   rgb=base.rgb*(.931+.067*high);
 // Broad, cool bounce card below the satin sole. Keep the engraved
 // lettering in the same grazing reflection as the surrounding alloy.
 if(loc.y< -31.48&&(k==6.||k==12.||k==141.)){
   float diffuse=.725+.075*sin(.051*loc.x+E.z*.9)+.064*spot(loc.x+23.+E.x*28.,18.)+.051*rim;
   float reflection=diffuse+.05*top+.054*keybox+.028*floorCard+.052*grain;
   if(letter&&k==141.){
     vec2 relief=vec2(2.1,3.3)/2048.;
     float edge=texture2D(uInk,coord-relief).a-texture2D(uInk,coord+relief).a;
     float stamp=loc.x < -32.?.36:.16;
     rgb=vec3(.996,1.,1.012)*(reflection-stamp+.32*edge);
   }
   else if(!letter)rgb=mix(rgb,vec3(.995,1.,1.015)*reflection,.83*smoothstep(.72,.98,abs(E.y)));
 }
 if(k==143.){
   float light=sat(dot(N,normalize(vec3(-.6,-.8,.58))));
   float sheen=.58+.29*light+.07*spot(R.x+.1,.31)+.1*keybox+.17*F;
   rgb=vec3(.998,1.,1.011)*sheen;
 }
 if(pancake&&letter)rgb*=.71;
 if(k==53.)rgb=vec3(.96,.718,.351)*(.33+.48*high+.26*R.y+.16*key+.7*strip)+.44*(keybox+wrap);
 if(k==127.||k==45.)rgb=vec3(.041,.043,.067)+(.064+.27*strip+.153*top+.066*rim)*(.24+.76*high)+.066*F;
 if(k==45.){
   vec2 v=(loc.xy-vec2(40.22,17.78))/1.72;
   rgb+=vec3(.067,.118,.202)*spot(length(v)-.65,.16)+vec3(.386,.478,.626)*pool(v,vec2(-.24,.28)+E.xy*.16,vec2(.123,.136));
 }
 if(k==127.)rgb+=vec3(.109,.119,.146)*pool(loc.xy,vec2(-53.5,19.6)+E.xy*.21,vec2(.95,1.28));
 if(k==8.)rgb=vec3(.048,.046,.056)*(.64+.53*high);
 if(k==54.)rgb=loc.z< -12.?vec3(.019,.023,.027):plate(E,loc);
 if(uPart.y>0.)rgb=coating(loc.xy/uPart.x,E,normalize(vec3(loc.xy/max(1.,uPart.x)*.41,1.)),uPart.x);
 if(uPart.y>0.&&pancake)rgb=.42*rgb+vec3(.019,.017,.016);
 if(k==70.)rgb=coating((loc.xy-vec2(-.21,54.06))/5.64,vec3(-E.xy,-E.z),N,10.)*.52;
 // Map the live panel in screen-local millimetres, below the glossy cover.
 if(k==38.&&uBacklight>0.&&E.z<0.){
   vec2 panel=vec2(39.18-loc.x,loc.y+22.94)/vec2(63.41,42.26);
   vec3 display=texture2D(uDisplay,panel).rgb;
   float reflection=.29*spot(R.y-.5,.3)+.21*spot(R.x-.71,.19);
   rgb=mix(rgb,display*.94+rgb*(.31+reflection),uBacklight*smoothstep(.04,.52,-E.z));
 }
 float grainFine=hash(gl_FragCoord.xy)-.5;
 rgb+=grainFine*(grip?.036:relief?.031:metal&&loc.y< -31.48?.047:.013);
#ifdef ASSEMBLY
 rgb=mix(rgb,vec3(.958,.961,.97),articleState.x);
 rgb+=articleState.y*(vec3(.165,.081,.032)+.39*vec3(.95,.47,.27)*F);
#endif
 gl_FragColor=vec4(min(vec3(1.),max(rgb,vec3(.0))),1.);
#endif
}
