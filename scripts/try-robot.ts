/**
 * For Claude Code, or anyone with a terminal: check a design file and see
 * how it does.
 *
 *   node scripts/try-robot.ts my-robot.json
 *
 * It says what's wrong with the design, or plays 6 matches with it and
 * prints the averages and a link that adds the robot to the app.
 */
import { readFileSync } from 'node:fs'
import { designToLink, readDesignText } from '../src/modules/match-sim/engine/design.ts'
import { currentGame } from '../src/modules/match-sim/engine/games.ts'
import { average, trialMatch } from '../src/modules/match-sim/engine/trial.ts'

const file = process.argv[2]
if (!file) {
  console.error('Say which file: node scripts/try-robot.ts my-robot.json')
  process.exit(1)
}
const read = readDesignText(readFileSync(file, 'utf8'))
if (!read.ok) {
  console.error(read.error)
  process.exit(1)
}
const matches = [0, 1, 2, 3, 4, 5].map((k) => trialMatch(currentGame, read.value, k))
const { fuel, climb, margin } = average(matches)
console.log(`${read.value.name}: ${fuel} fuel and ${climb} climb points a match, winning by ${margin} on average (6 bot matches).`)
console.log(`Each match's fuel: ${matches.map((m) => m.fuel).join(', ')}`)
console.log(`Add it to the app: https://ctrlz-frc4096.github.io/app/#/match-sim/add/${designToLink(read.value)}`)
