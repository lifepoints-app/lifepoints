const path = require("path");

// Ab SDK 55 legt npm einige Abhängigkeiten von expo verschachtelt unter node_modules/expo/node_modules ab.
// Metro findet sie über Expos Autolinking-Resolver (KNOWN_STICKY_DEPENDENCIES in @expo/cli), Jest nicht.
// Deshalb hier dieselben Pakete von expo aus auflösen (z. B. importiert expo-font expo-asset, ohne es zu deklarieren).
const EXPO_STICKY_DEPENDENCIES = ["expo-asset", "expo-file-system", "expo-keep-awake", "expo-modules-core"];
const expoRoot = path.dirname(require.resolve("expo/package.json"));
const expoStickyModules = Object.fromEntries(
  EXPO_STICKY_DEPENDENCIES.map((name) => [
    `^${name}(/.*)?$`,
    `${path.dirname(require.resolve(`${name}/package.json`, { paths: [expoRoot] }))}$1`
  ])
);

module.exports = {
  preset: "jest-expo",
  maxWorkers: 3,
  globalSetup: "./jest.globalSetup.js",
  setupFilesAfterEnv: ["./jest.setup.js"],
  // Mapper des Presets (u. a. Alias "@/") übernehmen, ein eigener moduleNameMapper ersetzt ihn sonst
  moduleNameMapper: { ...require("jest-expo/jest-preset").moduleNameMapper, ...expoStickyModules },
  resolver: "./jest.resolver.js",
  // better-auth liefert ESM als .mjs: für den Test des echten Auth-Clients (authClient.test.js) mit Babel übersetzen
  transform: { "^.+\\.mjs$": "babel-jest" },
  transformIgnorePatterns: [
    "node_modules/(?!(jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@unimodules/.*|unimodules|sentry-expo|native-base|react-native-svg|@react-native-async-storage|better-auth|@better-auth/.*|@better-fetch/.*|nanostores|better-call|jose|defu|rou3|uncrypto|@noble/.*)/"
  ],
  coveragePathIgnorePatterns: ["/node_modules/", "/public/assets/", "/src/constants/"]
};
