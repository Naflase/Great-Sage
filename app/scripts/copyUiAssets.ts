import { copyFileSync } from "node:fs";
import { join } from "node:path";

const ui = join(import.meta.dirname, "..", "ui");
const out = join(import.meta.dirname, "..", "dist", "ui");

for (const file of [
  "index.html", "sage.css", "voicelog.html", "memoire.html", "suggestions.html", "amelioration.html",
  "onboarding.html", "onboarding.css", "recuperation.html", "rootPicker.html", "coach.html", "coachCard.html",
  "coachReport.html",
]) {
  copyFileSync(join(ui, file), join(out, file));
}
