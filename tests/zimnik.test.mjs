import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, SECTOR, SPRINT_LENGTH, HALF_ROAD } from '../zimnik/src/track.ts';
import { Autumn, DECK, GOAL, SHORE } from '../zimnik/src/autumn.ts';
import { fade, survey, title } from '../zimnik/src/stereo.ts';
import { Pace } from '../zimnik/src/pace.ts';
import { Car, FLAT, STEP, surfaceOf } from '../zimnik/src/physics.ts';

const idle = { steer: 0, throttle: 0, brake: 0, handbrake: 0, digital: true, assist: true };
const pad = (kmh, seconds, control) => {
  const car = new Car(FLAT), log = [];
  while (car.speed * 3.6 < kmh) car.advance({ ...idle, throttle: 1 });
  const yaw = car.yaw;
  for (let t = 0; t < seconds; t += STEP) { car.advance({ ...idle, ...control(t, car) }); log.push({ t, kmh: car.speed * 3.6, slide: Math.abs(car.beta) * 57.3, turn: Math.abs(car.yaw - yaw) * 57.3 }); }
  return { car, log, at: t => log[Math.min(log.length - 1, Math.round(t / STEP))] };
};
const near = (value, want, tolerance, what) => assert.ok(Math.abs(value - want) <= tolerance, `${what}: ${value.toFixed(1)}, expected ${want} ± ${tolerance}`);

// A driver that looks ahead, brakes for bends and catches slides. Good enough to prove a road is drivable.
export function pilot(car, track) {
  const ahead = 6 + car.speed * 0.55, dx = track.x(car.s + ahead) - car.x;
  let v = 95; for (let d = 0; d < 90; d += 10) { const b = track.bendAt(car.s + d); if (b) v = Math.min(v, b.advice * 0.95 + d * 0.35); }
  const kmh = car.speed * 3.6;
  return { steer: (Math.atan2(dx, ahead) - car.yaw) * 3.2 - car.r * 0.25 + car.beta * 0.6, throttle: kmh < v ? 1 : 0, brake: kmh > v + 12 ? 0.7 : 0, handbrake: 0, digital: false, assist: true };
}

test('handling follows the reference manoeuvres on packed snow', () => {
  const pull = pad(0, 30, () => ({ throttle: 1 }));
  near(pull.at(4).kmh, 41, 4, 'speed after 4 s'); near(pull.at(10).kmh, 94.5, 5, 'speed after 10 s'); near(pull.at(29).kmh, 150, 2, 'top speed');
  const stop = pad(80, 5, () => ({ brake: 1 })); near(stop.at(2).kmh, 40, 4, 'braking from 80, 2 s in');
  const turn = pad(60, 5, () => ({ steer: 1, throttle: 0.35 })); near(turn.at(4.5).turn, 81, 9, 'heading change in a steady turn');
  const flick = pad(60, 4, t => ({ steer: t < 0.8 ? 1 : 0, throttle: 0.6, handbrake: t < 0.5 ? 1 : 0 }));
  near(flick.at(1.5).slide, 28.7, 4, 'handbrake slide after 1.5 s'); near(flick.at(3).slide, 34.9, 6, 'the slide holds on throttle');
});
test('a slide is caught by steering into it', () => {
  const { at } = pad(80, 4, (t, c) => ({ steer: t < 0.6 ? 1 : c.beta < -0.08 ? -1 : c.beta > 0.08 ? 1 : 0, throttle: 0.8, handbrake: t < 0.5 ? 1 : 0 }));
  assert.ok(at(1).slide > 12, 'the car did slide'); assert.ok(at(3.5).slide < 3, 'and straightened up');
});
test('brake at rest engages reverse', () => { const { car } = pad(0, 3, () => ({ brake: 1 })); assert.ok(car.u < -1.5 && car.gear === -1); });

test('the same seed gives the same road, different seeds differ', () => {
  const a = new Track(7, 'rally'), b = new Track(7, 'rally'), c = new Track(8, 'rally');
  b.x(9000); // order of queries must not matter
  for (const s of [100, 1500, 5000.5]) { assert.equal(a.x(s), b.x(s)); assert.deepEqual(a.lamp(9), b.lamp(9)); }
  assert.notEqual(a.x(1500), c.x(1500));
});
test('roads are continuous and trees keep clear of them', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const t = new Track(seed * 7919, 'rally');
    for (let i = 1; i < 12; i++) { const s = i * SECTOR; assert.ok(Math.abs(t.x(s + 1e-3) - t.x(s - 1e-3)) < 0.01); assert.ok(Math.abs(t.height(s + 1e-3) - t.height(s - 1e-3)) < 0.01); assert.ok(Math.abs(t.slope(s)) < 0.02); }
    for (let i = 0; i < 9; i++) for (const b of t.sector(i).bends) { assert.ok(b.radius > 38, `radius ${b.radius}`); assert.ok(b.b > b.a); }
    for (let c = 0; c < 600; c++) for (const k of t.trees(c)) assert.ok(Math.abs(k.off) > HALF_ROAD + 2.5);
    for (const m of [10, 2500, 6400]) assert.ok(Math.abs(t.metres(t.station(m)) - m) < 0.01);
  }
});
test('a steady driver finishes the sprint and long rallies', () => {
  const sprint = new Track(0x1e53a27c, 'sprint'), car = new Car(surfaceOf(sprint), 6); let t = 0;
  while (sprint.metres(car.s) - 6 < SPRINT_LENGTH && t < 400 && !car.crashed) { car.advance(pilot(car, sprint)); t += STEP; }
  assert.ok(!car.crashed && t > 90 && t < 240, `sprint took ${t.toFixed(1)} s at ${car.s.toFixed(0)} m`);
  let through = 0;
  for (let seed = 1; seed <= 8; seed++) { const road = new Track(seed * 104729, 'rally'), c = new Car(surfaceOf(road), 6); for (let i = 0; i < 400 / STEP && !c.crashed && c.s < 4000; i++) c.advance(pilot(c, road)); if (c.s >= 4000) through++; else console.log('seed', seed, 'stopped at', c.s.toFixed(0), c.crashed, c.speed.toFixed(1), (c.x - road.x(c.s)).toFixed(1)); }
  assert.ok(through >= 7, `${through} of 8 rallies driven to 4 km`);
});

test('the autumn road leads to the ferry and stays clear of trees and props', () => {
  const t = new Autumn(); assert.ok(t.length > 6000 && t.length < 7200, `${t.length} m`);
  for (let s = 1; s < GOAL; s += 1) { assert.ok(Math.abs(t.x(s) - t.x(s - 1)) < 0.6); assert.ok(Math.abs(t.height(s) - t.height(s - 1)) < 0.12, `step at ${s}`); }
  for (let c = 0; c < 815; c++) for (const k of t.trees(c)) if (k.s < SHORE - 10) assert.ok(Math.abs(k.off) > t.edge(k.s, Math.sign(k.off)) + 1, `obstacle at ${k.s}`);
  assert.ok(t.bed(SHORE + 60, 0) < -5 && t.relief(DECK[0] + 10, 2) === 0, 'river below, deck above');
  const car = new Car(surfaceOf(t), 6); let time = 0;
  while (car.s < GOAL && time < 500 && !car.crashed) {
    const ahead = 6 + car.speed * 0.55, dx = t.x(car.s + ahead) - car.x, kmh = car.speed * 3.6; let v = 140;
    for (let d = 0; d < 160; d += 8) { const b = t.bendAt(car.s + d); if (b) v = Math.min(v, b.advice * 0.95 + d * 0.42); }
    if (car.s > 6250) v = Math.min(v, 30 + Math.max(0, 6420 - car.s) * 0.4);
    car.advance({ ...idle, digital: false, steer: (Math.atan2(dx, ahead) - car.yaw) * 3.2 - car.r * 0.25 + car.beta * 0.6, throttle: kmh < v ? 1 : 0, brake: kmh > v + 6 ? 0.8 : 0 }); time += STEP;
  }
  assert.ok(!car.crashed && time > 200 && time < 400, `ferry reached in ${time.toFixed(0)} s at ${car.s.toFixed(0)}`);
});

test('the stereo levels quiet recordings and stops before a loud closing jingle', () => {
  const song = Array.from({ length: 176 }, (_, i) => 0.03 + 0.01 * Math.sin(i)), clip = survey([...song, 0.3, 0.32, 0.2, 0.01], 0.25);
  assert.ok(clip.end > 43 && clip.end < 43.9, `${clip.end}`); assert.ok(clip.gain > 3 && clip.gain <= 5);
  assert.equal(survey(song, 0.25).end, 0); assert.equal(survey([0, 0], 0.25).gain, 1);
  assert.equal(fade(20, 43), 1); assert.ok(fade(0, 43) < 0.2 && fade(42.9, 43) < 0.1 && fade(50, 43) === 0); assert.equal(fade(20, 0), 1);
  assert.equal(title('5cc0e7b1-v1c044g50000dac46uvog65p5f0q4j80.mp4', 2), 'Трек 2'); assert.equal(title('Моя пісня.mp3', 1), 'Моя пісня');
});

test('automatic resolution backs off, recovers, and leaves a capped phone alone', () => {
  const run = (p, seconds, cost) => { let t = 0; while (t < seconds) { const dt = cost(p.scale); p.frame(dt); t += dt; } return p.scale; };
  assert.equal(run(new Pace(), 30, () => 1 / 60), 1);
  const heavy = new Pace(), slow = s => Math.max(1 / 60, 0.034 * s * s); assert.ok(run(heavy, 30, slow) < 0.9, 'a slow GPU gets a smaller picture'); assert.ok(1 / slow(heavy.scale) > 43);
  assert.ok(run(heavy, 60, () => 1 / 60) > 0.85, 'and a sharp one again when the road gets easier');
  assert.ok(run(new Pace(), 20, () => 1 / 30) >= 0.95, 'battery saver: 30 frames whatever we draw');
  const spike = new Pace(); let n = 0; run(spike, 30, () => (n++ % 60 ? 1 / 60 : 0.09)); assert.equal(spike.scale, 1, 'single long frames do not matter');
});
