// electronicPlus.js - HyperTech for Sandboxels
// Super Battery, Super Shock, HyperSensor, HyperPressurePlate, logic gates,
// HyperTransmitter and HyperReceiver.

// ---------------------------------------------------------------
// Shared state and helpers
// ---------------------------------------------------------------
var HYPER_CHARGE = 0.2;              // charge value the flood applies
var hyperChargedAt = new WeakMap();  // pixel -> tick it was last supercharged (not saved with the pixel)

var hyperTypes = {};         // flood sources: element key -> { isOn(pixel), seeds(pixel) } (null for the transmitter)
var hyperLogicTypes = {};    // logic gates: element key -> { single, fn, onColor, offColor }
var hyperDevices = [];       // flood sources seen this tick
var hyperLogicPixels = [];   // logic gates seen this tick
var hyperTransmitters = [];  // transmitters seen this tick
var hyperCrosses = [];       // cross sections seen this tick

function hyperPixelAt(x, y) {
    return (pixelMap[x] && pixelMap[x][y]) || null;
}

// The first pixel found from (x, y) in direction (dx, dy), going straight
// through any HyperCrossSection pixels on the way (they act as plain wire
// crossings). Returns null if there is nothing.
function hyperStep(x, y, dx, dy) {
    var nx = x + dx;
    var ny = y + dy;
    var q = hyperPixelAt(nx, ny);
    while (q && q.element === "hyper_cross") {
        nx += dx;
        ny += dy;
        q = hyperPixelAt(nx, ny);
    }
    return q;
}

// The existing pixels next to p (looking straight through cross sections)
function hyperNeighbors(p) {
    var found = [];
    for (var i = 0; i < adjacentCoords.length; i++) {
        var q = hyperStep(p.x, p.y, adjacentCoords[i][0], adjacentCoords[i][1]);
        if (q) found.push(q);
    }
    return found;
}

// One shared "already flooded" set per tick, so a network is flooded once
// per tick no matter how many sources feed it
var hyperFloodState = { tick: -1, visited: new Set() };
function hyperFloodVisited() {
    if (hyperFloodState.tick !== pixelTicks) {
        hyperFloodState.tick = pixelTicks;
        hyperFloodState.visited = new Set();
    }
    return hyperFloodState.visited;
}

// Charges every conductive pixel connected to the seed pixels.
// `visited` is an optional Set of pixel keys (y * 65536 + x) that are skipped.
function superChargeNetwork(seeds, visited) {
    visited = visited || new Set();
    var queue = [];

    for (var s = 0; s < seeds.length; s++) {
        var seed = seeds[s];
        if (!seed) continue;
        var seedKey = seed.y * 65536 + seed.x;
        if (visited.has(seedKey)) continue;
        visited.add(seedKey);
        queue.push(seed);
    }

    var head = 0;
    while (head < queue.length) {
        var current = queue[head++];

        var info = elements[current.element];
        if (!info) continue;

        var conductivity = info.conduct;
        if (info.superconductAt !== undefined && current.temp <= info.superconductAt) {
            conductivity = 1;
        }
        if (conductivity === undefined || conductivity <= 0) continue;

        // Maintain permanent charge
        current.charge = HYPER_CHARGE;
        current.chargeStart = pixelTicks;
        delete current.chargeCD;
        hyperChargedAt.set(current, pixelTicks);

        if (info.colorOn) {
            current.color = pixelColorPick(current);
        }

        // Add connected conductive neighbors (each pixel is queued at most once)
        for (var j = 0; j < adjacentCoords.length; j++) {
            // Straight through any cross sections: a path entering a cross
            // leaves on the opposite side, never sideways
            var next = hyperStep(current.x, current.y, adjacentCoords[j][0], adjacentCoords[j][1]);
            if (!next) continue;

            var nextKey = next.y * 65536 + next.x;
            if (visited.has(nextKey)) continue;

            var nextInfo = elements[next.element];
            if (!nextInfo) continue;

            // Respect electrical connection restrictions
            if (info.onlyConduct && info.onlyConduct.indexOf(next.element) === -1) continue;
            if (nextInfo.ignoreConduct && nextInfo.ignoreConduct.indexOf(current.element) !== -1) continue;

            var nextConduct = nextInfo.conduct;
            if (nextInfo.superconductAt !== undefined && next.temp <= nextInfo.superconductAt) {
                nextConduct = 1;
            }
            if (nextConduct === undefined || nextConduct <= 0) continue;

            visited.add(nextKey);
            queue.push(next);
        }
    }
}

// One collector for every HyperTech element (instead of one callback per kind)
runPerPixel(function(pixel) {
    var key = pixel.element;
    if (hyperTypes[key]) hyperDevices.push(pixel);
    else if (hyperLogicTypes[key]) hyperLogicPixels.push(pixel);
    else if (key === "hyper_transmitter") hyperTransmitters.push(pixel);
    else if (key === "hyper_cross") hyperCrosses.push(pixel);
});

// After every pixel has ticked, flood from each active source. This is
// registered first so the gates below see this tick's results.
runEveryTick(function() {
    var visited = hyperFloodVisited();
    for (var d = 0; d < hyperDevices.length; d++) {
        var dev = hyperDevices[d];
        if (dev.del) continue;
        var type = hyperTypes[dev.element];
        if (!type || !type.isOn(dev)) continue;

        // Never charge the source itself, only the network around it
        visited.add(dev.y * 65536 + dev.x);
        superChargeNetwork(type.seeds(dev), visited);
    }
    hyperDevices.length = 0;
});

// ---------------------------------------------------------------
// SuperBattery and SuperShock
// ---------------------------------------------------------------
elements.super_battery = {
    color: ["#22d3ee", "#16a6c5", "#0b7895"],
    name: "SuperBattery",
    behavior: behaviors.WALL,

    tick: function(pixel) {
        doDefaults(pixel);
    },

    category: "hypertech",
    state: "solid",
    movable: false,
    density: 4449.5,
    hardness: 0.8,

    tempHigh: 1455.5,
    stateHigh: ["molten_steel", "n_explosion", "acid_gas"],
    breakInto: ["metal_scrap", "acid"],

    desc: "Provides continuous electricity to connected conductive networks."
};

// The battery floods its neighbors every tick (see the shared flood above)
hyperTypes.super_battery = {
    isOn: function() { return true; },
    seeds: hyperNeighbors
};

// Shared per-tick record so a big brush doesn't flood the same network repeatedly
var superShockState = { tick: -1, visited: new Set() };

elements.supershock = {
    color: "#3b82f6",
    name: "SuperShock",
    tool: function(pixel) {
        if (superShockState.tick !== pixelTicks) {
            superShockState.tick = pixelTicks;
            superShockState.visited = new Set();
        }
        superChargeNetwork([pixel], superShockState.visited);
    },
    category: "hypertech",
    excludeRandom: true,
    desc: "Use on pixels to charge the entire connected conductive network."
};

// ---------------------------------------------------------------
// HyperSensor and HyperPressurePlate
// Copies of the vanilla sensor / pressure plate. While one is
// triggered, the whole connected network is charged the way a
// Super Battery does it.
// ---------------------------------------------------------------
function makeHyperVariant(baseKey, newKey, displayName, color, type) {
    var base = elements[baseKey];
    if (!base) {
        console.warn("electronicPlus: base element '" + baseKey + "' not found, skipping " + displayName);
        return null;
    }
    var copy = Object.assign({}, base);
    delete copy.id;           // let the game assign a fresh id
    delete copy.colorObject;  // let the game rebuild it from the new color
    copy.name = displayName;
    copy.category = "hypertech";
    copy.color = color;
    elements[newKey] = copy;
    hyperTypes[newKey] = type;
    return copy;
}

// HyperSensor: same detection logic as the vanilla sensor, but instead of
// charging itself it flags pixel.hyperOn, and the shared flood does the output.
var hyperSensor = makeHyperVariant("sensor", "hyper_sensor", "HyperSensor", "#38bdf8", {
    isOn: function(p) { return !!p.hyperOn; },
    seeds: hyperNeighbors
});
if (hyperSensor) {
    hyperSensor.tick = function(pixel) {
        var on = false;
        var ignoreList = (elements.sensor && elements.sensor.ignore) || [];
        for (var i = 0; i < adjacentCoords.length; i++) {
            var coords = adjacentCoords[i];
            var x = pixel.x + coords[0];
            var y = pixel.y + coords[1];
            if (!isEmpty(x,y,true)) {
                var sensed = pixelMap[x][y];
                if (pixel.sense && sensed.element !== pixel.sense && pixel.sense.split(",").indexOf(sensed.element) === -1
                    && (!sensed.con || (sensed.con.element !== pixel.sense && pixel.sense.split(",").indexOf(sensed.con.element) === -1))) continue;
                if (sensed.element === "pulse" && Math.floor(pixel.temp) !== Math.floor(sensed.temp)) continue;
                var chargedAt = hyperChargedAt.get(sensed);
                var chargedByUs = chargedAt !== undefined && pixelTicks - chargedAt <= 2;
                if (((!sensed.charge && !sensed.chargeCD) || chargedByUs) && (sensed.con || ((elements[sensed.element].movable || pixel.sense || sensed.element === "pulse") && ignoreList.indexOf(sensed.element) === -1))) {
                    on = true;
                    break;
                }
            }
        }
        pixel.hyperOn = on;
        doDefaults(pixel);
    };
}

// HyperPressurePlate: same logic as the vanilla plate (pixel.on is set
// while something rests on it), minus the single-pixel shocks. Outputs
// go to the same three sides as vanilla: below, right and left.
var hyperPlate = makeHyperVariant("pressure_plate", "hyper_pressure_plate", "HyperPressurePlate", "#0ea5e9", {
    isOn: function(p) { return !!p.on; },
    // Outputs only below, right and left; never to the pixel on top
    // (a gate resting on the plate is what presses it, so it must not read it back)
    // (dx, dy) is the direction from the plate towards the pixel being fed
    feeds: function(p, dx, dy) {
        return (dx === 0 && dy === 1) || (dy === 0 && (dx === 1 || dx === -1));
    },
    seeds: function(p) {
        var found = [];
        var below = hyperStep(p.x, p.y, 0, 1);
        var right = hyperStep(p.x, p.y, 1, 0);
        var left = hyperStep(p.x, p.y, -1, 0);
        if (below) found.push(below);
        if (right) found.push(right);
        if (left) found.push(left);
        return found;
    }
});
if (hyperPlate) {
    hyperPlate.tick = function(pixel) {
        if (!isEmpty(pixel.x, pixel.y-1, true)) {
            var above = pixelMap[pixel.x][pixel.y-1];
            if (pixel.min && elements[above.element].density < pixel.min) {}
            else if ((above.element !== "pressure_plate" && above.element !== "hyper_pressure_plate") || above.on) {
                pixel.on = true;
            }
        }
        else if (pixel.on) {
            pixel.on = false;
        }
        tryMove(pixel, pixel.x, pixel.y+1);
        doDefaults(pixel);
    };
}

// ---------------------------------------------------------------
// HyperTech logic gates (HyperInverter, HyperAnd, HyperOr, ...)
// Gates are not conductive, so charge never passes through them.
//
// Output direction: chosen with the direction prompt when selecting the gate
//   (pixel.dir). Like the Pusher, a gate also copies pixel.r into pixel.dir
//   the first time it ticks. Directions are turned into coordinates with the
//   game's own directionToCoords().
// Inputs: the three sides other than the output. A side only counts as an
//   input if there is a piece of wire (a conductive pixel), a HyperTech
//   source, or a gate pointing at this gate on it. Other sides are ignored.
//   No input on any side -> the gate is off.
// HyperInverter: one input, on the side opposite the output.
// Gates pointing straight at each other pass a logical signal (one tick per gate).
// ---------------------------------------------------------------
var HYPER_DIR_FALLBACK = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // only used if directionToCoords is missing
var HYPER_ARROWS = { "1,0": "\u2192", "0,1": "\u2193", "-1,0": "\u2190", "0,-1": "\u2191" };

// Same handling as the Pusher: pixel.r -> pixel.dir (kept once set)
function hyperSyncDir(pixel) {
    if (pixel.r !== undefined) {
        if (pixel.dir === undefined) pixel.dir = pixel.r;
        delete pixel.r;
    }
}

function hyperDirCoords(pixel) {
    var dir = Number(pixel.dir !== undefined ? pixel.dir : pixel.r);
    if (!isFinite(dir)) dir = 0;
    if (typeof directionToCoords === "function") {
        var c = directionToCoords(dir);
        if (c) return c;
    }
    return HYPER_DIR_FALLBACK[((Math.round(dir) % 4) + 4) % 4];
}

function hyperShade(hex, factor) {
    hex = hex.replace("#", "");
    var r = Math.round(parseInt(hex.substring(0, 2), 16) * factor);
    var g = Math.round(parseInt(hex.substring(2, 4), 16) * factor);
    var b = Math.round(parseInt(hex.substring(4, 6), 16) * factor);
    return "rgb(" + r + "," + g + "," + b + ")";
}

// Is this pixel "charged" as seen by a gate?
//  - HyperTech sources report their own state (battery: always on, receiver: its channel, ...)
//  - gates report the state they had before this update
//  - anything else: vanilla charge, or supercharged within the last tick
function hyperIsCharged(p) {
    if (!p) return false;
    var source = hyperTypes[p.element];
    if (source) return !!source.isOn(p);
    if (hyperLogicTypes[p.element]) return !!p.hyperOn;
    var chargedAt = hyperChargedAt.get(p);
    return !!p.charge || (chargedAt !== undefined && pixelTicks - chargedAt <= 1);
}

// "A piece of wire": a conductive pixel (or superconducting at its temperature)
function hyperIsWire(p) {
    var info = elements[p.element];
    if (!info) return false;
    if (info.conduct > 0) return true;
    return info.superconductAt !== undefined && p.temp <= info.superconductAt;
}

// Does a HyperTech source output to the gate's position? (sources without a
// `feeds` function, like the battery, output to every side)
function hyperSourceFeeds(source, gate) {
    var type = hyperTypes[source.element];
    return !type.feeds || type.feeds(source, Math.sign(gate.x - source.x), Math.sign(gate.y - source.y));
}

// Does this neighbor count as an input for `gate`?
function hyperIsLogicInput(p, gate) {
    if (!p) return false;
    if (hyperTypes[p.element]) return hyperSourceFeeds(p, gate);   // battery, sensor, plate, receiver
    if (hyperLogicTypes[p.element]) {
        // another gate counts only if it points straight at this one
        var d = hyperDirCoords(p);
        return hyperStep(p.x, p.y, d[0], d[1]) === gate;
    }
    return hyperIsWire(p);
}

// single = true: one input on the back side (inverter); otherwise up to three inputs
function makeHyperLogic(key, name, hex, single, fn, desc) {
    hyperLogicTypes[key] = {
        single: single,
        fn: fn,
        onColor: hyperShade(hex, 1),
        offColor: hyperShade(hex, 0.35)
    };
    elements[key] = {
        color: hex,
        name: name,
        behavior: behaviors.WALL,
        tick: function(pixel) {
            doDefaults(pixel);
            hyperSyncDir(pixel);
        },
        rotatable: true,

        onSelect: function(element) {
            if (typeof promptDir !== "function") return;
            var title = elements[element].name || element;
            if (typeof elemTitleCase === "function") title = elemTitleCase(title);
            promptDir("Choose an output direction for this logic gate.", function(r) {
                if (isNaN(r)) return;
                currentElementProp = { dir: r };
            }, title);
        },

        hoverStat: function(pixel) {
            return HYPER_ARROWS[hyperDirCoords(pixel).join(",")] || "?";
        },

        category: "hypertech",
        state: "solid",
        movable: false,
        density: 4449.5,
        hardness: 0.8,
        tempHigh: 1455.5,
        stateHigh: ["molten_steel", "explosion", "acid_gas"],
        breakInto: ["metal_scrap", "acid"],
        desc: desc
    };
}

var HYPER_GATE_NOTE = " Choose the output direction in the direction prompt. Inputs are the other three sides; a side only counts if it has wire, a HyperTech part, or a gate pointing at it.";

makeHyperLogic("hyper_inverter", "HyperInverter", "#f59e0b", true,
    function(v) { return !v[0]; },
    "NOT gate. One input on the side opposite the output. Outputs supercharge while the input is uncharged. Choose the output direction in the direction prompt.");
makeHyperLogic("hyper_and", "HyperAnd", "#22c55e", false,
    function(v) { return v.every(Boolean); },
    "AND gate: on when every connected input is charged." + HYPER_GATE_NOTE);
makeHyperLogic("hyper_or", "HyperOr", "#3b82f6", false,
    function(v) { return v.some(Boolean); },
    "OR gate: on when any connected input is charged." + HYPER_GATE_NOTE);
makeHyperLogic("hyper_nand", "HyperNand", "#ef4444", false,
    function(v) { return !v.every(Boolean); },
    "NAND gate: off only when every connected input is charged." + HYPER_GATE_NOTE);
makeHyperLogic("hyper_nor", "HyperNor", "#a855f7", false,
    function(v) { return !v.some(Boolean); },
    "NOR gate: on only when no connected input is charged." + HYPER_GATE_NOTE);
makeHyperLogic("hyper_xor", "HyperXor", "#ec4899", false,
    function(v) { return v.filter(Boolean).length % 2 === 1; },
    "XOR gate: on when an odd number of connected inputs are charged." + HYPER_GATE_NOTE);
makeHyperLogic("hyper_xnor", "HyperXnor", "#14b8a6", false,
    function(v) { return v.filter(Boolean).length % 2 === 0; },
    "XNOR gate: on when an even number of connected inputs are charged." + HYPER_GATE_NOTE);

// Evaluate gates after the sources have flooded this tick
runEveryTick(function() {
    var count = hyperLogicPixels.length;
    if (count > 0) {
        var nextOn = new Array(count);   // true / false, or null for a gate to skip
        var nextDir = new Array(count);

        // Phase 1: work out every gate's next state from the CURRENT states,
        // so gate order doesn't matter
        for (var n = 0; n < count; n++) {
            var gate = hyperLogicPixels[n];
            var type = gate.del ? null : hyperLogicTypes[gate.element];
            if (!type) { nextOn[n] = null; continue; }

            var d = hyperDirCoords(gate);
            nextDir[n] = d;
            var shouldBeOn;

            var back = hyperStep(gate.x, gate.y, -d[0], -d[1]);

            if (type.single) {
                // Inverter: the only input is opposite the output
                var inValue;
                if (back && hyperLogicTypes[back.element]) {
                    inValue = hyperIsLogicInput(back, gate) && hyperIsCharged(back);
                } else if (back && hyperTypes[back.element] && !hyperSourceFeeds(back, gate)) {
                    inValue = false;   // a source that doesn't output to this side
                } else {
                    inValue = hyperIsCharged(back);
                }
                shouldBeOn = !!type.fn([inValue]);
            } else {
                // Back side, then the two sides: only sides with an input count
                var values = [];
                var sideA = hyperStep(gate.x, gate.y, d[1], -d[0]);
                var sideB = hyperStep(gate.x, gate.y, -d[1], d[0]);
                if (hyperIsLogicInput(back, gate)) values.push(hyperIsCharged(back));
                if (hyperIsLogicInput(sideA, gate)) values.push(hyperIsCharged(sideA));
                if (hyperIsLogicInput(sideB, gate)) values.push(hyperIsCharged(sideB));
                shouldBeOn = values.length > 0 && !!type.fn(values);
            }
            nextOn[n] = shouldBeOn;
        }

        // Phase 2: apply the new states and drive the outputs
        var visited = hyperFloodVisited();
        for (var m = 0; m < count; m++) {
            if (nextOn[m] === null) continue;
            var g = hyperLogicPixels[m];
            var on = nextOn[m];

            if (g.hyperOn !== on) {
                g.hyperOn = on;
                var t = hyperLogicTypes[g.element];
                g.color = on ? t.onColor : t.offColor;
            }

            if (on) {
                var dd = nextDir[m];
                var output = hyperStep(g.x, g.y, dd[0], dd[1]);
                // A gate on the output side reads this gate's state directly;
                // anything else gets the normal supercharge flood
                if (output && !hyperLogicTypes[output.element]) {
                    superChargeNetwork([output], visited);
                }
            }
        }
    }
    hyperLogicPixels.length = 0;
});

// ---------------------------------------------------------------
// HyperCrossSection: a wire crossing. A copy of the vanilla wire that is not
// conductive on its own; instead charge goes straight through it:
// left <-> right and up <-> down. The two paths never touch each other.
//  - Supercharge floods pass straight through (see hyperStep).
//  - Vanilla charge is relayed across at the end of each tick (one tick of delay).
// Several cross sections in a row work as one longer crossing.
// ---------------------------------------------------------------
var hyperCross = makeHyperVariant("wire", "hyper_cross", "HyperCrossSection", "#94a3b8", null);
if (hyperCross) {
    delete hyperCross.conduct;   // vanilla electricity must not spread through it sideways
    hyperCross.tick = function(pixel) {
        doDefaults(pixel);
    };
    hyperCross.desc = "Wire crossing: charge passes straight through (left-right and up-down). The two paths are insulated from each other.";
}

// Relay vanilla charge across each cross section, per direction
runEveryTick(function() {
    var count = hyperCrosses.length;
    if (count > 0) {
        var targets = [];
        var amounts = [];

        // Read first, apply after, so a charge can't hop several crossings in one tick
        for (var n = 0; n < count; n++) {
            var c = hyperCrosses[n];
            if (c.del) continue;
            for (var i = 0; i < adjacentCoords.length; i++) {
                var dx = adjacentCoords[i][0];
                var dy = adjacentCoords[i][1];
                var src = hyperStep(c.x, c.y, -dx, -dy);
                if (!src || !src.charge || !hyperIsWire(src)) continue;
                var dst = hyperStep(c.x, c.y, dx, dy);
                if (!dst || dst.charge || dst.chargeCD || !hyperIsWire(dst)) continue;
                targets.push(dst);
                amounts.push(src.charge);
            }
        }

        for (var k = 0; k < targets.length; k++) {
            if (!targets[k].charge) targets[k].charge = amounts[k];
        }
    }
    hyperCrosses.length = 0;
});

// ---------------------------------------------------------------
// HyperTransmitter and HyperReceiver
// Copies of Portal In and Portal Out (so they keep their normal portal
// behavior and the 'channel' property). The transmitter has its own copy of
// the Portal In tick so that it teleports pixels to HyperReceivers. When a
// HyperTransmitter receives charge, every HyperReceiver on the same channel
// acts like a Super Battery.
// ---------------------------------------------------------------
var hyperChannelCache = { tick: -1, active: {} };

function hyperChannelKey(p) {
    return String(Number(p.channel) || 0);
}

// Channels that have a charged HyperTransmitter this tick (computed once per tick)
function hyperActiveChannels() {
    if (hyperChannelCache.tick !== pixelTicks) {
        var active = {};
        for (var i = 0; i < hyperTransmitters.length; i++) {
            var tx = hyperTransmitters[i];
            if (!tx.del && hyperIsCharged(tx)) active[hyperChannelKey(tx)] = true;
        }
        hyperChannelCache.tick = pixelTicks;
        hyperChannelCache.active = active;
    }
    return hyperChannelCache.active;
}

var hyperTransmitter = makeHyperVariant("portal_in", "hyper_transmitter", "HyperTransmitter", "#c026d3", null);
if (hyperTransmitter) {
    // Same pixel-teleporting logic as the vanilla Portal In tick, except it
    // looks for HyperReceivers (vanilla matches elements.portal_out.id, so a
    // plain copy would never link to a HyperReceiver). Receivers can't be
    // charged, so the vanilla "teleport electricity" hand-off is left out:
    // charge reaches receivers through the supercharge link instead.
    hyperTransmitter.tick = function(pixel) {
        let tempkey = "hyper_receiver";
        if (!ticktemp[tempkey]) ticktemp[tempkey] = {};
        let channel = parseInt(pixel.channel) || 0;
        if (!ticktemp[tempkey][channel]) {
            ticktemp[tempkey][channel] = currentPixels.filter((p) => {
                return elements[p.element].id === elements.hyper_receiver.id && (
                    isEmpty(p.x,p.y+1) || isEmpty(p.x,p.y-1) ||
                    isEmpty(p.x+1,p.y) || isEmpty(p.x-1,p.y)
                ) &&
                    (parseInt(p.channel) || 0) === parseInt(channel)
            });
        }
        if (ticktemp[tempkey][channel].length) {
            shuffleArray(squareCoordsShuffle);
            let r;
            for (var i = 0; i < squareCoordsShuffle.length; i++) {
                var coord = squareCoordsShuffle[i];
                var x = pixel.x+coord[0];
                var y = pixel.y+coord[1];
                if (!isEmpty(x,y,true) && elements[pixelMap[x][y].element].movable &&
                    elements.portal_in.ignore.indexOf(pixelMap[x][y].element) === -1) {
                    r = pixelMap[x][y];
                    break;
                }
            }
            if (r !== undefined) {
                let portal_out = choose(ticktemp[tempkey][channel]);
                if (portal_out.del) return;
                shuffleArray(squareCoordsShuffle);
                for (var j = 0; j < squareCoordsShuffle.length; j++) {
                    var coord2 = squareCoordsShuffle[j];
                    var x2 = portal_out.x+coord2[0];
                    var y2 = portal_out.y+coord2[1];
                    if (isEmpty(x2,y2)) {
                        if (r.drag) {
                            r.drag = false;
                            tryMove(r,x2,y2);
                            r.drag = true;
                        }
                        else {
                            tryMove(r,x2,y2);
                        }
                        break;
                    }
                }
            }
        }
        doElectricity(pixel);
    };
}

var hyperReceiver = makeHyperVariant("portal_out", "hyper_receiver", "HyperReceiver", "#6366f1", {
    isOn: function(p) { return !!hyperActiveChannels()[hyperChannelKey(p)]; },
    seeds: hyperNeighbors
});
if (hyperReceiver) {
    delete hyperReceiver.conduct; // not conductive: charge can't pass through or into it
    hyperReceiver.tick = function(pixel) {
        doDefaults(pixel);
    };
}

// Registered last, so it clears the list after the receivers and gates have used it
runEveryTick(function() {
    hyperTransmitters.length = 0;
});
