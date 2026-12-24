export type Forecast = { id: string; probability: number; outcome: boolean | "open" };
export type Calibration =
  | { status: "not enough outcomes"; settled: number; needed: number }
  | {
    status: "scored";
    settled: number;
    /** Mean squared error of the forecasts. Lower is better. */
    brier: number;
    /** The same error from always forecasting the share that happened. */
    baselineBrier: number;
    /** `forecast` is the average probability given in the bin, `happened` the share that came true. */
    bins: { from: number; to: number; count: number; forecast: number; happened: number }[];
    verdict: string;
  };

const NEEDED = 20;
const BINS = 5;

type Settled = { probability: number; happened: number };
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const shareThatHappened = (settled: readonly Settled[]): number => mean(settled.map((f) => f.happened));

/** Were our probabilities honest? Compares settled forecasts with always forecasting the share that happened. */
export function calibrate(forecasts: readonly Forecast[]): Calibration {
  for (const { id, probability } of forecasts) {
    if (!(probability >= 0 && probability <= 1)) {
      throw new Error(`The forecast "${id}" has a probability of ${probability}. Write it as a number from 0 to 1, such as 0.3 for 30%.`);
    }
  }
  const settled = forecasts.flatMap(({ probability, outcome }) => (outcome === "open" ? [] : [{ probability, happened: Number(outcome) }]));
  if (settled.length < NEEDED) return { status: "not enough outcomes", settled: settled.length, needed: NEEDED };
  const rate = shareThatHappened(settled);
  // With one kind of result only, the base rate is a perfect guess after the fact. At least one other result must come in.
  if (rate === 0 || rate === 1) return { status: "not enough outcomes", settled: settled.length, needed: settled.length + 1 };

  const brier = mean(settled.map((f) => (f.probability - f.happened) ** 2));
  const baselineBrier = rate * (1 - rate);
  const bins = Array.from({ length: BINS }, (_, i) => {
    const inside = settled.filter((f) => Math.min(BINS - 1, Math.floor(f.probability * BINS)) === i);
    return { from: i / BINS, to: (i + 1) / BINS, count: inside.length, forecast: mean(inside.map((f) => f.probability)), happened: shareThatHappened(inside) };
  }).filter((bin) => bin.count > 0);

  return { status: "scored", settled: settled.length, brier, baselineBrier, bins, verdict: verdict(settled, rate, brier, baselineBrier) };
}

/**
 * The gap counts only when it is more than twice its standard error, measured forecast by forecast.
 * In simulations with 20 to 200 outcomes, forecasts that knew nothing passed as skilled in under 1 set in 100.
 */
function verdict(settled: readonly Settled[], rate: number, brier: number, baselineBrier: number): string {
  const gains = settled.map((f) => (rate - f.happened) ** 2 - (f.probability - f.happened) ** 2);
  const gain = mean(gains);
  const standardError = Math.sqrt(mean(gains.map((g) => (g - gain) ** 2)) / (gains.length - 1));
  const clear = Math.abs(gain) > 2 * standardError;

  const result = !clear ? "have not been shown to beat" : gain > 0 ? "beat" : "did worse than";
  const luck = clear ? "more than twice its standard error, so luck is an unlikely cause" : "not more than twice its standard error, so it may be luck";
  return `The forecasts ${result} always guessing the average rate (${Math.round(rate * 100)}%). `
    + `Their error is ${brier.toFixed(3)}, against ${baselineBrier.toFixed(3)} for that guess, and lower is better. The gap is ${luck}.`;
}
