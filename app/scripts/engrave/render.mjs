/* global document, ImageData */
// Draws scenes.mjs as engravings: node scripts/engrave/render.mjs <outdir> [name…]. Writes white-ink PNGs with alpha.
// post.py then packs them. Needs Playwright's Chromium (dev only; nothing here ships to users).
import { writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { SCENES } from './scenes.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [out, ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const f = (n) => (Number.isInteger(n) ? `${n}.` : `${n}`);
const v3 = (a) => `vec3(${a.map(f).join(',')})`;
const frag = (s) => `#version 300 es
precision highp float; out vec4 o; uniform vec2 res; uniform vec2 off; uniform float SSW; float Q=0.; // Q=1 while shading: scenes may leave out parts that cast no shade
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float smax(float a,float b,float k){return -smin(-a,-b,k);}
float ell(vec3 p,vec3 r){float k0=length(p/r),k1=length(p/(r*r));return k0<1e-4?-min(r.x,min(r.y,r.z)):k0*(k0-1.)/k1;}
float cap(vec3 p,vec3 a,vec3 b,float r){vec3 pa=p-a,ba=b-a;return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.))-r;}
float rbox(vec3 p,vec3 b,float r){vec3 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
float cyl(vec3 p,float r,float h){vec2 d=vec2(length(p.xz)-r,abs(p.y)-h);return min(max(d.x,d.y),0.)+length(max(d,0.));}
vec2 map(vec3 p){${s.map}}
float hatch(vec3 p,vec3 n,float m){${s.hatch.replace(/return ([^;]+);/g, `return (${'$1'})*${f(s.hs ?? 1)};`)}}
vec3 nor(vec3 p){vec2 e=vec2(.0012,-.0012);return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x);}
bool hit(vec3 ro,vec3 rd,out vec3 p,out float m,out float t){t=2.;m=0.;for(int i=0;i<460;i++){p=ro+rd*t;vec2 h=map(p);if(h.x<.0007*t){m=h.y;return true;}t+=h.x;if(t>16.)return false;}return false;}
void ray(vec2 fc,out vec3 ro,out vec3 rd){vec2 uv=(2.*fc-res)/min(res.x,res.y);ro=${v3(s.eye)};vec3 w=normalize(${v3(s.at)}-ro),u=normalize(cross(w,vec3(0.,1.,0.))),v=cross(u,w);rd=normalize(uv.x*u+uv.y*v+${f(s.zoom)}*w);}
void main(){vec2 fc=gl_FragCoord.xy+off;vec3 ro,rd,p;float m,t;ray(fc,ro,rd);bool h=hit(ro,rd,p,m,t);
 vec3 n=h?nor(p):vec3(0.);float e=0.;float w=SSW;
 for(int i=0;i<4;i++){vec2 d=i==0?vec2(w,0.):i==1?vec2(-w,0.):i==2?vec2(0.,w):vec2(0.,-w);vec3 a,b,q;float m2,t2;ray(fc+d,a,b);bool h2=hit(a,b,q,m2,t2);
  if(h2!=h){if(h)e=1.;}else if(h){vec3 n2=nor(q);if(abs(dot(q-p,n))>.045||dot(n,n2)<.62||m2!=m)e=max(e,1.);}}
 ${s.edge ?? ''}
 if(!h){o=vec4(e,0.,0.,1.);return;}
 Q=1.; vec3 l=normalize(${v3(s.light)});float dif=clamp(dot(n,l),0.,1.);
 float sh=1.,st=.03;for(int i=0;i<42;i++){float d=map(p+n*.012+l*st).x;sh=min(sh,9.*d/st);st+=clamp(d,.02,.2);if(sh<.01||st>5.)break;}sh=clamp(sh,0.,1.);
 float ao=0.,sc=1.;for(int i=1;i<5;i++){float d=.07*float(i);ao+=(d-map(p+n*d).x)*sc;sc*=.7;}ao=clamp(1.-1.7*ao,0.,1.);
 float rim=pow(1.-clamp(dot(n,-rd),0.,1.),3.);
 float tt=${f(s.ambient ?? 0.13)}*ao+.86*dif*(.12+.88*sh)*mix(.5,1.,ao)+.16*rim*ao;tt*=${f(s.gain)};float T=tt;{float t=T;${s.tone ?? ''}T=t;}
 T=smoothstep(.02,.98,T);
 float c=hatch(p,n,m);float tri=abs(fract(c)-.5)*2.;float ink=tri<mix(.0,1.02,T)?1.:0.;${s.positive ? 'if(1.<2.){float D=1.-T;ink=tri<mix(-.06,1.0,D)?1.:0.;ink=max(ink,e);o=vec4(ink,1.,T,1.);return;}' : ''}
 // deep tone gets every other line only, so shadows stay open
 if(T<.13&&mod(floor(c),2.)<1.)ink=0.; if(T<.035)ink=0.;
 ink=max(ink,e);o=vec4(ink,1.,T,1.);}`;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const names = only.length ? only : Object.keys(SCENES);
let i = 0;
await Promise.all([0, 1].map(async () => {
  const page = await b.newPage();
  while (i < names.length) {
    const name = names[i++], s = SCENES[name], t0 = Date.now();
    const r = await page.evaluate(async ({ frag, w, h, ss, rgb, solid }) => {
      const c = document.createElement('canvas'); const T = 256; c.width = T; c.height = T;
      const g = c.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
      const mk = (t, src) => { const x = g.createShader(t); g.shaderSource(x, src); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(x)); return x; };
      const p = g.createProgram();
      try { g.attachShader(p, mk(g.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 v=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(v,0.,1.);}')); g.attachShader(p, mk(g.FRAGMENT_SHADER, frag)); } catch (e) { return { err: String(e).slice(0, 600) }; }
      g.linkProgram(p); g.useProgram(p); const W = w * ss, H = h * ss;
      g.uniform2f(g.getUniformLocation(p, 'res'), W, H); g.uniform1f(g.getUniformLocation(p, 'SSW'), ss * 0.8);
      const off = g.getUniformLocation(p, 'off'); const big = document.createElement('canvas'); big.width = W; big.height = H; const x = big.getContext('2d', { willReadFrequently: true });
      for (let ty = 0; ty < H; ty += T) for (let tx = 0; tx < W; tx += T) { g.uniform2f(off, tx, H - ty - T); g.drawArrays(g.TRIANGLES, 0, 3); g.finish(); x.drawImage(c, tx, ty); await 0; }
      const d = x.getImageData(0, 0, W, H).data, o = new ImageData(w, h);
      for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) { let a = 0, k = 0; for (let j = 0; j < ss; j++) for (let q = 0; q < ss; q++) { const z = ((y * ss + j) * W + X * ss + q) * 4; a += d[z]; k += d[z + 1]; } const n = (y * w + X) * 4; [o.data[n], o.data[n + 1], o.data[n + 2]] = rgb; o.data[n + 3] = a / (ss * ss); if (solid) { const al = Math.max(a, k) / (ss * ss * 255), t = al ? a / (ss * ss * 255) / al : 0; o.data[n] = 5 + 233 * t; o.data[n + 1] = 7 + 235 * t; o.data[n + 2] = 13 + 237 * t; o.data[n + 3] = al * 255; } }
      const f = document.createElement('canvas'); f.width = w; f.height = h; f.getContext('2d').putImageData(o, 0, 0);
      return { url: f.toDataURL('image/png') };
    }, { frag: frag(s), w: s.w, h: s.h, rgb: s.positive ? [5, 7, 13] : [238, 242, 250], solid: !!s.solid, ss: Number(process.env.SS ?? 2) });
    if (r.err) console.log(name, 'ERR', r.err); else { writeFileSync(`${out}/${name}.png`, Buffer.from(r.url.split(',')[1], 'base64')); console.log(name, `${((Date.now() - t0) / 1000).toFixed(1)}s`); }
  }
}));
await b.close();
