// What the plant-eaters have in common: how their hide goes from place to place, how it folds, and how it is coloured.
// They are seen from thirty metres and more, so their scales are drawn larger than life, or they would not show at all.
#pragma once
#include "skin.hpp"

struct Herd {
    V knee, ankle, elbow, wrist, groin, pit; float scale = 0.0125f, headX = 1e9f;       // the hollows where the skin is finer and folds; half the width of a scale; where the head begins
    std::function<float(V)> mid, girth;                             // the height at which dark back turns to pale belly along the body, and how deep the body is there
    V back, flank, warm, belly, legs;
    std::function<V(Dab&, V, V, float, float, float, float)> marks;     // the kind's own pattern: the dab, the place, the colour so far, how far up the side, three noises
};
static float segChain(V p, const vector<V>& c) { float d = 1e9f; for (size_t i = 0; i + 1 < c.size(); i++) d = std::min(d, segDist(p, c[i], c[i + 1])); return d; }
static void herdLimbs(const Sculpt::Look& l, const Sculpt& S, float& leg, float& foot, float& arm) {
    leg = foot = arm = 0; for (auto& g : l.g) { const string& n = S.groups[g.first]; const auto has = [&](const char* s) { return n.find(s) != string::npos; };
        if (has("fore") || has("hand") || has("fing") || n == "armL") arm += g.second; else if (has("chest,arm")) arm += 0.4f * g.second; if (has("toe") || has("foot") || has("fing") || has("hand")) foot += g.second; if (has("shin") || has("thigh") || has("foot") || has("toe")) leg += g.second; }
}

static Animal herdAnimal(const string& name, std::function<Sculpt()> sculpt, std::function<vector<Part>(int)> parts, vector<Bone> bones, Herd H) {
    Animal A; A.name = name; A.sculpt = sculpt; A.parts = parts; A.bones = bones; A.throws = 1600000;
    A.hide = [H](V p, V n, const Sculpt::Look& l, const Sculpt& S) {
        Hide h; float leg, foot, arm; herdLimbs(l, S, leg, foot, arm); const float under = ss(0.2f, -0.75f, n.y);
        h.r = H.scale * (1 + 0.35f * under); h.along = unit(V{0.15f, 0.2f, 1}); h.stretch = 1 + 0.4f * under; h.rise = 0.0030f; h.big = 0.02f; h.bigr = H.scale * 2.0f; h.crease = 0.0030f;
        const float bend = std::max(std::max(ss(0.36f, 0.08f, len(p - H.knee)), ss(0.28f, 0.06f, len(p - H.ankle))), std::max(ss(0.30f, 0.08f, len(p - H.elbow)), ss(0.24f, 0.06f, len(p - H.wrist)))), slack = std::max(ss(0.6f, 0.1f, len(p - H.groin)), ss(0.5f, 0.1f, len(p - H.pit)));
        h.crease += 0.0040f * bend + 0.0045f * slack; h.r *= 1 - 0.2f * std::max(bend, slack); if (foot > 0.4f) { h.r = H.scale * 1.15f; h.stretch = 1.5f; h.along = {0, 0, 1}; h.big = 0; h.rise = 0.0034f; } if (p.x > H.headX) { h.r = H.scale * 0.75f; h.rise = 0.0020f; h.bigr = H.scale * 1.4f; h.crease = 0.0022f; h.stretch = 1; }
        return h; };
    A.relief = [bones](Dab& d, V q) {
        const Hide& h = *d.hide; float f = 0, w = 0; for (auto& b : d.bones) { const Bone& B = bones[b.first]; const float L = len(B.tip - B.p), every = cl(L * 0.10f, 0.035f, 0.11f); f += b.second * folds(q, B.p, unit(B.tip - B.p), every, 3.3f, 50); w += b.second; } if (w > 0) f /= w; const float skin = d.look.mat[0];
        d.crease = f * cl(h.crease / 0.006f, 0, 1) * skin; return -f * h.crease * skin + 0.0018f * fbm(q * 18.f, 2, 71) * skin; };
    A.paint = [H, bones](Dab& d) {
        const V p = d.p, n = d.n;
        if (d.kind == CLAW) { const float g = 0.5f + 0.5f * vnoise({d.u * 14, d.w * 2.2f, 4}, 5); d.colour = mix(V{0.085f, 0.068f, 0.050f}, V{0.034f, 0.028f, 0.023f}, g) * (0.8f + 0.5f * d.w); d.rough = 0.45f; return; }
        if (d.kind == TOOTH) { const float g = 0.5f + 0.5f * vnoise({d.u * 12, d.w * 9, 1}, 3), ring = 0.5f + 0.5f * std::sin(d.w * 70 + 4 * g); d.colour = mix(V{0.095f, 0.074f, 0.052f}, V{0.30f, 0.25f, 0.175f}, ss(0.05f, 0.7f, d.w + 0.2f * (g - 0.5f))) * (0.82f + 0.22f * g + 0.10f * ring * (1 - d.w)); d.rough = 0.42f + 0.15f * g; return; }      // (their horns and beaks: they show no teeth)
        if (d.kind == EYEBALL) { const float rr = d.w + 0.01f * vnoise({d.u * 30, 1, 2}, 4); d.colour = mix(V{0.004f, 0.0035f, 0.003f}, mix(V{0.11f, 0.055f, 0.016f}, V{0.20f, 0.115f, 0.035f}, 0.5f + 0.5f * vnoise({d.u * 40, d.w * 6, 3}, 9)), ss(0.33f, 0.36f, rr)); d.colour = mix(d.colour, V{0.02f, 0.013f, 0.009f}, ss(0.62f, 0.7f, rr)); d.rough = 0.05f; return; }
        if (d.kind == LID) { d.colour = V{0.04f, 0.032f, 0.025f}; d.rough = 0.5f; return; }
        const V s = d.edge > 0 ? mix(p, d.sp, 0.85f) : p; float low = 0; for (auto& b : d.bones) { const string& m = bones[b.first].name; if (m.rfind("shin", 0) == 0 || m.rfind("foot", 0) == 0 || m.rfind("toe", 0) == 0 || m.rfind("fore", 0) == 0 || m.rfind("hand", 0) == 0 || m.rfind("fing", 0) == 0) low += b.second; }
        const float w1 = fbm(s * 0.9f, 3, 21), w2 = fbm(s * 3.0f, 3, 22), w3 = fbm(s * 9.f, 2, 23), one = d.srnd - 0.5f, up = cl(0.55f * n.y + 0.60f * (s.y - H.mid(p)) / H.girth(p), -1.2f, 1.2f) + 0.24f * w1 + 0.12f * w2 + 0.10f * one;
        V c = mix(H.belly, H.flank, ss(-0.95f, -0.10f, up)); c = mix(c, H.warm, 0.5f * ss(0.1f, 0.6f, w1 + 0.4f * w2 + 0.2f)); c = mix(c, H.back, ss(0.05f, 0.85f, up)); d.rough = 0.74f - 0.10f * d.mid;
        c = c * (1 + 0.24f * w2 + 0.20f * w3) * (1 + 0.36f * one); c = mix(c, H.legs * (1 + 0.3f * w2 + 0.3f * one), 0.75f * low); if (H.marks) c = H.marks(d, s, c, up * (1 - low), w1, w2, w3);
        const float groove = 1 - d.edge, mud = cl(ss(0.70f, 0.05f, p.y + 0.22f * w2 + 0.10f * w3) * (0.6f + 0.4f * groove + 0.3f * w3), 0, 1), dust = cl(0.24f * ss(0.2f, 0.9f, n.y) + 0.25f * ss(1.9f, 0.6f, p.y) + 0.10f * ss(0.f, 0.6f, w1), 0, 1); c = mix(c, V{0.084f, 0.060f, 0.039f}, 0.75f * mud); c = mix(c, V{0.165f, 0.127f, 0.085f}, dust * (0.25f + 0.55f * groove) * (0.7f + 0.6f * w2));
        c = c * mix(1.f, 0.60f, groove * (1 - 0.6f * dust - 0.5f * mud) * 0.8f) * (1 - 0.42f * d.crease) * (1 + 0.14f * d.mid); c = mix(c, V{0.012f, 0.010f, 0.009f}, cl(d.look.mat[1], 0, 1)); d.rough = cl(d.rough + 0.12f * groove + 0.08f * mud, 0.05f, 1); d.colour = {cl(c.x, 0.004f, 0.8f), cl(c.y, 0.004f, 0.8f), cl(c.z, 0.004f, 0.8f)}; };
    return A;
}
