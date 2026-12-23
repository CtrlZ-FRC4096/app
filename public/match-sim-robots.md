# Make a robot for the Ctrl-Z match simulator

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
| archetype | Turret shooter, Wide dumper, Fixed shooter, Shuttle, Climber, Double turret, Long-range turret, Turret feeder, Low dumper, Expanding hopper, Fast cycler, Defender, Home scorer, All-rounder, Simple shooter, Dye rotor | The kind of robot |
| role | Score, Feed, Stay home, Defend | Optional: what a bot does with it. Feed throws fuel home from the middle |
| length, width | 15 to 40 in | Frame without bumpers. 2 x (length + width) is at most 110 |
| height | 8 to 30 in | Under 22.25 fits the trench. Lower also holds less fuel |
| weight | 40 to 115 lb | Without bumpers and battery. Heavier grips better and wins pushing |
| color | "#rrggbb" | Rollers and accents |
| speed | 1 to 5.5 m/s | |
| accel | 2 to 12 m/s² | With an empty hopper: a full one is slower. 8 to 10 is typical. Above about 11 the wheels only slip, and the battery sags more |
| turnSpeed | 120 to 720 degrees/s | Optional, 315 |
| bump | true or false | Can drive over the bump |
| intake.sides | front, both | |
| intake.width | 5 to 36 in | No wider than the frame |
| intake.reach | 0 to 12 in | Past the bumper when it's out |
| intake.perSecond | 1 to 30 | Fuel a second |
| intake.deploy | 0.1 to 2 s | Optional, 0.25: time to go out or in |
| intake.hopper | true or false | Optional, false: the front of the hopper slides out with the intake, so it holds more. The intake stays out while it's that full |
| capacity | 1 to 200 | About length x width x (height + expands - 6) / 300 fits in the frame. With intake.hopper, add about width x reach x (height - 7.5) / 225. Not enforced, but be realistic |
| expands | 0 to 14 in | Optional, 0: how far the hopper rises once it's fuller than fits with it down. Height plus this is at most 30, and the robot is that much taller until it empties |
| preload | 0 to 8 | Optional, 8: fuel it starts with |
| shooter.kind | turret, fixed | A fixed shooter turns the whole robot to aim |
| shooter.faces | front, back | Which way a fixed shooter throws, or the middle of a turret's range |
| shooter.perSecond | 1 to 30 | Fuel a second |
| shooter.minRange, maxRange | 0.5 to 5, 2 to 12 m | From the middle of the hub |
| shooter.spread | 0.3 to 6 degrees | About 1 is good, 3 is loose |
| shooter.spinUp | 0 to 3 s | Optional, 0: 0.3 to 0.5 is realistic. Each shot slows the wheel, so above about 0.8 it can't keep up with fast feeding |
| shooter.moving | true or false | Optional, true: can shoot while driving |
| shooter.turrets | 1 or 2 | Optional, 1 |
| shooter.turretSpeed | 60 to 1000 degrees/s | Optional, 400 |
| shooter.turretRange | 60 to 360 degrees | Optional, 360: the whole range it turns through |
| climb.level | 0, 1, 2 or 3 | Worth 0, 10, 20 or 30 points |
| climb.seconds | 1 to 30 | |
| notes | up to 300 letters | What stands out, for the robot list |
| parts | up to 200 shapes | Optional: how it looks. Leave it empty for an automatic body |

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

```json
{
  "name": "Lookout",
  "archetype": "Turret shooter",
  "role": "Score",
  "length": 27,
  "width": 27,
  "height": 22,
  "weight": 113,
  "color": "#3fae5a",
  "speed": 4.6,
  "accel": 9,
  "turnSpeed": 360,
  "bump": true,
  "intake": {
    "sides": "front",
    "width": 24,
    "reach": 9,
    "perSecond": 12,
    "deploy": 0.3,
    "hopper": false
  },
  "capacity": 28,
  "expands": 0,
  "preload": 8,
  "shooter": {
    "kind": "turret",
    "faces": "front",
    "perSecond": 9,
    "minRange": 1.4,
    "maxRange": 5.5,
    "spread": 1,
    "spinUp": 0.3,
    "moving": true,
    "turrets": 1,
    "turretSpeed": 400,
    "turretRange": 360
  },
  "climb": {
    "level": 1,
    "seconds": 4
  },
  "notes": "Shoots while it drives, because the turret aims by itself."
}
```

## If you can run code

With the repo (https://github.com/CtrlZ-FRC4096/app, Node.js 22.18 or newer),
save the design to a file and run:

    node scripts/try-robot.ts my-robot.json

It says what's wrong, or plays 6 bot matches, prints how the robot did, and
gives a link that adds it to the app in one click. Try a few versions and keep
the best one that a real team could still build.
