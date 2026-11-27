/**
 * WebGL2 皮肤渲染器:光线步进一根手指(胶囊体 SDF),
 * GLSL 实现:包裹式漫反射 + 厚度透光次表面散射(指尖透红)+
 * 程序化指纹/皱纹/毛孔/雀斑/静脉 + 粗糙高光(避免塑料感)。
 */

export interface SkinParams {
  baseColor: [number, number, number];    // 线性 sRGB,配方整体色
  midColor: [number, number, number];     // 中层(血色层)色
  surfaceColor: [number, number, number]; // 表层色
  lightColor: [number, number, number];   // 光源色(线性)
  backlight: number;   // 背光强度 0..1(看指尖透光)
  vein: number;        // 静脉强度
  freckle: number;     // 雀斑强度
  wrinkle: number;     // 皱纹强度
  pore: number;        // 毛孔强度
  fingerprint: number; // 指纹强度
  sss: number;         // 次表面散射强度
  roughness: number;   // 高光粗糙度
}

export const DEFAULT_SKIN_PARAMS: SkinParams = {
  baseColor: [0.78, 0.5, 0.4],
  midColor: [0.72, 0.28, 0.22],
  surfaceColor: [0.82, 0.6, 0.52],
  lightColor: [1, 1, 1],
  backlight: 0.55,
  vein: 0.5,
  freckle: 0.35,
  wrinkle: 0.7,
  pore: 0.6,
  fingerprint: 0.8,
  sss: 0.85,
  roughness: 0.45,
};

const VERT = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.,1.); }
`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform vec2 uRes;
uniform vec3 uBaseColor;
uniform vec3 uMidColor;
uniform vec3 uSurfaceColor;
uniform vec3 uLightColor;
uniform float uBacklight;
uniform float uVein;
uniform float uFreckle;
uniform float uWrinkle;
uniform float uPore;
uniform float uFingerprint;
uniform float uSSS;
uniform float uRoughness;

// ---------- 噪声 ----------
float hash1(vec3 p){ p = fract(p*0.3183099 + vec3(0.1,0.17,0.13)); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  float n000=hash1(i), n100=hash1(i+vec3(1,0,0)), n010=hash1(i+vec3(0,1,0)), n110=hash1(i+vec3(1,1,0));
  float n001=hash1(i+vec3(0,0,1)), n101=hash1(i+vec3(1,0,1)), n011=hash1(i+vec3(0,1,1)), n111=hash1(i+vec3(1,1,1));
  return mix(mix(mix(n000,n100,f.x),mix(n010,n110,f.x),f.y),
             mix(mix(n001,n101,f.x),mix(n011,n111,f.x),f.y),f.z);
}
float fbm(vec3 p){
  float v=0.0, a=0.5;
  for(int i=0;i<4;i++){ v += a*vnoise(p); p*=2.03; a*=0.5; }
  return v;
}

// ---------- 手指 SDF ----------
// 返回 vec2(距离, 沿指轴参数 t)
vec2 sdFinger(vec3 p){
  // 轻微弯曲
  p.x -= 0.10*sin(p.y*1.6);
  p.z -= 0.06*sin(p.y*2.2+1.0);
  vec3 a = vec3(-1.15,-0.72,0.0);
  vec3 b = vec3( 0.75, 0.62,0.0);
  vec3 pa = p-a, ba = b-a;
  float t = clamp(dot(pa,ba)/dot(ba,ba), 0.0, 1.0);
  float r = mix(0.40, 0.27, t);
  // 指节微凸
  r += 0.018*exp(-pow((t-0.42)*9.0,2.0));
  // 指尖略扁
  float d = length(pa-ba*t)-r;
  return vec2(d, t);
}
float map(vec3 p){ return sdFinger(p).x; }

vec3 calcNormal(vec3 p){
  const vec2 e = vec2(0.0015,0.0);
  return normalize(vec3(
    map(p+e.xyy)-map(p-e.xyy),
    map(p+e.yxy)-map(p-e.yxy),
    map(p+e.yyx)-map(p-e.yyx)));
}

// 沿光线方向在物体内部行进的距离(透光厚度)
float thicknessAlong(vec3 p, vec3 ld){
  float total = 0.0;
  float stepLen = 0.045;
  vec3 q = p;
  for(int i=0;i<14;i++){
    q += ld*stepLen;
    float d = map(q);
    if(d < 0.0) total += stepLen;
    else if(total > 0.0) break;
    if(d > 0.35 && total == 0.0) break;
  }
  return total;
}

// ---------- 细节纹理 ----------
// 指纹:指尖腹面同心脊线
float fingerprintRidges(vec3 p, float t){
  if(t < 0.72) return 0.0;
  vec2 c = vec2(0.62, 0.52); // 指尖中心(指轴坐标系近似)
  vec2 q = vec2(p.x + 0.10*sin(p.y*1.6), p.y);
  float r = length(q - c);
  float ridge = sin(r*90.0 + fbm(p*8.0)*3.0);
  float mask = smoothstep(0.72, 0.85, t) * smoothstep(0.35, 0.15, r);
  return ridge * mask;
}
// 皱纹:指节处横向沟纹 + 细碎纹
float wrinkleLines(vec3 p, float t){
  float knuckle = exp(-pow((t-0.42)*6.0,2.0));
  float grooves = sin(t*95.0 + fbm(p*6.0)*4.0) * knuckle;
  float fine = (fbm(p*vec3(6.0,28.0,6.0))-0.5) * 0.7;
  return grooves*0.8 + fine;
}
// 毛孔:高频细胞状起伏
float poreField(vec3 p){
  return (vnoise(p*90.0)-0.5) + 0.5*(vnoise(p*180.0)-0.5);
}
// 雀斑:稀疏阈值斑点
float freckleSpots(vec3 p){
  float n = vnoise(p*7.0 + vec3(3.7));
  float spot = smoothstep(0.72, 0.78, n) * smoothstep(0.86, 0.80, n);
  return spot * (0.5 + 0.5*vnoise(p*40.0));
}
// 静脉:两条蜿蜒的带状区域(在皮下一层,故意做得模糊)
float veinField(vec3 p, float t){
  float w1 = p.z - (0.10*sin(t*9.0+1.3) + 0.05*sin(t*23.0)) - 0.05;
  float w2 = p.z - (0.08*sin(t*7.0+4.0)) + 0.16;
  float v = exp(-w1*w1*900.0) + 0.7*exp(-w2*w2*1400.0);
  // 只在指背侧、中段明显
  return v * smoothstep(0.05,0.25,t) * smoothstep(0.95,0.7,t);
}

void main(){
  vec2 uv = (vUv*2.0-1.0);
  uv.x *= uRes.x/uRes.y;

  vec3 ro = vec3(0.0, 0.0, 2.6);
  vec3 rd = normalize(vec3(uv, -1.8));

  // 步进
  float tRay = 0.0; float tParam = 0.0; bool hit=false;
  vec3 p = ro;
  for(int i=0;i<160;i++){
    p = ro + rd*tRay;
    vec2 h = sdFinger(p);
    if(h.x < 0.0012){ hit=true; tParam=h.y; break; }
    tRay += h.x*0.9;
    if(tRay > 6.0) break;
  }

  // 背景:柔和工作台
  vec3 bg = mix(vec3(0.16,0.155,0.15), vec3(0.07,0.07,0.068), vUv.y);
  bg *= uLightColor;
  if(!hit){ outColor = vec4(pow(bg, vec3(1.0/2.2)), 1.0); return; }

  vec3 n = calcNormal(p);

  // ---- 细节法线 ----
  float e = 0.004;
  float d0 = uWrinkle*wrinkleLines(p,tParam)*0.5
           + uPore*poreField(p)*0.25
           + uFingerprint*fingerprintRidges(p,tParam)*0.6;
  float dx = uWrinkle*wrinkleLines(p+vec3(e,0,0),tParam)*0.5 + uPore*poreField(p+vec3(e,0,0))*0.25
           + uFingerprint*fingerprintRidges(p+vec3(e,0,0),tParam)*0.6;
  float dy = uWrinkle*wrinkleLines(p+vec3(0,e,0),tParam)*0.5 + uPore*poreField(p+vec3(0,e,0))*0.25
           + uFingerprint*fingerprintRidges(p+vec3(0,e,0),tParam)*0.6;
  float dz = uWrinkle*wrinkleLines(p+vec3(0,0,e),tParam)*0.5 + uPore*poreField(p+vec3(0,0,e))*0.25
           + uFingerprint*fingerprintRidges(p+vec3(0,0,e),tParam)*0.6;
  vec3 grad = vec3(dx-d0, dy-d0, dz-d0)/e;
  n = normalize(n - grad*0.02 - n*dot(grad,n)*0.0);

  // ---- 反照率:三层混合 ----
  vec3 albedo = uBaseColor;
  // 中层血色:指尖、指节更红
  float bloodMask = smoothstep(0.55,0.95,tParam)*0.8 + exp(-pow((tParam-0.42)*5.0,2.0))*0.35;
  albedo = mix(albedo, uMidColor, clamp(bloodMask,0.0,1.0)*0.35);
  // 表层:整体薄薄一层
  albedo = mix(albedo, uSurfaceColor, 0.25);
  // 静脉(皮下,混得弱、偏蓝绿)
  float vein = veinField(p,tParam)*uVein;
  albedo = mix(albedo, vec3(0.30,0.36,0.42), clamp(vein,0.0,1.0)*0.28);
  // 雀斑(表层)
  float fr = freckleSpots(p)*uFreckle;
  albedo *= 1.0 - fr*0.45;
  // 大尺度色斑
  albedo *= 0.94 + 0.12*fbm(p*3.0);

  // ---- 光照 ----
  vec3 L1 = normalize(vec3(-0.55, 0.75, 0.6));   // 主光
  vec3 V = -rd;
  float wrap = 0.55;
  float ndl = clamp((dot(n,L1)+wrap)/(1.0+wrap), 0.0, 1.0);
  vec3 diffuse = albedo * uLightColor * ndl;

  // 环境(半球)
  vec3 ambient = albedo * uLightColor * mix(0.10, 0.22, n.y*0.5+0.5);

  // 次表面散射:
  // 1) 背光透射 —— 光从手指后方打来,薄处(指尖)透红
  vec3 Lback = normalize(vec3(0.35,-0.15,-1.0));
  float thick = thicknessAlong(p - n*0.01, Lback);
  vec3 sigmaT = vec3(2.2, 5.5, 7.5); // 红光穿透最深
  vec3 transmit = exp(-thick * sigmaT * (1.6 - uSSS));
  vec3 sssBack = transmit * uLightColor * uBacklight * uSSS * 1.6;
  // 2) 明暗交界处的红色渗光(曲率近似)
  float terminator = pow(clamp(1.0-abs(dot(n,L1)), 0.0, 1.0), 2.5);
  vec3 sssWrap = vec3(0.9,0.25,0.15) * terminator * uSSS * 0.35 * uLightColor;

  // 高光:粗糙、弱 —— 硅胶是哑光的,不能像塑料
  vec3 H = normalize(L1+V);
  float ndh = max(dot(n,H),0.0);
  float gloss = mix(120.0, 18.0, uRoughness);
  float spec = pow(ndh, gloss) * mix(0.5, 0.12, uRoughness);
  float fres = 0.04 + 0.5*pow(1.0-max(dot(n,V),0.0), 4.0);
  vec3 specular = uLightColor * spec * fres;

  vec3 col = diffuse + ambient + (sssBack + sssWrap)*albedo*2.2 + specular;

  // 软阴影感:环境遮蔽(沿法线少量采样)
  float ao = 1.0;
  for(int i=1;i<=4;i++){
    float dd = 0.03*float(i);
    ao -= (dd - map(p + n*dd)) * 0.9;
  }
  col *= clamp(ao, 0.4, 1.0);

  // 色调映射 + gamma
  col = col/(1.0+col);
  col = pow(max(col, vec3(0.0)), vec3(1.0/2.2));
  outColor = vec4(col, 1.0);
}
`;

export class SkinRenderer {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private uniforms = new Map<string, WebGLUniformLocation | null>();
  params: SkinParams = { ...DEFAULT_SKIN_PARAMS };

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false });
    if (!gl) throw new Error('此浏览器不支持 WebGL2');
    this.gl = gl;
    this.prog = this.build();
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  private build(): WebGLProgram {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error('着色器编译失败: ' + gl.getShaderInfoLog(s));
      }
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('着色器链接失败: ' + gl.getProgramInfoLog(p));
    }
    gl.useProgram(p);
    return p;
  }

  private u(name: string): WebGLUniformLocation | null {
    if (!this.uniforms.has(name)) {
      this.uniforms.set(name, this.gl.getUniformLocation(this.prog, name));
    }
    return this.uniforms.get(name)!;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render() {
    const gl = this.gl;
    this.resize();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    const p = this.params;
    gl.uniform2f(this.u('uRes'), this.canvas.width, this.canvas.height);
    gl.uniform3fv(this.u('uBaseColor'), p.baseColor);
    gl.uniform3fv(this.u('uMidColor'), p.midColor);
    gl.uniform3fv(this.u('uSurfaceColor'), p.surfaceColor);
    gl.uniform3fv(this.u('uLightColor'), p.lightColor);
    gl.uniform1f(this.u('uBacklight'), p.backlight);
    gl.uniform1f(this.u('uVein'), p.vein);
    gl.uniform1f(this.u('uFreckle'), p.freckle);
    gl.uniform1f(this.u('uWrinkle'), p.wrinkle);
    gl.uniform1f(this.u('uPore'), p.pore);
    gl.uniform1f(this.u('uFingerprint'), p.fingerprint);
    gl.uniform1f(this.u('uSSS'), p.sss);
    gl.uniform1f(this.u('uRoughness'), p.roughness);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
