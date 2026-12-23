// Sunset, good to about a minute. Method: NOAA solar calculator equations.
// @ts-check

const RAD = Math.PI / 180;

/**
 * Moment of sunset on a day at a place, or null where the sun does not set.
 * @param {string} day  "2026-12-22" at the course
 * @param {number} lon @param {number} lat
 * @returns {number|null}
 */
export function sunsetOn(day, lon, lat) {
  const [y, m, d] = day.split('-').map(Number);
  // Solar noon falls on the right calendar day when the longitude is taken into account.
  let ms = Date.UTC(y, m - 1, d, 18) - lon * 4 * 60_000;
  for (let k = 0; k < 3; k++) {
    const t = (ms / 86_400_000 + 2440587.5 - 2451545) / 36525;
    const meanLon = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
    const anomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    const ecc = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    const centre = Math.sin(anomaly * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t))
      + Math.sin(2 * anomaly * RAD) * (0.019993 - 0.000101 * t) + Math.sin(3 * anomaly * RAD) * 0.000289;
    const node = 125.04 - 1934.136 * t;
    const appLon = meanLon + centre - 0.00569 - 0.00478 * Math.sin(node * RAD);
    const tilt = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(node * RAD);
    const decl = Math.asin(Math.sin(tilt * RAD) * Math.sin(appLon * RAD));
    const q = Math.tan((tilt / 2) * RAD) ** 2;
    const eqTime = 4 / RAD * (q * Math.sin(2 * meanLon * RAD) - 2 * ecc * Math.sin(anomaly * RAD)
      + 4 * ecc * q * Math.sin(anomaly * RAD) * Math.cos(2 * meanLon * RAD)
      - 0.5 * q * q * Math.sin(4 * meanLon * RAD) - 1.25 * ecc * ecc * Math.sin(2 * anomaly * RAD));
    const cosHour = Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(decl)) - Math.tan(lat * RAD) * Math.tan(decl);
    if (Math.abs(cosHour) > 1) return null;
    const minutes = 720 - 4 * (lon - Math.acos(cosHour) / RAD) - eqTime; // UTC minutes of the day
    ms = Date.UTC(y, m - 1, d) + minutes * 60_000;
  }
  return Math.round(ms);
}
