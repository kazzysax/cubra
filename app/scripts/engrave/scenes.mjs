/*
 * Cubra's engravings: original 3D scenes (signed distance fields) drawn as line engravings by render.mjs.
 * Each scene: map(p) -> vec2(distance, material), hatch(p,n,m) -> line coordinate, camera (eye, target, zoom), light.
 */
const S = {};
const add = (name, o) => (S[name] = { eye: [0, 1.2, 6], at: [0, 0, 0], zoom: 2, light: [-0.5, 0.8, 0.6], w: 1200, h: 1200, gain: 1, hatch: 'return p.y*34.;', ...o });

// ---------- landing ----------
add('globe', {
  // A snow globe: one sealed block inside, pixel snow, a stepped base. The glass edge is the brand's ring, laid over it
  // as a vector on the page (.s-stage-ring), so the sphere sits exactly at the centre of the picture.
  solid: true,
  w: 2000, h: 1300, eye: [0, 0.9, 9.5], at: [0, 0, 0], zoom: 3.75, light: [-0.6, 0.66, 0.46],
  map: `
    float d=1e3; vec2 o; float L=length(p);
    { vec2 c=clamp(floor(p.xz/.8+.5),vec2(-9.,-4.),vec2(9.,3.));
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=clamp(c+vec2(i,j),vec2(-9.,-4.),vec2(9.,3.));
        float r=fract(sin(dot(g,vec2(12.98,78.2)))*43758.5); float ax=abs(g.x);
        float h=.10+.07*floor(r*3.)+.17*floor(max(0.,ax-1.5)*.9)*step(-3.5,g.y)*(.4+r*.75)*(g.y>1.?.45:1.);
        if(length(g*.8)<1.75)h=.08;
        d=min(d,rbox(vec3(p.x-g.x*.8,p.y+2.32-h,p.z-g.y*.8),vec3(.38,h,.38),.015));} }
    o=vec2(d*.72,1.);
    float b=cyl(p-vec3(0.,-2.02,0.),1.30,.15); b=min(b,cyl(p-vec3(0.,-1.70,0.),1.16,.17)); b=min(b,cyl(p-vec3(0.,-1.42,0.),1.02,.11));
    b=min(b,length(vec2(length(p.xz)-1.02,p.y+1.31))-.045); b=min(b,length(vec2(length(p.xz)-1.17,p.y+1.86))-.035);
    if(b<o.x)o=vec2(b,4.);
    float ball=L-1.42; if(ball>=.4)o.x=min(o.x,ball-.3); // stop at the glass, then look inside
    else{
      vec2 c=clamp(floor(p.xz/.26+.5),vec2(-5.),vec2(5.)); float e=1e3;
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=clamp(c+vec2(i,j),vec2(-5.),vec2(5.)); float r=fract(sin(dot(g,vec2(39.3,11.7)))*24634.6);
        float rr=length(g); float h=.62+.05*floor(r*3.)+.075*floor(max(0.,rr-1.2)*(.5+r)); if(rr<1.5)h=.66;
        e=min(e,rbox(vec3(p.x-g.x*.26,p.y+1.42-h*.5,p.z-g.y*.26),vec3(.122,h*.5,.122),.008));}
      vec3 q=p-vec3(0.,-.10,.02); float m=rbox(q,vec3(.40,.70,.26),.015); m=max(m,-rbox(q-vec3(0.,0.,.26),vec3(.32,.62,.025),.005));
      vec3 k=q-vec3(0.,.14,.25); float kh=min(length(k.xy)-.095,max(abs(k.x)-.034-max(0.,-k.y)*.17,max(k.y,-k.y-.30))); m=max(m,-max(kh,abs(k.z)-.2));
      m=min(m,max(abs(length(k.xy)-.19)-.016,abs(k.z+.005)-.022));
      float in1=max(e*.8,ball); if(in1<o.x)o=vec2(in1,1.); if(max(m,ball)<o.x)o=vec2(max(m,ball)*.9,2.);
      if(Q<.5){vec3 u=p+vec3(.03,.07,0.); vec3 id=floor(u/.31); vec3 f=(fract(u/.31)-.5)*.31; float r=fract(sin(dot(id,vec3(12.9,78.2,37.7)))*43758.5);
      float bd=.155-max(abs(f.x),max(abs(f.y),abs(f.z)))+.03; float sn=bd;
      if(r>.50&&p.y>-.62){vec3 jj=(fract(vec3(r*17.3,r*41.7,r*93.1))-.5)*.16; float z=.012+.030*fract(r*7.7)*fract(r*5.1); sn=min(bd,rbox(f-jj,vec3(z),.002));}
      sn=max(sn*.8,L-1.38); if(sn<o.x&&!(sn>.03&&o.x<.03))o=vec2(sn,3.);}
    }
    if(Q<.5){ vec3 n=p/L; float sh=abs(L-1.5)-.006; float a=acos(clamp(dot(n,normalize(vec3(.30,-.16,.94))),-1.,1.)); float t=atan(n.y,n.x);
      float w=abs(a-1.12)-.030; float g1=max(w,abs(t-2.62)-.30); float g2=max(abs(a-1.12)-.030,abs(t+3.02)-.06); float g3=max(abs(a-.99)-.012,abs(t-2.72)-.26);
      float gl=max(sh,min(g1,min(g2,g3))*1.2); if(p.z>0.&&gl<o.x)o=vec2(gl*.8,5.);}
    return o;`,
  hatch: 'if(m>4.5||(m>2.5&&m<3.5))return .5; if(m>3.5)return abs(n.y)>.7?length(p.xz)*26.:p.y*34.; if(m>1.5)return abs(n.z)>.7?p.y*50.:(abs(n.y)>.7?p.x*40.:p.y*50.+p.z*10.); if(length(p)<1.45)return abs(n.y)>.7?(p.x+p.z)*34.:p.y*46.; return abs(n.y)>.7?(p.x+p.z)*19.:(abs(n.x)>.7?p.y*28.+p.z*7.:p.y*28.);', gain: 1.0,
  tone: 'if(m<2.5&&length(p)<1.45)t=t*1.12+.02; if(m>2.5&&m<3.5||m>4.5)t=.9;',
});
add('lock', {
  eye: [-2.6, 1.7, 6], at: [0, 0.15, 0], zoom: 2.55, light: [-0.3, 0.75, 0.75],
  map: `
    float b=rbox(p-vec3(0.,-.55,0.),vec3(1.12,.92,.42),.16);
    float b2=rbox(p-vec3(0.,-.55,0.),vec3(.94,.74,.50),.08);
    float d=min(b,b2);
    vec3 s=p-vec3(0.,.55,0.);
    float t=s.y>0.?length(vec2(length(s.xy)-.70,s.z))-.17:length(vec2(abs(s.x)-.70,s.z))-.17;
    t=max(t,-(s.y+.6));
    float col=cyl(vec3(abs(p.x)-.70,p.y-.43,p.z),.25,.07);
    vec3 k=p-vec3(0.,-.45,.5);
    float ring=abs(length(k.xy)-.36)-.035; ring=max(ring,abs(k.z)-.06);
    float kh=min(length(k.xy)-.15,max(abs(k.x)-.055-max(0.,-k.y)*.13,max(k.y,-k.y-.42)));
    d=max(d,-max(kh,abs(k.z)-.3));
    vec3 r=vec3(abs(p.x)-.80,abs(p.y+.55)-.60,p.z-.50);
    d=min(d,length(r)-.055); d=min(d,ring);
    vec2 o=vec2(d,1.); if(min(t,col)<o.x)o=vec2(min(t,col),2.); return o;`,
  hatch: 'if(m>1.5&&p.y>.5){vec3 s=p-vec3(0.,.55,0.);return s.y>0.?atan(s.y,s.x)*17.:p.y*24.;} return abs(n.y)>.7?p.x*26.:(abs(n.x)>.75?p.z*30.+p.y*8.:p.y*30.+p.x*4.);', gain: 0.86,
});
add('unlock', {
  eye: [-2.6, 1.7, 6], at: [0, 0.38, 0], zoom: 2.35, light: [-0.3, 0.75, 0.75],
  map: `
    float b=rbox(p-vec3(0.,-.55,0.),vec3(1.12,.92,.42),.16);
    float b2=rbox(p-vec3(0.,-.55,0.),vec3(.94,.74,.50),.08);
    float d=min(b,b2);
    vec3 s=p-vec3(0.,1.02,0.);
    float t=s.y>0.?length(vec2(length(s.xy)-.70,s.z))-.17:length(vec2(abs(s.x)-.70,s.z))-.17;
    t=max(t,s.x>0.?-(s.y+.22):-(s.y+1.05));
    float col=cyl(vec3(abs(p.x)-.70,p.y-.43,p.z),.25,.07);
    vec3 k=p-vec3(0.,-.45,.5);
    float ring=abs(length(k.xy)-.36)-.035; ring=max(ring,abs(k.z)-.06);
    float kh=min(length(k.xy)-.15,max(abs(k.x)-.055-max(0.,-k.y)*.13,max(k.y,-k.y-.42)));
    d=max(d,-max(kh,abs(k.z)-.3));
    vec3 r=vec3(abs(p.x)-.80,abs(p.y+.55)-.60,p.z-.50);
    d=min(d,length(r)-.055); d=min(d,ring);
    vec2 o=vec2(d,1.); if(min(t,col)<o.x)o=vec2(min(t,col),2.); return o;`,
  hatch: 'if(m>1.5&&p.y>.5){vec3 s=p-vec3(0.,1.02,0.);return s.y>0.?atan(s.y,s.x)*17.:p.y*24.;} return abs(n.y)>.7?p.x*26.:(abs(n.x)>.75?p.z*30.+p.y*8.:p.y*30.+p.x*4.);', gain: 0.86,
});
add('urns', {
  w: 1500, h: 1200, eye: [0.6, 2.0, 7], at: [0, 0.05, 0], zoom: 2.3, light: [-0.7, 0.6, 0.55],
  map: `
    vec3 q=p; float id=step(0.,p.x); q.x=abs(p.x)-1.22; q.z-=(id-.5)*.35;
    float r=length(q.xz), a=atan(q.x,q.z), y=q.y;
    float prof=.72*sqrt(max(0.,1.-pow((y-.22)/1.0,2.)))*smoothstep(-1.05,.3,y)+.16+.10*smoothstep(-.85,-1.15,y);
    prof+=.20*smoothstep(-1.18,-1.30,y);
    prof=mix(prof,.60,smoothstep(.72,.86,y));
    float fl=.030*pow(abs(sin(a*12.)),.7)*smoothstep(-.75,-.45,y)*smoothstep(.40,.15,y);
    float d=max(r-prof+fl,max(y-.98,-y-1.42))*.55;
    float band=max(abs(r-.70)-.05,abs(y-.52)-.05); d=min(d,band);
    float lip=max(r-.70,abs(y-.96)-.055)-.02; d=min(d,lip);
    float lid=max(ell(q-vec3(0.,1.0,0.),vec3(.62,.36,.62)),-(y-1.0)); d=min(d,lid);
    d=min(d,length(q-vec3(0.,1.46,0.))-.12);
    float base=rbox(q-vec3(0.,-1.50,0.),vec3(.56,.09,.56),.02); d=min(d,base);
    vec3 h=vec3(abs(q.x)-.76,y-.42,q.z); float hd=length(vec2(length(h.xy*vec2(1.25,1.))-.27,h.z))-.05; d=min(d,hd);
    vec3 s=q-vec3(0.,.24,.76); float seal=max(abs(length(s.xy)-.27)-.03,abs(s.z)-.09); vec2 u=abs(s.xy); seal=min(seal,max(pow(pow(u.x,.5)+pow(u.y,.5),2.)-.25,abs(s.z)-.09)*.35); d=min(d,seal);
    return vec2(d,1.);`,
  hatch: 'if(abs(n.y)>.88)return length(vec2(abs(p.x)-1.22,p.z))*30.; return p.y*31.;',
});
add('key', {
  w: 1700, h: 1000, eye: [1.2, 1.6, 6], at: [0.1, 0, 0], zoom: 2.15, light: [-0.4, 0.8, 0.6],
  map: `
    vec3 q=p; q.xy*=rot(.30); q.yz*=rot(.25);
    float sh=cyl(q.yxz-vec3(0.,.55,0.),.125,1.75);
    float d=sh;
    for(int i=0;i<3;i++){float x=-.95+float(i)*.17; d=min(d,cyl(q.yxz-vec3(0.,x,0.),.22-.03*float(i),.045)-.015);}
    d=min(d,cyl(q.yxz-vec3(0.,1.45,0.),.18,.05)-.01);
    vec3 b=q-vec3(-1.85,0.,0.);
    float bow=length(vec2(length(b.xy)-.74,b.z))-.135;
    float in2=length(vec2(length(b.xy-vec2(.13,.10))-.50,b.z))-.05;
    d=min(d,min(bow,in2));
    float a=atan(b.y,b.x); float rr=length(b.xy);
    float kn=length(vec3(rr-.90,(fract(a*8./6.28318+.5)-.5)*.70,b.z))-.075; d=min(d,kn);
    vec3 t=q-vec3(1.80,-.42,0.);
    float bit=rbox(t,vec3(.36,.36,.075),.01);
    bit=max(bit,-rbox(t-vec3(.0,-.22,0.),vec3(.055,.20,.3),0.));
    bit=max(bit,-rbox(t-vec3(-.24,.02,0.),vec3(.05,.10,.3),0.));
    bit=max(bit,-rbox(t-vec3(.30,-.05,0.),vec3(.10,.05,.3),0.));
    d=min(d,bit);
    return vec2(d*.9,1.);`,
  hatch: 'vec3 q=p; q.xy*=rot(.30); q.yz*=rot(.25); vec3 b=q-vec3(-1.85,0.,0.); if(length(b.xy)<1.02)return atan(b.y,b.x)*24.; if(q.x>1.4&&q.y<-.14)return q.y*30.+q.x*12.; return q.x*26.;',
});
add('envelope', {
  eye: [-1.5, 2.6, 6], at: [0, 0, 0], zoom: 2.3, light: [-0.55, 0.8, 0.55],
  map: `
    vec3 q=p; q.xy*=rot(-.13);
    float d=rbox(q,vec3(1.62,1.05,.07),.05);
    float yy=1.05-abs(q.x)*.80;
    float flap=max(max(-(q.y-(-.12+abs(q.x)*.74)),q.y-1.05),abs(q.x)-1.6)*.75; flap=max(flap,abs(q.z-.13)-.045);
    float fold=max(max(q.y-(-.02-abs(abs(q.x)-1.6)*-.0+abs(q.x)*.60-.02),abs(q.x)-1.6),-q.y-1.05)*.8; fold=max(fold,abs(q.z-.09)-.03);
    d=min(d,min(flap,fold));
    vec3 s=q-vec3(0.,-.10,.20); float a=atan(s.y,s.x);
    float w=.40+.028*sin(a*5.+1.)+.022*sin(a*9.);
    float seal=max(length(s.xy)-w,abs(s.z)-.07)-.03; 
    float ri=max(abs(length(s.xy)-.29)-.02,abs(s.z-.10)-.03);
    vec2 u=abs(s.xy); float st=max(pow(pow(u.x,.5)+pow(u.y,.5),2.)-.25,abs(s.z-.10)-.04)*.35;
    seal=min(seal,min(ri,st));
    vec2 o=vec2(d*.85,1.); if(seal<o.x)o=vec2(seal,2.); return o;`,
  hatch: 'if(m>1.5)return length(p.xy)*44.+p.y*10.; vec3 q=p; q.xy*=rot(-.13); return q.z>.12?q.y*27.:(q.x>0.?(q.y+q.x*.55)*27.:(q.y-q.x*.55)*27.);', gain: 0.84,
});
add('scales', {
  eye: [0.8, 1.5, 7], at: [0, -0.05, 0], zoom: 2.35, light: [-0.6, 0.7, 0.6],
  map: `
    float r=length(p.xz); 
    float post=max(r-(.09+.05*smoothstep(-.6,-1.3,p.y)+.035*exp(-pow((p.y-.2)*7.,2.))),max(p.y-1.35,-p.y-1.4));
    float base=min(max(r-.72,abs(p.y+1.50)-.07)-.02,max(r-.48,abs(p.y+1.36)-.07)-.02);
    float d=min(post*.8,min(base,length(p-vec3(0.,1.46,0.))-.15));
    vec3 b=p-vec3(0.,1.12,0.); b.y+=.10*b.x*b.x*.6;
    float beam=max(rbox(b,vec3(1.55,.06+.06*(1.-abs(b.x)/1.6),.05),.02),0.-1.)*.8; d=min(d,beam);
    vec3 q=p; q.x=abs(p.x)-1.50; 
    float cy=-.52; float rr=length(q.xz);
    float pan=max(abs(length((q-vec3(0.,cy+.36,0.))*vec3(1.,1.15,1.))-.66)-.022,q.y-cy)*.8; d=min(d,pan);
    d=min(d,max(abs(rr-.555)-.03,abs(q.y-cy)-.03));
    for(int i=0;i<3;i++){float a=float(i)*2.094+.5; vec3 e=vec3(sin(a)*.54,cy,cos(a)*.54); d=min(d,cap(q,vec3(0.,.96,0.),e,.014));}
    float veil=ell(q-vec3(0.,cy+.04,0.),vec3(.44,.40,.44)); float an=atan(q.x,q.z); veil-=.03*sin(an*11.+q.y*5.)*smoothstep(cy+.42,cy,q.y); d=min(d,max(veil*.7,-(q.y-cy)));
    return vec2(d,1.);`,
  hatch: 'if(abs(p.y-1.05)<.2&&abs(p.x)>.12&&abs(p.x)<1.55)return p.x*24.; if(abs(n.y)>.9)return length(p.xz)*28.; return p.y*34.;',
});
add('eye', {
  w: 1700, h: 1100, eye: [0, 0.35, 6], at: [0, 0, 0], zoom: 2.35, light: [-0.45, 0.7, 0.7],
  map: `
    float R=1.28; vec3 q=p;
    float ball=length(q)-R; 
    float iris=length(q-vec3(0.,0.,.42))-.97;
    float d=min(ball,iris); vec2 o=vec2(d,1.);
    float up=.80*(1.-pow(abs(q.x)/1.9,2.)); float lo=-.60*(1.-pow(abs(q.x)/1.9,2.));
    vec3 e=q*vec3(.80,1.,1.); float shell=length(e)-1.42; shell=smin(shell,ell(q-vec3(0.,0.,-.5),vec3(2.7,1.75,1.2)),.5);
    float opening=max(q.y-up,lo-q.y); 
    shell=smax(shell,-max(opening*.8,-(q.z-.2)),.07);
    float crease=.05*smoothstep(.07,0.,abs(q.y-up-.24+.05*q.x*q.x*.2)); shell+=crease;
    if(shell*.7<o.x)o=vec2(shell*.7,2.); 
    return o;`,
  hatch: 'if(m<1.5){float r=length(p.xy); if(r<.62)return r<.30?0.25:atan(p.y,p.x)*20.; return p.y*22.+p.x*3.;} return length(p.xy*vec2(.62,1.))*27.;',
  tone: 'if(m<1.5){float r=length(p.xy); if(r<.30)t=0.; else if(r<.35)t=1.; else if(r<.60)t*=.75; else if(r<.65)t=.0; else t=min(1.,t*1.35);} else t*=smoothstep(1.02,.52,length(p.xy*vec2(.40,.74)));', edge: 'if(length(p.xy*vec2(.40,.74))>.72)e=0.;',
});
add('moon', {
  w: 1600, h: 1600, eye: [0, 0, 6], at: [0, 0, 0], zoom: 3.4, light: [-0.62, 0.55, 0.62], positive: true, ambient: 0.02,
  map: `
    float d=length(p)-1.55;
    for(int i=0;i<26;i++){float f=float(i); float z=1.-1.55*(f+.5)/26.; float an=f*2.39996; vec3 c=vec3(sqrt(1.-z*z)*vec2(cos(an),sin(an)),z)*1.55; float s=.07+.24*pow(fract(sin(f*12.9)*43758.),2.2); float r=length(p-c)/s; d+=s*.20*(1.-smoothstep(.0,1.,r))*(1.-.35*smoothstep(.25,.0,r)); d-=s*.09*exp(-pow((r-1.05)*4.5,2.));}
    d-=.006*sin(p.x*9.+2.*sin(p.y*7.))*sin(p.y*11.)*sin(p.z*8.);
    return vec2(d*.8,1.);`,
  hatch: 'return p.y*31.+p.x*10.+.5*sin(p.x*1.4);', edge: 'if(h&&dot(p,p)<2.2)e=0.; if(length(p.xy)<1.44)e=0.;',
});
add('coin', {
  eye: [-1.4, 2.5, 6], at: [0, 0, 0], zoom: 2.45, light: [-0.5, 0.85, 0.5],
  map: `
    float d=1e3;
    for(int i=0;i<5;i++){float f=float(i); vec3 q=p-vec3(.10*sin(f*2.3),-1.15+f*.27,.09*cos(f*1.7)); float a=atan(q.x,q.z); float c=max(length(q.xz)-1.02+.018*step(.0,sin(a*60.)),abs(q.y)-.115); d=min(d,c-.01);}
    vec3 q=p-vec3(.42,.92,.35); q.xy*=rot(.35); q.yz*=rot(1.12);
    float rr=length(q.xz); float c=max(rr-1.0,abs(q.y)-.12); c=max(c,-max(rr-.84,.07-abs(q.y)));
    vec2 u=abs(q.xz); float st=max(pow(pow(u.x,.55)+pow(u.y,.55),1.82)-.62,abs(q.y)-.11)*.4;
    float ring=max(abs(rr-.70)-.02,abs(q.y)-.10);
    d=min(d,min(c,min(st,ring))); return vec2(d*.9,1.);`,
  hatch: 'if(abs(n.y)>.8)return (p.x+p.z*.5)*24.; if(p.y<.24&&length(p.xz)>.8)return p.y*30.; return p.y*26.+p.x*10.;', gain: 0.92,
});

// ---------- market categories: a, b, c per category; 16:9 crops ----------
// Cards are about 416 px wide: bigger objects and bolder lines than the landing plates (hs scales line density).
const cat = (name, o) => add(name, { w: 832, h: 468, hs: 0.60, ...o, zoom: o.zoom * (o.big ?? 1.32) });
const coinMap = S.coin.map, coinH = S.coin.hatch;
cat('crypto-0', { map: coinMap, hatch: coinH, eye: [-1.4, 2.5, 6], at: [-0.75, 0.25, 0], zoom: 2.35, light: [-0.5, 0.85, 0.5] });
const chain = {
  map: `
    float d=1e3; vec3 q=p; q.xy*=rot(.32);
    for(int i=-2;i<=2;i++){vec3 b=q-vec3(float(i)*1.30,0.,0.); vec3 c=b; if((i+2)%2==1)c=c.xzy; vec3 e=c; e.x-=clamp(e.x,-.45,.45); d=min(d,length(vec2(length(e.xy)-.46,e.z))-.17);}
    return vec2(d,1.);`,
  hatch: 'vec3 q=p; q.xy*=rot(.32); return q.x*22.+q.y*7.;',
};
cat('crypto-1', { big: 1.15, ...chain, eye: [1.0, 1.8, 6], zoom: 2.3, light: [-0.4, 0.8, 0.6] });
const blocks = {
  map: `
    vec3 q=p; vec2 c=clamp(floor(q.xz/.92+.5),vec2(-2.,-2.),vec2(2.,2.)); float d=1e3;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=clamp(c+vec2(i,j),vec2(-2.),vec2(2.)); float h=.25+.95*fract(sin(dot(g,vec2(12.98,78.2)))*43758.); vec3 b=vec3(q.x-g.x*.92,q.y+1.2-h,q.z-g.y*.92); d=min(d,rbox(b,vec3(.41,h,.41),.03));}
    return vec2(d*.8,1.);`,
  hatch: 'return abs(n.y)>.7?(p.x+p.z)*17.:(abs(n.x)>.7?p.y*26.:p.y*26.+p.x*7.);',
};
cat('crypto-2', { gain: 0.86, big: 1.15, ...blocks, eye: [4, 3.6, 5], at: [0, -0.35, 0], zoom: 2.5, light: [-0.5, 0.8, 0.45] });

const temple = {
  map: `
    float d=1e3;
    for(int i=0;i<3;i++){float f=float(i); d=min(d,rbox(p-vec3(0.,-1.42+f*.13,0.),vec3(2.35-f*.13,.065,1.25-f*.13),0.));}
    float x=clamp(floor(p.x/.62+.5),-3.,3.)*.62; vec3 c=vec3(p.x-x,p.y+.18,abs(p.z)-.78); if(p.z<0.)c.z=abs(p.z)-.78;
    float a=atan(c.x,c.z); float r=length(c.xz); float col=max(r-.185+.02*abs(sin(a*7.))+.012*c.y,abs(c.y)-.88);
    d=min(d,col*.8); d=min(d,rbox(vec3(c.x,abs(c.y)-.86,c.z),vec3(.25,.045,.25),0.));
    d=min(d,rbox(p-vec3(0.,-.18,-.1),vec3(1.7,.88,.45),0.));
    d=min(d,rbox(p-vec3(0.,.88,0.),vec3(2.12,.14,1.05),0.));
    float ped=max(max((p.y-1.02)*.94+abs(p.x)*.33-.70,-(p.y-1.02)),abs(p.z)-1.08); d=min(d,ped);
    float tym=max(max((p.y-1.09)*.94+abs(p.x)*.33-.55,-(p.y-1.10)),abs(p.z-1.12)-.10); d=max(d,-tym);
    d=min(d,max(length(p.xy-vec2(0.,1.30))-.17,abs(p.z-1.02)-.06));
    return vec2(d,1.);`,
  hatch: 'return abs(n.y)>.75?p.z*26.:(p.y<-.98||p.y>.72?p.x*22.:p.y*27.);',
};
cat('politics-0', { gain: 0.86, big: 1.12, ...temple, eye: [-3.4, 1.0, 6.4], at: [-0.1, -0.1, 0], zoom: 2.55, light: [-0.35, 0.7, 0.8] });
cat('politics-1', { gain: 0.86, big: 1.05, ...temple, eye: [2.6, -1.0, 4.2], at: [0.3, 0.45, 0], zoom: 1.75, light: [0.55, 0.65, 0.6] });
const ballot = {
  map: `
    float d=rbox(p-vec3(0.,-.55,0.),vec3(1.25,.85,.85),.04);
    d=min(d,rbox(p-vec3(0.,.36,0.),vec3(1.36,.09,.95),.03));
    d=max(d,-rbox(p-vec3(0.,.40,0.),vec3(.78,.3,.075),0.));
    vec3 q=p-vec3(.06,.78,0.); q.xy*=rot(.10); float pa=rbox(q,vec3(.62,.62,.018),0.); 
    float ln=min(rbox(q-vec3(.1,.30,.02),vec3(.32,.035,.02),0.),rbox(q-vec3(.1,.12,.02),vec3(.32,.035,.02),0.));
    d=min(d,min(pa,ln));
    vec3 s=p-vec3(0.,-.55,.86); d=min(d,max(abs(length(s.xy)-.42)-.035,abs(s.z)-.05)); vec2 u=abs(s.xy); d=min(d,max(pow(pow(u.x,.5)+pow(u.y,.5),2.)-.34,abs(s.z)-.05)*.35);
    return vec2(d,1.);`,
  hatch: 'return abs(n.y)>.7?p.x*24.:(abs(n.x)>.7?p.z*24.+p.y*8.:p.y*26.);',
};
cat('politics-2', { gain: 0.86, ...ballot, eye: [2.8, 2.0, 5.4], at: [0, -0.1, 0], zoom: 2.5, light: [-0.3, 0.75, 0.75] });

const trophy = {
  map: `
    float r=length(p.xz), y=p.y, a=atan(p.x,p.z);
    float cup=.80*sqrt(clamp((y+.35)/1.45,0.,1.))+.06; float d=max(abs(r-cup)-.035,max(y-1.10,-y-.33))*.7;
    d=min(d,max(r-cup,max(y-.2,-y-.33))*.7);
    d=min(d,max(abs(r-.88)-.05,abs(y-1.10)-.045)-.01);
    float stem=max(r-(.10+.10*exp(-pow((y+.62)*8.,2.))+.28*smoothstep(-.85,-1.05,y)),max(y+.28,-y-1.05))*.7; d=min(d,stem);
    d=min(d,max(r-.52,abs(y+1.13)-.08)); d=min(d,rbox(p-vec3(0.,-1.42,0.),vec3(.62,.22,.62),.02));
    vec3 h=vec3(abs(p.x)-.86,(y-.55)*.85,p.z); d=min(d,length(vec2(length(h.xy)-.38,h.z))-.06);
    d+=.012*cos(a*20.)*smoothstep(-.3,0.,y)*smoothstep(.45,.3,y);
    return vec2(d,1.);`,
  hatch: 'return abs(n.y)>.85?length(p.xz)*26.:p.y*28.;',
};
cat('sports-0', { ...trophy, eye: [0.9, 1.7, 6], at: [-0.1, -0.05, 0], zoom: 2.6, light: [-0.7, 0.6, 0.55] });
// A football: the 32 panels of a truncated icosahedron, seams cut in, pentagons inked dark.
const ball = {
  map: `
    vec3 q=p; q.xz*=rot(.42); q.xy*=rot(.30); float r=length(q); vec3 a=abs(q)/max(r,1e-4); float b1=-1.,b2=-1.,pent=0.;
    vec3 c[9]=vec3[9](vec3(0.,.5257,.8507),vec3(.5257,.8507,0.),vec3(.8507,0.,.5257),vec3(.5774),vec3(.3568,0.,.9342),vec3(0.,.9342,.3568),vec3(.9342,.3568,0.),vec3(-.3568,0.,.9342),vec3(0.,.9342,-.3568));
    for(int i=0;i<9;i++){float v=dot(a,c[i])*(i<3?.9742:1.); if(v>b1){b2=b1;b1=v;pent=i<3?1.:0.;}else if(v>b2)b2=v;} float v=dot(a,vec3(.9342,-.3568,0.)); if(v>b1){b2=b1;b1=v;pent=0.;}else b2=max(b2,v);
    float d=r-1.42+.05*smoothstep(.030,.004,b1-b2); return vec2(d*.8,1.+pent);`,
  hatch: 'return p.y*24.+p.x*6.;', tone: 'if(m>1.5)t*=.26;',
};
cat('sports-1', { ...ball, eye: [0, 0.6, 6], at: [-0.5, 0.05, 0], zoom: 2.3, light: [-0.65, 0.65, 0.5] });
const stadium = {
  map: `
    vec3 q=p; q.x-=clamp(q.x,-.95,.95); float r=length(q.xz); float d=1e3;
    for(int i=0;i<7;i++){float f=float(i); d=min(d,max(abs(r-(1.02+f*.17))-.075,abs(p.y+1.0-f*.075)-(.10+f*.075)));}
    float a=atan(q.x,q.z); d=min(d,max(abs(r-2.22)-.05,abs(p.y+.55)-.62)); 
    d=max(d,-max(abs(r-2.22)-.2,max(abs(p.y+.62)-.25,.09-abs(fract(a*4.+p.x*1.6)-.5)*.5)));
    d=max(d,-p.y-1.12); d=min(d,max(abs(p.y+1.1)-.02,r-1.1)); float ln=min(abs(p.x)-.015,abs(length(p.xz)-.32)-.015); d=min(d,max(max(ln,r-.86),abs(p.y+1.09)-.02));
    d=max(d,r-2.4); return vec2(d*.8,1.);`,
  hatch: 'vec3 q=p; q.x-=clamp(q.x,-.95,.95); return abs(n.y)>.7?(length(q.xz)<.95?p.x*12.:length(q.xz)*34.):p.y*30.;',
};
cat('sports-2', { big: 1.2, ...stadium, eye: [2.2, 4.2, 5.2], at: [0, -0.7, 0], zoom: 2.35, light: [-0.6, 0.7, 0.35] });

const bars = {
  map: `
    float d=1e3; for(int i=0;i<6;i++){float f=float(i); float h=.22+.20*f+.12*sin(f*2.); d=min(d,rbox(p-vec3(-1.75+f*.70,-1.25+h,0.),vec3(.26,h,.42),.02));}
    d=min(d,rbox(p-vec3(0.,-1.33,0.),vec3(2.3,.06,.7),0.)); return vec2(d,1.);`,
  hatch: 'return abs(n.y)>.7?p.x*24.:(abs(n.x)>.7?p.z*24.:p.y*25.);',
};
cat('economy-0', { gain: 0.86, ...bars, eye: [-2.6, 1.8, 6], at: [0, -0.25, 0], zoom: 2.55, light: [-0.35, 0.8, 0.7] });
const ingots = {
  map: `
    float d=1e3; for(int j=0;j<3;j++){for(int i=0;i<3-j;i++){vec3 q=p-vec3((float(i)-float(2-j)*.5)*1.28,-1.02+float(j)*.52,0.); float k=(q.y+.24)*.30; float b=max(max(abs(q.x)-.60+k,abs(q.z)-1.0+k),abs(q.y)-.24)*.93-.015; 
      b=max(b,-max(max(abs(q.x)-.36,abs(q.z)-.72),abs(q.y-.27)-.045)); d=min(d,b);}} return vec2(d,1.);`,
  hatch: 'return abs(n.y)>.7?p.z*22.:(abs(n.x)>.6?p.z*22.:p.y*30.+p.x*5.);',
};
cat('economy-1', { gain: 0.86, ...ingots, eye: [3.0, 2.4, 5.2], at: [0, -0.45, 0], zoom: 2.4, light: [-0.45, 0.8, 0.55] });
cat('economy-2', { map: S.scales.map, hatch: S.scales.hatch, eye: [0.8, 1.3, 7], at: [0.0, 0.05, 0], zoom: 2.75, light: [-0.6, 0.7, 0.6] });

const mask = {
  map: `
    vec3 q=p; q.xz*=rot(-.35); q.xy*=rot(.10);
    float w=1.0-.16*smoothstep(0.,-1.4,q.y); float d=ell(q*vec3(1./w,1.,1.),vec3(1.05,1.42,.78));
    d=smin(d,ell(q-vec3(0.,.02,.80),vec3(.15,.42,.20)),.16);
    vec3 e=vec3(abs(q.x)-.40,q.y-.32,q.z-.6);
    d=smin(d,ell(e-vec3(0.,.24,.06),vec3(.34,.085,.16)),.10); d=smin(d,ell(e-vec3(.10,-.52,-.04),vec3(.26,.24,.18)),.14);
    float ec=max(length(vec2(e.x,(e.y+.35*e.x*e.x)*2.0))-.26,-e.z-.5); d=smax(d,-ec,.04);
    float mo=max(length(vec2(q.x*.80,(q.y+.72-.55*q.x*q.x)*2.1))-.36,-q.z); d=smax(d,-mo,.04);
    d=max(d,-ell(q-vec3(0.,0.,-.18),vec3(.92,1.28,.72))); d=max(d,-(q.z+.05)); return vec2(d*.7,1.);`,
  hatch: 'vec3 q=p; q.xz*=rot(-.35); return q.y*27.+q.x*q.x*5.;',
};
cat('culture-0', { ...mask, eye: [0, 0.5, 6], at: [-0.6, 0.05, 0], zoom: 2.4, light: [-0.65, 0.55, 0.6] });
const reel = {
  map: `
    vec3 q=p-vec3(-.55,.05,0.); q.xz*=rot(-.35); float r=length(q.xy), a=atan(q.y,q.x);
    float d=max(r-1.35,abs(abs(q.z)-.22)-.045); float sa=6.28318/5.; float aa=mod(a+.3,sa)-sa*.5; vec2 h=r*vec2(cos(aa),sin(aa)); 
    d=max(d,-max(length(h-vec2(.82,0.))-.30,abs(abs(q.z)-.22)-.2)); d=max(d,-(r-.10)); d=min(d,max(max(r-1.12,-(r-.98)),abs(q.z)-.18)); d=min(d,max(abs(r-.20)-.05,abs(q.z)-.30));
    vec3 f=p-vec3(1.45,-1.22+.12*sin(p.x*2.6),.25); float st=max(abs(f.y)-.03,abs(f.z)-.34); st=max(st,-(p.x+.5)); st=max(st,p.x-4.); 
    st=max(st,-max(max(abs(abs(f.z)-.27)-.035,abs(fract(p.x*4.)-.5)*.25-.06),abs(f.y)-.2)); d=min(d,st*.8); return vec2(d,1.);`,
  hatch: 'if(p.y<-.95&&p.x>.2)return p.z*26.+p.x*5.; vec3 q=p-vec3(-.55,.05,0.); q.xz*=rot(-.35); return abs(n.z)>.7||true?length(q.xy)*27.:q.z*30.;',
};
cat('culture-1', { ...reel, eye: [0.4, 1.4, 6], at: [0.1, 0, 0], zoom: 2.4, light: [-0.35, 0.65, 0.8] });
const curtain = {
  map: `
    float x=abs(p.x); float open=.42+1.25*pow(clamp((1.45-p.y)/3.0,0.,1.),1.6)*(.55+.45*smoothstep(-1.6,-.4,p.y)); 
    float fo=.13*sin((x-open)*11.+p.y*.9)+.06*sin((x-open)*23.); float d=abs(p.z-fo)-.05; d=max(d,open-x)*.5; 
    float rod=cyl(p.yxz-vec3(1.45,0.,.1),.09,4.); d=min(d,rod); float val=abs(p.z-.22-.07*sin(p.x*9.))-.05; val=max(val,abs(p.y-1.30+.10*abs(sin(p.x*1.6)))-.30)*.5; d=min(d,val);
    d=min(d,p.y+1.45); return vec2(d,1.);`,
  hatch: 'return p.y<-1.40?p.z*16.:p.y*24.+sin(p.x*3.)*.5;',
};
cat('culture-2', { big: 1.0, ...curtain, eye: [0, 0.2, 6], at: [0, 0, 0], zoom: 2.2, light: [0.3, 0.35, 0.9] });

const saturn = {
  map: `
    vec3 q=p; q.xy*=rot(.36); q.yz*=rot(-.28); float d=length(q)-1.0; float r=length(q.xz);
    float ring=max(abs(q.y)-.012,max(r-2.15,1.32-r)); ring=max(ring,-(abs(r-1.80)-.035)); ring=max(ring,-(abs(r-1.52)-.015));
    vec2 o=vec2(d,1.); if(ring<o.x)o=vec2(ring*.7,2.); return o;`,
  hatch: 'vec3 q=p; q.xy*=rot(.36); q.yz*=rot(-.28); return m>1.5?length(q.xz)*24.:q.y*23.;',
};
cat('science-0', { ...saturn, eye: [0, 1.0, 6], at: [0, 0, 0], zoom: 2.35, light: [-0.7, 0.5, 0.55] });
const flask = {
  map: `
    float r=length(p.xz), y=p.y; float body=mix(1.12,.26,smoothstep(-1.25,.35,y)); body=y>.35?.26:body; 
    float d=max(abs(r-body)-.03,max(y-1.35,-y-1.3))*.6; d=min(d,max(r-1.14,abs(y+1.30)-.04)*.8); d=min(d,length(vec2(r-.29,y-1.35))-.055);
    float liq=max(r-body+.06,max(y+.42+.03*sin(p.x*6.),-y-1.25))*.6; vec2 o=vec2(1e3,1.);
    d=max(d,-max(p.z-(-.0),-1.)*-1.); 
    if(liq<o.x)o=vec2(liq,2.); 
    float shell=max(d,p.z*.9-.02); if(shell<o.x)o=vec2(shell,1.);
    for(int i=0;i<5;i++){float f=float(i); float b=length(p-vec3(.22*sin(f*2.6),-.25+f*.30,.10*cos(f*3.)))-(.13-.014*f); if(b<o.x)o=vec2(b,3.);} return o;`,
  hatch: 'return m>2.5?p.y*36.:(m>1.5?p.y*30.+.4*sin(p.x*5.):p.y*24.);',
};
cat('science-1', { ...flask, eye: [0.5, 1.2, 6], at: [-0.6, 0.0, 0], zoom: 2.45, light: [-0.6, 0.6, 0.65] });
const atom = {
  map: `
    float d=length(p)-.42; for(int i=0;i<3;i++){vec3 q=p; q.xy*=rot(float(i)*1.047); q.yz*=rot(.38); float r=length(q.xz); d=min(d,length(vec2(r-1.62,q.y))-.05); float a=float(i)*2.1+.7; d=min(d,length(q-vec3(1.62*cos(a),0.,1.62*sin(a)))-.17);} return vec2(d,1.);`,
  hatch: 'return p.y*30.+p.x*8.;',
};
cat('science-2', { ...atom, eye: [0.4, 0.8, 6], at: [0, 0, 0], zoom: 2.45, light: [-0.6, 0.6, 0.6] });

const chip = {
  map: `
    float d=rbox(p-vec3(0.,0.,0.),vec3(1.15,.13,1.15),.03); d=min(d,rbox(p-vec3(0.,.17,0.),vec3(.68,.07,.68),.02));
    vec3 q=p; if(abs(q.x)<abs(q.z))q=q.zyx; q.x=abs(q.x); float z=clamp(floor(q.z/.25+.5),-4.,4.)*.25; vec3 l=vec3(q.x-1.32,q.y+.02,q.z-z); d=min(d,rbox(l,vec3(.20,.035,.065),.0)); d=min(d,rbox(l-vec3(.20,-.13,0.),vec3(.035,.14,.065),0.));
    d=max(d,-(max(length(p.xz-vec2(-.93,.93))-.07,abs(p.y-.17)-.06)));
    float b=rbox(p-vec3(0.,-.33,0.),vec3(3.2,.06,2.6),0.); vec3 g=p; float tr=min(abs(fract(g.x*2.)-.5)*.5-.035,1.); b=min(b,max(max(tr,abs(p.y+.26)-.03),1.75-abs(p.z))); float tr2=abs(fract(g.z*2.)-.5)*.5-.035; b=min(b,max(max(max(tr2,abs(p.y+.26)-.03),1.75-abs(p.x)),abs(p.z)-1.4)); b=max(b,max(abs(p.x)-3.2,abs(p.z)-2.6)); d=min(d,b);
    vec2 u=abs(p.xz); d=min(d,max(pow(pow(u.x,.5)+pow(u.y,.5),2.)-.46,abs(p.y-.25)-.03)*.35);
    return vec2(d*.9,1.);`,
  hatch: 'return abs(n.y)>.7?(abs(p.x)<.7&&abs(p.z)<.7?(p.x+p.z)*24.:p.x*20.):p.y*50.;',
};
cat('tech-0', { gain: 0.86, big: 1.12, ...chip, eye: [2.8, 3.8, 4.6], at: [0, -0.1, 0], zoom: 2.4, light: [-0.45, 0.8, 0.4] });
const servers = {
  map: `
    float d=1e3; float x=clamp(floor(p.x/1.35+.5),-2.,2.); vec3 q=p; q.x-=x*1.35; q.z+=abs(x)*.25; d=rbox(q,vec3(.56,1.45,.55),.02);
    float y=clamp(floor(q.y/.27+.5),-4.,4.)*.27; d=max(d,-rbox(q-vec3(0.,y,.56),vec3(.47,.105,.05),0.)); d=min(d,length(q-vec3(.36,y,.54))-.035); d=min(d,rbox(q-vec3(-.12,y,.52),vec3(.28,.022,.03),0.)); return vec2(d*.9,1.);`,
  hatch: 'return abs(n.y)>.7?p.x*22.:(abs(n.x)>.7?p.y*24.:p.y*30.+p.x*4.);',
};
cat('tech-1', { gain: 0.86, big: 1.05, ...servers, eye: [-3.2, 0.9, 5.0], at: [-0.1, 0.0, 0], zoom: 2.2, light: [-0.1, 0.7, 0.8] });
const dish = {
  map: `
    vec3 q=p-vec3(.1,.35,0.); q.xz*=rot(.55); q.yz*=rot(.55); float r=length(q.xy); float z=.30*r*r-.35; float d=max(abs(q.z-z)-.03,r-1.45)*.7;
    float a=atan(q.y,q.x); for(int i=0;i<3;i++){float an=float(i)*2.094+.5; d=min(d,cap(q,vec3(cos(an)*1.35,sin(an)*1.35,.20),vec3(0.,0.,1.25),.028));} d=min(d,cyl(q.xzy-vec3(0.,1.25,0.),.11,.13));
    d-=0.; vec3 s=p; d=min(d,cap(p,vec3(.05,.05,-.35),vec3(-.1,-1.4,-.2),.13)); d=min(d,max(length(p.xz-vec2(-.1,-.2))-.62,abs(p.y+1.45)-.07)); return vec2(d,1.);`,
  hatch: 'vec3 q=p-vec3(.1,.35,0.); q.xz*=rot(.55); q.yz*=rot(.55); return length(q.xy)<1.47&&q.z<.4?length(q.xy)*24.:p.y*28.;',
};
cat('tech-2', { ...dish, eye: [0.2, 0.9, 6], at: [0.5, 0.0, 0], zoom: 2.35, light: [-0.35, 0.75, 0.6] });

const cloud = {
  map: `
    float d=ell(p-vec3(0.,.42,0.),vec3(1.5,.42,.7)); d=smin(d,length(p-vec3(-.70,.72,.05))-.62,.10); d=smin(d,length(p-vec3(.12,1.0,0.))-.78,.10); d=smin(d,length(p-vec3(.95,.68,.08))-.55,.10); d=smin(d,length(p-vec3(-.25,.55,.5))-.48,.08); d=smin(d,length(p-vec3(.55,.52,.5))-.44,.08); d=smax(d,-(p.y-.12),.10);
    vec3 b=p-vec3(.05,-.55,.25); b.x-=b.y*.38; float up=max(abs(b.x+.02)-.20,abs(b.y-.27)-.42); float dn=max(max(abs(b.x-.20)-.30-min(b.y,0.)*.31,b.y-.02),-b.y-.95); float bolt=max(min(up,dn),abs(b.z)-.10)*.7; 
    vec2 o=vec2(d*.9,1.); if(bolt<o.x)o=vec2(bolt,2.); return o;`,
  hatch: 'return m>1.5?p.y*20.:p.y*25.+.6*sin(p.x*3.);',
};
cat('weather-0', { ...cloud, eye: [0, 0.4, 6], at: [-0.5, 0.05, 0], zoom: 2.45, light: [-0.55, 0.8, 0.45] });
const umbrella = {
  map: `
    vec3 q=p; q.xy*=rot(.28); float r=length(q.xz), a=atan(q.x,q.z); float sa=6.28318/8.; float aa=abs(mod(a,sa)-sa*.5)/(sa*.5);
    float R=1.72; float sc=.14*(1.-aa*aa); float dome=length(vec3(q.x,(q.y+.35)*1.25,q.z))-R; float d=max(abs(dome)-.02,-(q.y-.02-sc*smoothstep(.8,1.6,r)))*.6; d-=.018*smoothstep(.93,1.,aa)*step(0.,q.y);
    d=min(d,cap(q,vec3(0.,1.25,0.),vec3(0.,-1.35,0.),.035)); vec3 h=q-vec3(.17,-1.35,0.); d=min(d,max(length(vec2(length(h.xy)-.17,h.z))-.05,h.y)); d=min(d,cap(q,vec3(0.,1.0,0.),vec3(0.,1.25,0.),.05)); return vec2(d,1.);`,
  hatch: 'vec3 q=p; q.xy*=rot(.28); return q.y>-.05?q.y*27.:q.y*30.;',
};
cat('weather-1', { ...umbrella, eye: [0.3, 1.3, 6], at: [-0.4, 0.05, 0], zoom: 2.4, light: [-0.6, 0.75, 0.5] });
const storm = {
  map: `
    float r=length(p.xz), a=atan(p.x,p.z); float arm=sin(a*2.+log(r+.12)*5.2); float h=.42*arm*smoothstep(.12,.55,r)*smoothstep(2.9,1.0,r)+.30*exp(-pow((r-.42)*5.,2.))-.75*exp(-r*r*18.); h+=.05*sin(a*9.+log(r+.1)*14.)*smoothstep(.3,.9,r); 
    float d=max((p.y-h*.75)*.45,r-2.75); d=max(d,-p.y-.5); return vec2(d,1.);`,
  hatch: 'return length(p.xz)*21.+atan(p.x,p.z)*1.0;',
};
cat('weather-2', { big: 1.25, ...storm, eye: [0.6, 4.2, 4.4], at: [0, -0.15, 0], zoom: 2.15, light: [-0.7, 0.45, 0.4] });

const pawns = {
  map: `
    float d=1e3; for(int i=0;i<3;i++){float f=float(i)-1.; vec3 q=p-vec3(f*1.32,f==0.?.0:-.12,f==0.?.55:-.15); float r=length(q.xz), y=q.y; float b=max(r-(.20+.34*smoothstep(.1,-1.2,y)),max(y-.45,-y-1.15))*.7; b=min(b,max(r-.64,abs(y+1.22)-.10)-.02); b=min(b,max(r-.36,abs(y-.42)-.04)-.02); b=min(b,length(q-vec3(0.,.82,0.))-.39); d=min(d,b);} return vec2(d,1.);`,
  hatch: 'return p.y*28.;',
};
cat('community-0', { ...pawns, eye: [0.5, 1.4, 6], at: [0, -0.1, 0], zoom: 2.4, light: [-0.65, 0.65, 0.5] });
cat('community-1', { gain: 0.86, map: S.envelope.map, hatch: S.envelope.hatch, eye: [-1.5, 2.6, 6], at: [-0.4, 0, 0], zoom: 2.75, light: [-0.55, 0.8, 0.55] });
cat('community-2', { gain: 0.86, ...ballot, eye: [-3.2, 1.4, 5.0], at: [0.3, 0.0, 0], zoom: 2.45, light: [-0.1, 0.75, 0.8] });
export const SCENES = S;
