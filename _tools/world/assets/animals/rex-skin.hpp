// The Tyrannosaurus' hide: what the scales are like from place to place, where the skin folds, and its colours.
// The scales follow the skin impressions there are (pebbles a centimetre or so across, larger ones strewn among them);
// the broad scutes on the feet follow birds and the known feet of its relatives. The colours are a guess: dark above and
// pale below, as most large animals of open country are, with bars that the eye loses at a distance.
#pragma once
#include "skin.hpp"

// a place on the head, in the skull's own measure (see rex.hpp)
static V rexSkull(V p, float turn = HEAD_TURN) { const V q = (p - JAW_AT); const float c = std::cos(-turn), s = std::sin(-turn); return V{q.x * c - q.y * s, q.x * s + q.y * c, q.z} * (1 / HEAD) + SKULL0; }
// The edges of the lips along the head (skull space; the jaw's with the mouth shut), and how near a point is to them.
static float rexLip(V k, bool jaw) {
    const auto& L = jaw ? LIP_LO : LIP_UP; float d = 9; for (size_t i = 1; i < L.size(); i++) d = std::min(d, segDist({k.x, k.y, 0}, {L[i - 1].x, L[i - 1].y, 0}, {L[i].x, L[i].y, 0})); return d;
}
static float rexHeadness(V p) { return ss(3.44f, 3.66f, p.x + 0.35f * (p.y - 4.0f) * (p.y > 4 ? -1 : 0.6f)); }
static const V R_HIP{0, 3.05f, 0.36f}, R_KNEE{0.72f, 1.92f, 0.56f}, R_ANKLE{0.12f, 0.90f, 0.50f}, R_BALL{0.46f, 0.20f, 0.46f};
static bool rexLeg(const Sculpt::Look& l, const Sculpt& S, float& leg, float& foot, float& arm, float& toe) { leg = foot = arm = toe = 0; for (auto& g : l.g) { const string& n = S.groups[g.first]; if (n.find("arm") != string::npos || n.find("fore") != string::npos || n.find("hand") != string::npos) { if (n.find("chest") == string::npos) arm += g.second; } else if (n.find("toe") != string::npos) { toe += g.second; foot += g.second; } else if (n.find("foot") != string::npos) foot += g.second; else if (n.find("shin") != string::npos || n == "thighL") leg += g.second; } return true; }

static Hide rexHide(V p, V n, const Sculpt::Look& l, const Sculpt& S) {
    Hide h; float leg, foot, arm, toe; rexLeg(l, S, leg, foot, arm, toe); const float head = rexHeadness(p) * (1 - arm);
    h.along = {1, 0, 0}; h.r = 0.0112f; h.rise = 0.0025f; h.big = 0.045f; h.bigr = 0.0175f;
    // (never one size for long: they run from fine on the throat to large on the flank and the back, and everywhere in patches)
    const float patch = fbm(p * 1.9f, 3, 61), flanks = ss(-1.6f, -0.2f, p.x) * ss(2.85f, 2.35f, p.x) * ss(0.75f, 0.1f, std::fabs(n.y)); h.r = 0.0096f + 0.0036f * flanks; h.big += 0.10f * flanks * ss(-0.10f, 0.30f, patch); h.bigr += 0.0105f * flanks; h.rise += 0.0013f * flanks; h.crease = 0.0044f;
    const float under = ss(0.2f, -0.75f, n.y), top = ss(0.45f, 0.9f, n.y);
    // belly and the underside of the tail: broad flat scales that lie across; the back: coarser, with the largest along its middle
    if (head < 0.5f && foot < 0.3f && arm < 0.3f) { h.r = mix(h.r, 0.0115f, under); h.along = unit(V{0.15f, 0.2f, 1}); h.stretch = 1 + 0.5f * under; h.rise = mix(h.rise, 0.0021f, under); h.big *= 1 - under; const float back = ss(-0.05f, 0.7f, n.y); h.r = mix(h.r, 0.0144f, back); h.rise = mix(h.rise, 0.0040f, back); h.big += 0.08f * back; h.bigr = mix(h.bigr, 0.0320f, back); const float mid = top * ss(0.10f, 0.03f, p.z); h.big += 0.12f * mid; h.bigr = mix(h.bigr, 0.038f, mid); }
    // the neck's side and the hollows of the limbs: finer, so that it can fold
    const float neck = ss(2.45f, 2.9f, p.x) * (1 - head); h.r = mix(h.r, 0.0118f, neck); h.rise = mix(h.rise, 0.0031f, neck); h.r = mix(h.r, 0.0094f, neck * ss(3.75f, 3.35f, p.y - (p.x - 3) * 0.9f)); if (head < 0.5f) h.r *= 1 + 0.34f * cl(patch * 1.6f, -0.8f, 1.f); h.crease += 0.0046f * neck * ss(4.35f, 3.7f, p.y - (p.x - 3) * 0.9f) + 0.0030f * neck * ss(2.7f, 3.0f, p.x);
    const float knee = ss(0.40f, 0.12f, len(p - R_KNEE)), ankle = ss(0.30f, 0.08f, len(p - R_ANKLE)), groin = ss(0.55f, 0.1f, len(p - V{1.05f, 2.62f, 0.45f})), pit = ss(0.42f, 0.1f, len(p - V{2.12f, 2.62f, 0.55f})), tailroot = ss(0.6f, 0.1f, len(p - V{-0.8f, 3.0f, 0.35f}));
    h.crease += 0.0060f * std::max(knee, ankle) + 0.0034f * groin + 0.0020f * pit + 0.0036f * tailroot; h.r *= 1 - 0.12f * std::max(std::max(knee, pit), groin);
    if (arm > 0.3f) { h.r = 0.0082f; h.big = 0.06f; h.bigr = 0.0135f; h.rise = 0.0021f; h.crease = 0.0032f; h.stretch = 1; }
    if (leg > 0.3f && p.y < 1.9f) { const float down = ss(1.9f, 0.9f, p.y); h.r = mix(h.r, 0.0112f, down); h.rise = mix(h.rise, 0.0034f, down); h.big = 0.09f; h.bigr = 0.024f; h.along = {0, 0, 1}; h.stretch = 1; }
    // the foot: broad scutes across the front of it and along the top of each toe, small knobs under it
    if (foot > 0.3f) {
        const V ax = unit(R_BALL - R_ANKLE), side{0, 0, 1}; const bool on = p.y > 0.26f; const V fw = on ? unit(cross(side, ax)) * -1.f : V{0, 1, 0}; const float front = ss(0.25f, 0.75f, std::fabs(dot(n, fw)) * (dot(n, fw) * (on ? (fw.x > 0 ? 1 : -1) : 1) > 0 ? 1.f : 0.f));
        h.big = 0; h.crease = 0.0020f; h.rise = 0.0025f; h.r = 0.0105f; h.stretch = 1; h.along = side;
        if (front > 0.3f) { h.r = mix(0.012f, on ? 0.025f : 0.0185f, front); h.stretch = mix(1.2f, 2.4f, front); h.rise = 0.0046f; if (!on) { const float a = std::atan2(p.z - 0.46f, p.x - 0.30f); h.along = V{-std::sin(a), 0, std::cos(a)}; } }
        if (n.y < -0.35f && p.y < 0.2f) { h.r = 0.0062f; h.rise = 0.0016f; h.stretch = 1; }
    }
    // the head: fine round the eye and on the lips, coarse and rough along the nose and on the brow
    if (head > 0.02f) {
        const V k = rexSkull(p); const float eye = ss(0.17f, 0.075f, len(k - EYE)), nose = std::max(ss(0.30f, 0.80f, n.y) * ss(0.35f, 0.6f, k.x), 0.8f * ss(1.10f, 1.40f, k.x)), brow = ss(0.13f, 0.06f, std::min(segDist(k, {0.34f, 0.53f, 0.30f}, {0.60f, 0.54f, 0.24f}), segDist(k, {0.60f, 0.54f, 0.24f}, {0.80f, 0.48f, 0.17f}))), cheek = ss(0.32f, 0.1f, k.x);
        const V j = rexSkull(p, HEAD_TURN - JAW_REST); const bool low = p.y < JAW_AT.y + std::tan(HEAD_TURN - JAW_REST * 0.5f) * (p.x - JAW_AT.x); const float lip = std::max(ss(0.062f, 0.026f, rexLip(k, false)), ss(0.056f, 0.022f, rexLip(j, true)));
        float r = low ? 0.0122f : 0.0104f, rise = 0.0027f, big = 0.08f, bigr = 0.0195f, crease = 0.0028f; r = mix(r, 0.0155f, std::max(nose, brow)); rise = mix(rise, 0.0050f, std::max(nose, brow)); big = mix(big, 0.14f, std::max(nose, brow)); bigr = mix(bigr, 0.027f, std::max(nose, brow));
        r = mix(r, 0.0046f, eye * (1 - brow)); rise = mix(rise, 0.0011f, eye * (1 - brow)); r = mix(r, 0.0140f, lip); rise = mix(rise, 0.0046f, lip); big *= 1 - std::max(eye, lip); crease = mix(crease, 0.0036f, eye * (1 - brow)); crease = std::max(crease, 0.0040f * cheek);
        h.r = mix(h.r, r, head); h.rise = mix(h.rise, rise, head); h.big = mix(h.big, big, head); h.bigr = mix(h.bigr, bigr, head); h.crease = mix(h.crease, crease, head); h.stretch = 1; h.along = lip > 0.4f ? V{0, 1, 0} : V{1, 0, 0}; if (lip > 0.4f) h.stretch = 1.35f;
    }
    if (p.x < -1.2f) { const float t = ss(-1.2f, -6.8f, p.x); h.r = mix(h.r, 0.0076f, t); h.bigr = mix(h.bigr, 0.015f, t); h.rise *= 1 - 0.4f * t; }
    return h;
}

static const struct { const char* b; V ax; float every, drawn; } REX_FOLDS[] = {{"root", {1, 0, 0}, 0.075f, 3.4f}, {"ribs", {1, 0.1f, 0}, 0.075f, 3.4f}, {"chest", {1, 0.4f, 0}, 0.065f, 3.2f}, {"neck", {0.78f, 0.62f, 0}, 0.055f, 3.8f}, {"neck2", {0.76f, 0.65f, 0}, 0.050f, 4.0f}, {"neck3", {0.88f, 0.48f, 0}, 0.045f, 3.6f}, {"head", {0.9f, 0.4f, 0.1f}, 0.030f, 2.0f}, {"jaw", {0.95f, -0.3f, 0}, 0.032f, 2.2f},
    {"thighL", {0.54f, -0.84f, 0.05f}, 0.062f, 3.0f}, {"shinL", {-0.5f, -0.86f, 0}, 0.045f, 3.0f}, {"footL", {0.42f, -0.9f, 0}, 0.032f, 3.2f}, {"toeL", {1, 0, 0}, 0.030f, 3.0f}, {"toeAL", {0.885f, 0, -0.466f}, 0.028f, 3.0f}, {"toeBL", {1, 0, 0}, 0.028f, 3.0f}, {"toeCL", {0.815f, 0, 0.58f}, 0.028f, 3.0f}, {"armL", {-0.3f, -0.95f, 0}, 0.030f, 3.0f}, {"foreL", {0.8f, -0.6f, 0}, 0.022f, 3.0f}, {"handL", {0.75f, -0.65f, 0}, 0.018f, 2.6f},
    {"tail1", {1, 0, 0}, 0.070f, 3.4f}, {"tail2", {1, 0, 0}, 0.062f, 3.4f}, {"tail3", {1, 0, 0}, 0.055f, 3.2f}, {"tail4", {1, 0, 0}, 0.045f, 3.0f}, {"tail5", {1, 0, 0}, 0.036f, 3.0f}, {"tail6", {1, 0, 0}, 0.028f, 3.0f}};

static vector<Bone> rexBones() {
    return {{"root", "", {0, 3.15f, 0}, {1.0f, 3.15f, 0}}, {"chest", "root", {1.15f, 3.20f, 0}, {2.35f, 3.30f, 0}}, {"ribs", "chest", {1.70f, 3.10f, 0}, {2.0f, 3.05f, 0}}, {"neck", "chest", {2.42f, 3.36f, 0}, {2.82f, 3.66f, 0}}, {"neck2", "neck", {2.85f, 3.70f, 0}, {3.18f, 3.98f, 0}}, {"neck3", "neck2", {3.22f, 4.02f, 0}, {3.55f, 4.18f, 0}}, {"head", "neck3", {3.60f, 4.20f, 0}, {5.24f, 4.04f, 0}}, {"jaw", "head", JAW_AT, {4.72f, 3.46f, 0}},
        {"lidL", "head", {}, {}}, {"eyeL", "head", {}, {}}, {"tail1", "root", {-0.65f, 3.24f, 0}, {-1.6f, 3.30f, 0}}, {"tail2", "tail1", {-1.6f, 3.30f, 0}, {-2.6f, 3.30f, 0}}, {"tail3", "tail2", {-2.6f, 3.30f, 0}, {-3.6f, 3.31f, 0}}, {"tail4", "tail3", {-3.6f, 3.31f, 0}, {-4.6f, 3.35f, 0}}, {"tail5", "tail4", {-4.6f, 3.35f, 0}, {-5.6f, 3.41f, 0}}, {"tail6", "tail5", {-5.6f, 3.41f, 0}, {-6.90f, 3.52f, 0}},
        {"thighL", "root", R_HIP, R_KNEE}, {"shinL", "thighL", R_KNEE, R_ANKLE}, {"footL", "shinL", R_ANKLE, R_BALL}, {"toeL", "footL", R_BALL, {0.60f, 0.14f, 0.46f}}, {"toeAL", "toeL", {0.65f, 0.13f, 0.365f}, {1.152f, 0.08f, 0.154f}}, {"toeBL", "toeL", {0.72f, 0.14f, 0.465f}, {1.38f, 0.09f, 0.478f}}, {"toeCL", "toeL", {0.64f, 0.13f, 0.582f}, {1.106f, 0.08f, 0.912f}},
        {"armL", "chest", REX_ARM + V{2.36f, 2.74f, 0.50f}, REX_ARM + V{2.22f, 2.38f, 0.585f}}, {"foreL", "armL", REX_ARM + V{2.22f, 2.37f, 0.585f}, REX_ARM + V{2.45f, 2.19f, 0.53f}}, {"handL", "foreL", REX_ARM + V{2.45f, 2.19f, 0.53f}, REX_ARM + V{2.79f, 1.945f, 0.520f}}};
}

static void rexPaint(Dab& d) {
    const V p = d.p, n = d.n; if (d.kind == TOOTH) { const float g = 0.75f + 0.25f * vnoise({d.u * 26, d.w * 3, 1}, 3); const float stain = 0.5f + 0.5f * vnoise({d.u * 5, d.w * 4, d.p.x * 31}, 4); const float old = 0.5f + 0.5f * vnoise({d.p.x * 11, 7, d.p.z * 5}, 9);         // (no two the same age: some new and pale, some brown half their length)
        d.colour = mix(V{0.082f, 0.040f, 0.017f}, V{0.43f, 0.325f, 0.185f}, ss(0.18f + 0.24f * old, 0.60f + 0.26f * old, d.w + 0.32f * (stain - 0.5f))) * g * (1.16f - 0.44f * old); d.colour = mix(d.colour, V{0.44f, 0.36f, 0.23f}, 0.35f * (1 - old) * ss(0.8f, 1.f, d.w)); d.rough = 0.24f + 0.12f * (1 - g); return; }
    if (d.kind == CLAW) { const float g = 0.5f + 0.5f * vnoise({d.u * 14, d.w * 2.2f, 4}, 5), q = 0.5f + 0.5f * vnoise({d.u * 60, d.w * 3, 9}, 6); d.colour = mix(V{0.050f, 0.039f, 0.029f}, V{0.020f, 0.017f, 0.015f}, g) * (0.8f + 0.4f * q); d.colour = mix(d.colour, V{0.11f, 0.090f, 0.065f}, 0.28f * ss(0.70f, 1.f, d.w) * (0.4f + 0.6f * q)); d.colour = mix(d.colour, V{0.070f, 0.053f, 0.038f}, 0.5f * ss(0.20f, 0.03f, d.w)) * 0.75f; d.rough = mix(0.34f, 0.62f, q * 0.6f + 0.4f * ss(0.4f, 0.0f, d.w)); return; }
    if (d.kind == EYEBALL) { // a round pupil, an amber iris with threads and a dark rim, then the dark of the eye
        const float a = d.u * 6.2831853f, r = d.w * EYE_CAP / 1.25f; const V c{std::cos(a), std::sin(a), 0}; const float th = 0.5f + 0.5f * vnoise(c * 9.f + V{0, 0, r * 2.2f}, 11), t2 = 0.5f + 0.5f * vnoise(c * 24.f + V{0, 0, r * 3}, 12), rr = r + 0.012f * (th - 0.5f); V iris = mix(V{0.46f, 0.17f, 0.018f}, V{0.78f, 0.45f, 0.070f}, ss(0.25f, 0.42f, rr) * (0.45f + 0.55f * t2)); iris = iris * (0.70f + 0.45f * th); iris = mix(iris, V{0.24f, 0.070f, 0.010f}, 0.55f * ss(0.33f, 0.26f, rr));
        iris = iris * 1.2f; d.colour = mix(V{0.0035f, 0.003f, 0.003f}, iris, ss(0.255f, 0.275f, rr)); d.colour = mix(d.colour, V{0.012f, 0.007f, 0.004f}, ss(0.93f, 1.0f, rr));            // (the iris fills all that the lids leave open, as a crocodile's does: a dark ring of white would be all one sees of it from behind)
        d.rough = 0.035f; return; }
    if (d.kind == LID) { const float f = 0.5f + 0.5f * vnoise({d.u * 5, d.w * 26, 2}, 8); d.colour = V{0.040f, 0.032f, 0.025f} * (0.75f + 0.5f * f); d.rough = 0.5f; return; }
    // ---- where on the animal. Colour goes by whole scales, so it is looked up at the middle of the scale one is on
    const V s = d.edge > 0 ? mix(p, d.sp, 0.85f) : p; const float head = rexHeadness(p); float low = 0, arm = 0, thigh = 0; for (auto& b : d.bones) { static const auto B = rexBones(); const string& m = B[b.first].name; if (m == "shinL" || m == "footL" || m.rfind("toe", 0) == 0) low += b.second; if (m == "armL" || m == "foreL" || m == "handL") arm += b.second; if (m == "thighL") thigh += b.second; }
    const float w1 = fbm(s * 1.3f, 3, 21), w2 = fbm(s * 4.2f, 3, 22), w3 = fbm(s * 13.f, 2, 23), one = d.srnd - 0.5f;
    // dark above, pale below: by which way the skin faces and how high it is on the body there
    float mid = p.x < 1.4f ? mix(3.36f, 3.02f, ss(-2.f, 1.4f, p.x)) : p.x < 3.5f ? mix(3.02f, 4.0f, ss(1.9f, 3.4f, p.x)) : 4.02f, girth = p.x < -0.5f ? mix(0.05f, 0.62f, ss(-7.f, -0.5f, p.x)) : p.x > 2.4f ? mix(0.8f, 0.45f, ss(2.4f, 3.4f, p.x)) : 0.85f;
    const float up = cl(0.55f * n.y + 0.60f * (s.y - mid) / girth, -1.2f, 1.2f) + 0.24f * w1 + 0.12f * w2 + 0.10f * one + (0.62f * thigh + 0.45f * low) * ss(-0.15f, 0.55f, n.z)            // (the outside of a leg is coloured as the flank over it is)
        + 0.62f * ss(0.72f, 0.22f, len(p - V{2.02f, 2.50f, 0.60f})) * ss(-0.95f, -0.45f, n.y);           // (and so is the wall of the chest behind the arm: left as pale as the belly, it lay there like a patch of haze when the arm is lifted)
    const V back{0.0262f, 0.0216f, 0.0160f}, flank{0.0890f, 0.0620f, 0.0340f}, warm{0.114f, 0.0670f, 0.0300f}, belly{0.138f, 0.103f, 0.061f};
    V c = mix(belly, flank, ss(-0.85f, -0.12f, up)); c = mix(c, warm, 0.50f * ss(0.1f, 0.6f, w1 + 0.4f * w2 + 0.2f)); c = mix(c, back, ss(0.02f, 0.60f, up) * (1 - 0.55f * ss(-4.8f, -6.4f, p.x)));        // (the tail pales toward its end: as dark as the back it was a thing dipped in ink)
    // the bars: bent, of uneven width, broken into patches, gone before the belly
    if (head < 0.9f) { const float x = s.x + 0.20f * w1 + 0.07f * w2 + 0.22f * (s.y - mid) * (s.x > -0.6f ? 1 : 0.4f), f = 2.35f + 0.5f * ss(-1.f, -6.f, s.x), b = 0.5f + 0.5f * std::sin(x * f * 6.2831853f * 0.62f + 1.3f * vnoise({s.x * 0.9f, 3, 1}, 31)); const float bar = ss(0.56f, 0.70f, b + 0.42f * w2 + 0.30f * w3 + 0.22f * one) * ss(-0.55f, 0.15f, up) * (1 - head) * (1 - 0.50f * low) * (1 - arm) * (1 - 0.75f * ss(-5.2f, -6.4f, s.x)); c = mix(c, V{0.0105f, 0.0090f, 0.0074f}, 0.92f * bar); 
        const float edge = ss(0.30f, 0.5f, b + 0.32f * w2) * ss(0.62f, 0.46f, b + 0.32f * w2) * ss(-0.6f, 0.f, up) * (1 - head); c = mix(c, V{0.120f, 0.082f, 0.046f}, 0.20f * edge); }
    // blotches and single odd scales
    c = c * (1 + 0.26f * w2 + 0.22f * w3); c = mix(c, V{0.034f, 0.028f, 0.020f}, 0.55f * ss(0.38f, 0.62f, w3 + 0.25f * w2) * ss(-0.5f, 0.2f, up)); c = c * (1 + 0.44f * one * (1 - 0.65f * low)); if (d.sr > 0.0250f) c = mix(c, d.srnd > 0.62f ? c * 1.06f : c * 0.60f, 0.7f * ss(-0.5f, 0.0f, up));
    // Dust and wear stay on what bulges, and the hollows round it are darker: that is what draws the thigh and the shoulder when
    // the sun stands behind the one who looks and throws no shadow on them
    if (head < 0.9f && arm < 0.5f) { const float turned = ss(0.30f, 0.85f, std::fabs(n.x)), hol = std::max(std::max(ss(0.50f, 0.10f, len(p - V{1.12f, 2.62f, 0.50f})), 0.8f * ss(0.45f, 0.10f, len(p - V{2.12f, 2.55f, 0.55f}))), 0.8f * ss(0.55f, 0.10f, len(p - V{-0.72f, 2.92f, 0.36f}))); c = c * (1 - (0.16f * turned + 0.34f * hol) * (1 - head) * (1 - 0.6f * low)); c = c * (1 - 0.42f * ss(0.15f, -0.65f, n.z) * ss(2.75f, 2.35f, p.y) * ss(1.4f, 1.1f, p.x) * (1 - 0.5f * low)); }
    // ---- the head
    float lipw = 0, eyew = 0, browk = 0;
    if (head > 0.01f) {
        const V k = rexSkull(s), k0 = rexSkull(p); const V j = rexSkull(p, HEAD_TURN - JAW_REST); const bool lowj = p.y < JAW_AT.y + std::tan(HEAD_TURN - JAW_REST * 0.5f) * (p.x - JAW_AT.x);
        const float de = len(k0 - EYE); eyew = ss(0.104f, 0.076f, de + 0.012f * w3); browk = ss(0.11f, 0.05f, std::min(segDist(k, {0.34f, 0.49f, 0.29f}, {0.60f, 0.55f, 0.24f}), segDist(k, {0.60f, 0.55f, 0.24f}, {0.84f, 0.48f, 0.16f})) + 0.03f * w2); lipw = std::max(ss(0.034f, 0.010f, rexLip(k0, false)), ss(0.030f, 0.008f, rexLip(j, true)));
        const float roof = ss(0.35f, 0.85f, n.y) * ss(0.4f, 0.7f, k.x), nostril = ss(0.062f, 0.026f, len(V{k0.x - 1.50f, k0.y - 0.262f, 0})) * ss(1.3f, 1.4f, k0.x);
        // How high on the side of the face: 0 at the lip, 1 at the roof, wherever along the snout. By that the dark of the
        // roof comes down over the very tip as well, and no pale end is left there like a beak.
        const float top = k.x < 0.7f ? 0.57f : mix(0.57f, 0.34f, ss(0.6f, 1.75f, k.x)), lipy = k.x < 0.66f ? -0.06f : lipAt(LIP_UP, std::min(k.x, 1.58f)).y, high = (k.y - lipy) / (top - lipy) + 0.13f * w1 + 0.12f * w2 + 0.10f * w3 + 0.22f * std::max(0.f, n.y) + 0.10f * ss(1.36f, 1.60f, k.x);
        V f = lowj ? mix(V{0.205f, 0.150f, 0.090f}, V{0.086f, 0.059f, 0.034f}, ss(-0.33f, -0.12f, j.y + 0.06f * w2 + 0.04f * w3 + 0.12f * ss(1.15f, 1.5f, j.x))) : mix(V{0.118f, 0.077f, 0.042f}, V{0.0220f, 0.0190f, 0.0155f}, ss(0.22f, 0.80f, high) * (1 - 0.36f * ss(1.18f, 1.46f, k.x + 0.16f * w2)));
        f = mix(f, V{0.128f, 0.070f, 0.036f}, 0.40f * ss(0.15f, 0.03f, segDist(k, {0.74f, 0.36f, 0.2f}, {1.04f, 0.18f, 0.17f}) + 0.05f * w2) * (lowj ? 0.f : 1.f));                    // a breath of rust in the hollow before the eye
        // The eye is to be found at a glance: the brow over it nearly black, paler hide behind and below it, then a thin dark rim that the iris burns in
        f = mix(f, V{0.0190f, 0.0165f, 0.0140f}, 0.80f * browk); const float pale = ss(0.215f, 0.115f, de + 0.035f * w2) * (1 - browk) * ss(0.60f, 0.40f, k.y); f = mix(f, V{0.172f, 0.112f, 0.060f}, 0.60f * pale);
        const float bar = ss(0.075f, 0.02f, segDist(k, {0.42f, 0.33f, 0.29f}, {0.20f, 0.08f, 0.33f}) - 0.012f + 0.05f * w2); f = mix(f, V{0.030f, 0.024f, 0.018f}, 0.70f * bar);       // a dark stripe from behind the eye down the cheek
        f = f * (1 + 0.30f * w2 + 0.24f * w3) * (1 + 0.36f * one); f = mix(f, V{0.0125f, 0.0105f, 0.0090f}, 0.92f * eyew); f = mix(f, V{0.052f, 0.038f, 0.027f} * (1 + 0.9f * one), 0.60f * lipw); if (!lowj) f = f * (1 + 0.55f * w3 * ss(0.8f, 1.2f, k.x)); f = mix(f, V{0.0150f, 0.0130f, 0.0115f}, 0.85f * nostril); f = f * (1 - 0.18f * ss(1.42f, 1.62f, lowj ? j.x + 0.06f : k0.x)); f = f * (1 + 0.16f * roof * w3); c = mix(c, f, head);
    }
    // ---- legs: darker toward the ground, then the dust and mud of it
    c = mix(c, V{0.074f, 0.056f, 0.038f} * (1 + 0.55f * w2 + 0.45f * w3 + 0.55f * one), low * mix(0.45f, 0.80f, ss(1.5f, 0.5f, p.y))); if (arm > 0) c = mix(c, V{0.088f, 0.063f, 0.039f} * (1 + 0.25f * w3 + 0.3f * one), 0.7f * arm);
    const float groove = 1 - d.edge, mud = cl(ss(1.05f, 0.10f, p.y + 0.42f * w2 + 0.22f * w3) * (0.60f + 0.45f * groove + 0.4f * w3), 0, 1); c = mix(c, V{0.060f, 0.043f, 0.028f}, 0.74f * mud);
    // mud that has dried on the shin and the foot: pale plates with a hard edge, cracked, gone where the skin bends
    const float cake = ss(0.02f, 0.10f, fbm(p * 5.5f + V{3, 1, 7}, 4, 51) - 0.25f - 0.40f * ss(0.55f, 1.25f, p.y) + 0.10f * ss(0.4f, 0.15f, p.y)) * ss(1.45f, 1.0f, p.y) * ss(0.05f, 0.12f, p.y) * low * (1 - 0.7f * ss(0.03f, 0.10f, std::fabs(vnoise(p * 34.f, 52)) < 0.05f ? 0.2f : 0.f)); c = mix(c, V{0.128f, 0.100f, 0.071f} * (1 + 0.25f * w3), 0.66f * cake);
    const float dust = cl(0.12f * ss(0.2f, 0.9f, n.y) + 0.34f * ss(2.5f, 0.6f, p.y) + 0.12f * ss(0.0f, 0.6f, w1), 0, 1) * (1 - head * 0.6f); c = mix(c, V{0.122f, 0.090f, 0.058f}, dust * (0.25f + 0.55f * groove) * (0.7f + 0.6f * w2));
    c = c * mix(1.f, 0.48f, groove * (1 - 0.6f * dust - 0.5f * mud) * 0.85f * (1 - 0.15f * low)) * (1 - 0.60f * d.crease) * (1 + 0.18f * d.mid);
    d.rough = 0.47f + 0.07f * w2 - 0.10f * d.mid + 0.36f * groove + 0.08f * w3 + 0.16f * mud - 0.08f * ss(0.1f, 0.8f, n.y) * (1 - dust); d.rough = mix(d.rough, 0.42f - 0.12f * d.mid + 0.26f * groove, head * 0.7f); d.rough = mix(d.rough, 0.30f, 0.7f * lipw); d.rough = mix(d.rough, 0.24f, 0.8f * eyew); d.rough = mix(d.rough, 0.38f, 0.7f * browk * head); if (head > 0.5f) d.rough = mix(d.rough, 0.34f, 0.7f * ss(0.085f, 0.045f, len(V{rexSkull(p).x - 1.50f, rexSkull(p).y - 0.262f, 0}))); d.rough = mix(d.rough, 0.90f, cake);
    // ---- scars: old bites on the snout, a rake down the flank, healed pale
    static const struct { V a, b; float w; } scars[] = {{{4.42f, 4.30f}, {4.62f, 4.13f}, 0.008f}, {{4.47f, 4.32f}, {4.68f, 4.17f}, 0.006f}, {{4.53f, 4.33f}, {4.71f, 4.22f}, 0.005f}, {{0.62f, 3.02f}, {0.30f, 2.42f}, 0.012f}, {{0.72f, 2.96f}, {0.46f, 2.46f}, 0.009f}, {{-1.72f, 3.52f}, {-1.98f, 3.16f}, 0.010f}, {{1.92f, 3.42f}, {1.62f, 3.12f}, 0.009f}};
    float scar = 0; for (auto& q : scars) { const V a{q.a.x, q.a.y, 0}, b{q.b.x, q.b.y, 0}, r{p.x + 0.010f * w3 + 0.02f * w2, p.y, 0}; const float t = cl(dot(r - a, b - a) / dot(b - a, b - a), 0, 1), wd = q.w * (0.35f + 2.6f * t * (1 - t)); scar = std::max(scar, ss(wd, wd * 0.35f, len(r - (a + (b - a) * t)))); }
    if (low < 0.1f && arm < 0.1f && p.z > 0.05f) { c = mix(c, V{0.125f, 0.082f, 0.058f}, 0.42f * scar); d.rough = mix(d.rough, 0.42f, 0.7f * scar); }
    // ---- the mouth and the dark places
    const auto& m = d.look.mat; const float wet = 0.5f + 0.5f * vnoise(p * 60.f, 41); c = mix(c, V{0.012f, 0.010f, 0.009f}, cl(m[1], 0, 1)); const float deep = ss(1.20f, 0.70f, rexSkull(p).x); c = mix(c, mix(V{0.082f, 0.024f, 0.021f}, V{0.030f, 0.0085f, 0.008f}, deep) * (0.8f + 0.3f * wet) * (1 + 0.25f * w3), cl(m[2], 0, 1)); c = mix(c, mix(V{0.110f, 0.040f, 0.035f}, V{0.034f, 0.0185f, 0.0180f}, ss(0.15f, 0.7f, 0.5f + 1.2f * w3)) * (0.85f + 0.3f * wet), cl(m[3], 0, 1)); c = mix(c, mix(V{0.160f, 0.060f, 0.054f}, V{0.075f, 0.027f, 0.025f}, deep) * (0.85f + 0.3f * wet), cl(m[4], 0, 1)); const float in = cl(m[2] + m[3] + m[4], 0, 1); d.rough = mix(d.rough, 0.15f + 0.12f * wet, in);
    d.colour = {cl(c.x, 0.004f, 0.8f), cl(c.y, 0.004f, 0.8f), cl(c.z, 0.004f, 0.8f)}; d.rough = cl(d.rough, 0.05f, 1);
}

static Animal rexAnimal() {
    Animal A; A.name = "rex"; A.sculpt = rex; A.parts = [](int l) { return rexParts(l); }; A.bones = rexBones(); A.cell = 0.0085f; A.tris[0] = 44000; A.tris[1] = 13000; A.tris[2] = 4200;
    Sculpt T; T.at(JAW_AT, HEAD_TURN, SKULL0, HEAD); for (auto& b : A.bones) if (b.name == "lidL") { b.p = T.T(EYE); b.tip = b.p + T.Td(unit(cross({0, 1, 0}, EYE_AX))) * 0.1f; } else if (b.name == "eyeL") { b.p = T.T(EYE); b.tip = b.p + T.Td(EYE_AX) * 0.1f; }
    A.care = [](V p) { const V k = rexSkull(p); float c = 1; if (p.x > 3.5f) c = 5; if (len(k - EYE) < 0.15f) c = 30; if (p.y < 0.35f && p.x < 1.5f) c = 7; if (p.x > 2.0f && p.x < 2.9f && p.y < 2.75f && p.z > 0.38f) c = 6; if (p.y < 1.3f) c = std::max(c, 3.f); return c; };
    A.chart = [](V p, V n, const Sculpt::Look& l, const Sculpt& S) {
        const auto& m = l.mat; if (m[2] + m[3] + m[4] > 0.5f) { if (m[4] > 0.5f) return 16; if (n.z > 0.2f) return 17; const bool low = p.y < JAW_AT.y + std::tan(HEAD_TURN - JAW_REST * 0.5f) * (p.x - JAW_AT.x); return low ? 11 : 10; }
        float leg, foot, arm, toe; rexLeg(l, S, leg, foot, arm, toe); if (arm > 0.5f && p.x > 2.05f) return n.z > 0.1f ? 7 : 8; if (foot > 0.5f && p.y < 0.34f && !(p.x < 0.30f && p.z < 0.36f && p.y > 0.16f)) return n.y < -0.25f || n.x < -0.35f ? 5 : 4; if (p.y < 1.08f && p.x < 1.4f) return n.z > 0 ? 12 : 13;
        const float cut = 2.60f + 0.35f * std::fabs(p.x - 0.35f); if (p.y < cut && p.x < 1.12f && p.x > -0.9f && leg > 0.05f) return n.z > -0.05f ? 3 : 2;
        const float hd = 3.52f - 0.16f * (p.y - 4.0f) * (p.y > 4 ? 1 : 0.3f); if (p.x > hd) { const V j = rexSkull(p, HEAD_TURN - JAW_REST); return p.y < JAW_AT.y + std::tan(HEAD_TURN - JAW_REST * 0.5f) * (p.x - JAW_AT.x) && j.x > 0.40f ? 15 : 6; } return p.x < -1.35f ? 14 : 1; };            // (the lower jaw on its own: left on the head it is a flap that comes to lie over the cheek)
    A.dense = [](int c) { return c < 0 ? 1.f : c == 6 || c == 15 ? 1.75f : c == 7 || c == 8 ? 1.5f : c == 4 ? 1.25f : c == 5 ? 0.6f : c == 2 || c == 13 ? 0.8f : c >= 10 && c <= 11 ? 0.9f : c >= 16 ? 0.75f : 1.f; };
    A.soft = [](V p) { if (p.x > 3.2f) return mix(0.11f, 0.012f, ss(3.67f, 3.87f, p.x)); if (p.x > 1.9f && p.x < 2.95f && p.y < 3.05f && p.z > 0.30f) return mix(0.018f, 0.105f, ss(2.52f, 2.86f, p.y)); if (p.y < 0.4f) return 0.022f; if (p.x < 1.7f) return mix(0.055f, 0.16f, ss(2.1f, 2.6f, p.y)); return 0.11f; };
    A.hide = rexHide; A.throws = 5000000;
    A.relief = [](Dab& d, V q) { static const auto B = rexBones(); const Hide& h = *d.hide; float r = 0, w = 0, f = 0, g = 0; for (auto& b : d.bones) { const string& n = B[b.first].name; for (auto& e : REX_FOLDS) if (n == e.b) {
            // (on the trunk they cross, two ways, and make long shallow lozenges: all one way they hang there like a curtain)
            const bool trunk = n == "root" || n == "ribs" || n == "chest"; const V ax = unit(trunk ? V{e.ax.x, 0.62f, 0} : e.ax), bx = unit(trunk ? V{e.ax.x, -0.80f, 0} : e.ax);
            f += b.second * folds(q, B[b.first].p, ax, e.every, e.drawn, 50); g += b.second * folds(q, B[b.first].p, bx, e.every * (trunk ? 1.5f : 2.3f), e.drawn * (trunk ? 1.1f : 0.8f), 60) * (trunk ? 0.45f : 1.f); w += b.second; } } if (w > 0) { f /= w; g /= w; } const float skin = d.look.mat[0]; r -= (f + 1.9f * g) * h.crease * skin; f = std::max(f, g); d.crease = f * cl(h.crease / 0.0055f, 0, 1) * skin;
        r += 0.0010f * fbm(q * 28.f, 2, 71) * skin; const float in = cl(d.look.mat[2] + d.look.mat[3] + d.look.mat[4], 0, 1); if (in > 0.01f) r += in * (0.0011f * vnoise(q * 95.f, 72) + 0.0016f * std::sin(q.x * 150 + 3 * vnoise(q * 14.f, 73)) * d.look.mat[2]); return r; };
    A.paint = rexPaint;
    // the rib cage breathes: what the chest carries there hangs on a bone of its own
    A.hang = [](vector<std::pair<string, float>>& w, V p) { const float r = ss(0.55f, 1.15f, p.x) * ss(2.55f, 2.1f, p.x) * ss(3.72f, 3.35f, p.y); float take = 0; for (auto& q : w) if (q.first == "chest" || q.first == "root") { const float t = q.second * r * (q.first == "root" ? 0.6f : 1.f); q.second -= t; take += t; } for (auto& q : w) if (q.first == "ribs") q.second += take; };
    return A;
}
