# LaneLab

[日本語](README.md) · English · [Model and assumptions](docs/model.md)

When the car ahead brakes, should the driver slow down or change lanes? LaneLab is a three-lane driving simulator built with TypeScript and Canvas. It compares an **expected-reward policy** with a **rule-based policy**. For the same scenario and random seed, surrounding vehicles follow identical trajectories under both policies.

![Ego car moving left in the highway scenario with seed 42](docs/highway.webp)

## Try an experiment

Download the [standalone HTML file](autonomous-driving-simulator.html) and open it in a browser. No server or Node.js installation is required. The interface supports Japanese, Korean and English.

1. Set the top-right language menu to English, select **Sudden braking**, set the seed to `42` and start a run with the expected-reward policy.
2. Pause and use the timeline or step controls to inspect the decision at 1.0 second. Check the scores and whether a lane change is feasible.
3. Compare the rule-based run under the same conditions. Use the decision history to interpret the driving metrics. Export the comparison as CSV for further analysis.

**In this example the policies first diverge at 1.0 second.** Both ego vehicles are traveling at 81 km/h with about 33.5 m of clearance ahead. The expected-reward policy keeps slowing down (75.3 points) and the rule-based policy selects keep going (60.5 points). This happens before the lead vehicle actually brakes.

| Scenario | What to look for |
| --- | --- |
| Highway cruise (`highway`) | A lane change when approaching a slower vehicle |
| Sudden braking (`braking`) | Response to sudden braking ahead |
| Dense traffic (`dense`) | Decisions when gaps in neighboring lanes are too small |
| Stop and go (`blocked`) | Coming to a full stop behind a queue and moving off again |

## How a decision works

A run lasts up to 60 seconds. The engine updates position and speed every 0.05 seconds. Every 0.5 seconds it evaluates five actions — keep going, change lanes to the left or right, slow down, or brake hard. Both policies use the same feasibility checks.

The expected-reward policy projects each action over three seconds. It scores progress, clearance and comfort under two assumptions about traffic ahead. Vehicles either maintain speed or brake with a modeled probability $p$. The policy computes

$$
Q(s,a) = (1-p) R_{\mathrm{cruise}}(s,a) + p R_{\mathrm{brake}}(s,a)
$$

and selects the feasible action with the highest $Q$. The rule-based policy uses conditions such as the gap to the vehicle ahead. Both policies display scores on the same scale, so you can investigate moments when the rules select a lower-scoring action.

The earlier simulator sampled an action and computed a display score afterward. In this version the expected-reward policy uses the equation above to choose its action. Vehicle overlap ends the run and records a collision.

## Development and verification

Run these commands at the repository root with Node.js 24 or later and npm.

```sh
npm ci
npm run check
```

The check runs the type checker, tests and build in sequence. The static entry point is `dist/index.html`. Tests cover reproducibility, equal traffic conditions, expected-reward calculations, stopping and restarting, and termination after a collision.

| Command | Effect |
| --- | --- |
| `npm test` | Run tests only |
| `npm run build` | Build the browser app |
| `npm run bench` | Compare both policies on 100 seeds per scenario, 800 runs in total |
| `npm run bench -- 20 42` | Use seeds 42 through 61 for each scenario, 160 runs in total |

CI runs on pushes and pull requests. To publish with GitHub Pages, set the source to **GitHub Actions** under **Settings → Pages**, then manually run the Pages workflow from the **Actions** tab.

## Scope

Surrounding vehicles do not respond to the ego vehicle. Braking probabilities and reward weights are teaching assumptions. Scores do not measure the probability of safe driving. Results are specific to these simulated scenarios and cannot validate real-world vehicle control or safety.

Generative AI assisted with design, implementation, tests and documentation. The [model specification](docs/model.md) and [engine tests](tests/engine.test.mjs) describe the assumptions and checks.
