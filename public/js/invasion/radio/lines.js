/**
 * The radio script of LONGWATCH ACTUAL: every line id with its variants, card tone and queue defaults.
 * `priority` decides what plays first (see queue.js), `ttl` is how long a line may wait before it is stale.
 * Placeholders: {wave} {waves} {s} {n} {name} {side} {next} {nextName} {left} {Left} {unit}.
 */
const line = (tone, priority, ttl, lines) => Object.freeze({ tone, priority, ttl, lines: Object.freeze(lines) });
/** Allied soldiers: `ally` lines keep out of the commander's way and budget (queue.js). */
const ally = (tone, priority, lines) => Object.freeze({ tone, priority, ttl: 5000, ally: true, lines: Object.freeze(lines) });
const answer = (tone, lines) => ally(tone, 72, lines);
const wave = lines => line('warn', 74, 10000, lines);
const intel = lines => line('info', 44, 25000, lines);
// First sighting of a unit type: what it is and how to kill it.
const light = lines => line('warn', 52, 40000, lines);
const medium = lines => line('warn', 58, 40000, lines);
const heavy = lines => line('danger', 66, 40000, lines);

export const LINES = Object.freeze({
  'match.start': line('info', 72, 20000, [
    'All callsigns, this is LONGWATCH ACTUAL. Dig in at {name}. Walls first, turrets second.',
    'LONGWATCH ACTUAL here. The Iron Choir is coming from the east. Five lines between them and home.',
    'This is LONGWATCH ACTUAL. You hold {name}. Build while it is quiet.',
  ]),
  'match.join': line('info', 72, 20000, [
    'Reinforcement, this is LONGWATCH ACTUAL. We are holding line {n}, {name}. Move up.',
    'Good, another rifle. Front is line {n}, {name}. Find a wall.',
    'You are late, soldier. We hold {name}. Get on the line.',
  ]),

  'overkill.stops': line('info', 38, 5000, [
    'Whoever that is on the line: I did not order any of it. Carry on.',
    'I am writing down what I just saw. Nobody will sign it.',
    'That is not in the manual. I checked. Keep doing it.',
  ]),
  'overkill.tutti': line('info', 50, 5000, [
    'All of you at once. The Choir has stopped singing to listen.',
    'I have no name for what the line is doing. Do it until it stops working.',
    'Headquarters asks if that noise is ours. I said yes.',
  ]),

  // Relics (extras/relics): weapons out of dead machines.
  'relic.drop': line('info', 54, 15000, [
    'Something came off that wreck and it is still glowing. Pick it up before it goes out.',
    'There is a light standing on the field. Whatever is under it is yours if you can lift it.',
    'That machine left its best part behind. Bring gloves.',
    'Salvage on the field. It is heavy, it is loud, it has about a minute left in it.',
  ]),
  'relic.taken': line('info', 46, 6000, [
    'One of ours has picked it up. Give them room.',
    'Relic is in friendly hands. Stand behind those hands.',
    'Noted. I am moving the paperwork out of the way.',
  ]),
  'relic.far': line('info', 50, 6000, [
    'I have one of their machines airborne. They do not fly. Carry on.',
    'Observation post wants to know who threw that.',
    'Range table does not go that far. Fine.',
  ]),
  'relic.chord': line('info', 48, 6000, [
    'That was six out of six. I heard it from here.',
    'In tune, too. Do it again.',
  ]),

  'sight.leader': medium([
    'See the halo? That one gives the orders. Drop it and the rest lose their heads.',
    'The one with the halo leads that band. Kill it first.',
  ]),
  'band.flank': line('warn', 56, 6000, [
    'Runners are leaving the main body. They are coming around the side.',
    'The band is splitting up. Watch your flanks.',
  ]),
  'band.retreat': line('info', 40, 6000, [
    'They are breaking off under smoke. They will be back.',
    'That band is pulling out. Use the time.',
  ]),
  'band.disorder': line('info', 46, 5000, [
    'Their leader is down. Push them while they have no orders.',
    'Leader down. They are lost for a few seconds, hit them now.',
  ]),
  // Extra `bertha`: the railway gun behind the lines.
  'bertha.ready': line('info', 71, 15000, [
    'GRAND BERTHA is loaded. One shell. Whoever has a target, step up to the glass.',
    'The crew on the ridge reports ready. They ask that you pick something large.',
    'Bertha is ready. Take your time, she has waited since morning.',
    'Loaded and greased. Somebody with steady hands to the fire control.',
  ]),
  'bertha.shell.shovel': line('info', 57, 25000, [
    'The crew found the SHOVEL shells. They dig a pit across the lane. Stand elsewhere.',
    'SHOVEL shells are up on the ridge. For when you want a trench and have no weekend.',
  ]),
  'bertha.shell.bell': line('info', 60, 25000, [
    'They pulled a bell shell out of that ABBOT. It fits Bertha. Nobody asks why.',
    'New shell on the ridge, property of the Choirmaster. He gets it back point first.',
  ]),
  'bertha.fire': line('danger', 90, 2600, [
    'Stand by for Bertha. Heads down, mouths open.',
    'Bertha fires in three. Hold on to something that is not a colleague.',
    'Shot is ordered. Helmets on, windows are no longer a concern.',
  ]),
  'bertha.toll.many': line('info', 68, 9000, [
    '{n} machines. The crew on the ridge is shaking hands.',
    '{n} of them, one shell. Somebody write that down before the sleeve cools.',
    'Good effect. {n} machines, and the map needs correcting.',
  ]),
  'bertha.toll.some': line('info', 62, 9000, [
    'Bertha got {n}. The crew says thank you for thinking of them.',
    '{n} down. They are swabbing her out and asking for more next time.',
  ]),
  'bertha.toll.none': line('warn', 62, 9000, [
    'Bertha hit the countryside. The countryside is gone.',
    'No machines. The log will say field, hostile, one.',
  ]),
  'barrage.creep': line('danger', 70, 2500, [
    'Shells out, {side} battery. They are walking them down the lane. Step out of it.',
    'Rolling barrage on the lane. Get off the road, not down it.',
    'Guns from the {side}. Rows of shells coming down the lane at you.',
  ]),
  'barrage.hunt': line('danger', 70, 2500, [
    'They are ranging on somebody. If it lands close, move. The next one is for you.',
    'Ranging shots. Their observer sees one of you. Change position, now.',
    'The {side} battery is looking for anyone who stands still. Do not be the one.',
  ]),
  'barrage.guns': line('danger', 70, 2500, [
    'They are shelling our guns. Stand clear and repair it afterwards.',
    'Counter battery from the {side}. Get away from the turrets.',
  ]),
  'barrage.box': line('danger', 70, 2500, [
    'Box barrage. There is a gap in the ring, find it and get out.',
    'They are closing a ring around you. Out through the gap, the middle is next.',
  ]),
  // Litanies (extras/litany): what the next wave is sung to, and what to do about it.
  'litany.gravity': line('warn', 71, 14000, [
    'A gravity engine, over the violet light. While it runs everything floats. Shield first, then the engine.',
    'Command says things will fall more slowly for a while. Command has no further comment.',
  ]),
  'litany.helium': line('warn', 71, 14000, [
    'The next wave is small. No, I mean small. There are a lot of them, and they pop.',
    'Expect helium. Twice as many, half as tall. Try to keep a straight face.',
  ]),
  'litany.giants': line('warn', 71, 14000, [
    'Good news, there are fewer of them. Bad news, look up. Aim for the core.',
    'The next wave is a third of the usual number. We checked the height twice.',
  ]),
  'litany.martyrdom': line('warn', 71, 14000, [
    'They have lit candles. Every one of them blows when it drops. Keep your distance, let them share.',
    'If it wears a candle, it explodes. Shoot the one in the middle.',
  ]),
  'litany.vigil': line('warn', 71, 14000, [
    'They are putting out the lights. They shoot at muzzle flashes, so fire and move. Keep out of the flares.',
    'It is going to be dark. If you see two eyes, that is not one of ours.',
  ]),
  'litany.hour': line('warn', 71, 14000, [
    'There is a bell in the clouds. When it tolls, they kneel. Be rude about it.',
    'They stop to pray every thirty seconds. Use it. They get up in a worse mood.',
  ]),
  'litany.procession': line('warn', 71, 14000, [
    'The next wave is a parade. One lane, one column, one banner. Drop the banner and it stops.',
    'They are marching in step. The engineers would like you to know about the howitzers.',
  ]),
  'litany.oil': line('warn', 71, 14000, [
    'They have oiled the field. Nobody has any grip, them included. Do not run. Do not smoke.',
    'Mind your step out there. That is lamp oil, and yes, it burns.',
  ]),
  'litany.halt': line('info', 60, 4000, [
    'Banner down. They are waiting for somebody to pick it up. Do not wait with them.',
    'The parade has stopped. Three seconds. Everything you have.',
  ]),
  'litany.done': line('info', 45, 9000, [
    'That was the last verse. Nobody hum it, please.',
    'Singing has stopped. There is extra supply for whoever had to listen.',
    'Litany is over. If your ears ring, that is normal. If the bell does, call me.',
  ]),
  reserves: line('danger', 68, 9000, [
    'They are sending their reserves. You are holding too well for them.',
    'Reserves on the way. The Choir wants this line.',
  ]),

  // Support calls out of the second drawer (extra `calls`).
  'call.bell': line('info', 60, 3500, [
    'One Choir bell, forty tons, returned to sender. Do not stand under it.',
    'We captured it in the spring. Nobody here wanted to polish it. Bell away.',
    'Bell is falling. After it rings, shoot whatever is holding its head.',
  ]),
  'call.bell.burst': line('info', 34, 5000, [
    'The bell is gone. It had a good few minutes.',
    'That was the last note. Scrap crew gets it in the morning.',
  ]),
  'call.freight': line('warn', 64, 3000, [
    'Freight 404 is cleared for your position. Get off the rails. It does not brake.',
    'Laying track. If you can read the number on the front, you are standing wrong.',
    'Track is down. Freight 404 stops for nobody. It has been tried.',
  ]),
  'call.freight.late': line('info', 66, 3000, [
    'Freight 404 is running late. We apologise to everyone except the Choir.',
    'Slight delay on the 404. Leaves on the line. Stay off the line.',
    'Delayed. Of course it is delayed. Hold them on the rails if you can.',
  ]),
  'call.freight.bonk': line('info', 62, 4000, [
    'Somebody was on the track. Somebody was told.',
    'I am not writing that down as enemy action.',
    'The driver reports a bump. The driver will not be stopping.',
  ]),
  'call.freight.derail': line('warn', 68, 4000, [
    'Freight 404 has derailed. It got there, in a way.',
    'It hit something that did not move. Now neither of them moves.',
  ]),
  'call.decoys': line('info', 58, 3500, [
    'Decoy regiment is standing. Best posture on this whole front.',
    'Fresh troops for you. Keep them away from anything sharp.',
    'Ten soldiers and a tank, all of them full of air. The Choir cannot tell. Do not tell them.',
  ]),
  'call.decoys.tank': line('info', 50, 4000, [
    'That tank was not entirely full of air.',
    'And there goes the armour. It served with distinction, for a balloon.',
  ]),
  'call.hornets': line('info', 58, 3500, [
    'Hornets are out. They go for eyes and joints. Not yours. Probably.',
    'Crate is open. Thirty of them, and not one had a good morning.',
    'Hornets away. Whatever they sit on cannot see you. Use it.',
  ]),

  'wave.1': wave([
    'Wave one. MITES and ACOLYTES from the east. Let them come to your guns.',
    'Here they come. Crawlers in front, riflemen behind. Stay on the wall.',
    'First contact. Light units only. Find your range.',
  ]),
  'wave.2': wave([
    'Wave two. Blades on foot and drones in the air. Keep somebody looking up.',
    'SCYTHES and MOTHS this time. Watch the sky and the gaps.',
  ]),
  'wave.3': wave([
    'Wave three. Bomb carriers. Nobody lets a BELLRINGER touch the wall.',
    'BELLRINGERS in the mix. Drop them at range, before they reach the concrete.',
  ]),
  'wave.4': wave([
    'Wave four. Shields up front, and HOUNDS that jump walls. Cover each other.',
    'Shield bearers and wall jumpers. Flank the one, catch the other.',
  ]),
  'wave.5': wave([
    'Wave five. Rockets for our turrets, jetpacks for our backline. Watch behind you.',
    'CANTORS and DEACONS. Keep a gun facing west, some of them will land behind us.',
  ]),
  'wave.6': wave([
    'Wave six. Walkers, drills, a transport, and an ABBOT leading them. Bring rockets.',
    'Heavy armor on the road. Get your anti-armor weapons out, now.',
  ]),
  'wave.7': wave([
    'Wave seven. Mortars. If the ground starts glowing, get out of the ring.',
    'CENSERS this time. They will shell over the wall. Stay mobile.',
  ]),
  'wave.8': wave([
    'Wave eight. Gunships inbound. Save something that reaches up.',
    'Air attack. SERAPHS on the way. Shoot the rotors off them.',
  ]),
  'wave.9': wave([
    'Wave nine. Rams. Traps in front of the walls, or we will not have walls.',
    'PLOWSHARES coming. When one lines up to charge, do not stand behind that wall.',
  ]),
  'wave.10': wave([
    'Wave ten. They are sending a full column. Spend the supply.',
    'Wave ten. Everything they have, in volume. Repair what you can while you can.',
  ]),
  'wave.11': wave([
    'Wave eleven. Their artillery is walking up. Kill the ORGANISTS or lose the post.',
    'ORGANISTS in this one. When a salvo ring appears on the ground, move.',
  ]),
  'wave.12': wave([
    'Wave twelve. Last one. Something very large just stood up at the Forge.',
    'This is it, final wave. Hold, no matter what walks over that ridge.',
  ]),
  'wave.generic': wave([
    'Wave {wave}, contact east.',
    'Wave {wave} is moving. Man the wall.',
    'Here comes wave {wave}.',
  ]),

  'intel.2': intel([
    'Next up: blades and drones. Shotguns and MG turrets will earn their keep.',
    'Intel says fast movers and drones next. Put wire down in front of the wall.',
  ]),
  'intel.3': intel([
    'Next wave carries bombs. Layer your walls, one line of concrete is not enough.',
    'Intel: bomb carriers next. Mines in front of the wall would be money well spent.',
  ]),
  'intel.4': intel([
    'Next up: shields and wall jumpers. Keep a second position behind the wall.',
    'Next wave jumps walls. Cover the inside of the line too.',
  ]),
  'intel.5': intel([
    'Next: rockets that hunt turrets, and jetpacks. Do not put every gun on one wall.',
    'Intel: they are bringing rockets and jumpers. Spread the turrets out.',
  ]),
  'intel.6': intel([
    'Next wave has heavy armor. Buy AT turrets. I am not joking.',
    'Intel: walkers and a siege tank next. Steel walls and anti-armor.',
  ]),
  'intel.7': intel([
    'Next wave brings mortars. Do not stack your turrets in one spot.',
    'Intel: indirect fire next. Walls will not help against what comes over them.',
  ]),
  'intel.8': intel([
    'Next wave flies. Gunships. Think about what you point upward.',
    'Intel: armed fliers next. Rockets, mounted guns, anything that reaches.',
  ]),
  'intel.9': intel([
    'Next wave has rams. Tank traps, now, in front of anything you like.',
    'Intel: breaching rams next. Traps out front, steel behind.',
  ]),
  'intel.10': intel([
    'Next wave is a full column. Repair first, then build.',
    'Intel: heavy numbers next. Fill every gap you can find.',
  ]),
  'intel.11': intel([
    'Next wave has artillery. Expect shells on the post itself.',
    'Intel: walking artillery next. Keep rockets and a vehicle ready to go out and kill it.',
  ]),
  'intel.12': intel([
    'The last wave is next. Spend everything. Supply does not fight.',
    'Intel has gone very quiet. Whatever comes next, build like it is the last time.',
  ]),
  'intel.generic': intel([
    'Rebuild while it is quiet. Wave {wave} will not wait long.',
    'Use the pause. Walls, ammo, turrets, in that order.',
  ]),

  'wave.clear': line('good', 54, 12000, [
    'Wave {wave} is scrap. Repair and rebuild.',
    'That is wave {wave}. Patch the walls while it is quiet.',
    'Wave {wave} down. Good shooting.',
  ]),
  'wave.soon': line('info', 61, 4500, [
    '{s} seconds. Get to your positions.',
    'Contact in {s}. Finish what you are building.',
    '{s} seconds out. Eyes east.',
  ]),

  'sight.mite': light([
    'MITES. Small, fast, they climb low walls. Any gun works, just do not let them pile up.',
    'Crawlers. One burst each. Use a grenade when they bunch.',
    'That is a MITE. It bites. Shoot it before it reaches your boots.',
  ]),
  'sight.acolyte': light([
    'ACOLYTES, riflemen. The orange core in the chest drops them fast.',
    'That is an ACOLYTE. Aim for the glowing core on its chest.',
    'Gun line forming. Use cover and put your rounds into the chest cores.',
  ]),
  'sight.scythe': light([
    'SCYTHES. They sprint and they chop walls. Chest core, before they close.',
    'Blade units, coming fast. Kill them at range. Core is in the chest.',
  ]),
  'sight.moth': light([
    'MOTHS overhead. No armor at all. Shotguns, or let the MG turrets have them.',
    'Drones. They circle and sting. Lead them a little and they come apart.',
  ]),
  'sight.bellringer': medium([
    'BELLRINGER. It walks a bomb to your wall. Shoot the bell and it blows early.',
    'Bomb carrier! Hit the bell while it is still far away from us.',
    'That one is carrying a charge. Pop the bell in the middle of its friends.',
  ]),
  'sight.warden': medium([
    'WARDEN. That shield eats bullets. Flank it, the core is on its back.',
    'Shield bearer. Do not shoot the door. Get around it or use explosives.',
  ]),
  'sight.hound': light([
    'HOUNDS. They jump walls. Core is at the neck, shoot it as it comes in.',
    'Four legs and very fast. Aim for the glowing neck, and watch inside the wall.',
  ]),
  'sight.cantor': medium([
    'CANTOR. It rockets our turrets from range. Shoot the pipe rack on it.',
    'Rocket unit, hanging back. Hit the glowing organ pipes before it kills a turret.',
  ]),
  'sight.deacon': medium([
    'DEACONS on jetpacks. They land behind the wall. Shoot the halo thruster on the back.',
    'Jumpers in the air. Watch your six, and hit the jetpack.',
  ]),
  'sight.sexton': heavy([
    'SEXTON. It drills straight through walls. Explosives, or the core on its back.',
    'That one eats concrete. Heavy armor in front. Get behind it and shoot the core.',
  ]),
  'sight.stilt': heavy([
    'STILT. Walker with an autocannon. Break a knee, or hit the core under its belly.',
    'Walker! Rifles will not dent the hull. Go for the knees and the belly core.',
  ]),
  'sight.ark': heavy([
    'ARK inbound. It drops troops behind our walls. Shoot out the engines.',
    'Transport overhead. The engines are the weak spot. Do not let it unload in our laps.',
  ]),
  'sight.censer': heavy([
    'CENSER. It mortars over the wall. Get out of the rings, then hit the core on its back.',
    'Mortar unit. Flank it and shoot the orange censer core.',
  ]),
  'sight.matins': heavy(['MATINS. Three skips, then it blows. Shoot the sling before the drop.', 'Bomber. Open a trench in its path.']),
  'sight.pallbearer': heavy(['PALLBEARER. Take both gold claws and we get the gun.', 'Hit the furnace to kill it or the clamps to save the gun.']),
  'sight.gargoyle': heavy(['GARGOYLE on the wall. Take its left claw.', 'Get behind it and aim for the glowing spine.']),
  'sight.aerodrome': heavy(['Flak over the Forge. Cut the fuel line to ground the jets.', 'Airstrip ahead. Aim for the orange pipes.']),
  'sight.clapper': heavy(['Live bell in the ditch. Shoot the fuse.', 'That bell is still ticking.']),
  'sight.vesper': heavy([
    'VESPER! Clear the line of rings. Take out one turbine and it turns for home.',
    'Jet coming in low. Move sideways. One engine stops the run, two bring it down.',
  ]),
  'sight.seraph': heavy([
    'SERAPH gunship. Shoot the rotors. Take two and it falls out of the sky.',
    'Gunship! Go for the fans. Two rotors gone and it crashes.',
  ]),
  'sight.evensong': heavy([
    'That is an airship. It has an organ. Shoot holes in it, then put fire on the holes.',
    'EVENSONG, coming out of the cloud. Bullets make it leak, rockets make it burn. Three cells and it falls.',
    'You hear that? It is seventy metres long and it takes requests. Request that it leaves.',
  ]),
  'sight.gravitor': medium([
    'That thing over the fabricator is what makes us float. Break it and they all come down.',
    'GRAVITY ENGINE, over the violet light. Pylons first, then the orange core.',
  ]),
  'sight.requiem': heavy([
    'One of the big ones just turned around. REQUIEM. Three main guns, take them off it.',
    'Battleship, coming down out of the fleet. Rockets on the three turrets under its keel.',
    'I hoped they would leave that one up there. REQUIEM, broadside. Watch that laser eye.',
  ]),
  'flagship.more': line('danger', 84, 5000, [
    'Another REQUIEM dropping out of the storm. Two battleships over the front. Split your fire.',
    'Second battleship incoming on the flank. Keep track of both eyes and break their guns.',
  ]),
  'flagship.eye': line('danger', 72, 2500, [
    'The eye is open. That laser cuts right through concrete. Shoot into it or move.',
    'It is opening the eye. Walls will not hold that beam. Everything into the eye.',
  ]),
  'flagship.blind': line('good', 74, 4000, [
    'It is blind. Eight seconds. Use every one of them.',
    'You put its eye out. Guns are quiet. Go, go.',
  ]),
  'flagship.lost': line('good', 70, 5000, [
    'One of its guns is gone. Keep going.',
    'Main gun down. That was a lot of ship falling off a ship.',
  ]),
  'flagship.near': line('warn', 60, 5000, [
    'It is coming lower. Good. Now the turrets can reach it.',
    'REQUIEM is closing in. So are we. Keep firing.',
  ]),
  'flagship.down': line('good', 95, 6000, [
    'She is going down. All ninety metres of her. Do not stand there and watch.',
    'REQUIEM is falling. I have waited years to say that.',
  ]),
  'airship.again': line('danger', 66, 12000, [
    'EVENSONG is back. They fixed it. They should not have.',
    'The airship again, same tune. Same treatment, please.',
  ]),
  'airship.leak': line('info', 50, 5000, [
    'It is leaking. Now anything that burns, right there.',
    'You put a hole in it, listen to it whistle. Grenades, rockets, fire. Go.',
  ]),
  'airship.bells': line('danger', 68, 2500, [
    'The rack is open. Bells. Out of the rings, or shoot the rack before it is empty.',
    'It is dropping bells on us. Actual bells. Move.',
    'Rack open. One good hit in there and they all go off at home.',
  ]),
  'airship.ropes': line('warn', 60, 5000, [
    'Ropes down behind the wall. Take them while they hang.',
    'Singers on cables, behind you. Shoot the gondola and they arrive early.',
  ]),
  'airship.mark': line('warn', 62, 2500, [
    'You are in the light. The guns see what the light sees. Roof, wall, or run.',
    'That lamp just gave you to their artillery. Do not be there.',
  ]),
  'airship.inside': line('info', 48, 6000, [
    'Somebody is standing inside a bell. They say they are fine. They are shouting it.',
    'Direct hit with a bell, not a scratch. Nobody talk to them for a while, they will not hear you.',
  ]),
  'airship.cook': line('good', 70, 5000, [
    'The rack went up with every bell in it. That was the short version of the concert.',
    'All of them at once. I will be hearing that on my day off. If I get one.',
  ]),
  'airship.down': line('danger', 84, 5000, [
    'It is coming down. Look where the ground is marked and be somewhere else.',
    'EVENSONG is burning. Seventy metres of it, and it has not decided where. Clear the strip.',
  ]),
  'airship.crash': line('good', 64, 8000, [
    'It is down. The ribs will hold a bullet, use them. Mind the fire.',
    'EVENSONG is on the ground. Free cover, slightly on fire.',
  ]),
  'airship.out': line('info', 46, 6000, [
    'It is leaving. It is playing something cheerful about it.',
    'EVENSONG has gone home. Nobody clap.',
  ]),
  'sight.templar': heavy([
    'TEMPLAR. Big shield, bigger gun. Stay down until it vents, then hit the furnace in its chest.',
    'Siege knight on the field. Two of you, two sides. That shield can only face one.',
  ]),
  'sight.plowshare': heavy([
    'PLOWSHARE. A ram. Bullets bounce off the blade. Traps stop it, the radiator is on its tail.',
    'Ram! Step aside when it charges, then shoot the radiator at the back.',
  ]),
  'sight.organist': heavy([
    'ORGANIST. Walking artillery. When the ring appears, move. The pipes on top are the weak point.',
    'That is their artillery. Get out there and put rockets into its pipes.',
  ]),
  'sight.basilica': line('boss', 90, 30000, [
    "That is no walker. That is a factory on tracks. Kill it before it builds an army.",
    "Basilica inbound. It builds as it rolls, so do not let it get comfortable.",
  ]),
  'sight.refectory': line('boss', 90, 30000, [
    "That is a kitchen. On legs. It serves infantry. Break the legs or shoot the ovens when they open.",
    "Walking soup kitchen, middle of the field. Whatever comes out of those ovens is not lunch.",
  ]),
  'boss.refectory.serve': line('boss', 70, 60000, [
    "Ovens are open. Shoot into them before the tray is down.",
    "Dinner bell. That means the ovens are open. Aim for the fire.",
  ]),
  'boss.refectory.kneel': line('boss', 88, 20000, [
    "It is down and the ladders are hanging. Somebody go up there. Not me.",
    "Kitchen is on its knees. Climb up. Valve by the boiler, or a grenade down the hatch.",
  ]),
  'boss.refectory.blow': line('boss', 95, 8000, [
    "The boiler is going. Five seconds. Get off that roof.",
    "That whistle is not a good whistle. Jump.",
  ]),
  'boss.refectory.down': line('boss', 92, 15000, [
    "Kitchen is closed. Nobody touch the soup.",
    "It is down. There are ladles stuck in my wall.",
  ]),
  'sight.vigil': medium([
    "They are digging in. Field turret ahead, take it down.",
    "Vigil turret is up. It will not move, so make it pay for that.",
  ]),
  'sight.aegis': medium([
    'See those masts? They feed the shield. Shoot the coils and the dome goes down.',
    'Shield pylons around that fabricator. No pylons, no dome.',
  ]),
  'sight.bulwark': medium([
    'BULWARK. It swats rockets out of the air. Empty it with a volley, or put a burst into the lens.',
    'Point defence up there. Single rockets are wasted on it, so fire together.',
  ]),
  'sight.pod': medium([
    'Drop pods! Get out of the rings and shoot them before the doors open.',
    'They are dropping right on us. Hit the pods while they are still falling.',
  ]),
  'sight.carillon': medium([
    'CARILLON on the field. That is flak, and it is looking for our aircraft. Shoot the magazine at its back.',
    'Flak carriage behind their line. Pilots, stay low until somebody kills it.',
  ]),
  'sight.mason': medium([
    "Mason unit. It rebuilds what you break. Put it down first.",
    "Engineer on the field. If it reaches that gap, the heavies come across.",
  ]),
  'sight.tithe': light([
    'TITHE unit. That box on legs is here for our supply. Do not let it get home.',
    'A collection box, walking. Shoot it, or we will be paying for this war twice.',
  ]),
  'sight.rosary': medium([
    'ROSARY. Beads on a cable, the size of cars. Shoot one coupling and it loses its temper with everyone.',
    'Something round is coming down the lane, and it brought friends. Stand aside, then cut the chain.',
  ]),
  'sight.mimic': medium([
    'That crate has teeth. MIMIC. Keep your distance and shoot the mouth.',
    'MIMIC in the open. It was a crate a second ago. I will stop trusting furniture.',
  ]),
  'bestiary.mimic.first': line('warn', 64, 40000, [
    'Quartermaster counts one crate too many. If it breathes, it is not ours. Shoot it first.',
    'New orders. Before you reach for ammo, look for a light in the lid. Ours have none.',
  ]),
  'bestiary.mimic': line('info', 46, 30000, [
    'The inventory is off by one again. Look before you lean on anything.',
    'Someone delivered a crate nobody ordered. You know what that means.',
    'Count your sandbags. I mean it.',
  ]),
  'bestiary.mimic.caught': line('good', 48, 9000, [
    'Good eyes. It will not be a crate again.',
    'Caught it napping. Finish it while it is lying there.',
  ]),
  'bestiary.tithe.rob': line('warn', 68, 9000, [
    'It took {n} supply out of our crate. Drop what you are doing and get that box!',
    '{n} supply, walking east on short legs. Somebody stop it!',
    'We are being robbed by furniture. {n} supply. After it!',
  ]),
  'bestiary.tithe.post': line('danger', 70, 9000, [
    'It walked into the command post and took {n} supply. In front of me. Get it!',
    'It just emptied my desk. {n} supply. I want that box back here in pieces.',
  ]),
  'bestiary.tithe.away': line('info', 58, 12000, [
    'It got home. {n} supply, gone. I will not be writing a receipt.',
    'That was {n} supply. They will buy something nasty with it.',
  ]),
  'bestiary.tithe.burst': line('good', 60, 9000, [
    'It burst. {n} supply on the ground. Pick it up, all of it.',
    'Refund issued. {n} supply lying about, go and collect.',
  ]),
  'bestiary.rosary.snap': line('warn', 62, 7000, [
    'The chain is broken. Now nobody is steering it. Get out of the way.',
    'Loose beads! They will not care whose side you are on.',
  ]),
  'bestiary.rosary.coil': line('danger', 62, 8000, [
    'It has wrapped itself around one of our towers. Shoot the seams while they are open.',
    'The ROSARY is crushing a tower. The beads are open. Now is the time.',
  ]),
  'sight.candle': light([
    'CANDLES. Suicide drones, fast and low. Shoot them early or get behind something solid.',
    'Burners incoming! They blow on contact. Do not stand in the open.',
  ]),
  'sight.zealot': light([
    'ZEALOTS. Wild spray, lots of noise. Shoot the ammo pack on their backs to trip them.',
    'Runners with belt guns. They cannot aim but they can sure make you duck.',
  ]),
  'sight.abbot': line('boss', 85, 25000, [
    'ABBOT. Siege tank. Rifles are useless: rockets, AT turrets, or the core on its rear.',
    'That is an ABBOT. Keep it off the wall and get somebody around to the rear core.',
    'ABBOT on the field. Heavy cannon up front, soft core at the back. Flank it.',
  ]),
  'sight.cathedral': line('boss', 95, 40000, [
    'All callsigns, that is the CATHEDRAL. Knee cores first. Then we go for the heart.',
    'CATHEDRAL. Twenty-four meters and it walks through walls. Take its knees.',
    'My god. CATHEDRAL, coming over the line. Shoot the orange cores in its knees.',
  ]),

  'breach': line('danger', 86, 8000, [
    'Breach! Line {n}, {side}. Get guns on that gap.',
    'Wall is down, {side} section of line {n}. Plug it!',
    'They are through at the {side}. Shift fire, now.',
    'Breach, {side}. Somebody close that hole.',
  ]),

  'post.attack': line('warn', 76, 10000, [
    'They are on the command post at {name}. Get in the ring.',
    'Hostiles on the post. One of you standing in that ring stops them cold.',
    'Post at {name} is under attack. Fall back and clear it.',
  ]),
  'post.half': line('danger', 80, 9000, [
    'They have half the post at {name}. Get in there.',
    '{name} post is half gone. I need boots in the ring.',
    'Half the post is theirs. Drop what you are doing and clear it.',
  ]),
  'post.critical': line('danger', 88, 6000, [
    'We are losing {name}! Everybody to the post!',
    'Seconds left on the post. Get in the ring, now!',
    '{name} is about to fall. Get on that post!',
  ]),
  'post.clear': line('good', 38, 6000, [
    'Post is clear. Nice work.',
    'Ring is ours again. Back to the wall.',
    'Good. {name} stays ours.',
  ]),

  'line.lost': line('danger', 90, 15000, [
    '{name} is gone. Fall back to line {next}, {nextName}.',
    'We lost line {n}. Everybody west, to {nextName}.',
    'Line {n} has fallen. Break contact and re-form at {nextName}.',
  ]),
  'line.lost.last': line('danger', 91, 15000, [
    '{name} is gone. {nextName} is the last line. There is nothing behind it.',
    'Fall back to {nextName}. If that falls, we lose everything.',
    'Last line, all callsigns. {nextName}. We have no more ground to give.',
  ]),
  'line.retaken': line('good', 78, 12000, [
    '{name} is ours again. Front is line {n}.',
    'Line {n} retaken. That is how it is done.',
    'We have {name} back. Get walls up before they notice.',
  ]),
  'line.reclaim': line('info', 48, 6000, [
    'That is it, hold the ring at {name}. We can take it back.',
    'Retaking {name}. Stay on that post.',
    '{name} is coming back to us. Do not leave the ring.',
  ]),

  'boss.abbot.half': line('boss', 80, 9000, [
    'That ABBOT is half gone. Stay on it.',
    'ABBOT is burning. Keep hitting the rear core.',
  ]),
  'boss.abbot.low': line('boss', 82, 8000, [
    'ABBOT is nearly done. Finish it.',
    'One more push and that ABBOT is scrap.',
  ]),
  'boss.abbot.down': line('good', 92, 12000, [
    'ABBOT down! That is how you kill one.',
    'Scratch one ABBOT.',
    'Siege tank destroyed. Outstanding.',
  ]),

  'boss.cathedral.75': line('boss', 81, 9000, [
    'It feels that. Keep the fire on the knees.',
    'The CATHEDRAL is taking damage. Do not let up.',
  ]),
  'boss.cathedral.50': line('boss', 82, 9000, [
    'CATHEDRAL at half. Watch for what it drops on us.',
    'Halfway through it. Stay out from under its feet and keep shooting.',
  ]),
  'boss.cathedral.25': line('boss', 83, 9000, [
    'A quarter left. Everything you have, now.',
    'It is coming apart. Call in the lance. Call in anything.',
  ]),
  'boss.cathedral.10': line('boss', 89, 8000, [
    'It is nearly dead. Finish it!',
    'Almost there. Put it down!',
  ]),
  'boss.cathedral.knee': line('boss', 84, 10000, [
    'Knee core down. {Left} to go.',
    'That is a knee. {Left} left on it.',
    'It is limping. {Left} knee cores still lit.',
  ]),
  'boss.cathedral.heart': line('boss', 96, 15000, [
    'The knees are gone. Heart core, on the chest. Put everything into it!',
    'No knees left. Go for the heart!',
    'It is open! Everything into the chest core.',
  ]),
  'boss.cathedral.turret': line('boss', 56, 8000, [
    'Turret off. {Left} still firing.',
    'One of its guns is gone. {Left} left.',
  ]),
  'boss.cathedral.turrets': line('boss', 79, 10000, [
    'It has no turrets left. Close in and finish it.',
    'All four guns are off it. Now take it apart.',
  ]),
  'boss.cathedral.down': line('good', 97, 15000, [
    'It is down. The CATHEDRAL is down!',
    'I do not believe it. You killed the CATHEDRAL.',
    'Titan down. All callsigns, titan down!',
  ]),

  // Contraptions (server/modes/conquest/invasion/structures/kinds/): built by engineers, reported by whoever has to watch.
  'contraptions.fling': line('info', 40, 5000, [
    'I just saw one of them go over the wire. Backwards.',
    'Spring plate works. The engineers would like it noted that they said so.',
    'Contact is airborne. It does not have wings.',
  ]),
  'contraptions.splash': line('good', 44, 6000, ['Something large went into the river. It is still in the river.', 'That one cannot swim. None of them can.']),
  'contraptions.jam': line('warn', 52, 7000, ['There is a heavy standing on the spring plate. The plate has given up.', 'Spring plate is jammed. It was never rated for that.']),
  'contraptions.choke': line('warn', 58, 7000, [
    'The thresher is choked. That gap is open until it clears itself.',
    'Drum has stopped. Something in there was too big to chew. Watch the gap.',
  ]),
  'contraptions.swing': line('info', 46, 5000, ['Ball is loose. Do not stand in front of the crane.', 'Wrecking arm is swinging. It does not check who is there.']),
  'contraptions.topple': line('danger', 62, 7000, ['The crane is coming down. Get out from under it.', 'The crane has had enough. Clear the ground in front of it.']),
  'contraptions.throw': line('info', 40, 5000, ['Junk going out. That used to be one of theirs.', 'Trebuchet away. Mind the smaller pieces.']),
  'contraptions.empty': line('warn', 48, 12000, ['The trebuchet is out of junk. Break something close to it.', 'Nothing left to throw. It needs wrecks lying near it.']),
  'contraptions.sender': line('good', 50, 7000, ['One of them climbed onto the trebuchet. It has been returned to sender.', 'That was not scrap when it left. It will be when it lands.']),

  // The allied soldiers themselves (server/modes/conquest/invasion/allies/voice.js): short, and only while nothing else is waiting.
  'ally.heavy': ally('warn', 48, [
    '{unit} from the {side}. Rockets on it.',
    '{unit}, {side} side. Go for the weak spots.',
    'Armor. {unit} on the {side}.',
  ]),
  'ally.breach': ally('warn', 50, ['I am on the {side} breach. Nothing gets through.', 'Covering the hole on the {side} side.']),
  'ally.dry': ally('info', 40, ['I am dry. Going for ammo.', 'Out of magazines. Back in a moment.']),
  'ally.frag': ally('info', 42, ['Frag out.', 'Grenade, on the group.']),
  'ally.reload': ally('info', 41, ['Changing belts. Cover my side.', 'Reloading the machine gun.']),
  'ally.patched': ally('good', 40, ['Patched up. That holds again.', 'Wall is back to full.']),
  // Answers to one player.
  'ally.coming': answer('good', ['Stay down. I am coming to you.', 'I see you. Hold on.']),
  'ally.revived': answer('good', ['Got you up. Stay behind me.', 'You are good. Back on your feet.']),
  'ally.order.hold': answer('info', ['Moving to your mark.', 'Two of us, on your mark.']),
  'ally.order.all': answer('info', ['Everyone to that position. Moving.', 'Copy. We hold there.']),
  'ally.order.post': answer('info', ['Copy. All of us to the post.', 'On our way to the command post.']),
  'ally.order.follow': answer('info', ['Right behind you.', 'On you. Lead the way.']),
  'ally.order.stop': answer('info', ['Copy. Back to our positions.', 'Understood. Back on the line.']),
  'ally.order.focus': answer('warn', ['On your {unit}. All guns.', 'Marked. {unit} is next.']),
  'ally.none.medic': answer('warn', ['No medic near you. Find cover.', 'We have no medic close. Patch yourself up.']),
  'ally.none.ammo': answer('warn', ['Nobody here carries ammo. Try a crate.', 'No support close. Look for an ammo crate.']),
  'ally.none.repair': answer('warn', ['No engineer near you.', 'Our engineer is down. No repairs right now.']),

  // --- the extra `encore`: the endless mode and the doctrines ---
  'encore.ask': line('good', 90, 14000, [
    'That was twelve. It is won, and it is in the book. The house is asking for more. So: home, or ENCORE?',
    'Twelve of twelve. Nobody can take that back. The trucks are running. Or you stay for the ENCORE.',
  ]),
  'encore.go': line('warn', 88, 12000, [
    'You want to stay. Of course you do. I will tell the trucks. Wave thirteen has no paperwork.',
    'ENCORE it is. I had already taken my boots off. All callsigns, back on the wall.',
    'Staying. Understood. From here on nobody has written down what comes.',
  ]),
  'encore.wave': wave([
    'Wave {wave}. They have started to repeat themselves. They have also got better at it.',
    'Wave {wave}. I have run out of forms. Just hold.',
    'Here comes wave {wave}. We were supposed to be home by now.',
    'Wave {wave}, contact east. Same machines, worse mood.',
    'Wave {wave}. Somebody out there really likes this piece.',
  ]),
  'encore.held': line('good', 100, 30000, [
    'That is the last line. You were done at twelve and you made it to {wave}. Come home.',
    'Wave {wave}. Nobody asked for that much. Well held, all of you. Trucks are here.',
    'It ends at wave {wave}. The win stands. The coffee is cold. Come and get it.',
  ]),
  'doctrine.ask': line('info', 60, 9000, [
    'Command has sent three ideas. Pick one, or pick none and we do it the normal way.',
    'New doctrine from upstairs. Three cards. Read the second half before you vote.',
  ]),
  'doctrine.scrap': line('info', 58, 10000, [
    'SCRAP ECONOMY. No more bonus for being alive. If you want paying, walk out and fetch it.',
    'We are in the scrap trade now. The heavy ones leave a core. Bring a bag.',
  ]),
  'doctrine.glass': line('info', 58, 10000, [
    'GLASS CANNONS. The towers fire like mad and break like plates. Do not stand next to one.',
    'Keep the towers apart. When one goes, it takes the neighbours.',
  ]),
  'doctrine.laststand': line('warn', 58, 10000, [
    'LAST STAND. I have crossed out the keep. Every tower comes with extras. That is the deal.',
    'There is no line five. There is a line four and there is paperwork.',
  ]),
  'doctrine.openhouse': line('info', 58, 10000, [
    'OPEN HOUSE. The gates stay open and they all come down the middle. Decorate accordingly.',
    'One lane, half price. They know the door is open. So do we.',
  ]),
  'doctrine.night': line('info', 58, 10000, [
    'NIGHT SHIFT. They cannot see much. Neither can the towers. Whisper.',
    'Lights out. The machines are half blind, so let them come close.',
  ]),
  'doctrine.airmail': line('info', 58, 10000, [
    'AIR MAIL. Support costs half and flies twice as often. Towers cost extra. Mind the return address.',
    'The pilots are on overtime. Use them. Nobody can afford a turret.',
  ]),
  'doctrine.bricks': line('info', 58, 10000, [
    'BRICKLAYERS. Walls are cheap and up in a moment. Six guns a line, and not one more.',
    'Somebody found a lot of concrete. Nobody found any guns.',
  ]),
  'doctrine.breaks': line('info', 58, 10000, [
    'SHORT BREAKS. Better pay, sixteen seconds of peace. Eat standing.',
    'The money is good. The breaks are not. Build while you shoot.',
  ]),
  'doctrine.scorched': line('warn', 58, 10000, [
    'SCORCHED EARTH. Every post we leave goes up behind us. We are not coming back for it.',
    'There are charges under every post. When it falls, run. Then look.',
  ]),
  'doctrine.scorch': line('danger', 82, 5000, [
    'The post is mined. Four seconds. Get clear.',
    'Charges are live. West, now, and do not look round.',
  ]),
  'victory': line('good', 100, 30000, [
    'It is over. LONGWATCH holds. All callsigns, outstanding work.',
    'That was the last of them. {waves} waves, and the line is still ours.',
    'The Iron Choir has gone silent. LONGWATCH ACTUAL out.',
  ]),
  'defeat': line('danger', 100, 30000, [
    'All lines are gone. LONGWATCH ACTUAL, signing off.',
    'We made it to wave {wave}. You held longer than anyone could ask.',
    'LONGWATCH has fallen. Anyone who can hear this: get out.',
  ]),
});

const SLOT = /\{(\w+)\}/g;

/** The variants of `template` set that can be filled completely from `vars`. */
export function usableVariants(def, vars) {
  const out = [];
  def.lines.forEach((text, i) => {
    for (const match of text.matchAll(SLOT)) if (vars[match[1]] === undefined || vars[match[1]] === null || vars[match[1]] === '') return;
    out.push(i);
  });
  return out;
}

export function fillLine(text, vars) {
  return text.replace(SLOT, (_, key) => String(vars[key] ?? ''));
}
