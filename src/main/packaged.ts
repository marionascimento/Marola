import { app } from 'electron'

// The app packaged by electron-builder, with the native executables in Resources. Electron's app.isPackaged
// only looks at the executable name, and .dev/Marola.app (npm run start:mac) has a "Marola" executable
// (scripts/dev-app.sh); but it opens the project folder through Electron's default app, which sets
// process.defaultApp, like npm run dev and the tests.
export const isPackaged = app.isPackaged && !process.defaultApp
