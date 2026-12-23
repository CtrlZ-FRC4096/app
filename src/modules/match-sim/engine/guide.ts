/**
 * What another Claude (or anyone) needs to know to make a robot for the
 * simulator. The Robots page copies it, and it's also a page of its own,
 * public/match-sim-robots.md, so an agent can be sent just the link.
 *
 * After changing this, run `npm test -- -u` to update that page.
 */
import { ARCHETYPES, LIMITS, ROLES, MAX_PARTS, MAX_PERIMETER, STARTERS, TRENCH_HEIGHT } from './design.ts'

export const GUIDE_ADDRESS = 'https://ctrlz-frc4096.github.io/app/match-sim-robots.md'

const range = (key: keyof typeof LIMITS) => `${LIMITS[key][0]} to ${LIMITS[key][1]}`

export function guide(): string {
  const { parts: _parts, ...example } = STARTERS[0]
  return `# Make a robot for the Ctrl-Z match simulator

Answer with one JSON object in a code block: a robot design. The person pastes
it into the simulator (Match simulator > Robots > Add a robot) and drives it.

The game is REBUILT (FRC 2026): pick up 5.91 in foam fuel, shoot it into your
hub while the hub is on, and climb the tower at the end. The simulator plays
the numbers below, so they decide how the robot performs. Pick numbers a real
team could reach, and explain the trade-offs briefly.

## Fields

| Field | Allowed | What it is |
|:--|:--|:--|
| name | up to 40 letters | |
| archetype | ${ARCHETYPES.join(', ')} | The kind of robot |
| role | ${ROLES.join(', ')} | Optional: what a bot does with it. Feed throws fuel home from the middle |
| length, width | ${range('length')} in | Frame without bumpers. 2 x (length + width) is at most ${MAX_PERIMETER} |
| height | ${range('height')} in | Under ${TRENCH_HEIGHT} fits the trench. Lower also holds less fuel |
| weight | ${range('weight')} lb | Without bumpers and battery. Heavier grips better and wins pushing |
| color | "#rrggbb" | Rollers and accents |
| speed | ${range('speed')} m/s | |
| accel | ${range('accel')} m/s² | With an empty hopper: a full one is slower. 8 to 10 is typical. Above about 11 the wheels only slip, and the battery sags more |
| turnSpeed | ${range('turnSpeed')} degrees/s | Optional, 315 |
| bump | true or false | Can drive over the bump |
| intake.sides | front, both | |
| intake.width | ${range('intake.width')} in | No wider than the frame |
| intake.reach | ${range('intake.reach')} in | Past the bumper when it's out |
| intake.perSecond | ${range('intake.perSecond')} | Fuel a second |
| intake.deploy | ${range('intake.deploy')} s | Optional, 0.25: time to go out or in |
| intake.hopper | true or false | Optional, false: the front of the hopper slides out with the intake, so it holds more. The intake stays out while it's that full |
| capacity | ${range('capacity')} | About length x width x (height + expands - 6) / 300 fits in the frame. With intake.hopper, add about width x reach x (height - 7.5) / 225. Not enforced, but be realistic |
| expands | ${range('expands')} in | Optional, 0: how far the hopper rises once it's fuller than fits with it down. Height plus this is at most ${LIMITS.height[1]}, and the robot is that much taller until it empties |
| preload | ${range('preload')} | Optional, 8: fuel it starts with |
| shooter.kind | turret, fixed | A fixed shooter turns the whole robot to aim |
| shooter.faces | front, back | Which way a fixed shooter throws, or the middle of a turret's range |
| shooter.perSecond | ${range('shooter.perSecond')} | Fuel a second |
| shooter.minRange, maxRange | ${range('shooter.minRange')}, ${range('shooter.maxRange')} m | From the middle of the hub |
| shooter.spread | ${range('shooter.spread')} degrees | About 1 is good, 3 is loose |
| shooter.spinUp | ${range('shooter.spinUp')} s | Optional, 0: 0.3 to 0.5 is realistic. Each shot slows the wheel, so above about 0.8 it can't keep up with fast feeding |
| shooter.moving | true or false | Optional, true: can shoot while driving |
| shooter.turrets | 1 or 2 | Optional, 1 |
| shooter.turretSpeed | ${range('shooter.turretSpeed')} degrees/s | Optional, 400 |
| shooter.turretRange | ${range('shooter.turretRange')} degrees | Optional, 360: the whole range it turns through |
| climb.level | 0, 1, 2 or 3 | Worth 0, 10, 20 or 30 points |
| climb.seconds | ${range('climb.seconds')} | |
| notes | up to 300 letters | What stands out, for the robot list |
| parts | up to ${MAX_PARTS} shapes | Optional: how it looks. Leave it empty for an automatic body |

## How it looks

"parts" replaces the automatic body. The simulator always draws the bumpers,
swerve wheels and the fuel inside. Use it to show your real layout: frame
rails, side plates, hopper walls, rollers, shooter, climber. Each shape:

    {"shape": "box", "at": [x, y, z], "size": [length, width, height], "axis": "z", "tilt": 0, "color": "#b9bec4", "moves": "frame"}

- Inches. x is forward, y is left, z is up from the floor. "at" is the shape's middle.
- A cylinder's size is [diameter, diameter, length], and "axis" (x, y or z) is the way it points. Rollers point along y.
- "tilt" leans a shape in degrees, nose down.
- "moves" is what it moves with: frame (nothing), intake (slides out by intake.reach), turret (turns to aim, about the middle of the robot), climber (goes up when climbing) or rotor (spins about the middle of the robot while it picks up or shoots). Draw everything where it is folded.
- Keep it inside the frame and under the height. Use #cfe6ee for clear plastic, #b9bec4 for aluminum and #3a3d42 for motors.

## Example

\`\`\`json
${JSON.stringify(example, null, 2)}
\`\`\`

## If you can run code

With the repo (https://github.com/CtrlZ-FRC4096/app, Node.js 22.18 or newer),
save the design to a file and run:

    node scripts/try-robot.ts my-robot.json

It says what's wrong, or plays 6 bot matches, prints how the robot did, and
gives a link that adds it to the app in one click. Try a few versions and keep
the best one that a real team could still build.
`
}
