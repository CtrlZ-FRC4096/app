# Match simulator

Drive robot ideas in a full match, in the browser: alone with bots, or with
teammates online. Use it at the start of a season to compare kinds of robots
before building one.

- **Play**: pick a robot, press **Play now**.
- **Robots**: change a robot's numbers, test it with bots, save it for the
  team, or add one made by Claude.

## Robots from Claude

Every robot is a small piece of text (JSON), so any Claude can make one:

- **In a chat:** Robots > **Copy the instructions**, paste them into Claude
  with your idea, and paste its answer back.
- **An agent that can open web pages:** send it
  https://ctrlz-frc4096.github.io/app/match-sim-robots.md
- **Claude Code in this repo:** ask for a robot. It can test designs with
  `node scripts/try-robot.ts my-robot.json`, which prints a link that adds the
  robot in one click.

The instructions are written in `engine/guide.ts`. If you change them, run
`npm test -- -u` to update the web page.

## How it's put together

| Where | What |
|:--|:--|
| `engine/` | The simulator: no React, no drawing. The page and the match server both run it |
| `engine/design.ts` | What a robot is, its limits, and the starter robots |
| `engine/dye-rotor.ts` | The one starter with its own body, from the team's 3D Build |
| `engine/match.ts` | Robots, game pieces and collisions, for any game |
| `engine/drivetrain.ts` | How the wheels, motors and battery move a robot |
| `engine/contact.ts` | What happens when a robot hits something |
| `engine/pack.ts` | What a game has to provide |
| `engine/rebuilt.ts` | The 2026 game: field, scoring, hubs |
| `engine/rebuilt-bot.ts` | The 2026 bot drivers: what to do next, and how to get there |
| `engine/room.ts`, `engine/protocol.ts` | Lobby, seats, and the messages between players and the match |
| `view/` | The 3D picture, controls, and smoothing for online play |
| `data.ts` | The team's saved robots |
| [`sim-server/`](../../../sim-server/) | The match server for playing together |

## How real the physics is

A robot isn't told how fast to go. Its driver asks for a speed, and its parts
do what they can:

- **Wheels** have to turn to face a new way first, and slip if they push harder
  than the carpet can hold.
- **Motors** push less as they speed up, so the last bit of speed comes slowly.
- **The battery** sags when a lot is running, which takes away some of that
  push. The voltage is next to your fuel count.
- **Weight** counts, fuel included: a full robot is slower to speed up and
  harder to push.
- **Hits** land where the robots touch, so one off to the side spins you.
- **Fuel** pushes back when you plow through a pile of it.
- **The bump** slows you on the way up, and can throw you off the top.
- **Shooter wheels** lose a little speed with each shot, and have to get it back.

Real numbers from your robot make this better. To see how close it is, time
the real one from a stop to full speed, and compare.

## Adding a new game

1. Copy `engine/rebuilt.ts` and `engine/rebuilt-bot.ts` to files named after the new game, and go through
   the manual section by section: field sizes, timing, pieces, scoring, robot
   limits. Claude can draft it from the manual. **A person has to check every
   number against the manual**, and against each team update.
2. If robots need new abilities, like placing something on a pole, add fields
   to `Design` in `engine/design.ts` with limits, and handle them in
   `engine/match.ts`. Update the limits and starter robots for the new rules.
3. Put the new game first in `engine/games.ts`.
4. Draw its field in `view/field.ts`. Until then it shows plain boxes.
5. Update `engine/guide.ts` and the tests.

## What it leaves out (2026)

Fouls and ranking points. The points for climbing in auto. The
order robots climb in. Batteries running down, breakdowns, jams and tipping. You drive your
own robot in auto, with no limits on where it goes. A robot
outside its own zone throws fuel home instead of at the hub. The human player
lets their 24 fuel go 12 seconds into teleop.

Bots drive tidily and never get tired, so scores come out higher than in real
matches. Compare robots with each other, not with real scores.

## Credits

Points and timing are from the 2026 manual. The physics numbers:

| Number | From |
|:--|:--|
| Bumper friction and bounce, wheel grip (1.2) | [maple-sim](https://github.com/Shenzhen-Robotics-Alliance/maple-sim) (MIT license, Team 5516 "Iron Maple") |
| Drive motors: Kraken X60 | [WCP's motor data](https://docs.wcproducts.com/welcome/electronics/kraken-x60/kraken-x60-motor/overview-and-features/motor-performance) |
| Battery and wiring (0.02 ohms), brownout (6.75 V) | [WPILib on batteries](https://docs.wpilib.org/en/stable/docs/hardware/hardware-basics/robot-battery.html) and [brownouts](https://docs.wpilib.org/en/stable/docs/software/roborio-info/roborio-brownouts.html) |
| Wall friction, wheel turning speed, current limit, amps for the intake and shooter, speed lost with each shot | Our estimates. Replace them if you measure better ones |

The idea of simulating the parts comes from [MoSim](https://mosimulator.com/).
None of its code or models are used here, and please don't add any: its license
only allows making robots for MoSim itself.
