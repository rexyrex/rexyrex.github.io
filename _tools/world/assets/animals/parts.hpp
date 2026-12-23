// What is not flesh: teeth, claws, horn, eyeballs and the lids that close over them. Each is a small mesh of its own,
// rigid on one bone, described for the z >= 0 side and mirrored with the rest.
#pragma once
#include "sculpt.hpp"
enum Kind { HIDE = 0, TOOTH = 1, CLAW = 2, EYEBALL = 3, LID = 4 };
struct Part { vector<V> P, N; vector<float> U, W; vector<uint32_t> I; string bone; int kind; bool mid = false; };           // U round it (0..1), W along it (0 root .. 1 tip); mid: stands on the midline, is not mirrored
static void smooth(Part& p) {
    p.N.assign(p.P.size(), {0, 0, 0}); for (size_t t = 0; t < p.I.size(); t += 3) { const V n = cross(p.P[p.I[t + 1]] - p.P[p.I[t]], p.P[p.I[t + 2]] - p.P[p.I[t]]); for (int k = 0; k < 3; k++) p.N[p.I[t + k]] = p.N[p.I[t + k]] + n; }
    // (the seam where the round closes is two rows of the same points)
    std::map<std::array<int, 3>, V> at; auto key = [](V v) { return std::array<int, 3>{(int)std::lround(v.x * 2e4f), (int)std::lround(v.y * 2e4f), (int)std::lround(v.z * 2e4f)}; };
    for (size_t i = 0; i < p.P.size(); i++) { auto& q = at[key(p.P[i])]; q = q + p.N[i]; } for (size_t i = 0; i < p.P.size(); i++) p.N[i] = unit(at[key(p.P[i])]);
}
// a horn: from `base` along `d`, `L` long, bending toward `bend` by that much of its length at the tip; `r` thick at the
// root, `flat` of that across (`side`: the direction it is flattened in); `taper`: 1 a cone, less: stout until near the tip
static Part horn(V base, V d, float L, float r, V bend, V side, float flat, int rings, int sides, float taper, const string& bone, int kind) {
    Part p; p.bone = bone; p.kind = kind; d = unit(d); const V s0 = unit(side - d * dot(side, d));
    for (int i = 0; i <= rings; i++) { const float t = 1 - std::pow(std::max(1e-5f, 1 - (float)i / rings), 1.7f), q = std::pow(std::max(1e-5f, 1 - t), taper) * r; const V c = base + (d * t + bend * (t * t)) * L, tan = unit(d + bend * (2 * t)), s = unit(s0 - tan * dot(s0, tan)), u = cross(tan, s);
        for (int k = 0; k <= sides; k++) { const float a = k * 6.2831853f / sides; p.P.push_back(c + s * (std::cos(a) * q * flat) + u * (std::sin(a) * q)); p.U.push_back((float)k / sides); p.W.push_back(t); } }
    const int w = sides + 1; for (int i = 0; i < rings; i++) for (int k = 0; k < sides; k++) { const uint32_t a = i * w + k, b = a + 1, c = a + w, e = c + 1; if (i < rings - 1) p.I.insert(p.I.end(), {a, b, e, a, e, c}); else p.I.insert(p.I.end(), {a, b, c}); }
    smooth(p); return p;
}
// the front of a ball: rings about the axis A, W 0 at its middle
static Part ball(V c, float R, V A, float half, int rings, int sides, const string& bone, int kind) {
    Part p; p.bone = bone; p.kind = kind; A = unit(A); const V f = unit(cross({0, 1, 0}, A)), u = cross(A, f);
    for (int i = 0; i <= rings; i++) for (int k = 0; k <= sides; k++) { const float t = (float)i / rings, rho = half * t, a = k * 6.2831853f / sides; const V n = A * std::cos(rho) + (f * std::cos(a) + u * std::sin(a)) * std::sin(rho); p.P.push_back(c + n * R); p.N.push_back(n); p.U.push_back((float)k / sides); p.W.push_back(t); }
    const int w = sides + 1; for (int i = 0; i < rings; i++) for (int k = 0; k < sides; k++) { const uint32_t a = i * w + k, b = a + 1, c2 = a + w, e = c2 + 1; if (i) p.I.insert(p.I.end(), {a, e, b}); p.I.insert(p.I.end(), {a, c2, e}); } return p;
}
// a lid: a piece of a shell a little bigger than the ball, kept folded away above it (in the head) and turned down over it to blink.
// Its hinge runs across the eye; `from`..`to`: how far it reaches round the ball from straight out, in radians, while open
static Part lid(V c, float R, V A, float from, float to, float wide, int rings, int sides, const string& bone) {
    Part p; p.bone = bone; p.kind = LID; A = unit(A); const V f = unit(cross({0, 1, 0}, A)), u = cross(A, f);
    for (int i = 0; i <= rings; i++) for (int k = 0; k <= sides; k++) { const float b = mix(from, to, (float)i / rings), a = mix(-wide, wide, (float)k / sides), rr = R * (i == 0 ? 0.985f : 1.0f); const V n = (A * std::cos(b) + u * std::sin(b)) * std::cos(a) + f * std::sin(a); p.P.push_back(c + n * rr); p.U.push_back((float)k / sides); p.W.push_back((float)i / rings); }
    const int w = sides + 1; for (int i = 0; i < rings; i++) for (int k = 0; k < sides; k++) { const uint32_t a = i * w + k, b = a + 1, c2 = a + w, e = c2 + 1; p.I.insert(p.I.end(), {a, b, e, a, e, c2}); } smooth(p); return p;
}
static float along(const vector<V>& P, float t, V& q, V& tan) { float L = 0; for (size_t i = 1; i < P.size(); i++) L += len(P[i] - P[i - 1]); float d = t * L; for (size_t i = 1; i < P.size(); i++) { const float l = len(P[i] - P[i - 1]); if (d <= l || i + 1 == P.size()) { q = mix(P[i - 1], P[i], cl(d / l, 0, 1)); tan = unit(P[i] - P[i - 1]); break; } d -= l; } return L; }
