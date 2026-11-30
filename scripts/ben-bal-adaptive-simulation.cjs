const { cards } = require('../data/card-statistics.json');
const { readAllocations } = require('../ben-bal-allocations');
const { naturalPosition } = require('../public/ben-bal-card');
const { createMatch, playable } = require('../public/ben-bal-match-engine');
const { generateTeam, createPolicy } = require('../public/ben-bal-robot');
const { leagues, eligibility } = require('../ben-bal-leagues');
const { robotTeam } = require('../ben-bal-rewards');
const { powerFor, recordResult, minPower, maxPower } = require('../ben-bal-difficulty');

function rng(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function play(player, robot, random) {
  const playerPolicy = createPolicy(random, robot);
  const match = createMatch(player, robot, createPolicy(random, player));
  const revealed = [];
  let view = match.view();
  while (view.phase !== 'complete') {
    const unused = view.player.filter(entry => !entry.used);
    const context = { round: view.round, remaining: unused.length, revealed,
      score: { robot: view.score.player, player: view.score.robot } };
    if (view.hidden) match.submit(playerPolicy.respond(unused, { ...context, ...view.hidden }).id);
    else {
      const selection = playerPolicy.initiate(unused, context);
      match.submit(selection.id, selection.action);
    }
    const { robot: card, robotAction } = match.view().result;
    revealed.push({ id: card.card.id, overall: card.card.overall, action: robotAction,
      primary: card.values[robotAction].primary.effective });
    match.advance();
    view = match.view();
  }
  return view.winner;
}

async function main() {
  const matches = Number(process.argv[2] ?? 100);
  if (!Number.isSafeInteger(matches) || matches < 40) throw Error('Use at least 40 matches per cohort.');
  const allocations = await readAllocations(require('node:path').resolve(__dirname, '..'));
  const catalogue = cards.flatMap(card => {
    const pairs = allocations.get(card.id);
    return pairs ? [{ ...card, benBal: { ...pairs, naturalPosition: naturalPosition(card.stats, pairs) } }] : [];
  }).filter(playable);
  const results = [];
  for (const [index, league] of leagues.entries()) {
    const pool = catalogue.filter(card => !eligibility(card, league));
    const total = team => team.reduce((sum, entry) => sum + entry.total, 0);
    const minimum = total(generateTeam(pool, 0, rng(1)));
    const maximum = total(generateTeam(pool, Number.MAX_SAFE_INTEGER, rng(1)));
    for (const [cohort, quantile] of Object.entries({ lower: 0.25, middle: 0.5, upper: 0.75 })) {
      const random = rng(Math.round(20261129 + index * 1000 + quantile * 100));
      const player = generateTeam(pool, minimum + (maximum - minimum) * quantile, random);
      const basePower = total(player);
      let state;
      let atMin = 0, atMax = 0, robotTotal = 0;
      const settled = { player: 0, draw: 0, robot: 0 };
      const fixed = new Map([minPower, 50, maxPower].map(power => [power, 0]));
      for (let i = 0; i < matches; i++) {
        const power = powerFor(state);
        const teamSeed = Math.floor(random() * 2 ** 32);
        const playSeed = Math.floor(random() * 2 ** 32);
        const robot = robotTeam(player, pool, league, power, rng(teamSeed));
        const winner = play(player, robot, rng(playSeed));
        state = recordResult(state, winner);
        if (i >= 20) {
          settled[winner]++;
          for (const [setting, score] of fixed) {
            const comparison = power === setting ? winner :
              play(player, robotTeam(player, pool, league, setting, rng(teamSeed)), rng(playSeed));
            fixed.set(setting, score + (comparison === 'player' ? 1 : comparison === 'draw' ? 0.5 : 0));
          }
          robotTotal += total(robot);
          atMin += Number(power === minPower);
          atMax += Number(power === maxPower);
        }
      }
      const measured = matches - 20;
      const pct = value => (100 * value / measured).toFixed(1);
      results.push({ league, cohort, basePower, wins: pct(settled.player), draws: pct(settled.draw),
        score: pct(settled.player + settled.draw / 2),
        fixed45: pct(fixed.get(minPower)), fixed50: pct(fixed.get(50)), fixed70: pct(fixed.get(maxPower)),
        atMin: pct(atMin), atMax: pct(atMax),
        robotRatio: (100 * robotTotal / measured / basePower).toFixed(1), finalPower: state.power });
      console.log(results.at(-1));
    }
  }
  console.table(results);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
