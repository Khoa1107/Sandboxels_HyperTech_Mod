// Remembers which pixels the flood charged, and when (not saved with the pixel)
var hyperChargedAt = new WeakMap();

// Charges every conductive pixel connected to the seed pixels.
// `visited` is optional; pass a shared object to avoid re-flooding the same pixels.
function superChargeNetwork(seeds, visited) {
    visited = visited || {};
    var queue = seeds.slice();

    // Traverse the connected network
    while (queue.length > 0) {
        var current = queue.shift();
        var key = current.x + "," + current.y;

        if (visited[key]) continue;
        visited[key] = true;

        var info = elements[current.element];
        var conductivity = info.conduct;

        if (current.temp <= info.superconductAt) {
            conductivity = 1;
        }

        if (conductivity === undefined || conductivity <= 0) continue;

        // Maintain permanent charge
        current.charge = 1;
        current.chargeStart = pixelTicks;
        delete current.chargeCD;
        hyperChargedAt.set(current, pixelTicks);

        if (info.colorOn) {
            current.color = pixelColorPick(current);
        }

        // Add connected conductive neighbors
        for (var j = 0; j < adjacentCoords.length; j++) {
            var nx = current.x + adjacentCoords[j][0];
            var ny = current.y + adjacentCoords[j][1];

            if (isEmpty(nx,ny,true)) continue;

            var next = pixelMap[nx][ny];
            var nextInfo = elements[next.element];

            if (nextInfo.conduct === undefined) continue;

            // Respect electrical connection restrictions
            if (info.onlyConduct && info.onlyConduct.indexOf(next.element) === -1) continue;

            if (nextInfo.ignoreConduct && nextInfo.ignoreConduct.indexOf(current.element) !== -1) continue;

            var nextConduct = nextInfo.conduct;

            if (next.temp <= nextInfo.superconductAt) {
                nextConduct = 1;
            }

            if (nextConduct <= 0) continue;

            queue.push(next);
        }
    }
}

elements.super_battery = {
    color: ["#22d3ee", "#16a6c5", "#0b7895"],
    name: "SuperBattery",
    behavior: behaviors.WALL,

    tick: function(pixel) {
        doDefaults(pixel);

        // Start with adjacent pixels; the flood skips non-conductive ones
        var seeds = [];
        for (var i = 0; i < adjacentCoords.length; i++) {
            var x = pixel.x + adjacentCoords[i][0];
            var y = pixel.y + adjacentCoords[i][1];

            if (isEmpty(x,y,true)) continue;

            seeds.push(pixelMap[x][y]);
        }

        superChargeNetwork(seeds);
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

// Shared per-tick record so a big brush doesn't flood the same network repeatedly
var superShockState = { tick: -1, visited: {} };

elements.supershock = {
    color: "#3b82f6",
    name: "SuperShock",
    tool: function(pixel) {
        if (superShockState.tick !== pixelTicks) {
            superShockState.tick = pixelTicks;
            superShockState.visited = {};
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
var hyperDevices = [];
var hyperTypes = {}; // element key -> { isOn(pixel), seeds(pixel) }

function existingPixelsAt(coords) {
    var found = [];
    for (var i = 0; i < coords.length; i++) {
        var x = coords[i][0];
        var y = coords[i][1];
        if (isEmpty(x,y,true)) continue;
        found.push(pixelMap[x][y]);
    }
    return found;
}

function allNeighborCoords(p) {
    return adjacentCoords.map(function(c) { return [p.x + c[0], p.y + c[1]]; });
}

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
// charging itself it flags pixel.hyperOn, and the flood below does the output.
var hyperSensor = makeHyperVariant("sensor", "hyper_sensor", "HyperSensor", "#38bdf8", {
    isOn: function(p) { return !!p.hyperOn; },
    seeds: function(p) { return existingPixelsAt(allNeighborCoords(p)); }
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
                var chargedByUs = hyperChargedAt.has(sensed) && pixelTicks - hyperChargedAt.get(sensed) <= 2;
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
    seeds: function(p) {
        return existingPixelsAt([[p.x, p.y+1], [p.x+1, p.y], [p.x-1, p.y]]);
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

// Collect the hyper devices while pixels are ticking...
runPerPixel(function(pixel) {
    if (hyperTypes[pixel.element]) hyperDevices.push(pixel);
});

// ...then, after every pixel has ticked, flood from the ones that are triggered
runEveryTick(function() {
    var visited = {};
    for (var d = 0; d < hyperDevices.length; d++) {
        var dev = hyperDevices[d];
        var type = hyperTypes[dev.element];
        if (dev.del || !type || !type.isOn(dev)) continue;

        // Never charge the device itself, only the network around it
        visited[dev.x + "," + dev.y] = true;
        superChargeNetwork(type.seeds(dev), visited);
    }
    hyperDevices.length = 0;
});

// ---------------------------------------------------------------
// HyperTech logic gates (HyperInverter, HyperAnd, HyperOr, ...)
// Gates are not conductive, so charge never passes through them.
// Each gate reads its input pixels and, when its result is true,
// supercharges the network attached to its output pixel.
//   HyperInverter: input LEFT,          output RIGHT
//   All other gates: inputs TOP + BOTTOM, output RIGHT
// ---------------------------------------------------------------
function hyperShade(hex, factor) {
    hex = hex.replace("#", "");
    var r = Math.round(parseInt(hex.substring(0, 2), 16) * factor);
    var g = Math.round(parseInt(hex.substring(2, 4), 16) * factor);
    var b = Math.round(parseInt(hex.substring(4, 6), 16) * factor);
    return "rgb(" + r + "," + g + "," + b + ")";
}

function hyperPixelAt(x, y) {
    return (pixelMap[x] && pixelMap[x][y]) || null;
}

// A gate input counts as charged if the pixel has a vanilla charge, is a
// Super Battery, or was supercharged within the last tick
function hyperIsCharged(p) {
    if (!p) return false;
    var chargedAt = hyperChargedAt.get(p);
    return !!p.charge
        || p.element === "super_battery"
        || (chargedAt !== undefined && pixelTicks - chargedAt <= 1);
}

var hyperLogicTypes = {};
var hyperLogicPixels = [];

function makeHyperLogic(key, name, hex, inputOffsets, fn, desc) {
    hyperLogicTypes[key] = {
        inputs: inputOffsets,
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

var HYPER_TB = [[0, -1], [0, 1]]; // top and bottom inputs

makeHyperLogic("hyper_inverter", "HyperInverter", "#f59e0b", [[-1, 0]],
    function(v) { return !v[0]; },
    "NOT gate. Input on the left, output on the right. Outputs supercharge while the input is uncharged.");
makeHyperLogic("hyper_and", "HyperAnd", "#22c55e", HYPER_TB,
    function(v) { return v[0] && v[1]; },
    "AND gate. Inputs on top and bottom, output on the right.");
makeHyperLogic("hyper_or", "HyperOr", "#3b82f6", HYPER_TB,
    function(v) { return v[0] || v[1]; },
    "OR gate. Inputs on top and bottom, output on the right.");
makeHyperLogic("hyper_nand", "HyperNand", "#ef4444", HYPER_TB,
    function(v) { return !(v[0] && v[1]); },
    "NAND gate. Inputs on top and bottom, output on the right.");
makeHyperLogic("hyper_nor", "HyperNor", "#a855f7", HYPER_TB,
    function(v) { return !(v[0] || v[1]); },
    "NOR gate. Inputs on top and bottom, output on the right.");
makeHyperLogic("hyper_xor", "HyperXor", "#ec4899", HYPER_TB,
    function(v) { return v[0] !== v[1]; },
    "XOR gate. Inputs on top and bottom, output on the right.");
makeHyperLogic("hyper_xnor", "HyperXnor", "#14b8a6", HYPER_TB,
    function(v) { return v[0] === v[1]; },
    "XNOR gate. Inputs on top and bottom, output on the right.");

// Collect gates while pixels are ticking...
runPerPixel(function(pixel) {
    if (hyperLogicTypes[pixel.element]) hyperLogicPixels.push(pixel);
});

// ...then evaluate them after everything else, so sources have already updated this tick
runEveryTick(function() {
    for (var n = 0; n < hyperLogicPixels.length; n++) {
        var gate = hyperLogicPixels[n];
        if (gate.del) continue;
        var type = hyperLogicTypes[gate.element];
        if (!type) continue;

        var values = type.inputs.map(function(o) {
            return hyperIsCharged(hyperPixelAt(gate.x + o[0], gate.y + o[1]));
        });
        var shouldBeOn = !!type.fn(values);

        if (gate.hyperOn !== shouldBeOn) {
            gate.hyperOn = shouldBeOn;
            gate.color = shouldBeOn ? type.onColor : type.offColor;
        }

        if (shouldBeOn) {
            var output = hyperPixelAt(gate.x + 1, gate.y);
            if (output) superChargeNetwork([output], {});
        }
    }
    hyperLogicPixels.length = 0;
});

// ---------------------------------------------------------------
// HyperTransmitter and HyperReceiver
// Copies of Portal In and Portal Out (so they keep their normal portal
// behavior and the 'channel' property). The transmitter has its own copy of
// the Portal In tick so that it teleports pixels to HyperReceivers. When a HyperTransmitter receives
// charge, every HyperReceiver on the same channel acts like a Super Battery.
// ---------------------------------------------------------------
var hyperTransmitters = [];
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
    // Same as the vanilla Portal In tick, except it looks for HyperReceivers
    // (vanilla matches elements.portal_out.id, so a plain copy would never
    // link to a HyperReceiver). Separate ticktemp keys keep the caches apart.
    hyperTransmitter.tick = function(pixel) {
        let tempkey = pixel.charge ? "hyper_receiver_uncharged" : "hyper_receiver";
        if (!ticktemp[tempkey]) ticktemp[tempkey] = {};
        let channel = parseInt(pixel.channel) || 0;
        if (!ticktemp[tempkey][channel]) {
            ticktemp[tempkey][channel] = currentPixels.filter((p) => {
                if (pixel.charge && p.charge) return false;
                return elements[p.element].id === elements.hyper_receiver.id && (
                    pixel.charge ||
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
            if (r !== undefined || pixel.charge) {
                let portal_out = choose(ticktemp[tempkey][channel]);
                if (portal_out.del) return;
                if (pixel.charge) {
                    let index = ticktemp[tempkey][channel].indexOf(portal_out);
                    ticktemp[tempkey][channel].splice(index,1);
                }
                if (r !== undefined) {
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
                            else tryMove(r,x2,y2);
                        }
                        break;
                    }
                }
                if (pixel.charge && !portal_out.charge && !portal_out.chargeCD) {
                    portal_out.charge = pixel.charge;
                }
            }
        }
        doElectricity(pixel);
    };
}
makeHyperVariant("portal_out", "hyper_receiver", "HyperReceiver", "#6366f1", {
    isOn: function(p) { return !!hyperActiveChannels()[hyperChannelKey(p)]; },
    seeds: function(p) { return existingPixelsAt(allNeighborCoords(p)); }
});

runPerPixel(function(pixel) {
    if (pixel.element === "hyper_transmitter") hyperTransmitters.push(pixel);
});

// Registered after the device flood above, so it clears the list once receivers have used it
runEveryTick(function() {
    hyperTransmitters.length = 0;
});
