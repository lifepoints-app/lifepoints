# frontend/CLAUDE.md

Expo 58 · React Native 0.88 · expo-router 58 · JavaScript (JSX) · Zustand · TanStack Query · better-auth client · i18next · Jest (`jest-expo`).

## Commands (all from `frontend/`)
- Dev server: `npm start` (or `npm run web` / `npm run android` / `npm run ios`); in Docker via the root dev stack.
- Lint: `npm run lint` (ESLint, no warnings allowed)
- Format: `npm run format`; check: `npm run format:check` (Prettier, `.prettierrc.js`; Markdown excluded via `.prettierignore`)
- Typecheck: none (JavaScript project)
- Build: none (no EAS/store build); bundle check as in CI: `npx expo export --platform web` (or `android`)
- Tests: `npm test`; coverage: `npm run test:coverage`
- Single test: `npx jest src/store/slices/createProfileSlice.test.js` or `npx jest -t "test name"`
- Minimal check after every code change: `npm run lint`, `npx prettier --check <touched files>` plus `npx jest <touched or related test files>`; run `npm test` before finishing larger changes.
- CI: `.github/workflows/frontend.yml` (lint, `format:check`, `npm test -- --ci`, Expo SDK version check `EXPO_OFFLINE=1 npx expo install --check` against the installed `expo`, web + Android `expo export`).

## Architecture & reference patterns
- Routing: file-based in `src/app/` (group `(tabs)`, folders `auth/` (no `_layout`), `setting/`; `index.jsx` redirects to `/home` with `router.replace` on mount (no `<Redirect>`: since expo-router 58 it waits for a focus event that never comes when a guard falls back to `/`, leaving a blank page), `+not-found.jsx` with `<Redirect>`; both sit in the logged-in guard, so logged-out users and new accounts land on their guard's target instead); root `src/app/_layout.jsx` sets up QueryClient, fonts, theme and four guards with `Stack.Protected`: app (`isAuthenticated && !needsOnboarding`), onboarding (`isAuthenticated && needsOnboarding`), auth (`!isAuthenticated`, `auth/login` first), reset (`true`, only `auth/reset-password`, last so it is never a redirect target).
  - Since expo-router 58 a navigator renders only the screens it declares: every route file in a folder with its own `_layout.jsx` (`(tabs)/`, `setting/`) needs a `Screen` entry there, otherwise it stays blank (checked in the guard tests' "Aufbau" block).
  - Every route file must sit in exactly one `Stack.Protected` guard; the first screen of a guard is the redirect target and must not have its own navigator (wrong web URL otherwise). Screens set status only (`startLocalSession(user)`, `clearLocalSession()`, `setNeedsOnboarding`), they never navigate after it.
  - Onboarding belongs to the account, not the device: shown once after the first login of a new account (`user.onboardingCompletedAt === null` from better-auth, mapped in `startLocalSession`, `src/api/client/session.js`; also on the start-up session check). The onboarding screen saves via `useCompleteOnboarding` (`POST /me/onboarding`) and sets `needsOnboarding` false without waiting. Auth screens never depend on onboarding, so email links (reset, verification) work on any device.
  - The reset link from the password email works logged in too: after a successful reset the screen calls `authClient.signOut()` then `clearLocalSession()` (the session may belong to another account) and stays on the success state; logged in, it hides "Request a new link" (`auth/forgot-password` is logged-out only).
  - Guard tests: `__tests__/navigation/protectedRoutes.test.jsx` (`renderRouter` on the real layout; needs `jest.unmock("expo-router")` and `await renderRouter(...)`, async since expo-router 58; stub layouts must declare their child screens).
- HTTP: `apiRequest(endpoint, options)` in `src/api/client/api.js`; base URL in `src/api/client/config.js`.
- Server state per domain in `src/api/<domain>/`:
  - query keys + `queryOptions` factories: `src/api/tasks/tasksOptions.js`
  - query hook: `src/api/tasks/useTasks.js`; mutation hook: `src/api/profile/useUpdateProfile.js`
  - DTO → app shape: `src/api/tasks/tasksMappers.js` (+ `tasksMappers.test.js`)
- Auth: better-auth client `src/api/client/authClient.js` (`authErrorKey` maps error codes to i18n keys, `appLink(path)` builds email deep links); screens call `authClient.*` directly (`src/app/auth/login.jsx`). Native `signOut()` wipes the SecureStore cookie before the request is sent, so it also ends the device session offline (`src/api/client/authClient.test.js` runs the real client; re-check it on every better-auth upgrade).
- Login/session start: always `startLocalSession(user)` with the better-auth user (`src/api/client/session.js`), never `login()` directly.
- Logout/session end: always `clearLocalSession()` (`src/api/client/session.js`; clears the query cache, then the store's `logout()` drops all account data (`getAccountResetState`) and the login state in one update; only `showInstaTrackingModal` stays), never only `useStore.getState().logout()`.
- Client state: single store `src/store/useStore.js` composed from `src/store/slices/*`; slices call each other via `get()`.
- Task track/complete: `src/hooks/useTaskActions.js` (updates the `runsKeys.active` cache right away, then `POST /runs`; only UUID tasks, `isServerId`). `useStartRun` writes the run id into that cache entry instead of refetching; a completion while the start is pending waits for it (`src/api/runs/runsSync.js`, reset in `clearLocalSession`). A failed start sets the store's `trackError` (`TrackErrorNotice` in the tasks screen). Active tasks, journal and task history are server state (`src/api/runs/useRuns.js`), not store state.
- Profile picture: only from `GET /me` (URL or `null`), never a local file path in the store. `useUpdateProfile` uploads a picked image (`uploadImage(image, "avatar")`) and sends `avatarMediaId` in the same `PATCH /me`; until the worker has processed it, `profileKeys.avatarUpload` (query cache only) holds the preview shown by `useProfileView`, and `useSyncProfile` refetches `GET /me` every 3 s for at most 2 min. `GET /me` `avatarStatus` (`processing` | `rejected` | `null`) ends that wait at once on `rejected`; `AvatarRejectedNotice` (profile tab + edit profile) then shows a hint, but only after an upload in this app session (`profileKeys.avatarAttempt`, query cache only, set by `useUpdateProfile`): gone after an app restart, until the next upload or after a tap on the profile tab. `getImageError` (type, size) and the preview's load error reject a bad pick right in edit profile.
- Progress (LP, level, XP): only from `GET /me` (`useMyProfile`), never computed or stored locally; `useRunMutations` writes `reward.progress` into the `profileKeys.me` cache and sets `showLevelUpModal` on `reward.leveledUp` (a quest claim does the same when the level rises). The modal is rendered once by `LevelUpHost` in the root layout (app guard only), so it appears on the screen where the level-up happens; it waits while `/task-completed` is open.
- Quests: server state only (`src/api/quests/`, `GET /quests`, `POST /quests/:id/claim`); `QuestModal` refetches on every open and when the app returns to the foreground while it is open; every completion invalidates `questsKeys.all`; a claim writes its `progress` into `profileKeys.me` and afterwards (also on error) invalidates quests and `profileKeys.me`.
- Posts and feed: server state (`src/api/posts/`, `GET /feed`, `POST /posts`); images go through `uploadImage(image, purpose)` (`src/api/media/uploadImage.js`: `POST /media/uploads`, then a multipart POST straight to the storage URL: `fetch` on the web, `XMLHttpRequest` on native, because since Expo SDK 58 the global `fetch` is `expo/fetch`, which cannot send React Native file parts `{ uri, name, type }`). Gallery photos (`expo-media-library`) go through `resolvePostImage` (`src/utils/postImage.js`) before the upload: local file (`localUri`), then re-encoded with `expo-image-manipulator` as JPEG (longest side at most 2048 px, quality 0.8; also turns iPhone HEIC into JPEG, which the backend would reject, and drops EXIF/GPS). System-picker images stay as they are (iOS delivers JPEG via `preferredAssetRepresentationMode: Compatible`). The home feed polls every 5 s only while the home tab is focused and an own post has been `processing` for less than 2 min (`createFeedQueryOptions({ poll })`). Post lists (feed, `GET /users/:id/posts`) share `usePostList`: `loadMore` at the list end, `retryNextPage` after a failed page (`FeedListFooter`).
- Rejected own posts (`status: "hidden"`): `HiddenPostNotice` in the feed item offers "Post again" (only within 24 h of the completion) and "Delete post"; both go through `useDeletePost`, because a hidden post blocks its run (`run_already_posted`) until it is deleted. "Post again" stores exactly that run in the draft (`startRepostDraft`, `postDraft.repostRun`); it wins over the journal, because a newer run of the same task may already be posted or the run may be on a journal page not loaded yet.
- Likes and following: server state only. `useToggleLike(postId)` (`src/api/posts/useToggleLike.js`) and `useToggleFollow()` (`src/api/users/useToggleFollow.js`) change every loaded list in the query cache at once and fall back to the last state the server confirmed; requests run one after the other (`scope`), only the last pending one touches the cache. Copy this pattern for further optimistic toggles; call `cancelFetches` first.
- Users: `src/api/users/` (`useFollowing`, `useSuggestions`, `useUserSearch` with typing pause, `usePublicProfile`); screens: `FriendsTab` and `src/app/user/[username].jsx`.
- Layout: `ScreenWrapper` with a `variant` from `SCREEN_VARIANTS` (`src/components/layout/ScreenWrapper.jsx`); segmented tabs `SegmentedTabScreen`; image-hero detail pages `DetailScreen` (handles loading/not-found).
- UI primitives: `src/components/ui/` (`AppText`, `AppButton`, `BaseCard`, …); theme via `useAppTheme()` + tokens in `src/constants/` (`Colors.js`, `Typography.js`, `Spacing.js`, `Radius.js`, `Shadows.js`, `Motion.js`); roles and rules in `DESIGN.md`.
- i18n: `src/utils/i18n.js` statically imports namespaces from `public/locales/{de,en}/*.json`.
- Static data: `src/constants/` catalogs (no mock data in the app); game logic in `src/utils/*Helpers.js`.

## Tests
- Screen tests: `__tests__/<area>/` (pattern `__tests__/screens/tasks.test.jsx`: mock `@/store/useStore` with a selector fn, mock hooks).
- Slice tests: isolated store via `createStore` from `zustand/vanilla` (`src/store/slices/createProfileSlice.test.js`); stub cross-slice functions with `jest.fn()`.
- Component/hook/util tests sit next to the source file.
- Tests with their own `QueryClient` (mutations, `useMutationState`): set `gcTime: Infinity` for queries and mutations and call `queryClient.clear()` in `afterEach`, otherwise GC timers keep Jest from exiting (`src/api/runs/useCompletionReward.test.js`).
- Global mocks in `jest.setup.js` + `__mocks__/` (AsyncStorage, safe-area-context, react-i18next, expo-router, react-native-worklets, `src/api/client/__mocks__/authClient.js`). The safe-area mock must also export `SafeAreaInsetsContext` and `SafeAreaFrameContext` (expo-router 58 reads them).
- Jest config: `jest.resolver.js` chains Reanimated's resolver (required since Reanimated 4.7) with the React Native preset's resolver; a plain `resolver` entry would replace the preset's. `jest.config.js` resolves packages npm nests under `node_modules/expo/node_modules` (`EXPO_STICKY_DEPENDENCIES`) and keeps the preset's `moduleNameMapper`.

## Hard constraints
- NEVER put test files in `src/app/`: expo-router loads every `.js`/`.jsx` there as a route.
- NEVER call `fetch` for app endpoints; all backend calls go through `apiRequest`.
- NEVER use `Image` from `react-native`; use `AppImage` or `Image` from `expo-image` (React Native's `Image` cannot load photo-library `ph://` URLs on iOS; `noReactNativeImage.test.js`, only `LpLogo` with its `data:` URI is exempt).
- NEVER add TypeScript files; the frontend stays JavaScript.
- NEVER add a second state or HTTP layer (no Redux, axios, SWR): Zustand for client state, TanStack Query for server state.
- NEVER map DTOs in components; use a `*Mappers.js` in `src/api/<domain>/`.
- NEVER hard-code design values (colors, font sizes/weights, radii, shadows, durations, springs, easing); use the tokens in `src/constants/`. Read `DESIGN.md` before UI work; if it disagrees with the code, the code wins and `DESIGN.md` gets fixed. Every token change (new token or new value) must be mirrored in the tables of `DESIGN.md` (`designDocCoverage.test.js` checks names and values).
- NEVER use `TouchableOpacity` or a raw `Pressable`; use `AppPressable`, `AppButton`, `BaseCard` or `AppIconButton`, and never nest pressables (guard tests in `src/constants/`).
- NEVER add a timed animation without `useReducedMotion` (`reducedMotionCoverage.test.js`).
- IMPORTANT: set section spacing with `gap` on the parent, not margins inside each section.
- IMPORTANT: product rules: never look like a survey app; no aggressive/flashing monetization.

## Pitfalls
- New persisted store keys must be added to `partialize` in `src/store/useStore.js`, otherwise they vanish on restart. Dropping a persisted key: bump `version` and remove it in `migrate`, otherwise old installs load it back into memory.
- POST/DELETE without data still need `body: JSON.stringify({})`: `apiRequest` always sends `Content-Type: application/json`, and Fastify answers an empty body with 400.
- `jest.globalSetup.js` pins `TZ=Europe/Berlin`; expected times in tests are Berlin local time.
- New i18n namespace: create it for both `de` and `en` and register it in `src/utils/i18n.js`.
- Tasks come only from `GET /tasks` (UUID ids; the local mock catalog is gone); keep the `isServerId` check (`src/api/tasks/tasksMappers.js`) before backend calls; build the Today entry of a tracked task via `normalizeTask` (`src/utils/taskHelpers.js`).
- Components that call `GET /me` must not render on logged-out screens (auth): the request can only fail there (401, error logs). Example: `ToolbarLp` only on the main tabs.
- Follow-up steps after a mutation that must survive navigation (e.g. task detail → `router.replace`) go on the `mutateAsync` promise or into the `useMutation` options, never into `mutate(vars, { onSuccess, onError })`: TanStack skips those callbacks once the screen has unmounted.
- `jest` and `@types/jest` stay on 29 for now and are listed in `expo.install.exclude` (`package.json`) because Expo SDK 58 expects Jest 30; remove both entries with the Jest 30 upgrade (Trello 283).
- `jsconfig.json` has no `baseUrl` (deprecated in TypeScript 6, removed in 7); `paths` are relative to the file (`"@/*": ["./src/*"]`).
- Only `EXPO_PUBLIC_*` env vars reach the app. In dev the API URL is derived from the dev-server host (`resolveApiUrl`), so leave `EXPO_PUBLIC_API_URL` unset; a real device only needs `REACT_NATIVE_PACKAGER_HOSTNAME` (Docker) and the backend URLs set to the LAN IP.
