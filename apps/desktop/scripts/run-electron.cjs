// Development tools can pass this flag to npm. The desktop app needs Electron's GUI runtime.
delete process.env.ELECTRON_RUN_AS_NODE;
require('electron/cli.js');
