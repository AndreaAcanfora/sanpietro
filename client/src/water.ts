import * as THREE from 'three';

/** Sea plane: moving procedural normals, fresnel to the sky colour, sun glint, see-through near shore. */
export function createWater(sunDir: THREE.Vector3, skyColor: THREE.Color): { mesh: THREE.Mesh; update: (t: number, sun?: THREE.Vector3, sky?: THREE.Color, spec?: number, night?: number) => void } {
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uSun: { value: sunDir.clone() },
      uSky: { value: skyColor.clone() },
      uSpec: { value: 1 },
      uNight: { value: 0 },
      uDeep: { value: new THREE.Color(0x0e4f74) },
      uShallow: { value: new THREE.Color(0x2f8f9d) },
    },
  ]);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    fog: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime; uniform vec3 uSun; uniform vec3 uSky; uniform vec3 uDeep; uniform vec3 uShallow; uniform float uSpec; uniform float uNight;
      varying vec3 vW;
      vec2 wave(vec2 p, vec2 d, float f, float s, float a) {
        float ph = dot(p, d) * f + uTime * s;
        return d * cos(ph) * a * f;
      }
      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = vW.xz;
        vec2 g = wave(p, normalize(vec2(1.0, 0.3)), 0.21, 1.1, 0.06)
               + wave(p, normalize(vec2(-0.4, 1.0)), 0.37, 1.6, 0.035)
               + wave(p, normalize(vec2(0.8, -0.7)), 0.83, 2.3, 0.018)
               + wave(p, normalize(vec2(-0.9, -0.2)), 1.71, 3.1, 0.008)
               + wave(p, normalize(vec2(0.2, 0.9)), 3.3, 4.2, 0.004);
        float dist = length(cameraPosition - vW);
        g *= 1.0 / (1.0 + dist / 250.0); // small waves fade out: no moire at distance
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(cameraPosition - vW);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 h = normalize(v + uSun);
        float spec = pow(max(dot(n, h), 0.0), 380.0) * 6.0 * uSpec;
        vec3 body = mix(uShallow, uDeep, 0.65) * mix(1.0, 0.06, uNight);
        vec3 col = mix(body, uSky, fres * 0.7) + vec3(1.0, 0.95, 0.85) * spec;
        // see-through near the camera (shallow water, sea floor), opaque further away so the
        // edge of the far terrain never shows through
        float alpha = clamp(0.42 + fres * 0.9 + spec, 0.0, 0.97);
        alpha = mix(alpha, 1.0, smoothstep(250.0, 1400.0, dist));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  // a grid that is fine near the player and coarse far away: with one huge quad the depth
  // interpolated across the clipped triangles is off by metres, and the sea showed through
  // low streets of the town (Via Vittorio Emanuele, 1.3 m above sea level)
  const steps = [0];
  for (let d = 4; d < 30000; d *= 1.5) steps.push(d);
  steps.push(30000);
  const xs = [...steps.slice(1).reverse().map((d) => -d), ...steps];
  const pos: number[] = [], idx: number[] = [];
  for (const z of xs) for (const x of xs) pos.push(x, 0, z);
  const n = xs.length;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return {
    mesh,
    update: (t, sun, sky, spec, night) => {
      uniforms.uTime.value = t;
      if (sun) uniforms.uSun.value.copy(sun);
      if (sky) uniforms.uSky.value.copy(sky);
      if (spec !== undefined) uniforms.uSpec.value = spec;
      if (night !== undefined) uniforms.uNight.value = night;
    },
  };
}
