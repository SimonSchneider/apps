// What a phone does during a workout: it says when the rest is over, and keeps
// its screen on.
import { sessionSets } from "../log/logic.ts";
import type { Training } from "../training.ts";

const REST_KEY = "workout.restTarget";
const REST_DEFAULT = 120;
export const REST_STEP = 15; // seconds

export const restTarget = (): number => Number(localStorage.getItem(REST_KEY)) || REST_DEFAULT;

/** Makes the time to rest longer or shorter. */
export function adjustRest(training: Training, by: number): void {
  localStorage.setItem(REST_KEY, String(Math.min(600, Math.max(REST_STEP, restTarget() + by))));
  scheduleRestAlert(training);
}

let audio: AudioContext | undefined;

/** Browsers only allow sound after a tap, so this is called when something is tapped. */
export function primeAudio(): void {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    // no sound available
  }
}

function beep(): void {
  if (audio?.state !== "running") return;
  const t = audio.currentTime;
  for (const [delay, freq] of [[0, 880], [0.2, 1175]] as const) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t + delay);
    gain.gain.exponentialRampToValueAtTime(0.3, t + delay + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.16);
    osc.connect(gain).connect(audio.destination);
    osc.start(t + delay);
    osc.stop(t + delay + 0.18);
  }
}

let timer: ReturnType<typeof setTimeout>;

/** Plans the alert for the end of the rest after the last set, if there's a workout. */
export function scheduleRestAlert(training: Training): void {
  clearTimeout(timer);
  const session = training.active();
  const last = session && sessionSets(training.sets(), session.id).at(-1);
  if (!last) return;
  const remaining = last.at + restTarget() * 1000 - Date.now();
  if (remaining <= 0) return;
  timer = setTimeout(() => {
    if (document.visibilityState !== "visible") return;
    navigator.vibrate?.([200, 100, 200]);
    beep();
  }, remaining);
}

let lock: WakeLockSentinel | undefined;
let wanted = false;
let busy = false;

/** Keeps the screen on, or lets it turn off again. */
export function keepAwake(want = wanted): void {
  wanted = want;
  void update();
}

async function update(): Promise<void> {
  if (!navigator.wakeLock || busy) return;
  busy = true;
  const want = wanted;
  try {
    if (want && !lock && document.visibilityState === "visible") {
      lock = await navigator.wakeLock.request("screen");
      lock.addEventListener("release", () => (lock = undefined));
    } else if (!want && lock) {
      await lock.release();
    }
  } catch {
    // denied or unsupported: the screen just dims as usual
  }
  busy = false;
  if (wanted !== want) void update();
}

document.addEventListener("visibilitychange", () => keepAwake()); // hiding the page ends it
