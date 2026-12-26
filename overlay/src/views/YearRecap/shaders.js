/**
 * What the year recap draws on the graphics card, as WebGL 1 shaders.
 *
 * SCENE_FRAGMENT fills the screen: the portal, the inside of it behind each chapter, the ring of days, and the tear by
 * which one chapter opens into the next. `matter` is the one material they are all made of. LIGHTS_* draw points:
 * sparks falling into the portal, and a light for each person met.
 */

export const SCENE_VERTEX = `attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;

export const SCENE_FRAGMENT = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 R,C,Pc,Rc,Mo;uniform float Nd,T,W,Z,Px,Pr,Rr,Gr,Hv,La,Lb,mdA,mdB,Dim,Core;uniform vec3 aA,aB;uniform sampler2D mA,mB,gA,gB,Dy;
float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fb(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n3(p);p=p*2.03+vec3(7.1,3.7,1.3);a*=.5;}return s;}
/* The one material: slow molten light, folded twice through itself */
vec3 matter(vec3 p,float t){float q=fb(p+vec3(0,0,t*.12)),r=fb(p*1.3+vec3(3.*q,2.5*q,t*.1)),f=fb(p+vec3(2.8*r,3.2*q,-t*.08));
 vec3 c=mix(vec3(.008,.05,.06),vec3(.01,.33,.26),smoothstep(.25,.62,f));c=mix(c,vec3(.13,.82,.36),smoothstep(.45,.75,r));c=mix(c,vec3(.17,.78,.86),smoothstep(.5,.78,q)*.8);
 float v=1.-abs(2.*fract(f*3.+r*1.5)-1.);c+=vec3(.5,1.,.6)*pow(v,9.)*.8;c+=vec3(.86,1.,.9)*pow(v,34.)*.8;return c;}
vec3 gate(vec2 p){float r=length(p),a=atan(p.y,p.x);vec2 u=p/max(r,1e-4);float R0=.6;
 float wob=(fb(vec3(u*1.7,T*.35))-.47)*.13;float d=r-R0-wob;vec3 c=vec3(.016,.063,.055);
 if(d>0.){float s=a+.75/max(r,.2)-T*.16;vec2 w=vec2(cos(s),sin(s));float f=fb(vec3(w*3.2,r*2.6-T*.5)),g=fb(vec3(w*9.,r*4.-T*.8));
  c+=vec3(.05,.8,.38)*exp(-d*4.6)*.55;c+=vec3(.12,1.,.46)*pow(f,3.)*exp(-d*3.1)*2.4;c+=vec3(.4,1.,.85)*pow(g,5.)*exp(-d*5.)*5.;c+=vec3(.02,.35,.38)*exp(-d*1.5)*.33;}
 else{float z=.42/max(r,.012);float s=a+z*.5+T*.1;vec3 m=matter(vec3(vec2(cos(s),sin(s))*1.5,z*.75+T*.55),T);
  float sh=smoothstep(0.,-.34,d);c=m*mix(1.25,.72,sh);c+=vec3(.35,1.,.55)*exp(-r*7.)*1.1;
  c=mix(c,vec3(.02,.051,.063),smoothstep(.055,.04,r+(fb(vec3(u*2.,T))-.5)*.02)*Core);}
 for(int i=0;i<4;i++){float k=float(i);float e=abs(r-R0-wob*(1.-.18*k)-(fb(vec3(u*(2.2+k),T*(.5+k*.12)+k*9.))-.47)*(.05+.035*k));c+=mix(vec3(.85,1.,.9),vec3(.12,.9,.62),k/3.)*(.0055/(e+.0028))*(.55-.1*k);}
 return c;}
vec3 portal(vec2 px){vec2 p=(px-Pc)/Pr/Z;p+=Mo*.012*(1.-min(1.,length(p)));float H=-.84;vec3 c;
 if(p.y<H){float k=H-p.y;float w=(n3(vec3(p.x*5.,k*26.+T*.5,T*.9))-.5)+(n3(vec3(p.x*13.,k*60.-T,T*1.3))-.5)*.5;vec2 q=vec2(p.x+w*(.02+k*.15),2.*H-p.y+w*.05);c=gate(q)*(.62*exp(-k*1.5));c+=vec3(.2,1.,.6)*exp(-k*30.)*.05;}
 else c=gate(p);return c*Dim;}
vec3 ring(vec2 px,vec3 bg){vec2 p=(px-Rc)/Rr;float r=length(p),a=fract(atan(p.x,p.y)/6.28318+1.);float f=a*Nd,i=floor(f);float h=texture2D(Dy,vec2((i+.5)/Nd,.5)).r;float g=smoothstep(0.,.12,Gr*1.12-i/Nd);
 float r0=.46,r1=r0+.012+h*.5*g;float aa=1.4/Rr;float w=(abs(fract(f)-.5)-.33)*6.28318*r/Nd;float b=smoothstep(aa,0.,w)*smoothstep(r0-aa,r0,r)*smoothstep(r1+aa,r1,r)*step(.001,g);
 vec3 hot=mix(vec3(.05,.38,.4),vec3(.1,.8,.4),smoothstep(0.,.4,h));hot=mix(hot,vec3(.75,1.,.35),smoothstep(.35,.8,h));hot=mix(hot,vec3(.95,1.,.9),smoothstep(.55,1.,(r-r0)/.5));if(abs(i-Hv)<.5)hot=vec3(1.);
 vec3 c=mix(bg,hot,b);c+=vec3(.1,.9,.5)*exp(-abs(r-r0)*16.)*.17*g;
 if(r<r0){float e=smoothstep(r0,r0-.07,r);c+=matter(vec3(p*3.2,1.),T)*(1.-e)*.9*Gr;}return c;}
vec3 tint(vec3 m,vec3 a){float l=dot(m,vec3(.25,.6,.15));return a*l*1.55+vec3(1.)*pow(l,2.6)*.75;}
/* Still inside the portal: its walls rush past in the chapter's colour, dark in the middle where the words are */
vec3 inside(vec2 px,vec3 a){vec2 p=(px-R*vec2(.5,.52))/min(R.x,R.y);p+=Mo*.02;float r=length(p*vec2(.8,1.)),an=atan(p.y,p.x),z=.34/max(r,.03),s=an+z*.35+T*.05;vec2 w=vec2(cos(s),sin(s));
 vec3 c=tint(matter(vec3(w*1.7,z*.9+T*.5),T),a);float e=smoothstep(.22,1.05,r);c*=.07+.95*e*e;c+=a*.05;
 return c+mix(a,vec3(1.),.6)*pow(n3(vec3(w*14.,z*1.2+T*1.6)),7.)*e*1.3;}
/* The light the cut-out words give off */
float glow(sampler2D m,vec2 uv){vec2 e=vec2(R.y/R.x,1.)/36.;float s=texture2D(m,uv).r*2.;for(int i=0;i<16;i++){float k=float(i),an=k*2.399;s+=texture2D(m,uv+vec2(cos(an),sin(an))*e*(.35+k*.24)).r*(1.25-k*.055);}return s/12.;}
vec3 scene(float md,vec3 a,float m,float ms,float gw,vec2 px){if(md>.5&&md<1.5)return portal(px);vec3 c=inside(px,a);if(md>1.5)c=ring(px,c);c+=a*gw*.4;
 if(m>.003){float l=dot(matter(vec3(px/min(R.x,R.y)*3.1,T*.05),T*1.6),vec3(.3,.5,.2));vec3 k=mix(a*.95,mix(a,vec3(1.),.85),smoothstep(.05,.75,l))+vec3(1.)*pow(max(l,0.),3.)*.5;c=mix(c,k*mix(.8,1.,ms),m);}return c;}
void main(){vec2 px=gl_FragCoord.xy/Px;vec2 uv=px/R;vec2 o=vec2(-7.,9.)/R;vec3 c;float d=1e5;
 if(W>0.){vec2 q=px-C;vec2 u=q/max(length(q),1.);d=length(q)-W*(1.+(fb(vec3(u*2.4,T*.7))-.47)*.42);}
 if(d<0.){float m=texture2D(mB,uv).r;float s=(texture2D(mB,uv+o).r+texture2D(mB,uv+o*.5).r+texture2D(mB,uv+o*1.6).r)/3.;m*=smoothstep(0.,.25,Lb*1.25-fb(vec3(uv*vec2(5.,3.),2.)));c=scene(mdB,aB,m,s,glow(gB,uv)*Lb,px);}
 else{float m=texture2D(mA,uv).r;float s=(texture2D(mA,uv+o).r+texture2D(mA,uv+o*.5).r+texture2D(mA,uv+o*1.6).r)/3.;m*=smoothstep(0.,.25,La*1.25-fb(vec3(uv*vec2(5.,3.),2.)));c=scene(mdA,aA,m,s,glow(gA,uv)*La,px);}
 if(W>0.){float w=min(R.x,R.y)*.075,e=d/w;float band=smoothstep(1.,.55,abs(e));vec3 k=matter(vec3(px/min(R.x,R.y)*4.,T*.4),T*3.);c=mix(c,k*1.15,band);c+=vec3(.6,1.,.75)*(.05/(abs(abs(e)-.8)+.05))*.8*smoothstep(1.9,.8,abs(e));}
 c+=(h3(vec3(gl_FragCoord.xy,fract(T)*60.))-.5)*.022;gl_FragColor=vec4(c,1.);}`;

export const LIGHTS_VERTEX = `precision highp float;attribute vec4 a;attribute vec2 b;uniform vec2 R,O,Pc;uniform vec4 Tb;uniform vec3 K;uniform float T,Px,Os,Pr,Z,Ds;varying vec4 v;varying vec2 q;
void main(){float nm=step(1.5,a.w);float w=nm>.5?a.w-2.:a.w;
 float l=fract(a.x*7.3+T*(.05+.09*a.y));float r=mix(1.75,.12,pow(l,.8));float s=a.x*6.28318+2.4/(r+.25)+T*.12;vec2 p0=Pc+vec2(cos(s),sin(s))*r*Pr*Z;
 float g=nm>.5?a.y:pow(a.y,.62)*1.25+.3;float t=a.x*6.28318+T*.16/(nm>.5?1.5:g+.12);vec2 e=vec2(cos(t),sin(t))*g;float dz=nm>.5?0.:(a.z-.5)*.32*(1.-.5*g);vec2 p2=O+vec2(e.x*.96+e.y*.12,e.y*.5+dz-e.x*.12)*Os;
 vec2 p1=b+vec2(sin(T*1.3+a.x*40.),cos(T*1.1+a.z*40.))*1.3;
 float m=clamp(K.y*1.5-a.z*.5,0.,1.);m=m*m*(3.-2.*m);vec2 p=mix(p2,p1,m);p+=vec2(sin(a.x*90.),cos(a.z*70.))*sin(m*3.14159)*Os*.16;p=mix(p,p0,K.x);
 q=p;float tw=nm>.5?1.:.72+.28*sin(T*2.+a.x*200.);vec2 bd=max(max(Tb.xy-p,p-Tb.zw),0.);tw*=mix(mix(.62,1.,nm)*smoothstep(4.,46.,length(bd)),1.,max(m,K.x));float sz=mix(mix(2.6+3.2*w*(1.-e.y*.35),Ds,m),2.+2.8*w,K.x);if(nm>.5)sz=mix(26.,sz,max(m,K.x));
 gl_PointSize=sz*Px*(nm>.5?1.:1.6);gl_Position=vec4(p/R*2.-1.,0.,1.);vec3 c=a.z<.34?vec3(1.):a.z<.67?mix(vec3(1.,.85,.2),vec3(.5,1.,.6),K.x):mix(vec3(.35,.85,.95),vec3(.2,.9,.75),K.x);v=vec4(mix(c,vec3(1.),m*.35),tw*mix(1.,sin(l*3.14159)*.9,K.x)*(nm>.5?1.6:1.));}`;

export const LIGHTS_FRAGMENT = `precision highp float;varying vec4 v;varying vec2 q;uniform vec2 C;uniform float W,Al,In;
void main(){if(W>0.){float d=length(q-C)-W;if(In>.5?d>0.:d<0.)discard;}float r=length(gl_PointCoord-.5)*2.;float g=smoothstep(1.,.0,r);g=g*g*.55+smoothstep(.55,.35,r);float o=min(1.,g*v.a*Al);gl_FragColor=vec4(v.rgb*o,o);}`;
