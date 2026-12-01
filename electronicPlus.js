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
    name: "Super Battery",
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
    name: "Super Shock",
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
