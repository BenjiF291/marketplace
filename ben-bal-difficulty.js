'use strict';

const startPower = 50;
const minPower = 45;
const maxPower = 70;
const targetWinRate = 0.75;
const windowSize = 20;
const resultScore = { player: 1, draw: 0.5, robot: 0 };
const clamp = power => Math.min(maxPower, Math.max(minPower, power));
const powerFor = state => Number.isFinite(state?.power) ? clamp(state.power) : startPower;
const ref = (db, user, league) => db.collection('benBalDifficulty').doc(user).collection('leagues').doc(league);

function recordResult(state, winner) {
  if (!Object.hasOwn(resultScore, winner)) throw Error('Invalid completed Ben-Bal result.');
  const recent = [...(state?.recent ?? []), winner].slice(-windowSize);
  const winRate = recent.reduce((sum, result) => sum + resultScore[result], 0) / recent.length;
  const offset = winRate - targetWinRate;
  // Use a small proportional step so a run of similar rolling windows does
  // not swing the power before the consequences show up in the window.
  const adjustment = recent.length < 5 || (winRate >= 0.70 && winRate <= 0.80) ? 0 :
    Math.sign(offset) * Math.min(5, (Math.abs(offset) - 0.05) * recent.length / 5);
  return { power: clamp(Math.round((powerFor(state) + adjustment) * 10) / 10), recent };
}

module.exports = { startPower, minPower, maxPower, powerFor, ref, recordResult };
