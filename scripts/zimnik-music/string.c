// One plucked string (Karplus-Strong with a fractional delay), added into a stereo buffer.
#include <math.h>
#include <stdlib.h>
#include <string.h>
void pluck(float *l, float *r, long n, long at, double sr, double f, double t60, double damp, double pick, double soft, double amp, double pan, double hold, double vib, unsigned seed) {
  double period = sr / f - damp; int N = (int)period; double fr = period - N; if (fr < 0.1) { N--; fr += 1; }
  double ap = (1 - fr) / (1 + fr), g = pow(10, -3 / (f * t60)), gl = amp * cos(pan * M_PI / 2), gr = amp * sin(pan * M_PI / 2);
  float *d = calloc(N, sizeof *d), *e = calloc(N, sizeof *e); double lp = 0, mean = 0; srand(seed);
  for (int i = 0; i < N; i++) { lp += (1 - soft) * ((rand() / (double)RAND_MAX) * 2 - 1 - lp); e[i] = lp; mean += lp / N; }
  int c = (int)(N * pick); double en = 0; for (int i = 0; i < N; i++) { d[i] = (e[i] - mean) - (e[(i - c + N) % N] - mean); en += d[i] * d[i]; } en = sqrt(en / N) + 1e-9; for (int i = 0; i < N; i++) d[i] /= en;
  double x1 = 0, a1 = 0, y1 = 0; long len = (long)(t60 * 1.1 * sr), off = (long)(hold * sr); double rel = 1, relk = exp(-1 / (0.09 * sr));
  for (long i = 0; i < len && at + i < n; i++) {
    int k = i % N; double x = d[k], y = g * ((1 - damp) * x + damp * x1); x1 = x;
    double ak = ap + vib * sin(2 * M_PI * 5.1 * i / sr) * fmin(1, i / (0.5 * sr)), o = ak * y + a1 - ak * y1; a1 = y; y1 = o; d[k] = o;
    if (i > off) rel *= relk; if (rel < 1e-4) break; double s = x * rel * fmin(1, i / 40.0); if (at + i >= 0) { l[at + i] += s * gl; r[at + i] += s * gr; }
  }
  free(d); free(e);
}
