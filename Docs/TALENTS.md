# Somnio — Talents, Paths, and Peoples

The content of growth: each role's talent tree, the two paths of each role and their trees, every ability and what it costs, the peoples' leanings and traits, and each set's steps. Then the rules of Health, Spirit, Balance, and running that every number here rests on, and the screens that show all of it. The rules live in code (`packages/core/src/talents.ts`, `PATHS`, `ABILITIES`, `EFFECTS`, `COMBAT`, `PEOPLE_TRAITS`, `SET_BONUSES`), and the screens' rules in `packages/web/AGENTS.md`.

Every number here is the one the rules use, and a change to a rule's number changes it here too. Each name is given in English, then in German in brackets, and each talent with the id the rules key it by.

## How the points come

Levels 2 to 9 each give a point for the role's tree. From level 10 the path's tree and the role's tree take turns, the path first: even levels give a path point and odd levels a role point. So a dreamer has `min(level − 1, 8) + max(0, ⌊(level − 9) / 2⌋)` role points and, from level 10, `⌊(level − 8) / 2⌋` path points. Spring ends near level 7, with 6 role points. Level 24, about as far as the built lands pay toward, gives 15 role points and 8 path points, and every tree holds more ranks than that, so something is always left out.

Path points earned before a path is chosen wait for it. Each path has its full share of path points to itself, so trying the other never costs the first. Points are spent anywhere outside a fight. The trial gives the role's first talent at rank 1, free: Strike, Touch, or Ward. A reset at the role's master costs 50 coins a level, takes back the role tree and the tree of the path in use, and keeps the trial's free rank.

A tree is rows of talents. A row opens once the tree holds the points its row asks ("Opens after"), and a talent may also need another talent of its own tree at a rank ("Needs"). An either-or holds two talents of which a dreamer takes one; the other stays shut until a reset. A talent that deepens an ability does nothing until that ability is known: a path's talent may deepen a role ability ("works once Cleave is known"). An ability talent puts its ability on the bar; any other works by itself.

## Spirit, Balance, and running

- **Health** comes back 1 a second, in a fight and out of one. Out of a fight the Sopors' and the Lumina's traits raise it.
- **Spirit** pays for every ability of every role, a Fighter's too. It comes back slowly in a fight, 1 a second, and quickly outside one, 10 a second, the same rule for everyone. Talents and gear raise the flow in a fight: at level 7 a run of abilities dries up partway through a long fight, and at level 24 a well-equipped dreamer keeps a sequence going without a break.
- **Balance** is footing and nothing else. Each swing spends it, a swing that lands gives part of it back (half of what it spent), and a miss gives nothing. No ability spends it. A swing needs only some Balance: with less left than it costs, the swing is **short**, spends all that is left, never going below none, and makes the dreamer **stumble**: for 1 s nightmares land 15 in 100 more often. Nothing else befalls a dreamer at none, and with none a swing waits. A swing freed of Balance (Rally, True Aim, Riposte, Borrowed Time, and the off hand's at Alternating Hands' second rank) is never short, so it never stumbles. A nightmare's strike takes some Balance too. Its recovery does not depend on gait: one rate for each role, 14 a second for a Fighter, 13 for a Healer and for a dreamer with no role, and 7 for a Mystic, raised by Balance Recovery and by nothing worn. Fighters get it back fastest, so they stumble least. Gear makes the pool larger instead: its Poise and Steadiness lines each add Balance. Low levels feel the stumble, and at the top a hard nightmare's strikes still drain Balance, so switching slot 1 off to stand firm before a big blow stays expert play.
- **Critical strikes.** A dreamer's swing of either hand, each blow of Cleave or Moonstrike, a Dream-Bolt, each second of Creeping Dark, and every heal, each second of a Renewal or a Pool of Light included, is critical 5 times in 100: harm lands twice over and a heal gives half again. Precision on gear (1 to 2, 2 to 3, and 3 to 4 in 100 at tiers 1 to 3, on weapons, gloves, and jewelry), Keen Eye, and Welling Light raise it, together by no more than 25 in 100. No Escape and Heat of Battle add theirs past that. A miss is never critical. A nightmare's strike is critical 5 times in 100, a fifth of a time more for each level it stands above the dreamer, and 25 times more while the dreamer stumbles. A boss's marked ground, a Ward, every shield, and the mends a blow's harm makes (Moonlit Edge, Moonstrike's mend) never are, but Moonflare makes Moonstrike's mend critical with it. No set piece carries Precision.
- **Running** costs nothing and is the default. R and its button switch to walking, a jog, and back. A slower pace holds only where a rule asks for one: a braced dreamer jogs, and a dreamer dragging another walks.
- **Quick nightmares outrun a dreamer** (wolves, hares, crows, moths, bees, and the like), and heavy ones are slower. Every chase still ends at the leash.
- **A good sequence matters.** At level 24 with the best gear, a sequence played well almost never waits for Spirit or a cooldown, and does about a third more harm or healing than slot 1 with an ability now and then. At level 7 its gaps are plain. Each path's sequence at the top is below.

## The six paths

A dreamer of level 10 asks their role's master to take one of the role's two paths, and may change paths there for free, outside a fight. Each path keeps its own talents and its own bar. A path's id names its role and how it fights rather than its name, so a later rename changes no stored value. Taking a path gives its two signature pieces at once, with no point spent, and its tree deepens them.

| Path | Role | How it plays | Comes with it, free | Names weighed and left |
|---|---|---|---|---|
| **Shieldbearer** (Schildträger) `fighter-tank` | Fighter | Stand in front with a shield. Nightmares stay on you, and the dreamers behind you take less harm. | **Shield Wall** (Schildwall) `shield-wall`, ability: Everyone it covers takes 30% less harm for 6 s.<br>**Stand Fast** (Standhalten) `stand-fast`, passive: While you hold a shield, nightmares mind you twice as much, and you take 15% less harm. | Bulwark, Shieldguard |
| **Twinblade** (Zwillingsklinge) `fighter-blades` | Fighter | Fight with a weapon in each hand. Nothing falls faster, and nothing shields you. | **Flurry** (Schlaghagel) `flurry`, ability: Both hands swing a ninth faster for 6 s.<br>**Second Blade** (Zweite Klinge) `second-blade`, passive: A weapon in your off hand swings between the swings of the other, for about a third of its harm. Each swing costs Balance. | Duelist, Blademaster |
| **Moonmender** (Mondheiler) `healer-mender` | Healer | Keep everyone standing from further back. No one mends more, and no one swings less. | **Shared Light** (Geteiltes Licht) `shared-light`, ability: Mend your target and the two most hurt within 6 m of them, 50 Health each.<br>**Mercy** (Gnade) `mercy`, passive: Mend, Deep Mend, and Renewal give a fifth more to a dreamer below half Health. | Mender, Lightkeeper |
| **Moonblade** (Mondklinge) `healer-warden` | Healer | Strike with a weapon while the Moonstone glows in your other hand. Every hit mends someone. | **Moonstrike** (Mondhieb) `moonstrike`, ability: One blow for 2.3 times the harm, which mends the most hurt dreamer near you by all of it.<br>**Moonlit Edge** (Mondschneide) `moonlit-edge`, passive: Each swing that lands mends the most hurt dreamer within 12 m, you included, by 40% of its harm. | Paladin, Battle Healer |
| **Nightweaver** (Nachtweber) `mystic-shadow` | Mystic | Lay a slow dark on nightmares and let it work unseen. Others wonder why they falter. | **Creeping Dark** (Kriechendes Dunkel) `creeping-dark`, ability: It takes 312 harm over 12 s.<br>**Nightfall** (Nachteinbruch) `nightfall`, passive: Dream-Bolt harms a nightmare under your Creeping Dark 2.6 times as much. | Whisperer, Gloomweaver |
| **Shadecaller** (Schattenrufer) `mystic-summoner` | Mystic | Call a Shade out of your own dream. It walks with you, fights what you fight, and takes the blows. | **Call Shade** (Schatten rufen) `call-shade`, ability: A Shade with 120% of your Health fights at your side. Nightmares turn on it.<br>**Recall Shade** (Schatten zurückrufen) `recall-shade`, ability: It lets go of every nightmare and comes back to your side until you strike again. | Dreamcaller, Umbral |

Each path's sequence at level 24:

- **Shieldbearer:** Challenge pulls them all onto you, Brace as they strike so each blow pays back Spirit, Cleave whenever it is ready, and Shield Wall before the big blow.
- **Twinblade:** Lunge in to start a Flurry, Cleave while both hands fly, keep swinging at one nightmare until Finishing Blows take it, then Lunge to the next.
- **Moonmender:** Renewal on everyone hurt, Shared Light when two need it, Deep Mend on the one in danger, and Radiance when the whole group dips.
- **Moonblade:** Keep swinging so every hit mends someone, Moonstrike as soon as it is ready, and Renewal on whoever drops below half.
- **Nightweaver:** Creeping Dark on each nightmare, Weaken the one that hits hardest, then Dream-Bolt the one under your Dark, which starts the Dark over.
- **Shadecaller:** Call the Shade and Ward it, Dream-Bolt what it fights so it strikes at once, Bind what comes for you, and Recall it before it falls.

## Abilities

Slot 1 attacks, and slots 2 to 6 hold abilities. Every ability costs Spirit.

| Ability | From | Cost | Cooldown | Reach | Needs |
|---|---|---|---|---|---|
| Lunge | Fighter | 12 Spirit | 10 s (8 s, 6 s at ranks 2, 3) | The nightmare you target, up to 6 m away | — |
| Brace | Fighter | 15 Spirit | 15 s | Yourself | — |
| Rally | Fighter | 10 Spirit | 30 s | You and dreamers up to 12 m around you | — |
| Cleave | Fighter | 16 Spirit | 3 s | Nightmares in reach, in front of you | — |
| Challenge | Fighter | 10 Spirit | 20 s | Nightmares up to 5 m around you | — |
| Renewal | Healer | 15 Spirit | 3 s | The dreamer you target, up to 5 m away, or yourself | — |
| Radiance | Healer | 22 Spirit | 12 s | You and dreamers up to 5 m around you | — |
| Deep Mend | Healer | 18 Spirit | 6 s; a channel of 1.5 s (1.35 s, 1.2 s at ranks 2, 3) | The dreamer you target, up to 5 m away, or yourself | — |
| Calm | Healer | 10 Spirit | 20 s | Yourself | — |
| Ward | Mystic | 15 Spirit | 12 s | The dreamer you target, up to 6 m away, or yourself | — |
| Dream-Bolt | Mystic | 12 Spirit | 3 s | The nightmare you target, up to 8 m away | — |
| Weaken | Mystic | 12 Spirit | 12 s | The nightmare you target, up to 6 m away | — |
| Bind | Mystic | 14 Spirit | 15 s | The nightmare you target, up to 6 m away | — |
| Veil | Mystic | 25 Spirit | 45 s | You and dreamers up to 5 m around you | — |
| Shield Wall | Shieldbearer path | 20 Spirit | 45 s | You and dreamers up to 4 m around you | A shield |
| Flurry | Twinblade path | 10 Spirit | 30 s | Yourself | A weapon in each hand |
| Shared Light | Moonmender path | 24 Spirit | 10 s | The dreamer you target, up to 5 m away, or yourself | The Moonstone |
| Moonstrike | Moonblade path | 12 Spirit | 6 s | The nightmare you target, in reach | A weapon and the Moonstone |
| Creeping Dark | Nightweaver path | 14 Spirit | 6 s | The nightmare you target, up to 8 m away | A wand or a staff |
| Call Shade | Shadecaller path | 25 Spirit | 30 s once it falls | Yourself | A wand or a staff |
| Recall Shade | Shadecaller path | 5 Spirit | 8 s | Yourself | A wand or a staff |

## Fighter (Kämpfer)

Quick fights, then a rest. Swings spend Balance and abilities Spirit. A Fighter gets Balance back fastest, so a Fighter stumbles least, but nothing in the Fighter's tree heals one, so Health is what runs out. Master: Pugnax. 35 ranks; the trial gives Strike.

| Opens after | Talent | What each rank does | Needs | Either-or |
|---|---|---|---|---|
| — | **Strike** (Schlag) `strike` | (1) Your swings do 3 more damage a second. (2) 6 more. (3) 9 more. (4) 12 more. (5) 15 more. | — | — |
| — | **Guard** (Deckung) `guard` | (1) Nightmares miss you 8 times more in 100. (2) 16 times more. (3) 24 times more. | — | — |
| — | **Balance Recovery** (Gleichgewichtserholung) `balance-recovery` | (1) Balance comes back a quarter faster, so you stumble less. (2) Half again as fast. (3) Three quarters faster. | — | — |
| — | **Toughening** (Abhärtung) `toughening` | (1) 10 more Health. (2) 20 more. (3) 30 more. | — | — |
| 2 points | **Lunge** (Ansturm) `lunge`, ability | Leap to the nightmare you target. (1) Ready again after 10 s. (2) After 8 s. (3) After 6 s. | Strike at rank 2 | — |
| 2 points | **Brace** (Wappnen) `brace`, ability | Take half the harm, but you move slowly. (1) Holds for 4 s. (2) 5 s. (3) 6 s. | Guard | — |
| 2 points | **Rally** (Sammelruf) `rally`, ability | Shout to steady yourself and every dreamer who hears you. For 4 s after, their swings cost no Balance and never stumble. (1) Gives 20 Balance. (2) 30. (3) 40. | Balance Recovery | — |
| 2 points | **Cleave** (Rundhieb) `cleave`, ability | Strike every nightmare in front of you at once. (1) For 2.4 times a swing. (2) 2.7 times. (3) 3 times. | — | — |
| 4 points | **Challenge** (Herausfordern) `challenge`, ability | Turn every nightmare near you on yourself for 6 s. | Brace | — |
| 4 points | **Follow-Through** (Nachsetzen) `follow-through` | (1) The pause between swings is 10% shorter. (2) 20% shorter. (3) 30% shorter. | Cleave | — |
| 4 points | **Keen Eye** (Scharfer Blick) `keen-eye` | (1) 1 in 100 more of your swings and strikes are critical. (2) 2 in 100 more. (3) 3 in 100 more. | — | — |
| 6 points | **Momentum** (Schwung) `momentum` | (1) Driving off a nightmare gives back 15 Spirit. (2) It also readies Lunge at once. | — | True Aim |
| 6 points | **True Aim** (Sicheres Auge) `true-aim` | (1) After a miss, your next swing always lands. (2) That swing also costs no Balance, so it never stumbles. | — | Momentum |

One way to spend spring's six: Strike 2, Guard, Lunge, Brace, Toughening, Cleave. All fifteen at level 24: Strike 3, Guard 2, Lunge 2, Brace, Toughening, Cleave, Challenge, Follow-Through, Momentum 2, Balance Recovery, Rally.

### Shieldbearer (Schildträger)

10 ranks. One way to spend all eight: Broad Wall, Carrying Voice, Riposte 2, Dig In, Stand Between 2, Last Stand.

| Opens after | Talent | What each rank does | Needs | Either-or |
|---|---|---|---|---|
| — | **Broad Wall** (Breiter Wall) `broad-wall` | (1) Shield Wall reaches 6 m, as far as a Mystic stands. (2) 8 m. | — | — |
| — | **Carrying Voice** (Tragende Stimme) `carrying-voice` | (1) Challenge reaches 8 m. (2) 11 m. | works once Challenge is known | — |
| 2 points | **Sure Step** (Sicherer Tritt) `sure-step` | You move at full speed while you Brace. | works once Brace is known | Dig In |
| 2 points | **Dig In** (Dagegenhalten) `dig-in` | While you Brace, each blow you take gives you 4 Spirit. | works once Brace is known | Sure Step |
| 2 points | **Riposte** (Riposte) `riposte` | (1) When a nightmare misses you, your next swing comes at once. (2) It also costs no Balance, so it never stumbles. | — | — |
| 4 points | **Stand Between** (Dazwischengehen) `stand-between` | (1) You take a fifth of the harm done to dreamers within 3 m in their place. (2) Two fifths. | — | — |
| 6 points | **Last Stand** (Letztes Aufbäumen) `last-stand` | A blow that would fell you leaves you 1 Health and raises Shield Wall. Once every 2 minutes. | — | Rousing Wall |
| 6 points | **Rousing Wall** (Mitreißender Wall) `rousing-wall` | Shield Wall gives 20 Balance to everyone it covers. | — | Last Stand |

### Twinblade (Zwillingsklinge)

11 ranks. One way to spend all eight: Alternating Hands 2, Running Start 2, Single-Minded, Sidestep, Unbroken, Finishing Blows.

| Opens after | Talent | What each rank does | Needs | Either-or |
|---|---|---|---|---|
| — | **Alternating Hands** (Wechselnde Hände) `alternating-hands` | (1) After your main hand lands, the off-hand swing costs half its Balance. (2) It costs none. | — | — |
| — | **Running Start** (Mit Anlauf) `running-start` | (1) A Lunge starts a Flurry for 1.5 s as you arrive. (2) For 3 s. | works once Lunge is known | — |
| 2 points | **Whirling Cleave** (Wirbelnder Rundhieb) `whirling-cleave` | Cleave strikes with both hands, one after the other. | works once Cleave is known | Single-Minded |
| 2 points | **Single-Minded** (Unbeirrt) `single-minded` | Each hit in a row on the same nightmare lands 1 harder, up to 2. A miss or another target starts it over. | — | Whirling Cleave |
| 2 points | **Unbroken** (Ohne Unterlass) `unbroken` | (1) Each nightmare driven off in a Flurry makes it last 2 s longer. (2) 3 s longer. | — | — |
| 4 points | **Sidestep** (Seitenschritt) `sidestep` | (1) The first strike at you after a Lunge misses. (2) The first two miss. | works once Lunge is known | — |
| 4 points | **Heat of Battle** (Kampfeshitze) `heat-of-battle` | In a Flurry, your swings and strikes are critical 10 times more in 100. | — | — |
| 6 points | **Borrowed Time** (Geborgte Zeit) `borrowed-time` | Swings in a Flurry cost no Balance and never stumble. For 4 s after it, none comes back. | — | Finishing Blows |
| 6 points | **Finishing Blows** (Letzte Hiebe) `finishing-blows` | Against a nightmare below a fifth of its health, both hands swing together and always land. | — | Borrowed Time |

## Healer (Heiler)

Slow fights and hardly a rest. A Healer wears a nightmare down while mending themselves, and Spirit lasts. Master: Sana. 27 ranks; the trial gives Touch.

| Opens after | Talent | What each rank does | Needs | Either-or |
|---|---|---|---|---|
| — | **Touch** (Berührung) `touch` | With the Moonstone in hand, Mend heals the dreamer you target, or you. (1) Mend from 3 m away. (2) From 4 m. (3) From 5 m. | — | — |
| — | **Depth** (Tiefe) `depth` | (1) Each touch mends 5 more. (2) 10 more. (3) 15 more. (4) 20 more. (5) 25 more. | — | — |
| — | **Renewal** (Erneuerung) `renewal`, ability | Mend a little every second for 10 s. (1) 25 Health in all. (2) 33 in all. (3) 40 in all. | — | — |
| — | **Spirit Deepening** (Willensstärke) `healer-spirit-deepening` | (1) 10 more Spirit. (2) 20 more. (3) 30 more. | — | — |
| 2 points | **Drawing Back** (Zurückholen) `drawing-back` | Turn on Mend at a fallen dreamer and stay beside them to raise them. | Touch at rank 2 | — |
| 2 points | **Radiance** (Strahlkraft) `radiance`, ability | Mend everyone near you at once. (1) 55 Health each. (2) 65 each. (3) 75 each. | Depth | — |
| 2 points | **Drawn Breath** (Atemschöpfen) `drawn-breath` | (1) Each swing that lands gives back 1 Spirit. (2) 2 Spirit. | — | Giving Hands |
| 2 points | **Giving Hands** (Gebende Hände) `giving-hands` | (1) Mending another dreamer mends you 2 with every touch. (2) 4 with every touch. | — | Drawn Breath |
| 4 points | **Deep Mend** (Tiefenheilung) `deep-mend`, ability | Stand still and pour out a deep mend. Moving breaks it off. (1) 35 Health after 1.5 s. (2) 45 after 1.35 s. (3) 55 after 1.2 s. | — | — |
| 4 points | **Calm** (Besänftigen) `calm`, ability | Nightmares forget half their anger at you, and you stir them half as much for 8 s. | — | — |
| 4 points | **Welling Light** (Quellendes Licht) `welling-light` | (1) 1 in 100 more of your mends are critical. (2) 2 in 100 more. (3) 3 in 100 more. | — | — |

One way to spend spring's six: Depth 2, Renewal, Drawn Breath 2, Deep Mend, Touch. All fifteen at level 24: Depth 3, Renewal 2, Drawn Breath 2, Deep Mend 2, Touch 2, Drawing Back, Radiance 2, Calm, Spirit Deepening.

### Moonmender (Mondheiler)

10 ranks. One way to spend all eight: Afterglow, Far Light 2, Swift Light, Overflow, Swift Return 2, Full Moon.

| Opens after | Talent | What each rank does | Needs | Either-or |
|---|---|---|---|---|
| — | **Far Light** (Fernes Licht) `far-light` | (1) Mend and every mending ability reach 2 m further. (2) 4 m further. | — | — |
| — | **Afterglow** (Nachglühen) `afterglow` | (1) Shared Light and Deep Mend leave a Renewal behind for 3 s. (2) For 5 s. | — | — |
| 2 points | **Unhurried** (Ohne Hast) `unhurried` | You can walk while you pour out a Deep Mend. | works once Deep Mend is known | Swift Light |
| 2 points | **Swift Light** (Rasches Licht) `swift-light` | Deep Mend lands at once on a dreamer below a third of their Health. Once every 20 s. | works once Deep Mend is known | Unhurried |
| 2 points | **Overflow** (Überfließen) `overflow` | (1) Mending past full Health becomes a shield of up to 10 for 8 s. (2) Up to 20. | — | — |
| 4 points | **Swift Return** (Rasche Rückkehr) `swift-return` | (1) You raise the fallen from 5 m away. (2) They stand up with half their Health. | works once Drawing Back is known | — |
| 6 points | **Full Moon** (Vollmond) `full-moon` | Shared Light mends every dreamer within 6 m of your target. | — | Pool of Light |
| 6 points | **Pool of Light** (Lichtkreis) `pool-of-light` | Shared Light leaves a light on the ground for 6 s that mends whoever stands in it. | — | Full Moon |

### Moonblade (Mondklinge)

11 ranks. One way to spend all eight: Rising Moon 2, Wide Moonlight, Silver Skin, Strength in Need, Renewing Blows 2, Last Light.

| Opens after | Talent | What each rank does | Needs | Either-or |
|---|---|---|---|---|
| — | **Wide Moonlight** (Weites Mondlicht) `wide-moonlight` | (1) Moonlit Edge also mends a second dreamer, half as much. (2) And a third. | — | — |
| — | **Rising Moon** (Steigender Mond) `rising-moon` | (1) Each swing that lands readies Moonstrike 1 s sooner. (2) 1.5 s sooner. | — | — |
| 2 points | **Shining Arc** (Leuchtender Bogen) `shining-arc` | Moonstrike hits every nightmare in front of you. | — | Silver Skin |
| 2 points | **Silver Skin** (Silberhaut) `silver-skin` | What Moonstrike mends past full Health becomes a shield of up to 15. | — | Shining Arc |
| 2 points | **Strength in Need** (Kraft aus Not) `strength-in-need` | (1) While a dreamer within 12 m is below half Health, your swings come 15% faster. (2) 25% faster. | — | — |
| 4 points | **Renewing Blows** (Erneuernde Hiebe) `renewing-blows` | (1) Each swing that lands makes your Renewals within 12 m last half a second longer. (2) A whole second longer. | works once Renewal is known | — |
| 4 points | **Moonflare** (Mondfeuer) `moonflare` | A critical Moonstrike also makes its mend critical. | — | — |
| 6 points | **Last Light** (Letztes Licht) `last-light` | When a dreamer within 12 m falls below a quarter of their Health, Moonstrike is ready at once. Once every 30 s. | — | Heavy Moon |
| 6 points | **Heavy Moon** (Schwerer Mond) `heavy-moon` | After three swings in a row that land, your next Moonstrike costs no Spirit. | — | Last Light |

## Mystic (Mystiker)

Fights from afar, then a short rest. Spirit comes back quickly outside a fight, so the rest is short. Nothing a Mystic wears raises their harm, so Dream-Bolt, Creeping Dark, and the Shade harm 10% more for each level above the first; the numbers below are those of level 1. The first either-or keeps Spirit coming during a fight, so a longer run of spells holds. Master: Tacita. 21 ranks; the trial gives Ward.

| Opens after | Talent | What each rank does | Needs | Either-or |
|---|---|---|---|---|
| — | **Ward** (Schutzzauber) `ward`, ability | A shield takes the harm of the next blows for 12 s. (1) Holds 12 harm. (2) 17 harm. (3) 22 harm. | — | — |
| — | **Dream-Bolt** (Traumgeschoss) `dream-bolt`, ability | Send a bolt of dream that never misses. (1) 12 harm. (2) 16 harm. (3) 20 harm. | — | — |
| — | **Gathered Dreams** (Traumlese) `gathered-dreams` | (1) Each Dream-Bolt gives back 3 Spirit as it lands. (2) 6 Spirit. | works once Dream-Bolt is known | Listening |
| — | **Listening** (Lauschen) `listening` | (1) Stand still for 2 s in a fight, and Spirit comes back twice as fast until you move. (2) Three times as fast. | — | Gathered Dreams |
| 2 points | **Weaken** (Schwächen) `weaken`, ability | It strikes 40% softer. (1) For 8 s. (2) For 10 s. (3) For 12 s. | — | — |
| 2 points | **Sense the Fallen** (Kampfunfähige spüren) `sense-the-fallen` | Always see which way each fallen dreamer lies, however far off. | — | — |
| 2 points | **Spirit Deepening** (Willensstärke) `mystic-spirit-deepening` | (1) 10 more Spirit. (2) 20 more. (3) 30 more. | — | — |
| 4 points | **Bind** (Fesseln) `bind`, ability | Hold it where it stands. It still strikes whoever is in reach. (1) For 3 s. (2) For 4 s. (3) For 5 s. | Weaken | — |
| 4 points | **Veil** (Schleier) `veil`, ability | Hide everyone near you for 5 s. The nightmares forget you were there. | Bind | — |
| 6 points | **No Escape** (Kein Entkommen) `no-escape` | (1) Dream-Bolt is critical 15 times more in 100 at a bound nightmare. (2) 30 times more. | Bind; works once Dream-Bolt is known | — |

One way to spend spring's six: Dream-Bolt 2, Gathered Dreams 2, Weaken, Bind, Ward. All fifteen at level 24: Dream-Bolt 3, Gathered Dreams 2, Weaken 2, Bind 2, Ward 3, Sense the Fallen, Veil, Spirit Deepening 2.

### Nightweaver (Nachtweber)

10 ranks. One way to spend all eight: Wandering Dark, Unseen Hand, Gift of the Dark 2, Cold Grasp, Shared Secret 2, Long Night.

| Opens after | Talent | What each rank does | Needs | Either-or |
|---|---|---|---|---|
| — | **Unseen Hand** (Unsichtbare Hand) `unseen-hand` | (1) Creeping Dark stirs half as much anger at you. (2) It stirs none. | — | — |
| — | **Wandering Dark** (Wanderndes Dunkel) `wandering-dark` | (1) When its nightmare is driven off, Creeping Dark moves on to the nearest one within 4 m for the time left. (2) To the nearest two. | — | — |
| 2 points | **Split Bolt** (Geteiltes Geschoss) `split-bolt` | Dream-Bolt also hits a second nightmare under your Creeping Dark, for half. | works once Dream-Bolt is known | Cold Grasp |
| 2 points | **Cold Grasp** (Kalter Griff) `cold-grasp` | Dream-Bolt slows a nightmare under your Creeping Dark to a walk for 2 s. | works once Dream-Bolt is known | Split Bolt |
| 2 points | **Gift of the Dark** (Gabe des Dunkels) `gift-of-the-dark` | (1) Each Creeping Dark gives you 1 Spirit every 3 s. (2) Every 2 s. | — | — |
| 4 points | **Shared Secret** (Geteiltes Geheimnis) `shared-secret` | (1) Dreamers who hit a nightmare under your Creeping Dark get 1 Spirit back with each hit. (2) 2 Spirit. | — | — |
| 6 points | **Long Night** (Lange Nacht) `long-night` | Dream-Bolt starts Creeping Dark over on the nightmare it hits. | works once Dream-Bolt is known | Sudden Night |
| 6 points | **Sudden Night** (Jähe Nacht) `sudden-night` | Weaken brings down all the harm your Creeping Dark has left at once. | works once Weaken is known | Long Night |

### Shadecaller (Schattenrufer)

10 ranks. One way to spend all eight: Shared Ward 2, Parting Grip, Leaping Shade, Defiant Shade, Last Farewell 2, One Mind. The body a Shadecaller calls is the **Shade** (Schatten). It strikes what its owner fights every 1.5 s, for 90 harm at level 1, landing as often as a swing. Out of a fight it heals whole in 8 s, and it takes a quarter of the harm of the ground a boss marks.

| Opens after | Talent | What each rank does | Needs | Either-or |
|---|---|---|---|---|
| — | **Shared Ward** (Geteilter Schutzzauber) `shared-ward` | (1) A Ward on yourself also shields your Shade for half of what it holds. (2) For all of it. | — | — |
| — | **Parting Grip** (Abschiedsgriff) `parting-grip` | (1) When you recall your Shade, the nightmares fighting it stay where they stand for 1.5 s. (2) For 3 s. | — | — |
| 2 points | **Giving Shade** (Gebender Schatten) `giving-shade` | Each strike your Shade lands gives you 1 Spirit. | — | Defiant Shade |
| 2 points | **Defiant Shade** (Trotziger Schatten) `defiant-shade` | Your Shade stirs twice the anger, so nightmares stay on it. | — | Giving Shade |
| 2 points | **Leaping Shade** (Springender Schatten) `leaping-shade` | (1) Your Shade leaps to your target from up to 6 m away. (2) From up to 10 m. | — | — |
| 4 points | **Last Farewell** (Letzter Gruß) `last-farewell` | (1) When your Shade falls, every nightmare within 3 m is Weakened for 4 s. (2) For 8 s. | — | — |
| 6 points | **In Your Place** (An deiner Stelle) `in-your-place` | A blow that would fell you fells your Shade instead, if it stands within 6 m. | — | One Mind |
| 6 points | **One Mind** (Ein Gedanke) `one-mind` | When your Dream-Bolt hits the nightmare your Shade is fighting, the Shade strikes at once. | works once Dream-Bolt is known | In Your Place |

## The four peoples

Each people leans eight points into the pools and has one small trait. The traits keep out of a fight alone as far as they can, so no people comes out best for any path; the fights measure that.

| People | Leans | Trait | What it does | Why it fits them |
|---|---|---|---|---|
| **Vigils** | +3 Health, +3 Balance, +2 Spirit | **Half Awake** (Halb wach) | When you give up and wake at the inn, you wake with half of each pool instead of a quarter. | Born of the year waking, and never quite asleep. They lean nowhere, as the people who can be anything. |
| **Lumina** | +2 Health, +6 Spirit | **Shared Warmth** (Geteilte Wärme) | Other dreamers within 5 m of you get Health back a quarter faster while no nightmare fights them. | Warm and selfless, born to mend. It helps the others and never themselves. |
| **Umbrae** | +4 Balance, +4 Spirit | **Light Step** (Leiser Schritt) | Nightmares notice you from 1 m less far away. | Wispy, quick, and wary. They slip past what others wake. |
| **Sopors** | +8 Health | **Long Breath** (Langer Atem) | Out of a fight, your Health comes back half again as fast. | Stone-skinned and immovable. They move as if underwater and keep going. |

## The sets

Each set has steps at 2, 4, and 6 pieces worn. A dreamer with no path reads the role's line, and one with a path reads that path's. A tip shows the steps of its reader's path or role where the piece is of the reader's role, else that role's own line.

**Where the pieces come from.** Spring's sets: the Hive Queen drops the head, shoulders, hands, and both bracelets, and Ver the chest, legs, feet, and neck. The quests The Queen in the Comb and Soothing Ver each give its neck piece or a bracelet. Summer's sets: the Sunmane drops the head, shoulders, hands, and feet, and Aestas the chest, legs, neck, and both bracelets. The Necromancer's sets: the Necromancer drops all nine, and the quest Into the Crypt gives its neck piece or a bracelet.

### Spring's sets

| The Dawn Watch (Die Morgenwache) | 2 pieces | 4 pieces | 6 pieces |
|---|---|---|---|
| Fighter, no path yet | Your first swing at each nightmare always lands. | Driving off a nightmare gives back 15 Spirit. | Every fifth swing that lands hits twice as hard. |
| Shieldbearer | Shield Wall is ready 10 s sooner. | As Shield Wall ends, everyone it covered gets 10 Spirit back. | While Shield Wall holds, every nightmare you hit turns on you. |
| Twinblade | Flurry is ready 6 s sooner. | The first swing of each hand in a Flurry always lands. | Flurry lasts 2 s longer. |

| The First Garden (Der Erste Garten) | 2 pieces | 4 pieces | 6 pieces |
|---|---|---|---|
| Healer, no path yet | Every third touch of Mend costs no Spirit. | The first touch on a dreamer below half Health mends twice as much. | Each touch of Mend goes on mending 2 Health a second for 3 s. |
| Moonmender | Renewal lasts 4 s longer. | Deep Mend's channel is a third shorter. | Shared Light gives back 3 Spirit for each dreamer it finds below half Health. |
| Moonblade | Moonstrike always lands. | Moonstrike also starts a Renewal for 3 s on the dreamer it mends. | Moonlit Edge mends by half of a swing, not 40%. |

| The Green Oracle (Das Grüne Orakel) | 2 pieces | 4 pieces | 6 pieces |
|---|---|---|---|
| Mystic, no path yet | Ward holds a quarter more. | When your Ward breaks, 8 Spirit come back to you. | Your first Dream-Bolt at each nightmare costs no Spirit. |
| Nightweaver | Creeping Dark lasts 3 s longer. | Ward holds a quarter more. | A second Creeping Dark costs no Spirit while the first still holds. |
| Shadecaller | After your Shade falls, you can call it 10 s sooner. | Your Shade meets each fight behind a Ward that holds 10 harm. | Your Shade's first strike at each nightmare hits twice as hard. |

### Summer's sets

| The Salt Corsair (Der Salzkorsar) | 2 pieces | 4 pieces | 6 pieces |
|---|---|---|---|
| Fighter, no path yet | Lunge is ready 3 s sooner. | Cleave is ready half a second sooner. | Your first swing after a Lunge hits twice as hard. |
| Shieldbearer | Challenge is ready 5 s sooner. | Shield Wall lasts 4 s longer. | Each nightmare your Challenge turns on you gives you 20 Balance. |
| Twinblade | Lunge is ready 3 s sooner. | As a Flurry begins, you get 40 Balance back. | Every sixth swing that lands hits twice as hard. |

| The Turning Tide (Die Gezeitenwende) | 2 pieces | 4 pieces | 6 pieces |
|---|---|---|---|
| Healer, no path yet | Radiance is ready 5 s sooner. | Deep Mend is ready 2 s sooner. | Radiance also starts a Renewal for 5 s on everyone it mends. |
| Moonmender | Shared Light is ready 2 s sooner. | Radiance is ready 4 s sooner. | Shared Light finds one more dreamer. |
| Moonblade | Moonstrike is ready 1 s sooner. | Renewal lasts 4 s longer. | Every third Moonstrike costs no Spirit. |

| The Broken Moon (Der Zerbrochene Mond) | 2 pieces | 4 pieces | 6 pieces |
|---|---|---|---|
| Mystic, no path yet | Dream-Bolt is ready 1 s sooner. | Weaken lasts 3 s longer. | A Bind that runs its time gives you back the Spirit it cost. |
| Nightweaver | Weaken lasts 3 s longer. | Dream-Bolt harms a sixth more. | Each Dream-Bolt makes your Creeping Dark last 2 s longer. |
| Shadecaller | Recall Shade is ready 4 s sooner. | Your Shade strikes a tenth harder. | While your Shade stands, your Ward holds a third more. |

### The Necromancer's sets

| The Crypt Warden (Der Gruftwächter) | 2 pieces | 4 pieces | 6 pieces |
|---|---|---|---|
| Fighter, no path yet | Cleave strikes each nightmare a fifth harder. | Brace lasts 2 s longer. | Lunge's cooldown is a third shorter, and it costs half the Spirit. |
| Shieldbearer | Brace lasts 2 s longer. | Each blow Shield Wall softens readies it 1 s sooner. | Challenge also raises Shield Wall for 2 s. |
| Twinblade | Cleave strikes each nightmare a fifth harder. | Lunge's cooldown is a third shorter, and it costs half the Spirit. | Each Lunge readies Flurry 3 s sooner. |

| The Votive Flame (Die Votivflamme) | 2 pieces | 4 pieces | 6 pieces |
|---|---|---|---|
| Healer, no path yet | Renewal lasts 4 s longer. | Deep Mend's channel is a third shorter. | Radiance heals a third more. |
| Moonmender | Radiance heals a third more. | Shared Light is ready 3 s sooner. | Shared Light also starts a Renewal on your target. |
| Moonblade | A swing that lands gives back all the Balance it cost. | While a Renewal is on you, your swings land 3 harder. | Moonstrike mends every dreamer within 5 m of you for half as much. |

| The Marsh Witch (Die Sumpfhexe) | 2 pieces | 4 pieces | 6 pieces |
|---|---|---|---|
| Mystic, no path yet | Ward holds a quarter more. | Dream-Bolt harms a fifth more. | Bind also Weakens its nightmare. |
| Nightweaver | Dream-Bolt harms a fifth more. | Bind also Weakens its nightmare. | A nightmare driven off under your Creeping Dark gives you back the Spirit it cost. |
| Shadecaller | Ward holds a quarter more. | Your Shade strikes a fifth harder. | Your Shade takes no harm from the ground a boss marks. |

## Names

The game's word for a role's specialization is **path** (German Pfad). A level is Stufe in German, and the window is Talents (Talente). Where a long German name may break, the catalog carries a soft hyphen: Gleichge-wichts-erholung, Heraus-fordern, Willens-stärke, Atem-schöpfen, Tiefen-heilung, Schutz-zauber, Traum-geschoss, Dagegen-halten, Dazwischen-gehen, Letztes Auf-bäumen, Nacht-einbruch, Schatten zurück-rufen, Abschieds-griff, Zwillings-klinge.

## Screens

What a dreamer sees of all this, on a desktop and on a phone in landscape. Every line in quotation marks is the English a screen shows.

### Keys

N opens Talents, C or I the Character window, O Players, L the Quest log, and M the map. 1 turns attacking on and off, 2 to 6 use slots 2 to 6, F locks facing, and R switches between running and walking. Escape closes an item's card first, then drops an ability picked up in the book, then closes the windows.

### The level bar and the level-up moment

- **The bar** sits at the bottom of the belt's panel, under the slots, on the phone at the bottom between the stick and the slots. It reads "Level 9" on a track filled in the experience color, a violet. On a gain, a light fill moves at once and the experience color follows it. Its tip: "1,474 of 3,600 experience to level 10."
- **A gain** shows "+90 experience" rising by the belt's panel (on the phone, over the bar). Driving off a gray nightmare says "The Wolf is too weak to teach you anything." in the chat.
- **A level** raises a column of light and two rings at the dreamer, flashes the bar's track, and shows the banner in the quest line's band: "Level 10", then what the point is for, then, on a desktop, "+2 Health · +1 Balance · +1 Spirit". The point line is "1 point for your Fighter talents", "1 point for your Shieldbearer talents", at level 10 without a path "Pugnax can show you two new ways to fight", and at a later path level without a path "1 point waits for the path you choose". The chat says "You reached level 10." The Talents button (and on the phone the menu button and its Talents entry) carries a gold badge with the points waiting, which pulses as one arrives. Reduced motion drops the light and the pulse.

### The target frame

The target's portrait carries a level chip. A nightmare's number there and its name take one of five colors by its level against the dreamer's: gray `#a5a5a5`, green `#7fe05c`, yellow `#ffe352`, orange `#ff9c3f`, red `#ff5d50`. Another dreamer's keep the frame's ink. Red from 4 levels above, orange 2 or 3 above, yellow within 1, green below that, and gray from the gray gap below, where driving it off gives nothing. The color never travels the wire, since each client knows both levels. Under a boss's name stands "Boss". The frame's tip names "Level 8 Wolf", then a line in its color:

| Color | Line |
| --- | --- |
| Gray | "Far weaker than you. Driving it off gives no experience." |
| Green | "Weaker than you. It gives less experience." |
| Yellow | "An even match." |
| Orange | "Stronger than you. It gives more experience." |
| Red | "Far stronger than you." |

The dreamer's own frame carries their level in an uncolored chip and, on a desktop, "Vigils · Twinblade" (the role until a path is taken); its tip reads "Target yourself" and "Level 12 Twinblade".

### The talent window

- **Two tabs,** "Talents" and "Abilities". The Talents tab shows the role tree on the left and the path tree on the right, side by side. Each tree's head names it and reads "3 points to spend" in gold, or "6 spent" when none is left.
- **A tree** lays its talents in columns, four in a role's and three in a path's, and its rows from the top. A square is an ability, a circle works by itself. A shut row has the line "2 more points to open" above it. A line joins a talent to the one it needs, gold once met. An either-or stands in one dashed frame with "or" between its two. Each talent shows its picture, its rank as "1/3", and its name. It glows gold where it can be learned, has its rank edged in gold where held, is golden when full, gray where shut, and faded where its either-or partner was taken.
- **Learning:** a click learns the next rank, and the chat says "You learned Lunge, rank 2." or "You learned Challenge." On the phone, or from the keyboard, the talent opens a card with "Learn" or "Learn rank 2", grayed while it cannot be learned.
- **A talent's tip** stands beside the tree, never over it: the name and "1/3", for an ability its cost, "Instant" or its channel, and its cooldown, then its reach, what it does, and each rank's line numbered, the held one lit and the next marked. Then "Either this or True Aim." for an either-or, "Does nothing until you learn Cleave." where it deepens an ability not known, and the reason it cannot be learned: "You chose Momentum. Pugnax resets your talents for 500c.", "Opens after 4 points in Fighter talents. 2 points to go.", "Needs Strike at rank 2.", "No point left for Fighter talents.", or "Not while a nightmare fights you." Last, "Click to learn." or "Click to learn rank 2."
- **Before a path,** the right half reads "Two paths for a Fighter" and, from level 10, "2 points waiting". Below level 10: "At level 10, Pugnax lets you take one. You can change paths for free." From level 10: "Ask Pugnax to take one. Your points wait until you do, and you can change paths for free." Each path shows its name, its line, and its two signature pieces.
- **With a path,** its tree opens with a strip "Yours already" holding the two signature pieces, whose tips end "Comes with being a Shieldbearer."

### The master: choosing, switching, and resetting

- **The panel** is the master's, titled "Pugnax", with his portrait beside "Master of the Fighters" on a desktop. Its first part is headed "Choose your path", or "Your path" once one is taken, with one line: below level 10 "From level 10 you can fight in one of two ways. You are level 7.", at 10 without a path "You can fight in one of two ways. 1 talent point waits for your choice, and you can change paths here for free.", and with a path "You can change paths here for free. Each path keeps its own talents and slots."
- **Each path** is a card, the two side by side on a desktop, with a picture, its name ("Your path" under that of the one in use, whose card is edged in gold), its line, its two signature pieces, "You have 3 points spent here." where the other path holds points, and, from level 10, "Become a Twinblade".
- **Taking a path** shows the banner "You are now a" over "Twinblade", with "You learned Flurry and Second Blade.", "Your Saber went into your bag." where a worn piece cannot stay, and "Your slots are full. Flurry waits in Talents, under Abilities." where the bar had no room. Coming back to a path already taken, the banner's lines are what moved and "Your talents and your slots are as you left them." The chat says "You are now a Twinblade." Every worn piece the new path cannot wear goes to the bag.
- **Refusals:** in a fight, "Not while a nightmare fights you." With the bag full and a worn piece that would have to move, the button is grayed under "Your bag is full. A Shieldbearer cannot wear the Saber in your off hand. Make room for it first."
- **Reset,** headed "Talents", once any point is spent: "Take back all 9 points you spent as a Fighter and a Shieldbearer, to spend them anew.", with "Your Twinblade talents stay." where the other path holds points. "Reset talents" stands beside it with its price, and is grayed in a fight and while the purse falls short, with the coins missing. It shows the banner "Talents reset" with "9 points to spend", and the chat says "Talents reset for 500c." and "Pugnax gave you back 9 talent points." A reset clears the bar's places of abilities no longer known.

### The ability book and the bar

- **The Abilities tab** lists the path's abilities under the path's name, then the role's under the role's name. Each row shows the picture, the name, what it does, and where it is: the slot's number (on the phone "Slot 3"), "Not on a slot", or, grayed, "Not learned". Its tip is the talent's.
- **On a desktop** the tab says "Drag an ability onto slots 2 to 6. Drag it off a slot to clear it." An ability is dragged from the list onto a slot, from one slot to another, which swaps the two, or off a slot onto anything but a slot, which clears it (the dragged picture reads "Clear slot"). A click on a row picks the ability up instead ("Now click a slot, or press 2 to 6."), and a click on a slot or a key from 2 to 6 puts it there. While carried or picked, the slots are ringed gold.
- **On the phone** an ability is dragged from the list too: "Drag an ability onto a slot, or tap it and then the slot." A finger drags by the picture, so the rest of the row scrolls the list, and a drop finds the nearest slot within 44 px, since the finger covers it. A tap picks it up ("Now tap a slot."), and a tap on a slot puts it there. The slots stand on the thumb's arc as they do in play.
- **In a fight** nothing on the bar moves: a drop over a slot is refused, the dragged picture reads "Not in a fight", and a notice says "Not while a nightmare fights you."
- **The bar.** Slot 1 attacks. A dreamer has one bar of five places for slots 2 to 6 until they take a path, then one for each path. A newly learned ability takes the first empty place. With none, it waits in the book, which says "Flurry is new and your slots are full. Put it where you want it." A path taken for the first time starts from the bar in use, its own abilities taking the empty places, and an ability no longer known leaves its place empty. While Talents is closed, a slot gives up its ability only to a drag with Shift held. An empty slot's tip reads "Empty slot" and "Put an ability here from Talents, under Abilities."
- **A slot's tip** names the ability and its key, then its cost ("12 Spirit"), "Instant" or its channel, and its cooldown, its reach, what it does, and the held rank's line. A slot dims while Spirit is short of its cost, and pressing it then says "Not enough Spirit".

### The Shade's frame

A Shadecaller's Shade has a small frame of its own under the dreamer's: Call Shade's picture on the dream color, "Shade", and its Health bar, which drains as it takes the blows. Below 30% it pulses, and when it falls it fades and goes, and the chat says "Your Shade fell. You can call it again in 30 s." Its tip: "Your Shade" and "It fights what you fight. Out of a fight it heals by itself."

### Pools and walking

- **Health and Spirit** are the two lanterns either side of the belt, Health on the left and Spirit on the right, for every role, each with its number under a resting pointer. On the phone they are bars by the dreamer's own portrait.
- **Balance** is a bar over the slots, on the phone near the bottom. Each swing draws it down, and each hit's give-back flashes it. A short swing's stumble shows among the effects on the dreamer's frame, "Stumbling" and "Nightmares hit more often." in its tip.
- **Walking.** A Walk button with a boot, key R, stands on the belt after the facing lock. Its tip reads "Walk" and "You run. Press to walk instead." or "You walk. Press again to run.", and the chat says "You walk." or "You run." On the phone there is no such button, since a small push of the stick walks.
- **The Stats tab** lists each pool with where it comes from ("+12 level · +3 Vigils") and the people's trait by name with what it does. Its Offense group ends with "Critical strikes" and a Healer's Mending group with "Critical mends", each the chance with where it comes from ("5% base · +2% talents · +3% gear", and "at most +25% from both" once talents and gear pass the cap).

### Item tips

- **A bag item compares by itself.** Resting on a piece in the bag shows its tip and, beside it, the tip of the piece worn in the slot it would go to, captioned "Worn · Head" or "Worn · Bracelet 2". The worn tip stands on the side away from the window, its top level with the item's tip. A piece that could fill either of two slots, each holding a piece of its kind, compares with both: a bracelet with both bracelets worn, and a Twinblade's weapon with a weapon in each hand. The second worn tip stands beyond the first. Otherwise it compares with the slot a double click wears it in. Only a piece the dreamer's role can wear compares.
- **The differences** are inside the item's tip, after its own lines: "Instead of your Gate Rivet on Bracelet 1", or "Nothing worn · Shoulders", then each changed stat as "+4 Guard" in green or "−3 Damage" in red, or "No change." A weapon compares by its damage a second ("+2.9 Damage a second"), its speed where that changes ("A swing every 1.3 s instead of 1.1 s"), and how many swings the dreamer makes in a row before they stumble ("6 fewer swings before you stumble").
- **A weapon's own lines** lead with its damage a second and its speed, then its damage a swing, then how many swings in a row the dreamer makes with it before they stumble, worked out from their own Balance and recovery: "10.9 damage a second", "A swing every 1.1 s", "12 damage a swing", "You stumble after about 12 swings in a row." (or "Your Balance keeps up, so you don't stumble.").
- **A set piece's tip** reads the set's title and "4 of 6 pieces worn" (with "· 2 more for (6)" while a step of the reader's role is still ahead), then each step after its count, such as "(2) Your first swing at each nightmare always lands.", those reached lit, for the reader's path or role. It ends with a small dim line, "Hold Shift to see who drops the set."
- **Holding Shift** replaces that line with "Who drops its pieces": each boss with "You have 2 of 5" and its slots, those the dreamer holds, worn or in the bag, marked, then the quest line, such as "The quests The Queen in the Comb and Soothing Ver each give its neck piece or a bracelet." This works on a worn piece's own tip as well.
- **Shift never moves the tip.** The tip stands over the item, or under it where there is no room above, and beside a window that holds the item, top level with the item. It is placed by the height of its Shift version, so it fits on screen either way, and Shift only grows or shrinks its bottom.
- **The tip's other lines:** the rarity, the slot, and "Fighters only" for a set piece; "Requires level 13" above the first level, in red while the dreamer is below it, and on a piece they wear anyway "Adds nothing until you reach level 13." in red first; "Sells for 171c"; and "Right-click or double-click to equip." (or "to unequip." on a worn piece).
- **On the phone** a tap on a piece opens its card with "Compare" (a bag piece the dreamer's role can wear), "Who drops it" (a set piece), and "Equip" or "Unequip". Compare and Who drops it add their part to the card and take it away again.
