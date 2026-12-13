import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Claude Code runs each command after a copy of the user's shell profile: an alias « gp » may be « git push », and the
// policy cannot know it. This script, which Claude Code reads after that copy, takes the aliases and functions away. PATH does
// not change, and the functions of version managers (nvm…) and of Claude Code itself (rg, grep, find) stay.

const KEPT = "rg|grep|find|_*|nvm|nvm_*|fnm|volta|nodenv|pyenv|rbenv|jenv|conda|mamba|micromamba|sdk|mise|asdf|rvm|rvm_*";
const SCRIPT = `unalias -a 2>/dev/null
if [ -n "$ZSH_VERSION" ]; then
  eval 'for sage_f in \${(k)functions}; do case "$sage_f" in (${KEPT}) ;; (*) unfunction -- "$sage_f" ;; esac; done'
  setopt NO_GLOB_DOTS
else
  for sage_f in $(compgen -A function 2>/dev/null); do case "$sage_f" in ${KEPT}) ;; *) unset -f -- "$sage_f" ;; esac; done
  shopt -u dotglob 2>/dev/null
fi
unset sage_f
true
`;

/** The environment of a task's session, and what removes the script afterwards. */
export function plainShell(): { env: NodeJS.ProcessEnv; remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "sage-shell-"));
  const file = join(dir, "env.sh");
  writeFileSync(file, SCRIPT, { mode: 0o600 });
  // An API key exported by the profile would bill the API: without it, Claude Code uses the claude.ai subscription login.
  const { ANTHROPIC_API_KEY: _billed, ...env } = process.env;
  return { env: { ...env, CLAUDE_ENV_FILE: file }, remove: () => rmSync(dir, { recursive: true, force: true }) };
}
