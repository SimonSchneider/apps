/**
 * The way pefi's forecast draws samples: sample number i of every list of
 * samples belongs to future number i. Arithmetic on two lists pairs them up,
 * where pefigo picks from each at random. A value that is still a
 * distribution, such as an uncertain transfer amount, gives a new number
 * every time, as in pefigo.
 */
import { type Config, type Value, constant } from "../uncertain.ts";
import type { Random } from "./random.ts";

export function paths(random: Random, samples: number): Config {
  const config: Config = {
    samples,
    path: 0,
    random,
    exact: false,
    paired: true,
    sample(v) {
      switch (v.kind) {
        case "fixed":
        case "repeated":
          return v.value;
        case "empirical":
          return v.samples[config.path]!;
        case "uniform":
          return v.min + random.float() * (v.max - v.min);
        case "normal":
          return random.normal() * v.stddev + v.mean;
        case "mapped":
          return v.sample(config);
      }
    },
  };
  return config;
}

/**
 * A value drawn once for every future, so that using it twice gives the same
 * number in the same future. A value that is the same in all of them is left
 * as it is.
 */
export function drawn(config: Config, v: Value): Value {
  if (v.kind === "empirical" || constant(v) !== undefined) return v;
  const samples = new Float64Array(config.samples);
  for (let i = 0; i < samples.length; i++) {
    config.path = i;
    samples[i] = config.sample(v);
  }
  return { kind: "empirical", samples };
}
