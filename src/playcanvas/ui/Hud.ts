import { Vec3, type Entity } from "playcanvas";
import { audio } from "../audio/Audio";
import type { ScreenProjector } from "../camera/ScreenProjector";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/barlow-condensed/latin-800.css";
import { DEV_MODE } from "../devMode";
import { settings } from "../settings";
import { LOW_HP_FRACTION } from "../gameplay/config";
import { CATEGORY_COLORS, ICON_PATHS, iconSvg, type UpgradeCategory, type UpgradeIcon, type UpgradeRarity } from "./UpgradeIcons";

const CSS = `
/* One HUD language: charcoal translucent plates with a thin highlight, cream text, road-line amber
   accent, muted dollar green, dark red health; Barlow Condensed throughout. Top corners only. */
#hud { --bg: rgba(23, 23, 20, 0.74); --bg2: rgba(36, 33, 27, 0.74); --line: rgba(239, 230, 210, 0.13); --hi: rgba(239, 230, 210, 0.22);
  --cream: #ece3cf; --amber: #d6a23c; --green: #8fae6a; --red: #a33b30; --warn: #e2692a;
  position: fixed; inset: 0; pointer-events: none; font: 700 13px/1 "Barlow Condensed", system-ui, sans-serif; color: var(--cream); z-index: 5;
  font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; }
#hud .plate { position: relative; background: linear-gradient(180deg, var(--bg2), var(--bg)), repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.025) 0 2px, transparent 2px 5px);
  border: 1px solid var(--line); border-top-color: var(--hi); border-radius: 3px; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45); text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8); }
#hud .corner { position: absolute; top: max(10px, env(safe-area-inset-top)); display: grid; gap: 5px; }
#hud .tl { left: max(10px, env(safe-area-inset-left)); justify-items: start; }
#hud .tr { right: max(10px, env(safe-area-inset-right)); justify-items: end; }
#hud .cap { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; }
/* Level + timer, with the level progress as the plate's bottom edge. */
#hud .lvl { display: grid; gap: 2px; padding: 5px 10px 7px 9px; min-width: 66px; box-shadow: inset 2px 0 0 var(--amber), 0 2px 6px rgba(0, 0, 0, 0.45); }
#hud .lvl .cap { color: var(--amber); }
#hud .lvl .time { font-size: 24px; font-weight: 800; letter-spacing: 0.03em; }
#hud .lvl .time.alert { color: var(--warn); font-size: 19px; letter-spacing: 0.1em; }
#hud .lvl .prog { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; background: rgba(0, 0, 0, 0.45); overflow: hidden; border-radius: 0 0 3px 3px; }
#hud .lvl .prog > i { position: absolute; inset: 0 auto 0 0; background: rgba(236, 227, 207, 0.55); transition: width 0.3s linear; }
/* Character level + XP: a slim row under the wave plate (the level-up progress, separate from waves). */
#hud .xp { display: flex; align-items: center; gap: 6px; padding: 3px 8px 4px; }
#hud .xp .cap { color: var(--cream); font-size: 10px; letter-spacing: 0.12em; min-width: 26px; }
#hud .xp .bar { position: relative; flex: 1; min-width: 44px; height: 4px; background: rgba(0, 0, 0, 0.5); border-radius: 1px; overflow: hidden; }
#hud .xp .bar > i { position: absolute; inset: 0 auto 0 0; background: linear-gradient(90deg, #c08a2c, #efc55a); transition: width 0.25s ease-out; }
#hud .xp.up .bar > i { animation: xp-full 0.5s ease-out; }
@keyframes xp-full { 0% { filter: brightness(2); } 100% { filter: none; } }
/* Ammo: small weapon name, big magazine count, smaller capacity. */
#hud .row { display: flex; gap: 5px; align-items: stretch; }
#hud .ammo { display: grid; grid-template-columns: auto auto; grid-template-rows: auto auto; align-items: end; column-gap: 6px; padding: 4px 9px 5px 7px; }
#hud .ammo svg { grid-row: 1 / 3; width: 14px; height: 18px; fill: var(--amber); align-self: center; }
#hud .ammo .cap { font-size: 8px; opacity: 0.6; letter-spacing: 0.2em; margin-bottom: 1px; }
#hud .ammo .count { display: flex; align-items: baseline; gap: 3px; }
#hud .ammo b { font-size: 21px; font-weight: 800; transition: color 0.2s; }
#hud .ammo small { font-size: 12px; opacity: 0.55; }
#hud .ammo.low b { color: var(--warn); animation: hud-pulse 0.9s ease-in-out infinite; }
#hud .ammo.reloading b { opacity: 0.3; }
#hud .ammo.reloading .cap { color: var(--amber); opacity: 1; animation: hud-blink 0.6s steps(2, jump-none) infinite; }
#hud .gear { pointer-events: auto; width: 34px; height: 34px; align-self: center; padding: 0; display: grid; place-items: center; color: var(--cream); opacity: 0.75; }
#hud .gear svg { width: 17px; height: 17px; }
#hud .gear:active { opacity: 1; }
#hud .snd.off { opacity: 0.4; }
#hud .snd.off .wave { display: none; }
#hud .snd:not(.off) .mute { display: none; }
/* Money: note icon + amount; pops, flashes and floats "+N" when cash comes in. */
#hud .bounty { display: grid; justify-items: end; padding: 3px 8px 4px; max-width: 170px; text-align: right; }
#hud .bounty .cap { color: var(--amber); font-size: 9px; }
#hud .bounty b { font-size: 12px; font-weight: 700; line-height: 1.15; }
/* Dash: a round button bottom right (thumb reach), charge pips, a cooldown sweep. */
#hud .dash { position: absolute; right: max(18px, env(safe-area-inset-right)); bottom: max(26px, calc(env(safe-area-inset-bottom) + 14px)); width: 76px; height: 76px;
  border-radius: 50%; border: 2px solid rgba(239, 230, 210, 0.45); padding: 0; color: var(--cream); pointer-events: auto; touch-action: none;
  background: conic-gradient(rgba(0, 0, 0, 0.55) calc(var(--cd, 0) * 360deg), rgba(214, 162, 60, 0.85) 0); box-shadow: 0 3px 10px rgba(0, 0, 0, 0.5);
  font: 800 15px/1 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.12em; display: none; -webkit-tap-highlight-color: transparent; }
#hud .dash.on { display: grid; place-items: center; }
#hud .dash.empty { border-color: rgba(239, 230, 210, 0.2); color: rgba(239, 230, 210, 0.55); }
#hud .dash:active { transform: scale(0.94); }
#hud .dash .pips { position: absolute; bottom: 12px; left: 0; right: 0; display: flex; justify-content: center; gap: 4px; }
#hud .dash .pips i { width: 7px; height: 7px; border-radius: 50%; background: rgba(0, 0, 0, 0.5); border: 1px solid rgba(239, 230, 210, 0.6); }
#hud .dash .pips i.full { background: var(--cream); }
#hud .gadgets { display: flex; gap: 4px; }
#hud .gadgets span { position: relative; width: 26px; height: 26px; display: grid; place-items: center; padding: 0; border-radius: 4px; }
#hud .gadgets svg { width: 16px; height: 16px; fill: currentColor; }
#hud .gadgets b { position: absolute; right: 1px; bottom: 0; font-size: 9px; }
@media (hover: hover) and (pointer: fine) { #hud .dash { width: 58px; height: 58px; font-size: 12px; } }
#hud .bounty.done { box-shadow: inset 0 0 0 1px var(--green); }
#hud .bounty.done .cap { color: var(--green); }
#hud .bounty.failed { opacity: 0.5; }
#hud .bounty.failed b { text-decoration: line-through; }
#hud .money { display: flex; align-items: center; gap: 6px; padding: 4px 9px 4px 7px; transform-origin: 100% 50%; }
#hud .money svg { width: 19px; height: 13px; fill: var(--green); }
#hud .money b { font-size: 19px; font-weight: 800; color: #b6c99a; min-width: 1ch; text-align: right; }
#hud .money.pop { animation: money-pop 0.35s ease-out; }
#hud .money.pop b { animation: money-flash 0.5s ease-out; }
#hud .gain { position: absolute; right: calc(100% + 6px); top: 5px; font-size: 14px; font-weight: 800; color: #c9d98a; opacity: 0; }
#hud .gain { white-space: nowrap; letter-spacing: 0.06em; }
#hud .gain.show { animation: money-gain 0.8s ease-out forwards; }
#hud .gain.show.long { animation-duration: 2s; }
@keyframes money-pop { 35% { transform: scale(1.14); } }
@keyframes money-flash { 0% { color: #f1dc86; text-shadow: 0 0 8px rgba(214, 190, 80, 0.8), 0 1px 2px #000; } 100% { color: #b6c99a; } }
@keyframes money-gain { 0% { opacity: 0; transform: translateX(6px); } 20% { opacity: 1; transform: none; } 100% { opacity: 0; transform: translateY(-10px); } }
/* Health: heart + number over a short bar; brighter red and a pulse only when low. */
#hud .health { display: grid; grid-template-columns: auto auto; align-items: center; gap: 4px 6px; padding: 4px 9px 6px 7px; min-width: 74px; justify-content: end; }
#hud .health svg { width: 13px; height: 13px; fill: var(--red); }
#hud .health b { font-size: 17px; font-weight: 800; text-align: right; }
#hud .health .hpbar { grid-column: 1 / 3; height: 3px; background: rgba(0, 0, 0, 0.5); border-radius: 1px; overflow: hidden; position: relative; }
#hud .health .hpbar > i { position: absolute; inset: 0 auto 0 0; background: var(--red); transition: width 0.2s; }
#hud .health.low b { color: #e0553e; }
#hud .health.low svg { fill: #e0553e; animation: hud-pulse 0.8s ease-in-out infinite; }
#hud .health.low .hpbar > i { background: #d9432e; }
#hud .health.hit { animation: hp-hit 0.3s ease-out; }
@keyframes hp-hit { 30% { transform: translateX(-2px); } 60% { transform: translateX(2px); } }
@keyframes hud-pulse { 50% { opacity: 0.55; transform: scale(0.92); } }
@keyframes hud-blink { 50% { opacity: 0.35; } }
/* Boss: a narrow plate at the top centre, just under the corner stacks. */
#hud .boss { position: absolute; left: 50%; transform: translateX(-50%); width: min(46vw, 220px); top: calc(max(10px, env(safe-area-inset-top)) + 86px); display: none; padding: 4px 7px 6px; text-align: center; }
#hud .boss > span { display: block; color: #d9a0a0; margin-bottom: 4px; }
#hud .boss .bar { height: 5px; background: rgba(0, 0, 0, 0.5); border-radius: 1px; overflow: hidden; position: relative; }
#hud .boss .bar > i { position: absolute; inset: 0 auto 0 0; background: linear-gradient(90deg, #7d2a22, #b8452f); transition: width 0.15s; }
/* Banner: a small amber kicker over one or two big lines, well above the hero; one at a time (queued). */
#hud .banner { position: absolute; left: 0; right: 0; top: 29%; padding: 0 20px; text-align: center; text-transform: uppercase; opacity: 0; transform: translateY(6px); transition: opacity 0.3s, transform 0.3s; }
#hud .banner.show { opacity: 1; transform: none; }
#hud .banner small { display: block; margin-bottom: 4px; font-size: 13px; font-weight: 700; letter-spacing: 0.3em; text-indent: 0.3em; color: var(--amber); text-shadow: 0 1px 4px #000; }
#hud .banner small:empty { display: none; }
#hud .banner b { display: block; max-width: 420px; margin: 0 auto; font-size: clamp(22px, 6.8vw, 28px); font-weight: 800; line-height: 1.08; letter-spacing: 0.1em; text-indent: 0.1em; text-shadow: 0 2px 6px #000, 0 0 14px rgba(0, 0, 0, 0.6); text-wrap: balance; }
#hud .banner::after { content: ""; display: block; width: 42px; height: 2px; margin: 7px auto 0; background: var(--amber); }
#hud .hurt { position: absolute; inset: 0; box-shadow: inset 0 0 90px 30px rgba(170, 20, 10, 0.55); opacity: 0; transition: opacity 0.25s; }
/* Low health: a red edge that stays and throbs with every heartbeat. */
#hud .lowhp { position: absolute; inset: 0; box-shadow: inset 0 0 78px 16px rgba(190, 18, 8, 0.7); opacity: 0; transition: opacity 0.5s; }
#hud .lowhp.on { opacity: 0.4; }
#hud .lowhp.beat { animation: lowhp-beat 0.55s ease-out; }
@keyframes lowhp-beat { 0% { opacity: 0.4; } 12% { opacity: 1; } 32% { opacity: 0.55; } 46% { opacity: 0.9; } 100% { opacity: 0.4; } }
/* Off-screen threats: a small arrow at the screen edge pointing at an elite, a charger or a ranged foe. */
#hud .threat { --c: #ff5a3a; position: absolute; left: 0; top: 0; width: 26px; height: 26px; margin: -13px 0 0 -13px; display: none; pointer-events: none; will-change: transform; }
#hud .threat.elite { --c: #f2c14e; }
#hud .threat i { position: absolute; inset: 0; }
#hud .threat i::before { content: ""; position: absolute; left: 7px; top: 3px; border-left: 15px solid var(--c); border-top: 10px solid transparent; border-bottom: 10px solid transparent; filter: drop-shadow(0 0 4px var(--c)) drop-shadow(0 1px 1px #000); }
#hud .threat i::after { content: ""; position: absolute; left: 2px; top: 8px; width: 3px; height: 10px; border-radius: 2px; background: var(--c); opacity: 0.75; }
#hud .threat.near i { animation: threat-near 0.5s ease-in-out infinite; }
@keyframes threat-near { 50% { transform: scale(1.25); } }
#hud .dmg { position: absolute; font-size: 16px; font-weight: 800; text-shadow: 0 1px 2px #000, 0 0 3px #000; transform: translate(-50%, -50%); white-space: nowrap; }
#hud .dmg.crit { color: #f0c24a; font-size: 20px; }
#hud .dmg.player { color: #e0553e; }
#hud .dmg.heal { color: #9fcf78; font-size: 17px; }
#hud .dmg.burn { color: #f08a3c; font-size: 13px; }
#hud .dmg.tech { color: #8fd0ff; font-size: 14px; }
/* Off-screen boss: a badge with the distance at the screen edge, its tip pointing at the boss. */
#hud .pointer { position: absolute; left: 0; top: 0; width: 34px; height: 34px; margin: -17px 0 0 -17px; display: none; pointer-events: none; }
#hud .pointer b { position: absolute; inset: 0; display: grid; place-items: center; border-radius: 50%; background: rgba(60, 10, 6, 0.85); border: 1px solid #e0573a; box-shadow: 0 0 10px -2px #ff5a2e; font: 700 12px/1 "Barlow Condensed", system-ui, sans-serif; color: #ffd9c4; letter-spacing: 0.02em; }
#hud .pointer.way b { background: rgba(48, 32, 6, 0.88); border-color: #f0c050; box-shadow: 0 0 10px -2px #ffc040; color: #ffeec0; }
#hud .pointer.way i { border-left-color: #ffcc55; filter: drop-shadow(0 0 3px #ffb020); }
#hud .pointer i { position: absolute; left: 50%; top: 50%; width: 0; height: 0; margin: -7px 0 0 -5px; border-left: 11px solid #ff6a3a; border-top: 7px solid transparent; border-bottom: 7px solid transparent; transform-origin: 5px 7px; filter: drop-shadow(0 0 3px #ff4a1a); }
#hud .weapon-new { --c: #ff7a2e; position: absolute; left: 50%; bottom: calc(16% + env(safe-area-inset-bottom)); transform: translate(-50%, 12px); width: min(78vw, 330px); box-sizing: border-box; padding: 10px 14px 11px; border-radius: 6px; background: rgba(16, 12, 10, 0.86); border: 1px solid var(--c); box-shadow: 0 0 18px -4px var(--c); opacity: 0; transition: opacity 0.25s, transform 0.25s; pointer-events: none; text-align: center; }
#hud .weapon-new.show { opacity: 1; transform: translate(-50%, 0); }
#hud .weapon-new i { display: block; font: 700 11px/1 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.22em; color: var(--c); }
#hud .weapon-new b { display: block; margin-top: 4px; font: 800 24px/1 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.06em; color: #f3e7d3; text-transform: uppercase; }
#hud .weapon-new small { display: block; margin-top: 5px; font: 500 13px/1.25 system-ui, sans-serif; color: #d9ccb8; }
#hud .weapon-new ul { display: flex; justify-content: center; gap: 6px; margin: 8px 0 0; padding: 0; list-style: none; flex-wrap: wrap; }
#hud .weapon-new li { font: 700 11px/1 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.08em; padding: 4px 6px; border-radius: 3px; color: #f3e7d3; background: color-mix(in srgb, var(--c) 28%, transparent); }
#hud .upgrade { --c: #ffb13b; position: absolute; left: 50%; top: 19%; transform: translateX(-50%); max-width: min(52vw, 280px); display: flex; flex-direction: column; align-items: center; gap: 7px; opacity: 0; }
#hud .upgrade.show { animation: up-life 1.6s ease-out forwards; }
#hud .upgrade .disc { position: relative; width: 66px; height: 66px; border-radius: 50%; display: grid; place-items: center; border: 2px solid rgba(255, 250, 235, 0.9);
  background: radial-gradient(circle at 50% 32%, rgba(255, 255, 255, 0.75), rgba(255, 255, 255, 0) 55%), radial-gradient(circle, rgba(0, 0, 0, 0) 55%, rgba(0, 0, 0, 0.35)), var(--c);
  box-shadow: 0 0 18px 3px var(--c), 0 2px 6px rgba(0, 0, 0, 0.6); }
#hud .upgrade .disc svg { width: 38px; height: 38px; fill: #fff; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.7)); }
#hud .upgrade .disc::after { content: ""; position: absolute; inset: -5px; border-radius: 50%; border: 3px solid var(--c); opacity: 0; }
#hud .upgrade.show .disc { animation: up-pop 0.45s ease-out; }
#hud .upgrade.show .disc::after { animation: up-ring 0.75s 0.12s ease-out; }
#hud .upgrade .card { background: rgba(20, 15, 12, 0.78); border: 1px solid var(--c); border-radius: 10px; padding: 5px 12px 6px; text-align: center; line-height: 1.25; }
#hud .upgrade .card b { display: block; font-size: 15px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; text-shadow: 0 1px 2px #000; }
#hud .upgrade .card small { display: block; font-size: 12px; font-weight: 600; opacity: 0.9; }
#hud .upgrade .card small em { font-style: normal; color: var(--c); }
#hud .upgrade .card i { display: block; font-style: normal; font-size: 9px; letter-spacing: 0.14em; color: var(--c); }
#hud .pulse { --c: #ffb13b; position: absolute; width: 110px; height: 70px; margin: -35px 0 0 -55px; border-radius: 50%; border: 3px solid var(--c); background: radial-gradient(closest-side, rgba(255, 255, 255, 0) 60%, var(--c)); opacity: 0; }
#hud .pulse.show { animation: up-pulse 0.7s ease-out forwards; }
@keyframes up-life { 0% { opacity: 0; } 8% { opacity: 1; } 78% { opacity: 1; transform: translateX(-50%); } 100% { opacity: 0; transform: translate(-50%, -12px); } }
@keyframes up-pop { 0% { transform: scale(0.5); } 60% { transform: scale(1.15); } 100% { transform: scale(1); } }
@keyframes up-ring { 0% { opacity: 0.9; transform: scale(0.85); } 100% { opacity: 0; transform: scale(1.9); } }
@keyframes up-pulse { 0% { opacity: 0.9; transform: scale(0.3); } 100% { opacity: 0; transform: scale(1.7); } }
#overlay { position: fixed; inset: 0; z-index: 6; display: none; align-items: center; justify-content: center; background: rgba(12, 8, 6, 0.72); font: 600 15px system-ui, sans-serif; color: #f3e7d3; padding: 16px; }
#overlay.open { display: flex; }
#overlay .panel { width: min(560px, 100%); max-height: 100%; overflow-y: auto; text-align: center; }
#overlay h2 { margin: 4px 0 4px; font-size: 24px; letter-spacing: 0.05em; }
#overlay p { margin: 4px 0 12px; opacity: 0.8; }
#overlay .cards { display: grid; gap: 10px; }
#overlay .card { display: block; width: 100%; text-align: left; padding: 14px 16px; border-radius: 12px; border: 1px solid rgba(243, 231, 211, 0.45); background: rgba(43, 34, 28, 0.95); color: inherit; font: inherit; min-height: 64px; }
#overlay .card b { display: block; font-size: 17px; margin-bottom: 3px; }
#overlay .card .ci { float: left; width: 38px; height: 38px; margin: 0 12px 0 0; border-radius: 50%; display: grid; place-items: center; border: 1px solid rgba(255, 250, 235, 0.8); box-shadow: 0 0 8px var(--c); background: radial-gradient(circle at 50% 32%, rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0) 55%), var(--c); }
#overlay .card .ci svg { width: 23px; height: 23px; fill: #fff; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.7)); }
#overlay .card small { opacity: 0.8; font-weight: 500; }
#overlay .card .tag { float: right; font-size: 11px; opacity: 0.7; text-transform: uppercase; }
#overlay .card.weapon { border-color: #e8a92f; }
#overlay .cards.compact { grid-template-columns: 1fr 1fr; gap: 8px; grid-auto-flow: dense; }
#overlay .cards.compact .card { min-height: 58px; padding: 9px 10px; }
#overlay .cards.compact .card b { font-size: 15px; }
#overlay .cards.compact .card .tag { display: none; }
#overlay .card.special { border-color: #9c3bd8; }
/* Shop offers: icon and name on one row, the effect under them, and a foot with the price (amber:
   affordable, red outline: not yet, green: on sale) or a status ("OWNED"), a note and the lock. */
#overlay .cards.compact .card:not(.has-art) { display: grid; grid-template-columns: auto minmax(0, 1fr); grid-template-rows: auto 1fr auto; gap: 4px 8px; align-items: center; min-height: 96px; padding: 8px 10px 7px; }
#overlay .cards.compact .card:not(.has-art) .ci { float: none; width: 30px; height: 30px; margin: 0; }
#overlay .cards.compact .card:not(.has-art) .ci svg { width: 18px; height: 18px; }
#overlay .cards.compact .card:not(.has-art) b { margin: 0; font: 800 16px/1.05 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.03em; text-transform: uppercase; }
#overlay .cards.compact .card:not(.has-art) b:first-child { grid-column: 1 / -1; }
#overlay .cards.compact .card:not(.has-art) small { grid-column: 1 / -1; align-self: start; font-size: 12px; line-height: 1.3; }
#overlay .card .foot { grid-column: 1 / -1; display: flex; align-items: center; gap: 7px; min-height: 28px; margin-top: 4px; }
#overlay .card .foot.locks { padding-right: 34px; }
#overlay .card .price { flex: none; padding: 6px 10px 5px; border-radius: 6px; background: #e8a92f; color: #1b140f; font: 800 16px/1 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.04em; font-variant-numeric: tabular-nums; }
#overlay .card .price.sale { background: #8fd37a; }
#overlay .card .price.no { background: rgba(0, 0, 0, 0.35); color: #e8806a; box-shadow: inset 0 0 0 1px rgba(232, 128, 106, 0.65); }
#overlay .card .price.status { background: rgba(243, 231, 211, 0.12); color: inherit; }
#overlay .card .foot em { min-width: 0; font: 700 10px/1.15 "Barlow Condensed", system-ui, sans-serif; font-style: normal; letter-spacing: 0.14em; text-transform: uppercase; opacity: 0.7; }
#overlay .card .foot em.sale { color: #9be096; opacity: 1; }
#overlay .card.poor { opacity: 0.8; }
#overlay .card.has-art .foot { margin-top: 8px; }
#overlay .panel .hint { margin: 8px 0 0; font-size: 12px; opacity: 0.6; }
/* The shop's header stays small so the whole shelf fits a phone screen. */
#overlay .panel.shop h2 { margin: 0; }
#overlay .panel.shop .hero-art { width: auto; height: 64px; margin: 0 auto 2px; }
#overlay .panel.shop > p:not(.hint) { margin: 2px 0 8px; }
/* Weapon cards: the weapon's picture on a lit plinth, name and note, stat bars. */
#overlay .card.has-art { display: grid; grid-template-columns: 132px minmax(0, 1fr); column-gap: 12px; align-items: center; padding: 10px 12px; position: relative; overflow: hidden; }
#overlay .cards.compact .card.has-art { grid-column: 1 / -1; min-height: 0; padding: 10px 12px; }
#overlay .card.has-art .art { grid-row: 1 / span 3; width: 132px; height: 62px; border-radius: 8px; display: grid; place-items: center;
  background: radial-gradient(ellipse at 50% 70%, rgba(232, 169, 47, 0.28), rgba(232, 169, 47, 0) 70%), linear-gradient(180deg, rgba(255, 255, 255, 0.06), rgba(0, 0, 0, 0.25)); border: 1px solid rgba(243, 231, 211, 0.14); }
#overlay .card.has-art .art img { width: 124px; height: 57px; object-fit: contain; filter: drop-shadow(0 3px 3px rgba(0, 0, 0, 0.6)); }
#overlay .card.has-art b { margin: 0; font: 800 17px/1.1 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.04em; text-transform: uppercase; }
#overlay .card.has-art small { display: block; margin-top: 2px; font-size: 12px; line-height: 1.25; }
#overlay .card.has-art .tag { position: absolute; top: 8px; right: 10px; float: none; display: block !important; }
#overlay .card.has-art .bars { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 3px 6px; align-items: center; margin-top: 6px; font: 700 10px/1 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.1em; }
#overlay .card.has-art .bars span { opacity: 0.7; text-transform: uppercase; }
#overlay .card.has-art .bars i { display: block; height: 5px; border-radius: 3px; background: rgba(243, 231, 211, 0.14); overflow: hidden; }
#overlay .card.has-art .bars i::after { content: ""; display: block; height: 100%; width: var(--v); border-radius: 3px; background: linear-gradient(90deg, #c98a24, #f2c14e); }
#overlay .card.has-art .bars em { font-style: normal; opacity: 0.85; font-variant-numeric: tabular-nums; text-align: right; min-width: 28px; }
#overlay .card.has-art.equipped { border-color: #7fd37a; box-shadow: 0 0 0 1px #7fd37a inset; }
#overlay .card.has-art.equipped .tag { color: #9be096; opacity: 1; }
#overlay .hero-art { display: block; width: min(210px, 58%); height: auto; margin: 2px auto 6px; filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.6)); }
@media (max-width: 360px) { #overlay .card.has-art { grid-template-columns: 104px minmax(0, 1fr); } #overlay .card.has-art .art { width: 104px; height: 52px; } #overlay .card.has-art .art img { width: 98px; height: 46px; } }
/* Health bars over the enemies and the hero. */
#hpbars { position: fixed; inset: 0; pointer-events: none; z-index: 2; overflow: hidden; }
#hpbars .hb { position: absolute; left: 0; top: 0; height: 6px; margin-left: calc(var(--w) / -2); width: var(--w); border-radius: 3px; background: rgba(10, 8, 6, 0.72); box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55); will-change: transform; display: none; }
#hpbars .hb i { display: block; height: 100%; border-radius: 3px; background: var(--c); transform-origin: left center; transition: transform 0.12s linear; }
#hpbars .hb b { position: absolute; inset: 0; border-radius: 3px; background: rgba(255, 255, 255, 0.85); transform-origin: left center; opacity: 0; }
#hpbars .hb.full { opacity: 0.7; }
#hpbars .hb.elite { height: 7px; }
#hpbars .hb.boss { height: 9px; }
#hpbars .hb.champion { height: 8px; box-shadow: 0 0 0 1px #f2c14e, 0 0 8px rgba(242, 193, 78, 0.7); }
#hpbars .hb.champion.full { opacity: 1; }
#overlay .card.off { opacity: 0.45; }
#overlay .card .lock { position: absolute; right: 6px; bottom: 6px; width: 28px; height: 28px; display: grid; place-items: center; border-radius: 4px; border: 1px solid rgba(243, 231, 211, 0.3); background: rgba(0, 0, 0, 0.35); font: 700 13px system-ui; opacity: 1; }
#overlay .card .lock.on { border-color: #f2c14e; color: #f2c14e; background: rgba(242, 193, 78, 0.15); }
#overlay .card { position: relative; }
#overlay .actions button.minor { background: rgba(243, 231, 211, 0.12); color: inherit; }
/* Treasure chest: cards flip in one after another. */
#overlay .panel.chest h2 { font: 800 34px/1 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.12em; color: #f2c14e; text-shadow: 0 0 18px rgba(242, 193, 78, 0.6); animation: lvl-pop 0.4s ease-out; }
#overlay .panel.chest .card { animation: chest-in 0.55s cubic-bezier(0.2, 1.4, 0.4, 1) backwards; border-color: #f2c14e; }
#overlay .panel.chest .card:nth-child(2) { animation-delay: 0.45s; }
#overlay .panel.chest .card:nth-child(3) { animation-delay: 0.9s; }
@keyframes chest-in { from { transform: rotateY(90deg) scale(0.7); opacity: 0; } to { transform: none; opacity: 1; } }
/* Run summary. */
#overlay .panel.summary .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 6px 0 12px; }
#overlay .panel.summary .grid div { background: rgba(0, 0, 0, 0.35); border: 1px solid rgba(243, 231, 211, 0.15); border-radius: 8px; padding: 8px 4px; }
#overlay .panel.summary .grid b { display: block; font: 800 22px/1 "Barlow Condensed", system-ui, sans-serif; }
#overlay .panel.summary .grid small { font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; opacity: 0.7; }
#overlay .panel.summary .dmg { text-align: left; margin: 0 0 12px; }
#overlay .panel.summary .dmg div { display: grid; grid-template-columns: 82px 1fr 48px; gap: 8px; align-items: center; font-size: 12px; margin: 4px 0; }
#overlay .panel.summary .dmg i { height: 8px; border-radius: 4px; background: var(--c); width: var(--v); }
#overlay .panel.summary .dmg em { font-style: normal; text-align: right; opacity: 0.8; }
#overlay .panel.summary .dust { font: 800 20px "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.08em; color: #8fd8ff; margin: 0 0 10px; }
#overlay .panel.summary .ups { font-size: 12px; opacity: 0.75; margin: 0 0 12px; }
#hpbars .hb.hero { height: 8px; border-radius: 4px; }
#hpbars .hb.hero i { border-radius: 4px; }
/* Level-up: the game is paused underneath; a punchy title and big, touch-friendly cards. */
#overlay .panel.levelup { width: min(420px, 100%); }
#overlay .panel.levelup h2 { font: 800 38px/1 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.12em; color: #efc55a; text-shadow: 0 2px 8px rgba(0, 0, 0, 0.7); animation: lvl-pop 0.4s ease-out; }
#overlay .panel.levelup p { font: 700 14px "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; }
#overlay .panel.levelup .card { min-height: 72px; background: linear-gradient(180deg, rgba(40, 36, 29, 0.97), rgba(24, 23, 20, 0.97)); border-radius: 6px; animation: card-in 0.3s ease-out backwards; }
#overlay .panel.levelup .card:nth-child(2) { animation-delay: 0.06s; }
#overlay .panel.levelup .card:nth-child(3) { animation-delay: 0.12s; }
#overlay .panel.levelup .card:active { transform: scale(0.98); }
#overlay .panel.levelup .card b { margin: 0; font: 800 20px/1.05 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.04em; }
/* Icon left; right of it the tag ("NEW · RARE") on its own line, the name, the effect, the build tags.
   The border and the tag take the rarity's colour (the icon disc keeps the category's). */
#overlay .panel.levelup .card { --r: rgba(243, 231, 211, 0.5); position: relative; cursor: pointer; display: grid; grid-template-columns: 42px minmax(0, 1fr); column-gap: 12px; row-gap: 2px; align-items: start;
  padding: 12px 44px 12px 14px; box-sizing: border-box; border-color: var(--r); }
#overlay .panel.levelup .card > * { grid-column: 2; }
#overlay .panel.levelup .card .ci { grid-column: 1; grid-row: 1 / span 4; float: none; width: 42px; height: 42px; margin: 2px 0 0; }
#overlay .panel.levelup .card.rare { --r: #5aa9ff; box-shadow: inset 0 0 0 1px rgba(90, 169, 255, 0.35); }
#overlay .panel.levelup .card.epic { --r: #b773ff; box-shadow: 0 0 14px rgba(183, 115, 255, 0.35), inset 0 0 0 1px rgba(183, 115, 255, 0.4); }
#overlay .panel.levelup .card.evolution { --r: #f2c14e; box-shadow: 0 0 16px rgba(242, 193, 78, 0.45), inset 0 0 12px rgba(242, 193, 78, 0.15); }
#overlay .panel.levelup .card .tag { position: static; float: none; display: block; font: 700 11px/1.2 "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.2em; color: var(--r); opacity: 1; }
#overlay .panel.levelup .card.common .tag { opacity: 0.7; }
#overlay .panel.levelup .card small { display: block; margin-top: 2px; line-height: 1.3; }
#overlay .panel.levelup .card .tags { display: flex; gap: 5px; margin-top: 6px; }
#overlay .panel.levelup .card .tags:empty { display: none; }
#overlay .panel.levelup .card .tags i { font: 700 10px "Barlow Condensed", system-ui, sans-serif; font-style: normal; letter-spacing: 0.14em; text-transform: uppercase; color: var(--c); border: 1px solid var(--c); border-radius: 2px; padding: 1px 5px; opacity: 0.9; }
#overlay .panel.levelup .card .banish { position: absolute; right: 6px; top: 6px; width: 30px; height: 30px; border-radius: 4px; border: 1px solid rgba(243, 231, 211, 0.3); background: rgba(0, 0, 0, 0.35); color: rgba(243, 231, 211, 0.7); font: 700 14px system-ui; padding: 0; }
#overlay .panel.levelup .syns { display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; margin: -4px 0 12px; }
#overlay .panel.levelup .syn { font: 700 11px "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.12em; text-transform: uppercase; color: var(--c); border: 1px solid var(--c); border-radius: 3px; padding: 2px 7px; background: rgba(0, 0, 0, 0.35); }
#overlay .panel.levelup .actions { align-items: center; gap: 14px; }
#overlay .panel.levelup .reroll { padding: 10px 18px; border-radius: 6px; border: 1px solid #d6a23c; background: rgba(40, 32, 20, 0.95); color: #efc55a; font: 800 15px "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.1em; text-transform: uppercase; }
#overlay .panel.levelup .reroll:disabled { opacity: 0.35; }
#overlay .panel.levelup .banish-left { font: 700 12px "Barlow Condensed", system-ui, sans-serif; letter-spacing: 0.1em; text-transform: uppercase; opacity: 0.65; }
@keyframes lvl-pop { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.12); opacity: 1; } 100% { transform: scale(1); } }
@keyframes card-in { 0% { transform: translateY(14px); opacity: 0; } 100% { transform: none; opacity: 1; } }
#overlay .card:disabled { opacity: 0.4; }
#overlay .actions { margin-top: 14px; display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; }
/* Long screens (shop, loadout, bench): the buttons stay in reach when the list scrolls on a small phone. */
#overlay .panel.shop .actions, #overlay .panel.tall .actions { position: sticky; bottom: -1px; z-index: 2; margin-top: 2px; padding: 12px 0 2px;
  background: linear-gradient(180deg, rgba(12, 8, 6, 0), rgba(12, 8, 6, 0.94) 36%); }
#overlay .primary { padding: 12px 22px; border-radius: 10px; border: 0; background: #e8a92f; color: #1b140f; font: 700 16px system-ui, sans-serif; }
body:not(.debug-on) #debug { display: none; }
`;

/** Settings cog: a dashed ring makes the teeth. */
const PAUSE_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><rect x="6" y="5" width="4.2" height="14" rx="1"/><rect x="13.8" y="5" width="4.2" height="14" rx="1"/></svg>`;

/** Speaker: waves when on, a cross when muted. */
const SOUND_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5H7L12 5V19L7 14.5H3Z" fill="currentColor"/><path class="wave" d="M15.5 9A4.5 4.5 0 0 1 15.5 15M18.5 6.5A8 8 0 0 1 18.5 17.5"/><path class="mute" d="M16 9.5L21 14.5M21 9.5L16 14.5"/></svg>`;

/** Banknote: a frame with a round seal in the middle. */
const NOTE_SVG = `<svg viewBox="0 0 30 20" aria-hidden="true"><path fill-rule="evenodd" d="M1 2H29V18H1Z M3.5 4.5V15.5H26.5V4.5Z M15 6.2A3.8 3.8 0 1 1 14.99 6.2Z M5.5 8.5H8.5V11.5H5.5Z M21.5 8.5H24.5V11.5H21.5Z"/></svg>`;

/** Re-triggers a one-shot CSS animation class. */
function restartAnimation(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

export interface Card {
  title: string;
  text: string;
  tag?: string;
  kind?: "weapon" | "player" | "special";
  /** Upgrade icon shown in a category-coloured disc. */
  icon?: UpgradeIcon;
  /** A picture (the weapon) on the left of the card, with optional stat bars under the text. */
  image?: string;
  /** Stat bars: label, fill 0..1, value text. */
  bars?: { label: string; value: number; text: string }[];
  /** Highlighted (the equipped weapon). */
  active?: boolean;
  disabled?: boolean;
  /** Greyed out but still tappable (its lock stays usable); the click handler decides. */
  off?: boolean;
  /** A lock toggle in the corner (shop offers kept for the next visit). */
  lock?: { on: boolean; onToggle: () => void };
  /** A price chip in the card's foot: amber when affordable, red-outlined when not, green on sale. */
  price?: { label: string; afford: boolean; sale?: boolean };
  /** Instead of a price: a grey status chip ("OWNED", "MAXED"). */
  status?: string;
}

/** The end-of-run screen. */
export interface RunSummary {
  title: string;
  subtitle: string;
  stats: { label: string; value: string }[];
  /** Damage by source, largest first. */
  damage: { label: string; value: number; color: string }[];
  /** "+42 ◆ Dust" line (empty: none). */
  dust: string;
  upgrades: string;
  actions: { label: string; onClick: () => void; minor?: boolean }[];
}

/** What the upgrade toast shows (an UpgradeDef fits). */
export interface UpgradeNotice {
  name: string;
  stat: string;
  value: string;
  icon: UpgradeIcon;
  category: UpgradeCategory;
  rarity: UpgradeRarity;
  /** Accent colour override (synergy tiers use their tag colour). */
  color?: string;
}

/** One card of the level-up screen. */
export interface LevelUpCard {
  name: string;
  text: string;
  icon: UpgradeIcon;
  category: UpgradeCategory;
  /** "new", "new · rare", "Lv 1 → 2"... */
  tag: string;
  rarity: UpgradeRarity;
  /** Build tags (label + colour). */
  tags: { label: string; color: string }[];
  evolution: boolean;
}

export interface LevelUpScreen {
  level: number;
  cards: LevelUpCard[];
  /** Synergy progress per tag: owned count / next tier count (null when maxed). */
  synergies: { label: string; color: string; count: number; next: number | null; tier: number }[];
  rerolls: number;
  banishes: number;
  onPick: (index: number) => void;
  onReroll: () => void;
  onBanish: (index: number) => void;
}

/** A dangerous enemy for the off-screen arrows. */
export interface Threat {
  position: Vec3;
  kind: "elite" | "charger" | "ranged";
  /** Metres from the hero. */
  distance: number;
}

/** How many threat arrows can show at once. */
const THREAT_ARROWS = 5;

interface Floater {
  el: HTMLElement;
  position: Vec3;
  life: number;
}

/**
 * Mobile gameplay HUD (DOM over the canvas): HP, level and its progress, cash, weapon and ammo, the
 * boss health bar, floating damage numbers, a hurt flash and banners; plus the modal overlay used by
 * the level-clear, upgrade, shop and end screens (large touch targets). Debug stats hide behind the
 * gear button (or ?debug=1).
 */
export class Hud {
  private readonly root: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly health: HTMLElement;
  private readonly hpText: HTMLElement;
  private readonly hpBar: HTMLElement;
  private readonly levelFill: HTMLElement;
  private readonly xp: HTMLElement;
  private readonly xpLevel: HTMLElement;
  private readonly xpFill: HTMLElement;
  private readonly levelName: HTMLElement;
  private readonly timer: HTMLElement;
  private readonly money: HTMLElement;
  private readonly moneyText: HTMLElement;
  private readonly gain: HTMLElement;
  private readonly ammo: HTMLElement;
  private readonly ammoName: HTMLElement;
  private readonly ammoCount: HTMLElement;
  private readonly ammoMax: HTMLElement;
  private readonly boss: HTMLElement;
  private readonly bossBar: HTMLElement;
  private readonly bossName: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly hurt: HTMLElement;
  private readonly floaters: Floater[] = [];
  private readonly screen = new Vec3();
  private bannerTimer = 0;
  /** Banners wait their turn: the one showing, a short gap, then the next. */
  private readonly bannerQueue: { text: string; kicker: string; seconds: number }[] = [];
  private bannerText = "";
  private bannerGap = 0;
  private readonly lowHp: HTMLElement;
  private lowHpOn = false;
  /** Label for the next "+N" over the cash plate ("interest"). */
  private gainLabel = "";
  /** Off-screen threat arrows (a small pool) and this frame's candidates, nearest first. */
  private readonly threats: { el: HTMLElement; tip: HTMLElement; shown: boolean; key: string }[] = [];
  private threatList: readonly Threat[] = [];
  private readonly threatPoint = new Vec3();
  private readonly upgrade: HTMLElement;
  private readonly weaponCard: HTMLElement;
  private readonly pointer: HTMLElement;
  private readonly pointerTip: HTMLElement;
  private readonly pointerText: HTMLElement;
  private pointerTarget: Vec3 | null = null;
  private pointerDistance = 0;
  private weaponTimer = 0;
  private readonly pulse: HTMLElement;
  private readonly upgradeQueue: UpgradeNotice[] = [];
  private upgradeShowing = false;
  private pulseAnchor: Entity | null = null;
  private pulseTime = 0;
  /** The pause button (Gameplay opens its pause menu; without a run it toggles the dev panel in dev mode). */
  onPause: () => void = () => { if (DEV_MODE) document.body.classList.toggle("debug-on"); };
  /** The dash button. */
  onDash: () => void = () => {};
  private dashShown = "";
  private gadgetsShown = "";

  constructor() {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    this.root = document.createElement("div");
    this.root.id = "hud";
    const bulletSvg = `<svg viewBox="4 1 16 22" aria-hidden="true"><path d="${ICON_PATHS.bullet}"/></svg>`;
    this.root.innerHTML = `
      <div class="lowhp"></div>
      <div class="hurt"></div>
      <div class="corner tl">
        <div class="plate lvl"><span class="cap"></span><span class="time"></span><div class="prog"><i></i></div></div>
        <div class="plate xp"><span class="cap"></span><div class="bar"><i></i></div></div>
        <div class="row">
          <div class="plate ammo">${bulletSvg}<span class="cap"></span><span class="count"><b></b><small></small></span></div>
          <button type="button" class="plate gear snd" aria-label="sound">${SOUND_SVG}</button>
          <button type="button" class="plate gear cog" aria-label="pause">${PAUSE_SVG}</button>
        </div>
        <div class="gadgets"></div>
      </div>
      <div class="corner tr">
        <div class="plate money">${NOTE_SVG}<b></b><span class="gain"></span></div>
        <div class="plate health"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS.heart}"/></svg><b></b><div class="hpbar"><i></i></div></div>
        <div class="plate bounty" style="display:none"><span class="cap"></span><b></b></div>
      </div>
      <button type="button" class="dash" aria-label="dash">DASH<span class="pips"></span></button>
      <div class="plate boss"><span class="cap"></span><div class="bar"><i></i></div></div>
      <div class="banner"><small></small><b></b></div>
      <div class="pulse"></div>
      <div class="upgrade"><div class="disc"></div><div class="card"><i></i><b></b><small></small></div></div>`;
    document.body.append(this.root);
    this.overlay = document.createElement("div");
    this.overlay.id = "overlay";
    document.body.append(this.overlay);
    const q = (s: string) => this.root.querySelector<HTMLElement>(s)!;
    this.health = q(".health");
    this.hpText = q(".health b");
    this.hpBar = q(".health .hpbar > i");
    this.levelFill = q(".lvl .prog > i");
    this.xp = q(".xp");
    this.xpLevel = q(".xp .cap");
    this.xpFill = q(".xp .bar > i");
    this.levelName = q(".lvl .cap");
    this.timer = q(".lvl .time");
    this.money = q(".money");
    this.moneyText = q(".money b");
    this.gain = q(".money .gain");
    this.ammo = q(".ammo");
    this.ammoName = q(".ammo .cap");
    this.ammoCount = q(".ammo b");
    this.ammoMax = q(".ammo small");
    this.boss = q(".boss");
    this.bossName = q(".boss > span");
    this.bossBar = q(".boss .bar > i");
    this.banner = q(".banner");
    this.hurt = q(".hurt");
    this.lowHp = q(".lowhp");
    for (let i = 0; i < THREAT_ARROWS; i++) {
      const el = document.createElement("div");
      el.className = "threat";
      el.innerHTML = "<i></i>";
      this.root.append(el);
      this.threats.push({ el, tip: el.querySelector("i")!, shown: false, key: "" });
    }
    this.upgrade = q(".upgrade");
    this.weaponCard = document.createElement("div");
    this.weaponCard.className = "weapon-new";
    this.weaponCard.innerHTML = "<i>NEW WEAPON</i><b></b><small></small><ul></ul>";
    this.upgrade.parentElement!.append(this.weaponCard);
    this.pointer = document.createElement("div");
    this.pointer.className = "pointer";
    this.pointer.innerHTML = "<i></i><b></b>";
    this.pointerTip = this.pointer.querySelector("i")!;
    this.pointerText = this.pointer.querySelector("b")!;
    this.upgrade.parentElement!.append(this.pointer);
    this.pulse = q(".pulse");
    this.upgrade.addEventListener("animationend", (e) => {
      if (e.target !== this.upgrade) return;
      this.upgrade.classList.remove("show");
      this.upgradeShowing = false;
      this.nextUpgrade();
    });
    if (new URLSearchParams(location.search).get("debug") === "1") document.body.classList.add("debug-on");
    q(".cog").addEventListener("click", () => this.onPause());
    const dash = q(".dash");
    dash.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onDash();
    });
    const sound = q(".snd");
    sound.classList.toggle("off", audio.muted);
    sound.addEventListener("click", () => {
      audio.setMuted(!audio.muted);
      sound.classList.toggle("off", audio.muted);
    });
    // Every modal button clicks.
    this.overlay.addEventListener("click", (e) => {
      // (Shop cards make their own sound: coins, or a knock when the cash is short.)
      const button = (e.target as Element).closest("button");
      if (!button || button.closest(".panel.shop .cards")) return;
      audio.play(button.classList.contains("reroll") || button.textContent?.startsWith("↻") ? "reroll" : button.classList.contains("banish") ? "banish" : "ui");
    });
    for (let i = 0; i < 24; i++) {
      const el = document.createElement("div");
      el.className = "dmg";
      el.style.display = "none";
      this.root.append(el);
      this.floaters.push({ el, position: new Vec3(), life: 0 });
    }
  }

  private shownHp = -1;

  private shownMaxHp = -1;

  /** Heart, number and a short bar; turns brighter red and pulses at a quarter or less, shakes on hits. */
  setHp(hp: number, max: number): void {
    const value = Math.ceil(Math.max(0, hp));
    if (value === this.shownHp && max === this.shownMaxHp) return;
    if (value < this.shownHp) restartAnimation(this.health, "hit");
    this.shownHp = value;
    this.shownMaxHp = max;
    this.hpText.textContent = String(value);
    this.hpBar.style.width = `${Math.min(100, (100 * value) / max)}%`;
    this.health.classList.toggle("low", value > 0 && value <= max * LOW_HP_FRACTION);
  }

  private shownLevel = 0;

  /** Character level and XP toward the next level (flashes on a level-up). */
  setXp(level: number, xp: number, needed: number): void {
    if (level !== this.shownLevel) {
      if (this.shownLevel > 0) restartAnimation(this.xp, "up");
      this.shownLevel = level;
      this.xpLevel.textContent = `LV ${level}`;
    }
    setWidth(this.xpFill, Math.min(100, (100 * xp) / needed));
  }

  /** Wave name small, the timer (or BOSS / CLEAR) large, wave progress along the plate's bottom edge. */
  setWave(label: string, progress: number, right: string): void {
    setWidth(this.levelFill, Math.round(progress * 100));
    if (this.levelName.textContent !== label) this.levelName.textContent = label;
    if (this.timer.textContent !== right) {
      this.timer.textContent = right;
      this.timer.classList.toggle("alert", !/\d/.test(right));
    }
  }

  private shownCash = -1;

  setCash(amount: number): void {
    if (amount === this.shownCash) return;
    // A pop, a gold-green flash and a floating "+N" when cash comes in (not on the first draw or
    // when spending).
    if (amount > this.shownCash && this.shownCash >= 0) {
      restartAnimation(this.money, "pop");
      this.gain.textContent = `+${Math.floor(amount - this.shownCash)}${this.gainLabel ? ` ${this.gainLabel}` : ""}`;
      this.gain.classList.toggle("long", !!this.gainLabel);
      this.gainLabel = "";
      restartAnimation(this.gain, "show");
    }
    this.shownCash = amount;
    this.moneyText.textContent = String(Math.max(0, Math.floor(amount)));
  }

  /** Names the next cash gain: the "+N" over the cash plate reads "+N INTEREST" and stays longer. */
  cashNote(label: string): void {
    this.gainLabel = label.toUpperCase();
  }

  private ammoKey = "";

  /** Small weapon name, the magazine count large and the capacity small; warns when low. */
  setWeapon(label: string, ammo: number, magazine: number, reloading: boolean): void {
    const key = `${label}|${ammo}|${magazine}|${reloading}`;
    if (key === this.ammoKey) return;
    this.ammoKey = key;
    this.ammoName.textContent = reloading ? "Reloading" : label;
    this.ammoCount.textContent = String(ammo);
    this.ammoMax.textContent = `/ ${magazine}`;
    this.ammo.classList.toggle("reloading", reloading);
    this.ammo.classList.toggle("low", !reloading && magazine > 0 && ammo <= magazine * 0.25);
  }

  setBoss(name: string | null, fraction = 0): void {
    const display = name ? "block" : "none";
    if (this.boss.style.display !== display) this.boss.style.display = display;
    if (!name) return;
    if (this.bossName.textContent !== name) this.bossName.textContent = name;
    setWidth(this.bossBar, Math.max(0, fraction) * 100);
  }

  /**
   * Points at an off-screen target (null hides it); `distance` in metres is shown in the badge.
   * "boss": red; "way": gold, the way on to the next level.
   */
  setPointer(target: Vec3 | null, distance = 0, kind: "boss" | "way" = "boss"): void {
    this.pointerTarget = target;
    this.pointerDistance = distance;
    this.pointer.classList.toggle("way", kind === "way");
    if (!target) this.pointer.style.display = "none";
  }

  /** The level's bounty contract under the health plate (null hides it). */
  setBounty(b: { text: string; reward: number; state: "on" | "done" | "failed" } | null): void {
    const el = this.root.querySelector<HTMLElement>(".bounty")!;
    if (!b) {
      el.style.display = "none";
      return;
    }
    el.style.display = "grid";
    el.className = `plate bounty ${b.state}`;
    const cap = b.state === "done" ? `BOUNTY PAID +${b.reward}$` : b.state === "failed" ? "BOUNTY LOST" : `BOUNTY · ${b.reward}$`;
    const capEl = el.querySelector(".cap")!, text = el.querySelector("b")!;
    if (capEl.textContent !== cap) capEl.textContent = cap;
    if (text.textContent !== b.text) text.textContent = b.text;
  }

  /** The recharge value last written to the dash button. */
  private dashCd = "";

  /** Dash button: shown in play; charges as pips, `cooldown` (0..1) the part of a recharge still to go. */
  setDash(visible: boolean, charges: number, max: number, cooldown: number): void {
    const el = this.root.querySelector<HTMLElement>(".dash")!;
    const key = `${visible}|${charges}|${max}`;
    if (key !== this.dashShown) {
      this.dashShown = key;
      el.classList.toggle("on", visible);
      el.classList.toggle("empty", charges <= 0);
      el.querySelector(".pips")!.innerHTML = max > 1 ? Array.from({ length: max }, (_, i) => `<i class="${i < charges ? "full" : ""}"></i>`).join("") : "";
    }
    // The recharge ring in 1% steps: a new value repaints the button (a conic gradient with a shadow)
    // over the canvas, so not every frame.
    const cd = charges >= max ? "0" : (Math.ceil(cooldown * 100) / 100).toFixed(2);
    if (cd !== this.dashCd) {
      this.dashCd = cd;
      el.style.setProperty("--cd", cd);
    }
  }

  /** Owned gadgets as small icons with their level under the ammo plate. */
  setGadgets(list: { icon: UpgradeIcon; color: string; level: number }[]): void {
    const key = list.map((g) => `${g.icon}${g.level}`).join(",");
    if (key === this.gadgetsShown) return;
    this.gadgetsShown = key;
    this.root.querySelector(".gadgets")!.innerHTML = list.map((g) => `<span class="plate" style="color:${g.color}">${iconSvg(g.icon)}<b>${g.level}</b></span>`).join("");
  }

  /**
   * A banner above the hero: `text` big (one or two lines), `kicker` small over it. One shows at a
   * time: a new one waits in a short queue while the current one is cut short (never replaced
   * mid-read); the same text is not queued twice.
   */
  showBanner(text: string, seconds = 2, kicker = ""): void {
    if (this.bannerTimer > 0 || this.bannerGap > 0) {
      if (text === this.bannerText || this.bannerQueue.some((b) => b.text === text)) return;
      if (this.bannerQueue.length >= 3) this.bannerQueue.shift();
      this.bannerQueue.push({ text, kicker, seconds });
      this.bannerTimer = Math.min(this.bannerTimer, 0.9);
      return;
    }
    this.presentBanner(text, kicker, seconds);
  }

  private presentBanner(text: string, kicker: string, seconds: number): void {
    this.bannerText = text;
    this.banner.querySelector("small")!.textContent = kicker;
    this.banner.querySelector("b")!.textContent = text;
    this.banner.classList.add("show");
    this.bannerTimer = seconds;
  }

  /** Drops the banner and anything queued (a new level, a restart). */
  clearBanners(): void {
    this.bannerQueue.length = 0;
    this.bannerTimer = 0;
    this.bannerGap = 0;
    this.bannerText = "";
    this.banner.classList.remove("show");
  }

  /**
   * Low health (`on`): the red edge stays; `beat()` throbs it once (Gameplay calls it with each
   * heartbeat sound).
   */
  setLowHealth(on: boolean): void {
    if (on === this.lowHpOn) return;
    this.lowHpOn = on;
    this.lowHp.classList.toggle("on", on);
    if (!on) this.lowHp.classList.remove("beat");
  }

  beat(): void {
    if (this.lowHpOn) restartAnimation(this.lowHp, "beat");
  }

  /** This frame's dangerous enemies, nearest first (the off-screen ones get an arrow at the screen edge). */
  setThreats(list: readonly Threat[]): void {
    this.threatList = list;
  }

  /**
   * Upgrade acquired: a category-coloured icon disc pops in above the action with a glow ring, a
   * compact name / stat card under it, a ring pulse on the ground around `anchor` (the hero), then
   * everything fades (~1.6 s). Gameplay keeps running; several notices play one after another.
   */
  showUpgrade(notice: UpgradeNotice, anchor: Entity | null = null): void {
    this.upgradeQueue.push(notice);
    if (anchor) {
      this.pulseAnchor = anchor;
      this.pulseTime = 0.7;
      this.pulse.style.setProperty("--c", notice.color ?? CATEGORY_COLORS[notice.category]);
      this.pulse.classList.remove("show");
      void this.pulse.offsetWidth;
      this.pulse.classList.add("show");
    }
    if (!this.upgradeShowing) this.nextUpgrade();
  }

  private nextUpgrade(): void {
    const notice = this.upgradeQueue.shift();
    if (!notice) return;
    this.upgradeShowing = true;
    const el = this.upgrade;
    el.style.setProperty("--c", notice.color ?? CATEGORY_COLORS[notice.category]);
    el.querySelector(".disc")!.innerHTML = iconSvg(notice.icon);
    el.querySelector(".card i")!.textContent = notice.rarity === "common" ? "" : notice.rarity.toUpperCase();
    el.querySelector(".card b")!.textContent = notice.name;
    const small = el.querySelector(".card small")!;
    small.textContent = `${notice.stat} `;
    const em = document.createElement("em");
    em.textContent = notice.value;
    small.append(em);
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
  }

  /**
   * A new weapon: a compact card (name, one line of identity, stat chips) for a few seconds; play
   * does not stop.
   */
  showWeapon(name: string, text: string, stats: string[], color = "#ff7a2e", seconds = 3.2): void {
    const el = this.weaponCard;
    el.style.setProperty("--c", color);
    el.querySelector("b")!.textContent = name;
    el.querySelector("small")!.textContent = text;
    const ul = el.querySelector("ul")!;
    ul.replaceChildren(...stats.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
    el.classList.add("show");
    this.weaponTimer = seconds;
  }

  flashHurt(): void {
    this.hurt.style.transition = "none";
    this.hurt.style.opacity = "1";
    requestAnimationFrame(() => {
      this.hurt.style.transition = "opacity 0.35s";
      this.hurt.style.opacity = "0";
    });
  }

  /** Floating number at a world position. */
  damageNumber(position: Vec3, text: string, kind: "normal" | "crit" | "player" | "heal" | "burn" | "tech" = "normal"): void {
    // Settings: numbers over enemies can be turned off (the hero's own -HP / +HP always show).
    if (!settings.numbers && kind !== "player" && kind !== "heal") return;
    const f = this.floaters.find((x) => x.life <= 0) ?? this.floaters.reduce((a, b) => (a.life < b.life ? a : b));
    f.position.copy(position);
    f.life = 0.7;
    f.el.textContent = text;
    f.el.className = `dmg${kind === "normal" ? "" : ` ${kind}`}`;
    f.el.style.display = "block";
  }

  update(dt: number, camera: ScreenProjector): void {
    if (this.pointerTarget) this.placePointer(camera);
    if (this.weaponTimer > 0) {
      this.weaponTimer -= dt;
      if (this.weaponTimer <= 0) this.weaponCard.classList.remove("show");
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.banner.classList.remove("show");
        this.bannerGap = 0.32;
      }
    } else if (this.bannerGap > 0) {
      this.bannerGap -= dt;
      if (this.bannerGap <= 0) {
        this.bannerText = "";
        const next = this.bannerQueue.shift();
        if (next) this.presentBanner(next.text, next.kicker, next.seconds);
      }
    }
    this.placeThreats(camera);
    if (this.pulseTime > 0 && this.pulseAnchor) {
      this.pulseTime -= dt;
      camera.toScreen(this.pulseAnchor.getPosition(), this.screen);
      this.pulse.style.left = `${this.screen.x}px`;
      this.pulse.style.top = `${this.screen.y}px`;
    }
    for (const f of this.floaters) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) {
        f.el.style.display = "none";
        continue;
      }
      f.position.y += dt * 1.2;
      camera.toScreen(f.position, this.screen);
      f.el.style.left = `${this.screen.x}px`;
      f.el.style.top = `${this.screen.y}px`;
      f.el.style.opacity = `${Math.min(1, f.life / 0.3)}`;
    }
  }

  /**
   * Threat arrows: each off-screen candidate (nearest first, up to the pool size) gets an arrow on the
   * line from the screen's middle toward it, clamped inside an inset frame (clear of the top plates
   * and the dash button); brighter when closer, throbbing when very close.
   */
  private placeThreats(camera: ScreenProjector): void {
    const w = camera.width, h = camera.height;
    const cx = w / 2, cy = h * 0.55;
    const left = 20, right = w - 20, top = 150, bottom = h - 34;
    let used = 0;
    for (const t of this.threatList) {
      if (used >= this.threats.length) break;
      const p = camera.toScreen(this.threatPoint.set(t.position.x, 1, t.position.z), this.screen);
      if (p.z > 0 && p.x > 6 && p.x < w - 6 && p.y > 60 && p.y < h - 6) continue;
      let dx = p.x - cx, dy = p.y - cy;
      if (p.z <= 0) { dx = -dx; dy = -dy; }
      const tx = dx > 0 ? (right - cx) / dx : dx < 0 ? (left - cx) / dx : Infinity;
      const ty = dy > 0 ? (bottom - cy) / dy : dy < 0 ? (top - cy) / dy : Infinity;
      const k = Math.min(tx, ty);
      if (!Number.isFinite(k)) continue;
      let x = cx + dx * k, y = cy + dy * k;
      // Clear of the dash button (bottom right).
      if (x > w - 124 && y > h - 132) y = h - 132;
      const a = this.threats[used++];
      const key = `${t.kind === "elite" ? "elite" : ""}${t.distance < 9 ? " near" : ""}`;
      if (!a.shown || a.key !== key) {
        a.el.className = `threat ${key}`;
        a.el.style.display = "block";
        a.shown = true;
        a.key = key;
      }
      a.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(3)}rad)`;
      a.el.style.opacity = Math.min(1, Math.max(0.45, 1.25 - t.distance / 30)).toFixed(2);
    }
    for (let i = used; i < this.threats.length; i++) {
      const a = this.threats[i];
      if (!a.shown) continue;
      a.shown = false;
      a.el.style.display = "none";
    }
  }

  /**
   * The boss pointer: hidden while the boss is on screen; otherwise on the line from the screen's
   * middle toward the boss, clamped inside an inset frame (clear of the top plates and the stick).
   */
  private placePointer(camera: ScreenProjector): void {
    const p = camera.toScreen(this.pointerTarget!, this.screen);
    const w = camera.width, h = camera.height;
    // On screen, or close enough that its body is in view (a big boss's feet can be off the bottom edge).
    if (this.pointerDistance < 9 || (p.z > 0 && p.x > 8 && p.x < w - 8 && p.y > 8 && p.y < h - 8)) {
      this.pointer.style.display = "none";
      return;
    }
    const cx = w / 2, cy = h * 0.55;
    let dx = p.x - cx, dy = p.y - cy;
    if (p.z <= 0) { dx = -dx; dy = -dy; }
    const left = 28, right = w - 28, top = 150, bottom = h - 70;
    const tx = dx > 0 ? (right - cx) / dx : dx < 0 ? (left - cx) / dx : Infinity;
    const ty = dy > 0 ? (bottom - cy) / dy : dy < 0 ? (top - cy) / dy : Infinity;
    const t = Math.min(tx, ty);
    if (!Number.isFinite(t)) return;
    this.pointer.style.display = "block";
    this.pointer.style.transform = `translate(${cx + dx * t}px, ${cy + dy * t}px)`;
    this.pointerTip.style.transform = `rotate(${Math.atan2(dy, dx)}rad) translateX(19px)`;
    const metres = `${Math.round(this.pointerDistance)}m`;
    if (this.pointerText.textContent !== metres) this.pointerText.textContent = metres;
  }

  /** Opens the modal with a title, text, optional cards (each a button) and optional actions. */
  openModal(options: { title: string; text?: string; image?: string; cards?: Card[]; compact?: boolean; levelUp?: boolean; className?: string; hint?: string; onCard?: (index: number) => void; actions?: { label: string; onClick: () => void; minor?: boolean }[] }): void {
    if (!this.modalOpen) audio.play("ui_open");
    const panel = document.createElement("div");
    panel.className = options.levelUp ? "panel levelup" : `panel${options.className ? ` ${options.className}` : ""}`;
    const h = document.createElement("h2");
    h.textContent = options.title;
    panel.append(h);
    if (options.image) {
      const img = document.createElement("img");
      img.className = "hero-art";
      img.alt = "";
      img.src = options.image;
      panel.append(img);
    }
    if (options.text) {
      const p = document.createElement("p");
      p.textContent = options.text;
      panel.append(p);
    }
    if (options.cards) {
      const cards = document.createElement("div");
      cards.className = options.compact ? "cards compact" : "cards";
      options.cards.forEach((card, i) => {
        const b = document.createElement("button");
        b.type = "button";
        const priced = !!card.price || !!card.status;
        b.className = `card ${card.kind ?? ""}${card.image ? " has-art" : ""}${card.active ? " equipped" : ""}${card.off ? " off" : ""}${card.price && !card.price.afford ? " poor" : ""}`;
        b.disabled = !!card.disabled;
        if (card.image) {
          b.innerHTML = `<span class="art"><img alt="" loading="lazy"></span>${card.tag && !priced ? `<span class="tag"></span>` : ""}<b></b><small></small>${card.bars?.length ? `<span class="bars"></span>` : ""}`;
          b.querySelector("img")!.src = card.image;
          const bars = b.querySelector(".bars");
          for (const bar of card.bars ?? []) {
            const label = document.createElement("span"), track = document.createElement("i"), value = document.createElement("em");
            label.textContent = bar.label;
            track.style.setProperty("--v", `${Math.round(Math.max(0.04, Math.min(1, bar.value)) * 100)}%`);
            value.textContent = bar.text;
            bars!.append(label, track, value);
          }
        } else b.innerHTML = `${card.icon ? `<span class="ci">${iconSvg(card.icon)}</span>` : ""}${card.tag && !priced ? `<span class="tag"></span>` : ""}<b></b><small></small>`;
        if (card.icon && card.kind) b.style.setProperty("--c", CATEGORY_COLORS[card.kind]);
        if (card.tag && !priced) b.querySelector(".tag")!.textContent = card.tag;
        if (priced) {
          // The foot: price (or status) chip, the tag as a small note beside it; the lock sits at its right.
          const foot = document.createElement("span");
          foot.className = `foot${card.lock ? " locks" : ""}`;
          const chip = document.createElement("span");
          chip.className = card.price ? `price${card.price.sale ? " sale" : ""}${card.price.afford ? "" : " no"}` : "price status";
          chip.textContent = card.price?.label ?? card.status ?? "";
          foot.append(chip);
          if (card.tag) {
            const note = document.createElement("em");
            if (card.price?.sale) note.className = "sale";
            note.textContent = card.tag;
            foot.append(note);
          }
          b.append(foot);
        }
        b.querySelector("b")!.textContent = card.title;
        b.querySelector("small")!.textContent = card.text;
        b.addEventListener("click", () => options.onCard?.(i));
        if (card.lock) {
          const lock = document.createElement("span");
          lock.className = `lock${card.lock.on ? " on" : ""}`;
          lock.setAttribute("role", "button");
          lock.setAttribute("aria-label", card.lock.on ? "unlock" : "lock");
          lock.textContent = card.lock.on ? "🔒" : "🔓";
          const toggle = card.lock.onToggle;
          lock.addEventListener("click", (e) => {
            e.stopPropagation();
            audio.play("lock");
            toggle();
          });
          b.append(lock);
        }
        cards.append(b);
      });
      panel.append(cards);
    }
    if (options.hint) {
      const hint = document.createElement("p");
      hint.className = "hint";
      hint.textContent = options.hint;
      panel.append(hint);
    }
    if (options.actions) {
      const actions = document.createElement("div");
      actions.className = "actions";
      for (const a of options.actions) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = a.minor ? "primary minor" : "primary";
        b.textContent = a.label;
        b.addEventListener("click", a.onClick);
        actions.append(b);
      }
      panel.append(actions);
    }
    this.overlay.replaceChildren(panel);
    this.overlay.classList.add("open");
  }

  /**
   * The level-up choice (the game is paused underneath): synergy progress chips, three cards (icon,
   * name, stat, build tags, stack level; evolutions highlighted), a small banish button per card and a
   * reroll button, both with their remaining counts.
   */
  openLevelUp(o: LevelUpScreen): void {
    const panel = document.createElement("div");
    panel.className = "panel levelup";
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const chips = o.synergies
      .map((t) => `<span class="syn" style="--c:${t.color}">${esc(t.label)} ${t.next === null ? "MAX" : `${t.count}/${t.next}`}${t.tier ? ` · ${"I".repeat(t.tier)}` : ""}</span>`)
      .join("");
    panel.innerHTML = `<h2>LEVEL UP</h2><p>Level ${o.level} · choose one</p><div class="syns">${chips}</div><div class="cards"></div>
      <div class="actions"><button type="button" class="reroll">↻ Reroll <b>${o.rerolls}</b></button><span class="banish-left">✕ banish · ${o.banishes} left</span></div>`;
    const cards = panel.querySelector(".cards")!;
    o.cards.forEach((c, i) => {
      const card = document.createElement("div");
      card.className = `card ${c.category} ${c.rarity}${c.evolution ? " evolution" : ""}`;
      card.setAttribute("role", "button");
      card.style.setProperty("--c", CATEGORY_COLORS[c.category]);
      card.innerHTML = `<span class="ci">${iconSvg(c.icon)}</span><span class="tag">${esc(c.evolution ? "EVOLUTION" : c.tag)}</span><b>${esc(c.name)}</b><small>${esc(c.text)}</small>
        <span class="tags">${c.tags.map((t) => `<i style="--c:${t.color}">${esc(t.label)}</i>`).join("")}</span>
        ${o.banishes > 0 ? `<button type="button" class="banish" aria-label="banish">✕</button>` : ""}`;
      card.addEventListener("click", () => o.onPick(i));
      card.querySelector(".banish")?.addEventListener("click", (e) => {
        e.stopPropagation();
        o.onBanish(i);
      });
      cards.append(card);
    });
    const reroll = panel.querySelector<HTMLButtonElement>(".reroll")!;
    reroll.disabled = o.rerolls <= 0;
    reroll.addEventListener("click", () => o.onReroll());
    if (o.banishes <= 0) panel.querySelector<HTMLElement>(".banish-left")!.style.display = "none";
    this.overlay.replaceChildren(panel);
    this.overlay.classList.add("open");
  }

  /** The end-of-run screen: headline numbers, damage by source, Dust earned, the build, actions. */
  openSummary(o: RunSummary): void {
    const panel = document.createElement("div");
    panel.className = "panel summary";
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const top = Math.max(1, ...o.damage.map((d) => d.value));
    panel.innerHTML = `<h2>${esc(o.title)}</h2><p>${esc(o.subtitle)}</p>
      <div class="grid">${o.stats.map((s) => `<div><b>${esc(s.value)}</b><small>${esc(s.label)}</small></div>`).join("")}</div>
      ${o.damage.length ? `<div class="dmg">${o.damage.map((d) => `<div style="--c:${d.color};--v:${Math.max(2, Math.round((100 * d.value) / top))}%"><span>${esc(d.label)}</span><i></i><em>${d.value >= 10000 ? `${(d.value / 1000).toFixed(0)}k` : Math.round(d.value)}</em></div>`).join("")}</div>` : ""}
      ${o.dust ? `<div class="dust">${esc(o.dust)}</div>` : ""}
      ${o.upgrades ? `<div class="ups">${esc(o.upgrades)}</div>` : ""}
      <div class="actions"></div>`;
    const actions = panel.querySelector(".actions")!;
    for (const a of o.actions) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = a.minor ? "primary minor" : "primary";
      b.textContent = a.label;
      b.addEventListener("click", a.onClick);
      actions.append(b);
    }
    this.overlay.replaceChildren(panel);
    this.overlay.classList.add("open");
  }

  closeModal(): void {
    this.overlay.classList.remove("open");
    this.overlay.replaceChildren();
  }

  get modalOpen(): boolean {
    return this.overlay.classList.contains("open");
  }
}

/**
 * A bar's width in percent, written only when it moves by a tenth of a percent or more: the HUD is
 * fed every frame, and each style write re-lays and repaints the plate over the canvas.
 */
function setWidth(el: HTMLElement, percent: number): void {
  const value = `${(Math.round(percent * 10) / 10).toFixed(1)}%`;
  // Compared with what was written (the style reads back normalised: "45%" for "45.0%").
  if (widths.get(el) === value) return;
  widths.set(el, value);
  el.style.width = value;
}
const widths = new WeakMap<HTMLElement, string>();
