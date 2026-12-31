/**
 * pefigo's uncertain.NewConfig for arithmetic on values that are nearly
 * always fixed, where nothing is drawn. Go's generator takes longer to seed
 * than such a sum takes, so it is made at the first draw.
 */
import { GoRand } from "../engine/gorand.ts";
import type { Random } from "../engine/random.ts";
import { type Config, redraw } from "../uncertain.ts";

export function goConfigOnDemand(seed: number, samples: number): Config {
  let made: GoRand | undefined;
  const go = () => (made ??= new GoRand(seed));
  const random: Random = { float: () => go().float(), normal: () => go().normal(), below: (n) => go().below(n) };
  return redraw(random, samples, true);
}
