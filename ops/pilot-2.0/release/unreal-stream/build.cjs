// Copy the pinned upstream Epic player build without modifying its lifecycle.
// Usage: node build.cjs /path/to/PixelStreamingInfrastructure/SignallingWebServer/www
const fs = require('node:fs');
const path = require('node:path');
if (!process.argv[2]) throw new Error('Provide the upstream www directory');
fs.copyFileSync(path.join(process.argv[2], 'player.js'), path.join(__dirname, 'player.bundle.js'));
