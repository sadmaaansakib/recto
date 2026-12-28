/** How much of the pen's pressure reaches the line. */
export const PRESSURE = { off: 0, low: 0.35, medium: 0.65, high: 1 };
export type Pressure = keyof typeof PRESSURE;
/** Pulls pressure towards the middle. It is saved with the stroke, so ink looks the same on every device. */
export const soften = (pressure: number, level: Pressure) => 0.5 + (pressure - 0.5) * PRESSURE[level];
