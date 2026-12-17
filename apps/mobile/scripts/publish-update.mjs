// Publish a JS-only update (EAS Update / OTA) to installed store builds.
//
//   npm run update:prod -- "로그인 버튼 정렬 수정"
//   npm run update:preview -- "테스트용 수정"
//
// Why a wrapper instead of plain `eas update`:
// - Local .env / .env.local hold development values (LAN API URL, EXPO_PUBLIC_DEV_AUTH_TOKEN).
//   EXPO_PUBLIC_* values are baked into the JS bundle, so a plain `eas update` from this PC
//   could ship them to every user. Here .env files are switched off (EXPO_NO_DOTENV=1) and
//   any EXPO_PUBLIC_* from the shell is dropped, so only the expo.dev environment is used.
// - The channel and the expo.dev environment always match (production -> production).
//
// Only JS/asset changes may go out this way. A native change (new expo-* / native package,
// app.json plugins, permissions) needs a new store build with a higher "version" in app.json,
// because runtimeVersion follows the app version.
import { spawnSync } from "node:child_process";

const [channel, ...messageParts] = process.argv.slice(2);
const message = messageParts.join(" ").trim();

if (!["production", "preview"].includes(channel)) {
  console.error('channel must be "production" or "preview".');
  process.exit(1);
}
if (!message) {
  console.error('Add a short message, e.g.  npm run update:prod -- "로그인 버튼 정렬 수정"');
  process.exit(1);
}

const env = { ...process.env, EXPO_NO_DOTENV: "1" };
for (const key of Object.keys(env)) {
  if (key.startsWith("EXPO_PUBLIC_")) delete env[key];
}

const quoted = `"${message.replace(/"/g, "'")}"`;
const args = ["eas", "update", "--channel", channel, "--environment", channel, "--message", quoted];
console.log(`> npx ${args.join(" ")}  (.env files off; expo.dev "${channel}" env only)`);

const result = spawnSync("npx", args, { stdio: "inherit", env, shell: true });
process.exit(result.status ?? 1);
