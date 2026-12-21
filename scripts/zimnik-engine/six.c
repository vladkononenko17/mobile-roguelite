// Offline model of a 3.0-litre straight six on a test bench, written for «Зимник».
// Each cylinder is integrated through its four strokes; exhaust and intake pipes are
// one-dimensional waveguides, so the note comes from pressure waves, not from oscillators.
//   gcc -O3 -march=native -ffast-math six.c -o six -lm
//   ./six out.f32 rpm load cycles seed   -> frames of {tailpipe, intake, block, crank phase in cycles}
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define SR 88200.0
#define N 6
static const double PI = 3.14159265358979, BORE = .084, STROKE = .0896, ROD = .135, CR = 10.2, R = 287., PATM = 101325., G = 1.33;
static const int ORDER[N] = {1, 5, 3, 6, 2, 4};
static unsigned rs; static double rnd(void) { rs = rs * 1664525u + 1013904223u; return rs / 4294967296.; }
static double gauss(void) { return sqrt(-2 * log(rnd() + 1e-12)) * cos(2 * PI * rnd()); }

// --- a pipe carrying two travelling pressure waves with fractional length and wall losses ---
typedef struct { double f[4096], b[4096], len, loss, lf, lb, k; int w; } Pipe;
static void pipe(Pipe *p, double metres, double c, double loss, double k) { memset(p, 0, sizeof *p); p->len = metres / c * SR; p->loss = loss; p->k = k; }
static double tap(const double *d, int w, double n) { double x = w - n; while (x < 0) x += 4096; int i = (int)x; double t = x - i; return d[i & 4095] * (1 - t) + d[(i + 1) & 4095] * t; }
static double right(Pipe *p) { double v = tap(p->f, p->w, p->len) * p->loss; p->lf += (v - p->lf) * p->k; return p->lf; }  // arriving at the far end
static double left(Pipe *p) { double v = tap(p->b, p->w, p->len) * p->loss; p->lb += (v - p->lb) * p->k; return p->lb; }    // arriving back at the near end
static void push(Pipe *p, double f, double b) { p->w = (p->w + 1) & 4095; p->f[p->w] = f; p->b[p->w] = b; }

/** Compressible flow through an opening, kg/s, positive from a to b. */
static double orifice(double A, double pa, double Ta, double pb, double Tb) {
  double s = 1; if (pb > pa) { double t = pa; pa = pb; pb = t; t = Ta; Ta = Tb; Tb = t; s = -1; }
  double r = pb / pa, rc = .528; if (r < rc) r = rc;
  double q = 2 * G / (G - 1) * (pow(r, 2 / G) - pow(r, (G + 1) / G)); return s * A * pa / sqrt(R * Ta) * sqrt(q > 0 ? q : 0);
}
static double lobe(double a, double open, double close, double lift) { if (a < open || a > close) return 0; double t = (a - open) / (close - open), s = sin(PI * t); return lift * s * s * (1.35 - .35 * s * s); }

int main(int c, char **v) {
  double rpm = atof(v[2]), load = atof(v[3]); int cycles = atoi(v[4]); rs = (unsigned)atoi(v[5]) * 7919u + 17;
  FILE *out = fopen(v[1], "wb"); const double area = PI * BORE * BORE / 4, vd = area * STROKE, vc = vd / (CR - 1), dt = 1 / SR;
  double p[N], T[N], m[N], heat[N], eff[N], start[N]; int lit[N];
  static Pipe prim[N], sec[2], mid, tail, run[N], snork;
  static const double PL[N] = {.41, .36, .33, .34, .37, .43};
  const double ce = 590, ci = 345, Ap = PI * .0205 * .0205, As = PI * .026 * .026, Am = PI * .031 * .031, Ar = PI * .0215 * .0215, rhoE = .42, rhoI = 1.18;
  for (int i = 0; i < N; i++) { pipe(&prim[i], PL[i], ce, .985, .72); pipe(&run[i], .36 + .012 * (i % 3), ci, .95, .16); p[i] = PATM; T[i] = 350; m[i] = PATM * (vc + vd / 2) / R / 350; heat[i] = 0; eff[i] = 1; lit[i] = 0; start[i] = 0; }
  pipe(&sec[0], .95, 540, .97, .55); pipe(&sec[1], 1.02, 540, .97, .55); pipe(&mid, 1.35, 480, .95, .42); pipe(&tail, .62, 420, .97, .5); pipe(&snork, .55, ci, .8, .12);   // a lined duct: it must not sing on its own
  double plen = PATM * (.35 + .65 * load), Tp = 305, muff[3] = {0, 0, 0}, dc = 0, turb = 0, turb2 = 0, tprev = 0, iprev = 0, blk = 0, airs = 0, cyc = 0, pf[N] = {0}; const double Vp = .0065, warm = 24;
  double Ath = PI * .032 * .032 * (load < .02 ? .012 : .03 + .97 * pow(load, 1.6)), Z1 = rhoE * ce / Ap, Zr = rhoI * ci / Ar;
  while (cyc < warm + cycles + 2) {
    double w = rpm / 60 * dt; cyc += w / 2; double flowOut = 0, inFlow = 0, force = 0, tick = 0; double toCol[2] = {0, 0}, fo[N], bk[N], rf[N], rb[N];
    for (int i = 0; i < N; i++) {
      int slot = 0; for (int k = 0; k < N; k++) if (ORDER[k] == i + 1) slot = k;
      double a = fmod(cyc + 1 - slot / 6., 1.) * 720;                                     // 0 = firing top dead centre
      double th = a * PI / 180, s = sin(th), y = STROKE / 2 * (1 - cos(th)) + ROD - sqrt(ROD * ROD - STROKE * STROKE / 4 * s * s), V = vc + area * y;
      double dth = rpm / 60 * 2 * PI, dV = area * dth * (STROKE / 2 * s + STROKE * STROKE / 4 * s * cos(th) / sqrt(ROD * ROD - STROKE * STROKE / 4 * s * s));
      // Valves: 24 of them, mild overlap.
      double Le = lobe(a, 132, 372, .0097), Li = lobe(a, 350, 588, .0097), Ae = .62 * fmin(2 * PI * .0305 * Le, 2 * PI * .0132 * .0132), Ai = .62 * fmin(2 * PI * .033 * Li, 2 * PI * .0145 * .0145);
      double back = left(&prim[i]), pb = PATM + 2 * back, qe = 0; for (int it = 0; it < 3; it++) { double q = orifice(Ae, p[i], T[i], fmax(2e4, pb), 850); qe = .5 * (qe + q); pb = PATM + 2 * back + Z1 * qe / rhoE; }
      fo[i] = back + Z1 * qe / rhoE; bk[i] = right(&prim[i]);
      double ib = left(&run[i]), pr = plen * 0 + PATM + 2 * ib, qi = 0; for (int it = 0; it < 3; it++) { double q = orifice(Ai, fmax(1e4, pr), 310, p[i], T[i]); qi = .5 * (qi + q); pr = PATM + 2 * ib - Zr * qi / rhoI; }
      rf[i] = ib - Zr * qi / rhoI; rb[i] = right(&run[i]);
      // Combustion: a Wiebe burn, different every cycle; none when the throttle is shut.
      if (a > 690 && !lit[i]) { lit[i] = 1; double spread = .035 + .10 * (1 - load) * (rpm < 1400); eff[i] = fmax(.2, 1 + spread * gauss()); start[i] = -14 - 10 * fmin(1, rpm / 4000) + 1.4 * gauss(); heat[i] = load < .02 && rpm > 1300 ? 0 : m[i] / 14.7 * 44e6 * .36 * eff[i]; }
      if (a > 200 && a < 600) lit[i] = 0;
      double b0 = a > 400 ? a - 720 : a, x = (b0 - start[i]) / 48, dQ = 0; if (x > 0 && x < 1) dQ = heat[i] * 6.9 * 3 / 48 * x * x * exp(-6.9 * x * x * x) * (dth * 180 / PI);
      double wall = 420 * (area * 2 + PI * BORE * y) * (T[i] - 420) * (p[i] / PATM > 4 ? 2.4 : .8);
      double dm = qi - qe; double Tin = qi > 0 ? 310 : T[i], Tex = qe > 0 ? T[i] : 800;
      double dp = ((G - 1) * (dQ - wall) - G * p[i] * dV + G * R * (qi * Tin - qe * Tex)) / V; p[i] = fmax(8e3, p[i] + dp * dt); m[i] = fmax(1e-6, m[i] + dm * dt); T[i] = fmin(3000, fmax(200, p[i] * V / m[i] / R));
      toCol[i / 3] += bk[i]; flowOut += qe; inFlow += qi;
      double f = p[i] - PATM; force += (f - pf[i]) * (i < 3 ? 1.32 : .68); pf[i] = f;
      if ((a > 371 && a < 371 + w * 720) || (a > 587 && a < 587 + w * 720)) tick += .6 + .4 * rnd();
    }
    // Manifolds: three primaries into one, twice; then both banks into one pipe.
    double inM = 0, sl[2]; for (int g = 0; g < 2; g++) { sl[g] = left(&sec[g]); double Yp = Ap, Ys = As, P = 2 * (Yp * toCol[g] + Ys * sl[g]) / (3 * Yp + Ys); for (int k = 0; k < 3; k++) push(&prim[g * 3 + k], fo[g * 3 + k], P - bk[g * 3 + k]); double r = right(&sec[g]); if (g) r *= .74; inM += r; push(&sec[g], P - sl[g], 0); sec[g].b[sec[g].w] = r; }
    double ml = left(&mid), P = 2 * (As * inM + Am * ml) / (2 * As + Am); for (int g = 0; g < 2; g++) sec[g].b[sec[g].w] = P - sec[g].b[sec[g].w];
    // Silencer: three chambers; the tailpipe radiates the change of outflow plus the hiss of the gas.
    double mr = right(&mid), tl = left(&tail), j = .34 * mr + .30 * tl; muff[0] += (mr - muff[0]) * .09; muff[1] += (muff[0] - muff[1]) * .17; muff[2] += (muff[1] - muff[2]) * .22;
    push(&mid, P - ml, -.42 * mr + .2 * tl); double tr = right(&tail), flow = tr * 1.9; push(&tail, muff[2] * .8 + j * .5, -.86 * tr);
    double n = gauss(); turb += (n - turb) * .16; turb2 += (turb - turb2) * .02; double hiss = (turb - turb2) * (fabs(flow) * .05 + flowOut * 900);
    dc += (flow - dc) * .0009; double te = (flow - dc) * .55 + (flow - tprev) * 5.5 + hiss; tprev = flow;
    // Intake: runners into the plenum, throttle, snorkel mouth.
    double pp = plen - PATM, net = 0; for (int i = 0; i < N; i++) { double refl = pp - rb[i]; push(&run[i], rf[i], refl); net += (rb[i] - refl) / Zr * rhoI; }
    double sb = right(&snork), air = airs += (orifice(Ath, PATM + sb, 300, fmax(1e4, plen), Tp) - airs) * .06; push(&snork, -.25 * left(&snork), sb - (rhoI * ci / (PI * .035 * .035)) * air / rhoI * .5);
    plen += (air + net) * R * Tp * G / Vp * dt; plen += (PATM * (load < .02 ? .3 : .35 + .62 * load) - plen) * .0006; plen = fmin(1.5 * PATM, fmax(1.5e4, plen));
    double mouth = snork.f[snork.w] + tap(snork.b, snork.w, snork.len), wall = 0; for (int i = 0; i < N; i++) wall += rb[i] * (i < 3 ? 1.45 : .55); double it = mouth * .8 + (pp * .12) + wall * .05 + turb * air * 4500 * (.3 + load); double ip = it - iprev * .995; iprev = it;
    blk = force + tick * 9000 * fmin(1, rpm / 2500);
    if (cyc >= warm) { float o[4] = {(float)te, (float)(it * .3 + ip * 2.2), (float)blk, (float)(cyc - warm)}; fwrite(o, 4, 4, out); }
  }
  fclose(out); return 0;
}
