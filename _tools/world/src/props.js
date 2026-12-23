// The fixed furniture of the places: the stone keyboard, the balloons, the
// crater's lava and smoke, the outpost tower, the camp. Two of them are readouts
// of something real (see README): smoke only while the games portal answers, a
// fire that burns by how recently the site was committed to. What moves and
// acts at each stop lives in scenes.js.
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { SITES, VOLCANO } from './island.js';
import { createPlume } from './plume.js';
import { surfaces } from './kit.js';
import { createLava } from './lava.js';
import { createBalloons } from './balloons.js';
import { createKeyboard } from './keyboard.js';
import { createOutpost } from './outpost.js';
import { createCamp } from './camp.js';

export function createProps({ island, places, quality, atmosphere, terrain, noiseTex, rockTex, kit = null, flame = null, skyLights = null }) {
    const group = new THREE.Group(); group.name = 'props';
    const surf = surfaces(kit, rockTex);
    const updates = [];
    const clear = [];       // [x, z, r] kept free of plants
    const hot = [];         // columns of hot air, which bend what is seen through them (see post.js)
    const stands = [];      // [x, z, r] what the merged things take up on the ground: each is one mesh, and the box round one of those is no footprint
    let lavaAt = null;      // the middle of the lava lake, for whatever flies over it

    const ground = (x, z) => island.heightAt(x, z);

    // ==== stone keyboard ===========================================================
    const keyboard = createKeyboard({ island, terrain, atmosphere, quality, surf, noiseTex, clear });
    group.add(keyboard.group); updates.push(keyboard.update); stands.push(...keyboard.stands);
    const pressKey = keyboard.press;

    // ==== balloons over the sea cliffs =============================================
    const flock = createBalloons({ island, places, quality, atmosphere, noiseTex }), balloons = flock.list;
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
        const lake = createLava({ island, terrain, quality, surf, noiseTex, uActivity, skyLights, sunDir: atmosphere.sunDir });
        group.add(lake.group); updates.push(lake.update); lavaAt = lake.at;
        const y = lake.at.y;
        clear.push([VOLCANO.x, VOLCANO.z, 56]);
        group.add(createPlume({ atmosphere, quality, at: { x: VOLCANO.x, y, z: VOLCANO.z }, rim: VOLCANO.top - y, activity: uActivity }));
    }

    // ==== ranger outpost ===========================================================
    {
        const s = SITES.mac, hut = createOutpost({ x: s.x, z: s.z, ground, surf, noiseTex, terrain, atmosphere, fine: quality.post });
        group.add(hut.group, hut.bank); updates.push(hut.update); clear.push([s.x, s.z, 6]); stands.push(...hut.stands);
    }

    // ==== base camp ================================================================
    const uFire = uniform(0.7);              // 0.25 embers .. 1 freshly fed
    {
        const s = SITES.contact, pl = places.find((p) => p.id === 'contact'), dx = s.x - pl.cam[0], dz = s.z - pl.cam[2], l = Math.hypot(dx, dz) || 1;
        const camp = createCamp({ x: s.x, z: s.z, look: [dx / l, dz / l], atmosphere, ground, surf, kit, flame, noiseTex, terrain, amount: uFire, quality });
        group.add(camp.group); updates.push(camp.update); clear.push(...camp.clear); stands.push(...camp.stands); hot.push(camp.hot);
    }

    const update = (t, dt, camera) => { for (const f of updates) f(t, dt, camera); };

    return {
        group, update, clear, stands, hot, balloons, pressKey, pop, uActivity, uFire, lava: lavaAt,
        setActivity(v) { uActivity.value = v; }, setFire(v) { uFire.value = v; },
        balloonsLeft() { return balloons.filter((b) => b.alive).length; },
    };
}
