// Copies the pipeline output (out/results.json) into public/ so the app can load it.
// Without it, the app falls back to public/results.sample.json and says so.
import { copyFileSync, existsSync } from "node:fs";

const source = new URL("../../out/results.json", import.meta.url);
const target = new URL("../public/results.json", import.meta.url);

if (existsSync(source)) {
  copyFileSync(source, target);
  console.log("Copied out/results.json to web/public/results.json");
} else {
  console.log("No out/results.json yet: run the pipeline first. The app will show sample data.");
}
