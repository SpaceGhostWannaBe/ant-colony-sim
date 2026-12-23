# Answer guide

What students should notice in each lesson, with typical numbers. **Numbers vary from run to run**, the same way real colonies differ, so accept answers that are close and backed by what the student saw.

The typical numbers below come from running the simulation without graphics (`scripts/longrun.ts`, Florida harvester ant) on the build of 2026-12-08. They will shift a little as the app is updated; regenerate them before each release (see the end of this page).

## Lesson 1: Meet the colony (big harvester colony)

| Question | Expected answer |
| --- | --- |
| How deep is the nest? | About **1.7 m** (170 cm). |
| How many workers? | About **1,350 to 1,500**. |
| How many rooms? | About **25 to 27** (the panel's Rooms count). |
| Where are the seeds? | In **seed pantries**, about **40 to 100 cm** down. This matches real harvester nests. |
| Where is the queen? | In the **Queen's room**, deep in the nest (about 1.1 m down), between nurseries. |
| Where are the babies? | Eggs, larvae and pupae are in the **nurseries**, deep in the bottom part of the nest. |
| Do young and old ants do different jobs? | **Yes.** Young ants stay deep and care for the brood (nurses). Middle-aged ants store and carry food and dig. The oldest ants rest near the top and go outside as foragers. |
| Which job do most ants have? | **Resting.** Most ants are resting at any moment, as in real colonies; they are a reserve ready for extra work (Notebook → Ant facts → Lazy ants?). |
| What are the big-headed ants for? | **Majors** have big heads and strong jaws for cracking hard seeds. |

## Lesson 2: A queen starts a colony (new harvester colony)

| Question | Expected answer |
| --- | --- |
| What does the queen do first? | Lands, takes off her wings, digs a short tunnel and seals herself into her first room (about **10 cm** deep). |
| Life cycle order | **Egg → larva → pupa → adult.** Complete metamorphosis, like butterflies. |
| When do the first workers appear? | Around **day 40 to 45** of the colony. At 40x that is about 1.5 minutes on a fast computer. |
| How many first workers? | About **10 to 15**, and they are small ("nanitic" workers), because the queen raised them on her own body fat. |
| Workers at about 4 months (day 120) | About **50 to 60**; nest about **50 cm** deep; about **9 to 10 rooms**. |
| What happens in winter? | Growth **stops**. The number of workers stays flat (about **65 to 70** through the first winter), egg-laying almost stops, and nobody forages. Digging pauses. |
| What happens in spring? | Foraging and egg-laying start again and the colony grows faster: about **100** workers by early May and about **200** by the colony's first birthday (about **300** a month later). |

Remind students that the simulated colony grows **faster than a real one** so the class can watch it.

## Lesson 3: Change one thing

| Question | Expected answer |
| --- | --- |
| Does a scout go straight to the food? | **No.** Scouts search around. Once one finds it, she lays a **scent trail** home, and her sisters follow the trail straight to it. |
| Near food vs far food | Near food is usually found sooner, but every run differs. Good answers mention **repeating** the trial. |
| Rain | Foragers **go home** and stay in; the soil turns darker as rain soaks in. When the rain stops, foraging starts again. |
| Cold | Most ants slow down and go deeper. **Winter ants are the exception:** they keep foraging in the cold. |
| Night or winter | Harvester ants do not forage at night or in winter, so dropped food waits until morning or spring. This is a common "it didn't work" moment; it is real behavior, not a bug. |

## Lesson 4: Wild nest or ant farm?

| Comparison | What students should find |
| --- | --- |
| Wild vs ant farm | The farm nest is **limited by the glass**: it cannot go deeper than the sand (64 cm) and the colony **levels off** at a size the farm can hold. The keeper feeds the ants. The farm room stays warm, so there is **no winter rest**. The wild nest is deeper (about 1.7 m) and keeps growing. |
| Harvester vs fire ant | Fire ant colonies are **far bigger** (tens of thousands to hundreds of thousands of workers), have a **dome mound** used as a sun-warmed nursery, and workers come in **many sizes**. They eat insects and sugar, not stored seeds. |
| Harvester vs leafcutter | Leafcutters build **huge oval rooms** for **fungus gardens**, can be **several meters** deep, and have workers of very different sizes with different jobs. They feed leaves to the fungus; the babies eat the fungus. |

## Regenerating these numbers

From the repository, with Node installed:

```sh
npm ci
npx rolldown scripts/longrun.ts --platform node -o dist/longrun.mjs
node dist/longrun.mjs big 60 10 harvester         # big colony
node dist/longrun.mjs new 420 15 harvester        # new colony, first year
node dist/longrun.mjs new 200 20 harvester farm   # new colony in the ant farm
```

Depth is printed in millimeters (`depth 552` = 55 cm). `rooms` also counts the side lobes of rooms, so it is higher than the Rooms count in the panel.
