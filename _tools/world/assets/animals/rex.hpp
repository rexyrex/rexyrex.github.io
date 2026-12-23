// Tyrannosaurus rex, twelve metres, 3.7 m at the hip. Laid out on the bones of the big museum skeletons: the
// femur 1.31 m, the shin 1.19, the foot bone 0.70, the skull 1.4, hip socket to shoulder socket 2.7.
#pragma once
#include "parts.hpp"

static const float JAW_REST = 0.24f;            // how far the mouth stands open in the rest pose, radians (so that the inside of it can be modelled)
static const float HEAD = 1.07f;                // the head is modelled at 1.4 m and set on a little larger
static const V JAW_AT{3.56f, 3.99f, 0}; static const float HEAD_TURN = -0.12f; static const V SKULL0{0.06f, 0, 0};

static const V EYE{0.505f, 0.432f, 0.258f}, EYE_AX = unit({0.36f, 0.05f, 0.93f}); static const float EYE_R = 0.056f;     // the eyeball, in the skull's own space

static void rexHead(Sculpt& S) {
    typedef Sculpt::Opt O;
    // The skull is laid out level: x from the back of the head (0) to the tip of the snout (1.42), y = 0 at the joint of
    // the jaw. Then it is set on the neck, nose a little down.
    S.at(JAW_AT, HEAD_TURN, SKULL0, HEAD);
    S.on("head");
    // braincase and snout: x, spine y, up, down, half width, squareness, narrower upward
    S.loft({{-0.05f, 0.33f, 0.22f, 0.26f, 0.26f, 2.2f, 2.2f, 0.1f}, {0.10f, 0.31f, 0.29f, 0.29f, 0.32f, 2.4f, 2.3f, 0.12f}, {0.28f, 0.29f, 0.335f, 0.25f, 0.335f, 2.6f, 2.4f, 0.18f}, {0.46f, 0.28f, 0.335f, 0.25f, 0.300f, 2.7f, 2.6f, 0.20f}, {0.62f, 0.27f, 0.325f, 0.27f, 0.240f, 2.6f, 3.0f, 0.22f},
        {0.80f, 0.25f, 0.300f, 0.275f, 0.204f, 2.5f, 3.2f, 0.22f}, {1.00f, 0.225f, 0.275f, 0.255f, 0.184f, 2.4f, 3.1f, 0.2f}, {1.15f, 0.208f, 0.243f, 0.220f, 0.166f, 2.3f, 2.8f, 0.16f}, {1.25f, 0.196f, 0.216f, 0.190f, 0.153f, 2.3f, 2.5f, 0.1f}, {1.32f, 0.186f, 0.188f, 0.177f, 0.139f, 2.2f, 2.2f}, {1.38f, 0.176f, 0.163f, 0.160f, 0.122f, 2.1f, 2.1f}}, 0.05f);
    S.P.back().capIn = 0.13f * HEAD; S.P.back().cap = 0.052f * HEAD;
    // the cheeks flare: jugal and quadratojugal, the widest part of the head, low at the back
    S.tube({{0.60f, 0.10f, 0.225f}, {0.42f, 0.11f, 0.295f}, {0.22f, 0.14f, 0.335f}, {0.08f, 0.18f, 0.325f}}, {0.055f, 0.085f, 0.11f, 0.10f}, O{.k = 0.10f});
    // the muscle that shuts the jaw swells out of the window behind the eye and over the back of the skull
    S.tube({{0.34f, 0.33f, 0.275f}, {0.21f, 0.42f, 0.275f}, {0.09f, 0.50f, 0.20f}}, {0.08f, 0.13f, 0.11f}, O{.k = 0.08f});
    S.tube({{0.12f, 0.30f, 0.30f}, {0.02f, 0.42f, 0.24f}}, {0.10f, 0.11f}, O{.k = 0.09f});
    // upper lip: a soft roll that hangs over the tooth row
    S.tubeOver({{0.42f, -0.092f, 0.272f}, {0.52f, -0.066f, 0.254f}, {0.64f, -0.042f, 0.230f}, {0.80f, -0.036f, 0.205f}, {0.96f, -0.036f, 0.186f}, {1.12f, -0.020f, 0.165f}, {1.25f, 0.012f, 0.136f}, {1.350f, 0.042f, 0.088f}, {1.390f, 0.054f, 0.0f}}, {0.034f, 0.038f, 0.040f, 0.041f, 0.041f, 0.039f, 0.036f, 0.033f, 0.032f}, O{.k = 0.075f});
    // the wall of the cheek between the skull and the back of that lip
    S.tube({{0.33f, 0.055f, 0.290f}, {0.45f, 0.018f, 0.270f}, {0.58f, -0.002f, 0.243f}}, {0.075f, 0.066f, 0.045f}, O{.k = 0.05f, .flat = 0.5f});
    // roof ridge along the nose, rough: a row of knobs
    for (int i = 0; i < 12; i++) { const float u = i / 11.f, x = 0.60f + 0.60f * u, y = 0.592f - 0.050f * u - 0.105f * u * u; S.ball({x, y - 0.022f, 0.024f * (1 - 0.3f * u) * (i % 2 ? 1.f : 0.4f)}, 0.052f - 0.012f * u + 0.009f * ((i * 7) % 3 - 1), O{.k = 0.032f}); }
    // the boss in front of the eye (lacrimal), the bigger one over and behind it (postorbital), and the brow between
    S.tube({{0.80f, 0.495f, 0.135f}, {0.68f, 0.560f, 0.178f}, {0.57f, 0.566f, 0.222f}}, {0.032f, 0.060f, 0.056f}, O{.k = 0.055f});
    S.tube({{0.63f, 0.526f, 0.232f}, {0.51f, 0.527f, 0.274f}, {0.42f, 0.530f, 0.298f}}, {0.046f, 0.050f, 0.056f}, O{.k = 0.05f});
    S.tube({{0.47f, 0.540f, 0.265f}, {0.38f, 0.520f, 0.296f}, {0.335f, 0.445f, 0.312f}}, {0.062f, 0.078f, 0.052f}, O{.k = 0.08f});
    // the skull behind the eye, and the cheekbone under it
    S.tube({{0.345f, 0.45f, 0.300f}, {0.37f, 0.32f, 0.305f}, {0.42f, 0.20f, 0.295f}}, {0.055f, 0.052f, 0.06f}, O{.k = 0.08f});
    S.tube({{0.62f, 0.52f, 0.205f}, {0.645f, 0.40f, 0.222f}, {0.62f, 0.26f, 0.225f}}, {0.045f, 0.040f, 0.045f}, O{.k = 0.08f});
    // ---- pressed in: the long hollow before the eye, the one under it, the window behind it, the line above the lip
    S.stroke({{0.72f, 0.37f, 0.235f}, {0.86f, 0.30f, 0.215f}, {1.00f, 0.235f, 0.20f}}, {0.13f, 0.14f, 0.08f}, {-0.030f, -0.034f, -0.014f});
    S.stroke({{0.50f, 0.25f, 0.30f}, {0.53f, 0.31f, 0.28f}}, {0.09f, 0.07f}, {-0.02f, -0.012f});
    S.stroke({{0.27f, 0.25f, 0.37f}, {0.28f, 0.36f, 0.35f}}, {0.11f, 0.11f}, {-0.016f, -0.014f});
    S.stroke({{0.62f, 0.10f, 0.26f}, {0.86f, 0.050f, 0.225f}, {1.05f, 0.060f, 0.20f}, {1.22f, 0.105f, 0.165f}}, {0.045f, 0.045f, 0.045f, 0.04f}, {-0.003f, -0.005f, -0.005f, -0.003f});
    // the edge of the hollow stands up a little; the bone under the skin of the snout
    S.stroke({{0.70f, 0.495f, 0.20f}, {0.86f, 0.445f, 0.19f}, {1.02f, 0.375f, 0.185f}, {1.12f, 0.31f, 0.180f}}, {0.055f}, {0.010f});
    // ---- the eye: the flesh of the lids round the ball, slit open; a fold over it and bags under it
    { const V c = EYE, A = EYE_AX, f = unit(cross({0, 1, 0}, A)), u = cross(A, f);            // f: forward along the slit, u: up across it
        const float R = EYE_R, L = R + 0.013f; const auto on = [&](float a, float b, float r) { return c + (A * (std::cos(a) * std::cos(b)) + f * (std::sin(a) * std::cos(b)) + u * std::sin(b)) * r; };       // a point over the ball: a along the slit, b up
        S.ball(c, L, O{.k = 0.035f});
        const float tilt = 0.10f; const auto lid = [&](float a, float b) { return on(a, b - tilt * a, L); };
        S.stroke({lid(-1.15f, 0.20f), lid(-0.6f, 0.62f), lid(0.0f, 0.74f), lid(0.6f, 0.60f), lid(1.1f, 0.22f)}, {0.020f}, {0.008f});              // the upper lid, heavy
        S.stroke({lid(-1.25f, -0.10f), lid(-0.6f, -0.62f), lid(0.0f, -0.74f), lid(0.6f, -0.60f), lid(1.15f, -0.15f)}, {0.018f}, {0.006f});
        S.stroke({lid(-1.3f, 0.45f), lid(-0.6f, 1.00f), lid(0.0f, 1.10f), lid(0.6f, 0.98f), lid(1.15f, 0.5f)}, {0.022f}, {-0.008f}, 1);
        // (the bags are pressed into the flesh round the ball, not the ball: further out, wide and shallow)
        const auto bag = [&](float a, float b) { return on(a, b - tilt * a, L + 0.012f); };
        S.stroke({bag(-1.25f, -0.62f), bag(-0.6f, -1.04f), bag(0.0f, -1.14f), bag(0.6f, -1.02f), bag(1.15f, -0.6f)}, {0.012f, 0.024f, 0.026f, 0.024f, 0.012f}, {0.f, -0.006f, -0.007f, -0.006f, 0.f});
        S.tube({lid(-1.02f, 0.02f), lid(-0.55f, 0.07f), lid(0.0f, 0.10f), lid(0.55f, 0.07f), lid(0.98f, 0.0f)}, {0.003f, 0.020f, 0.026f, 0.020f, 0.004f}, O{.k = 0.006f, .op = CUT, .mat = 1, .mt = 0.006f});
    }
    // nostril: high and near the front, an oval opening in a raised rim
    S.stroke({{1.272f, 0.262f, 0.135f}}, {0.08f}, {0.014f});
    S.tube({{1.252f, 0.242f, 0.150f}, {1.285f, 0.274f, 0.128f}}, {0.017f, 0.021f}, O{.k = 0.016f, .op = CUT, .mat = 1, .mt = 0.012f});
    S.stroke({{1.23f, 0.225f, 0.155f}, {1.19f, 0.235f, 0.165f}}, {0.03f}, {-0.008f});
    // the ear, a small hole in a fold behind the jaw joint
    S.stroke({{0.045f, 0.365f, 0.335f}, {0.035f, 0.30f, 0.35f}, {0.05f, 0.23f, 0.35f}}, {0.045f}, {0.012f});
    S.tube({{0.008f, 0.335f, 0.352f}, {-0.002f, 0.305f, 0.360f}, {0.004f, 0.272f, 0.366f}}, {0.006f, 0.015f, 0.007f}, O{.k = 0.03f, .op = CUT, .mat = 1, .mt = 0.012f});

    // ---- the inside of the upper jaw: the palate hollowed out, the gum the teeth stand in
    { auto& p = S.loft({{0.30f, -0.03f, 0.10f, 0.10f, 0.215f}, {0.50f, -0.045f, 0.115f, 0.13f, 0.200f}, {0.75f, -0.075f, 0.115f, 0.13f, 0.162f}, {1.00f, -0.08f, 0.105f, 0.12f, 0.142f}, {1.20f, -0.055f, 0.10f, 0.12f, 0.118f}, {1.315f, -0.015f, 0.085f, 0.11f, 0.072f}}, 0.02f); p.op = CUT; p.mat = 2; }
}

static void rexJaw(Sculpt& S) {
    typedef Sculpt::Opt O;
    // the lower jaw, hinged at the joint and let down
    S.at(JAW_AT, HEAD_TURN - JAW_REST, SKULL0, HEAD); S.on("jaw");
    // two deep bars joined at the chin: tall behind, slim before
    S.tubeOver({{0.08f, -0.10f, 0.275f}, {0.28f, -0.155f, 0.278f}, {0.50f, -0.180f, 0.245f}, {0.75f, -0.200f, 0.203f}, {1.00f, -0.182f, 0.174f}, {1.17f, -0.146f, 0.144f}, {1.28f, -0.112f, 0.088f}, {1.322f, -0.098f, 0.f}}, {0.115f, 0.145f, 0.134f, 0.112f, 0.092f, 0.077f, 0.066f, 0.062f}, O{.k = 0.05f, .flat = 0.52f});
    S.tubeOver({{0.10f, -0.18f, 0.265f}, {0.32f, -0.255f, 0.250f}, {0.55f, -0.275f, 0.205f}, {0.80f, -0.262f, 0.155f}, {1.02f, -0.222f, 0.116f}, {1.17f, -0.176f, 0.072f}, {1.25f, -0.145f, 0.0f}}, {0.085f, 0.092f, 0.080f, 0.066f, 0.054f, 0.048f, 0.046f}, O{.k = 0.08f});
    // lower lip
    S.tubeOver({{0.44f, -0.160f, 0.264f}, {0.54f, -0.143f, 0.246f}, {0.66f, -0.122f, 0.226f}, {0.81f, -0.119f, 0.204f}, {0.97f, -0.126f, 0.187f}, {1.12f, -0.110f, 0.165f}, {1.25f, -0.074f, 0.130f}, {1.335f, -0.046f, 0.076f}, {1.365f, -0.036f, 0.f}}, {0.030f, 0.032f, 0.032f, 0.032f, 0.033f, 0.034f, 0.034f, 0.034f, 0.034f}, O{.k = 0.06f});
    // the line under the lip, and the ridge of the jawbone below it
    S.stroke({{0.62f, -0.13f, 0.26f}, {0.85f, -0.17f, 0.225f}, {1.05f, -0.17f, 0.205f}, {1.2f, -0.135f, 0.175f}}, {0.04f}, {-0.004f});
    // floor of the mouth: skin slung between the bars
    S.loft({{0.10f, -0.20f, 0.07f, 0.10f, 0.25f}, {0.40f, -0.25f, 0.07f, 0.095f, 0.21f}, {0.70f, -0.26f, 0.065f, 0.075f, 0.155f}, {1.00f, -0.212f, 0.055f, 0.05f, 0.11f}, {1.17f, -0.165f, 0.045f, 0.04f, 0.065f}}, 0.06f);
}

static void rexMouth(Sculpt& S) {
    typedef Sculpt::Opt O;
    // the muscle that wraps the back of the lower jaw, big as a football, and the skin of the cheek from jaw to jaw
    S.at(JAW_AT, HEAD_TURN - JAW_REST * 0.6f, SKULL0, HEAD); S.on("jaw");
    S.tube({{0.32f, -0.13f, 0.265f}, {0.13f, -0.16f, 0.285f}, {-0.04f, -0.10f, 0.27f}, {-0.12f, 0.02f, 0.22f}}, {0.10f, 0.15f, 0.15f, 0.12f}, O{.k = 0.11f});
    S.at(JAW_AT, HEAD_TURN - JAW_REST * 0.5f, SKULL0, HEAD); S.on("head,jaw");
    S.tube({{0.02f, 0.05f, 0.30f}, {0.18f, 0.02f, 0.292f}, {0.30f, 0.0f, 0.278f}}, {0.12f, 0.105f, 0.075f}, O{.k = 0.08f, .flat = 0.7f});
    S.tube({{0.30f, -0.035f, 0.270f}, {0.42f, -0.085f, 0.258f}, {0.51f, -0.112f, 0.244f}}, {0.09f, 0.062f, 0.034f}, O{.k = 0.06f, .flat = 0.5f});
    S.tube({{0.26f, 0.03f, 0.282f}, {0.38f, 0.0f, 0.270f}, {0.46f, -0.03f, 0.256f}}, {0.09f, 0.075f, 0.050f}, O{.k = 0.06f, .flat = 0.5f});
}

// where the teeth stand, back to front (skull space; the jaw's in the closed position): far enough in that the shut lips
// cover them
static const vector<V> GUM_UP{{0.52f, 0.050f, 0.188f}, {0.70f, 0.020f, 0.162f}, {0.90f, 0.006f, 0.142f}, {1.08f, 0.014f, 0.125f}, {1.20f, 0.042f, 0.101f}, {1.282f, 0.074f, 0.064f}, {1.315f, 0.087f, 0.f}};
static const vector<V> GUM_LO{{0.54f, -0.124f, 0.164f}, {0.72f, -0.150f, 0.137f}, {0.92f, -0.158f, 0.115f}, {1.10f, -0.138f, 0.094f}, {1.20f, -0.106f, 0.065f}, {1.25f, -0.088f, 0.f}};

static void rexMouthInside(Sculpt& S) {
    typedef Sculpt::Opt O;
    // the trough of the lower jaw, the throat, then the gums and the tongue put back in
    S.at(JAW_AT, HEAD_TURN - JAW_REST, SKULL0, HEAD); S.on("jaw");
    { auto& p = S.loft({{0.26f, -0.03f, 0.12f, 0.085f, 0.205f}, {0.50f, -0.07f, 0.12f, 0.095f, 0.195f}, {0.75f, -0.10f, 0.11f, 0.09f, 0.165f}, {1.00f, -0.105f, 0.10f, 0.085f, 0.143f}, {1.17f, -0.085f, 0.09f, 0.075f, 0.112f}, {1.265f, -0.060f, 0.08f, 0.065f, 0.066f}}, 0.02f); p.op = CUT; p.mat = 2; }
    S.at(JAW_AT, HEAD_TURN - JAW_REST * 0.5f, SKULL0, HEAD);
    { auto& p = S.loft({{0.0f, -0.02f, 0.05f, 0.05f, 0.09f}, {0.15f, -0.01f, 0.08f, 0.08f, 0.15f}, {0.34f, -0.02f, 0.11f, 0.12f, 0.205f}, {0.47f, -0.025f, 0.10f, 0.12f, 0.2f}}, 0.03f); p.op = CUT; p.mat = 2; }
    S.at(JAW_AT, HEAD_TURN, SKULL0, HEAD); S.on("head");
    S.tubeOver(GUM_UP, {0.030f, 0.034f, 0.036f, 0.034f, 0.032f, 0.030f, 0.030f}, O{.k = 0.016f, .mat = 3, .mt = 0.01f});
    S.at(JAW_AT, HEAD_TURN - JAW_REST, SKULL0, HEAD); S.on("jaw");
    S.tubeOver(GUM_LO, {0.030f, 0.031f, 0.032f, 0.031f, 0.029f, 0.029f}, O{.k = 0.016f, .mat = 3, .mt = 0.01f});
    S.tube({{0.30f, -0.115f, 0.f}, {0.55f, -0.135f, 0.f}, {0.80f, -0.145f, 0.f}, {1.00f, -0.135f, 0.f}}, {0.078f, 0.086f, 0.074f, 0.03f}, O{.k = 0.02f, .flat = 0.55f, .f = {0, 1, 0}, .mat = 4, .mt = 0.012f});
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
            float L = up ? (t < 0.86f ? 0.050f + 0.108f * std::pow(std::sin(3.14159f * std::pow(t / 0.90f, 1.25f)), 0.85f) : 0.072f) : 0.045f + 0.066f * std::pow(std::sin(3.14159f * std::min(1.f, std::pow(t, 0.85f) * 0.97f + 0.02f)), 0.8f);
            L *= 0.80f + 0.34f * j; const bool young = j2 < 0.16f && t < 0.85f; if (young) L *= 0.55f; const float r = cl(0.011f + L * 0.145f, 0.014f, 0.031f) * (young ? 0.8f : 1.f), front = ss(0.8f, 1.f, t);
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
    struct Cl { V b, d; float L, r, bend; const char* bone; }; const Cl C[] = {
        {{1.185f, 0.120f, 0.46f}, {1, -0.02f, 0}, 0.27f, 0.078f, -0.34f, "toeBL"}, {{0.47f + 0.905f * 0.61f, 0.112f, 0.46f - 0.425f * 0.61f}, {0.905f, -0.02f, -0.425f}, 0.24f, 0.071f, -0.34f, "toeAL"}, {{0.47f + 0.895f * 0.60f, 0.112f, 0.46f + 0.446f * 0.60f}, {0.895f, -0.02f, 0.446f}, 0.235f, 0.069f, -0.34f, "toeCL"},
        {{0.200f, 0.27f, 0.312f}, {-0.05f, -1, -0.2f}, 0.12f, 0.031f, -0.1f, "footL"},
        {{2.668f, 2.045f, 0.470f}, {0.72f, -0.68f, -0.05f}, 0.115f, 0.024f, -0.45f, "handL"}, {{2.672f, 2.018f, 0.559f}, {0.68f, -0.72f, 0.06f}, 0.105f, 0.023f, -0.45f, "handL"}};
    for (auto& c : C) { const bool hand = string(c.bone) == "handL"; out.push_back(horn(c.b, c.d, c.L, c.r, hand ? V{-0.45f, -0.12f, 0} : string(c.bone) == "footL" ? V{0.25f, 0, 0} : V{0, c.bend, 0}, cross(unit(c.d), V{0, 1, 0}), hand ? 0.62f : 0.80f, fewer(12, 4), fewer(14, 5), 0.62f, c.bone, CLAW)); }
    return out;
}

// What the skin does over all that: ribs that just show, the edge of the belly basket, and folds where it is slack or
// bends. Drawn on the side of the animal, as if with a loop tool.
static void rexFolds(Sculpt& S) {
    S.at({0, 0, 0}); S.index(); struct L { vector<V> p; vector<float> r, a; int prof; float from; }; vector<L> all;
    const auto line = [&](vector<V> p, vector<float> r, vector<float> a, int prof = 1, float from = 0.95f) { all.push_back({p, r, a, prof, from}); };
    // ribs: from high on the flank down and back, fading at both ends
    for (int i = 0; i < 7; i++) { const float x = 2.00f - i * 0.185f, j = h01(i, 3, 1) - 0.5f; line({{x, 3.38f, 0}, {x - 0.07f, 3.05f, 0}, {x - 0.05f + j * 0.02f, 2.72f, 0}, {x + 0.05f, 2.42f, 0}}, {0.065f, 0.078f, 0.072f, 0.055f}, {0.f, 0.007f + 0.004f * j, 0.0075f + 0.003f * j, 0.f}, 0, i < 2 ? 0.66f : 0.95f); }
    // the belly's edge
    line({{2.25f, 2.42f, 0}, {1.75f, 2.26f, 0}, {1.25f, 2.22f, 0}, {0.95f, 2.28f, 0}}, {0.05f, 0.07f, 0.07f, 0.05f}, {0.f, -0.012f, -0.012f, 0.f}, 0, 0.62f);
    // slack skin between thigh and belly
    line({{0.98f, 3.02f, 0}, {1.02f, 2.76f, 0}, {0.99f, 2.50f, 0}, {0.92f, 2.30f, 0}}, {0.07f, 0.095f, 0.095f, 0.06f}, {0.f, -0.016f, -0.017f, 0.f});
    line({{1.10f, 2.92f, 0}, {1.16f, 2.70f, 0}, {1.12f, 2.46f, 0}}, {0.06f, 0.08f, 0.06f}, {0.f, -0.010f, 0.f});
    // folds down the neck, deepest at the throat, no two alike: some long, some short, some running into the next
    for (int i = 0; i < 11; i++) { const float u = (i + 0.7f * (h01(i, 5, 4) - 0.5f)) / 10.f, j = h01(i, 5, 2), l = 0.30f + 0.30f * h01(i, 5, 3); const V a = mix(V{3.50f, 4.02f}, V{2.60f, 3.12f}, u) + V{-0.10f, 0.12f} * (h01(i, 5, 6) - 0.2f), d = unit(V{0.60f + 0.35f * u + 0.16f * (j - 0.5f), -0.80f, 0});
        const V n{d.y, -d.x, 0}; line({a, a + d * (l * 0.35f) + n * (0.03f + 0.02f * j), a + d * (l * 0.7f) + n * (0.035f + 0.02f * j), a + d * l}, {0.035f, 0.055f + 0.025f * j, 0.065f + 0.02f * j, 0.04f}, {0.f, -0.006f - 0.004f * j, -0.010f - 0.005f * j, 0.f}); }
    // in front of the shoulder, and round the root of the arm
    line({{2.66f, 3.12f, 0}, {2.62f, 2.92f, 0}, {2.60f, 2.70f, 0}}, {0.04f, 0.055f, 0.04f}, {0.f, -0.015f, 0.f});
    line({{2.18f, 2.86f, 0}, {2.13f, 2.68f, 0}, {2.12f, 2.50f, 0}, {2.16f, 2.38f, 0}}, {0.04f, 0.05f, 0.05f, 0.03f}, {0.f, -0.015f, -0.015f, 0.f}, 1, 0.66f);
    line({{2.04f, 2.76f, 0}, {2.00f, 2.60f, 0}, {2.03f, 2.42f, 0}}, {0.035f, 0.05f, 0.035f}, {0.f, -0.011f, 0.f}, 1, 0.66f);
    // over and under the knee
    line({{0.98f, 2.12f, 0}, {0.82f, 2.13f, 0}, {0.64f, 2.08f, 0}}, {0.03f, 0.042f, 0.03f}, {0.f, -0.011f, 0.f});
    line({{0.96f, 2.02f, 0}, {0.80f, 2.00f, 0}, {0.66f, 1.94f, 0}}, {0.03f, 0.036f, 0.03f}, {0.f, -0.009f, 0.f});
    line({{0.95f, 1.90f, 0}, {0.82f, 1.87f, 0}, {0.70f, 1.80f, 0}}, {0.03f, 0.036f, 0.03f}, {0.f, -0.008f, 0.f});
    // the tail's root: where the thigh's muscle passes under the skin
    line({{-0.62f, 3.36f, 0}, {-0.70f, 3.10f, 0}, {-0.62f, 2.86f, 0}, {-0.46f, 2.68f, 0}}, {0.05f, 0.07f, 0.07f, 0.05f}, {0.f, -0.010f, -0.012f, 0.f});
    line({{-1.02f, 3.22f, 0}, {-1.06f, 3.05f, 0}, {-0.98f, 2.86f, 0}}, {0.04f, 0.055f, 0.04f}, {0.f, -0.008f, 0.f});
    for (auto& l : all) S.draw(l.p, l.r, l.a, l.prof, l.from);
}

static Sculpt rex() {
    Sculpt S; typedef Sculpt::Opt O;
    // ---- trunk and tail, lofted along the spine: x, y, up, down, half width, squareness above and below, narrower upward
    S.on("root,chest,tail1,tail2,tail3,tail4,tail5,tail6");
    S.loft({{-6.95f, 3.36f, 0.015f, 0.015f, 0.012f}, {-6.2f, 3.385f, 0.065f, 0.07f, 0.052f}, {-5.2f, 3.40f, 0.13f, 0.14f, 0.10f}, {-4.2f, 3.40f, 0.20f, 0.22f, 0.152f}, {-3.2f, 3.385f, 0.27f, 0.31f, 0.215f, 1.9f, 2.f}, {-2.3f, 3.35f, 0.355f, 0.405f, 0.285f, 1.85f, 2.f}, {-1.5f, 3.30f, 0.44f, 0.51f, 0.34f, 1.8f, 2.f},
        {-0.8f, 3.24f, 0.51f, 0.60f, 0.37f, 1.9f, 2.f, 0.05f}, {0.0f, 3.12f, 0.63f, 0.74f, 0.41f, 2.1f, 2.f, 0.08f}, {0.6f, 2.98f, 0.785f, 0.86f, 0.52f, 2.1f, 2.f, 0.14f}, {1.2f, 2.90f, 0.87f, 0.90f, 0.665f, 2.05f, 2.f, 0.18f}, {1.75f, 2.92f, 0.855f, 0.87f, 0.68f, 2.f, 2.f, 0.18f}, {2.25f, 3.02f, 0.77f, 0.75f, 0.585f, 1.95f, 2.f, 0.14f}, {2.62f, 3.16f, 0.67f, 0.60f, 0.46f, 1.9f, 1.9f, 0.08f}, {2.92f, 3.32f, 0.52f, 0.47f, 0.35f}, {3.25f, 3.60f, 0.25f, 0.22f, 0.18f}, {3.4f, 3.75f, 0.1f, 0.1f, 0.08f}}, 0.2f);
    // neck: an S, thick with muscle behind the skull
    S.on("chest,neck,neck2,neck3");
    S.loft({{1.85f, 3.06f, 0.58f, 0.55f, 0.42f}, {2.30f, 3.22f, 0.66f, 0.60f, 0.45f, 2.1f, 1.9f}, {2.68f, 3.47f, 0.61f, 0.58f, 0.425f, 2.2f, 1.9f}, {2.98f, 3.76f, 0.52f, 0.50f, 0.385f, 2.3f, 1.8f}, {3.24f, 4.00f, 0.43f, 0.41f, 0.350f, 2.4f, 1.8f}, {3.50f, 4.16f, 0.385f, 0.32f, 0.325f, 2.4f, 2.f}, {3.72f, 4.26f, 0.34f, 0.26f, 0.30f, 2.4f, 2.f}}, 0.24f);
    // the great muscles at the back of the neck, side by side with a furrow between them
    S.tube({{1.95f, 3.52f, 0.17f}, {2.45f, 3.72f, 0.17f}, {2.85f, 4.00f, 0.165f}, {3.15f, 4.25f, 0.17f}, {3.45f, 4.41f, 0.17f}, {3.66f, 4.44f, 0.15f}}, {0.10f, 0.16f, 0.18f, 0.18f, 0.165f, 0.12f}, O{.k = 0.12f});
    S.tube({{2.30f, 3.30f, 0.33f}, {2.72f, 3.62f, 0.335f}, {3.08f, 3.94f, 0.300f}, {3.42f, 4.16f, 0.285f}}, {0.14f, 0.16f, 0.145f, 0.12f}, O{.k = 0.10f});
    S.tube({{2.50f, 2.88f, 0.32f}, {2.86f, 3.24f, 0.300f}, {3.20f, 3.58f, 0.260f}, {3.50f, 3.84f, 0.255f}}, {0.13f, 0.14f, 0.115f, 0.085f}, O{.k = 0.10f});
    // loose skin under the throat
    S.on("neck,neck2,neck3,head");
    S.tube({{4.10f, 3.58f, 0.f}, {3.80f, 3.55f, 0.f}, {3.50f, 3.46f, 0.f}, {3.24f, 3.22f, 0.f}, {3.00f, 2.90f, 0.f}, {2.72f, 2.62f, 0.f}, {2.4f, 2.45f, 0.f}}, {0.04f, 0.10f, 0.14f, 0.15f, 0.15f, 0.13f, 0.05f}, O{.k = 0.2f, .flat = 0.55f});

    // ---- shoulder girdle: the blade under the skin, the muscle over the joint, the breast
    S.on("chest");
    S.tube({{2.42f, 2.72f, 0.42f}, {2.20f, 2.88f, 0.50f}, {1.85f, 3.10f, 0.545f}, {1.42f, 3.34f, 0.49f}}, {0.17f, 0.165f, 0.12f, 0.05f}, O{.k = 0.24f, .flat = 0.55f});
    S.tube({{2.62f, 2.55f, 0.0f}, {2.52f, 2.58f, 0.2f}, {2.38f, 2.70f, 0.34f}}, {0.20f, 0.19f, 0.15f}, O{.k = 0.18f});
    // the pelvis: crest of the ilium, the foot of the pubis low between the legs, the ischium behind
    S.on("root");
    S.tube({{-0.80f, 3.40f, 0.16f}, {-0.25f, 3.50f, 0.21f}, {0.25f, 3.53f, 0.22f}, {0.80f, 3.44f, 0.20f}}, {0.05f, 0.12f, 0.13f, 0.05f}, O{.k = 0.2f});
    S.tube({{0.30f, 2.6f, 0.0f}, {0.62f, 2.25f, 0.0f}, {0.86f, 2.17f, 0.0f}}, {0.2f, 0.17f, 0.12f}, O{.k = 0.18f});
    S.tube({{0.0f, 2.72f, 0.0f}, {-0.45f, 2.66f, 0.f}, {-0.95f, 2.80f, 0.f}, {-1.5f, 2.98f, 0.f}}, {0.2f, 0.17f, 0.14f, 0.08f}, O{.k = 0.24f});

    // ---- hind leg. Hip (0, 3.05, 0.36), knee (0.72, 1.92, 0.56), ankle (0.12, 0.90, 0.50), ball of the foot (0.46, 0.24, 0.46)
    // the muscle from the tail to the back of the thigh, which makes the tail's root so deep
    S.on("root,tail1,tail2,thighL");
    S.tube({{-3.5f, 3.33f, 0.04f}, {-2.7f, 3.25f, 0.13f}, {-1.9f, 3.14f, 0.23f}, {-1.1f, 3.02f, 0.32f}, {-0.4f, 2.84f, 0.40f}, {0.12f, 2.60f, 0.46f}}, {0.06f, 0.16f, 0.25f, 0.325f, 0.32f, 0.20f}, O{.k = 0.16f, .flat = 0.8f});
    S.on("root,thighL");
    S.tube({{0.02f, 3.52f, 0.05f}, {0.07f, 3.34f, 0.25f}, {0.14f, 3.00f, 0.43f}, {0.36f, 2.56f, 0.56f}, {0.62f, 2.12f, 0.585f}}, {0.18f, 0.37f, 0.46f, 0.37f, 0.21f}, O{.k = 0.16f, .flat = 0.66f});                     // the great sheet over the outside of the thigh
    S.tube({{0.42f, 3.50f, 0.08f}, {0.60f, 3.30f, 0.27f}, {0.75f, 2.92f, 0.42f}, {0.86f, 2.42f, 0.52f}, {0.84f, 2.05f, 0.56f}}, {0.06f, 0.18f, 0.25f, 0.215f, 0.12f}, O{.k = 0.10f, .flat = 0.8f});                    // its front edge
    S.tube({{-0.50f, 3.48f, 0.08f}, {-0.46f, 3.25f, 0.27f}, {-0.32f, 2.88f, 0.44f}, {0.02f, 2.38f, 0.535f}, {0.34f, 1.98f, 0.55f}, {0.50f, 1.74f, 0.55f}}, {0.05f, 0.17f, 0.26f, 0.245f, 0.165f, 0.09f}, O{.k = 0.09f, .flat = 0.75f});      // the hamstrings
    S.tube({{0.20f, 2.85f, 0.24f}, {0.42f, 2.35f, 0.38f}, {0.62f, 2.0f, 0.50f}}, {0.33f, 0.28f, 0.15f}, O{.k = 0.12f});                                               // the inside of the thigh
    S.on("thighL,root"); S.tube({{0.84f, 2.62f, 0.46f}, {1.08f, 2.52f, 0.44f}, {1.36f, 2.50f, 0.42f}}, {0.16f, 0.13f, 0.06f}, O{.k = 0.16f});            // the fold of skin from the thigh to the belly
    // knee
    S.on("thighL,shinL");
    S.tube({{0.72f, 2.04f, 0.56f}, {0.79f, 1.93f, 0.56f}, {0.80f, 1.78f, 0.555f}}, {0.155f, 0.14f, 0.10f}, O{.k = 0.08f});
    S.on("shinL");
    // shank: the calf high and heavy, the muscle down the front, the bone between, the tendon to the heel
    S.tube({{0.70f, 1.92f, 0.56f}, {0.42f, 1.42f, 0.53f}, {0.13f, 0.93f, 0.50f}}, {0.16f, 0.13f, 0.105f}, O{.k = 0.07f});
    S.tube({{0.54f, 1.95f, 0.56f}, {0.38f, 1.70f, 0.55f}, {0.25f, 1.42f, 0.535f}, {0.12f, 1.14f, 0.51f}, {0.035f, 0.96f, 0.50f}}, {0.17f, 0.25f, 0.21f, 0.125f, 0.085f}, O{.k = 0.08f, .flat = 0.88f});
    S.tube({{0.80f, 1.80f, 0.565f}, {0.67f, 1.52f, 0.56f}, {0.46f, 1.20f, 0.535f}, {0.25f, 0.96f, 0.51f}}, {0.11f, 0.15f, 0.125f, 0.095f}, O{.k = 0.08f});
    // ankle and the long foot bone with its tendons behind
    S.on("shinL,footL");
    S.tube({{0.125f, 0.91f, 0.475f}, {0.125f, 0.91f, 0.525f}}, {0.108f, 0.108f}, O{.k = 0.18f});
    S.on("footL");
    S.tube({{0.13f, 0.90f, 0.50f}, {0.28f, 0.60f, 0.48f}, {0.44f, 0.32f, 0.46f}}, {0.132f, 0.128f, 0.15f}, O{.k = 0.10f});
    S.tube({{0.035f, 0.91f, 0.50f}, {0.11f, 0.62f, 0.48f}, {0.27f, 0.33f, 0.46f}, {0.36f, 0.20f, 0.46f}}, {0.080f, 0.085f, 0.10f, 0.105f}, O{.k = 0.06f});
    // the ball of the foot and three toes, each a row of pads
    S.on("footL,toeL");
    S.tube({{0.38f, 0.185f, 0.46f}, {0.54f, 0.175f, 0.46f}}, {0.17f, 0.165f}, O{.k = 0.07f});
    struct Toe { V d; float l, r; const char* b; }; const Toe toes[3] = {{{0.905f, 0, -0.425f}, 0.68f, 0.116f, "toeAL"}, {{1, 0, 0}, 0.80f, 0.128f, "toeBL"}, {{0.895f, 0, 0.446f}, 0.67f, 0.114f, "toeCL"}};
    for (auto& t : toes) {
        const V b{0.47f, 0, 0.46f}; const auto at = [&](float u, float y) { V p = b + unit(t.d) * (t.l * u); p.y = y; return p; }; S.on(string("toeL,") + t.b);
        S.tube({at(0.0f, 0.20f), at(0.34f, 0.165f), at(0.66f, 0.130f), at(0.98f, 0.105f)}, {t.r * 1.14f, t.r * 1.04f, t.r * 0.92f, t.r * 0.70f}, O{.k = 0.05f});
        S.on(t.b);
        S.ball(at(0.36f, 0.088f), t.r * 0.86f, O{.k = 0.07f}); S.ball(at(0.66f, 0.080f), t.r * 0.78f, O{.k = 0.06f}); S.ball(at(0.92f, 0.070f), t.r * 0.68f, O{.k = 0.05f});
        S.ball(at(0.50f, 0.190f), t.r * 0.60f, O{.k = 0.07f}); S.ball(at(0.80f, 0.155f), t.r * 0.56f, O{.k = 0.06f});            // knuckles
    }
    S.on("footL"); S.tube({{0.27f, 0.46f, 0.39f}, {0.20f, 0.34f, 0.335f}, {0.20f, 0.25f, 0.305f}}, {0.055f, 0.046f, 0.036f}, O{.k = 0.04f});

    // ---- the arm: no longer than a man's leg, but thick; two fingers
    S.on("chest,armL"); S.tube({{2.38f, 2.80f, 0.46f}, {2.35f, 2.68f, 0.54f}}, {0.16f, 0.13f}, O{.k = 0.09f});
    S.on("armL"); S.tube({{2.36f, 2.72f, 0.53f}, {2.30f, 2.54f, 0.58f}, {2.22f, 2.38f, 0.585f}}, {0.130f, 0.122f, 0.084f}, O{.k = 0.05f});
    S.on("armL,foreL"); S.ball({2.21f, 2.36f, 0.585f}, 0.066f, O{.k = 0.04f});
    S.on("foreL"); S.tube({{2.22f, 2.36f, 0.585f}, {2.33f, 2.27f, 0.560f}, {2.45f, 2.19f, 0.53f}}, {0.080f, 0.082f, 0.053f}, O{.k = 0.035f});
    S.on("handL"); S.tube({{2.45f, 2.19f, 0.53f}, {2.54f, 2.13f, 0.52f}}, {0.048f, 0.048f}, O{.k = 0.03f, .flat = 0.8f});
    S.tube({{2.53f, 2.14f, 0.500f}, {2.62f, 2.085f, 0.478f}, {2.68f, 2.03f, 0.468f}}, {0.034f, 0.031f, 0.024f}, O{.k = 0.02f}); S.tube({{2.53f, 2.12f, 0.540f}, {2.63f, 2.06f, 0.555f}, {2.685f, 2.00f, 0.560f}}, {0.033f, 0.030f, 0.023f}, O{.k = 0.02f});

    rexHead(S); rexJaw(S); rexMouth(S); rexMouthInside(S);
    S.at({0, 0, 0}); rexFolds(S);
    return S;
}
