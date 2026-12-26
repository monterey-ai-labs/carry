// Post: HDR render target with MSAA -> filmic grade (contrast curve, warm highlights / cool shadows, vignette,
// subtle bloom from the sun and water glints) -> tone map + sRGB in OutputPass.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const Grade = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.22 }, uSat: { value: 1.06 }, uAspect: { value: 1.7 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig; uniform float uSat; uniform float uAspect; varying vec2 vUv;
  void main(){
    vec3 c = texture2D(tDiffuse, vUv).rgb;   // linear HDR
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, uSat);
    // film-like foliage response: strongly green pixels drift toward olive and lose a little chroma
    float gd = clamp((c.g - max(c.r, c.b)) / (c.g + 1e-4), 0.0, 1.0);
    c.r += (c.g - c.r) * 0.14 * gd;
    c = mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), 0.12 * gd);
    // split tone: cool shadows, warm highlights
    float t = smoothstep(0.02, 0.6, l);
    c *= mix(vec3(0.97, 1.0, 1.04), vec3(1.03, 1.0, 0.96), t);
    vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
    c *= 1.0 - uVig * smoothstep(0.35, 1.05, length(d));
    gl_FragColor = vec4(c, 1.0);
  }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    const size = renderer.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x * renderer.getPixelRatio(), size.y * renderer.getPixelRatio(), { type: window.__POST8 ? THREE.UnsignedByteType : THREE.HalfFloatType, samples: window.__POSTSAMPLES ?? 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.12, 0.55, 2.2);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(Grade);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    this.resize(size.x, size.y);
  }
  resize(w, h) { this.composer.setSize(w, h); this.grade.uniforms.uAspect.value = w / h; }
  render() { this.composer.render(); }
}

// Fast path (High / Balanced): no offscreen target. The same grade runs inside every material's tone-mapping step
// (CustomToneMapping = grade on linear HDR, then Neutral), and the vignette is a CSS overlay. On Apple GPUs the
// offscreen HDR chain cost ~18 ms a frame at 1512x945; this costs nothing extra.
let gradeInstalled = false;
export function installGradeToneMapping() {
  if (gradeInstalled) return; gradeInstalled = true;
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    `vec3 CustomToneMapping( vec3 c ) {
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( l ), c, 1.06 );
  float gd = clamp( ( c.g - max( c.r, c.b ) ) / ( c.g + 1e-4 ), 0.0, 1.0 );
  c.r += ( c.g - c.r ) * 0.14 * gd;
  c = mix( c, vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), 0.12 * gd );
  float t = smoothstep( 0.02, 0.6, l );
  c *= mix( vec3( 0.97, 1.0, 1.04 ), vec3( 1.03, 1.0, 0.96 ), t );
  return NeutralToneMapping( c );
}`);
}
