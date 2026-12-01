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

    category: "machines",
    state: "solid",
    movable: false,
    density: 4449.5,
    hardness: 0.8,

    tempHigh: 1455.5,
    stateHigh: ["molten_steel", "explosion", "acid_gas"],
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
    category: "tools",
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
// HyperInverter: a NOT gate for charge networks.
// Input is the pixel on its LEFT, output is the pixel on its RIGHT.
//   input uncharged -> ON: acts like a Super Battery on the output network
//   input charged   -> OFF: outputs nothing
// The inverter itself is not conductive, so charge never passes through it.
// ---------------------------------------------------------------
var HYPER_INVERTER_ON_COLOR = "rgb(251,191,36)";
var HYPER_INVERTER_OFF_COLOR = "rgb(120,53,15)";

elements.hyper_inverter = {
    color: ["#f59e0b", "#d97706", "#b45309"],
    name: "HyperInverter",
    behavior: behaviors.WALL,

    tick: function(pixel) {
        doDefaults(pixel);
    },

    category: "machines",
    state: "solid",
    movable: false,
    density: 4449.5,
    hardness: 0.8,

    tempHigh: 1455.5,
    stateHigh: ["molten_steel", "explosion", "acid_gas"],
    breakInto: ["metal_scrap", "acid"],

    desc: "NOT gate for charge networks. Input on the left, output on the right. Outputs supercharge while the input is uncharged."
};

function hyperPixelAt(x, y) {
    return (pixelMap[x] && pixelMap[x][y]) || null;
}

var hyperInverters = [];

// Collect inverters while pixels are ticking...
runPerPixel(function(pixel) {
    if (pixel.element === "hyper_inverter") hyperInverters.push(pixel);
});

// ...then evaluate them after everything else, so sources have already updated this tick
runEveryTick(function() {
    for (var n = 0; n < hyperInverters.length; n++) {
        var inv = hyperInverters[n];
        if (inv.del) continue;

        var input = hyperPixelAt(inv.x - 1, inv.y);
        var output = hyperPixelAt(inv.x + 1, inv.y);

        var inputOn = false;
        if (input) {
            var chargedAt = hyperChargedAt.get(input);
            inputOn = !!input.charge
                || input.element === "super_battery"
                || (chargedAt !== undefined && pixelTicks - chargedAt <= 1);
        }

        var shouldBeOn = !inputOn;
        if (inv.hyperOn !== shouldBeOn) {
            inv.hyperOn = shouldBeOn;
            inv.color = shouldBeOn ? HYPER_INVERTER_ON_COLOR : HYPER_INVERTER_OFF_COLOR;
        }

        if (shouldBeOn && output) {
            superChargeNetwork([output], {});
        }
    }
    hyperInverters.length = 0;
});
