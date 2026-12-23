// Detail tiers. One world, built with less in it on smaller machines.
//   ultra  desktop GPUs, WebGPU
//   high   laptops / integrated GPUs
//   medium recent phones and tablets
//   low    everything else that still gets the live world
export const TIERS = {
    ultra: {
        name: 'ultra', islandN: 1024, clipN: 256, clipLevels: 8, clipCell: 0.5, clipShadowTo: 3,
        skyW: 128, skyH: 96, texSize: 512, maxDpr: 2, maxPixels: 2560 * 1440 * 1.15, msaa: 4, taa: 1,
        shadowSize: 3072, cascades: 3, shadowFar: 320, shadowTaps: 6, shadowEvery: [1, 2, 4], treeShadows: 1, flora: 1, fauna: 1, post: 3, photo: 768, plants: 1, ground: 1024, rocks: 512, cliffs: 1,
        light: { waves: 512, aniso: 8, dapple: 1, caustics: 2 }, sea: { size: 256, waves: 64, twice: true, grid: [1.04, 200], mirror: 30 }, clouds: { direct: 1, noise: 128, steps: 80, sun: 4, above: 44, mapW: 1024, mapH: 256, mapSteps: 40, mapSun: 3, mapFine: false, strips: 4 }, shafts: 22, shaftRes: 0.4, ao: 9, touchSun: 10, gi: 12, dof: 1, blades: 1, motes: 7000,
    },
    high: {
        name: 'high', islandN: 1024, clipN: 192, clipLevels: 8, clipCell: 0.5, clipShadowTo: 3,
        skyW: 128, skyH: 96, texSize: 512, maxDpr: 1.5, maxPixels: 2560 * 1440, msaa: 4, taa: 0.72,
        shadowSize: 2048, cascades: 3, shadowFar: 220, shadowTaps: 5, shadowEvery: [1, 2, 4], treeShadows: 1, flora: 0.6, fauna: 1, post: 2, photo: 768, plants: 1, ground: 1024, rocks: 512, cliffs: 1,
        light: { waves: 512, aniso: 8, dapple: 1, caustics: 2 }, sea: { size: 256, waves: 64, twice: true, grid: [1.055, 144], mirror: 20 }, clouds: { direct: 1, noise: 128, steps: 58, sun: 3, above: 34, mapW: 1024, mapH: 256, mapSteps: 36, mapSun: 3, mapFine: false, strips: 8 }, shafts: 14, shaftRes: 0.34, ao: 6, touchSun: 8, dof: 1, blades: 0.6, motes: 4000,
    },
    medium: {
        name: 'medium', islandN: 768, clipN: 128, clipLevels: 8, clipCell: 0.75, clipShadowTo: 3,
        skyW: 96, skyH: 64, texSize: 256, maxDpr: 2.6, maxPixels: 1280 * 720 * 2.4, msaa: 1, taa: 0.7, sharp: 0.65,
        shadowSize: 2048, cascades: 2, shadowFar: 200, shadowTaps: 4, shadowEvery: [2, 4], flora: 0.33, fauna: 0.7, post: 1, photo: 384, plants: 0.5, ground: 512, rocks: 256, cliffs: 1.8,
        light: { waves: 256, aniso: 4, dapple: 1, caustics: 1, waveEvery: 2 }, sea: { size: 128, waves: 32, every: 2, twice: false, grid: null, mirror: 7 }, clouds: { direct: 0, above: 24, noise: 96, mapW: 2048, mapH: 512, mapSteps: 48, mapSun: 3, mapFine: true, strips: 64 }, shafts: 8, shaftRes: 0.25, ao: 0, dof: 0, blades: 0.3, motes: 1500,
    },
    low: {
        name: 'low', islandN: 512, clipN: 96, clipLevels: 8, clipCell: 1, clipShadowTo: 2,
        skyW: 96, skyH: 64, texSize: 256, maxDpr: 1, maxPixels: 960 * 540 * 1.2, msaa: 1,
        shadowSize: 1024, cascades: 1, shadowFar: 160, flora: 0.16, fauna: 0.5, post: 0, photo: 0, plants: 0, ground: 0, rocks: 0, cliffs: 0,
        light: { waves: 256, aniso: 1, dapple: 1, caustics: 1, waveEvery: 2 }, sea: { size: 128, waves: 32, every: 2, twice: false, grid: null, mirror: 0 }, clouds: { direct: 0, above: 18, noise: 64, mapW: 1536, mapH: 384, mapSteps: 40, mapSun: 3, mapFine: true, strips: 128 }, shafts: 0, ao: 0, dof: 0, blades: 0.08, motes: 0,
    },
};
export const ORDER = ['low', 'medium', 'high', 'ultra'];
