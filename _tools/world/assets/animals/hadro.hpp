// Parasaurolophus: a hadrosaur nine and a half metres long, on all fours. The proportions follow the skeleton of
// P. walkeri (a hip two and a half metres up, forelegs two thirds as long as the hind ones, a tail as deep as a plank is
// wide) with the flesh now given to hadrosaurs: a neck as deep as a horse's, hands bound into one mitten, toes that end
// in hooves, and a low frill of skin along the back.
#pragma once
#include "herd.hpp"
static const V HD_JOINT{3.36f, 3.50f, 0}, HD_EYE{0.205f, 0.262f, 0.150f}, HD_EYE_AX = unit(V{0.12f, 0.10f, 1}); static const float HD_TURN = -0.42f, HD_SIZE = 1.06f, HD_EYE_R = 0.046f;

static Sculpt hadro() {
    Sculpt S; typedef Sculpt::Opt O;
    S.on("root,chest,tail1,tail2,tail3,tail4,tail5");
    S.loft({{-6.00f, 2.36f, 0.035f, 0.035f, 0.018f}, {-5.3f, 2.43f, 0.12f, 0.13f, 0.040f}, {-4.4f, 2.52f, 0.215f, 0.235f, 0.070f}, {-3.4f, 2.61f, 0.30f, 0.33f, 0.110f, 1.9f, 1.9f}, {-2.4f, 2.70f, 0.385f, 0.42f, 0.170f, 1.8f, 1.9f}, {-1.5f, 2.78f, 0.48f, 0.52f, 0.245f, 1.75f, 1.9f}, {-0.7f, 2.82f, 0.59f, 0.63f, 0.34f, 1.7f, 2.f, 0.1f},
        {0.0f, 2.80f, 0.675f, 0.76f, 0.45f, 1.7f, 2.f, 0.16f}, {0.65f, 2.71f, 0.705f, 0.87f, 0.575f, 1.75f, 2.1f, 0.2f}, {1.25f, 2.57f, 0.70f, 0.87f, 0.62f, 1.8f, 2.1f, 0.2f}, {1.8f, 2.43f, 0.63f, 0.76f, 0.545f, 1.85f, 2.f, 0.16f}, {2.25f, 2.36f, 0.52f, 0.60f, 0.42f, 1.9f, 2.f, 0.1f}, {2.6f, 2.37f, 0.38f, 0.42f, 0.30f}, {2.82f, 2.42f, 0.2f, 0.22f, 0.17f}}, 0.2f);
    // the neck comes off low, dips and rises, with a deep sheet of muscle from the withers to the back of the skull
    S.on("chest,neck1,neck2");
    S.loft({{1.75f, 2.52f, 0.50f, 0.46f, 0.36f}, {2.20f, 2.52f, 0.47f, 0.46f, 0.30f, 1.8f, 2.f}, {2.58f, 2.62f, 0.47f, 0.40f, 0.245f, 1.7f, 2.f}, {2.88f, 2.82f, 0.45f, 0.335f, 0.205f, 1.7f, 2.f}, {3.10f, 3.08f, 0.415f, 0.315f, 0.206f, 1.7f, 2.f}, {3.25f, 3.34f, 0.370f, 0.290f, 0.200f, 1.8f, 2.f}, {3.36f, 3.56f, 0.31f, 0.25f, 0.188f}}, 0.2f);
    S.tube({{2.15f, 2.62f, 0.27f}, {2.55f, 2.76f, 0.215f}, {2.88f, 3.02f, 0.180f}, {3.12f, 3.36f, 0.165f}}, {0.16f, 0.13f, 0.11f, 0.085f}, O{.k = 0.12f});
    S.tube({{2.10f, 2.24f, 0.20f}, {2.55f, 2.40f, 0.16f}, {2.88f, 2.68f, 0.14f}, {3.14f, 3.02f, 0.13f}}, {0.06f, 0.09f, 0.08f, 0.06f}, O{.k = 0.18f});
    // ---- shoulder: a long blade lying back over the ribs, the muscle on the arm bone
    S.on("chest");
    S.tube({{2.12f, 2.04f, 0.38f}, {1.92f, 2.34f, 0.45f}, {1.55f, 2.66f, 0.47f}, {1.05f, 2.94f, 0.43f}}, {0.18f, 0.17f, 0.12f, 0.05f}, O{.k = 0.2f, .flat = 0.5f});
    S.tube({{2.24f, 2.06f, 0.f}, {2.20f, 2.06f, 0.2f}, {2.10f, 2.08f, 0.32f}}, {0.20f, 0.18f, 0.14f}, O{.k = 0.24f});
    S.on("root");
    S.tube({{-0.85f, 3.02f, 0.15f}, {-0.25f, 3.20f, 0.20f}, {0.35f, 3.20f, 0.22f}, {0.95f, 3.04f, 0.18f}}, {0.05f, 0.12f, 0.13f, 0.05f}, O{.k = 0.2f});
    S.tube({{0.05f, 2.42f, 0.f}, {-0.5f, 2.36f, 0.f}, {-1.1f, 2.45f, 0.f}, {-1.6f, 2.58f, 0.f}}, {0.18f, 0.15f, 0.12f, 0.07f}, O{.k = 0.22f});
    // ---- hind leg: hip (0.0 2.50 0.36), knee (0.64 1.55 0.50), ankle (-0.02 0.74 0.45), ball (0.30 0.20 0.45)
    S.on("root,tail1,tail2,thighL");
    S.tube({{-3.0f, 2.62f, 0.03f}, {-2.2f, 2.60f, 0.11f}, {-1.4f, 2.56f, 0.20f}, {-0.7f, 2.46f, 0.29f}, {-0.2f, 2.26f, 0.37f}, {0.1f, 2.06f, 0.41f}}, {0.06f, 0.17f, 0.25f, 0.28f, 0.25f, 0.16f}, O{.k = 0.16f, .flat = 0.7f});
    S.on("root,thighL");
    S.tube({{0.02f, 3.02f, 0.08f}, {0.05f, 2.84f, 0.25f}, {0.12f, 2.50f, 0.41f}, {0.34f, 2.08f, 0.50f}, {0.56f, 1.72f, 0.51f}}, {0.18f, 0.36f, 0.42f, 0.33f, 0.18f}, O{.k = 0.16f, .flat = 0.62f});
    S.tube({{0.46f, 3.00f, 0.10f}, {0.60f, 2.76f, 0.28f}, {0.72f, 2.38f, 0.42f}, {0.78f, 1.96f, 0.47f}, {0.74f, 1.66f, 0.50f}}, {0.06f, 0.17f, 0.23f, 0.19f, 0.10f}, O{.k = 0.1f, .flat = 0.8f});
    S.tube({{-0.50f, 2.94f, 0.08f}, {-0.46f, 2.72f, 0.25f}, {-0.32f, 2.38f, 0.40f}, {-0.02f, 1.96f, 0.47f}, {0.26f, 1.62f, 0.49f}, {0.42f, 1.42f, 0.49f}}, {0.05f, 0.16f, 0.24f, 0.22f, 0.15f, 0.08f}, O{.k = 0.09f, .flat = 0.72f});
    S.tube({{0.18f, 2.35f, 0.22f}, {0.38f, 1.95f, 0.34f}, {0.54f, 1.62f, 0.44f}}, {0.30f, 0.25f, 0.13f}, O{.k = 0.12f});
    S.on("thighL,root"); S.tube({{0.78f, 2.16f, 0.42f}, {1.02f, 2.04f, 0.42f}, {1.32f, 1.98f, 0.40f}}, {0.15f, 0.12f, 0.05f}, O{.k = 0.16f});
    S.on("thighL,shinL"); S.tube({{0.64f, 1.66f, 0.50f}, {0.70f, 1.56f, 0.50f}, {0.70f, 1.43f, 0.495f}}, {0.13f, 0.12f, 0.09f}, O{.k = 0.08f});
    S.on("shinL");
    S.tube({{0.62f, 1.55f, 0.50f}, {0.32f, 1.16f, 0.475f}, {0.0f, 0.76f, 0.45f}}, {0.135f, 0.115f, 0.10f}, O{.k = 0.07f});
    S.tube({{0.46f, 1.58f, 0.50f}, {0.30f, 1.36f, 0.49f}, {0.14f, 1.12f, 0.475f}, {-0.02f, 0.90f, 0.455f}, {-0.085f, 0.78f, 0.45f}}, {0.15f, 0.205f, 0.165f, 0.10f, 0.07f}, O{.k = 0.08f, .flat = 0.85f});
    S.tube({{0.70f, 1.44f, 0.505f}, {0.56f, 1.24f, 0.50f}, {0.35f, 0.99f, 0.48f}, {0.12f, 0.79f, 0.46f}}, {0.09f, 0.12f, 0.10f, 0.085f}, O{.k = 0.08f});
    S.on("shinL,footL"); S.tube({{0.0f, 0.75f, 0.425f}, {0.0f, 0.75f, 0.475f}}, {0.105f, 0.105f}, O{.k = 0.15f});
    S.on("footL"); S.tube({{0.0f, 0.74f, 0.45f}, {0.15f, 0.47f, 0.45f}, {0.27f, 0.24f, 0.45f}}, {0.115f, 0.118f, 0.15f}, O{.k = 0.1f}); S.tube({{-0.08f, 0.74f, 0.45f}, {-0.01f, 0.48f, 0.45f}, {0.11f, 0.24f, 0.45f}, {0.16f, 0.13f, 0.45f}}, {0.065f, 0.075f, 0.105f, 0.12f}, O{.k = 0.07f});
    S.on("footL,toeL"); S.tube({{0.17f, 0.13f, 0.45f}, {0.36f, 0.13f, 0.45f}}, {0.165f, 0.17f}, O{.k = 0.08f});
    const V td[3] = {{0.90f, 0, -0.44f}, {1, 0, 0}, {0.90f, 0, 0.44f}}; const float tl[3] = {0.40f, 0.50f, 0.40f};
    S.on("toeL"); for (int i = 0; i < 3; i++) { const V b{0.30f, 0, 0.45f}, d = unit(td[i]); const auto at = [&](float u, float y) { V p = b + d * (tl[i] * u); p.y = y; return p; }; S.tube({at(0.f, 0.17f), at(0.45f, 0.140f), at(0.92f, 0.098f)}, {0.130f, 0.118f, 0.096f}, O{.k = 0.05f}); S.ball(at(0.62f, 0.09f), 0.098f, O{.k = 0.05f}); }
    // ---- foreleg: shoulder (2.05 1.98 0.38), elbow (1.76 1.28 0.42), wrist (1.98 0.56 0.40), hand down to (2.06 0 0.40)
    S.on("chest,armL"); S.tube({{2.10f, 2.02f, 0.38f}, {2.02f, 1.84f, 0.42f}}, {0.20f, 0.17f}, O{.k = 0.1f});
    S.on("armL"); S.tube({{2.08f, 1.94f, 0.40f}, {1.96f, 1.66f, 0.43f}, {1.80f, 1.34f, 0.42f}}, {0.155f, 0.145f, 0.10f}, O{.k = 0.06f}); S.tube({{1.90f, 1.92f, 0.42f}, {1.76f, 1.62f, 0.43f}, {1.70f, 1.34f, 0.42f}}, {0.12f, 0.125f, 0.075f}, O{.k = 0.07f});
    S.on("armL,foreL"); S.ball({1.74f, 1.29f, 0.42f}, 0.098f, O{.k = 0.05f});
    S.on("foreL"); S.tube({{1.78f, 1.28f, 0.42f}, {1.90f, 0.94f, 0.41f}, {1.98f, 0.58f, 0.40f}}, {0.100f, 0.092f, 0.068f}, O{.k = 0.05f}); S.tube({{1.74f, 1.22f, 0.43f}, {1.82f, 0.94f, 0.42f}, {1.92f, 0.62f, 0.405f}}, {0.085f, 0.075f, 0.045f}, O{.k = 0.05f});
    S.on("foreL,handL"); S.ball({1.985f, 0.55f, 0.40f}, 0.074f, O{.k = 0.05f});
    S.on("handL"); S.tube({{1.985f, 0.54f, 0.40f}, {2.02f, 0.30f, 0.40f}, {2.05f, 0.14f, 0.40f}}, {0.066f, 0.064f, 0.070f}, O{.k = 0.04f});
    S.on("handL,fingL"); S.tube({{2.04f, 0.11f, 0.375f}, {2.13f, 0.058f, 0.355f}}, {0.064f, 0.056f}, O{.k = 0.05f}); S.tube({{2.04f, 0.11f, 0.425f}, {2.13f, 0.058f, 0.445f}}, {0.064f, 0.056f}, O{.k = 0.03f}); S.ball({2.03f, 0.065f, 0.40f}, 0.062f, O{.k = 0.05f}); S.on("handL"); S.tube({{1.96f, 0.34f, 0.44f}, {1.96f, 0.20f, 0.475f}}, {0.030f, 0.022f}, O{.k = 0.03f});

    // ---- the head, laid out level: x = 0 at the back of the jaw, 1 at the end of the bill
    S.at(HD_JOINT, HD_TURN, {0, 0, 0}, HD_SIZE); S.on("head");
    S.loft({{-0.06f, 0.20f, 0.15f, 0.22f, 0.130f}, {0.10f, 0.20f, 0.175f, 0.25f, 0.158f, 2.1f, 2.2f}, {0.26f, 0.185f, 0.165f, 0.255f, 0.150f, 2.1f, 2.3f}, {0.42f, 0.145f, 0.150f, 0.225f, 0.120f, 2.f, 2.4f}, {0.58f, 0.095f, 0.124f, 0.180f, 0.095f, 2.f, 2.4f}, {0.70f, 0.048f, 0.094f, 0.130f, 0.098f, 2.f, 2.4f}, {0.82f, 0.002f, 0.066f, 0.092f, 0.140f, 2.2f, 2.4f}, {0.92f, -0.036f, 0.052f, 0.078f, 0.166f, 2.4f, 2.4f}, {0.99f, -0.062f, 0.046f, 0.066f, 0.152f, 2.3f, 2.2f}}, 0.05f);
    S.P.back().capIn = 0.09f * HD_SIZE; S.P.back().cap = 0.030f * HD_SIZE;
    S.tube({{0.02f, 0.02f, 0.130f}, {0.18f, -0.01f, 0.140f}, {0.36f, 0.00f, 0.118f}, {0.52f, 0.00f, 0.092f}}, {0.09f, 0.085f, 0.066f, 0.045f}, O{.k = 0.07f});                                              // the jaw's muscle and the cheek
    // the crest: the nose drawn out over the forehead into a long hollow horn
    S.tube({{0.66f, 0.11f, 0.f}, {0.52f, 0.215f, 0.f}, {0.36f, 0.315f, 0.f}, {0.14f, 0.420f, 0.f}, {-0.16f, 0.510f, 0.f}, {-0.50f, 0.565f, 0.f}, {-0.84f, 0.570f, 0.f}, {-1.12f, 0.530f, 0.f}}, {0.055f, 0.080f, 0.098f, 0.103f, 0.096f, 0.090f, 0.086f, 0.074f}, O{.k = 0.06f, .flat = 0.60f});
    S.tube({{0.02f, 0.30f, 0.f}, {-0.18f, 0.38f, 0.f}, {-0.42f, 0.47f, 0.f}, {-0.66f, 0.54f, 0.f}}, {0.10f, 0.080f, 0.050f, 0.015f}, O{.k = 0.10f, .flat = 0.35f});                                                                      // a web of skin behind it
    S.stroke({{0.44f, 0.300f, 0.05f}, {0.14f, 0.432f, 0.06f}, {-0.30f, 0.552f, 0.055f}, {-0.80f, 0.580f, 0.05f}}, {0.026f}, {-0.006f}, 0);                                                                   // the groove between its two pipes
    // brow, cheekbone, hollow before the eye, nostril, the line of the mouth
    S.tube({{0.35f, 0.290f, 0.100f}, {0.22f, 0.318f, 0.128f}, {0.09f, 0.300f, 0.130f}}, {0.020f, 0.034f, 0.026f}, O{.k = 0.07f});
    S.tube({{0.40f, 0.12f, 0.112f}, {0.24f, 0.13f, 0.143f}, {0.08f, 0.17f, 0.150f}}, {0.026f, 0.036f, 0.034f}, O{.k = 0.05f});
    S.stroke({{0.36f, 0.215f, 0.13f}, {0.50f, 0.15f, 0.11f}}, {0.055f, 0.04f}, {-0.010f, -0.008f});
    S.ball(HD_EYE, HD_EYE_R + 0.010f, O{.k = 0.03f}); { const V A = HD_EYE_AX, f = unit(cross({0, 1, 0}, A)), u = cross(A, f); const auto on = [&](float a, float b) { return HD_EYE + (A * (std::cos(a) * std::cos(b)) + f * (std::sin(a) * std::cos(b)) + u * std::sin(b)) * (HD_EYE_R + 0.010f); }; S.stroke({on(-1.1f, 0.2f), on(0, 0.75f), on(1.1f, 0.2f)}, {0.016f}, {0.006f}); S.stroke({on(-1.1f, -0.2f), on(0, -0.75f), on(1.1f, -0.2f)}, {0.015f}, {0.005f}); S.tube({on(-0.95f, 0.f), on(-0.4f, 0.05f), on(0.4f, 0.05f), on(0.95f, 0.f)}, {0.003f, 0.022f, 0.022f, 0.003f}, O{.k = 0.006f, .op = CUT, .mat = 1, .mt = 0.006f}); }
    S.tube({{0.80f, 0.066f, 0.066f}, {0.71f, 0.098f, 0.068f}}, {0.015f, 0.020f}, O{.k = 0.02f, .op = CUT, .mat = 1, .mt = 0.01f});
    S.stroke({{1.00f, -0.086f, 0.125f}, {0.90f, -0.062f, 0.165f}, {0.76f, -0.028f, 0.120f}, {0.58f, 0.005f, 0.100f}, {0.44f, 0.035f, 0.122f}, {0.34f, 0.045f, 0.140f}}, {0.022f, 0.024f, 0.024f, 0.024f, 0.024f, 0.02f}, {-0.008f, -0.010f, -0.010f, -0.009f, -0.007f, 0.f}, 0);
    S.stroke({{0.03f, 0.23f, 0.16f}, {0.02f, 0.17f, 0.165f}}, {0.022f}, {-0.012f});
    S.at({0, 0, 0});

    // ---- drawn on the finished shape: ribs, slack skin, folds of the neck, elbow and knee; the frill along the back
    S.index(); struct L { vector<V> p; vector<float> r, a; int prof; float from; }; vector<L> all; const auto line = [&](vector<V> p, vector<float> r, vector<float> a, int prof = 1, float from = 0.95f) { all.push_back({p, r, a, prof, from}); };
    for (int i = 0; i < 8; i++) { const float x = 1.75f - i * 0.155f, j = h01(i, 3, 1) - 0.5f; line({{x, 2.94f - 0.02f * i, 0}, {x - 0.08f, 2.62f, 0}, {x - 0.07f + 0.02f * j, 2.28f, 0}, {x + 0.03f, 1.98f, 0}}, {0.055f, 0.068f, 0.064f, 0.05f}, {0.f, 0.006f + 0.003f * j, 0.0065f, 0.f}, 0); }
    line({{0.92f, 2.62f, 0}, {0.98f, 2.34f, 0}, {0.96f, 2.08f, 0}, {0.88f, 1.88f, 0}}, {0.06f, 0.09f, 0.09f, 0.05f}, {0.f, -0.016f, -0.016f, 0.f}); line({{1.05f, 2.42f, 0}, {1.10f, 2.2f, 0}, {1.08f, 1.98f, 0}}, {0.05f, 0.075f, 0.05f}, {0.f, -0.010f, 0.f});
    for (int i = 0; i < 9; i++) { const float u = i / 8.f, j = h01(i, 5, 2); const V a = mix(V{3.16f, 3.42f}, V{2.42f, 2.82f}, u) + V{0.03f * (j - 0.5f), 0.05f * (j - 0.5f)}, d = unit(V{0.50f + 0.45f * u, -0.62f, 0}); const float l = 0.24f + 0.20f * h01(i, 5, 3); line({a, a + d * (l * 0.5f) + V{0.02f, 0.03f}, a + d * l}, {0.03f, 0.05f + 0.02f * j, 0.03f}, {0.f, -0.010f - 0.005f * j, 0.f}); }
    line({{2.24f, 2.30f, 0}, {2.26f, 2.10f, 0}, {2.20f, 1.90f, 0}}, {0.04f, 0.055f, 0.04f}, {0.f, -0.014f, 0.f}); line({{1.62f, 2.02f, 0}, {1.58f, 1.84f, 0}, {1.62f, 1.68f, 0}}, {0.04f, 0.06f, 0.04f}, {0.f, -0.014f, 0.f}, 1, 0.75f);
    line({{0.86f, 1.72f, 0}, {0.72f, 1.74f, 0}, {0.56f, 1.70f, 0}}, {0.03f, 0.04f, 0.03f}, {0.f, -0.010f, 0.f}); line({{0.84f, 1.56f, 0}, {0.70f, 1.53f, 0}, {0.56f, 1.48f, 0}}, {0.03f, 0.036f, 0.03f}, {0.f, -0.008f, 0.f}); line({{-0.62f, 2.86f, 0}, {-0.70f, 2.6f, 0}, {-0.60f, 2.34f, 0}, {-0.42f, 2.18f, 0}}, {0.05f, 0.06f, 0.06f, 0.04f}, {0.f, -0.010f, -0.012f, 0.f});
    for (auto& l : all) S.draw(l.p, l.r, l.a, l.prof, l.from);
    S.on("root,chest,neck1,neck2,tail1,tail2,tail3,tail4,tail5"); S.index();
    vector<std::pair<V, float>> tabs; for (float x = 2.3f; x > -5.4f; x -= 0.125f) { float y = 4.2f; while (y > 1 && S.field({x, y, 0.004f}) > 0) y -= 0.01f; tabs.push_back({{x, y, 0}, 0.050f * ss(2.45f, 1.7f, x) * mix(1.f, 0.6f, ss(-2.f, -5.4f, x)) * (0.85f + 0.3f * h01((int)(x * 100), 4, 4))}); }
    for (auto& t : tabs) S.tube({{t.first.x + 0.05f, t.first.y - 0.015f, 0}, {t.first.x - 0.05f, t.first.y + t.second * 0.10f, 0}}, {t.second * 0.9f, t.second}, O{.k = 0.05f, .flat = 0.42f});
    return S;
}

static vector<Part> hadroParts(int far) {
    vector<Part> out; Sculpt T; T.at(HD_JOINT, HD_TURN, {0, 0, 0}, HD_SIZE); const auto fewer = [&](int a, int b) { return std::max(b, far == 0 ? a : far == 1 ? a / 2 : a / 3); };
    out.push_back(ball(T.T(HD_EYE), HD_EYE_R * HD_SIZE, T.Td(HD_EYE_AX), 1.2f, fewer(5, 2), fewer(14, 7), "head", EYEBALL));
    // hooves: broad, blunt, rolled under
    const V td[3] = {{0.90f, 0, -0.44f}, {1, 0, 0}, {0.90f, 0, 0.44f}}; const float tl[3] = {0.40f, 0.50f, 0.40f};
    for (int i = 0; i < 3; i++) { V d = unit(td[i]); out.push_back(horn(V{0.30f, 0.085f, 0.45f} + d * (tl[i] * 0.90f), d + V{0, -0.10f, 0}, 0.135f, 0.088f, {0, -0.15f, 0}, cross(d, V{0, 1, 0}), 1.05f, fewer(5, 2), fewer(10, 5), 0.32f, "toeL", CLAW)); }
    return out;
}

static vector<Bone> hadroBones() {
    return {{"root", "", {0, 2.70f, 0}, {0.9f, 2.65f, 0}}, {"chest", "root", {1.05f, 2.62f, 0}, {2.1f, 2.40f, 0}}, {"neck1", "chest", {2.22f, 2.46f, 0}, {2.78f, 2.74f, 0}}, {"neck2", "neck1", {2.82f, 2.78f, 0}, {3.26f, 3.36f, 0}}, {"head", "neck2", {3.32f, 3.50f, 0}, {4.30f, 3.02f, 0}},
        {"tail1", "root", {-0.8f, 2.80f, 0}, {-1.8f, 2.74f, 0}}, {"tail2", "tail1", {-1.8f, 2.74f, 0}, {-2.9f, 2.65f, 0}}, {"tail3", "tail2", {-2.9f, 2.65f, 0}, {-4.0f, 2.56f, 0}}, {"tail4", "tail3", {-4.0f, 2.56f, 0}, {-5.0f, 2.46f, 0}}, {"tail5", "tail4", {-5.0f, 2.46f, 0}, {-6.0f, 2.36f, 0}},
        {"thighL", "root", {0, 2.50f, 0.36f}, {0.64f, 1.55f, 0.50f}}, {"shinL", "thighL", {0.64f, 1.55f, 0.50f}, {0.0f, 0.74f, 0.45f}}, {"footL", "shinL", {0.0f, 0.74f, 0.45f}, {0.28f, 0.17f, 0.45f}}, {"toeL", "footL", {0.28f, 0.15f, 0.45f}, {0.80f, 0.02f, 0.45f}},
        {"armL", "chest", {2.05f, 1.98f, 0.38f}, {1.76f, 1.28f, 0.42f}}, {"foreL", "armL", {1.76f, 1.28f, 0.42f}, {1.985f, 0.55f, 0.40f}}, {"handL", "foreL", {1.985f, 0.55f, 0.40f}, {2.05f, 0.12f, 0.40f}}, {"fingL", "handL", {2.06f, 0.10f, 0.40f}, {2.14f, 0.0f, 0.40f}}};
}

static Animal hadroAnimal() {
    Herd H; H.knee = {0.64f, 1.55f, 0.50f}; H.ankle = {0.0f, 0.74f, 0.45f}; H.elbow = {1.76f, 1.28f, 0.42f}; H.wrist = {1.985f, 0.55f, 0.40f}; H.groin = {0.98f, 2.2f, 0.45f}; H.pit = {1.70f, 1.85f, 0.45f}; H.scale = 0.0125f; H.headX = 3.30f;
    H.mid = [](V p) { return p.x < 1.f ? mix(2.62f, 2.45f, ss(-4.f, 1.f, p.x)) : mix(2.45f, 2.85f, ss(1.6f, 3.f, p.x)); }; H.girth = [](V p) { return p.x < -0.5f ? mix(0.12f, 0.70f, ss(-6.f, -0.5f, p.x)) : p.x > 2.f ? mix(0.7f, 0.36f, ss(2.f, 3.1f, p.x)) : 0.80f; };
    H.back = {0.044f, 0.040f, 0.026f}; H.flank = {0.120f, 0.096f, 0.052f}; H.warm = {0.150f, 0.090f, 0.042f}; H.belly = {0.270f, 0.220f, 0.145f}; H.legs = {0.080f, 0.064f, 0.040f};
    // broad saddles over the back that break up downward, and a pale streak down the neck
    H.marks = [](Dab& d, V s, V c, float up, float w1, float w2, float w3) {
        const float x = s.x + 0.22f * w1 + 0.10f * w2 + 0.30f * (s.y - 2.7f), b = 0.5f + 0.5f * std::sin(x * 6.2831853f / 1.05f + 1.2f * vnoise({s.x * 0.7f, 2, 5}, 61)), saddle = ss(0.42f, 0.72f, b + 0.28f * w2 + 0.15f * w3) * ss(-0.25f, 0.45f, up); c = mix(c, V{0.024f, 0.021f, 0.015f}, 0.72f * saddle);
        const float pale = ss(0.10f, 0.02f, std::fabs(segDist({s.x, s.y, 0}, {2.35f, 2.46f, 0}, {3.22f, 3.22f, 0}) - 0.04f + 0.05f * w2)); c = mix(c, V{0.27f, 0.21f, 0.13f}, 0.40f * pale * ss(0.1f, 0.4f, s.x - 2.1f));
        Sculpt T; T.at(HD_JOINT, HD_TURN, {0, 0, 0}, HD_SIZE); const V q = (s - HD_JOINT), k = V{q.x * T.c + q.y * T.s, -q.x * T.s + q.y * T.c, q.z} * (1 / HD_SIZE);
        const float crest = segChain(k, {{0.44f, 0.27f, 0}, {0.14f, 0.420f, 0.f}, {-0.16f, 0.510f, 0.f}, {-0.50f, 0.565f, 0.f}, {-0.84f, 0.570f, 0.f}, {-1.12f, 0.530f, 0.f}}), on = ss(0.150f, 0.095f, crest) * ss(0.02f, 0.30f, k.y - 0.25f * std::max(0.f, k.x) + 0.05f * w2);
        if (on > 0) { const float t = k.x + 0.08f * w2, band = ss(0.35f, 0.62f, 0.5f + 0.5f * std::sin(t * 13.5f + 0.9f)), top = ss(-0.02f, 0.05f, k.y - (0.52f - 0.10f * std::fabs(k.x + 0.6f)) + 0.02f * w3); V cc = mix(V{0.096f, 0.054f, 0.035f}, V{0.040f, 0.030f, 0.023f}, 0.85f * band * ss(0.20f, -0.15f, k.x)); cc = mix(cc, V{0.150f, 0.098f, 0.058f}, 0.50f * (1 - top)); cc = mix(cc, V{0.200f, 0.165f, 0.108f}, ss(-0.16f, 0.16f, k.x + 0.12f * w2 + 0.05f * w3)); c = mix(c, cc * (1 + 0.30f * w3), on); }                                  // (bone at the root, where it grows out of the brow; dull rust and dark rings further up)
        if (k.x > -0.1f && k.x < 1.2f) { const float eye = ss(0.13f, 0.06f, len(k - HD_EYE) + 0.02f * w3), bill = ss(0.72f, 0.82f, k.x + 0.03f * w2), stripe = ss(0.05f, 0.015f, segDist(k, HD_EYE, {-0.05f, 0.10f, 0.16f}) + 0.02f * w2 - 0.01f); c = mix(c, V{0.026f, 0.022f, 0.017f}, 0.85f * std::max(eye, 0.7f * stripe)); c = mix(c, V{0.105f, 0.088f, 0.062f} * (1 + 0.2f * w3), 0.85f * bill); d.rough = mix(d.rough, 0.42f, std::max(eye, bill * 0.8f)); }
        return c; };
    Animal A = herdAnimal("hadro", hadro, hadroParts, hadroBones(), H);
    A.cell = 0.0115f; A.tris[0] = 15000; A.tris[1] = 5200; A.tris[2] = 1900;
    A.care = [](V p) { float c = 1; if (p.x > 3.2f) c = 3; const V e = HD_JOINT; if (len(p - e) < 0.45f && p.x > 3.4f) c = 5; if (p.y < 1.3f) c = std::max(c, 1.8f); return c; };
    A.chart = [](V p, V n, const Sculpt::Look& l, const Sculpt& S) { float leg, foot, arm; herdLimbs(l, S, leg, foot, arm); if (arm > 0.5f && p.y < 1.75f) return n.z > 0 ? 7 : 8; if (p.y < 0.30f && p.x < 1.3f) return n.y < -0.25f || n.x < -0.4f ? 5 : 4; if (p.y < 0.92f && p.x < 1.3f) return n.z > 0 ? 12 : 13; if (p.y < 2.05f + 0.25f * std::fabs(p.x - 0.3f) && p.x < 1.0f && p.x > -0.8f && leg > 0.05f) return n.z > -0.05f ? 3 : 2; if (p.x + 0.45f * (p.y - 3.3f) * (p.y > 3.3f ? -1 : 0) > 3.24f || (p.y > 3.72f)) return 6; return p.x < -1.2f ? 14 : p.x < 0.12f ? 15 : p.x < 1.92f ? 1 : 16; };                // (cut across the hips and the shoulders: a sheet with holes in it for the legs could not be laid flat)
    A.dense = [](int c) { return c == 6 ? 1.6f : c == 5 ? 0.7f : 1.f; };
    A.soft = [](V p) { if (p.x > 3.45f || p.y > 3.75f) return 0.02f; if (p.x > 2.9f) return 0.07f; if (p.y < 0.3f) return 0.03f; if (p.y < 1.8f) return 0.055f; return 0.12f; };
    return A;
}
