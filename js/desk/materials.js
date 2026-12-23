/* ============================================================
   Materials: MeshStandardMaterial, extended with the light layers above.
   kind: 'static' (light map on UV0) · 'desk' (light map on UV1 + contact buffer) · 'wall' (same, with relief) · 'dynamic'
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { GLSL } from './lighting.js';

/* grain: [slope, tile in metres, roughness variation, tone variation] of the moulded surface · bump: depth in metres that the dark parts of the colour map are sunk by */
export function litMaterial(kind, src, light, { lm, lmW, lmScale, desk, taps = 12, dial = false, enamel = 1, shade = 1, detail = null, grain = null, bump = 0 } = {}) {
  const m = new T.MeshStandardMaterial({
    map: src.map || null, color: src.color ? src.color.clone() : 0xffffff, roughnessMap: src.roughnessMap || null, metalnessMap: src.metalnessMap || null,
    roughness: src.roughnessMap ? 1 : (src.roughness ?? 1), emissiveMap: src.emissiveMap || null, emissive: src.emissiveMap ? new T.Color(...(src.emissive || [1, 1, 1])) : 0x000000, metalness: src.metalnessMap ? 1 : (src.metalness ?? 0), normalMap: src.normalMap || null, envMap: light.pmrem, envMapIntensity: 1,
    name: src.name,
  });
  const baked = kind === 'static' || kind === 'desk' || kind === 'wall';
  if (kind === 'dynamic' && src.aoMap) { m.aoMap = src.aoMap; }
  if (kind === 'desk') m.normalScale.set(.8, .8); if (kind === 'wall') m.normalScale.set(1.15, 1.15);
  const own = { uLM: { value: lm || null }, uLMw: { value: lmW || null }, uLMS: { value: new T.Vector3(...(lmScale || [1, 1, 1])) }, uDeskBuf: { value: desk ? desk.texture : null }, uDeskRect: { value: desk ? desk.rect : new T.Vector4() }, uHover: { value: 0 }, uEnamel: { value: enamel }, uShade: { value: shade }, uDet: { value: detail }, uGr: { value: new T.Vector4(...(grain || [0, 1, 0, 0])) }, uBump: { value: bump } };
  if (!detail) grain = null, bump = 0; const relief = grain || bump || kind === 'desk';
  m.userData.own = own;
  m.customProgramCacheKey = () => kind + taps + dial + !!grain + !!bump;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, light.U, own);
    const def = `#define TAPS ${taps}\n#define K_${kind.toUpperCase()}\n${baked ? '#define BAKED\n' : ''}${dial ? '#define DIAL\n' : ''}${grain ? '#define GRAIN\n' : ''}${bump ? '#define BUMP\n' : ''}${relief && baked ? '#define RELIEF\n' : ''}`;
    const lmUv = kind === 'static' ? 'uv' : 'uv1';
    s.vertexShader = def + s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vO;\n#ifdef BAKED\n${kind === 'static' ? '' : 'attribute vec2 uv1;'} varying vec2 vLM;\n#endif\n#ifdef GRAIN\nvarying vec3 vON; varying mat3 vNM;\n#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vO = position;\n#ifdef GRAIN\nvON = normal; vNM = normalMatrix;\n#endif`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.)).xyz;\n#ifdef BAKED\nvLM = ${lmUv};\n#endif`);
    s.fragmentShader = def + s.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL}\nvarying vec3 vW; varying vec3 vO; uniform vec3 uLMS; uniform float uHover, uEnamel, uShade; uniform vec4 uWave; uniform vec2 uModeFrom, uModeTo;\n#ifdef BAKED\nvarying vec2 vLM; uniform sampler2D uLM, uLMw;\n#endif\n#ifdef K_DESK\nuniform sampler2D uDeskBuf; uniform vec4 uDeskRect;\n#endif\n#ifdef GRAIN\nvarying vec3 vON; varying mat3 vNM; uniform sampler2D uDet; uniform vec4 uGr;\n#endif\n#ifdef BUMP\nuniform float uBump;\n#endif`)
      // Render / Clay / Wireframe sweep across the desk as a sphere; x = clay amount, y = wire amount
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        float wd = distance(vW, uWave.xyz) - uWave.w; vec2 mode = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, wd)); float plain = max(mode.x, mode.y);
        float seam = exp(-wd * wd * 5200.) * step(.002, uWave.w) * step(uWave.w, 2.9);
        #ifdef K_WALL
          vec3 clayC = vec3(.075, .073, .070);
        #elif defined(K_DESK)
          vec3 clayC = vec3(.30, .293, .283);
        #else
          vec3 clayC = vec3(.46, .45, .435);
        #endif
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, clayC, mode.x), vec3(.022, .021, .021), mode.y);
        roughnessFactor = mix(roughnessFactor, mix(.62, .5, mode.y), plain); metalnessFactor *= 1. - plain;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1. - plain * .6; totalEmissiveRadiance += vec3(1., .62, .32) * seam * 1.3;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef BUMP
        { vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv); vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
          if (dot(ux, ux) + dot(uy, uy) < 4e-5) {                                              // not across the border of an atlas island
            const vec3 lw = vec3(.3, .6, .1); float h0 = sqrt(dot(texture2D(map, vMapUv).rgb, lw)), hx = sqrt(dot(texture2D(map, vMapUv + ux).rgb, lw)), hy = sqrt(dot(texture2D(map, vMapUv + uy).rgb, lw));
            vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); vec3 gr = sign(det) * ((hx - h0) * r1 + (hy - h0) * r2) * uBump * (1. - plain);
            normal = normalize(max(abs(det), 1e-12) * normal - gr);
          } }
        #endif
        #ifdef GRAIN
        { vec3 gq = vO / uGr.y, gx = dFdx(gq), gy = dFdy(gq), ga = abs(vON), gs; vec4 gd;                              // the axis the surface faces most picks the projection
          if (ga.x > ga.y && ga.x > ga.z) { gd = textureGrad(uDet, gq.yz, gx.yz, gy.yz); gs = vec3(0., gd.xy); }
          else if (ga.y > ga.z) { gd = textureGrad(uDet, gq.xz, gx.xz, gy.xz); gs = vec3(gd.x, 0., gd.y); }
          else { gd = textureGrad(uDet, gq.xy, gx.xy, gy.xy); gs = vec3(gd.xy, 0.); }
          float gk = smoothstep(.24, .37, roughnessFactor) * (1. - .6 * plain); vec3 on = normalize(vON); gs -= on * dot(gs, on);      // polished parts stay polished
          normal = normalize(normal - vNM * gs * uGr.x * gk); roughnessFactor = clamp(roughnessFactor + (gd.z - .5) * uGr.z * gk, .05, 1.); diffuseColor.rgb *= 1. + (gd.z - .5) * uGr.w * gk; }
        #endif`)
      // three's own AO would dim the lamp too; it is applied by hand below
      .replace('#include <aomap_fragment>', `
        vec3 wN = transformDirectionByInverseViewMatrix(normal, viewMatrix), wV = normalize(cameraPosition - vW);
        vec3 toL = uLampPos - vW; float dL = length(toL); toL /= dL;
        vec3 vL = (viewMatrix * vec4(toL, 0.)).xyz; float nl = max(dot(wN, toL), 0.);
        float eL = lampE(vW, toL, dL);
        vec3 toB = uBouncePos - vW; float dB = length(toB); toB /= dB; vec3 vB = (viewMatrix * vec4(toB, 0.)).xyz;
        float eB = max(dot(-toB, uBounceDir), 0.) / (dB * dB), nb = max(dot(wN, toB), 0.);
        vec3 alb = material.diffuseContribution, dif, spc = reflectedLight.indirectSpecular;
        float visL, visB = 1., occ;
        #ifdef BAKED
          vec3 L = texture2D(uLM, vLM).rgb; L *= L * uLMS; L.r *= mix(uShade, 1., smoothstep(.795, .835, vW.y)); L.g *= mix(1., uEnamel, smoothstep(.35, .9, L.g)); float wl = texture2D(uLMw, vLM).r; wl *= wl;
          float ao = 1.; vec3 glow = vec3(0.);
          #ifdef K_DESK
            vec2 dq = (vW.xz - uDeskRect.xy) / uDeskRect.zw; vec4 db = texture2D(uDeskBuf, dq); float top = step(.748, vW.y);
            ao = mix(1., exp(-db.r), top); glow = db.g * uGlow * uGlowCol * top * 1.5;
          #endif
          float shD = 1.;
          #ifndef K_WALL
            shD = mix(.22, 1., lampShadow(uShDyn, vW));
          #endif
          #ifdef K_WALL
            vec3 fN = normalize(cross(dFdx(vW), dFdy(vW))); float rl = clamp(max(dot(wN, toL), 0.) / max(abs(dot(fN, toL)), .06), 0., 2.6); L.g *= mix(1., rl, .85); L.r *= mix(1., clamp(wN.y * 1.2 + 1., .5, 1.6), .7);      // trowel relief in the raking light
          #endif
          #if defined(RELIEF) && !defined(K_WALL)
            // the light map knows nothing of the fine relief: tilt the lamp and the soft light by hand
            vec3 fN = transformDirectionByInverseViewMatrix(nonPerturbedNormal, viewMatrix); L.g *= clamp((dot(wN, toL) + .14) / (max(dot(fN, toL), 0.) + .14), .3, 2.1); L.r *= clamp(1. + (wN.y - fN.y) * .9 + (wN.z - fN.z) * .5, .5, 1.6);
          #endif
          float cl = eL * nl * .285;
          visL = clamp((L.g - .08 * eB) / max(cl, .02), 0., 1.) * shD;
          occ = smoothstep(.02, .62, L.r) * mix(.25, 1., ao);
          #ifdef K_DESK
            occ *= .62;
          #endif
          dif = (uAmb * uAmbLevel * L.r * ao + uLampTint * uLamp * L.g * shD * mix(.55, 1., ao) + textureLod(uScrTex, vec2(.5), 9.).rgb * uScr * L.b * ao + uWin * wl * ao + glow) * alb;
          #ifdef K_STATIC
            vec3 fd = vW - uFnt; float fr = length(fd.xz);                          // lamps under the water of the fountain
            if (fr < .088 && fd.y < .075) { float y2 = (fd.y - .020) * (fd.y - .020), e1 = 1. / ((fr - .067) * (fr - .067) + y2 + .00022), e2 = .5 / ((fr - .030) * (fr - .030) + y2 + .00022); dif += alb * uLed * (e1 + e2) * .00011 * smoothstep(.0868, .0850, fr); }
          #endif
          visB = clamp(L.g / max((cl + eB * nb * .9), .02), 0., 1.) * ao * .55;
        #else
          float ao = 1.;
          #ifdef USE_AOMAP
            ao = texture2D(aoMap, vAoMapUv).r; ao = ao * ao * .35 + ao * .65;
          #endif
          visL = lampShadow(uShAll, vW + wN * .0025);
          occ = mix(.18, 1., ao); visB = ao;
          dif = reflectedLight.indirectDiffuse * ao * uAmbLevel + alb * (uLampCol * uLamp * eL * nl * visL + uBounceCol * uLamp * eB * nb * ao + (screenE(vW, wN) + winE(vW, wN)) * ao);
        #endif
        spc *= occ * uAmbLevel;
        spc += BRDF_GGX(vL, geometryViewDir, geometryNormal, material) * 3.1416 * nl * eL * visL * uLampCol * uLamp;
        // the bounce card is large: same lobe, widened
        PhysicalMaterial wide = material; wide.roughness = min(1., material.roughness + .16);
        spc += BRDF_GGX(vB, geometryViewDir, geometryNormal, wide) * 3.1416 * nb * eB * visB * uBounceCol * uLamp;
        spc += (screenMirror(vW, wV, wN, material.roughness) + windowMirror(vW, wV, wN, material.roughness)) * EnvironmentBRDF(geometryNormal, geometryViewDir, material.specularColorBlended, material.specularF90, material.roughness) * mix(.35, 1., occ);
        #ifdef K_DESK
          spc += glow * .055;                                                   // the lacquer mirrors the strip right under it
        #endif
        #ifdef DIAL
          float rr = length(vO.xz);
          if (plain < .5 && vO.y > .0405 && rr < .0568 && rr > .0012) {                    // turned aluminium: highlights fan out from the centre
            vec3 rad = normalize(mat3(vWM) * vec3(vO.x, 0., vO.z)), tan_ = cross(vec3(0., 1., 0.), rad);
            float an = 0.; vec3 fan = vec3(0.);
            vec3 hL = normalize(toL + wV); an = pow(max(1. - pow(dot(tan_, hL), 2.), 0.), 170.); fan += an * uLampCol * uLamp * eL * visL * 1.5;
            vec3 hF = normalize(normalize(vec3(-.62, .72, .38)) + wV); an = pow(max(1. - pow(dot(tan_, hF), 2.), 0.), 90.); fan += an * vec3(.30, .30, .32) * uAmbLevel;
            vec3 hT = normalize(normalize(vec3(.35, .75, -.75)) + wV); an = pow(max(1. - pow(dot(tan_, hT), 2.), 0.), 120.); fan += an * vec3(.20, .19, .18) * uAmbLevel;
            float gr = .86 + .28 * fract(sin(floor(rr * 5200.) * 12.9898) * 43758.5453);
            spc = (spc * .30 + fan * vec3(.70, .675, .65)) * gr;
          }
        #endif
        if (uHover > .001) { float rim = pow(1. - max(dot(geometryNormal, geometryViewDir), 0.), 2.); dif += (alb * .55 + .012) * uHover * vec3(1., .74, .48) + rim * uHover * vec3(.10, .068, .040); }
        reflectedLight.directDiffuse = dif; reflectedLight.indirectDiffuse = vec3(0.); reflectedLight.directSpecular = spc; reflectedLight.indirectSpecular = vec3(0.);`);
    if (dial) {
      s.vertexShader = s.vertexShader.replace('varying vec3 vO;', 'varying vec3 vO; varying mat3 vWM;').replace('vO = position;', 'vO = position; vWM = mat3(modelMatrix);');
      s.fragmentShader = s.fragmentShader.replace('varying vec3 vO;', 'varying vec3 vO; varying mat3 vWM;');
    }
  };
  return m;
}

/** Contact buffer: ambient occlusion and LED glow that movable props leave on the table, composited into one texture. */
export function createDeskBuffer(renderer, decals, glowScale, tiles) {
  const X0 = -1.35, Z0 = -.42, W = 2.7, H = .82, rt = new T.WebGLRenderTarget(2048, 622, { type: T.HalfFloatType, format: T.RGFormat, generateMipmaps: false });
  const cam = new T.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, .01, 4); cam.position.set(X0 + W / 2, 3, Z0 + H / 2); cam.up.set(0, 0, -1); cam.lookAt(X0 + W / 2, 0, Z0 + H / 2);
  const scene = new T.Scene(), items = [];
  const mat = new T.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, side: T.DoubleSide,
    uniforms: { t: { value: decals }, g: { value: glowScale } },
    vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform sampler2D t; uniform float g, k, kg; varying vec2 v; void main(){ vec4 c = texture2D(t, v); gl_FragColor = vec4(-log(max(c.r, .02)) * k, c.g * c.g * g * k * kg, 0., 1.); }',
  });
  Object.entries(tiles).forEach(([name, [hx, hy]], i) => {
    const cx = i % 4, cy = Math.floor(i / 4), g = new T.BufferGeometry(), e = .5 / 256;
    g.setAttribute('position', new T.Float32BufferAttribute([-hx, 0, hy, hx, 0, hy, hx, 0, -hy, -hx, 0, -hy], 3));
    // atlas V runs up, tile v = +Y in Blender = -Z here
    const u0 = (cx + e) / 4, u1 = (cx + 1 - e) / 4, v0 = (cy + e) / 2, v1 = (cy + 1 - e) / 2;
    g.setAttribute('uv', new T.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const m = mat.clone(); m.uniforms.t.value = decals; m.uniforms.k = { value: 1 }; m.uniforms.kg = { value: 1 }; const q = new T.Mesh(g, m); q.frustumCulled = false; scene.add(q); items.push({ name, q });
  });
  let dirty = true;
  return {
    rt, texture: rt.texture, rect: new T.Vector4(X0, Z0 + H, W, -H), invalidate: () => { dirty = true; },
    /** nodes: name -> Object3D. Lifting a prop dissolves its contact shadow. */
    update(nodes) {
      if (!dirty) return; dirty = false;
      for (const { name, q } of items) {
        const o = nodes[name]; q.visible = !!o && o.visible; if (!q.visible) continue;
        o.getWorldPosition(q.position); const h = q.position.y - .75; q.position.y = 0;
        q.rotation.set(0, new T.Euler().setFromQuaternion(o.getWorldQuaternion(new T.Quaternion()), 'YXZ').y, 0);
        const s = 1 + Math.max(0, h) * 6; q.scale.set(s, 1, s); q.material.uniforms.k.value = Math.max(0, 1 - Math.max(0, h) * 22) * (1 - (o.userData.lifted || 0)); q.material.uniforms.kg.value = o.userData.glow ?? 1;
      }
      const cc = renderer.getClearColor(new T.Color()), a = renderer.getClearAlpha();
      renderer.setRenderTarget(rt); renderer.setClearColor(0, 1); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null); renderer.setClearColor(cc, a);
    },
    dispose: () => rt.dispose(),
  };
}

/** Modelling edges drawn as hairlines; revealed by the same wave as the wireframe shading. */
export function wireMaterial(light) {
  const U = light.U;
  return new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uWave: U.uWave, uModeFrom: U.uModeFrom, uModeTo: U.uModeTo },
    vertexShader: 'varying vec3 vW; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vec4 v = viewMatrix * w; vD = -v.z; gl_Position = projectionMatrix * v; }',
    fragmentShader: `uniform vec4 uWave; uniform vec2 uModeFrom, uModeTo; varying vec3 vW; varying float vD; void main(){
      float d = distance(vW, uWave.xyz) - uWave.w, k = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, d)).y; if (k < .01) discard;
      gl_FragColor = vec4(vec3(1.0, .70, .43) * (.62 + 1.6 * exp(-d * d * 300.)), k * clamp(1.25 - vD * .34, .30, .85)); }`,
  });
}
