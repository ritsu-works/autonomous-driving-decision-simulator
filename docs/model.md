# LaneLab model

[日本語](../README.md) · [English](../README.en.md) · [Engine](../src/engine.ts) · [Paired experiments](../src/experiments.ts)

LaneLab asks how a choice changes when the driver assigns a cost to a possible braking event. The **expected-reward policy** evaluates a short forecast. The **rule policy** uses clearance thresholds. Both see the same traffic, obey the same lane-change checks and use the same vehicle dynamics.

## A decision you can reproduce

Start `highway` with seed `42`. At 0 s the ego car is traveling at 90 km/h and the clearance ahead is 49.8 m. The model assigns probability 0.12 to the braking forecast. The table shows scores rounded after computation.

| Action | Traffic holds speed | Traffic ahead brakes | Weighted score |
| --- | ---: | ---: | ---: |
| Keep going | 49.02 | −100.00 | 31.14 |
| Move left | 93.20 | 51.06 | **88.14** |
| Move right | — | — | Insufficient clearance |
| Slow down | 81.55 | 17.11 | 73.82 |
| Brake to a stop | 49.65 | 49.65 | 49.65 |

The expected-reward policy starts a left lane change. The rule policy continues straight because the forward gap exceeds its intervention threshold. A higher score means the model prefers a choice under its assumptions. The score has no probability units.

## Clock, geometry and commands

- A run advances in 0.05 s ticks until contact or 60 s. Decisions occur at 0, 0.5, …, 59.5 s. Playback speed only changes the number of ticks drawn per second.
- One car occupies a 4.6 m by 1.85 m axis-aligned rectangle. Its longitudinal center is `x` in metres. Lane centers 0, 1 and 2 run left to right, 3.6 m apart. During a lane change, the lateral coordinate is fractional.
- A vehicle ahead can be the leader if its lateral footprint overlaps the ego footprint. The smallest forward center separation minus 4.6 m gives bumper clearance. An empty road has infinite clearance.
- Vehicle speed is measured in m/s. The ego starts at 25 m/s, or 18 m/s in dense traffic. Its speed stays between 0 and 100/3.6 m/s. For a constant acceleration, displacement is integrated up to the speed bound. The remaining time is spent at the bound.

| Command | Acceleration in m/s² | Lateral effect |
| --- | ---: | --- |
| Keep going | +1.8 | Continue current course |
| Left or right | +1.8 | Begin an adjacent lane change |
| Slow down | −2.5 | Continue current course |
| Brake to a stop | −7.5 | Continue current course |

The next decision can change acceleration after 0.5 s. A brake command can therefore end before the car stops. A lane change lasts 2 s. For elapsed fraction $u$ clipped to $[0,1]$, its completed fraction is $3u^2-2u^3$. During a shift, an updated longitudinal command leaves the lateral target intact.

At each tick end, center separations of at most 4.6 m longitudinally **and** 1.85 m laterally end the episode. No vehicle is repositioned to erase an impact. This discrete contact check can miss very brief contact between ticks.

## Traffic and uncertainty

Traffic is generated once from the scenario and a 32-bit unsigned seed. The generator uses $n'=(1664525n+1013904223)\bmod 2^{32}$ and returns $n'/2^{32}$. It discards 16 initial draws. The full generation order and jitter ranges are in `trafficPlan`.

| Scenario | Nominal speeds in left, center, right lanes (m/s) | Base braking probability | Main event |
| --- | --- | ---: | --- |
| Highway | 24, 17, 20 | 0.12 | Approach a slower leader |
| Braking | 24, 25, 24 | 0.32 | Center-lane vehicles begin braking at 1.4–2.6 s |
| Dense | 18, 15, 17 | 0.22 | Nominal spacing of 42 m |
| Blocked | 23, 18, 21 | 0.15 | Stopped traffic starts moving at 12–14 s |

Each lane has its own cruise speed, varied by up to 1.5 m/s, and a sequence of slowdowns. Its vehicles move together as a convoy. They approach a scheduled speed with acceleration bounded between −6 and +2 m/s². The engine integrates their displacements using the mean of initial and final speed in each tick.

A **forecast** uses two simplified possibilities. In one, all traffic maintains its current speed. In the other, cars initially ahead brake together at −6 m/s² down to zero while following traffic maintains its speed. The probability $p$ of the second case is 0.8 if the observed leader is decelerating, otherwise the scenario's base value. These are illustrative beliefs. The actual traffic follows the seeded schedule independently of the forecast. Neither policy reads future events.

## Shared lane-change checks

Both policies discard a proposed shift that would leave the road, interrupt an existing shift or violate a clearance check. A rejected proposal has a reason code (`edge`, `busy` or `gap`). Its internal −100 placeholders are excluded from selection.

Let $v$ be ego speed, $w$ another vehicle's speed, $g$ the current leader gap and $c=\max(0,v-w)$ the closing speed on that leader. All distances and times use SI units.

1. In the current lane, require $g-1.2c\ge\max(5,0.5v)$ if a leader exists.
2. Check the destination lane now and at 2 s, assuming constant surrounding speeds and the ego's shift acceleration. Cars ahead must stay ahead at both checks with at least $\max(10,0.95v)$ metres of clearance. Cars behind must stay behind at both checks with at least $\max(13,1.15w)$ metres of clearance.

These checks do not guarantee future clearance under changing speeds.

## Expected-reward policy

Project each feasible command as if held for $H=3$ s. Sample every 0.5 s. Inspect cars initially within 170 m of the ego, counting only those whose lateral footprint overlaps at the sample. Measure bumper clearance in the original longitudinal order. If any sampled clearance is zero or negative, that forecast receives −100. This conservative test also penalizes reversing order before a sampled overlap.

For positive gaps, let $v_t$ and $w_t$ denote forecast speeds. Compute a desired buffer for each sampled neighbor.

- Ahead, $B=4+1.2v_t+0.5\max(0,v_t-w_t)$.
- Behind, $B=4+0.75w_t$.

Let $m$ be the smallest sampled gap divided by its corresponding buffer, capped at 1. With no sampled neighbors, $m=1$. Let $d$ be the ego's projected displacement in metres and $V=100/3.6$ m/s. The comfort cost $C$ is 5 for initiating a shift, 2 for slowing, 15 for braking to a stop above 1 m/s and zero otherwise.

$$
R = \operatorname{clip}_{[-100,100]}\left(70\frac{d}{VH}+30-100(1-m)-C\right)
$$

$$
Q(s,a)=(1-p)R_{\mathrm{cruise}}(s,a)+pR_{\mathrm{brake}}(s,a)
$$

Choose the feasible action with the largest unrounded score. Ties prefer keep, left, right, slow, then stop. If every feasible action scores −100, brake to a stop. Recompute at the next decision using newly observed positions and speeds. This is a finite-horizon heuristic with hand-set weights.

## Rule policy

The rule policy displays the same candidate scores for comparison and chooses by the following ordered checks.

1. With no forward vehicle, keep going.
2. Brake to a stop if $g < 4+0.5c+\max(0,v^2-w^2)/15$, or if the leader is slower than 1 m/s and the gap is below 6 m.
3. Keep going if $g\ge\max(5+1.2v,3.2c)$.
4. Try feasible shifts, left first. Take the first lane without a leader or with a leader more than 10 m farther ahead than the current leader.
5. Otherwise, slow down.

## Reading the results

A decision log entry contains the decision time, chosen command, speed in m/s, bumper gap in metres and selected score. Each **completed** lane change increments the change counter. A hard brake counts once when measured acceleration crosses below −4 m/s². An uninterrupted interval below that threshold is a single event.

Each trial reports mean speed as $3.6\times\text{distance}/\text{elapsed time}$ in km/h. Each seed has equal weight, including early terminations. Collision rate is the fraction of runs that end in contact. Compare elapsed time alongside speed and event counts because early termination changes exposure.

**Interpretation limit.** Other cars never react to the ego. For example, across seeds 42–141 in all four scenarios, 2 of 400 expected-reward runs and 19 of 400 rule runs end in contact. In all 21 cases the other car's center is behind the ego at contact. Fixed following traffic can run into a slowing ego vehicle. These results describe behavior under this particular model and cannot establish real-world safety.
