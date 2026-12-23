// Tyrannosaurus rex, twelve metres, 3.7 m at the hip. Laid out on the bones of the big museum skeletons: the
// femur 1.31 m, the shin 1.19, the foot bone 0.70, the skull 1.4, hip socket to shoulder socket 2.7.
#pragma once
#include "parts.hpp"

static const float JAW_REST = 0.24f;            // how far the mouth stands open in the rest pose, radians (so that the inside of it can be modelled)
static const float HEAD = 1.07f;                // the head is modelled at 1.4 m and set on a little larger
static const V JAW_AT{3.56f, 3.99f, 0}; static const float HEAD_TURN = -0.12f; static const V SKULL0{0.06f, 0, 0};

// the arm hangs from here on (all its measures, and its bones, are moved by this much), and the toes of the left foot
static const V REX_ARM{0.10f, 0.02f, 0.055f};
struct Toe { V d; float l, r; const char* b; }; static const Toe REX_TOES[3] = {{{0.900f, 0, -0.436f}, 0.75f, 0.104f, "toeAL"}, {{1, 0, 0}, 0.90f, 0.114f, "toeBL"}, {{0.870f, 0, 0.493f}, 0.74f, 0.102f, "toeCL"}};

static const V EYE{0.505f, 0.432f, 0.258f}, EYE_AX = unit({0.36f, 0.05f, 0.93f}); static const float EYE_R = 0.056f;     // the eyeball, in the skull's own space

static void rexHead(Sculpt& S) {
    typedef Sculpt::Opt O;
    // The skull is laid out level: x from the back of the head (0) to the tip of the snout (1.65), y = 0 at the joint of
    // the jaw. Then it is set on the neck, nose a little down. Two thirds of it is muzzle: a deep box with upright walls
    // and a roof that runs almost straight from the brow to the nose, then falls off square.
    S.at(JAW_AT, HEAD_TURN, SKULL0, HEAD);
    S.on("head");
    // braincase and muzzle: x, spine y, up, down, half width, squareness, narrower upward
    S.loft({{-0.04f, 0.30f, 0.20f, 0.22f, 0.26f, 2.2f, 2.2f, 0.1f}, {0.10f, 0.30f, 0.285f, 0.27f, 0.325f, 2.4f, 2.4f, 0.14f}, {0.28f, 0.29f, 0.315f, 0.25f, 0.330f, 2.7f, 2.4f, 0.18f}, {0.46f, 0.28f, 0.310f, 0.25f, 0.288f, 2.9f, 2.6f, 0.20f}, {0.62f, 0.27f, 0.300f, 0.27f, 0.232f, 3.0f, 3.2f, 0.20f},
        {0.80f, 0.26f, 0.296f, 0.275f, 0.200f, 3.0f, 3.8f, 0.17f}, {1.00f, 0.25f, 0.276f, 0.265f, 0.184f, 3.0f, 4.0f, 0.15f}, {1.22f, 0.24f, 0.250f, 0.247f, 0.175f, 3.0f, 4.0f, 0.12f}, {1.40f, 0.23f, 0.222f, 0.232f, 0.166f, 3.4f, 3.4f, 0.08f}, {1.52f, 0.22f, 0.192f, 0.210f, 0.154f, 3.4f, 3.4f, 0.05f}, {1.59f, 0.21f, 0.170f, 0.192f, 0.139f, 3.4f, 3.4f, 0.02f}}, 0.045f);
    S.P.back().capIn = 0.10f * HEAD; S.P.back().cap = 0.045f * HEAD;
    // the cheeks flare: the widest part of the head, low at the back, ending in the corner where the jaw hangs
    S.tube({{0.86f, 0.070f, 0.165f}, {0.68f, 0.058f, 0.205f}, {0.46f, 0.055f, 0.285f}, {0.26f, 0.060f, 0.338f}, {0.10f, 0.085f, 0.352f}, {0.00f, 0.100f, 0.335f}}, {0.025f, 0.050f, 0.072f, 0.082f, 0.082f, 0.070f}, O{.k = 0.08f});
    S.tube({{0.10f, 0.10f, 0.345f}, {0.045f, 0.26f, 0.330f}, {0.05f, 0.42f, 0.285f}}, {0.070f, 0.055f, 0.060f}, O{.k = 0.07f});
    // the muscle that shuts the jaw swells out of the window behind the eye and over the back of the skull
    S.tube({{0.27f, 0.17f, 0.310f}, {0.215f, 0.29f, 0.322f}, {0.19f, 0.39f, 0.290f}}, {0.080f, 0.108f, 0.090f}, O{.k = 0.085f});
    S.tube({{0.32f, 0.47f, 0.225f}, {0.18f, 0.52f, 0.185f}, {0.06f, 0.50f, 0.150f}}, {0.07f, 0.105f, 0.09f}, O{.k = 0.07f});
    // the crest across the back of the head, that the neck pulls on
    S.tubeOver({{0.035f, 0.33f, 0.300f}, {-0.02f, 0.47f, 0.215f}, {-0.045f, 0.545f, 0.10f}, {-0.05f, 0.555f, 0.0f}}, {0.044f, 0.040f, 0.036f, 0.034f}, O{.k = 0.075f});
    // The edge of the upper lip: no roll, only where the wall of the muzzle ends, a little thickened, uneven, drooping past
    // the cheek and down at the corner.
    { const V L[] = {{0.42f, -0.150f, 0.284f}, {0.47f, -0.112f, 0.272f}, {0.55f, -0.072f, 0.250f}, {0.64f, -0.046f, 0.226f}, {0.74f, -0.036f, 0.206f}, {0.86f, -0.034f, 0.192f}, {0.98f, -0.033f, 0.182f}, {1.10f, -0.029f, 0.175f}, {1.22f, -0.020f, 0.168f}, {1.34f, -0.006f, 0.158f}, {1.44f, 0.010f, 0.141f}, {1.522f, 0.024f, 0.108f}, {1.572f, 0.032f, 0.058f}, {1.588f, 0.036f, 0.f}};
      vector<V> q; vector<float> r; for (int i = 0; i < 14; i++) { V v = L[i]; const float w = i > 1 && i < 13 ? 1.f : 0.f; v.y += w * 0.007f * (h01(i, 21, 3) * 2 - 1); q.push_back(v); r.push_back(0.0245f + w * 0.004f * (h01(i, 22, 3) * 2 - 1)); } S.tubeOver(q, r, O{.k = 0.055f}); }
    // the wall of the cheek between the skull and the corner of the mouth
    S.tube({{0.30f, -0.005f, 0.310f}, {0.42f, -0.040f, 0.290f}, {0.54f, -0.030f, 0.258f}}, {0.085f, 0.072f, 0.045f}, O{.k = 0.05f, .flat = 0.5f});
    // the roof of the nose: rough bone, a double row of low knobs that runs from between the eyes to over the nostrils
    for (int i = 0; i < 17; i++) { const float u = i / 16.f, x = 0.62f + 0.76f * u, y = 0.572f - 0.118f * u; const float j = h01(i, 31, 1), j2 = h01(i, 31, 2); S.ball({x, y - 0.020f, 0.030f + 0.030f * (j - 0.5f) + (i % 2 ? 0.020f : -0.012f)}, 0.034f + 0.013f * j2 - 0.006f * u, O{.k = 0.026f}); }
    // the edge between the roof and the wall, from the corner of the eye to the nostril
    S.stroke({{0.74f, 0.510f, 0.176f}, {0.95f, 0.480f, 0.160f}, {1.18f, 0.440f, 0.148f}, {1.36f, 0.400f, 0.138f}}, {0.055f, 0.050f, 0.046f, 0.040f}, {0.014f, 0.013f, 0.010f, 0.004f});
    // the brow: not horns but thickened, pitted bone that grows out of the skull, low, hanging over the eye and dropping toward the nose
    S.tube({{0.82f, 0.462f, 0.162f}, {0.71f, 0.505f, 0.188f}, {0.61f, 0.522f, 0.222f}}, {0.026f, 0.043f, 0.046f}, O{.k = 0.065f});
    S.tube({{0.64f, 0.505f, 0.236f}, {0.53f, 0.522f, 0.268f}, {0.42f, 0.535f, 0.286f}, {0.335f, 0.500f, 0.300f}}, {0.036f, 0.044f, 0.055f, 0.045f}, O{.k = 0.055f});
    for (int i = 0; i < 9; i++) { const float u = i / 8.f, j = h01(i, 33, 1), j2 = h01(i, 33, 2); const V q = u < 0.45f ? mix(V{0.79f, 0.490f, 0.180f}, V{0.61f, 0.550f, 0.236f}, u / 0.45f) : mix(V{0.58f, 0.545f, 0.262f}, V{0.36f, 0.555f, 0.300f}, (u - 0.45f) / 0.55f); S.ball(q + V{0, 0.012f * (j - 0.5f), 0.020f * (j2 - 0.5f)}, 0.019f + 0.010f * j2, O{.k = 0.022f}); }
    // the post of bone behind the eye, and the one before it
    S.tube({{0.345f, 0.44f, 0.300f}, {0.37f, 0.30f, 0.306f}, {0.43f, 0.15f, 0.292f}}, {0.045f, 0.042f, 0.055f}, O{.k = 0.08f});
    S.tube({{0.64f, 0.49f, 0.212f}, {0.665f, 0.36f, 0.216f}, {0.64f, 0.18f, 0.216f}}, {0.040f, 0.036f, 0.044f}, O{.k = 0.085f});
    // ---- pressed in: the long hollow before the eye, the one under it, the windows behind it
    S.stroke({{0.77f, 0.345f, 0.222f}, {0.90f, 0.285f, 0.205f}, {1.06f, 0.215f, 0.190f}}, {0.14f, 0.14f, 0.09f}, {-0.030f, -0.031f, -0.010f});
    S.stroke({{1.12f, 0.265f, 0.180f}, {1.22f, 0.250f, 0.175f}}, {0.075f, 0.065f}, {-0.007f, -0.005f});
    S.stroke({{0.52f, 0.23f, 0.285f}, {0.55f, 0.30f, 0.270f}}, {0.095f, 0.075f}, {-0.014f, -0.008f});
    S.stroke({{0.315f, 0.36f, 0.345f}, {0.330f, 0.24f, 0.350f}, {0.345f, 0.14f, 0.350f}}, {0.050f, 0.055f, 0.050f}, {-0.006f, -0.009f, -0.004f});
    S.stroke({{0.115f, 0.44f, 0.330f}, {0.105f, 0.30f, 0.350f}, {0.13f, 0.17f, 0.355f}}, {0.050f, 0.050f, 0.045f}, {-0.005f, -0.008f, -0.004f});
    // the roots of the teeth show as low ribs in the wall over the lip
    for (int i = 0; i < 9; i++) { const float x = 0.74f + 0.083f * i, j = h01(i, 35, 1); S.stroke({{x, 0.015f, 0.215f - 0.045f * (x - 0.7f)}, {x - 0.012f, 0.085f + 0.03f * j, 0.215f - 0.045f * (x - 0.7f)}}, {0.030f, 0.024f}, {0.0055f + 0.002f * j, 0.f}); }
    // ---- the eye: the flesh of the lids round the ball, slit open; a fold over it and bags under it
    { const V c = EYE, A = EYE_AX, f = unit(cross({0, 1, 0}, A)), u = cross(A, f);            // f: forward along the slit, u: up across it
        const float R = EYE_R, L = R + 0.013f; const auto on = [&](float a, float b, float r) { return c + (A * (std::cos(a) * std::cos(b)) + f * (std::sin(a) * std::cos(b)) + u * std::sin(b)) * r; };       // a point over the ball: a along the slit, b up
        S.ball(c, L, O{.k = 0.035f});
        // (the slit drops toward the nose, and the upper lid is almost straight: that is what makes a stare of it)
        const float tilt = 0.22f; const auto lid = [&](float a, float b) { return on(a, b - tilt * a, L); };
        S.stroke({lid(-1.15f, 0.20f), lid(-0.6f, 0.50f), lid(0.0f, 0.54f), lid(0.6f, 0.46f), lid(1.1f, 0.18f)}, {0.022f}, {0.011f});              // the upper lid, heavy
        S.stroke({lid(-1.25f, -0.10f), lid(-0.6f, -0.62f), lid(0.0f, -0.74f), lid(0.6f, -0.60f), lid(1.15f, -0.15f)}, {0.018f}, {0.006f});
        S.stroke({lid(-1.3f, 0.45f), lid(-0.6f, 0.86f), lid(0.0f, 0.94f), lid(0.6f, 0.84f), lid(1.15f, 0.45f)}, {0.022f}, {-0.008f}, 1);
        // (the bags are pressed into the flesh round the ball, not the ball: further out, wide and shallow)
        const auto bag = [&](float a, float b) { return on(a, b - tilt * a, L + 0.012f); };
        S.stroke({bag(-1.25f, -0.62f), bag(-0.6f, -1.04f), bag(0.0f, -1.14f), bag(0.6f, -1.02f), bag(1.15f, -0.6f)}, {0.012f, 0.024f, 0.026f, 0.024f, 0.012f}, {0.f, -0.006f, -0.007f, -0.006f, 0.f});
        S.tube({lid(-1.02f, 0.0f), lid(-0.55f, 0.03f), lid(0.0f, 0.04f), lid(0.55f, 0.02f), lid(0.98f, -0.02f)}, {0.003f, 0.019f, 0.024f, 0.018f, 0.004f}, O{.k = 0.006f, .op = CUT, .mat = 1, .mt = 0.006f});
    }
    // Nostril: near the front, large, slanted; a round opening whose tail curls back and up, in a raised rim. The rim stands
    // highest behind and above, so that it shows as a dark comma from in front as well as from the side.
    S.stroke({{1.540f, 0.262f, 0.148f}, {1.480f, 0.232f, 0.165f}, {1.410f, 0.262f, 0.168f}, {1.376f, 0.330f, 0.160f}, {1.385f, 0.385f, 0.145f}}, {0.036f, 0.040f, 0.042f, 0.040f, 0.032f}, {0.004f, 0.012f, 0.017f, 0.015f, 0.004f});
    S.tube({{1.500f, 0.284f, 0.132f}, {1.466f, 0.291f, 0.148f}, {1.436f, 0.316f, 0.156f}, {1.420f, 0.352f, 0.152f}}, {0.030f, 0.032f, 0.021f, 0.007f}, O{.k = 0.016f, .op = CUT, .mat = 1, .mt = 0.012f});
    // the ear, a small hole in a fold behind the jaw joint
    S.stroke({{-0.010f, 0.335f, 0.310f}, {-0.025f, 0.275f, 0.320f}, {-0.012f, 0.205f, 0.320f}}, {0.045f}, {0.012f});
    S.tube({{-0.045f, 0.310f, 0.300f}, {-0.055f, 0.275f, 0.305f}, {-0.048f, 0.240f, 0.305f}}, {0.006f, 0.017f, 0.007f}, O{.k = 0.03f, .op = CUT, .mat = 1, .mt = 0.012f});

    // ---- the inside of the upper jaw: the palate hollowed out, the gum the teeth stand in
    { auto& p = S.loft({{0.30f, -0.06f, 0.10f, 0.10f, 0.215f}, {0.50f, -0.065f, 0.115f, 0.13f, 0.196f}, {0.75f, -0.080f, 0.100f, 0.13f, 0.146f}, {1.00f, -0.080f, 0.092f, 0.12f, 0.130f}, {1.25f, -0.068f, 0.088f, 0.12f, 0.118f}, {1.42f, -0.048f, 0.085f, 0.11f, 0.092f}, {1.520f, -0.030f, 0.070f, 0.10f, 0.048f}}, 0.02f); p.op = CUT; p.mat = 2; p.lining = true; }
}

static void rexJaw(Sculpt& S) {
    typedef Sculpt::Opt O;
    // The lower jaw, hinged at the joint and let down. It is narrower than the upper and shuts inside its lip.
    S.at(JAW_AT, HEAD_TURN - JAW_REST, SKULL0, HEAD); S.on("jaw");
    // two deep bars joined at the chin: tall behind, then slim and straight, with a corner under the chin
    S.tubeOver({{0.06f, -0.110f, 0.292f}, {0.26f, -0.185f, 0.292f}, {0.48f, -0.200f, 0.250f}, {0.72f, -0.198f, 0.202f}, {0.98f, -0.190f, 0.174f}, {1.20f, -0.180f, 0.159f}, {1.37f, -0.166f, 0.134f}, {1.465f, -0.154f, 0.084f}, {1.500f, -0.150f, 0.f}}, {0.110f, 0.145f, 0.130f, 0.112f, 0.102f, 0.100f, 0.098f, 0.092f, 0.088f}, O{.k = 0.05f, .flat = 0.52f});
    S.tubeOver({{0.04f, -0.190f, 0.288f}, {0.26f, -0.285f, 0.262f}, {0.50f, -0.300f, 0.205f}, {0.76f, -0.284f, 0.158f}, {1.02f, -0.264f, 0.132f}, {1.24f, -0.252f, 0.112f}, {1.37f, -0.246f, 0.074f}, {1.420f, -0.240f, 0.0f}}, {0.085f, 0.090f, 0.082f, 0.070f, 0.063f, 0.062f, 0.062f, 0.060f}, O{.k = 0.065f});
    // the corner at the back, where the jaw reaches past its joint
    S.tube({{0.14f, -0.150f, 0.318f}, {0.02f, -0.090f, 0.330f}, {-0.075f, -0.050f, 0.310f}}, {0.075f, 0.072f, 0.050f}, O{.k = 0.05f});
    // the edge of the lower lip, thin and uneven
    { const V L[] = {{0.44f, -0.196f, 0.268f}, {0.50f, -0.160f, 0.254f}, {0.58f, -0.126f, 0.234f}, {0.68f, -0.106f, 0.211f}, {0.80f, -0.098f, 0.191f}, {0.93f, -0.096f, 0.177f}, {1.06f, -0.092f, 0.167f}, {1.18f, -0.084f, 0.159f}, {1.30f, -0.071f, 0.147f}, {1.40f, -0.057f, 0.126f}, {1.485f, -0.046f, 0.088f}, {1.535f, -0.040f, 0.040f}, {1.545f, -0.038f, 0.f}};
      vector<V> q; vector<float> r; for (int i = 0; i < 13; i++) { V v = L[i]; const float w = i > 1 && i < 12 ? 1.f : 0.f; v.y += w * 0.006f * (h01(i, 23, 3) * 2 - 1); q.push_back(v); r.push_back(0.0215f + w * 0.004f * (h01(i, 24, 3) * 2 - 1)); } S.tubeOver(q, r, O{.k = 0.045f}); }
    // the ridge of the jawbone, and the hollow above it
    S.stroke({{0.30f, -0.205f, 0.335f}, {0.58f, -0.225f, 0.265f}, {0.86f, -0.215f, 0.215f}, {1.14f, -0.200f, 0.185f}}, {0.05f, 0.05f, 0.04f, 0.035f}, {0.f, 0.008f, 0.006f, 0.f});
    S.stroke({{0.66f, -0.150f, 0.245f}, {0.88f, -0.148f, 0.208f}, {1.12f, -0.138f, 0.186f}, {1.30f, -0.118f, 0.165f}}, {0.030f}, {-0.003f, -0.0055f, -0.005f, -0.002f});
    // floor of the mouth: skin slung between the bars
    S.loft({{0.10f, -0.22f, 0.07f, 0.10f, 0.25f}, {0.40f, -0.27f, 0.07f, 0.085f, 0.21f}, {0.70f, -0.265f, 0.065f, 0.060f, 0.150f}, {1.00f, -0.238f, 0.055f, 0.045f, 0.115f}, {1.26f, -0.215f, 0.050f, 0.040f, 0.085f}, {1.38f, -0.205f, 0.045f, 0.035f, 0.05f}}, 0.05f);
}

static void rexMouth(Sculpt& S) {
    typedef Sculpt::Opt O;
    // the muscle that wraps the back of the lower jaw, and the skin of the cheek from jaw to jaw
    S.at(JAW_AT, HEAD_TURN - JAW_REST * 0.6f, SKULL0, HEAD); S.on("jaw");
    S.tube({{0.34f, -0.165f, 0.276f}, {0.18f, -0.190f, 0.300f}, {0.03f, -0.130f, 0.290f}}, {0.085f, 0.115f, 0.090f}, O{.k = 0.07f});
    S.at(JAW_AT, HEAD_TURN - JAW_REST * 0.5f, SKULL0, HEAD); S.on("head,jaw");
    S.tube({{0.04f, -0.005f, 0.305f}, {0.18f, -0.030f, 0.310f}, {0.30f, -0.050f, 0.295f}}, {0.090f, 0.095f, 0.075f}, O{.k = 0.07f, .flat = 0.6f});
    S.tube({{0.26f, -0.070f, 0.296f}, {0.36f, -0.115f, 0.282f}, {0.45f, -0.150f, 0.266f}}, {0.085f, 0.066f, 0.036f}, O{.k = 0.05f, .flat = 0.5f});
    S.tube({{0.24f, -0.010f, 0.300f}, {0.36f, -0.050f, 0.288f}, {0.44f, -0.085f, 0.272f}}, {0.085f, 0.072f, 0.048f}, O{.k = 0.05f, .flat = 0.5f});
    // creases that run down from the corner of the mouth
    S.stroke({{0.405f, -0.10f, 0.32f}, {0.375f, -0.17f, 0.32f}, {0.385f, -0.24f, 0.30f}}, {0.030f, 0.036f, 0.026f}, {-0.004f, -0.011f, 0.f}, 1);
    S.stroke({{0.33f, -0.07f, 0.34f}, {0.295f, -0.15f, 0.345f}, {0.30f, -0.23f, 0.32f}}, {0.026f, 0.032f, 0.026f}, {0.f, -0.008f, 0.f}, 1);
}

// where the teeth stand, back to front (skull space; the jaw's in the closed position): far enough in that the shut lips
// cover them
static const vector<V> GUM_UP{{0.58f, -0.016f, 0.176f}, {0.76f, -0.003f, 0.146f}, {0.96f, 0.001f, 0.135f}, {1.16f, 0.009f, 0.127f}, {1.34f, 0.028f, 0.111f}, {1.46f, 0.049f, 0.081f}, {1.530f, 0.064f, 0.045f}, {1.545f, 0.067f, 0.f}};
static const vector<V> GUM_LO{{0.60f, -0.146f, 0.172f}, {0.78f, -0.140f, 0.140f}, {0.98f, -0.136f, 0.124f}, {1.18f, -0.126f, 0.110f}, {1.34f, -0.110f, 0.088f}, {1.440f, -0.094f, 0.046f}, {1.460f, -0.090f, 0.f}};

static void rexMouthInside(Sculpt& S) {
    typedef Sculpt::Opt O;
    // the trough of the lower jaw, the throat, then the gums and the tongue put back in
    S.at(JAW_AT, HEAD_TURN - JAW_REST, SKULL0, HEAD); S.on("jaw");
    { auto& p = S.loft({{0.26f, -0.07f, 0.12f, 0.085f, 0.205f}, {0.50f, -0.090f, 0.12f, 0.090f, 0.190f}, {0.75f, -0.095f, 0.11f, 0.085f, 0.152f}, {1.00f, -0.095f, 0.10f, 0.080f, 0.133f}, {1.22f, -0.085f, 0.09f, 0.075f, 0.119f}, {1.39f, -0.070f, 0.08f, 0.065f, 0.085f}, {1.470f, -0.058f, 0.07f, 0.055f, 0.045f}}, 0.02f); p.op = CUT; p.mat = 2; p.lining = true; }
    S.at(JAW_AT, HEAD_TURN - JAW_REST * 0.5f, SKULL0, HEAD);
    { auto& p = S.loft({{0.0f, -0.04f, 0.05f, 0.05f, 0.09f}, {0.15f, -0.04f, 0.08f, 0.08f, 0.15f}, {0.34f, -0.055f, 0.11f, 0.12f, 0.200f}, {0.47f, -0.060f, 0.10f, 0.12f, 0.19f}}, 0.03f); p.op = CUT; p.mat = 2; p.lining = true; }
    S.at(JAW_AT, HEAD_TURN, SKULL0, HEAD); S.on("head");
    S.tubeOver(GUM_UP, {0.028f, 0.031f, 0.032f, 0.031f, 0.029f, 0.028f, 0.028f, 0.028f}, O{.k = 0.016f, .mat = 3, .mt = 0.006f});
    S.at(JAW_AT, HEAD_TURN - JAW_REST, SKULL0, HEAD); S.on("jaw");
    S.tubeOver(GUM_LO, {0.028f, 0.029f, 0.030f, 0.029f, 0.027f, 0.026f, 0.026f}, O{.k = 0.016f, .mat = 3, .mt = 0.01f});
    S.tube({{0.30f, -0.145f, 0.f}, {0.58f, -0.160f, 0.f}, {0.88f, -0.158f, 0.f}, {1.16f, -0.135f, 0.f}}, {0.078f, 0.084f, 0.070f, 0.03f}, O{.k = 0.02f, .flat = 0.55f, .f = {0, 1, 0}, .mat = 4, .mt = 0.012f});
}

// (`far`: 0 for the animal seen close, 1 and 2 with fewer triangles, for further off)
static vector<Part> rexParts(int far = 0) {
    const auto fewer = [&](int n, int least) { return std::max(least, far == 0 ? n : far == 1 ? n / 2 : n / 3); };
    vector<Part> out; Sculpt T;                                     // (only for its transforms)
    const auto dir = [&](V d) { return T.Td(d); };
    // Teeth: the longest a third of the way back along the upper jaw, no two alike, now and then one half grown. The four
    // at the very front are small and stand upright.
    for (int up = 1; up >= 0; up--) {
        T.at(JAW_AT, HEAD_TURN - (up ? 0 : JAW_REST), SKULL0, HEAD); const auto& G = up ? GUM_UP : GUM_LO; const int n = up ? 15 : 14; const float sg = up ? -1.f : 1.f;
        for (int i = 0; i < n; i++) {
            const float u = (i + 0.45f) / n, t = std::pow(u, 0.92f), j = h01(i, up, 7), j2 = h01(i, up, 8), j3 = h01(i, up, 9); V q, tan; along(G, t, q, tan);
            float L = up ? (t < 0.86f ? 0.052f + 0.112f * std::pow(std::sin(3.14159f * std::pow(t / 0.90f, 1.25f)), 0.85f) : 0.072f) : 0.045f + 0.066f * std::pow(std::sin(3.14159f * std::min(1.f, std::pow(t, 0.85f) * 0.97f + 0.02f)), 0.8f);
            L *= 0.70f + 0.52f * j; const bool young = j2 < 0.20f && t < 0.85f; if (young) L *= 0.50f; const float r = cl(0.011f + L * 0.145f, 0.014f, 0.031f) * (young ? 0.8f : 1.f), front = ss(0.8f, 1.f, t);
            const V outw = unit(V{tan.z, 0, -tan.x} * (tan.x > 0 ? -1.f : 1.f)); (void)outw; const V o{front * 0.8f, 0, 1 - front};
            const V d = unit(V{0.10f + 0.22f * front + 0.10f * (j3 - 0.5f), sg, 0} + o * (up ? 0.02f + 0.05f * (j - 0.5f) : 0.f)); const float sunk = 0.030f;
            const V base = q + V{0, sg * 0.022f, 0} - d * sunk;
            out.push_back(horn(T.T(base), dir(d), (L + sunk) * HEAD, r * HEAD, dir(V{-0.30f + 0.10f * front, 0, -0.03f}), dir(V{1, 0, 0}), 1.22f, fewer(7, 3), fewer(10, 4), 0.70f, up ? "head" : "jaw", TOOTH));
        }
    }
    T.at(JAW_AT, HEAD_TURN, SKULL0, HEAD);
    out.push_back(ball(T.T(EYE), EYE_R * HEAD, dir(EYE_AX), 1.25f, fewer(10, 3), fewer(28, 8), "head", EYEBALL));
    // the upper lid, folded away under the brow: it turns down over the eye about a line through the eye's corners
    if (far < 2) out.push_back(lid(T.T(EYE), EYE_R * HEAD * 1.045f, dir(EYE_AX), 0.62f, 2.35f, 1.25f, fewer(9, 4), fewer(18, 8), "lidL"));
    // claws: the toes' are blunt with walking, long as a hand; the fingers' are hooks
    T.at({0, 0, 0});
    struct Cl { V b, d; float L, r, bend; const char* bone; }; vector<Cl> C;
    for (const auto& t : REX_TOES) { const V u = unit(t.d); C.push_back({V{0.47f, 0.098f, 0.46f} + u * (t.l * 0.955f), {u.x, 0.02f, u.z}, t.l * 0.44f, t.r * 0.72f, -0.36f, t.b}); }
    C.push_back({{0.200f, 0.27f, 0.312f}, {-0.05f, -1, -0.2f}, 0.13f, 0.032f, -0.1f, "footL"});
    C.push_back({REX_ARM + V{2.720f, 2.022f, 0.448f}, {0.74f, -0.66f, -0.10f}, 0.150f, 0.027f, -0.45f, "handL"});
    C.push_back({REX_ARM + V{2.722f, 1.985f, 0.592f}, {0.70f, -0.70f, 0.14f}, 0.140f, 0.026f, -0.45f, "handL"});
    for (auto& c : C) { const bool hand = string(c.bone) == "handL"; out.push_back(horn(c.b, c.d, c.L, c.r, hand ? V{-0.45f, -0.12f, 0} : string(c.bone) == "footL" ? V{0.25f, 0, 0} : V{0, c.bend, 0}, cross(unit(c.d), V{0, 1, 0}), hand ? 0.62f : 0.80f, fewer(12, 4), fewer(14, 5), 0.62f, c.bone, CLAW)); }
    return out;
}

// What the skin does over all that: ribs that just show, the edge of the belly basket, folds where it is slack or bends,
// the furrows between one muscle and the next. Drawn on the side of the animal, as if with a loop tool.
static void rexFolds(Sculpt& S) {
    S.at({0, 0, 0}); S.index(); struct L { vector<V> p; vector<float> r, a; int prof; float from; }; vector<L> all;
    const auto line = [&](vector<V> p, vector<float> r, vector<float> a, int prof = 1, float from = 1.15f) { all.push_back({p, r, a, prof, from}); };
    const float A = 0.80f;                                          // (from here in: behind the arm, not on it)
    // ribs: from high on the flank down and back, fading at both ends
    for (int i = 0; i < 8; i++) { const float x = 2.08f - i * 0.175f, j = h01(i, 3, 1) - 0.5f; line({{x, 3.36f, 0}, {x - 0.08f, 3.02f, 0}, {x - 0.06f + j * 0.02f, 2.66f, 0}, {x + 0.05f, 2.30f, 0}}, {0.060f, 0.072f, 0.068f, 0.05f}, {0.f, 0.010f + 0.005f * j, 0.011f + 0.004f * j, 0.f}, 0, i < 3 ? A : 1.15f); }
    // the edge of the belly's basket of bones, and the skin that hangs below it
    line({{2.25f, 2.36f, 0}, {1.85f, 2.20f, 0}, {1.45f, 2.20f, 0}, {1.08f, 2.36f, 0}}, {0.05f, 0.07f, 0.07f, 0.05f}, {0.f, -0.013f, -0.013f, 0.f}, 0, A);
    // Before the thigh: a deep furrow from the hip down to the knee's fold, with the belly tucked in ahead of it, and the
    // slack skin there gathered into two or three more
    line({{0.86f, 3.42f, 0}, {1.06f, 3.10f, 0}, {1.14f, 2.76f, 0}, {1.08f, 2.44f, 0}}, {0.06f, 0.10f, 0.11f, 0.07f}, {0.f, -0.030f, -0.036f, -0.008f}, 0);
    line({{1.09f, 3.02f, 0}, {1.14f, 2.78f, 0}, {1.09f, 2.52f, 0}}, {0.035f, 0.045f, 0.035f}, {0.f, -0.018f, 0.f});
    line({{1.24f, 2.92f, 0}, {1.29f, 2.68f, 0}, {1.22f, 2.44f, 0}}, {0.04f, 0.055f, 0.04f}, {0.f, -0.013f, 0.f});
    line({{1.38f, 2.80f, 0}, {1.42f, 2.60f, 0}, {1.36f, 2.42f, 0}}, {0.035f, 0.045f, 0.03f}, {0.f, -0.008f, 0.f});
    // behind it: where the thigh leaves the root of the tail
    line({{-0.66f, 3.30f, 0}, {-0.70f, 3.02f, 0}, {-0.56f, 2.74f, 0}, {-0.34f, 2.50f, 0}}, {0.06f, 0.09f, 0.09f, 0.06f}, {0.f, -0.024f, -0.030f, -0.006f}, 0);
    line({{-0.88f, 3.18f, 0}, {-0.92f, 2.98f, 0}, {-0.80f, 2.76f, 0}}, {0.035f, 0.05f, 0.035f}, {0.f, -0.010f, 0.f});
    // between the muscles of the thigh itself
    line({{0.52f, 3.26f, 0}, {0.62f, 2.94f, 0}, {0.70f, 2.60f, 0}, {0.74f, 2.28f, 0}}, {0.05f, 0.07f, 0.065f, 0.045f}, {0.f, -0.012f, -0.013f, 0.f}, 0);
    line({{-0.20f, 3.20f, 0}, {-0.12f, 2.86f, 0}, {0.10f, 2.50f, 0}, {0.34f, 2.16f, 0}}, {0.05f, 0.07f, 0.065f, 0.045f}, {0.f, -0.013f, -0.014f, 0.f}, 0);
    // under the crest of the hip
    line({{-0.62f, 3.40f, 0}, {-0.20f, 3.45f, 0}, {0.30f, 3.47f, 0}, {0.72f, 3.40f, 0}}, {0.05f, 0.075f, 0.075f, 0.05f}, {0.f, -0.012f, -0.014f, 0.f}, 0);
    // along the tail: the back's muscle above, the thigh's below, a furrow between them
    line({{-0.95f, 3.30f, 0}, {-1.9f, 3.33f, 0}, {-3.0f, 3.32f, 0}, {-4.2f, 3.34f, 0}, {-5.4f, 3.40f, 0}}, {0.08f, 0.10f, 0.085f, 0.06f, 0.04f}, {-0.004f, -0.022f, -0.017f, -0.009f, 0.f}, 0);
    line({{0.50f, 3.62f, 0}, {1.10f, 3.55f, 0}, {1.70f, 3.52f, 0}, {2.15f, 3.52f, 0}}, {0.06f, 0.09f, 0.09f, 0.05f}, {0.f, -0.013f, -0.012f, 0.f}, 0);
    // folds down the neck, deepest at the throat, no two alike: some long, some short, some running into the next
    for (int i = 0; i < 12; i++) { const float u = (i + 0.7f * (h01(i, 5, 4) - 0.5f)) / 11.f, j = h01(i, 5, 2), l = 0.30f + 0.32f * h01(i, 5, 3); const V a = mix(V{3.44f, 3.98f}, V{2.62f, 3.08f}, u) + V{-0.10f, 0.12f} * (h01(i, 5, 6) - 0.2f), d = unit(V{0.60f + 0.35f * u + 0.16f * (j - 0.5f), -0.80f, 0});
        const V n{d.y, -d.x, 0}; line({a, a + d * (l * 0.35f) + n * (0.03f + 0.02f * j), a + d * (l * 0.7f) + n * (0.035f + 0.02f * j), a + d * l}, {0.030f, 0.046f + 0.022f * j, 0.055f + 0.02f * j, 0.035f}, {0.f, -0.005f - 0.004f * j, -0.0075f - 0.0045f * j, 0.f}); }
    // in front of the shoulder, along the blade, and round the root of the arm
    line({{2.72f, 3.16f, 0}, {2.70f, 2.94f, 0}, {2.72f, 2.70f, 0}}, {0.045f, 0.06f, 0.045f}, {0.f, -0.020f, 0.f});
    line({{1.60f, 3.42f, 0}, {1.88f, 3.27f, 0}, {2.18f, 3.09f, 0}}, {0.06f, 0.08f, 0.06f}, {0.f, -0.008f, 0.f}, 0);
    line({{1.70f, 3.10f, 0}, {1.94f, 2.91f, 0}, {2.14f, 2.74f, 0}}, {0.06f, 0.075f, 0.055f}, {0.f, -0.011f, -0.010f}, 0);
    for (int i = 0; i < 4; i++) { const float o = 0.075f * i, j = h01(i, 6, 2); line({{2.24f - o, 2.86f - 0.02f * i, 0}, {2.17f - o * 1.15f, 2.68f, 0}, {2.16f - o * 1.1f, 2.48f, 0}, {2.22f - o * 0.8f, 2.32f, 0}}, {0.030f, 0.044f - 0.004f * i, 0.042f - 0.004f * i, 0.026f}, {0.f, -0.017f + 0.003f * i - 0.003f * j, -0.016f + 0.003f * i, 0.f}, 1, A); }
    // over, across and behind the knee
    for (int i = 0; i < 5; i++) { const float y = 2.20f - 0.085f * i, j = h01(i, 7, 2); line({{1.04f, y + 0.02f, 0}, {0.90f, y + 0.02f * j, 0}, {0.72f, y - 0.04f, 0}}, {0.030f, 0.042f, 0.030f}, {0.f, -0.008f - 0.003f * j, 0.f}); }
    for (int i = 0; i < 4; i++) { const float y = 2.02f - 0.075f * i, j = h01(i, 8, 2); line({{0.34f - 0.03f * i, y, 0}, {0.45f - 0.03f * i, y + 0.02f, 0}, {0.56f - 0.03f * i, y - 0.01f, 0}}, {0.028f, 0.038f, 0.028f}, {0.f, -0.007f - 0.003f * j, 0.f}); }
    // the muscles of the shank, and the hollow between the shinbone and the great tendon
    line({{0.74f, 1.74f, 0}, {0.56f, 1.42f, 0}, {0.36f, 1.12f, 0}}, {0.04f, 0.05f, 0.035f}, {0.f, -0.013f, 0.f}, 0);
    line({{0.22f, 1.30f, 0}, {0.13f, 1.12f, 0}, {0.085f, 0.98f, 0}}, {0.030f, 0.036f, 0.028f}, {0.f, -0.014f, 0.f}, 0);
    line({{0.10f, 0.80f, 0}, {0.17f, 0.62f, 0}, {0.27f, 0.42f, 0}}, {0.026f, 0.034f, 0.028f}, {0.f, -0.012f, 0.f}, 0);
    for (auto& l : all) S.draw(l.p, l.r, l.a, l.prof, l.from);
    // The spines of the backbone push up through the skin: a row of low bumps from the neck to the end of the tail, no
    // two the same.
    const auto roof = [&](float x) { float y = 5.0f; while (y > 2.5f && S.field({x, y, 0}) > 0) y -= 0.01f; return y; }; vector<std::pair<V, float>> bump;
    for (int i = 0; i < 46; i++) { const float x = 2.45f - 0.19f * i - 0.05f * h01(i, 11, 1); if (x < -6.55f) break; const float t = ss(-1.0f, -6.6f, x), hip = ss(1.2f, 0.5f, x) * ss(-1.2f, -0.5f, x); bump.push_back({{x, roof(x) - 0.004f, 0}, mix(0.020f, 0.010f, t) * (0.7f + 0.6f * h01(i, 11, 2)) * (1 - 0.4f * hip)}); }
    for (auto& b : bump) { const float w = mix(0.095f, 0.050f, ss(-1.f, -6.6f, b.first.x)); S.stroke({b.first + V{-0.022f, 0, 0}, b.first + V{0.022f, 0, 0}}, {w}, {b.second}); }
}

static Sculpt rex() {
    Sculpt S; typedef Sculpt::Opt O;
    // ---- trunk and tail, lofted along the spine: x, y, up, down, half width, squareness above and below, narrower upward.
    // The chest is a deep barrel, deepest over the elbows; the belly climbs from there to the hip. The tail sinks a little
    // behind the hip and lifts again toward its end; it is taller than wide, with flat sides.
    S.on("root,chest,tail1,tail2,tail3,tail4,tail5,tail6");
    S.loft({{-6.84f, 3.520f, 0.050f, 0.048f, 0.042f}, {-6.2f, 3.465f, 0.094f, 0.096f, 0.066f, 2.1f, 2.1f}, {-5.2f, 3.390f, 0.155f, 0.162f, 0.100f, 2.3f, 2.2f}, {-4.2f, 3.330f, 0.225f, 0.235f, 0.146f, 2.4f, 2.2f}, {-3.2f, 3.300f, 0.295f, 0.320f, 0.196f, 2.3f, 2.2f}, {-2.3f, 3.300f, 0.370f, 0.405f, 0.256f, 2.2f, 2.1f}, {-1.5f, 3.310f, 0.435f, 0.490f, 0.306f, 2.1f, 2.f},
        {-0.8f, 3.27f, 0.50f, 0.56f, 0.345f, 2.f, 2.f, 0.05f}, {0.0f, 3.15f, 0.61f, 0.68f, 0.395f, 2.1f, 2.f, 0.08f}, {0.5f, 3.03f, 0.725f, 0.70f, 0.46f, 2.1f, 2.f, 0.14f}, {0.95f, 2.97f, 0.785f, 0.735f, 0.575f, 2.1f, 2.1f, 0.18f}, {1.40f, 2.94f, 0.835f, 0.90f, 0.700f, 2.05f, 2.1f, 0.20f}, {1.85f, 2.94f, 0.885f, 0.99f, 0.745f, 2.f, 2.1f, 0.20f}, {2.25f, 3.01f, 0.880f, 0.92f, 0.680f, 2.f, 2.f, 0.18f}, {2.62f, 3.16f, 0.80f, 0.74f, 0.535f, 1.9f, 1.9f, 0.10f}, {2.92f, 3.32f, 0.60f, 0.50f, 0.37f}, {3.25f, 3.60f, 0.25f, 0.22f, 0.18f}, {3.4f, 3.75f, 0.1f, 0.1f, 0.08f}}, 0.2f);
    S.P.back().cap = 0.05f;
    // neck: an S, thick with muscle at its base and in its middle, drawn in behind the skull so that the head stands off it
    S.on("chest,neck,neck2,neck3");
    S.loft({{1.70f, 3.08f, 0.62f, 0.55f, 0.42f}, {2.25f, 3.24f, 0.72f, 0.60f, 0.47f, 2.1f, 1.9f}, {2.68f, 3.48f, 0.655f, 0.60f, 0.435f, 2.2f, 1.9f}, {2.98f, 3.75f, 0.550f, 0.53f, 0.380f, 2.3f, 1.8f}, {3.24f, 3.98f, 0.405f, 0.43f, 0.290f, 2.4f, 1.8f}, {3.48f, 4.13f, 0.310f, 0.33f, 0.232f, 2.4f, 2.f}, {3.70f, 4.22f, 0.270f, 0.26f, 0.215f, 2.4f, 2.f}}, 0.22f);
    // the great muscles at the back of the neck, two and two, with a furrow between them
    S.tube({{1.75f, 3.55f, 0.18f}, {2.35f, 3.78f, 0.20f}, {2.80f, 4.02f, 0.205f}, {3.12f, 4.21f, 0.180f}, {3.40f, 4.34f, 0.150f}, {3.62f, 4.42f, 0.130f}}, {0.08f, 0.165f, 0.190f, 0.160f, 0.122f, 0.095f}, O{.k = 0.07f});
    S.tube({{2.15f, 3.22f, 0.42f}, {2.62f, 3.54f, 0.405f}, {3.00f, 3.85f, 0.318f}, {3.32f, 4.06f, 0.232f}, {3.56f, 4.17f, 0.205f}}, {0.12f, 0.175f, 0.148f, 0.112f, 0.085f}, O{.k = 0.065f});
    S.tube({{2.50f, 2.84f, 0.36f}, {2.86f, 3.20f, 0.325f}, {3.18f, 3.54f, 0.240f}, {3.44f, 3.80f, 0.200f}}, {0.13f, 0.140f, 0.105f, 0.070f}, O{.k = 0.075f});
    S.stroke({{1.9f, 3.93f, 0.f}, {2.35f, 4.02f, 0.f}, {2.80f, 4.24f, 0.f}, {3.14f, 4.42f, 0.f}, {3.42f, 4.50f, 0.f}}, {0.08f, 0.12f, 0.13f, 0.12f, 0.08f}, {0.f, -0.030f, -0.055f, -0.050f, -0.015f});
    // loose skin under the throat
    S.on("neck,neck2,neck3,head");
    S.tube({{4.02f, 3.62f, 0.f}, {3.74f, 3.56f, 0.f}, {3.48f, 3.44f, 0.f}, {3.24f, 3.20f, 0.f}, {3.02f, 2.88f, 0.f}, {2.78f, 2.58f, 0.f}, {2.45f, 2.38f, 0.f}}, {0.04f, 0.09f, 0.13f, 0.145f, 0.15f, 0.13f, 0.05f}, O{.k = 0.18f, .flat = 0.50f});

    // ---- shoulder girdle: the blade under the skin, the muscle over the joint, the breast
    S.on("chest");
    S.tube({{2.50f, 2.70f, 0.50f}, {2.24f, 2.88f, 0.590f}, {1.88f, 3.11f, 0.615f}, {1.50f, 3.33f, 0.500f}}, {0.180f, 0.175f, 0.135f, 0.100f}, O{.k = 0.15f, .flat = 0.55f});
    S.tube({{2.74f, 2.98f, 0.30f}, {2.62f, 2.80f, 0.45f}, {2.47f, 2.66f, 0.55f}}, {0.14f, 0.165f, 0.13f}, O{.k = 0.09f});                                              // the muscle that swings the arm forward
    S.tube({{2.68f, 2.46f, 0.0f}, {2.60f, 2.50f, 0.22f}, {2.44f, 2.64f, 0.44f}}, {0.21f, 0.20f, 0.15f}, O{.k = 0.14f});
    // the pelvis: the crest of the hip bone, close under the skin; the foot of the pubis low between the legs; the ischium behind
    S.on("root");
    S.tube({{-0.80f, 3.47f, 0.17f}, {-0.35f, 3.585f, 0.245f}, {0.20f, 3.635f, 0.270f}, {0.62f, 3.60f, 0.270f}, {0.90f, 3.48f, 0.255f}}, {0.035f, 0.066f, 0.072f, 0.062f, 0.030f}, O{.k = 0.12f});
    S.tube({{0.30f, 2.6f, 0.0f}, {0.60f, 2.32f, 0.0f}, {0.82f, 2.25f, 0.0f}}, {0.2f, 0.16f, 0.11f}, O{.k = 0.16f});
    S.tube({{0.0f, 2.72f, 0.0f}, {-0.45f, 2.64f, 0.f}, {-0.95f, 2.74f, 0.f}, {-1.5f, 2.90f, 0.f}}, {0.2f, 0.17f, 0.14f, 0.08f}, O{.k = 0.20f});

    // ---- hind leg. Hip (0, 3.05, 0.36), knee (0.72, 1.92, 0.56), ankle (0.12, 0.90, 0.50), ball of the foot (0.46, 0.24, 0.46)
    // the muscle from the tail to the back of the thigh: it hangs under the first third of the tail like a keel to each side
    S.on("root,tail1,tail2,thighL");
    S.tube({{-5.2f, 3.38f, 0.00f}, {-3.9f, 3.235f, 0.075f}, {-2.95f, 3.11f, 0.150f}, {-2.1f, 2.99f, 0.230f}, {-1.3f, 2.89f, 0.315f}, {-0.55f, 2.77f, 0.405f}, {0.10f, 2.54f, 0.47f}}, {0.05f, 0.155f, 0.235f, 0.305f, 0.365f, 0.355f, 0.21f}, O{.k = 0.11f, .flat = 0.72f});
    S.on("root,thighL");
    S.tube({{0.02f, 3.42f, 0.16f}, {0.10f, 3.22f, 0.36f}, {0.18f, 2.90f, 0.515f}, {0.40f, 2.46f, 0.605f}, {0.64f, 2.08f, 0.600f}}, {0.17f, 0.39f, 0.50f, 0.405f, 0.215f}, O{.k = 0.075f, .flat = 0.62f});                     // the great sheet over the outside of the thigh
    S.tube({{0.50f, 3.42f, 0.16f}, {0.72f, 3.20f, 0.355f}, {0.90f, 2.84f, 0.480f}, {0.97f, 2.42f, 0.565f}, {0.89f, 2.06f, 0.580f}}, {0.07f, 0.20f, 0.265f, 0.235f, 0.125f}, O{.k = 0.06f, .flat = 0.78f});                    // its front edge
    S.tube({{-0.52f, 3.38f, 0.14f}, {-0.50f, 3.14f, 0.345f}, {-0.34f, 2.78f, 0.500f}, {0.02f, 2.32f, 0.580f}, {0.32f, 1.96f, 0.575f}, {0.48f, 1.72f, 0.555f}}, {0.05f, 0.185f, 0.275f, 0.255f, 0.170f, 0.09f}, O{.k = 0.06f, .flat = 0.72f});      // the hamstrings
    S.tube({{0.20f, 2.85f, 0.24f}, {0.42f, 2.35f, 0.38f}, {0.62f, 2.0f, 0.50f}}, {0.33f, 0.28f, 0.15f}, O{.k = 0.12f});                                               // the inside of the thigh
    S.on("thighL,root"); S.tube({{0.88f, 2.56f, 0.44f}, {1.10f, 2.50f, 0.40f}, {1.34f, 2.50f, 0.36f}}, {0.13f, 0.10f, 0.05f}, O{.k = 0.12f});            // the fold of skin from the thigh to the belly
    // knee
    S.on("thighL,shinL");
    S.tube({{0.74f, 2.05f, 0.57f}, {0.815f, 1.93f, 0.57f}, {0.82f, 1.79f, 0.560f}}, {0.150f, 0.135f, 0.092f}, O{.k = 0.055f});
    S.on("shinL");
    // shank: the calf high and heavy, drawing in fast to its tendon; the muscle down the front; the bone between
    S.tube({{0.70f, 1.92f, 0.56f}, {0.42f, 1.42f, 0.53f}, {0.13f, 0.93f, 0.50f}}, {0.155f, 0.115f, 0.088f}, O{.k = 0.06f});
    S.tube({{0.56f, 1.97f, 0.565f}, {0.37f, 1.74f, 0.560f}, {0.205f, 1.48f, 0.545f}, {0.085f, 1.22f, 0.520f}}, {0.165f, 0.285f, 0.235f, 0.085f}, O{.k = 0.06f, .flat = 0.84f});
    S.tube({{0.12f, 1.30f, 0.525f}, {0.035f, 1.10f, 0.507f}, {0.002f, 0.93f, 0.50f}}, {0.075f, 0.050f, 0.056f}, O{.k = 0.045f});
    S.tube({{0.22f, 1.34f, 0.525f}, {0.11f, 1.10f, 0.507f}, {0.07f, 0.93f, 0.50f}}, {0.060f, 0.050f, 0.056f}, O{.k = 0.05f});
    S.tube({{0.80f, 1.80f, 0.570f}, {0.665f, 1.52f, 0.565f}, {0.455f, 1.20f, 0.535f}, {0.25f, 0.97f, 0.51f}}, {0.105f, 0.145f, 0.098f, 0.070f}, O{.k = 0.055f});
    // ankle: a hard double knob, and the heel's bone behind; then the long foot bones with their tendons
    S.on("shinL,footL");
    S.tube({{0.140f, 0.905f, 0.432f}, {0.140f, 0.905f, 0.568f}}, {0.090f, 0.090f}, O{.k = 0.08f});
    S.on("footL");
    S.tube({{0.13f, 0.90f, 0.50f}, {0.29f, 0.60f, 0.48f}, {0.44f, 0.32f, 0.46f}}, {0.112f, 0.102f, 0.135f}, O{.k = 0.07f});
    S.tube({{0.13f, 0.88f, 0.45f}, {0.30f, 0.58f, 0.425f}, {0.46f, 0.29f, 0.395f}}, {0.060f, 0.058f, 0.080f}, O{.k = 0.04f}); S.tube({{0.13f, 0.88f, 0.55f}, {0.30f, 0.58f, 0.535f}, {0.46f, 0.29f, 0.525f}}, {0.060f, 0.058f, 0.080f}, O{.k = 0.04f});
    S.tube({{0.09f, 0.80f, 0.495f}, {0.18f, 0.60f, 0.48f}, {0.31f, 0.36f, 0.46f}}, {0.055f, 0.052f, 0.08f}, O{.k = 0.05f});
    S.tube({{0.012f, 0.90f, 0.50f}, {0.085f, 0.62f, 0.48f}, {0.235f, 0.34f, 0.46f}, {0.33f, 0.20f, 0.46f}}, {0.058f, 0.056f, 0.082f, 0.105f}, O{.k = 0.05f});
    // the ball of the foot, spread by the weight on it, and three toes, each a row of pads with a gap between one toe and the next
    S.on("footL,toeL");
    S.tube({{0.36f, 0.170f, 0.46f}, {0.52f, 0.155f, 0.46f}}, {0.165f, 0.145f}, O{.k = 0.06f});
    for (auto& t : REX_TOES) {
        const V b{0.47f, 0, 0.46f}; const auto at = [&](float u, float y, float side = 0) { const V d = unit(t.d); V p = b + d * (t.l * u) + V{-d.z, 0, d.x} * side; p.y = y; return p; }; S.on(string("toeL,") + t.b);
        S.tube({at(0.0f, 0.180f), at(0.22f, 0.160f), at(0.36f, 0.150f), at(0.50f, 0.134f), at(0.66f, 0.126f), at(0.80f, 0.112f), at(0.98f, 0.104f)}, {t.r * 1.10f, t.r * 0.98f, t.r * 1.02f, t.r * 0.84f, t.r * 0.90f, t.r * 0.74f, t.r * 0.70f}, O{.k = 0.035f});
        S.on(t.b);
        S.ball(at(0.35f, 0.082f), t.r * 1.00f, O{.k = 0.035f}); S.ball(at(0.65f, 0.074f), t.r * 0.90f, O{.k = 0.030f}); S.ball(at(0.91f, 0.066f), t.r * 0.76f, O{.k = 0.028f});
        S.ball(at(0.50f, 0.186f), t.r * 0.50f, O{.k = 0.05f}); S.ball(at(0.80f, 0.156f), t.r * 0.46f, O{.k = 0.04f});            // knuckles
        S.stroke({at(0.50f, 0.17f, t.r), at(0.50f, 0.06f, t.r * 0.95f)}, {0.028f}, {-0.012f}); S.stroke({at(0.50f, 0.17f, -t.r), at(0.50f, 0.06f, -t.r * 0.95f)}, {0.028f}, {-0.012f});            // the nip between two pads
        S.stroke({at(0.79f, 0.15f, t.r * 0.85f), at(0.79f, 0.05f, t.r * 0.8f)}, {0.024f}, {-0.011f}); S.stroke({at(0.79f, 0.15f, -t.r * 0.85f), at(0.79f, 0.05f, -t.r * 0.8f)}, {0.024f}, {-0.011f});
        S.stroke({at(0.965f, 0.165f, t.r * 0.5f), at(0.985f, 0.185f, 0), at(0.965f, 0.165f, -t.r * 0.5f)}, {0.022f}, {0.010f});              // the cuff the claw grows out of
    }
    S.on("footL"); S.tube({{0.27f, 0.46f, 0.39f}, {0.20f, 0.34f, 0.335f}, {0.20f, 0.25f, 0.305f}}, {0.052f, 0.044f, 0.034f}, O{.k = 0.04f});

    // ---- the arm: no longer than a man's leg, but thick as his waist at the top; two fingers
    { const V a = REX_ARM; const auto m = [&](std::initializer_list<V> v) { vector<V> o; for (auto& q : v) o.push_back(q + a); return o; };
      S.on("chest,armL"); S.tube(m({{2.36f, 2.84f, 0.45f}, {2.37f, 2.70f, 0.54f}}), {0.185f, 0.175f}, O{.k = 0.07f});
      S.on("armL"); S.tube(m({{2.38f, 2.74f, 0.535f}, {2.34f, 2.57f, 0.585f}, {2.25f, 2.40f, 0.590f}}), {0.165f, 0.182f, 0.112f}, O{.k = 0.045f});
      S.tube(m({{2.30f, 2.70f, 0.600f}, {2.235f, 2.55f, 0.622f}, {2.185f, 2.41f, 0.600f}}), {0.075f, 0.098f, 0.058f}, O{.k = 0.035f});                          // the muscle at the back of it
      S.on("armL,foreL"); S.ball(V{2.190f, 2.355f, 0.590f} + a, 0.074f, O{.k = 0.03f});                                                                                       // the elbow's point
      S.on("foreL"); S.tube(m({{2.215f, 2.375f, 0.590f}, {2.315f, 2.300f, 0.570f}, {2.455f, 2.200f, 0.535f}}), {0.100f, 0.122f, 0.072f}, O{.k = 0.03f});
      S.on("foreL,handL"); S.tube(m({{2.462f, 2.196f, 0.500f}, {2.462f, 2.196f, 0.566f}}), {0.050f, 0.050f}, O{.k = 0.025f});                                         // the wrist
      // the hand: two long bones under the skin with a hollow between them, the stump of a third, two fingers of two joints
      S.on("handL");
      S.tube(m({{2.47f, 2.190f, 0.510f}, {2.545f, 2.140f, 0.498f}, {2.600f, 2.105f, 0.484f}}), {0.046f, 0.040f, 0.045f}, O{.k = 0.022f}); S.tube(m({{2.47f, 2.186f, 0.552f}, {2.550f, 2.125f, 0.562f}, {2.605f, 2.082f, 0.572f}}), {0.045f, 0.039f, 0.044f}, O{.k = 0.022f});
      S.tube(m({{2.46f, 2.185f, 0.588f}, {2.520f, 2.140f, 0.605f}}), {0.030f, 0.020f}, O{.k = 0.02f});
      S.tube(m({{2.605f, 2.102f, 0.482f}, {2.655f, 2.075f, 0.465f}, {2.690f, 2.048f, 0.455f}, {2.725f, 2.018f, 0.447f}}), {0.038f, 0.030f, 0.0345f, 0.026f}, O{.k = 0.012f});
      S.tube(m({{2.610f, 2.078f, 0.574f}, {2.660f, 2.046f, 0.584f}, {2.695f, 2.015f, 0.589f}, {2.727f, 1.982f, 0.592f}}), {0.037f, 0.029f, 0.0335f, 0.025f}, O{.k = 0.012f});
      S.stroke(m({{2.50f, 2.215f, 0.532f}, {2.60f, 2.150f, 0.530f}}), {0.026f}, {-0.012f, -0.016f});
      for (int f = 0; f < 2; f++) { const V k0 = f ? V{2.607f, 2.120f, 0.574f} : V{2.602f, 2.146f, 0.484f}, k1 = f ? V{2.698f, 2.046f, 0.590f} : V{2.693f, 2.080f, 0.455f}; S.ball(k0 + a - V{0, 0.018f, 0}, 0.024f, O{.k = 0.02f}); S.ball(k1 + a - V{0, 0.014f, 0}, 0.018f, O{.k = 0.016f}); } }

    rexHead(S); rexJaw(S); rexMouth(S); rexMouthInside(S);
    S.at({0, 0, 0}); rexFolds(S);
    return S;
}
