// The one list of files that hold keys, or change how git, Claude Code, MCP, npm or the environment behave later. Used by
// the policy of Claude tasks (brain/projectPaths.ts) and, with more, by the heartbeats (beatRules.ts). Pure: no import.
// Case-insensitive, like a Mac disk: « .ENV » is « .env ». The models of .env (.env.example…) hold no secret.
const SEP = String.raw`(^|[\\/])`;
export const SENSITIVE_FILE = new RegExp([
  String.raw`${SEP}(\.git|\.claude|\.husky|\.ssh|\.gnupg|\.aws|\.kube)([\\/]|$)`,
  String.raw`${SEP}(\.mcp\.json|\.docker[\\/]config\.json|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.htpasswd)$`,
  String.raw`${SEP}\.env(?!\.(example|sample|template|dist)$)(rc|\.[^\\/]*)?$`,
  String.raw`${SEP}id_(rsa|dsa|ecdsa|ed25519)[^\\/]*$`,
  String.raw`\.(pem|key|p8|p12|pfx|jks|keystore|kdbx|gpg|asc|keychain(-db)?|tfstate|tfvars)$`,
  String.raw`(secret|credential)[^\\/]*\.(json|ya?ml|toml|ini|txt|cfg|conf|properties|xml|csv)$`,
  String.raw`${SEP}\.?(secrets?|credentials?)$`,
].join("|"), "i");
