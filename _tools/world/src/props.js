// The fixed furniture of the places: the stone keyboard, the balloons, the
// crater's lava and smoke, the outpost tower, the camp. Two of them are readouts
// of something real (see README): smoke only while the games portal answers, a
// fire that burns by how recently the site was committed to. What moves and
// acts at each stop lives in scenes.js.
import * as THREE from 'three/webgpu';
import { attribute, uniform, texture, vec2, vec3, vec4, float, mix, normalize, dot, pow, sin, cos, length, fract, positionLocal, uv } from 'three/tsl';
import { smoothstep, time } from './tsl.js';
import { mulberry32 } from './noise.js';
import { SITES, VOLCANO } from './island.js';
import { surfaces } from './kit.js';
import { createLava } from './lava.js';
import { createBalloons } from './balloons.js';
import { createKeyboard } from './keyboard.js';
import { createOutpost } from './outpost.js';
import { createCamp } from './camp.js';

const col = (h) => { const c = new THREE.Color(h); return vec3(c.r, c.g, c.b); };

export function createProps({ island, places, quality, atmosphere, terrain, noiseTex, rockTex, kit = null, skyLights = null }) {
    const group = new THREE.Group(); group.name = 'props';
    const surf = surfaces(kit, rockTex);
    const rnd = mulberry32(31337);
    const updates = [];
    const uCamRight = uniform(new THREE.Vector3(1, 0, 0)), uCamUp = uniform(new THREE.Vector3(0, 1, 0));
    const clear = [];       // [x, z, r] kept free of plants
    let lavaAt = null;      // the middle of the lava lake, for whatever flies over it

    const ground = (x, z) => island.heightAt(x, z);

    // ---- particles: camera-facing puffs that rise, drift and fade ------------------
    const puffs = ({ count, origin, height, spread, drift, size0, size1, life, colorA, colorB, glow = 0, underglow = null, opacity = 0.6, amount, flame = false }) => {
        const geo = new THREE.InstancedBufferGeometry();
        const q = new THREE.PlaneGeometry(1, 1);
        geo.index = q.index; geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv);
        const seeds = new Float32Array(count * 4); for (let i = 0; i < count * 4; i++) seeds[i] = rnd();
        geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
        geo.instanceCount = count;
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(...origin), height * 2 + 200);
        const s = attribute('seed', 'vec4');
        const age = fract(time.div(life).add(s.x));
        const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
        const o = vec3(...origin);
        const rise = pow(age, 0.8).mul(height);
        const wob = vec3(sin(time.mul(0.31).add(s.y.mul(40))), 0, cos(time.mul(0.27).add(s.z.mul(40)))).mul(spread).mul(age.add(0.25));
        const centre = o.add(vec3(s.y.sub(0.5).mul(spread), rise, s.z.sub(0.5).mul(spread))).add(wob).add(vec3(drift[0], 0, drift[1]).mul(pow(age, 1.4)));
        const size = mix(float(size0), float(size1), age).mul(s.w.mul(0.6).add(0.7));
        m.positionNode = centre.add(uCamRight.mul(positionLocal.x.mul(size))).add(uCamUp.mul(positionLocal.y.mul(size)));
        const r = length(uv().sub(0.5)).mul(2.0);
        const body = texture(noiseTex, uv().mul(0.55).add(s.xy).add(vec2(0, time.mul(0.02)))).r;
        const a = smoothstep(1.0, 0.25, r.add(body.sub(0.5).mul(0.7))).mul(smoothstep(0.98, 0.7, r)).mul(smoothstep(0.0, 0.12, age)).mul(smoothstep(1.0, 0.55, age));
        const lit = mix(col(colorA), col(colorB), smoothstep(0.0, 0.55, age).mul(uv().y.mul(0.6).add(0.4)));
        // sunlit on the side facing the sun (the sprite's own left-to-right stands in for depth), sky-lit elsewhere
        const side = dot(normalize(uCamRight.mul(uv().x.sub(0.5)).add(uCamUp.mul(uv().y.sub(0.5)))), atmosphere.uSunDir).mul(0.5).add(0.5);
        let c = lit.mul(atmosphere.uSunColor.mul(mix(0.02, 0.34, side.mul(side))).add(atmosphere.skyLookup(vec3(0, 1, 0)).mul(1.1))).add(col(colorA).mul(glow).mul(smoothstep(0.5, 0.0, age)));
        if (underglow) c = c.add(col(underglow).mul(smoothstep(0.16, 0.0, age)).mul(float(1).sub(uv().y)).mul(amount).mul(3.2));
        m.colorNode = c;
        if (flame) { m.colorNode = mix(col(colorA), col(colorB), smoothstep(0.1, 0.8, age)).mul(glow).mul(a).mul(amount); m.blending = THREE.AdditiveBlending; m.fog = false; }
        m.opacityNode = flame ? float(1) : a.mul(opacity).mul(amount);
        m.fog = true;
        const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = 20;
        group.add(mesh);
        return mesh;
    };

    // ==== stone keyboard ===========================================================
    const keyboard = createKeyboard({ island, terrain, atmosphere, quality, surf, noiseTex, clear });
    group.add(keyboard.group); updates.push(keyboard.update);
    const pressKey = keyboard.press;

    // ==== balloons over the sea cliffs =============================================
    const flock = createBalloons({ island, places, quality, atmosphere }), balloons = flock.list;
    group.add(flock.group); updates.push(flock.update);
    // pop the balloon under a ray; returns true when one burst
    const ray = new THREE.Raycaster();
    const pop = (ndcX, ndcY, camera) => {
        ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
        let best = null, bd = 1e9;
        for (const b of balloons) { if (!b.alive) continue; const d = ray.ray.distanceToPoint(b.mesh.position); const along = b.mesh.position.clone().sub(ray.ray.origin).dot(ray.ray.direction); if (d < b.r * 1.5 && along > 0 && along < bd) { bd = along; best = b; } }
        if (!best) return false;
        flock.burst(best);
        return true;
    };

    // ==== volcano: lava in the crater, smoke above =================================
    const uActivity = uniform(0.35);         // 0.35 at rest; 1 while the games portal answers
    {
        const lake = createLava({ island, terrain, quality, surf, noiseTex, uActivity, skyLights });
        group.add(lake.group); updates.push(lake.update); lavaAt = lake.at;
        const y = lake.at.y;
        clear.push([VOLCANO.x, VOLCANO.z, 56]);
        puffs({ count: 70, origin: [VOLCANO.x - 6, y + 1, VOLCANO.z + 4], height: 120, spread: 13, drift: [26, 10], size0: 5, size1: 30, life: 15, colorA: '#4f4743', colorB: '#8f8983', glow: 0, underglow: '#ff5a1a', opacity: 0.42, amount: uActivity.mul(0.7).add(0.3) });
        const top = ground(VOLCANO.x, VOLCANO.z) + 8;
        puffs({ count: quality.post > 0 ? 110 : 40, origin: [VOLCANO.x, top, VOLCANO.z], height: 430, spread: 30, drift: [430, 170], size0: 34, size1: 210, life: 58, colorA: '#6d635c', colorB: '#a8a39c', glow: 0, underglow: '#ff6a2a', opacity: 0.62, amount: uActivity.mul(0.85).add(0.15) });
    }

    // ==== ranger outpost ===========================================================
    {
        const s = SITES.mac, hut = createOutpost({ x: s.x, z: s.z, ground, surf, noiseTex, terrain, atmosphere, fine: quality.post });
        group.add(hut.group, hut.bank); updates.push(hut.update); clear.push([s.x, s.z, 6]);
    }

    // ==== base camp ================================================================
    const uFire = uniform(0.7);              // 0.25 embers .. 1 freshly fed
    {
        const s = SITES.contact, pl = places.find((p) => p.id === 'contact'), dx = s.x - pl.cam[0], dz = s.z - pl.cam[2], l = Math.hypot(dx, dz) || 1;
        const camp = createCamp({ x: s.x, z: s.z, look: [dx / l, dz / l], ground, surf, kit, noiseTex, terrain, amount: uFire, quality });
        group.add(camp.group); updates.push(camp.update); clear.push(...camp.clear);
        puffs({ count: 18, origin: [s.x, ground(s.x, s.z) + 1.6, s.z], height: 22, spread: 0.6, drift: [16, 6], size0: 0.4, size1: 2.6, life: 9, colorA: '#55524e', colorB: '#7d7a75', glow: 0, opacity: 0.07, amount: uFire });
    }

    const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
    const update = (t, dt, camera) => {
        camera.matrixWorld.extractBasis(_r, _u, _f);
        uCamRight.value.copy(_r); uCamUp.value.copy(_u);
        for (const f of updates) f(t, dt);
    };

    return {
        group, update, clear, balloons, pressKey, pop, uActivity, uFire, lava: lavaAt,
        setActivity(v) { uActivity.value = v; }, setFire(v) { uFire.value = v; },
        balloonsLeft() { return balloons.filter((b) => b.alive).length; },
    };
}
