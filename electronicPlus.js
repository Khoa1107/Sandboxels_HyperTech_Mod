// electronicPlus.js - HyperTech for Sandboxels
// Super Battery, Super Shock, HyperSensor, HyperPressurePlate, logic gates,
// HyperTransmitter and HyperReceiver.

// ---------------------------------------------------------------
// Shared state and helpers
// ---------------------------------------------------------------
var HYPER_CHARGE = 0.2;              // charge value the flood applies
// When a pixel stops being supercharged (its source turned off or went away),
// switch its charge off in that same tick instead of letting vanilla electricity
// fade it out. Set to false to get the old behavior back.
var HYPER_CLEAR_ON_OFF = true;
var hyperFloodedList = [];           // pixels supercharged since the last end-of-tick cleanup
var hyperChargedAt = new WeakMap();  // pixel -> tick it was last supercharged by anything (not saved with the pixel)
var hyperDeviceAt = new WeakMap();   // pixel -> tick it was last flooded by the source pass (just before gates read)
var hyperLateAt = new WeakMap();     // pixel -> tick it was last flooded by a gate output or the tool (read one tick later)
var hyperToolAt = new WeakMap();     // pixel -> tick it was last flooded by the SuperShock tool
var hyperFloodPhase = 0;             // 1 = source pass running, 2 = SuperShock tool, 0 = gate outputs
// How many times per tick the gates may re-evaluate to let signals travel through
// chains of gates and feedback loops (only HyperDelay adds a tick). 1 = one tick per gate.
var HYPER_SETTLE_PASSES = 8;   // default; the "Logic Simulation Depth" setting overrides it when betterSettings.js is enabled
var hyperDepthSetting = null;  // the setting object, once it has been registered (see the end of the file)

// The number of passes to use this tick: the setting if there is one, else the default,
// always a whole number from 1 to 64
function hyperSettlePasses() {
    var value = hyperDepthSetting ? Number(hyperDepthSetting.value) : NaN;
    if (!isFinite(value)) value = HYPER_SETTLE_PASSES;
    return Math.min(64, Math.max(1, Math.floor(value)));
}
var hyperLateWindow = 1;             // how many ticks old a gate-output flood may be and still count as charged
var hyperGateFlooded = [];           // pixels flooded by gate outputs during this tick's settling

var hyperTypes = {};         // flood sources: element key -> { isOn(pixel), seeds(pixel) } (null for the transmitter)
var hyperLogicTypes = {};    // logic gates: element key -> { single, fn, onColor, offColor }
var hyperDevices = [];       // flood sources seen this tick
var hyperLogicPixels = [];   // logic gates seen this tick
var hyperTransmitters = [];  // transmitters seen this tick
var hyperRouterPixels = [];  // cross / L / T sections seen this tick
var hyperRouters = {};       // routing pieces: element key -> { exits(pixel, dx, dy) }
var hyperCandidates = [];    // scratch list used by the flood
var hyperOutScratch = [];    // scratch list used for gate outputs
var hyperSideScratch = [];   // scratch lists used when a gate reads an input side
var hyperSideArrivals = [];

// Runs a hook so that an error inside this mod is logged (a few times) instead
// of stopping the game's tick loop
var hyperErrorCount = 0;
function hyperSafe(label, fn) {
    return function() {
        try {
            return fn.apply(this, arguments);
        } catch (err) {
            if (hyperErrorCount < 5) {
                hyperErrorCount++;
                console.error("electronicPlus (" + label + "):", err);
            }
        }
    };
}

function hyperPixelAt(x, y) {
    return (pixelMap[x] && pixelMap[x][y]) || null;
}

function hyperDirIndex(dx, dy) {
    return dx === 1 ? 0 : (dy === 1 ? 1 : (dx === -1 ? 2 : 3));
}

// Routing pieces (HyperCrossSection, HyperLSection, HyperTSection) are
// pass-through pixels that send a path on to another side. Starting next to
// (x, y) and heading in direction (dx, dy), this follows the path through any
// routing pieces and pushes every ordinary pixel it ends at onto `out`.
// If `arrivals` is given, the direction of the last step (dx, dy) is pushed
// to it for each pixel found. A piece entered from a closed side blocks the path.
function hyperRouteInto(x, y, dx, dy, out, arrivals) {
    var first = hyperPixelAt(x + dx, y + dy);
    if (!first) return;
    if (!hyperRouters[first.element]) {
        out.push(first);
        if (arrivals) arrivals.push(dx, dy);
        return;
    }

    var seen = new Set();
    var stack = [first, dx, dy];
    while (stack.length > 0) {
        var hdy = stack.pop();
        var hdx = stack.pop();
        var router = stack.pop();

        var routeKey = (router.y * 65536 + router.x) * 4 + hyperDirIndex(hdx, hdy);
        if (seen.has(routeKey)) continue;
        seen.add(routeKey);

        var exits = hyperRouters[router.element].exits(router, hdx, hdy);
        for (var e = 0; e < exits.length; e++) {
            var ex = exits[e][0];
            var ey = exits[e][1];
            var q = hyperPixelAt(router.x + ex, router.y + ey);
            if (!q) continue;
            if (hyperRouters[q.element]) {
                stack.push(q, ex, ey);
            } else {
                out.push(q);
                if (arrivals) arrivals.push(ex, ey);
            }
        }
    }
}

// The existing pixels next to p (following paths through routing pieces)
function hyperNeighbors(p) {
    var found = [];
    for (var i = 0; i < adjacentCoords.length; i++) {
        hyperRouteInto(p.x, p.y, adjacentCoords[i][0], adjacentCoords[i][1], found);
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
function superChargeNetwork(seeds, visited, record) {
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
        if (HYPER_CLEAR_ON_OFF) hyperFloodedList.push(current);
        (hyperFloodPhase === 1 ? hyperDeviceAt : (hyperFloodPhase === 2 ? hyperToolAt : hyperLateAt)).set(current, pixelTicks);
        if (record) record.push(current);

        if (info.colorOn) {
            current.color = pixelColorPick(current);
        }

        // Add connected conductive neighbors (each pixel is queued at most once),
        // following paths through cross / L / T sections
        hyperCandidates.length = 0;
        for (var j = 0; j < adjacentCoords.length; j++) {
            var jx = adjacentCoords[j][0];
            var jy = adjacentCoords[j][1];
            var q = hyperPixelAt(current.x + jx, current.y + jy);
            if (!q) continue;
            if (hyperRouters[q.element]) hyperRouteInto(current.x, current.y, jx, jy, hyperCandidates);
            else hyperCandidates.push(q);   // common case: a plain neighbor
        }
        for (var c = 0; c < hyperCandidates.length; c++) {
            var next = hyperCandidates[c];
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

// Floods from one source if it is on
function hyperFloodFrom(dev, visited) {
    var type = hyperTypes[dev.element];
    if (!type || !type.isOn(dev)) return;

    // Never charge the source itself, only the network around it
    visited.add(dev.y * 65536 + dev.x);
    superChargeNetwork(type.seeds(dev), visited);
}

// One collector for every HyperTech element (instead of one callback per kind)
runPerPixel(hyperSafe("collect", function(pixel) {
    var key = pixel.element;
    if (hyperTypes[key]) hyperDevices.push(pixel);
    else if (hyperLogicTypes[key]) hyperLogicPixels.push(pixel);
    else if (key === "hyper_transmitter") hyperTransmitters.push(pixel);
    else if (hyperRouters[key]) hyperRouterPixels.push(pixel);
}));

// After every pixel has ticked, flood from each active source. This is
// registered first so the gates below see this tick's results.
runEveryTick(hyperSafe("sources", function() {
    var visited = hyperFloodVisited();
    var receivers = null;

    hyperFloodPhase = 1;
    try {
        for (var d = 0; d < hyperDevices.length; d++) {
            var dev = hyperDevices[d];
            if (dev.del) continue;

            // Receivers depend on the transmitters' state, so they go after everything else
            // (the loop below)
            if (dev.element === "hyper_receiver") {
                (receivers || (receivers = [])).push(dev);
                continue;
            }
            hyperFloodFrom(dev, visited);
        }
        if (receivers) {
            // A receiver's flood can charge a transmitter on another channel, so
            // keep going in rounds until no new channel switches on. Each round
            // only needs this tick's state, so turning off is as fast as turning on.
            var done = new Array(receivers.length);
            var progress = true;
            while (progress) {
                progress = false;
                hyperChannelCache.tick = -1;                 // recompute the active channels
                var active = hyperActiveChannels();
                for (var r = 0; r < receivers.length; r++) {
                    if (done[r] || !active[hyperChannelKey(receivers[r])]) continue;
                    done[r] = true;
                    hyperFloodFrom(receivers[r], visited);
                    progress = true;
                }
            }
        }
    } finally {
        hyperFloodPhase = 0;
        hyperDevices.length = 0;
    }
}));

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
        hyperFloodPhase = 2;
        try {
            superChargeNetwork([pixel], superShockState.visited);
        } finally {
            hyperFloodPhase = 0;
        }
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
    hyperSensor.tick = hyperSafe("sensor", function(pixel) {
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
    });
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
        hyperRouteInto(p.x, p.y, 0, 1, found);    // below
        hyperRouteInto(p.x, p.y, 1, 0, found);    // right
        hyperRouteInto(p.x, p.y, -1, 0, found);   // left
        return found;
    }
});
if (hyperPlate) {
    hyperPlate.tick = hyperSafe("plate", function(pixel) {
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
    });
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
//  - anything else, using when it was last supercharged:
//      by the source pass this tick -> charged (the sources flood just before gates read);
//      by a gate output or the tool within the last tick -> charged (those floods
//      happen after, or before, the gates read, so they arrive one tick later);
//      supercharged by us a tick or two ago but not now -> off, even if some
//      vanilla charge is left over, so turning off is as fast as turning on;
//      otherwise the pixel's vanilla charge.
function hyperIsCharged(p) {
    if (!p) return false;
    var source = hyperTypes[p.element];
    if (source) return !!source.isOn(p);
    if (hyperLogicTypes[p.element]) return !!p.hyperOn;

    if (hyperDeviceAt.get(p) === pixelTicks) return true;
    var toolAt = hyperToolAt.get(p);
    if (toolAt !== undefined && pixelTicks - toolAt <= 1) return true;
    var lateAt = hyperLateAt.get(p);
    if (lateAt !== undefined && pixelTicks - lateAt <= hyperLateWindow) return true;
    var chargedAt = hyperChargedAt.get(p);
    if (chargedAt !== undefined && pixelTicks - chargedAt <= 2) return false;
    return !!p.charge;
}

// "A piece of wire": a conductive pixel (or superconducting at its temperature)
function hyperIsWire(p) {
    var info = elements[p.element];
    if (!info) return false;
    if (info.conduct > 0) return true;
    return info.superconductAt !== undefined && p.temp <= info.superconductAt;
}

// Reads one side of a gate. (dx, dy) points from the gate out through that
// side; paths through cross / L / T sections are followed.
// Returns -1 if nothing there counts as an input, 0 if an input is uncharged,
// 1 if an input is charged (any charged input on that side wins).
// loose = true (inverter) also lets any other pixel count, by its charge.
function hyperReadSide(gate, dx, dy, loose) {
    hyperSideScratch.length = 0;
    hyperSideArrivals.length = 0;
    hyperRouteInto(gate.x, gate.y, dx, dy, hyperSideScratch, hyperSideArrivals);

    var state = -1;
    for (var i = 0; i < hyperSideScratch.length; i++) {
        var p = hyperSideScratch[i];
        var ax = hyperSideArrivals[2 * i];   // direction the path was travelling when it reached p
        var ay = hyperSideArrivals[2 * i + 1];
        var counts;

        var source = hyperTypes[p.element];
        if (source) {
            // a HyperTech source counts if it outputs towards the gate (-ax, -ay is the side it faces)
            counts = !source.feeds || source.feeds(p, -ax, -ay);
        } else if (hyperLogicTypes[p.element]) {
            // another gate counts only if its output points back along the path
            var pd = hyperDirCoords(p);
            counts = pd[0] === -ax && pd[1] === -ay;
        } else {
            counts = loose || hyperIsWire(p);
        }
        if (!counts) continue;

        if (state < 0) state = 0;
        if (hyperIsCharged(p)) state = 1;
    }
    return state;
}

// Shared by everything that can be rotated: choose a direction when selecting it
function hyperOnSelectDirection(element) {
    if (typeof promptDir !== "function") return;
    var title = elements[element].name || element;
    if (typeof elemTitleCase === "function") title = elemTitleCase(title);
    var text = hyperLogicTypes[element]
        ? "Choose an output direction for this logic gate."
        : "Choose an orientation for this piece.";
    promptDir(text, function(r) {
        if (isNaN(r)) return;
        currentElementProp = { dir: r };
    }, title);
}

// single = true: one input on the back side (inverter, delay); otherwise up to three inputs
// delay = true: the output follows the input one tick later (needs single = true)
function makeHyperLogic(key, name, hex, single, fn, desc, delay) {
    hyperLogicTypes[key] = {
        single: single,
        delay: !!delay,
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

        onSelect: hyperOnSelectDirection,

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
makeHyperLogic("hyper_delay", "HyperDelay", "#f97316", true,
    function(v) { return v[0]; },
    "Delay gate. One input on the side opposite the output; a charged input makes the output supercharge one tick later. Choose the output direction in the direction prompt.",
    true);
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

// ---------------------------------------------------------------
// Gate pass: runs after the sources have flooded this tick.
//
// Gates settle within the tick: every pass re-reads all inputs, switches the
// gates that changed and floods their outputs again, and this repeats until
// nothing changes (at most "Logic Simulation Depth" times, default 8). So a signal passes
// through any number of ordinary gates in the same tick, and HyperDelay is the
// only thing that adds a tick, which is what lets a loop like
// "delay -> AND -> back into the delay" hold steady.
// A loop with no delay in it can't settle (a NOT gate feeding itself, say); it
// falls back to one tick per gate for that tick, so it just blinks.
// ---------------------------------------------------------------

// Reads every gate's inputs and returns the states the gates would switch to.
// `state` holds each gate's current output (published as gate.hyperOn so gates
// pointing at each other can read it). For a delay gate `inputs[i]` receives the
// input it has seen (its output next tick); its own output never changes during a tick.
function hyperEvaluateGates(gates, types, dirs, state, inputs) {
    var next = new Array(gates.length);
    for (var i = 0; i < gates.length; i++) {
        var gate = gates[i];
        var type = types[i];
        var d = dirs[i];
        var shouldBeOn;

        if (type.single) {
            // Inverter / delay: the only input is opposite the output
            var inValue = hyperReadSide(gate, -d[0], -d[1], true) === 1;
            if (type.delay) {
                inputs[i] = inValue;
                shouldBeOn = state[i];
            } else {
                shouldBeOn = !!type.fn([inValue]);
            }
        } else {
            // Back side, then the two sides: only sides with an input count
            var values = [];
            var sideState = hyperReadSide(gate, -d[0], -d[1], false);
            if (sideState >= 0) values.push(sideState === 1);
            sideState = hyperReadSide(gate, d[1], -d[0], false);
            if (sideState >= 0) values.push(sideState === 1);
            sideState = hyperReadSide(gate, -d[1], d[0], false);
            if (sideState >= 0) values.push(sideState === 1);
            shouldBeOn = values.length > 0 && !!type.fn(values);
        }
        next[i] = shouldBeOn;
    }
    return next;
}

// Makes the world match `state`: undoes this tick's gate floods, publishes the
// states, and floods the output of every gate that is on
function hyperRefloodGates(gates, dirs, state) {
    var visited = hyperFloodVisited();

    for (var i = 0; i < hyperGateFlooded.length; i++) {
        var p = hyperGateFlooded[i];
        delete p.charge;
        delete p.chargeStart;
        hyperChargedAt.delete(p);
        hyperLateAt.delete(p);
        visited.delete(p.y * 65536 + p.x);
        var info = elements[p.element];
        if (info && info.colorOn) p.color = pixelColorPick(p);
    }
    hyperGateFlooded.length = 0;

    for (var g = 0; g < gates.length; g++) {
        gates[g].hyperOn = state[g];
        if (!state[g]) continue;
        hyperOutScratch.length = 0;
        hyperRouteInto(gates[g].x, gates[g].y, dirs[g][0], dirs[g][1], hyperOutScratch);
        // Gates on the output side read this gate's state directly (they aren't
        // conductive, so the flood skips them); the rest get flooded
        if (hyperOutScratch.length > 0) superChargeNetwork(hyperOutScratch, visited, hyperGateFlooded);
    }
}

function hyperStateKey(state) {
    var key = "";
    for (var i = 0; i < state.length; i++) key += state[i] ? "1" : "0";
    return key;
}

function hyperSameStates(a, b) {
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

runEveryTick(hyperSafe("gates", function() {
  try {
    if (hyperLogicPixels.length > 0) {
        var gates = [];
        var types = [];
        var dirs = [];
        for (var n = 0; n < hyperLogicPixels.length; n++) {
            var gate = hyperLogicPixels[n];
            var type = gate.del ? null : hyperLogicTypes[gate.element];
            if (!type) continue;
            gates.push(gate);
            types.push(type);
            dirs.push(hyperDirCoords(gate));
        }

        var count = gates.length;
        var state = new Array(count);
        for (var i = 0; i < count; i++) {
            // A delay gate outputs what its input was last tick
            state[i] = types[i].delay ? !!gates[i].hyperPrev : !!gates[i].hyperOn;
        }

        var inputs = new Array(count);
        var first = null;
        var converged = false;
        var cycle = false;
        var seenStates = new Set([hyperStateKey(state)]);
        hyperLateWindow = 0;   // while settling, only floods from this tick count

        var maxPasses = hyperSettlePasses();
        for (var pass = 1; pass <= maxPasses; pass++) {
            hyperRefloodGates(gates, dirs, state);
            var next = hyperEvaluateGates(gates, types, dirs, state, inputs);
            if (hyperSameStates(next, state)) {
                converged = true;
                break;
            }
            state = next;
            if (pass === 1) first = next.slice();

            // Back to a state we already had this tick: the gates are going round
            // in a loop that has no delay in it and will never settle
            var key = hyperStateKey(state);
            if (seenStates.has(key)) {
                cycle = true;
                break;
            }
            seenStates.add(key);
        }

        if (!converged) {
            // A loop that can't settle behaves like one tick per gate (the state
            // after the first pass). A chain that is just longer than the pass
            // limit keeps the progress it made and continues next tick.
            if (cycle) state = first;
            hyperRefloodGates(gates, dirs, state);
            hyperEvaluateGates(gates, types, dirs, state, inputs);
        }

        // Apply the result
        for (var k = 0; k < count; k++) {
            var g = gates[k];
            g.hyperOn = state[k];
            var wanted = state[k] ? types[k].onColor : types[k].offColor;
            if (g.color !== wanted) g.color = wanted;
            if (types[k].delay) g.hyperPrev = inputs[k];
        }
    }
  } finally {
    hyperLateWindow = 1;
    hyperGateFlooded.length = 0;
    hyperLogicPixels.length = 0;
  }
}));

// ---------------------------------------------------------------
// Wire sections: HyperCrossSection, HyperLSection, HyperTSection
// Copies of the vanilla wire that are not conductive on their own. Instead
// they route charge from one side to others; sides that aren't open are
// insulated.
//   HyperCrossSection  ┼  left <-> right and up <-> down, the two paths never touch
//   HyperLSection      ┌ ┐ └ ┘  a corner: connects its two open sides
//   HyperTSection      ┬ ┴ ├ ┤  a junction: connects its three open sides
//   HyperPathSection   ⇔ ⇕  a straight path: left <-> right or up <-> down only
// L and T are rotatable like the logic gates (direction prompt on select).
//   L opens the chosen direction and the side clockwise from it.
//   T opens the chosen direction and both sides next to it (the stem points
//   the chosen way; the closed side is opposite).
// Supercharge floods follow these paths, and so do gate inputs and outputs.
// Vanilla charge is relayed across at the end of each tick (one tick of delay).
// Pieces can be chained.
// ---------------------------------------------------------------
function hyperCw(d) { return [-d[1], d[0]]; }    // 90 degrees clockwise on screen
function hyperCcw(d) { return [d[1], -d[0]]; }   // 90 degrees counter-clockwise

// The open sides of a pixel of the given kind
function hyperLOpens(pixel) {
    var d = hyperDirCoords(pixel);
    return [d, hyperCw(d)];
}
function hyperTOpens(pixel) {
    var d = hyperDirCoords(pixel);
    return [d, hyperCw(d), hyperCcw(d)];
}

// Exits for a path travelling in direction (dx, dy) into a piece with these
// open sides: it must enter through an open side, and leaves through the others
function hyperOpenExits(opens, dx, dy) {
    var sx = -dx;
    var sy = -dy;
    var entered = false;
    var exits = [];
    for (var i = 0; i < opens.length; i++) {
        if (opens[i][0] === sx && opens[i][1] === sy) entered = true;
        else exits.push(opens[i]);
    }
    return entered ? exits : [];
}

hyperRouters.hyper_cross = {
    exits: function(pixel, dx, dy) { return [[dx, dy]]; }   // straight through
};
hyperRouters.hyper_l = {
    exits: function(pixel, dx, dy) { return hyperOpenExits(hyperLOpens(pixel), dx, dy); }
};
hyperRouters.hyper_t = {
    exits: function(pixel, dx, dy) { return hyperOpenExits(hyperTOpens(pixel), dx, dy); }
};

// A straight path: the chosen direction and the opposite one
function hyperPathOpens(pixel) {
    var d = hyperDirCoords(pixel);
    return [d, [-d[0], -d[1]]];
}
hyperRouters.hyper_path = {
    exits: function(pixel, dx, dy) { return hyperOpenExits(hyperPathOpens(pixel), dx, dy); }
};

// Box-drawing character for a piece, shown on hover
function hyperSectionGlyph(opens, isT) {
    var up = false, down = false, left = false, right = false;
    for (var i = 0; i < opens.length; i++) {
        var o = opens[i];
        if (o[1] === -1) up = true;
        else if (o[1] === 1) down = true;
        else if (o[0] === -1) left = true;
        else if (o[0] === 1) right = true;
    }
    if (isT) {
        if (!up) return "\u252C";      // ┬
        if (!down) return "\u2534";    // ┴
        if (!left) return "\u251C";    // ├
        return "\u2524";               // ┤
    }
    if (right && down) return "\u250C";   // ┌
    if (left && down) return "\u2510";    // ┐
    if (right && up) return "\u2514";     // └
    return "\u2518";                      // ┘
}

// Makes a wire-section element from the vanilla wire
function makeHyperSection(key, name, color, desc, rotatable, hover) {
    var section = makeHyperVariant("wire", key, name, color, null);
    if (!section) return null;
    delete section.conduct;   // vanilla electricity must not spread through it
    section.desc = desc;
    section.hoverStat = hover;
    if (rotatable) {
        section.rotatable = true;
        section.onSelect = hyperOnSelectDirection;
        section.tick = function(pixel) {
            doDefaults(pixel);
            hyperSyncDir(pixel);
        };
    } else {
        section.tick = function(pixel) {
            doDefaults(pixel);
        };
    }
    return section;
}

makeHyperSection("hyper_cross", "HyperCrossSection", "#94a3b8",
    "Wire crossing: charge passes straight through (left-right and up-down). The two paths are insulated from each other.",
    false,
    function() { return "\u253C"; });   // ┼

makeHyperSection("hyper_l", "HyperLSection", "#a3b18a",
    "Wire corner: connects two adjacent sides (shown on hover); the other two sides are insulated. Choose the orientation in the direction prompt.",
    true,
    function(pixel) { return hyperSectionGlyph(hyperLOpens(pixel), false); });

makeHyperSection("hyper_t", "HyperTSection", "#d4a373",
    "Wire junction: connects three sides (shown on hover); the fourth side is insulated. Choose the orientation in the direction prompt.",
    true,
    function(pixel) { return hyperSectionGlyph(hyperTOpens(pixel), true); });

makeHyperSection("hyper_path", "HyperPathSection", "#b8c0cc",
    "Straight wire section: connects only left-right or only up-down, depending on its direction (shown on hover); the other two sides are insulated. Choose the orientation in the direction prompt.",
    true,
    function(pixel) { return hyperDirCoords(pixel)[0] !== 0 ? "\u21D4" : "\u21D5"; });   // ⇔ or ⇕

// Relay vanilla charge through the sections, once per tick
runEveryTick(hyperSafe("sections", function() {
  try {
    var count = hyperRouterPixels.length;
    if (count > 0) {
        var targets = [];
        var amounts = [];
        var dests = [];

        // Read first, apply after, so a charge can't hop several sections in one tick
        for (var n = 0; n < count; n++) {
            var r = hyperRouterPixels[n];
            if (r.del) continue;
            for (var i = 0; i < adjacentCoords.length; i++) {
                var hx = adjacentCoords[i][0];
                var hy = adjacentCoords[i][1];
                var s = hyperPixelAt(r.x + hx, r.y + hy);
                if (!s || hyperRouters[s.element] || !s.charge || !hyperIsWire(s)) continue;

                // s is a charged wire touching this piece: follow the path from s into the piece
                dests.length = 0;
                hyperRouteInto(s.x, s.y, -hx, -hy, dests);
                for (var k = 0; k < dests.length; k++) {
                    var dst = dests[k];
                    if (dst === s || dst.charge || dst.chargeCD || !hyperIsWire(dst)) continue;
                    targets.push(dst);
                    amounts.push(s.charge);
                }
            }
        }

        for (var m = 0; m < targets.length; m++) {
            if (!targets[m].charge) targets[m].charge = amounts[m];
        }
    }
  } finally {
    hyperRouterPixels.length = 0;
  }
}));

// ---------------------------------------------------------------
// HyperTransmitter and HyperReceiver
// Copies of Portal In and Portal Out (so they keep the 'channel' property and
// the look), but they do NOT teleport pixels: they only carry electricity.
// When a HyperTransmitter receives charge, every HyperReceiver on the same
// channel acts like a Super Battery. The transmitter is conductive (it has
// to receive charge); the receiver is not (it can't be charged), like the
// Super Battery.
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
    // The vanilla Portal In tick teleports pixels; this one only does the
    // normal electricity handling.
    hyperTransmitter.tick = function(pixel) {
        doElectricity(pixel);
    };
    hyperTransmitter.desc = "Receives charge. Every HyperReceiver on the same channel then acts like a Super Battery. Does not teleport pixels.";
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
    hyperReceiver.desc = "Acts like a Super Battery while a HyperTransmitter on the same channel is charged. Cannot be charged. Does not teleport pixels.";
}

// Registered last, so it clears the list after the receivers and gates have used it
runEveryTick(hyperSafe("clear", function() {
    hyperTransmitters.length = 0;

    // Switch off the charge of pixels that were supercharged earlier but not this
    // tick (every source runs before this point, so anything still powered by any
    // source was just flooded again and is kept)
    var keep = [];
    if (HYPER_CLEAR_ON_OFF) {
        var seen = new WeakSet();
        for (var i = 0; i < hyperFloodedList.length; i++) {
            var p = hyperFloodedList[i];
            if (seen.has(p)) continue;
            seen.add(p);
            if (p.del || hyperPixelAt(p.x, p.y) !== p) continue;

            if (hyperChargedAt.get(p) === pixelTicks) {   // still powered this tick
                keep.push(p);
                continue;
            }
            if (p.charge !== undefined) {
                delete p.charge;
                delete p.chargeStart;
                var info = elements[p.element];
                if (info && info.colorOn) p.color = pixelColorPick(p);   // back to the unlit color
            }
        }
    }
    hyperFloodedList = keep;
}));

// ---------------------------------------------------------------
// Settings menu: "Logic Simulation Depth"
// Uses the betterSettings.js mod (the same API zoom.js uses). If that mod isn't
// enabled this does nothing and the default (HYPER_SETTLE_PASSES) is used.
// ---------------------------------------------------------------
if (typeof dependOn === "function") {
    dependOn("betterSettings.js", function() {
        try {
            var validator = function() { return true; };   // the value is clamped when it is read

            hyperDepthSetting = new Setting(
                "Logic Simulation Depth",
                "hypertech_logic_depth",
                settingType.NUMBER,
                false,
                HYPER_SETTLE_PASSES,
                "How many times per tick the logic gates may update, so how many gates in a row a signal can pass through in a single tick (1 to 64). 1 = one tick per gate; higher settles longer chains and loops faster but costs more on big circuits.",
                validator
            );

            var tab = new SettingsTab("electronicPlus.js");
            tab.registerSettings("Logic", hyperDepthSetting);
            settingsManager.registerTab(tab);
        } catch (err) {
            hyperDepthSetting = null;
            console.warn("electronicPlus: could not add the Logic Simulation Depth setting:", err);
        }
    }, true);
}
