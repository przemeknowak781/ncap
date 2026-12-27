import * as THREE from 'three';
import { REFLECTED_GLASS } from '../renderLayers.js';
import { Reflector } from '../../vendor/jsm/objects/Reflector.js';

// Real-Time Linear HDR Rippled Fresnel Planar Wet-Asphalt Reflector (v21)
// Modulates planar reflections with organic FBM standing-water puddle masks and real CC0 PBR
// asphalt aggregate normal/roughness maps: deep puddles act as calm dark water mirrors while
// damp porous asphalt transitions scatter reflections anisotropically across stone aggregate!

const WetAsphaltReflectorShader = {
  name: 'WetAsphaltReflectorShader',
  uniforms: {
    color: { value: new THREE.Color(0x09131e) },
    tDiffuse: { value: null },
    tAsphaltNormal: { value: null },
    tAsphaltRough: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uWetness: { value: 0.85 },
    uRippleStrength: { value: 0.012 },
    uEdgeFade: { value: 0.14 },
    uUseAsphaltPbr: { value: 0.0 },
    uAsphaltScale: { value: 64 / 520 }, // match the ground plane repeat
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vReflUv;
    varying vec2 vUv;
    varying vec3 vWorldPos;

    void main() {
      vUv = uv;
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPosition.xyz;
      vReflUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform sampler2D tAsphaltNormal;
    uniform sampler2D tAsphaltRough;
    uniform float uTime;
    uniform float uWetness;
    uniform float uRippleStrength;
    uniform float uEdgeFade;
    uniform float uUseAsphaltPbr;
    uniform float uAsphaltScale;

    varying vec4 vReflUv;
    varying vec2 vUv;
    varying vec3 vWorldPos;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbmPuddle(vec2 p) {
      float v = 0.0;
      float a = 0.52;
      mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
      for (int i = 0; i < 4; i++) {
        v += a * vnoise(p);
        p = rot * p * 2.07;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      // 1. Organic FBM standing-water puddle distribution in world coordinates
      float fbm = fbmPuddle(vWorldPos.xz * 0.24 + vec2(1.7, -3.1));
      // puddleDepth: 1.0 = deep calm standing water mirror, 0.0 = damp coarse asphalt grain
      float puddleDepth = smoothstep(0.28, 0.66, fbm + (uWetness - 0.72) * 0.45);

      // 2. Organic irregular shoreline edge fade (eliminates ruler-straight rectangular puddle borders)
      float borderWarp = (fbm - 0.5) * uEdgeFade * 0.85;
      float ex = smoothstep(0.0, uEdgeFade, vUv.x + borderWarp) * smoothstep(0.0, uEdgeFade, 1.0 - vUv.x + borderWarp);
      float ez = smoothstep(0.0, uEdgeFade, vUv.y + borderWarp) * smoothstep(0.0, uEdgeFade, 1.0 - vUv.y + borderWarp);
      float edgeMask = clamp(ex * ez, 0.0, 1.0);
      if (edgeMask < 0.004) discard;

      // 3. Sample underlying CC0 PBR asphalt aggregate normal & roughness
      vec2 aspUv = vec2(vWorldPos.x, -vWorldPos.z) * uAsphaltScale;
      vec2 aspN = vec2(0.0);
      float aspRough = 0.75;
      if (uUseAsphaltPbr > 0.5) {
        aspN = texture2D(tAsphaltNormal, aspUv).xy * 2.0 - 1.0;
        aspRough = texture2D(tAsphaltRough, aspUv).r;
      }

      // 4. Water surface micro-ripples (only active on standing water film) + aggregate perturbation on damp asphalt
      float wx = vWorldPos.x * 2.3;
      float wz = vWorldPos.z * 2.3;
      float r1 = sin(wx * 1.9 + wz * 1.1 + uTime * 1.65) * 0.5;
      float r2 = cos(wx * 3.7 - wz * 2.8 - uTime * 2.15) * 0.35;
      float r3 = sin(wx * 6.4 + wz * 5.2 + uTime * 2.90) * 0.15;
      vec2 waterRipple = vec2(r1 + r3, r2 - r3) * uRippleStrength * mix(0.25, 0.85, puddleDepth);
      vec2 grainDistort = aspN * (1.0 - puddleDepth) * 0.014;

      // 5. Anisotropic 5-tap reflection sampling: crisp mirror in deep puddles, vertically stretched sheen on damp asphalt
      vec4 projUv = vReflUv;
      vec2 baseUv = projUv.xy / max(0.0001, projUv.w) + waterRipple + grainDistort;
      vec2 blurOff = mix(vec2(0.0032, 0.0085), vec2(0.0009, 0.0012), puddleDepth);

      vec3 refl = texture2D(tDiffuse, baseUv).rgb * 0.44
                + texture2D(tDiffuse, baseUv + vec2(blurOff.x, 0.0)).rgb * 0.14
                + texture2D(tDiffuse, baseUv - vec2(blurOff.x, 0.0)).rgb * 0.14
                + texture2D(tDiffuse, baseUv + vec2(0.0, blurOff.y)).rgb * 0.14
                + texture2D(tDiffuse, baseUv - vec2(0.0, blurOff.y)).rgb * 0.14;

      // 6. Physically-based Schlick Fresnel for water film (IOR 1.333 -> F0 = 0.02, strong grazing mirror)
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float ndotv = clamp(viewDir.y, 0.0, 1.0);
      float schlick = pow(1.0 - ndotv, 5.0);
      float fresnel = mix(0.02, 1.0, schlick);

      // Modulate damp asphalt micro-occlusion by stone roughness so wet gravel tips sparkle organically
      float dampMask = mix(clamp(1.18 - aspRough * 0.65, 0.32, 1.0), 1.0, puddleDepth);

      vec3 wetAsphaltBase = color * mix(0.75, 0.48, puddleDepth);
      vec3 finalRgb = mix(wetAsphaltBase, refl * 0.94, fresnel * dampMask);
      float alpha = clamp(edgeMask * uWetness * dampMask * mix(0.38 + 0.30 * puddleDepth, 0.95, fresnel), 0.0, 0.96);
      if (alpha < 0.005) discard;

      gl_FragColor = vec4(finalRgb, alpha);
    }
  `,
};

export function createWetReflector(width, length, options = {}) {
  const geom = new THREE.PlaneGeometry(width, length);
  const reflector = new Reflector(geom, {
    clipBias: 0.003,
    textureWidth: options.textureWidth || 768,
    textureHeight: options.textureHeight || 768,
    color: options.color ?? 0x09131e,
    multisample: 2,
    shader: WetAsphaltReflectorShader,
  });

  reflector.camera.layers.enable(REFLECTED_GLASS);
  reflector.rotation.x = -Math.PI / 2;
  reflector.material.transparent = true;
  reflector.material.depthWrite = false;
  reflector.material.uniforms.uWetness.value = options.wetness ?? 0.85;
  reflector.material.uniforms.uRippleStrength.value = options.rippleStrength ?? 0.011;
  reflector.material.uniforms.uEdgeFade.value = options.edgeFade ?? 0.14;
  if (options.asphaltNormal && options.asphaltRough) {
    reflector.material.uniforms.tAsphaltNormal.value = options.asphaltNormal;
    reflector.material.uniforms.tAsphaltRough.value = options.asphaltRough;
    reflector.material.uniforms.uUseAsphaltPbr.value = 1.0;
  }
  reflector.renderOrder = 2;

  return reflector;
}
